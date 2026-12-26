import { randomUUID } from 'node:crypto';
import type { State } from './repository';
import { mailIsConfigured, queueMail } from './mailer';
import { unregisterDeviceToken } from './pushNotifications';
import { resolvePlatformBillingConfig } from './paypalBilling';
import { resolveLegalFramework } from '../shared/legalFramework';
import { BRAND_SUPPORT_EMAIL } from '../utils/brand';

export interface AccountDeletionRequestRecord {
  id: string;
  uid: string;
  email: string;
  role: string;
  displayName?: string;
  syndicId?: string;
  reason?: string;
  status: 'pending' | 'cancelled' | 'completed';
  requestedAt: string;
  updatedAt: string;
  completedAt?: string;
  completedBy?: string;
  revokedPushTokens: number;
}

const MAX_REASON_LENGTH = 500;

function getDeletionList(state: State): AccountDeletionRequestRecord[] {
  if (!Array.isArray(state.__accountDeletionRequests_v1)) {
    state.__accountDeletionRequests_v1 = [];
  }
  return state.__accountDeletionRequests_v1 as AccountDeletionRequestRecord[];
}

export function getActiveAccountDeletionRequest(
  state: State,
  uid: string,
): AccountDeletionRequestRecord | null {
  if (!uid) return null;
  const list = getDeletionList(state);
  return (
    list.find((entry) => entry && entry.uid === uid && entry.status === 'pending') ||
    null
  );
}

export function listAccountDeletionRequests(
  state: State,
  statusFilter?: 'pending' | 'cancelled' | 'completed',
): AccountDeletionRequestRecord[] {
  return [...getDeletionList(state)]
    .filter((entry) => Boolean(entry) && (!statusFilter || entry.status === statusFilter))
    .sort((a, b) => String(b.requestedAt || '').localeCompare(String(a.requestedAt || '')));
}

