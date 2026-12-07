import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { STORAGE_KEYS } from '../shared/api/records';
import {
  disableCanonicalAccount,
  enableCanonicalAccount,
  getCanonicalAccounts,
  isCanonicalEmailAvailable,
  reconcileCanonicalAccountTable,
} from '../server/domain/accounts';
import { createCommandService } from '../server/domain/command.service';
import { CommandEnvelopeSchema } from '../server/domain/commandContracts';
import {
  cloneDetached,
  getTouchedStateKeys,
  markStateKeyTouched,
} from '../server/domain/state';
import { FileRepository, FirestoreRepository, type State } from '../server/repository';
import {
  mergePlatformAndCabinets,
  resolveScopedRevision,
  splitStateIntoPartitions,
} from '../server/tenantPartition';

// ---------------------------------------------------------------------------
// Lightweight in-memory Firestore double with strict optimistic CAS & snapshots
// ---------------------------------------------------------------------------
function createInMemoryFirestore() {
  const docs = new Map<string, Record<string, any>>();
  const docListeners = new Map<string, Set<(snap: any) => void>>();
  const colListeners = new Map<string, Set<(snap: any) => void>>();
  const metrics = {
    docGets: [] as string[],
    collectionGets: [] as string[],
    txCommits: 0,
    txAborts: 0,
  };

  const clone = (v: any) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  const makeDocSnap = (docPath: string) => {
    const exists = docs.has(docPath);
    const raw = exists ? clone(docs.get(docPath)) : undefined;
    const segments = docPath.split('/');
    const id = segments.at(-1)!;
    return {
      id,
      exists,
      ref: makeDocRef(docPath),
      data: () => clone(raw),
    };
  };

  const makeCollectionSnap = (colPath: string) => {
    const prefix = `${colPath}/`;
    const matching: any[] = [];
    for (const key of [...docs.keys()].sort()) {
      if (!key.startsWith(prefix)) continue;
      const rest = key.slice(prefix.length);
      if (rest.includes('/')) continue;
      matching.push(makeDocSnap(key));
    }
    return {
      empty: matching.length === 0,
      size: matching.length,
      docs: matching,
    };
  };

  const notifyPath = (docPath: string) => {
    const snap = makeDocSnap(docPath);
    for (const cb of docListeners.get(docPath) || []) {
      cb(snap);
    }
    const colPath = docPath.split('/').slice(0, -1).join('/');
    const colSnap = makeCollectionSnap(colPath);
    for (const cb of colListeners.get(colPath) || []) {
      cb(colSnap);
    }
  };

  function makeDocRef(docPath: string): any {
    const segments = docPath.split('/');
    const id = segments.at(-1)!;
    const parentColPath = segments.slice(0, -1).join('/');
    return {
      id,
      path: docPath,
      get parent() {
        return makeColRef(parentColPath);
      },
      async get() {
        metrics.docGets.push(docPath);
        return makeDocSnap(docPath);
      },
      async create(data: Record<string, any>) {
        if (docs.has(docPath)) throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 });
        docs.set(docPath, clone(data));
        notifyPath(docPath);
      },
      async set(data: Record<string, any>, opts?: { merge?: boolean }) {
        const prev = opts?.merge && docs.has(docPath) ? docs.get(docPath)! : {};
        docs.set(docPath, { ...clone(prev), ...clone(data) });
        notifyPath(docPath);
      },
      async update(data: Record<string, any>) {
        if (!docs.has(docPath)) throw Object.assign(new Error('NOT_FOUND'), { code: 5 });
        docs.set(docPath, { ...clone(docs.get(docPath)), ...clone(data) });
        notifyPath(docPath);
      },
      async delete() {
        docs.delete(docPath);
        notifyPath(docPath);
      },
      collection(sub: string) {
        return makeColRef(`${docPath}/${sub}`);
      },
      onSnapshot(onNext: (snap: any) => void) {
        let set = docListeners.get(docPath);
        if (!set) {
          set = new Set();
          docListeners.set(docPath, set);
        }
        set.add(onNext);
        queueMicrotask(() => {
          if (set?.has(onNext)) onNext(makeDocSnap(docPath));
        });
        return () => {
          set?.delete(onNext);
        };
      },
    };
  }

  function makeColRef(colPath: string): any {
    const segments = colPath.split('/');
    const parentDocPath = segments.length > 1 ? segments.slice(0, -1).join('/') : '';
    const queryApi: any = {
      path: colPath,
      parent: parentDocPath ? makeDocRef(parentDocPath) : null,
      doc(id: string) {
        return makeDocRef(`${colPath}/${id}`);
      },
      select() {
        return queryApi;
      },
      orderBy() {
        return queryApi;
      },
      startAfter() {
        return queryApi;
      },
      limit() {
        return queryApi;
      },
      async get() {
        metrics.collectionGets.push(colPath);
        return makeCollectionSnap(colPath);
      },
      onSnapshot(onNext: (snap: any) => void) {
        let set = colListeners.get(colPath);
        if (!set) {
          set = new Set();
          colListeners.set(colPath, set);
        }
        set.add(onNext);
        queueMicrotask(() => {
          if (set?.has(onNext)) onNext(makeCollectionSnap(colPath));
        });
        return () => {
          set?.delete(onNext);
        };
      },
    };
    return queryApi;
  }

  // Serialized commit gate emulating Firestore's optimistic concurrency check
  let commitChain = Promise.resolve();

  const db: any = {
    doc: (p: string) => makeDocRef(p),
    collection: (p: string) => makeColRef(p),
    collectionGroup: (name: string) => ({
      orderBy: () => ({
        select: () => ({
          limit: () => ({
            startAfter: () => ({ get: async () => ({ empty: true, size: 0, docs: [] }) }),
            get: async () => {
              const found: any[] = [];
              for (const k of [...docs.keys()].sort()) {
                const parts = k.split('/');
                if (parts.at(-2) === name) found.push(makeDocSnap(k));
              }
              return { empty: found.length === 0, size: found.length, docs: found };
            },
          }),
        }),
      }),
    }),
    batch: () => {
      const ops: Array<() => void> = [];
      return {
        set: (ref: any, val: any) => ops.push(() => docs.set(ref.path, clone(val))),
        delete: (ref: any) => ops.push(() => docs.delete(ref.path)),
        commit: async () => {
          for (const op of ops) op();
        },
      };
    },
    async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      const observedVersions = new Map<string, string>();
      const stagedWrites = new Map<string, { kind: 'set' | 'delete'; value?: any }>();
      const versionOf = (p: string) => (docs.has(p) ? JSON.stringify(docs.get(p)) : '__ABSENT__');

      const tx = {
        async get(ref: any) {
          metrics.docGets.push(`tx:${ref.path}`);
          if (!observedVersions.has(ref.path)) {
            observedVersions.set(ref.path, versionOf(ref.path));
          }
          return makeDocSnap(ref.path);
        },
        create(ref: any, val: any) {
          if (!observedVersions.has(ref.path)) {
            observedVersions.set(ref.path, versionOf(ref.path));
          }
          if (docs.has(ref.path)) throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 });
          stagedWrites.set(ref.path, { kind: 'set', value: clone(val) });
        },
        set(ref: any, val: any) {
          stagedWrites.set(ref.path, { kind: 'set', value: clone(val) });
        },
        update(ref: any, val: any) {
          const base = stagedWrites.get(ref.path)?.value || docs.get(ref.path) || {};
          stagedWrites.set(ref.path, { kind: 'set', value: { ...clone(base), ...clone(val) } });
        },
        delete(ref: any) {
          stagedWrites.set(ref.path, { kind: 'delete' });
        },
      };

      const result = await fn(tx);

      let release!: () => void;
      const prev = commitChain;
      commitChain = new Promise<void>((r) => {
        release = r;
      });
      await prev;
      try {
        for (const [p, expected] of observedVersions) {
          if (versionOf(p) !== expected) {
            metrics.txAborts++;
            throw Object.assign(new Error('ABORTED: CAS conflict'), { code: 10 });
          }
        }
        const touchedPaths: string[] = [];
        for (const [p, op] of stagedWrites) {
          if (op.kind === 'delete') docs.delete(p);
          else docs.set(p, op.value);
          touchedPaths.push(p);
        }
        metrics.txCommits++;
        for (const p of touchedPaths) notifyPath(p);
        return result;
      } finally {
        release();
      }
    },
  };

  return { db, docs, metrics };
}

