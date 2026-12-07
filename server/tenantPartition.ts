import { isDeepStrictEqual } from 'node:util';
import type { State } from './repository';
import { cloneDetached } from './domain/state';

/**
 * Top-level state arrays whose records belong to a specific cabinet (`syndicId` or `buildingId`).
 */
export const TENANT_ARRAY_KEYS = [
  'syndik_prod_charges_v1',
  'syndik_prod_proofs_v1',
  'syndik_prod_payment_proofs_v1',
  'syndik_prod_quittances_v1',
  'syndik_prod_invoices_v1',
  'syndik_prod_ag_v1',
  'syndik_prod_prestataires_v1',
  'syndik_prod_maintenance_v1',
  'syndik_prod_chat_v1',
  'syndik_prod_marketplace_v1',
  'syndik_prod_notifications_v1',
  'syndik_prod_audit_v1',
  'syndik_prod_subscription_payments_v1',
  'syndik_prod_subscription_requests_v1',
] as const;

/**
 * Top-level internal maps whose entries can be partitioned per cabinet (`syndicId`).
 */
export const TENANT_MAP_KEYS = [
  '__files',
  '__closedPeriods',
  '__billingRuns',
  '__operations',
  '__outbox',
  '__pushOutbox',
] as const;

/**
 * Platform-wide configuration keys whose updates should broadcast a live refresh to all cabinets.
 */
export const BROADCAST_CONFIG_KEYS = [
  '__legalFrameworkConfig',
  '__platformBillingConfig',
  '__subscriptionPromos',
] as const;

/**
 * Internal revision metadata keys managed by repository implementations.
 */
export const INTERNAL_REVISION_KEYS = new Set([
  '__revision',
  '__cabinetRevisions',
  '__broadcastRevision',
  '__cabinetRevisionSnapshotGlobal',
]);

export interface CabinetLookupIndex {
  syndicIds: Set<string>;
  buildingToSyndic: Map<string, string>;
  recipientToSyndic: Map<string, string>;
}

export function buildCabinetLookupIndex(syndics: unknown): CabinetLookupIndex {
  const syndicIds = new Set<string>();
  const buildingToSyndic = new Map<string, string>();
  const recipientToSyndic = new Map<string, string>();
  const list = Array.isArray(syndics) ? syndics : [];

  for (const s of list) {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !s.id) continue;
    syndicIds.add(s.id);
    if (typeof s.createdBy === 'string' && s.createdBy) {
      recipientToSyndic.set(s.createdBy, s.id);
    }
    for (const b of Array.isArray(s.buildings) ? s.buildings : []) {
      if (!b || typeof b !== 'object' || typeof b.id !== 'string' || !b.id) continue;
      buildingToSyndic.set(b.id, s.id);
      for (const r of Array.isArray(b.residents) ? b.residents : []) {
        if (r && typeof r.id === 'string' && r.id) {
          recipientToSyndic.set(r.id, s.id);
          recipientToSyndic.set(`user-res-${r.id}`, s.id);
        }
      }
    }
  }

  return { syndicIds, buildingToSyndic, recipientToSyndic };
}

export function resolveItemSyndicId(
  item: Record<string, any> | null | undefined,
  index: CabinetLookupIndex,
): string | undefined {
  if (!item || typeof item !== 'object') return undefined;
  if (typeof item.syndicId === 'string' && index.syndicIds.has(item.syndicId)) {
    return item.syndicId;
  }
  const bId =
    typeof item.buildingId === 'string' && item.buildingId
      ? item.buildingId
      : typeof item.details?.buildingId === 'string'
        ? item.details.buildingId
        : undefined;
  if (bId && index.buildingToSyndic.has(bId)) {
    return index.buildingToSyndic.get(bId);
  }
  if (typeof item.recipientId === 'string' && index.recipientToSyndic.has(item.recipientId)) {
    return index.recipientToSyndic.get(item.recipientId);
  }
  if (typeof item.syndicId === 'string' && item.syndicId) {
    return index.syndicIds.has(item.syndicId) ? item.syndicId : undefined;
  }
  return undefined;
}

function parseActorScopeSyndic(
  actorScope: unknown,
  index: CabinetLookupIndex,
): string | undefined {
  if (typeof actorScope !== 'string' || !actorScope.startsWith('[')) return undefined;
  try {
    const parsed = JSON.parse(actorScope);
    if (!Array.isArray(parsed)) return undefined;
    const syndicId = typeof parsed[1] === 'string' ? parsed[1] : '';
    if (syndicId && index.syndicIds.has(syndicId)) return syndicId;
    const buildingId = typeof parsed[2] === 'string' ? parsed[2] : '';
    if (buildingId && index.buildingToSyndic.has(buildingId)) {
      return index.buildingToSyndic.get(buildingId);
    }
  } catch {
    // ignore malformed actorScope
  }
  return undefined;
}

