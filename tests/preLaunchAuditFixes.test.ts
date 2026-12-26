import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { pruneOperationReceipts, OPERATION_RETENTION } from '../server/lifecycle';
import {
  deliverPushOutbox,
  queuePushNotification,
  registerDeviceToken,
} from '../server/pushNotifications';
import { generateSubscriptionInvoicePDF } from '../services/pdf/subscriptionPdf';
import { hashPasswordSync } from '../utils/security';

const ROOT = resolve(import.meta.dirname, '..');

async function getFreePort(): Promise<number> {
  return new Promise((resolvePort) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as { port: number }).port;
      srv.close(() => resolvePort(port));
    });
  });
}

test('F-05: pruneOperationReceipts prunes expired sent/exhausted __pushOutbox items and deliverPushOutbox keeps completion tenant-scoped', async () => {
  const now = Date.now();
  const expiredIso = new Date(now - OPERATION_RETENTION - 86_400_000).toISOString();
  const freshIso = new Date(now - 60_000).toISOString();

  const state: Record<string, any> = {
    __lifecycle: { legacyAcceptedUntil: 0 },
    __pushOutbox: {
      oldSent: { id: 'oldSent', uid: 'u1', status: 'sent', attempts: 1, createdAt: expiredIso },
      oldExhausted: { id: 'oldExhausted', uid: 'u1', status: 'failed', attempts: 5, createdAt: expiredIso },
      oldStillRetrying: { id: 'oldStillRetrying', uid: 'u1', status: 'failed', attempts: 2, createdAt: expiredIso },
      recentSent: { id: 'recentSent', uid: 'u1', status: 'sent', attempts: 1, createdAt: freshIso },
    },
  };

  pruneOperationReceipts(state, now);
  assert.deepEqual(Object.keys(state.__pushOutbox).sort(), ['oldStillRetrying', 'recentSent']);

  // Verify deliverPushOutbox passes { syndicId } to both claim and completion transactions when no invalid tokens exist
  const txOptionsObserved: Array<{ syndicId?: string } | undefined> = [];
  const repoState: Record<string, any> = {};
  registerDeviceToken(repoState, {
    uid: 'res-1',
    token: 'fcm_valid_device_token_1234567890',
    platform: 'android',
  });
  queuePushNotification(repoState, {
    uid: 'res-1',
    title: 'Quittance disponible',
    body: 'Votre quittance PDF a été émise.',
    type: 'info',
    link: '/resident',
  });

  const mockRepo = {
    async transaction<T>(
      run: (s: Record<string, any>) => Promise<T>,
      options?: { syndicId?: string },
    ): Promise<T> {
      txOptionsObserved.push(options);
      return run(repoState);
    },
  };

  const result = await deliverPushOutbox(
    mockRepo,
    5,
    async () => ({ successCount: 1, failureCount: 0, invalidTokens: [] }),
    { syndicId: 'cab-scoped-1' },
  );
  assert.equal(result.processed, 1);
  assert.equal(result.delivered, 1);
  // Claim + completion + next-iteration empty check all stay tenant-scoped
  assert.ok(txOptionsObserved.length >= 2);
  for (const opt of txOptionsObserved) {
    assert.deepEqual(opt, { syndicId: 'cab-scoped-1' });
  }
});