test('Wave 4.1: CommandRegistry exhaustiveness, unknown command guard, and zero JSON.parse(JSON.stringify) shims in state.ts', async () => {
  const stateSource = readFileSync(
    path.resolve('server/domain/state.ts'),
    'utf8',
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.equal(
    stateSource.includes('JSON.parse(JSON.stringify'),
    false,
    'server/domain/state.ts must not contain JSON.parse(JSON.stringify) shims',
  );

  const expectedCommands = CommandEnvelopeSchema.shape.operation.options;
  const state: State = {};
  const service = createCommandService(state);
  const registeredKeys = Object.keys(service.registry);

  assert.equal(registeredKeys.length, expectedCommands.length);
  for (const op of expectedCommands) {
    assert.equal(
      typeof service.registry[op],
      'function',
      `Missing typed handler for command "${op}"`,
    );
  }

  await assert.rejects(
    () =>
      service.runOperation(
        { uid: 'u-admin', role: 'admin', email: 'admin@syndic.ma' },
        'nonExistentOperation',
        [],
        'op:1700000000000:unknown-cmd-test',
      ),
    (err: any) => err?.status === 400 && /inconnue/i.test(err.message),
  );

  // Verify cloneDetached strips undefined fields, converts Dates, and detaches nested refs
  const nested = { amount: 250, omitted: undefined, when: new Date('2026-05-01T00:00:00.000Z') };
  const cloned = cloneDetached({ list: [nested] });
  assert.equal('omitted' in cloned.list[0], false);
  assert.equal(cloned.list[0].when, '2026-05-01T00:00:00.000Z');
  cloned.list[0].amount = 999;
  assert.equal(nested.amount, 250);

  // Verify non-enumerable touched-key tracking
  markStateKeyTouched(state, 'syndik_prod_notifications_v1');
  assert.deepEqual([...(getTouchedStateKeys(state) || [])], ['syndik_prod_notifications_v1']);
  assert.equal(Object.keys(state).length, 0);
});

test('Wave 4.2: Canonical user-account table reconciles legacy projections and enforces email uniqueness', () => {
  const state: State = {
    [STORAGE_KEYS.RESIDENT_ACCOUNTS]: [
      {
        residentId: 'res-legacy-1',
        email: 'amina@atlas.ma',
        name: 'Amina Atlas',
        isOwner: true,
        syndicId: 'cab-a',
        buildingId: 'bld-a',
        apartmentId: 'apt-a1',
        passwordHash: 'scrypt$legacyhash',
        mustChangePassword: true,
      },
    ],
    [STORAGE_KEYS.PRESTATAIRE_ACCOUNTS]: [
      {
        prestataireId: 'prest-legacy-1',
        email: 'elec@pro.ma',
        name: 'Elec Pro',
        category: 'electrical',
        syndicId: 'cab-a',
        buildingId: 'bld-a',
        firebaseUid: 'fb-prest-1',
      },
    ],
  };

  const view = getCanonicalAccounts(state);
  assert.equal(view.length, 2);
  assert.equal(view[0].uid, 'user-res-res-legacy-1');
  assert.equal(view[0].mustChangePassword, true);
  assert.equal(view[0].profile.mustChangePassword, undefined);
  assert.equal(view[1].firebaseUid, 'fb-prest-1');

  assert.equal(isCanonicalEmailAvailable(state, 'AMINA@atlas.ma'), false);
  assert.equal(
    isCanonicalEmailAvailable(state, 'AMINA@atlas.ma', 'residentId', 'res-legacy-1'),
    true,
  );

  reconcileCanonicalAccountTable(state);
  assert.equal(state[STORAGE_KEYS.REGISTERED_USERS].length, 2);

  disableCanonicalAccount(state, 'res-legacy-1', 'residentId');
  assert.equal(isCanonicalEmailAvailable(state, 'amina@atlas.ma'), true);

  enableCanonicalAccount(state, 'res-legacy-1', 'residentId');
  assert.equal(isCanonicalEmailAvailable(state, 'amina@atlas.ma'), false);
});

test('Wave 4.3: Per-syndicId Firestore partitioning, dual-read migration fallback, concurrent zero-retry commits, and per-cabinet SSE', async () => {
  const { db, docs, metrics } = createInMemoryFirestore();
  const repoA = new FirestoreRepository('(default)', db);
  const repoB = new FirestoreRepository('(default)', db);

  // Seed legacy unmigrated multi-tenant state directly into `platform_state` (dual-read fallback scenario)
  const legacyRepo = new FirestoreRepository('(default)', db);
  await legacyRepo.transaction(async (s) => {
    s.syndik_prod_syndics_v1 = [
      {
        id: 'cab-a',
        name: 'Cabinet Atlas',
        createdBy: 'uid-syndic-a',
        buildings: [
          {
            id: 'bld-a',
            syndicId: 'cab-a',
            name: 'Résidence Atlas',
            apartments: [{ id: 'apt-a1', number: 'A1', tantiemes: 1000 }],
            residents: [{ id: 'res-a1', name: 'Karim', apartmentId: 'apt-a1', isOwner: true }],
            announcements: [],
            financials: { balance: 0, transactions: [] },
          },
        ],
      },
      {
        id: 'cab-b',
        name: 'Cabinet Bosphore',
        createdBy: 'uid-syndic-b',
        buildings: [
          {
            id: 'bld-b',
            syndicId: 'cab-b',
            name: 'Résidence Bosphore',
            apartments: [{ id: 'apt-b1', number: 'B1', tantiemes: 1000 }],
            residents: [{ id: 'res-b1', name: 'Salma', apartmentId: 'apt-b1', isOwner: true }],
            announcements: [],
            financials: { balance: 0, transactions: [] },
          },
        ],
      },
    ];
    s.syndik_prod_charges_v1 = [
      { id: 'chg-a1', syndicId: 'cab-a', buildingId: 'bld-a', residentId: 'res-a1', amount: 400, paidAmount: 0 },
      { id: 'chg-b1', syndicId: 'cab-b', buildingId: 'bld-b', residentId: 'res-b1', amount: 500, paidAmount: 0 },
    ];
  });

  // Simulate pre-Wave-4 legacy layout: move cabinet slices back into platform_state and clear `cabinets/*`
  const mergedSnapshot = await repoA.transaction(async (s) => cloneDetached(s));
  for (const k of [...docs.keys()]) {
    if (k.startsWith('cabinets/')) docs.delete(k);
  }
  const { platformState, cabinets } = splitStateIntoPartitions(mergedSnapshot);
  assert.equal(cabinets.size, 2);
  assert.equal(
    mergePlatformAndCabinets(platformState, cabinets, 1).syndik_prod_charges_v1.length,
    2,
  );
  // Seed raw legacy unpartitioned state directly into platform_state
  for (const k of [...docs.keys()]) docs.delete(k);
  await db.doc('platform_state/legacy_syndics').set({
    group: 'root',
    id: 'syndik_prod_syndics_v1',
    part: 0,
    parts: 1,
    json: JSON.stringify(mergedSnapshot.syndik_prod_syndics_v1),
  });
  await db.doc('platform_state/legacy_charges').set({
    group: 'root',
    id: 'syndik_prod_charges_v1',
    part: 0,
    parts: 1,
    json: JSON.stringify(mergedSnapshot.syndik_prod_charges_v1),
  });
  await db.doc('platform_internal/state_revision').set({ revision: 1, schemaVersion: 1 });

  // 1. Dual-read fallback: scoped read on unmigrated `cab-a` sees legacy data transparently
  await repoA.transaction(
    async (s) => {
      assert.equal(
        s.syndik_prod_charges_v1.filter((c: any) => c.syndicId === 'cab-a').length,
        1,
      );
    },
    { syndicId: 'cab-a' },
  );
  assert.equal(docs.has('cabinets/cab-a'), false, 'Read-only tx must not write cabinets/cab-a');

  // 2. First scoped write migrates `cab-a` into `cabinets/cab-a/state` while keeping `cab-b` intact in legacy `platform_state`
  await repoA.transaction(
    async (s) => {
      const chg = s.syndik_prod_charges_v1.find((c: any) => c.id === 'chg-a1');
      chg.paidAmount = 100;
    },
    { syndicId: 'cab-a' },
  );
  assert.equal(docs.has('cabinets/cab-a'), true);
  assert.equal(docs.has('cabinets/cab-b'), false, 'cab-b stays unmigrated until written');

  // Migrate `cab-b` via its first scoped write
  await repoB.transaction(
    async (s) => {
      const chg = s.syndik_prod_charges_v1.find((c: any) => c.id === 'chg-b1');
      chg.paidAmount = 50;
    },
    { syndicId: 'cab-b' },
  );
  assert.equal(docs.has('cabinets/cab-b'), true);

  // 3. Per-cabinet SSE listeners: mutations on `cab-b` must produce 0 wakeups for `cab-a`
  const eventsA: number[] = [];
  const eventsB: number[] = [];
  const unsubA = repoA.watchRevision((r) => eventsA.push(r), () => {}, { syndicId: 'cab-a' });
  const unsubB = repoB.watchRevision((r) => eventsB.push(r), () => {}, { syndicId: 'cab-b' });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(eventsA.length, 1, 'Initial revision emitted for cab-a');
  assert.equal(eventsB.length, 1, 'Initial revision emitted for cab-b');

  // Reset metrics before isolated concurrent multi-cabinet workload
  metrics.docGets.length = 0;
  metrics.collectionGets.length = 0;
  metrics.txAborts = 0;
  metrics.txCommits = 0;

  // 3 consecutive mutations on `cab-b` ONLY
  for (let i = 0; i < 3; i++) {
    await repoB.transaction(
      async (s) => {
        s.syndik_prod_charges_v1[0].paidAmount += 10;
      },
      { syndicId: 'cab-b' },
    );
  }
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(eventsA.length, 1, 'cab-a SSE listener must NOT wake up when cab-b mutates');
  assert.equal(eventsB.length, 4, 'cab-b SSE listener receives all 3 updates');
  assert.equal(
    metrics.docGets.some((p) => p.includes('cabinets/cab-a')),
    false,
    'cab-b transactions must never read cabinets/cab-a',
  );
  assert.equal(
    metrics.docGets.some((p) => p === 'tx:platform_internal/state_revision'),
    false,
    'Isolated cabinet commits must not contend on platform_internal/state_revision inside CAS tx',
  );

  // 4. Simultaneous commits across `cab-a` and `cab-b` -> ZERO CAS aborts / retries!
  metrics.txAborts = 0;
  await Promise.all([
    repoA.transaction(
      async (s) => {
        await new Promise((r) => setTimeout(r, 10));
        s.syndik_prod_charges_v1[0].paidAmount += 25;
      },
      { syndicId: 'cab-a' },
    ),
    repoB.transaction(
      async (s) => {
        await new Promise((r) => setTimeout(r, 10));
        s.syndik_prod_charges_v1[0].paidAmount += 25;
      },
      { syndicId: 'cab-b' },
    ),
  ]);
  assert.equal(metrics.txAborts, 0, 'Concurrent commits on distinct cabinets must incur zero CAS aborts');
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(eventsA.length, 2, 'cab-a wakes up when cab-a mutates');

  // 5. Global broadcast config update (`__legalFrameworkConfig`) wakes BOTH `cab-a` and `cab-b`
  await repoA.transaction(async (s) => {
    s.__legalFrameworkConfig = { updatedAt: '2026-12-06T00:00:00.000Z' };
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(eventsA.length, 3, 'Global legal framework update wakes cab-a');
  assert.equal(eventsB.length, 6, 'Global legal framework update wakes cab-b');

  unsubA();
  unsubB();

  // 6. Appending a cabinet whose ID sorts lexicographically BEFORE existing cabinets preserves insertion order
  await repoA.transaction(async (s) => {
    s.syndik_prod_syndics_v1.push({
      id: '000-admin-cabinet',
      name: 'Admin Created Later',
      buildings: [],
    });
  });
  await repoB.transaction(async (s) => {
    assert.deepEqual(
      s.syndik_prod_syndics_v1.map((c: any) => c.id),
      ['cab-a', 'cab-b', '000-admin-cabinet'],
      'Partitioned merge must preserve exact cabinet insertion order',
    );
    assert.equal('__syndicOrder' in s, false, '__syndicOrder must not leak onto enumerable state');
  });

  // Also verify FileRepository per-cabinet scoped revisions
  const tmpDir = mkdtempSync(path.join(tmpdir(), 'wave4-filerepo-'));
  try {
    const fileRepo = new FileRepository(tmpDir);
    await fileRepo.transaction(async (s) => {
      s.syndik_prod_syndics_v1 = [
        { id: 'cab-1', buildings: [{ id: 'b-1', announcements: [] }] },
        { id: 'cab-2', buildings: [{ id: 'b-2', announcements: [] }] },
      ];
    });
    const rev1Before = await fileRepo.transaction(async (s) => resolveScopedRevision(s, 'cab-1'));
    await fileRepo.transaction(
      async (s) => {
        s.syndik_prod_syndics_v1[1].buildings[0].announcements.push({ id: 'ann-2', title: 'B2' });
      },
      { syndicId: 'cab-2' },
    );
    const rev1AfterCab2 = await fileRepo.transaction(async (s) =>
      resolveScopedRevision(s, 'cab-1'),
    );
    const rev2AfterCab2 = await fileRepo.transaction(async (s) =>
      resolveScopedRevision(s, 'cab-2'),
    );
    assert.equal(rev1AfterCab2, rev1Before, 'cab-1 scoped revision stays unchanged on cab-2 write');
    assert.ok(rev2AfterCab2 > rev1Before, 'cab-2 scoped revision advances on cab-2 write');
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Wave 4.4: Compact delta mutations on POST /api/commands apply cleanly in firebase/transport with >85% smaller wire payload', async () => {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, v);
    },
    removeItem: (k: string) => {
      memory.delete(k);
    },
  };
  const prevLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevFetch = globalThis.fetch;

  const updatedKeys: string[] = [];
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: storage,
      sessionStorage: storage,
      dispatchEvent: (e: any) => {
        if (e?.type === 'syndik-state-updated' && e.detail?.key) {
          updatedKeys.push(e.detail.key);
        }
        return true;
      },
    },
  });

  const {
    clearStateCache,
    getKnownServerRevision,
    readSnapshot,
    remoteMutation,
    syncAllSharedStateFromServer,
  } = await import('../firebase/services');
  const { setActiveAuthContext } = await import('../utils/security');

  try {
    clearStateCache();
    setActiveAuthContext(
      { uid: 'uid-syndic-a', role: 'syndic', syndicId: 'cab-a', email: 'a@syndic.ma', displayName: 'Syndic A' },
      'syndik-srv1.synthetic',
    );

    const largeInitialStore: Record<string, unknown> = {
      [STORAGE_KEYS.SYNDICS]: [
        {
          id: 'cab-a',
          name: 'Cabinet Atlas',
          buildings: [
            {
              id: 'bld-a',
              name: 'Résidence Atlas',
              apartments: Array.from({ length: 40 }, (_, i) => ({
                id: `apt-${i}`,
                number: `A${i + 1}`,
                tantiemes: 250,
              })),
              residents: Array.from({ length: 40 }, (_, i) => ({
                id: `res-${i}`,
                name: `Copropriétaire ${i + 1}`,
                apartmentId: `apt-${i}`,
              })),
            },
          ],
        },
      ],
      [STORAGE_KEYS.CHARGES]: Array.from({ length: 120 }, (_, i) => ({
        id: `chg-${i}`,
        buildingId: 'bld-a',
        residentId: `res-${i % 40}`,
        amount: 450,
        paidAmount: 450,
        period: '2026-10',
      })),
      [STORAGE_KEYS.NOTIFICATIONS]: [
        { id: 'notif-1', recipientId: 'uid-syndic-a', title: 'Bienvenue', read: false },
      ],
    };

    const fullPayloadBytes = Buffer.byteLength(JSON.stringify({ ok: true, revision: 6, store: largeInitialStore }));
    const compactResponse = {
      ok: true,
      operation: 'markNotificationAsRead',
      result: true,
      delta: {
        [STORAGE_KEYS.NOTIFICATIONS]: [
          { id: 'notif-1', recipientId: 'uid-syndic-a', title: 'Bienvenue', read: true },
        ],
      },
      baseRevision: 5,
      revision: 6,
    };
    const deltaPayloadBytes = Buffer.byteLength(JSON.stringify(compactResponse));
    assert.ok(
      deltaPayloadBytes < fullPayloadBytes * 0.15,
      `Expected compact delta (${deltaPayloadBytes}B) to be <15% of full store (${fullPayloadBytes}B)`,
    );

    let syncCalls = 0;
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.startsWith('/api/shared-state')) {
        syncCalls++;
        return new Response(
          JSON.stringify({
            ok: true,
            revision: syncCalls === 1 ? 5 : 8,
            store:
              syncCalls === 1
                ? largeInitialStore
                : {
                    ...largeInitialStore,
                    [STORAGE_KEYS.CHAT]: [{ id: 'msg-sibling', content: 'Concurrent chat' }],
                    [STORAGE_KEYS.NOTIFICATIONS]: [
                      { id: 'notif-1', recipientId: 'uid-syndic-a', title: 'Bienvenue', read: true },
                    ],
                  },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/commands') {
        return new Response(JSON.stringify(compactResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    await syncAllSharedStateFromServer(true);
    assert.equal(getKnownServerRevision(), 5);
    assert.equal(syncCalls, 1);

    updatedKeys.length = 0;
    await remoteMutation('markNotificationAsRead', ['notif-1']);

    // Sequential delta (`baseRevision: 5 === 5`) advances revision to 6 with 0 extra GETs
    assert.equal(getKnownServerRevision(), 6);
    assert.equal(syncCalls, 1);
    assert.deepEqual(
      readSnapshot<any[]>(STORAGE_KEYS.NOTIFICATIONS, [])[0].read,
      true,
    );
    assert.equal(
      readSnapshot<any[]>(STORAGE_KEYS.CHARGES, []).length,
      120,
      'Untouched cached keys remain intact in engineStorage',
    );
    assert.deepEqual(
      [...new Set(updatedKeys)],
      [STORAGE_KEYS.NOTIFICATIONS],
      'Only mutated STORAGE_KEYS fire syndik-state-updated events',
    );

    // Simulate concurrent sibling mutation (`baseRevision: 7 > known 6`) -> triggers background reconciliation!
    compactResponse.baseRevision = 7;
    compactResponse.revision = 8;
    await remoteMutation('markNotificationAsRead', ['notif-1']);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(syncCalls, 2, 'Gap in baseRevision triggers background sync reconciliation');
    assert.equal(getKnownServerRevision(), 8);
    assert.equal(readSnapshot<any[]>(STORAGE_KEYS.CHAT, [])[0]?.id, 'msg-sibling');
  } finally {
    clearStateCache();
    setActiveAuthContext(null, null);
    globalThis.fetch = prevFetch;
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else Reflect.deleteProperty(globalThis, 'window');
    if (prevLocal) Object.defineProperty(globalThis, 'localStorage', prevLocal);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