export function submitAccountDeletionRequest(
  state: State,
  input: {
    uid: string;
    email: string;
    role: string;
    displayName?: string;
    syndicId?: string;
    confirmEmail: string;
    reason?: string;
  },
): { ok: true; request: AccountDeletionRequestRecord; alreadyPending: boolean } | { ok: false; status: number; error: string } {
  const normalizedAccountEmail = String(input.email || '').trim().toLowerCase();
  const normalizedConfirm = String(input.confirmEmail || '').trim().toLowerCase();

  if (!input.uid || !normalizedAccountEmail) {
    return { ok: false, status: 400, error: 'Compte utilisateur invalide.' };
  }

  if (!normalizedConfirm || normalizedConfirm !== normalizedAccountEmail) {
    return {
      ok: false,
      status: 400,
      error: "L'adresse email de confirmation ne correspond pas à votre compte.",
    };
  }

  if (input.role === 'admin') {
    return {
      ok: false,
      status: 403,
      error:
        "Les comptes Super-Administrateur doivent être transférés avant suppression pour préserver la continuité de la plateforme.",
    };
  }

  const existing = getActiveAccountDeletionRequest(state, input.uid);
  if (existing) {
    return { ok: true, request: existing, alreadyPending: true };
  }

  const nowIso = new Date().toISOString();
  const cleanReason =
    typeof input.reason === 'string'
      ? input.reason.trim().slice(0, MAX_REASON_LENGTH) || undefined
      : undefined;

  // Immediately revoke all mobile push notification tokens for this account
  const revokedPushTokens = unregisterDeviceToken(state, {
    uid: input.uid,
    token: '*',
  });

  const record: AccountDeletionRequestRecord = {
    id: `del_${randomUUID().slice(0, 12)}`,
    uid: input.uid,
    email: normalizedAccountEmail,
    role: input.role,
    displayName: input.displayName?.trim().slice(0, 120) || undefined,
    syndicId: input.syndicId,
    reason: cleanReason,
    status: 'pending',
    requestedAt: nowIso,
    updatedAt: nowIso,
    revokedPushTokens,
  };

  getDeletionList(state).push(record);

  // Notify platform administrators in-portal and append audit trail entry
  const adminUsers = (state.syndik_prod_registered_users_v1 || []).filter(
    (u: any) => !u?.disabled && u?.profile?.role === 'admin' && u?.uid,
  );
  if (adminUsers.length > 0) {
    const notifs = (state.syndik_prod_notifications_v1 ??= []);
    for (const adminUser of adminUsers) {
      notifs.push({
        id: randomUUID(),
        userId: String(adminUser.uid),
        title: 'Demande de suppression de compte (CNDP)',
        message: `Demande ${record.id} soumise pour ${normalizedAccountEmail} (${record.role}) — délai légal 30 jours.`,
        type: 'warning',
        read: false,
        link: '/admin',
        createdAt: nowIso,
      });
    }
  }

  (state.syndik_prod_audit_v1 ??= []).push({
    id: randomUUID(),
    actorUid: input.uid,
    actorRole: input.role,
    ...(input.syndicId ? { syndicId: input.syndicId } : {}),
    operation: 'requestAccountDeletion',
    detail: {
      requestId: record.id,
      role: input.role,
      revokedPushTokens,
    },
    createdAt: nowIso,
  });

  if (mailIsConfigured()) {
    try {
      queueMail(
        state,
        normalizedAccountEmail,
        'SyndicUnion — Confirmation de votre demande de suppression de compte',
        [
          `Bonjour${record.displayName ? ` ${record.displayName}` : ''},`,
          '',
          `Votre demande de suppression de compte (${record.id}) a bien été enregistrée le ${nowIso}.`,
          'Vos notifications push mobiles ont été immédiatement désactivées.',
          `Conformément à ${resolveLegalFramework(state.__legalFrameworkConfig).citations.dataPrivacyLawFr} et à la réglementation sur la copropriété (${resolveLegalFramework(state.__legalFrameworkConfig).citations.statuteShortFr}), vos accès personnels et coordonnées seront supprimés sous 30 jours maximum, tandis que les pièces comptables et PV légaux de copropriété sont conservés sous forme archivée réglementaire.`,
          '',
          "Si vous n'êtes pas à l'origine de cette demande, reconnectez-vous immédiatement pour l'annuler depuis /account-deletion.",
        ].join('\n'),
      );
      const dpoEmail =
        resolvePlatformBillingConfig(state).publicConfig.issuerProfile?.email?.trim() ||
        process.env.SENDGRID_FROM_EMAIL?.trim() ||
        BRAND_SUPPORT_EMAIL;
      if (dpoEmail && dpoEmail.toLowerCase() !== normalizedAccountEmail) {
        queueMail(
          state,
          dpoEmail,
          `[Admin CNDP] Demande de suppression ${record.id} (${record.role})`,
          [
            `Une nouvelle demande de suppression de compte a été enregistrée :`,
            `- Référence : ${record.id}`,
            `- Compte : ${normalizedAccountEmail} (UID: ${record.uid}, Rôle: ${record.role})`,
            ...(record.syndicId ? [`- Cabinet : ${record.syndicId}`] : []),
            ...(cleanReason ? [`- Motif : ${cleanReason}`] : []),
            `- Date : ${nowIso}`,
            '',
            'Traitez cette demande sous 30 jours depuis le Portail Super-Admin > Audit & Conformité.',
          ].join('\n'),
        );
      }
    } catch {
      // Non-blocking if mail service is temporarily unavailable
    }
  }

  return { ok: true, request: record, alreadyPending: false };
}

export function cancelAccountDeletionRequest(
  state: State,
  uid: string,
): { cancelled: boolean } {
  const existing = getActiveAccountDeletionRequest(state, uid);
  if (!existing) return { cancelled: false };
  existing.status = 'cancelled';
  existing.updatedAt = new Date().toISOString();
  return { cancelled: true };
}

