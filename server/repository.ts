import { assertFileLifecycle, GENERATION_RETENTION } from './lifecycle';
import { validateProductionEnvironment } from './productionConfig';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { AsyncLocalStorage } from 'node:async_hooks';
import { isDeepStrictEqual } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, open, rename, rm, stat, utimes } from 'node:fs/promises';
import { watch } from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldPath, type Firestore } from 'firebase-admin/firestore';
import { dependencyFailure } from './dependencyErrors';
import { cloneDetached } from './domain/state';
import {
  computeChangedCabinetIds,
  didBroadcastConfigChange,
  INTERNAL_REVISION_KEYS,
  mergePlatformAndCabinets,
  resolveScopedRevision,
  splitStateIntoPartitions,
  stampScopedMapEntries,
  stripMigratedFromPlatform,
} from './tenantPartition';

export type State = Record<string, any>;

export interface TransactionOptions {
  syndicId?: string;
}

export interface WatchRevisionOptions {
  syndicId?: string;
}

const context = new AsyncLocalStorage<State>();

export function assertOutsideTransaction() {
  if (context.getStore()) {
    throw new Error('External identity mutations are forbidden inside repository transactions');
  }
}

export function currentState(): State {
  const state = context.getStore();
  if (!state) throw new Error('No database transaction');
  return state;
}

export const sharedState = new Proxy({} as State, {
  get: (_, key: string) => currentState()[key],
  set: (_, key: string, value) => {
    currentState()[key] = value;
    return true;
  },
  deleteProperty: (_, key: string) => delete currentState()[key],
  has: (_, key: string) => key in currentState(),
  ownKeys: () => Reflect.ownKeys(currentState()),
  getOwnPropertyDescriptor: (_, key) => ({
    enumerable: true,
    configurable: true,
    writable: true,
    value: currentState()[String(key)],
  }),
});

export interface StateRepository {
  transaction<T>(run: (state: State) => Promise<T>, options?: TransactionOptions): Promise<T>;
  readRevision?(): Promise<number>;
  cleanupGenerations?(now?: number): Promise<unknown>;
  watchRevision?(
    onRevision: (revision: number) => void,
    onError: (error: Error) => void,
    options?: WatchRevisionOptions,
  ): () => void;
}

export class FileRepository implements StateRepository {
  constructor(public directory: string) {}

  async readRevision(): Promise<number> {
    try {
      const state = JSON.parse(await readFile(path.join(this.directory, 'shared-state.json'), 'utf8'));
      return Number(state?.__revision) || 0;
    } catch (error: any) {
      if (error?.code === 'ENOENT') return 0;
      throw new Error('Unreadable database; restore a verified backup');
    }
  }

  async cleanupGenerations(now = Date.now()) {
    return this.transaction(async () => {
      const { readdir } = await import('node:fs/promises');
      let deleted = 0;
      for (const name of await readdir(this.directory)) {
        if (deleted >= 100) break;
        if (!/^shared-state\.json\.[a-f0-9-]{36}\.tmp$/.test(name)) continue;
        const file = path.join(this.directory, name);
        const info = await stat(file);
        if (info.mtimeMs < now - GENERATION_RETENTION) {
          await rm(file);
          deleted++;
        }
      }
      return { deleted };
    });
  }

  watchRevision(
    onRevision: (revision: number) => void,
    onError: (error: Error) => void,
    options?: WatchRevisionOptions,
  ) {
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastEmitted = -1;
    const syndicId = options?.syndicId;

    const read = async () => {
      try {
        const state = JSON.parse(await readFile(path.join(this.directory, 'shared-state.json'), 'utf8'));
        const rev = resolveScopedRevision(state, syndicId);
        if (!closed && rev > lastEmitted) {
          lastEmitted = rev;
          onRevision(rev);
        }
      } catch (error: any) {
        if (!closed && error.code === 'ENOENT' && lastEmitted < 0) {
          lastEmitted = 0;
          onRevision(0);
        } else if (!closed && error.code !== 'ENOENT') {
          onError(error);
        }
      }
    };

    const watcher = watch(this.directory, (_event, file) => {
      if (file && String(file) !== 'shared-state.json') return;
      clearTimeout(timer);
      timer = setTimeout(() => void read(), 30);
    });
    watcher.on('error', onError);
    void read();
    return () => {
      closed = true;
      clearTimeout(timer);
      watcher.close();
    };
  }