export function resolveMapEntrySyndicId(
  mapKey: (typeof TENANT_MAP_KEYS)[number],
  entryKey: string,
  entryValue: any,
  index: CabinetLookupIndex,
): string | undefined {
  if (entryValue && typeof entryValue === 'object') {
    if (
      typeof entryValue.__partitionSyndicId === 'string' &&
      index.syndicIds.has(entryValue.__partitionSyndicId)
    ) {
      return entryValue.__partitionSyndicId;
    }
    if (typeof entryValue.syndicId === 'string' && index.syndicIds.has(entryValue.syndicId)) {
      return entryValue.syndicId;
    }
    if (
      typeof entryValue.buildingId === 'string' &&
      index.buildingToSyndic.has(entryValue.buildingId)
    ) {
      return index.buildingToSyndic.get(entryValue.buildingId);
    }
  }
  if (mapKey === '__closedPeriods' || mapKey === '__billingRuns') {
    const prefix = entryKey.split(':')[0];
    if (prefix && index.buildingToSyndic.has(prefix)) {
      return index.buildingToSyndic.get(prefix);
    }
  }
  if (mapKey === '__operations' && entryValue && typeof entryValue === 'object') {
    return parseActorScopeSyndic(entryValue.actorScope, index);
  }
  return undefined;
}

export interface PartitionedState {
  platformState: State;
  cabinets: Map<string, State>;
}

/**
 * Stamps newly queued map entries (`__operations`, `__outbox`, `__pushOutbox`) during a
 * cabinet-scoped transaction so they persist inside `cabinets/{syndicId}/state` without
 * touching `platform_state`.
 */
export function stampScopedMapEntries(
  before: State,
  after: State,
  syndicId: string,
): void {
  if (!syndicId) return;
  for (const mapKey of ['__operations', '__outbox', '__pushOutbox'] as const) {
    const afterMap = after[mapKey] as Record<string, any> | undefined;
    if (!afterMap || typeof afterMap !== 'object' || Array.isArray(afterMap)) continue;
    const beforeMap =
      before[mapKey] && typeof before[mapKey] === 'object' ? before[mapKey] : {};
    for (const [k, v] of Object.entries(afterMap)) {
      if (!v || typeof v !== 'object') continue;
      if (!(k in beforeMap) && !v.__partitionSyndicId) {
        v.__partitionSyndicId = syndicId;
      }
    }
  }
}

const SYNDIC_ORDER_SYMBOL: unique symbol = Symbol('syndik.syndicOrder');

/**
 * Partitions a combined `State` object into `platformState` and per-`syndicId` cabinet slices.
 * When `onlySyndicIds` is provided, only those cabinets are extracted into `cabinets` while any
 * legacy unmigrated sibling cabinets remain untouched in `platformState`.
 */