export function completeAccountDeletionRequest(
  state: State,
  input: { requestId: string; adminUid: string },
):
  | {
      ok: true;
      request: AccountDeletionRequestRecord;
      firebaseUidsToDelete: string[];
    }
  | { ok: false; status: number; error: string } {
  const list = getDeletionList(state);
  const record = list.find((entry) => entry && entry.id === input.requestId);
  if (!record) {
    return { ok: false, status: 404, error: 'Demande de suppression introuvable.' };
  }
  if (record.status !== 'pending') {
    return { ok: false, status: 409, error: 'Cette demande a déjà été traitée ou annulée.' };
  }

  const nowIso = new Date().toISOString();
  const redactedEmail = `deleted+${record.id}@redacted.invalid`;
  const targetUid = record.uid;
  const targetEmail = record.email.trim().toLowerCase();
  const firebaseUids = new Set<string>();

  unregisterDeviceToken(state, { uid: targetUid, token: '*' });
  (state.__sessionVersions ??= {})[targetUid] =
    (state.__sessionVersions?.[targetUid] || 0) + 1;

  const targetResId = targetUid.replace(/^(user-res-|res-)/, '');
  const targetPrestId = targetUid.replace(/^(user-prest-|prov-)/, '');

  for (const user of state.syndik_prod_registered_users_v1 || []) {
    if (!user) continue;
    const matches =
      user.uid === targetUid ||
      user.profile?.uid === targetUid ||
      (user.email && String(user.email).trim().toLowerCase() === targetEmail);
    if (!matches) continue;
    if (typeof user.firebaseUid === 'string' && user.firebaseUid) {
      firebaseUids.add(user.firebaseUid);
    }
    user.disabled = true;
    user.deletedAt = nowIso;
    user.email = redactedEmail;
    delete user.password;
    delete user.passwordHash;
    delete user.firebaseUid;
    delete user.cin;
    if (user.profile && typeof user.profile === 'object') {
      user.profile.email = redactedEmail;
      user.profile.displayName = 'Compte supprimé';
      delete user.profile.phone;
      delete user.profile.cin;
      delete user.profile.firebaseUid;
    }
  }

  for (const acc of state.syndik_prod_resident_accounts_v1 || []) {
    if (!acc) continue;
    const matches =
      acc.uid === targetUid ||
      acc.residentId === targetResId ||
      (acc.email && String(acc.email).trim().toLowerCase() === targetEmail);
    if (!matches) continue;
    if (typeof acc.firebaseUid === 'string' && acc.firebaseUid) {
      firebaseUids.add(acc.firebaseUid);
    }
    acc.disabled = true;
    acc.deletedAt = nowIso;
    acc.email = redactedEmail;
    delete acc.password;
    delete acc.passwordHash;
    delete acc.firebaseUid;
    delete acc.cin;
    delete acc.invitationCode;
    delete acc.invitationToken;
  }

  for (const acc of state.syndik_prod_prestataire_accounts_v1 || []) {
    if (!acc) continue;
    const matches =
      acc.uid === targetUid ||
      acc.prestataireId === targetPrestId ||
      (acc.email && String(acc.email).trim().toLowerCase() === targetEmail);
    if (!matches) continue;
    if (typeof acc.firebaseUid === 'string' && acc.firebaseUid) {
      firebaseUids.add(acc.firebaseUid);
    }
    acc.disabled = true;
    acc.deletedAt = nowIso;
    acc.email = redactedEmail;
    delete acc.password;
    delete acc.passwordHash;
    delete acc.firebaseUid;
    delete acc.invitationCode;
    delete acc.invitationToken;
  }

  // Scrub personal contact fields on resident/provider directory records while preserving
  // apartment IDs and historical financial/quittance/AG references (10-year statutory archive).
  if (record.role === 'resident') {
    for (const cab of state.syndik_prod_syndics_v1 || []) {
      for (const bld of cab?.buildings || []) {
        for (const res of bld?.residents || []) {
          if (res && (res.id === targetResId || res.id === targetUid)) {
            res.hasAccount = false;
            res.email = '';
            res.phone = '';
            delete res.cin;
            delete res.invitationCode;
            delete res.invitationToken;
          }
        }
      }
    }
  } else if (record.role === 'provider') {
    for (const prest of state.syndik_prod_prestataires_v1 || []) {
      if (prest && (prest.id === targetPrestId || prest.id === targetUid)) {
        prest.hasAccount = false;
        prest.active = false;
        prest.email = '';
        prest.phone = '';
        delete prest.invitationCode;
        delete prest.invitationToken;
      }
    }
  }

  record.status = 'completed';
  record.email = redactedEmail;
  delete record.displayName;
  record.updatedAt = nowIso;
  record.completedAt = nowIso;
  record.completedBy = input.adminUid;

  (state.syndik_prod_audit_v1 ??= []).push({
    id: randomUUID(),
    actorUid: input.adminUid,
    actorRole: 'admin',
    ...(record.syndicId ? { syndicId: record.syndicId } : {}),
    operation: 'adminCompleteAccountDeletion',
    detail: {
      requestId: record.id,
      targetUid,
      targetRole: record.role,
    },
    createdAt: nowIso,
  });

  return {
    ok: true,
    request: record,
    firebaseUidsToDelete: [...firebaseUids],
  };
}