  async transaction<T>(run: (state: State) => Promise<T>, options?: TransactionOptions): Promise<T> {
    await mkdir(this.directory, { recursive: true });
    const lock = path.join(this.directory, '.state-lock');
    let acquired = false;
    for (let i = 0; i < 300; i++) {
      try {
        await mkdir(lock);
        acquired = true;
        break;
      } catch (error: any) {
        if (error.code !== 'EEXIST') throw error;
        const info = await stat(lock).catch(() => null);
        if (info && Date.now() - info.mtimeMs > 60000) {
          await rm(lock, { recursive: true, force: true });
          continue;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    if (!acquired) throw new Error('Database busy; retry');
    // Heartbeat: keep the lock's mtime fresh so long transactions are never
    // mistaken for stale locks (60s threshold above) and stolen mid-write.
    const heartbeat = setInterval(() => {
      const now = new Date();
      void utimes(lock, now, now).catch(() => {});
    }, 10000);
    heartbeat.unref?.();
    try {
      const file = path.join(this.directory, 'shared-state.json');
      let state: State = {};
      try {
        state = JSON.parse(await readFile(file, 'utf8'));
      } catch (error: any) {
        if (error.code !== 'ENOENT') {
          throw new Error('Unreadable database; restore a verified backup');
        }
      }
      const revision = Number(state.__revision) || 0;
      const beforeObj = cloneDetached(state);
      const beforeJson = JSON.stringify(state);
      const result = await context.run(state, () => run(state));
      const afterJson = JSON.stringify(state);
      if (afterJson === beforeJson) return result;
      assertFileLifecycle(state, beforeObj);

      const changedCabinets = computeChangedCabinetIds(beforeObj, state);
      const broadcastChanged = didBroadcastConfigChange(beforeObj, state);
      const prevCabRevs: Record<string, number> =
        state.__cabinetRevisions && typeof state.__cabinetRevisions === 'object'
          ? { ...state.__cabinetRevisions }
          : { __baseline: revision };
      const baseline = Number(prevCabRevs.__baseline ?? revision) || 0;
      prevCabRevs.__baseline = baseline;

      for (const list of [beforeObj.syndik_prod_syndics_v1, state.syndik_prod_syndics_v1]) {
        for (const s of Array.isArray(list) ? list : []) {
          if (s?.id && !(s.id in prevCabRevs)) {
            prevCabRevs[s.id] = baseline;
          }
        }
      }
      if (options?.syndicId && !(options.syndicId in prevCabRevs)) {
        prevCabRevs[options.syndicId] = baseline;
      }
      for (const changedId of changedCabinets) {
        prevCabRevs[changedId] = (Number(prevCabRevs[changedId] ?? baseline) || 0) + 1;
      }
      if (broadcastChanged) {
        state.__broadcastRevision = (Number(state.__broadcastRevision) || 0) + 1;
      }
      state.__revision = revision + 1;
      state.__cabinetRevisions = prevCabRevs;
      state.__cabinetRevisionSnapshotGlobal = state.__revision;

      const temporary = `${file}.${randomUUID()}.tmp`;
      const handle = await open(temporary, 'wx', 0o600);
      try {
        await handle.writeFile(JSON.stringify(state));
        await handle.sync();
      } finally {
        await handle.close();
      }
      // CAS guard: if another writer committed meanwhile, abort instead of
      // silently overwriting their revision (lost update).
      const onDisk = await readFile(file, 'utf8').then(
        (raw) => Number(JSON.parse(raw).__revision) || 0,
        (error: any) => (error.code === 'ENOENT' ? 0 : Promise.reject(error)),
      );
      if (onDisk !== revision) {
        await rm(temporary, { force: true });
        throw new Error('Concurrent write detected; retry');
      }
      await rename(temporary, file);
      const dir = await open(this.directory, 'r');
      try {
        await dir.sync();
      } finally {
        await dir.close();
      }
      return result;
    } finally {
      clearInterval(heartbeat);
      await rm(lock, { recursive: true, force: true });
    }
  }
}

// Independent, bounded JSON records avoid Firestore document limits, even for
// nested building ledgers. Per-cabinet revision documents isolate tenant writers.
function encode(state: State) {
  const rows = new Map<string, any>();
  function put(group: string, id: string, value: any) {
    const hash = createHash('sha256').update(`${group}\0${id}`).digest('hex');
    const json = JSON.stringify(value);
    const chunks: string[] = [];
    for (let start = 0; start < json.length; ) {
      let end = Math.min(start + 60000, json.length);
      // Firestore encodes each string as UTF-8; never split an emoji surrogate pair.
      if (end < json.length && /[\uD800-\uDBFF]/.test(json[end - 1])) end--;
      chunks.push(json.slice(start, end));
      start = end;
    }
    const parts = chunks.length;
    for (let part = 0; part < parts; part++) {
      rows.set(`${hash}_${part}`, {
        group,
        id,
        part,
        parts,
        json: chunks[part],
      });
    }
  }
  function walk(value: any, location: string): any {
    if (Array.isArray(value)) {
      if (
        value.length <= 8 ||
        !value.every((v) => v && typeof v === 'object' && !Array.isArray(v))
      ) {
        return value.map((v, i) => walk(v, `${location}/${i}`));
      }
      const order: string[] = [];
      const group = `list:${location}`;
      const identities = value.map((item, index) =>
        String(
          item.id ||
            item.uid ||
            item.apartmentId ||
            (item.residentId
              ? `${item.residentId}:${item.apartmentNumber || ''}`
              : index),
        ),
      );
      const repeated = new Set(identities).size !== identities.length;
      const occurrences = new Map<string, number>();
      for (const [index, item] of value.entries()) {
        const candidate = identities[index];
        const occurrence = occurrences.get(candidate) || 0;
        occurrences.set(candidate, occurrence + 1);
        // Repeated residents in history/metadata are valid JSON. Storage keys must
        // preserve every entry without treating a resident ID as a unique event ID.
        const id = repeated ? JSON.stringify([candidate, occurrence]) : candidate;
        order.push(id);
        put(group, id, walk(item, `${location}/${id}`));
      }
      return { __list: group, order };
    }
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, walk(v, `${location}/${k}`)]),
      );
    }
    return value;
  }
  for (const [key, value] of Object.entries(cloneDetached(state))) {
    if (INTERNAL_REVISION_KEYS.has(key)) continue;
    if (
      key.startsWith('__') &&
      value &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      for (const [id, item] of Object.entries(value)) {
        put(`map:${key}`, id, walk(item, `${key}/${id}`));
      }
      put('root', key, { __map: `map:${key}`, order: Object.keys(value) });
    } else {
      put('root', key, walk(value, key));
    }
  }
  return rows;
}

function decode(rows: any[], revision: number): State {
  const chunks = new Map<string, any[]>();
  const groups = new Map<string, Map<string, any>>();
  for (const row of rows) {
    const key = `${row.group}\0${row.id}`;
    chunks.set(key, [...(chunks.get(key) || []), row]);
  }
  for (const parts of chunks.values()) {
    parts.sort((a, b) => a.part - b.part);
    if (parts.length !== parts[0].parts) {
      throw new Error('Incomplete database record');
    }
    const group = groups.get(parts[0].group) || new Map();
    groups.set(parts[0].group, group);
    group.set(parts[0].id, JSON.parse(parts.map((p) => p.json).join('')));
  }
  function resolve(value: any): any {
    if (Array.isArray(value)) return value.map(resolve);
    if (value && typeof value === 'object') {
      if (value.__list || value.__map) {
        const group = groups.get(value.__list || value.__map) || new Map();
        const pairs = value.order.map((id: string) => {
          if (!group.has(id)) throw new Error('Missing database record');
          return [id, resolve(group.get(id))];
        });
        return value.__map
          ? Object.fromEntries(pairs)
          : pairs.map((p: any[]) => p[1]);
      }
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, resolve(v)]),
      );
    }
    return value;
  }
  return {
    ...Object.fromEntries(
      [...(groups.get('root') || new Map())].map(([k, v]) => [k, resolve(v)]),
    ),
    __revision: revision,
  };
}

