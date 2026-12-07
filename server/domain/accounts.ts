import type { State } from '../repository';
import { STORAGE_KEYS } from './records';

export interface CanonicalUserProfile {
  uid: string;
  email: string;
  displayName?: string;
  role: 'admin' | 'syndic' | 'resident' | 'provider';
  syndicId?: string;
  buildingId?: string;
  apartmentId?: string;
  residentId?: string;
  prestataireId?: string;
  phone?: string;
  cin?: string;
  isOwner?: boolean;
  emailVerified?: boolean;
  mustChangePassword?: boolean;
  prestataireCategory?: string;
  providerCategory?: string;
}

export interface CanonicalUserAccount {
  uid: string;
  email: string;
  passwordHash?: string;
  firebaseUid?: string;
  disabled?: boolean;
  syndicId?: string;
  buildingId?: string;
  residentId?: string;
  prestataireId?: string;
  mustChangePassword?: boolean;
  profile: CanonicalUserProfile;
}

const LEGACY_ACCOUNT_KEYS = [
  STORAGE_KEYS.RESIDENT_ACCOUNTS,
  STORAGE_KEYS.PRESTATAIRE_ACCOUNTS,
] as const;

export function canonicalAccountUid(account: Record<string, any>): string {
  if (typeof account.uid === 'string' && account.uid) return account.uid;
  if (typeof account.profile?.uid === 'string' && account.profile.uid) {
    return account.profile.uid;
  }
  if (typeof account.residentId === 'string' && account.residentId) {
    return `user-res-${account.residentId}`;
  }
  if (typeof account.prestataireId === 'string' && account.prestataireId) {
    return `user-prest-${account.prestataireId}`;
  }
  return '';
}

function toCanonicalUserAccount(raw: Record<string, any>): CanonicalUserAccount | null {
  const uid = canonicalAccountUid(raw);
  if (!uid) return null;
  const p = raw.profile && typeof raw.profile === 'object' ? raw.profile : {};
  const role: CanonicalUserProfile['role'] =
    p.role ||
    raw.role ||
    (raw.residentId || p.residentId
      ? 'resident'
      : raw.prestataireId || p.prestataireId
        ? 'provider'
        : 'syndic');
  const email = String(raw.email || p.email || '').trim().toLowerCase();
  const residentId = p.residentId || raw.residentId;
  const prestataireId = p.prestataireId || raw.prestataireId;
  const syndicId = p.syndicId || raw.syndicId;
  const buildingId = p.buildingId || raw.buildingId;
  const topLevelMustChangePassword = Boolean(raw.mustChangePassword ?? false);
  const profileMustChangePassword = Boolean(p.mustChangePassword ?? false);
  return {
    uid,
    email,
    ...(raw.passwordHash ? { passwordHash: String(raw.passwordHash) } : {}),
    ...(raw.firebaseUid ? { firebaseUid: String(raw.firebaseUid) } : {}),
    ...(raw.disabled ? { disabled: true } : {}),
    ...(syndicId ? { syndicId } : {}),
    ...(buildingId ? { buildingId } : {}),
    ...(residentId ? { residentId } : {}),
    ...(prestataireId ? { prestataireId } : {}),
    ...(topLevelMustChangePassword ? { mustChangePassword: true } : {}),
    profile: {
      ...p,
      uid,
      email,
      displayName: p.displayName || raw.name || email,
      role,
      ...(syndicId ? { syndicId } : {}),
      ...(buildingId ? { buildingId } : {}),
      ...(p.apartmentId || raw.apartmentId
        ? { apartmentId: p.apartmentId || raw.apartmentId }
        : {}),
      ...(residentId ? { residentId } : {}),
      ...(prestataireId ? { prestataireId } : {}),
      ...(p.phone || raw.phone ? { phone: p.phone || raw.phone } : {}),
      ...(p.cin || raw.cin ? { cin: p.cin || raw.cin } : {}),
      ...(p.isOwner !== undefined || raw.isOwner !== undefined
        ? { isOwner: Boolean(p.isOwner ?? raw.isOwner) }
        : {}),
      emailVerified: p.emailVerified ?? raw.emailVerified ?? true,
      ...(profileMustChangePassword ? { mustChangePassword: true } : {}),
      ...(p.prestataireCategory || raw.category
        ? {
            prestataireCategory: p.prestataireCategory || raw.category,
            providerCategory: p.providerCategory || raw.category,
          }
        : {}),
    },
  };
}

/**
 * Returns a deduplicated read-only view of all user accounts, preferring the canonical
 * `syndik_prod_registered_users_v1` table while transparently folding in any unmigrated
 * legacy resident/provider account rows.
 */