test('F-08, F-11 & F-12: headless PDF generation writes zero root PDFs, functions lockfile exists, and iOS Info.plist targets arm64', () => {
  const beforePdfs = readdirSync(ROOT).filter((f) => f.endsWith('.pdf'));
  assert.deepEqual(beforePdfs, [], 'Repository root should not contain tracked PDF artifacts');

  const doc = generateSubscriptionInvoicePDF(
    {
      id: 'pay-headless-test',
      syndicId: 'cab-1',
      syndicName: 'Cabinet Test',
      plan: 'professional',
      months: 1,
      reference: 'REF-TEST-001',
      amount: 390,
      method: 'virement',
      invoiceNumber: 'FAC-2026-9999',
      createdAt: '2026-12-26T00:00:00.000Z',
      recordedBy: 'admin-1',
    },
    { id: 'cab-1', name: 'Cabinet Test' } as any,
  );
  assert.ok(doc.output().startsWith('%PDF-'));

  const afterPdfs = readdirSync(ROOT).filter((f) => f.endsWith('.pdf'));
  assert.deepEqual(afterPdfs, [], 'Headless unit tests must never write Facture_*.pdf into repo root');

  const fnLockPath = join(ROOT, 'functions', 'package-lock.json');
  assert.equal(existsSync(fnLockPath), true, 'functions/package-lock.json must exist for deterministic Cloud Build deploys');
  const fnLock = JSON.parse(readFileSync(fnLockPath, 'utf8'));
  assert.ok(fnLock.packages?.['node_modules/firebase-functions'], 'functions lockfile pins firebase-functions');
  assert.ok(fnLock.packages?.['node_modules/firebase-admin'], 'functions lockfile pins firebase-admin');

  const infoPlist = readFileSync(join(ROOT, 'ios', 'App', 'App', 'Info.plist'), 'utf8');
  assert.doesNotMatch(infoPlist, /<string>armv7<\/string>/);
  assert.match(infoPlist, /<key>UIRequiredDeviceCapabilities<\/key>\s*<array>\s*<string>arm64<\/string>\s*<\/array>/);
});