function measureDiff(oldRows: Map<string, any>, nextRows: Map<string, any>) {
  let writes = 0;
  let bytes = 0;
  for (const [id, value] of nextRows) {
    if (!isDeepStrictEqual(oldRows.get(id), value)) {
      writes++;
      bytes += Buffer.byteLength(JSON.stringify(value));
    }
  }
  for (const id of oldRows.keys()) {
    if (!nextRows.has(id)) writes++;
  }
  return { changed: writes > 0, writes, bytes };
}

export class RevisionChanged extends Error {}

interface LoadedCabinetMeta {
  id: string;
  exists: boolean;
  deleted: boolean;
  revision: number;
  generation?: string;
  rawMeta?: Record<string, any>;
  rows: Map<string, any>;
}

export class FirestoreRepository implements StateRepository {
  private db: Firestore;

  constructor(databaseId: string, dbOverride?: Firestore) {
    this.db =
      dbOverride || getFirestore(getApps()[0] || initializeApp(), databaseId);
  }

  private async stageGeneration(
    generationsCollectionPath: string,
    nextRows: Map<string, any>,
  ): Promise<string> {
    const generation = randomUUID();
    const parent = this.db.doc(`${generationsCollectionPath}/${generation}`);
    await parent.create({
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      complete: false,
      status: 'staging',
    });
    let rows: [string, any][] = [];
    let size = 0;
    const flush = async () => {
      if (!rows.length) return;
      const pending = rows;
      await this.db.runTransaction(async (tx) => {
        const marker = await tx.get(parent);
        if (!marker.exists || marker.data()?.status === 'deleting') {
          throw new RevisionChanged();
        }
        for (const [id, value] of pending) {
          tx.set(parent.collection('records').doc(id), value);
        }
        tx.update(parent, { updatedAt: new Date().toISOString() });
      });
      rows = [];
      size = 0;
    };
    for (const [id, value] of nextRows) {
      const length = Buffer.byteLength(JSON.stringify(value));
      if (rows.length >= 400 || size + length > 6 * 1024 * 1024) {
        await flush();
      }
      rows.push([id, value]);
      size += length;
    }
    await flush();
    await this.db.runTransaction(async (tx) => {
      const marker = await tx.get(parent);
      if (!marker.exists || marker.data()?.status === 'deleting') {
        throw new RevisionChanged();
      }
      tx.update(parent, {
        complete: true,
        records: nextRows.size,
        updatedAt: new Date().toISOString(),
      });
    });
    return generation;
  }

  async cleanupGenerations(now = Date.now()) {
    const control = this.db.doc('platform_internal/lifecycle_gc');
    const cursors = (await control.get()).data() || {};
    let discovery = this.db
      .collectionGroup('records')
      .orderBy(FieldPath.documentId())
      .select()
      .limit(100);
    if (cursors.discoveryCursor) {
      discovery = discovery.startAfter(this.db.doc(cursors.discoveryCursor));
    }
    const discovered = await discovery.get();
    const parents = new Map(
      discovered.docs
        .filter(
          (d) =>
            d.ref.path.startsWith('platform_generations/') ||
            /^cabinets\/[^/]+\/generations\//.test(d.ref.path),
        )
        .map((d) => [d.ref.parent.parent!.path, d.ref.parent.parent!]),
    );
    for (const parent of parents.values()) {
      await this.db.runTransaction(async (tx) => {
        const marker = await tx.get(parent);
        if (!marker.exists) {
          tx.create(parent, {
            createdAt: new Date(now).toISOString(),
            updatedAt: new Date(now).toISOString(),
            status: 'legacy-discovered',
            complete: false,
          });
        }
      });
    }
    let query = this.db
      .collection('platform_generations')
      .orderBy(FieldPath.documentId())
      .limit(10);
    if (cursors.generationCursor) {
      query = query.startAfter(cursors.generationCursor);
    }
    const candidates = await query.get();
    let deleted = 0;
    let reclaimed = 0;
    let lastCursor = '';
    for (const candidate of candidates.docs) {
      if (deleted >= 100) break;
      const claimed = await this.db.runTransaction(async (tx) => {
        const active = await tx.get(this.db.doc('platform_internal/state_revision'));
        const marker = await tx.get(candidate.ref);
        const data = marker.data();
        if (!data || active.data()?.generation === candidate.id) return false;
        const age = Date.parse(data.updatedAt || data.createdAt);
        if (data.status !== 'deleting' && (!Number.isFinite(age) || age > now - GENERATION_RETENTION)) {
          return false;
        }
        tx.update(candidate.ref, { status: 'deleting' });
        return true;
      });
      if (!claimed) {
        lastCursor = candidate.id;
        continue;
      }
      const rows = await candidate.ref.collection('records').limit(100 - deleted).get();
      if (rows.empty) {
        await candidate.ref.delete();
        reclaimed++;
        lastCursor = candidate.id;
      } else {
        const batch = this.db.batch();
        for (const row of rows.docs) batch.delete(row.ref);
        await batch.commit();
        deleted += rows.size;
        break;
      }
    }

    let lastCabinetCursor = String(cursors.cabinetCursor || '');
    let cabDocsEmpty = false;
    if (deleted < 100) {
      let cabQuery = this.db
        .collection('cabinets')
        .orderBy(FieldPath.documentId())
        .limit(5);
      if (cursors.cabinetCursor) {
        cabQuery = cabQuery.startAfter(cursors.cabinetCursor);
      }
      const cabDocs = await cabQuery.get();
      cabDocsEmpty = cabDocs.empty;
      let scannedCabinets = 0;
      for (const cabDoc of cabDocs.docs) {
        if (deleted >= 100) break;
        scannedCabinets++;
        const cabGenerations = await cabDoc.ref
          .collection('generations')
          .orderBy(FieldPath.documentId())
          .limit(50)
          .get();
        let partialCabinet = false;
        for (const candidate of cabGenerations.docs) {
          if (deleted >= 100) {
            partialCabinet = true;
            break;
          }
          const claimed = await this.db.runTransaction(async (tx) => {
            const activeCab = await tx.get(cabDoc.ref);
            const marker = await tx.get(candidate.ref);
            const data = marker.data();
            if (!data || activeCab.data()?.generation === candidate.id) return false;
            const age = Date.parse(data.updatedAt || data.createdAt);
            if (
              data.status !== 'deleting' &&
              (!Number.isFinite(age) || age > now - GENERATION_RETENTION)
            ) {
              return false;
            }
            tx.update(candidate.ref, { status: 'deleting' });
            return true;
          });
          if (!claimed) continue;
          const rows = await candidate.ref
            .collection('records')
            .limit(100 - deleted)
            .get();
          if (rows.empty) {
            await candidate.ref.delete();
            reclaimed++;
          } else {
            const batch = this.db.batch();
            for (const row of rows.docs) batch.delete(row.ref);
            await batch.commit();
            deleted += rows.size;
            partialCabinet = true;
            break;
          }
        }
        if (partialCabinet) break;
        lastCabinetCursor = cabDoc.id;
      }
      if (cabDocsEmpty || (scannedCabinets === cabDocs.size && cabDocs.size < 5 && lastCabinetCursor === cabDocs.docs.at(-1)?.id)) {
        lastCabinetCursor = '';
      }
    }

    await control.set(
      {
        discoveryCursor: discovered.empty ? '' : discovered.docs.at(-1)!.ref.path,
        generationCursor: candidates.empty ? '' : lastCursor,
        cabinetCursor: cabDocsEmpty ? '' : lastCabinetCursor,
      },
      { merge: true },
    );
    return { scanned: candidates.size, discovered: discovered.size, deleted, reclaimed };
  }