export function splitStateIntoPartitions(
  state: State,
  onlySyndicIds?: ReadonlySet<string>,
): PartitionedState {
  const platformState: State = {};
  const cabinets = new Map<string, State>();
  const syndicsList = Array.isArray(state.syndik_prod_syndics_v1)
    ? state.syndik_prod_syndics_v1
    : undefined;
  const index = buildCabinetLookupIndex(syndicsList);

  for (const id of index.syndicIds) {
    if (!onlySyndicIds || onlySyndicIds.has(id)) {
      cabinets.set(id, {});
    }
  }

  if (syndicsList) {
    const orphanSyndics: any[] = [];
    const visibleIds: string[] = [];
    for (const s of syndicsList) {
      if (s && typeof s === 'object' && typeof s.id === 'string' && s.id) {
        visibleIds.push(s.id);
      }
      if (s && typeof s === 'object' && typeof s.id === 'string' && cabinets.has(s.id)) {
        cabinets.get(s.id)!.syndik_prod_syndics_v1 = [cloneDetached(s)];
      } else {
        orphanSyndics.push(cloneDetached(s));
      }
    }
    platformState.syndik_prod_syndics_v1 = orphanSyndics;

    const prevOrder = (state as Record<symbol, string[] | null | undefined>)[
      SYNDIC_ORDER_SYMBOL
    ];
    if (!onlySyndicIds) {
      platformState.__syndicOrder = visibleIds;
    } else if (Array.isArray(prevOrder)) {
      const visibleSet = new Set(visibleIds);
      const nextOrder = prevOrder.filter(
        (id) => !onlySyndicIds.has(id) || visibleSet.has(id),
      );
      const existingSet = new Set(nextOrder);
      for (const id of visibleIds) {
        if (!existingSet.has(id)) {
          nextOrder.push(id);
          existingSet.add(id);
        }
      }
      platformState.__syndicOrder = nextOrder;
    } else if (orphanSyndics.length > 0 && visibleIds.length > 0) {
      platformState.__syndicOrder = visibleIds;
    }
  }

  const tenantArraySet = new Set<string>(TENANT_ARRAY_KEYS);
  const tenantMapSet = new Set<string>(TENANT_MAP_KEYS);

  for (const [key, value] of Object.entries(state)) {
    if (
      INTERNAL_REVISION_KEYS.has(key) ||
      key === 'syndik_prod_syndics_v1' ||
      key === '__syndicOrder'
    ) {
      continue;
    }
    if (value === undefined) continue;

    if (tenantArraySet.has(key) && Array.isArray(value)) {
      const platformRemainder: any[] = [];
      for (const item of value) {
        const ownerId = resolveItemSyndicId(item, index);
        if (ownerId && cabinets.has(ownerId)) {
          const slice = cabinets.get(ownerId)!;
          (slice[key] ??= []).push(cloneDetached(item));
        } else {
          platformRemainder.push(cloneDetached(item));
        }
      }
      platformState[key] = platformRemainder;
      continue;
    }

    if (
      tenantMapSet.has(key) &&
      value &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      const mapKey = key as (typeof TENANT_MAP_KEYS)[number];
      const platformMap: Record<string, any> = {};
      for (const [entryKey, entryVal] of Object.entries(value)) {
        const ownerId = resolveMapEntrySyndicId(mapKey, entryKey, entryVal, index);
        if (ownerId && cabinets.has(ownerId)) {
          const slice = cabinets.get(ownerId)!;
          (slice[key] ??= {})[entryKey] = cloneDetached(entryVal);
        } else {
          platformMap[entryKey] = cloneDetached(entryVal);
        }
      }
      platformState[key] = platformMap;
      continue;
    }

    platformState[key] = cloneDetached(value);
  }

  return { platformState, cabinets };
}

/**
 * Strips any legacy records belonging to `migratedSyndicIds` from `platformState` during
 * dual-read merge so migrated `cabinets/{syndicId}/state` partitions are always authoritative.
 */
export function stripMigratedFromPlatform(
  platformState: State,
  migratedSlices: ReadonlyMap<string, State>,
): State {
  if (migratedSlices.size === 0) return cloneDetached(platformState);

  // Build lookup across BOTH migrated cabinet slices and any legacy syndics in platformState
  const combinedSyndics: any[] = [];
  for (const slice of migratedSlices.values()) {
    if (Array.isArray(slice.syndik_prod_syndics_v1)) {
      combinedSyndics.push(...slice.syndik_prod_syndics_v1);
    }
  }
  if (Array.isArray(platformState.syndik_prod_syndics_v1)) {
    for (const s of platformState.syndik_prod_syndics_v1) {
      if (s?.id && !migratedSlices.has(s.id)) combinedSyndics.push(s);
    }
  }
  const index = buildCabinetLookupIndex(combinedSyndics);
  const tenantArraySet = new Set<string>(TENANT_ARRAY_KEYS);
  const tenantMapSet = new Set<string>(TENANT_MAP_KEYS);
  const cleaned: State = {};

  for (const [key, value] of Object.entries(platformState)) {
    if (INTERNAL_REVISION_KEYS.has(key)) continue;
    if (key === 'syndik_prod_syndics_v1' && Array.isArray(value)) {
      const kept = value.filter((s: any) => !s?.id || !migratedSlices.has(s.id));
      cleaned[key] = cloneDetached(kept);
      continue;
    }
    if (tenantArraySet.has(key) && Array.isArray(value)) {
      const kept = value.filter((item: any) => {
        const ownerId = resolveItemSyndicId(item, index);
        return !ownerId || !migratedSlices.has(ownerId);
      });
      cleaned[key] = cloneDetached(kept);
      continue;
    }
    if (
      tenantMapSet.has(key) &&
      value &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      const mapKey = key as (typeof TENANT_MAP_KEYS)[number];
      const keptMap: Record<string, any> = {};
      for (const [ek, ev] of Object.entries(value)) {
        const ownerId = resolveMapEntrySyndicId(mapKey, ek, ev, index);
        if (!ownerId || !migratedSlices.has(ownerId)) {
          keptMap[ek] = cloneDetached(ev);
        }
      }
      cleaned[key] = keptMap;
      continue;
    }
    cleaned[key] = cloneDetached(value);
  }
  return cleaned;
}

/**
 * Merges `platformState` and migrated `cabinetSlices` into a unified `State` view, preserving
 * dual-read fallback for any legacy cabinet data not yet migrated out of `platformState` as
 * well as the exact cabinet insertion order (`__syndicOrder`).
 */