test('F-01, F-02 & F-10: live server blocks over-capacity PayPal downgrades upfront and fulfills CNDP account deletions while preserving ledgers', async () => {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dataDir = mkdtempSync(join(tmpdir(), 'syndik-prelaunch-audit-'));
  const secret = randomBytes(32).toString('hex');

  const adminEmail = 'admin@syndicunion.ma';
  const syndicEmail = 'cabinet.5blds@example.ma';
  const residentEmail = 'resident.cndp@example.ma';
  const password = 'StrongPassword#2026!';

  const initialState = {
    __revision: 10,
    __platformBillingConfig: {
      paypal: {
        enabled: true,
        env: 'sandbox',
        checkoutMode: 'standard',
        clientId: 'paypal-client-id-test',
        currency: 'EUR',
        madPerUnit: 10,
      },
    },
    syndik_prod_registered_users_v1: [
      {
        uid: 'admin-1',
        email: adminEmail,
        passwordHash: hashPasswordSync(password, adminEmail),
        profile: {
          uid: 'admin-1',
          email: adminEmail,
          role: 'admin',
          displayName: 'Super Admin',
          emailVerified: true,
        },
      },
      {
        uid: 'syndic-owner-1',
        email: syndicEmail,
        passwordHash: hashPasswordSync(password, syndicEmail),
        profile: {
          uid: 'syndic-owner-1',
          email: syndicEmail,
          role: 'syndic',
          syndicId: 'cab-5blds',
          displayName: 'Cabinet Cinq Immeubles',
          emailVerified: true,
        },
      },
    ],
    syndik_prod_resident_accounts_v1: [
      {
        uid: 'user-res-r1',
        residentId: 'r1',
        email: residentEmail,
        syndicId: 'cab-5blds',
        buildingId: 'bld-1',
        apartmentId: 'apt-1',
        passwordHash: hashPasswordSync(password, residentEmail),
        mustChangePassword: false,
        profile: {
          uid: 'user-res-r1',
          residentId: 'r1',
          email: residentEmail,
          role: 'resident',
          syndicId: 'cab-5blds',
          buildingId: 'bld-1',
          emailVerified: true,
        },
      },
    ],
    syndik_prod_syndics_v1: [
      {
        id: 'cab-5blds',
        name: 'Cabinet Cinq Immeubles',
        email: syndicEmail,
        createdBy: 'syndic-owner-1',
        subscriptionPlan: 'professional',
        subscriptionStatus: 'active',
        subscriptionExpiry: new Date(Date.now() + 15 * 86_400_000).toISOString(),
        buildings: Array.from({ length: 5 }, (_, idx) => ({
          id: `bld-${idx + 1}`,
          syndicId: 'cab-5blds',
          name: `Résidence Atlas ${idx + 1}`,
          address: `${idx + 1} Bd Anfa`,
          city: 'Casablanca',
          monthlySyndicFees: 250,
          reserveFundRate: 5,
          apartments: [
            {
              id: `apt-${idx + 1}`,
              buildingId: `bld-${idx + 1}`,
              number: 'A1',
              floor: 1,
              area: 80,
              tantiemes: 1000,
              ownerId: idx === 0 ? 'r1' : null,
              tenantId: null,
              monthlyFees: 250,
            },
          ],
          residents:
            idx === 0
              ? [
                  {
                    id: 'r1',
                    name: 'Karim Bennani',
                    email: residentEmail,
                    phone: '+212600112233',
                    apartmentId: 'apt-1',
                    isOwner: true,
                    hasAccount: true,
                  },
                ]
              : [],
          announcements: [],
          documents: [],
          financials: { balance: 250, reserveFundBalance: 0, transactions: [] },
        })),
      },
    ],
    syndik_prod_charges_v1: [
      {
        id: 'chg-statutory-1',
        syndicId: 'cab-5blds',
        buildingId: 'bld-1',
        apartmentId: 'apt-1',
        residentId: 'r1',
        period: '2026-12',
        amount: 250,
        paidAmount: 250,
        status: 'paid',
        dueDate: '2026-12-05',
      },
    ],
    syndik_prod_quittances_v1: [
      {
        id: 'quit-statutory-1',
        syndicId: 'cab-5blds',
        buildingId: 'bld-1',
        residentId: 'r1',
        amount: 250,
        receiptNumber: 'Q-2026-0001',
        createdAt: '2026-12-05T10:00:00.000Z',
      },
    ],
  };

  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(dataDir, 'shared-state.json'), JSON.stringify(initialState));

  const child = spawn(
    process.execPath,
    ['--import', './tests/helpers/networkGuard.mjs', '--import', 'tsx', 'server.ts'],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: 'test',
        SYNDIK_AUTH_PROVIDER: 'legacy',
        SYNDIK_STATE_BACKEND: 'file',
        SYNDIK_DATA_DIR: dataDir,
        SYNDIK_SERVER_SECRET: secret,
        PAYPAL_CLIENT_SECRET: 'paypal-secret-test',
        SYNDIK_PUSH_ENABLED: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  try {
    await new Promise<void>((resolveReady, rejectReady) => {
      const timer = setTimeout(() => rejectReady(new Error('Server startup timeout')), 15_000);
      child.stdout.on('data', (chunk) => {
        if (String(chunk).includes('Server running')) {
          clearTimeout(timer);
          resolveReady();
        }
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        rejectReady(new Error(`Server exited early (${code})`));
      });
    });

    const login = async (identifier: string) => {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });
      assert.equal(r.status, 200);
      const body = (await r.json()) as { token: string };
      return body.token;
    };

    const syndicToken = await login(syndicEmail);
    const residentToken = await login(residentEmail);
    const adminToken = await login(adminEmail);

    // 1. F-01: PayPal create-order rejects starter downgrade (limit 4) for 5-building cabinet with 409 before network call
    const createOrderRes = await fetch(`${baseUrl}/api/subscription/paypal/create-order`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${syndicToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        syndicId: 'cab-5blds',
        plan: 'starter',
        months: 1,
      }),
    });
    assert.equal(createOrderRes.status, 409);
    const createOrderData = (await createOrderRes.json()) as { error: string };
    assert.match(createOrderData.error, /5 immeuble\(s\) actif\(s\).*limite de 4/);

    // 2. F-10 & F-02: Resident submits account deletion request; wrapped endpoint attaches X-Request-ID
    const delReqRes = await fetch(`${baseUrl}/api/account/deletion-request`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${residentToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        confirmEmail: residentEmail,
        reason: 'Vente de mon appartement',
      }),
    });
    assert.equal(delReqRes.status, 201);
    assert.ok(delReqRes.headers.get('x-request-id'), 'Wrapped deletion endpoint must emit X-Request-ID');
    const delReqBody = (await delReqRes.json()) as {
      ok: boolean;
      request: { id: string; status: string };
    };
    assert.equal(delReqBody.ok, true);
    const deletionId = delReqBody.request.id;

    // Non-admin cannot view admin deletion queue
    const forbiddenQueue = await fetch(`${baseUrl}/api/admin/account-deletions`, {
      headers: { Authorization: `Bearer ${syndicToken}` },
    });
    assert.equal(forbiddenQueue.status, 403);

    // Admin views pending deletion queue
    const adminQueueRes = await fetch(`${baseUrl}/api/admin/account-deletions?status=pending`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminQueueRes.status, 200);
    const adminQueueBody = (await adminQueueRes.json()) as {
      ok: boolean;
      pendingCount: number;
      requests: Array<{ id: string; email: string }>;
    };
    assert.equal(adminQueueBody.pendingCount, 1);
    assert.equal(adminQueueBody.requests[0]?.id, deletionId);
    assert.equal(adminQueueBody.requests[0]?.email, residentEmail);

    // Admin fulfills deletion request
    const completeRes = await fetch(
      `${baseUrl}/api/admin/account-deletions/${encodeURIComponent(deletionId)}/complete`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      },
    );
    assert.equal(completeRes.status, 200);
    const completeBody = (await completeRes.json()) as {
      ok: boolean;
      request: { status: string; email: string; completedBy: string };
    };
    assert.equal(completeBody.ok, true);
    assert.equal(completeBody.request.status, 'completed');
    assert.match(completeBody.request.email, /^deleted\+del_.*@redacted\.invalid$/);
    assert.equal(completeBody.request.completedBy, 'admin-1');

    // Resident's existing bearer session is immediately revoked (401)
    const revokedSessionCheck = await fetch(`${baseUrl}/api/shared-state`, {
      headers: { Authorization: `Bearer ${residentToken}` },
    });
    assert.equal(revokedSessionCheck.status, 401);

    // Statutory 10-year accounting records remain intact while resident PII is scrubbed
    const persisted = JSON.parse(readFileSync(join(dataDir, 'shared-state.json'), 'utf8'));
    assert.equal(persisted.syndik_prod_charges_v1.length, 1);
    assert.equal(persisted.syndik_prod_quittances_v1.length, 1);
    const residentDirEntry = persisted.syndik_prod_syndics_v1[0].buildings[0].residents[0];
    assert.equal(residentDirEntry.email, '');
    assert.equal(residentDirEntry.phone, '');
    assert.equal(residentDirEntry.hasAccount, false);
  } finally {
    child.kill('SIGTERM');
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('F-04: FirestoreRepository.cleanupGenerations reclaims abandoned cabinets/{id}/generations/* while preserving active and fresh snapshots', async () => {
  const { FirestoreRepository } = await import('../server/repository');
  const now = Date.now();
  const expiredIso = new Date(now - 3 * 86_400_000).toISOString();
  const freshIso = new Date(now - 60_000).toISOString();

  const docs = new Map<string, Record<string, any>>();
  docs.set('cabinets/cab-gc-1', { revision: 4, generation: 'active' });
  docs.set('cabinets/cab-gc-1/generations/active', { createdAt: expiredIso, updatedAt: expiredIso, complete: true });
  docs.set('cabinets/cab-gc-1/generations/active/records/r1', { ok: true });
  docs.set('cabinets/cab-gc-1/generations/fresh', { createdAt: freshIso, updatedAt: freshIso, complete: false });
  docs.set('cabinets/cab-gc-1/generations/fresh/records/r1', { ok: true });
  docs.set('cabinets/cab-gc-1/generations/abandoned', { createdAt: expiredIso, updatedAt: expiredIso, complete: false });
  docs.set('cabinets/cab-gc-1/generations/abandoned/records/r1', { ok: true });
  docs.set('cabinets/cab-gc-1/generations/abandoned/records/r2', { ok: true });

  const makeRef = (docPath: string): any => {
    const parts = docPath.split('/');
    const id = parts.at(-1)!;
    const parentCollPath = parts.slice(0, -1).join('/');
    const parentDocPath = parts.length >= 3 ? parts.slice(0, -2).join('/') : '';
    return {
      id,
      path: docPath,
      parent: {
        path: parentCollPath,
        parent: parentDocPath ? makeRef(parentDocPath) : null,
      },
      async get() {
        return {
          id,
          ref: makeRef(docPath),
          exists: docs.has(docPath),
          data: () => docs.get(docPath),
        };
      },
      async set(value: Record<string, any>, opts?: { merge?: boolean }) {
        const prev = opts?.merge ? docs.get(docPath) || {} : {};
        docs.set(docPath, { ...prev, ...value });
      },
      async delete() {
        docs.delete(docPath);
      },
      collection(sub: string) {
        return makeCollection(`${docPath}/${sub}`);
      },
    };
  };

  const makeQuery = (getPaths: () => string[]) => {
    let afterId = '';
    let maxDocs = Infinity;
    const query: any = {
      orderBy: () => query,
      select: () => query,
      startAfter: (cursor: any) => {
        afterId = typeof cursor === 'string' ? cursor : cursor.path || cursor.id;
        return query;
      },
      limit: (n: number) => {
        maxDocs = n;
        return query;
      },
      async get() {
        let matching = getPaths().sort();
        if (afterId) {
          matching = matching.filter((p) => {
            const key = afterId.includes('/') ? p : p.split('/').at(-1)!;
            return key > afterId;
          });
        }
        const sliced = matching.slice(0, maxDocs);
        const snapDocs = sliced.map((p) => ({
          id: p.split('/').at(-1)!,
          ref: makeRef(p),
          exists: true,
          data: () => docs.get(p),
        }));
        return {
          empty: snapDocs.length === 0,
          size: snapDocs.length,
          docs: snapDocs,
        };
      },
    };
    return query;
  };

  const makeCollection = (collPath: string) =>
    makeQuery(() => {
      const prefix = `${collPath}/`;
      return [...docs.keys()].filter((k) => {
        if (!k.startsWith(prefix)) return false;
        return !k.slice(prefix.length).includes('/');
      });
    });

  const mockDb = {
    doc: (p: string) => makeRef(p),
    collection: (p: string) => makeCollection(p),
    collectionGroup: (name: string) =>
      makeQuery(() =>
        [...docs.keys()].filter((k) => {
          const segs = k.split('/');
          return segs.length >= 2 && segs.at(-2) === name;
        }),
      ),
    batch() {
      const ops: Array<() => void> = [];
      return {
        delete(ref: any) {
          ops.push(() => docs.delete(ref.path));
        },
        async commit() {
          for (const op of ops) op();
        },
      };
    },
    async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      const pending: Array<() => void> = [];
      const tx = {
        async get(ref: any) {
          return ref.get();
        },
        create(ref: any, data: Record<string, any>) {
          pending.push(() => docs.set(ref.path, { ...data }));
        },
        update(ref: any, patch: Record<string, any>) {
          pending.push(() => {
            const cur = docs.get(ref.path);
            if (cur) docs.set(ref.path, { ...cur, ...patch });
          });
        },
      };
      const out = await fn(tx);
      for (const op of pending) op();
      return out;
    },
  };

  const runGc = FirestoreRepository.prototype.cleanupGenerations.bind({ db: mockDb });
  // Pass 1 deletes abandoned records; Pass 2 reclaims the empty abandoned generation marker doc
  const pass1 = await runGc(now);
  assert.equal(pass1.deleted, 2);
  assert.equal(docs.has('cabinets/cab-gc-1/generations/abandoned/records/r1'), false);
  assert.equal(docs.has('cabinets/cab-gc-1/generations/abandoned/records/r2'), false);

  const pass2 = await runGc(now);
  assert.equal(pass2.reclaimed, 1);
  assert.equal(docs.has('cabinets/cab-gc-1/generations/abandoned'), false);

  // Active and fresh cabinet generations and their records remain untouched
  assert.equal(docs.has('cabinets/cab-gc-1/generations/active'), true);
  assert.equal(docs.has('cabinets/cab-gc-1/generations/active/records/r1'), true);
  assert.equal(docs.has('cabinets/cab-gc-1/generations/fresh'), true);
  assert.equal(docs.has('cabinets/cab-gc-1/generations/fresh/records/r1'), true);
});