  watchRevision(
    onRevision: (revision: number) => void,
    onError: (error: Error) => void,
    options?: WatchRevisionOptions,
  ) {
    const syndicId = options?.syndicId;
    if (syndicId) {
      let cabRev = 0;
      let broadcastRev = 0;
      let cabReady = false;
      let broadcastReady = false;
      let lastEmitted = -1;
      const emit = () => {
        if (!cabReady || !broadcastReady) return;
        const next = cabRev + broadcastRev;
        if (next > lastEmitted) {
          lastEmitted = next;
          onRevision(next);
        }
      };
      const unsubCab = this.db.doc(`cabinets/${syndicId}`).onSnapshot((snap) => {
        cabRev = Number(snap.data()?.revision) || 0;
        cabReady = true;
        emit();
      }, onError);
      const unsubBroadcast = this.db
        .doc('platform_internal/broadcast_revision')
        .onSnapshot((snap) => {
          broadcastRev = Number(snap.data()?.revision) || 0;
          broadcastReady = true;
          emit();
        }, onError);
      return () => {
        unsubCab();
        unsubBroadcast();
      };
    }

    let platRev = 0;
    let cabSum = 0;
    let platReady = false;
    let cabsReady = false;
    let lastEmitted = -1;
    const emitGlobal = () => {
      if (!platReady || !cabsReady) return;
      const total = platRev + cabSum;
      if (total > lastEmitted) {
        lastEmitted = total;
        onRevision(total);
      }
    };
    const unsubPlat = this.db
      .doc('platform_internal/state_revision')
      .onSnapshot((snap) => {
        platRev = Number(snap.data()?.revision) || 0;
        platReady = true;
        emitGlobal();
      }, onError);
    const unsubCabs = this.db.collection('cabinets').onSnapshot((snap) => {
      let sum = 0;
      for (const doc of snap.docs) {
        sum += Number(doc.data()?.revision) || 0;
      }
      cabSum = sum;
      cabsReady = true;
      emitGlobal();
    }, onError);
    return () => {
      unsubPlat();
      unsubCabs();
    };
  }

  async readRevision(): Promise<number> {
    try {
      const [meta, cabs] = await Promise.all([
        this.db.doc('platform_internal/state_revision').get(),
        this.db.collection('cabinets').select('revision').get(),
      ]);
      let total = Number(meta.data()?.revision) || 0;
      for (const doc of cabs.docs) {
        total += Number(doc.data()?.revision) || 0;
      }
      return total;
    } catch (error: any) {
      if (typeof error?.code === 'number' && !error?.rejected && !error?.status) {
        throw dependencyFailure('database', error);
      }
      throw error;
    }
  }

  async transaction<T>(run: (state: State) => Promise<T>, options?: TransactionOptions): Promise<T> {
    try {
      for (let attempt = 0; attempt < 12; attempt++) {
        try {
          if (options?.syndicId) {
            return await this.attemptScopedTransaction(options.syndicId, run);
          }
          return await this.attemptUnscopedTransaction(run);
        } catch (error: any) {
          if (!(error instanceof RevisionChanged) && error?.code !== 10) throw error;
          if (attempt === 11) {
            throw dependencyFailure('database', new Error('Concurrent writers: retry the request.'));
          }
          await new Promise((resolve) =>
            setTimeout(resolve, Math.min(25 * (attempt + 1), 250) + Math.random() * 25),
          );
        }
      }
      throw new Error('Database transaction exhausted');
    } catch (error: any) {
      if (typeof error?.code === 'number' && !error?.rejected && !error?.status) {
        throw dependencyFailure('database', error);
      }
      throw error;
    }
  }