export function mergePlatformAndCabinets(
  platformState: State,
  cabinetSlices: ReadonlyMap<string, State>,
  revision: number,
): State {
  const savedOrder = Array.isArray(platformState.__syndicOrder)
    ? (platformState.__syndicOrder.filter(
        (id: unknown): id is string => typeof id === 'string' && id.length > 0,
      ) as string[])
    : null;
  const merged = stripMigratedFromPlatform(platformState, cabinetSlices);
  delete merged.__syndicOrder;

  const orderRank = new Map<string, number>();
  if (savedOrder) {
    for (const [idx, id] of savedOrder.entries()) {
      if (!orderRank.has(id)) orderRank.set(id, idx);
    }
  }

  const orderedSlices = [...cabinetSlices.entries()].sort(([a], [b]) => {
    const rankA = orderRank.get(a);
    const rankB = orderRank.get(b);
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
    if (rankA !== undefined) return -1;
    if (rankB !== undefined) return 1;
    return a.localeCompare(b);
  });
  const tenantArraySet = new Set<string>(TENANT_ARRAY_KEYS);
  const tenantMapSet = new Set<string>(TENANT_MAP_KEYS);

  for (const [, slice] of orderedSlices) {
    for (const [key, value] of Object.entries(slice)) {
      if (INTERNAL_REVISION_KEYS.has(key) || value === undefined) continue;
      if (key === 'syndik_prod_syndics_v1' && Array.isArray(value)) {
        (merged.syndik_prod_syndics_v1 ??= []).push(...cloneDetached(value));
      } else if (tenantArraySet.has(key) && Array.isArray(value)) {
        (merged[key] ??= []).push(...cloneDetached(value));
      } else if (
        tenantMapSet.has(key) &&
        value &&
        typeof value === 'object' &&
        !Array.isArray(value)
      ) {
        merged[key] = { ...(merged[key] || {}), ...cloneDetached(value) };
      } else if (!(key in merged)) {
        merged[key] = cloneDetached(value);
      }
    }
  }

  // Re-order combined `syndik_prod_syndics_v1` by `savedOrder` when legacy + migrated coexist
  if (savedOrder && Array.isArray(merged.syndik_prod_syndics_v1)) {
    merged.syndik_prod_syndics_v1.sort((x: any, y: any) => {
      const rx = orderRank.get(String(x?.id || ''));
      const ry = orderRank.get(String(y?.id || ''));
      if (rx !== undefined && ry !== undefined) return rx - ry;
      if (rx !== undefined) return -1;
      if (ry !== undefined) return 1;
      return 0;
    });
  }

  Object.defineProperty(merged, SYNDIC_ORDER_SYMBOL, {
    value: savedOrder,
    enumerable: false,
    configurable: true,
    writable: true,
  });

  merged.__revision = revision;
  return merged;
}

export function didBroadcastConfigChange(before: State, after: State): boolean {
  for (const key of BROADCAST_CONFIG_KEYS) {
    if (!isDeepStrictEqual(before[key], after[key])) return true;
  }
  return false;
}

export function computeChangedCabinetIds(before: State, after: State): Set<string> {
  const prev = splitStateIntoPartitions(before);
  const next = splitStateIntoPartitions(after);
  const changed = new Set<string>();
  const allIds = new Set<string>([...prev.cabinets.keys(), ...next.cabinets.keys()]);
  for (const id of allIds) {
    if (!isDeepStrictEqual(prev.cabinets.get(id) || {}, next.cabinets.get(id) || {})) {
      changed.add(id);
    }
  }
  return changed;
}

/**
 * Computes the monotonic revision visible to a caller:
 * - Admin / unscoped callers observe the global `__revision`.
 * - Cabinet-scoped callers (`syndicId`) observe `cabinetRevision + broadcastRevision`
 *   (plus any external out-of-band file bump when running against `FileRepository`),
 *   preventing noisy cross-tenant SSE wakeups and `sinceRevision` cache misses.
 */
export function resolveScopedRevision(state: State, syndicId?: string): number {
  const globalRev = Number(state?.__revision) || 0;
  if (!syndicId) return globalRev;
  const cabRevs = state?.__cabinetRevisions;
  if (!cabRevs || typeof cabRevs !== 'object') {
    return globalRev;
  }
  const baseline = Number(cabRevs.__baseline) || 0;
  const cabRev = Number(cabRevs[syndicId] ?? baseline) || 0;
  const broadcastRev = Number(state?.__broadcastRevision) || 0;
  const trackedGlobal = Number(state?.__cabinetRevisionSnapshotGlobal ?? globalRev) || 0;
  const externalBump = Math.max(0, globalRev - trackedGlobal);
  return cabRev + broadcastRev + externalBump;
}