export function getCanonicalAccounts(state: State): CanonicalUserAccount[] {
  const byUid = new Map<string, CanonicalUserAccount>();
  const primary: any[] = Array.isArray(state[STORAGE_KEYS.REGISTERED_USERS])
    ? state[STORAGE_KEYS.REGISTERED_USERS]
    : [];
  for (const row of primary) {
    if (!row || typeof row !== 'object') continue;
    const normalized = toCanonicalUserAccount(row);
    if (normalized) byUid.set(normalized.uid, normalized);
  }
  for (const legacyKey of LEGACY_ACCOUNT_KEYS) {
    const list: any[] = Array.isArray(state[legacyKey]) ? state[legacyKey] : [];
    for (const row of list) {
      if (!row || typeof row !== 'object') continue;
      const normalized = toCanonicalUserAccount(row);
      if (!normalized) continue;
      const existing = byUid.get(normalized.uid);
      if (!existing) {
        byUid.set(normalized.uid, normalized);
      } else {
        if (!existing.firebaseUid && normalized.firebaseUid) {
          existing.firebaseUid = normalized.firebaseUid;
        }
        if (!existing.passwordHash && normalized.passwordHash && !existing.firebaseUid) {
          existing.passwordHash = normalized.passwordHash;
        }
        if (normalized.disabled) {
          existing.disabled = true;
        }
      }
    }
  }
  return [...byUid.values()];
}

/**
 * Reconciles legacy `resident_accounts_v1` / `prestataire_accounts_v1` entries into the
 * single canonical `syndik_prod_registered_users_v1` table during write transactions.
 */
export function reconcileCanonicalAccountTable(state: State): CanonicalUserAccount[] {
  const hasLegacyRows = LEGACY_ACCOUNT_KEYS.some(
    (k) => Array.isArray(state[k]) && state[k].length > 0,
  );
  if (!hasLegacyRows) {
    return Array.isArray(state[STORAGE_KEYS.REGISTERED_USERS])
      ? state[STORAGE_KEYS.REGISTERED_USERS]
      : [];
  }
  const regList: any[] = (state[STORAGE_KEYS.REGISTERED_USERS] ??= []);
  const byUid = new Map<string, any>();
  for (const row of regList) {
    const uid = canonicalAccountUid(row);
    if (uid) byUid.set(uid, row);
  }
  for (const legacyKey of LEGACY_ACCOUNT_KEYS) {
    const list: any[] = Array.isArray(state[legacyKey]) ? state[legacyKey] : [];
    for (const legacyRow of list) {
      const normalized = toCanonicalUserAccount(legacyRow);
      if (!normalized) continue;
      const existing = byUid.get(normalized.uid);
      if (!existing) {
        regList.push(normalized);
        byUid.set(normalized.uid, normalized);
      } else {
        if (!existing.firebaseUid && normalized.firebaseUid) {
          existing.firebaseUid = normalized.firebaseUid;
        }
        if (legacyRow.disabled && !existing.disabled) {
          existing.disabled = true;
        }
      }
    }
  }
  return regList;
}

/**
 * Checks global email uniqueness across the canonical account view, allowing an account
 * to retain its own email when matched by `(field, id)`.
 */
export function isCanonicalEmailAvailable(
  state: State,
  email: string,
  field?: 'residentId' | 'prestataireId',
  id?: string,
): boolean {
  const target = email.trim().toLowerCase();
  if (!target) return true;
  return getCanonicalAccounts(state).every(
    (u) =>
      Boolean(u.disabled) ||
      u.email !== target ||
      Boolean(id && field && (u[field] === id || u.profile?.[field] === id)),
  );
}

/**
 * Disables an account across both the canonical `registered_users_v1` table and any
 * legacy projection arrays that may still be present in state.
 */
export function disableCanonicalAccount(
  state: State,
  id: string,
  field: 'residentId' | 'prestataireId',
): void {
  for (const key of [
    STORAGE_KEYS.REGISTERED_USERS,
    ...LEGACY_ACCOUNT_KEYS,
  ]) {
    for (const a of state[key] || []) {
      if (a[field] === id || a.profile?.[field] === id) {
        a.disabled = true;
      }
    }
  }
}

/**
 * Re-enables a previously disabled account across the canonical `registered_users_v1`
 * table and any legacy projection arrays.
 */
export function enableCanonicalAccount(
  state: State,
  id: string,
  field: 'residentId' | 'prestataireId',
): void {
  for (const key of [
    STORAGE_KEYS.REGISTERED_USERS,
    ...LEGACY_ACCOUNT_KEYS,
  ]) {
    for (const a of state[key] || []) {
      if (a[field] === id || a.profile?.[field] === id) {
        delete a.disabled;
      }
    }
  }
}