  private async attemptScopedTransaction<T>(
    syndicId: string,
    run: (state: State) => Promise<T>,
  ): Promise<T> {
    const cabRef = this.db.doc(`cabinets/${syndicId}`);
    const platRef = this.db.doc('platform_internal/state_revision');
    const broadcastRef = this.db.doc('platform_internal/broadcast_revision');

    const [cabMeta, platMeta, broadcastMeta] = await Promise.all([
      cabRef.get(),
      platRef.get(),
      broadcastRef.get(),
    ]);

    const cabExists = Boolean(cabMeta.exists && !cabMeta.data()?.deleted);
    const cabRev = Number(cabMeta.data()?.revision) || 0;
    const cabGen = cabMeta.data()?.generation as string | undefined;
    const platRev = Number(platMeta.data()?.revision) || 0;
    const platGen = platMeta.data()?.generation as string | undefined;
    const broadcastRev = Number(broadcastMeta.data()?.revision) || 0;

    const cabLocation = cabGen
      ? `cabinets/${syndicId}/generations/${cabGen}/records`
      : `cabinets/${syndicId}/state`;
    const platLocation = platGen
      ? `platform_generations/${platGen}/records`
      : 'platform_state';

    const [cabSnap, platSnap] = await Promise.all([
      cabExists ? this.db.collection(cabLocation).get() : Promise.resolve({ docs: [] as any[] }),
      this.db.collection(platLocation).get(),
    ]);

    const [obsCab, obsPlat, obsBroadcast] = await Promise.all([
      cabRef.get(),
      platRef.get(),
      broadcastRef.get(),
    ]);
    if (
      Boolean(obsCab.exists && !obsCab.data()?.deleted) !== cabExists ||
      (Number(obsCab.data()?.revision) || 0) !== cabRev ||
      obsCab.data()?.generation !== cabGen ||
      (Number(obsPlat.data()?.revision) || 0) !== platRev ||
      obsPlat.data()?.generation !== platGen ||
      (Number(obsBroadcast.data()?.revision) || 0) !== broadcastRev
    ) {
      throw new RevisionChanged();
    }

    const oldCabRows = new Map<string, any>(cabSnap.docs.map((d: any) => [d.id, d.data()]));
    const oldPlatRows = new Map<string, any>(platSnap.docs.map((d: any) => [d.id, d.data()]));
    const rawPlatform = decode([...oldPlatRows.values()], platRev);
    const migratedMap = cabExists
      ? new Map<string, State>([[syndicId, decode([...oldCabRows.values()], cabRev)]])
      : new Map<string, State>();

    const combinedRevision = platRev + cabRev;
    const state = mergePlatformAndCabinets(rawPlatform, migratedMap, combinedRevision);
    const initialCabRev = cabExists ? cabRev : combinedRevision;
    state.__cabinetRevisions = { [syndicId]: initialCabRev };
    state.__broadcastRevision = broadcastRev;
    state.__cabinetRevisionSnapshotGlobal = combinedRevision;

    const beforeState = cloneDetached(state);
    const result = await context.run(state, () => run(state));
    if (isDeepStrictEqual(state, beforeState)) return result;

    assertFileLifecycle(state, beforeState);
    stampScopedMapEntries(beforeState, state, syndicId);

    const beforeSyndicIds = new Set<string>(
      (Array.isArray(beforeState.syndik_prod_syndics_v1)
        ? beforeState.syndik_prod_syndics_v1
        : []
      )
        .map((s: any) => s?.id)
        .filter(Boolean),
    );
    const targetIds = new Set<string>([syndicId]);
    for (const s of Array.isArray(state.syndik_prod_syndics_v1)
      ? state.syndik_prod_syndics_v1
      : []) {
      if (s?.id && !beforeSyndicIds.has(s.id)) targetIds.add(s.id);
    }

    const { platformState: nextPlatform, cabinets: nextCabinets } = splitStateIntoPartitions(
      state,
      targetIds,
    );
    const baselinePlatform = cabExists
      ? stripMigratedFromPlatform(rawPlatform, migratedMap)
      : (() => {
          const copy = cloneDetached(rawPlatform);
          delete copy.__revision;
          return copy;
        })();

    const extraCabinetsCreated = [...nextCabinets.keys()].some((id) => id !== syndicId);
    const migratingOutOfLegacy = !cabExists && nextCabinets.has(syndicId);
    const platformChanged =
      migratingOutOfLegacy ||
      extraCabinetsCreated ||
      !isDeepStrictEqual(baselinePlatform, nextPlatform);

    const cabDeleted = cabExists && !nextCabinets.has(syndicId);
    const nextCabSlice = nextCabinets.get(syndicId) || {};
    const nextCabRows = cabDeleted ? new Map<string, any>() : encode(nextCabSlice);
    const cabDiff = measureDiff(oldCabRows, nextCabRows);
    const cabChanged = (!cabExists && nextCabinets.has(syndicId)) || cabDeleted || cabDiff.changed;

    // Fast isolated path: ONLY this cabinet's partition changed -> commit strictly on `cabinets/{syndicId}`!
    if (!platformChanged && cabChanged) {
      let nextCabGen: string | undefined;
      if (!cabDeleted && (cabDiff.writes + 1 > 450 || cabDiff.bytes > 7 * 1024 * 1024)) {
        nextCabGen = await this.stageGeneration(`cabinets/${syndicId}/generations`, nextCabRows);
      } else if (cabDeleted && oldCabRows.size > 450) {
        nextCabGen = await this.stageGeneration(`cabinets/${syndicId}/generations`, nextCabRows);
      }
      const nextCabRev = initialCabRev + 1;
      await this.db.runTransaction(
        async (tx) => {
          const currentCab = await tx.get(cabRef);
          if (
            Boolean(currentCab.exists && !currentCab.data()?.deleted) !== cabExists ||
            (Number(currentCab.data()?.revision) || 0) !== cabRev ||
            currentCab.data()?.generation !== cabGen
          ) {
            throw new RevisionChanged();
          }
          if (nextCabGen) {
            const marker = await tx.get(
              this.db.doc(`cabinets/${syndicId}/generations/${nextCabGen}`),
            );
            if (!marker.exists || !marker.data()?.complete || marker.data()?.status === 'deleting') {
              throw new RevisionChanged();
            }
          } else {
            for (const id of oldCabRows.keys()) {
              if (!nextCabRows.has(id)) tx.delete(this.db.doc(`${cabLocation}/${id}`));
            }
            for (const [id, value] of nextCabRows) {
              if (!isDeepStrictEqual(oldCabRows.get(id), value)) {
                tx.set(this.db.doc(`${cabLocation}/${id}`), value);
              }
            }
          }
          const baseMeta = { ...(cabMeta.data() || {}) };
          if (!nextCabGen && !cabGen) delete baseMeta.generation;
          tx.set(cabRef, {
            ...baseMeta,
            ...(nextCabGen ? { generation: nextCabGen } : {}),
            deleted: cabDeleted,
            revision: nextCabRev,
            schemaVersion: 2,
          });
        },
        { maxAttempts: 1 },
      );

      state.__revision = platRev + nextCabRev;
      state.__cabinetRevisions = { [syndicId]: nextCabRev };
      state.__broadcastRevision = broadcastRev;
      state.__cabinetRevisionSnapshotGlobal = state.__revision;
      return result;
    }

    // Dual-partition atomic commit (first-write migration from legacy `platform_state` or platform-account mutation)
    const nextPlatRows = encode(nextPlatform);
    const platDiff = measureDiff(oldPlatRows, nextPlatRows);
    const broadcastChanged = didBroadcastConfigChange(beforeState, state);

    const extraCabinetEntries = [...nextCabinets.entries()]
      .filter(([id]) => id !== syndicId)
      .map(([id, slice]) => ({ id, rows: encode(slice) }));

    let totalInlineOps =
      (cabChanged ? cabDiff.writes + 1 : 0) +
      (platDiff.changed ? platDiff.writes + 1 : 1) +
      extraCabinetEntries.reduce((s, e) => s + e.rows.size + 1, 0);
    let totalInlineBytes =
      (cabChanged ? cabDiff.bytes : 0) + platDiff.bytes;

    let nextCabGen: string | undefined;
    if (cabChanged && (cabDiff.writes > 400 || cabDiff.bytes > 6 * 1024 * 1024 || totalInlineOps > 440 || totalInlineBytes > 6.5 * 1024 * 1024)) {
      nextCabGen = await this.stageGeneration(`cabinets/${syndicId}/generations`, nextCabRows);
      totalInlineOps -= cabDiff.writes;
      totalInlineBytes -= cabDiff.bytes;
    }

    let nextPlatGen: string | undefined;
    if (platDiff.writes > 400 || platDiff.bytes > 6 * 1024 * 1024 || totalInlineOps > 440 || totalInlineBytes > 6.5 * 1024 * 1024) {
      nextPlatGen = await this.stageGeneration('platform_generations', nextPlatRows);
    }

    const extraStagedGens = new Map<string, string>();
    for (const extra of extraCabinetEntries) {
      if (extra.rows.size > 200) {
        extraStagedGens.set(
          extra.id,
          await this.stageGeneration(`cabinets/${extra.id}/generations`, extra.rows),
        );
      }
    }

    const nextCabRev = cabChanged ? initialCabRev + 1 : initialCabRev;
    const nextPlatRev = platRev + 1;
    const nextBroadcastRev = broadcastChanged ? broadcastRev + 1 : broadcastRev;

    await this.db.runTransaction(
      async (tx) => {
        const [curCab, curPlat, curBroadcast] = await Promise.all([
          tx.get(cabRef),
          tx.get(platRef),
          tx.get(broadcastRef),
        ]);
        if (
          Boolean(curCab.exists && !curCab.data()?.deleted) !== cabExists ||
          (Number(curCab.data()?.revision) || 0) !== cabRev ||
          curCab.data()?.generation !== cabGen ||
          (Number(curPlat.data()?.revision) || 0) !== platRev ||
          curPlat.data()?.generation !== platGen ||
          (Number(curBroadcast.data()?.revision) || 0) !== broadcastRev
        ) {
          throw new RevisionChanged();
        }
        for (const extra of extraCabinetEntries) {
          const snap = await tx.get(this.db.doc(`cabinets/${extra.id}`));
          if (snap.exists && !snap.data()?.deleted) throw new RevisionChanged();
        }
        if (nextCabGen) {
          const m = await tx.get(this.db.doc(`cabinets/${syndicId}/generations/${nextCabGen}`));
          if (!m.exists || !m.data()?.complete || m.data()?.status === 'deleting') {
            throw new RevisionChanged();
          }
        }
        if (nextPlatGen) {
          const m = await tx.get(this.db.doc(`platform_generations/${nextPlatGen}`));
          if (!m.exists || !m.data()?.complete || m.data()?.status === 'deleting') {
            throw new RevisionChanged();
          }
        }

        if (cabChanged) {
          if (!nextCabGen) {
            const writeLoc = cabExists ? cabLocation : `cabinets/${syndicId}/state`;
            for (const id of oldCabRows.keys()) {
              if (!nextCabRows.has(id)) tx.delete(this.db.doc(`${writeLoc}/${id}`));
            }
            for (const [id, value] of nextCabRows) {
              if (!isDeepStrictEqual(oldCabRows.get(id), value)) {
                tx.set(this.db.doc(`${writeLoc}/${id}`), value);
              }
            }
          }
          tx.set(cabRef, {
            ...(cabMeta.data() || {}),
            ...(nextCabGen ? { generation: nextCabGen } : {}),
            deleted: cabDeleted,
            revision: nextCabRev,
            schemaVersion: 2,
          });
        }

        for (const extra of extraCabinetEntries) {
          const gen = extraStagedGens.get(extra.id);
          if (!gen) {
            for (const [id, value] of extra.rows) {
              tx.set(this.db.doc(`cabinets/${extra.id}/state/${id}`), value);
            }
          }
          tx.set(this.db.doc(`cabinets/${extra.id}`), {
            ...(gen ? { generation: gen } : {}),
            deleted: false,
            revision: 1,
            schemaVersion: 2,
          });
        }

        if (!nextPlatGen) {
          for (const id of oldPlatRows.keys()) {
            if (!nextPlatRows.has(id)) tx.delete(this.db.doc(`${platLocation}/${id}`));
          }
          for (const [id, value] of nextPlatRows) {
            if (!isDeepStrictEqual(oldPlatRows.get(id), value)) {
              tx.set(this.db.doc(`${platLocation}/${id}`), value);
            }
          }
        }
        tx.set(platRef, {
          ...(platMeta.data() || {}),
          ...(nextPlatGen ? { generation: nextPlatGen } : {}),
          revision: nextPlatRev,
          schemaVersion: 2,
        });
        if (broadcastChanged) {
          tx.set(broadcastRef, { revision: nextBroadcastRev });
        }
      },
      { maxAttempts: 1 },
    );

    state.__revision = nextPlatRev + nextCabRev + extraCabinetEntries.length;
    state.__cabinetRevisions = {
      [syndicId]: nextCabRev,
      ...Object.fromEntries(extraCabinetEntries.map((e) => [e.id, 1])),
    };
    state.__broadcastRevision = nextBroadcastRev;
    state.__cabinetRevisionSnapshotGlobal = state.__revision;
    return result;
  }

