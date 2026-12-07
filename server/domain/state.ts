import { isAlreadyHashedPassword } from '../../utils/security';
import { hashPassword } from '../passwords';
import type { State } from '../repository';
import { STORAGE_KEYS } from './records';

export const TOUCHED_STATE_KEYS: unique symbol = Symbol('syndik.touchedStateKeys');

export function markStateKeyTouched(state: State, key: string): void {
  let set = (state as Record<symbol, Set<string> | undefined>)[TOUCHED_STATE_KEYS];
  if (!set) {
    set = new Set<string>();
    Object.defineProperty(state, TOUCHED_STATE_KEYS, {
      value: set,
      enumerable: false,
      configurable: true,
    });
  }
  set.add(key);
}

export function getTouchedStateKeys(state: State): ReadonlySet<string> | undefined {
  return (state as Record<symbol, Set<string> | undefined>)[TOUCHED_STATE_KEYS];
}

/**
 * Fast recursive structural cloner for plain JSON domain records without
 * `JSON.parse(JSON.stringify(...))` string serialization overhead.
 * Strips `undefined` object properties and converts `Date` to ISO strings
 * so structural equality matches persisted JSON state identically.
 */
export function cloneDetached<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString() as unknown as T;
  }
  if (Array.isArray(value)) {
    const len = value.length;
    const out = new Array(len);
    for (let i = 0; i < len; i++) {
      const item = value[i];
      out[i] = item === undefined ? null : cloneDetached(item);
    }
    return out as unknown as T;
  }
  const src = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(src)) {
    const prop = src[key];
    if (prop !== undefined) {
      out[key] = cloneDetached(prop);
    }
  }
  return out as T;
}

function stripPlaintextCredentialsForStorage<T>(key: string, val: T): T {
  if (!val) return val;
  if (key === STORAGE_KEYS.SYNDICS && Array.isArray(val)) {
    return val.map((syndic: any) => ({
      ...syndic,
      buildings: Array.isArray(syndic.buildings)
        ? syndic.buildings.map((bld: any) => ({
            ...bld,
            residents: Array.isArray(bld.residents)
              ? bld.residents.map((res: any) => {
                  const { generatedPassword: _gp, password: _pw, ...cleanRes } = res || {};
                  return cleanRes;
                })
              : [],
          }))
        : [],
    })) as unknown as T;
  }
  if (key === STORAGE_KEYS.PRESTATAIRES && Array.isArray(val)) {
    return val.map((prest: any) => {
      const { generatedPassword: _gp, password: _pw, ...cleanPrest } = prest || {};
      return cleanPrest;
    }) as unknown as T;
  }
  if (
    (key === STORAGE_KEYS.RESIDENT_ACCOUNTS ||
      key === STORAGE_KEYS.PRESTATAIRE_ACCOUNTS ||
      key === STORAGE_KEYS.REGISTERED_USERS) &&
    Array.isArray(val)
  ) {
    return val.map((acc: any) => {
      const passwordHash =
        acc?.passwordHash ||
        (typeof acc?.password === 'string'
          ? isAlreadyHashedPassword(acc.password)
            ? acc.password
            : hashPassword(acc.password)
          : '');
      const { password: _pw, generatedPassword: _gp, ...cleanAcc } = acc || {};
      return { ...cleanAcc, passwordHash };
    }) as unknown as T;
  }
  return val;
}

/** Detached values preserve copy-on-write semantics within the active transaction without JSON round-trips. */
export function transactionRecords(state: State) {
  return {
    read<T>(key: string, fallback: T): T {
      if (state[key] === undefined) {
        const clean = stripPlaintextCredentialsForStorage(key, fallback);
        state[key] = cloneDetached(clean);
        markStateKeyTouched(state, key);
        return cloneDetached(clean);
      }
      return cloneDetached(state[key] as T);
    },
    write<T>(key: string, value: T, deletedId?: string): void {
      const isRemainingBuilding =
        Array.isArray(value) &&
        value.some((s: any) => s?.buildings?.some((b: any) => b?.id === deletedId));
      if (
        deletedId &&
        key === STORAGE_KEYS.SYNDICS &&
        !String(deletedId).startsWith('apt-') &&
        !isRemainingBuilding
      ) {
        const ids = (state.syndik_deleted_building_ids_v1 ??= []);
        if (!ids.includes(deletedId)) ids.push(deletedId);
        markStateKeyTouched(state, 'syndik_deleted_building_ids_v1');
      }
      state[key] = cloneDetached(stripPlaintextCredentialsForStorage(key, value));
      markStateKeyTouched(state, key);
    },
  };
}