  private async attemptUnscopedTransaction<T>(run: (state: State) => Promise<T>): Promise<T> {
    const platRef = this.db.doc('platform_internal/state_revision');
    const broadcastRef = this.db.doc('platform_internal/broadcast_revision');

    const [platMeta, broadcastMeta, cabCol] = await Promise.all([
      platRef.get(),
      broadcastRef.get(),
      this.db.collection('cabinets').get(),
    ]);

    const platRev = Number(platMeta.data()?.revision) || 0;
    const platGen = platMeta.data()?.generation as string | undefined;
    const broadcastRev = Number(broadcastMeta.data()?.revision) || 0;
    const platLocation = platGen
      ? `platform_generations/${platGen}/records`
      : 'platform_state';

    const loadedCabs = new Map<string, LoadedCabinetMeta>();
    for (const doc of cabCol.docs) {
      const data = doc.data() || {};
      loadedCabs.set(doc.id, {
        id: doc.id,
        exists: true,
        deleted: Boolean(data.deleted),
        revision: Number(data.revision) || 0,
        generation: data.generation as string | undefined,
        rawMeta: data,
        rows: new Map(),
      });
    }

    const activeCabMetas = [...loadedCabs.values()].filter((c) => !c.deleted);
    const [platSnap, ...cabSnaps] = await Promise.all([
      this.db.collection(platLocation).get(),
      ...activeCabMetas.map((c) =>
        this.db
          .collection(
            c.generation
              ? `cabinets/${c.id}/generations/${c.generation}/records`
              : `cabinets/${c.id}/state`,
          )
          .get(),
      ),
    ]);

    const [obsPlat, obsBroadcast, obsCabCol] = await Promise.all([
      platRef.get(),
      broadcastRef.get(),
      this.db.collection('cabinets').get(),
    ]);
    if (
      (Number(obsPlat.data()?.revision) || 0) !== platRev ||
      obsPlat.data()?.generation !== platGen ||
      (Number(obsBroadcast.data()?.revision) || 0) !== broadcastRev ||
      obsCabCol.size !== cabCol.size
    ) {
      throw new RevisionChanged();
    }
    for (const obsDoc of obsCabCol.docs) {
      const prev = loadedCabs.get(obsDoc.id);
      const d = obsDoc.data() || {};
      if (
        !prev ||
        Boolean(d.deleted) !== prev.deleted ||
        (Number(d.revision) || 0) !== prev.revision ||
        d.generation !== prev.generation
      ) {
        throw new RevisionChanged();
      }
    }

    const oldPlatRows = new Map<string, any>(platSnap.docs.map((d) => [d.id, d.data()]));
    const activeSlices = new Map<string, State>();
    const cabRevsObj: Record<string, number> = {};
    let cabRevSum = 0;

    for (const c of loadedCabs.values()) {
      cabRevSum += c.revision;
      if (!c.deleted) cabRevsObj[c.id] = c.revision;
    }
    for (const [idx, c] of activeCabMetas.entries()) {
      const snap = cabSnaps[idx];
      c.rows = new Map<string, any>(snap.docs.map((d) => [d.id, d.data()]));
      activeSlices.set(c.id, decode([...c.rows.values()], c.revision));
    }

    const rawPlatform = decode([...oldPlatRows.values()], platRev);
    const globalRevision = platRev + cabRevSum;
    const state = mergePlatformAndCabinets(rawPlatform, activeSlices, globalRevision);
    state.__cabinetRevisions = cabRevsObj;
    state.__broadcastRevision = broadcastRev;
    state.__cabinetRevisionSnapshotGlobal = globalRevision;

    const beforeState = cloneDetached(state);
    const result = await context.run(state, () => run(state));
    if (isDeepStrictEqual(state, beforeState)) return result;

    assertFileLifecycle(state, beforeState);

    const { platformState: nextPlatform, cabinets: nextCabinets } = splitStateIntoPartitions(state);
    const nextPlatRows = encode(nextPlatform);
    const platDiff = measureDiff(oldPlatRows, nextPlatRows);
    const broadcastChanged = didBroadcastConfigChange(beforeState, state);

    interface CabinetCommitPlan {
      id: string;
      prev?: LoadedCabinetMeta;
      deleted: boolean;
      oldRows: Map<string, any>;
      nextRows: Map<string, any>;
      diff: ReturnType<typeof measureDiff>;
      changed: boolean;
      nextRev: number;
      stagedGen?: string;
    }

    const allCabIds = new Set<string>([...loadedCabs.keys(), ...nextCabinets.keys()]);
    const cabPlans: CabinetCommitPlan[] = [];
    for (const id of allCabIds) {
      const prev = loadedCabs.get(id);
      const wasActive = Boolean(prev && !prev.deleted);
      const nowActive = nextCabinets.has(id);
      if (!wasActive && !nowActive) continue;
      const oldRows = wasActive ? prev!.rows : new Map<string, any>();
      const nextRows = nowActive ? encode(nextCabinets.get(id)!) : new Map<string, any>();
      const diff = measureDiff(oldRows, nextRows);
      const changed = wasActive !== nowActive || diff.changed;
      cabPlans.push({
        id,
        prev,
        deleted: !nowActive,
        oldRows,
        nextRows,
        diff,
        changed,
        nextRev: changed ? (prev?.revision || 0) + 1 : prev?.revision || 0,
      });
    }

    const changedCabPlans = cabPlans.filter((p) => p.changed);
    let totalInlineWrites =
      (platDiff.changed ? platDiff.writes : 0) +
      changedCabPlans.reduce((sum, p) => sum + p.diff.writes + 1, 0) +
      2;
    let totalInlineBytes =
      platDiff.bytes + changedCabPlans.reduce((sum, p) => sum + p.diff.bytes, 0);

    // Stage bulk generations whenever a single partition or total transaction exceeds Firestore limits
    for (const plan of [...changedCabPlans].sort((a, b) => b.diff.writes - a.diff.writes)) {
      if (
        plan.diff.writes > 400 ||
        plan.diff.bytes > 6 * 1024 * 1024 ||
        totalInlineWrites > 440 ||
        totalInlineBytes > 6.5 * 1024 * 1024
      ) {
        plan.stagedGen = await this.stageGeneration(
          `cabinets/${plan.id}/generations`,
          plan.nextRows,
        );
        totalInlineWrites -= plan.diff.writes;
        totalInlineBytes -= plan.diff.bytes;
      }
    }

    let nextPlatGen: string | undefined;
    if (
      platDiff.writes > 400 ||
      platDiff.bytes > 6 * 1024 * 1024 ||
      totalInlineWrites > 440 ||
      totalInlineBytes > 6.5 * 1024 * 1024
    ) {
      nextPlatGen = await this.stageGeneration('platform_generations', nextPlatRows);
    }

    const nextPlatRev =
      platDiff.changed || changedCabPlans.length === 0 ? platRev + 1 : platRev;
    const nextBroadcastRev = broadcastChanged ? broadcastRev + 1 : broadcastRev;

    await this.db.runTransaction(
      async (tx) => {
        const [curPlat, curBroadcast, ...curCabs] = await Promise.all([
          tx.get(platRef),
          tx.get(broadcastRef),
          ...changedCabPlans.map((p) => tx.get(this.db.doc(`cabinets/${p.id}`))),
        ]);
        if (
          (Number(curPlat.data()?.revision) || 0) !== platRev ||
          curPlat.data()?.generation !== platGen ||
          (Number(curBroadcast.data()?.revision) || 0) !== broadcastRev
        ) {
          throw new RevisionChanged();
        }
        for (const [idx, plan] of changedCabPlans.entries()) {
          const snap = curCabs[idx];
          const exists = snap.exists;
          const d = snap.data() || {};
          if (plan.prev) {
            if (
              !exists ||
              Boolean(d.deleted) !== plan.prev.deleted ||
              (Number(d.revision) || 0) !== plan.prev.revision ||
              d.generation !== plan.prev.generation
            ) {
              throw new RevisionChanged();
            }
          } else if (exists && !d.deleted) {
            throw new RevisionChanged();
          }
          if (plan.stagedGen) {
            const m = await tx.get(
              this.db.doc(`cabinets/${plan.id}/generations/${plan.stagedGen}`),
            );
            if (!m.exists || !m.data()?.complete || m.data()?.status === 'deleting') {
              throw new RevisionChanged();
            }
          }
        }
        if (nextPlatGen) {
          const m = await tx.get(this.db.doc(`platform_generations/${nextPlatGen}`));
          if (!m.exists || !m.data()?.complete || m.data()?.status === 'deleting') {
            throw new RevisionChanged();
          }
        }

        for (const plan of changedCabPlans) {
          const prevGen = plan.prev && !plan.prev.deleted ? plan.prev.generation : undefined;
          const writeLoc = prevGen
            ? `cabinets/${plan.id}/generations/${prevGen}/records`
            : `cabinets/${plan.id}/state`;
          if (!plan.stagedGen) {
            for (const id of plan.oldRows.keys()) {
              if (!plan.nextRows.has(id)) tx.delete(this.db.doc(`${writeLoc}/${id}`));
            }
            for (const [id, value] of plan.nextRows) {
              if (!isDeepStrictEqual(plan.oldRows.get(id), value)) {
                tx.set(this.db.doc(`${writeLoc}/${id}`), value);
              }
            }
          }
          const baseMeta = { ...(plan.prev?.rawMeta || {}) };
          if (!plan.stagedGen && plan.prev?.deleted) delete baseMeta.generation;
          tx.set(this.db.doc(`cabinets/${plan.id}`), {
            ...baseMeta,
            ...(plan.stagedGen ? { generation: plan.stagedGen } : {}),
            deleted: plan.deleted,
            revision: plan.nextRev,
            schemaVersion: 2,
          });
        }

        if (platDiff.changed || nextPlatRev !== platRev) {
          if (!nextPlatGen) {
            for (const id of oldPlatRows.keys()) {
              if (!nextPlatRows.has(id)) tx.delete(this.db.doc(`${platLocation}/${id}`));
            }
            for (const [id, value] of nextPlatRows) {
              if (!isDeepStrictEqual(oldPlatRows.get(id), value)) {
                tx.set(this.db.doc(`${platLocation}/${id}`), value);
              }
            }
          }
          tx.set(platRef, {
            ...(platMeta.data() || {}),
            ...(nextPlatGen ? { generation: nextPlatGen } : {}),
            revision: nextPlatRev,
            schemaVersion: 2,
          });
        }

        if (broadcastChanged) {
          tx.set(broadcastRef, { revision: nextBroadcastRev });
        }
      },
      { maxAttempts: 1 },
    );

    let nextCabRevSum = 0;
    const nextCabRevsObj: Record<string, number> = {};
    const planById = new Map(cabPlans.map((p) => [p.id, p]));
    for (const [id, prev] of loadedCabs) {
      const plan = planById.get(id);
      const rev = plan ? plan.nextRev : prev.revision;
      nextCabRevSum += rev;
      if (!(plan ? plan.deleted : prev.deleted)) nextCabRevsObj[id] = rev;
    }
    for (const plan of cabPlans) {
      if (!loadedCabs.has(plan.id)) {
        nextCabRevSum += plan.nextRev;
        if (!plan.deleted) nextCabRevsObj[plan.id] = plan.nextRev;
      }
    }

    state.__revision = nextPlatRev + nextCabRevSum;
    state.__cabinetRevisions = nextCabRevsObj;
    state.__broadcastRevision = nextBroadcastRev;
    state.__cabinetRevisionSnapshotGlobal = state.__revision;
    return result;
  }
}

export function createRepository(): StateRepository {
  validateProductionEnvironment();
  const mode =
    process.env.SYNDIK_STATE_BACKEND ||
    (process.env.NODE_ENV === 'production' ? 'firestore' : 'file');
  if (mode === 'firestore') {
    return new FirestoreRepository(
      process.env.FIRESTORE_DATABASE_ID ||
        firebaseConfig.firestoreDatabaseId ||
        '(default)',
    );
  }
  return new FileRepository(
    process.env.SYNDIK_DATA_DIR || path.resolve('.data'),
  );
}
