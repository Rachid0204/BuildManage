import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { CommandName } from '../../shared/api/commands';
import { subscriptionCanWrite } from '../../utils/subscriptionPolicy';
import { privateAttachments } from '../attachments';
import { fileIsReferenced } from '../lifecycle';
import { mailIsConfigured, queueMail } from '../mailer';
import { queuePushNotification } from '../pushNotifications';
import { resolvePlatformBillingConfig } from '../paypalBilling';
import type { State } from '../repository';
import {
  disableCanonicalAccount,
  enableCanonicalAccount,
  getCanonicalAccounts,
  isCanonicalEmailAvailable,
  reconcileCanonicalAccountTable,
} from './accounts';
import { createAssemblyCommands } from './assembly.service';
import { normalizeBillingPeriodKey } from './billingPeriod';
import { createBuildingCommands } from './building.service';
import { createCommandRegistry } from './commandRegistry';
import type { CommandDependencies } from './dependencies';
import { dispatchMutation } from './dispatch';
import { OperationError, type Actor } from './errors';
import { createFinanceCommands } from './finance.service';
import type { DispatchedExecutionOptions } from './handlers/types';
import { cloneDetached } from './state';

export function createCommandService(transactionState: State) {
  const state = transactionState;
  const dispatch = (
    actor: Actor,
    operation: string,
    args: any[],
    scope?: { cabinetId?: string; buildingId?: string },
  ) => dispatchMutation(transactionState, actor, operation, args, scope);

function check(
  condition: unknown,
  message: string,
  status = 403,
): asserts condition {
  if (!condition) throw new OperationError(message, status);
}
const object = (value: any) => z.record(z.string(), z.unknown()).parse(value);
const str = (value: any, max = 3000) => z.string().min(1).max(max).parse(value);
const pick = (value: any, keys: string[]) =>
  Object.fromEntries(
    Object.entries(object(value)).filter(([key]) => keys.includes(key)),
  );
const cents = (value: any) => {
  check(
    typeof value === "number" &&
      Number.isFinite(value) &&
      Math.abs(value) < 1e10,
    "Montant invalide.",
    400,
  );
  return Math.round(value * 100);
};
const actorIdentity = (a: Actor) =>
  a.role === "resident"
    ? a.residentId || a.uid.replace(/^(user-res-|res-)/, "")
    : a.role === "provider"
      ? a.prestataireId || a.uid.replace(/^(user-prest-|prov-)/, "")
      : a.uid;
const cabinets = () => transactionState.syndik_prod_syndics_v1 || [];
const buildings = () => cabinets().flatMap((s: any) => s.buildings || []);
function manager(actor: Actor) {
  check(
    ["syndic", "admin"].includes(actor.role),
    "Opération réservée au syndic.",
  );
}
function cabinetFor(actor: Actor, id: string) {
  const s = cabinets().find((s: any) => s.id === id);
  check(
    s &&
      (actor.role === "admin" ||
        s.createdBy === actor.uid ||
        actor.syndicId === id),
    "Cabinet non autorisé.",
  );
  return s;
}
function buildingFor(actor: Actor, id: string, managed = true) {
  const s = cabinets().find((s: any) =>
    s.buildings?.some((b: any) => b.id === id),
  );
  check(s, "Immeuble introuvable.", 404);
  cabinetFor(actor, s.id);
  const b = s.buildings.find((b: any) => b.id === id);
  if (managed) manager(actor);
  else if (!["admin", "syndic"].includes(actor.role)) {
    const memberId = actorIdentity(actor);
    const inBuilding =
      actor.buildingId === id ||
      (actor.role === "resident" &&
        Array.isArray(b?.residents) &&
        b.residents.some(
          (r: any) =>
            !r.archivedAt && (r.id === memberId || r.id === actor.uid),
        )) ||
      (actor.role === "provider" &&
        (transactionState.syndik_prod_prestataires_v1 || []).some(
          (p: any) =>
            p.buildingId === id &&
            !p.archivedAt &&
            p.active !== false &&
            (p.id === memberId || p.id === actor.uid),
        ));
    check(inBuilding, "Immeuble non autorisé.");
  }
  b.syndicId = s.id;
  return b;
}
function canWrite(actor: Actor, b: any) {
  const user = (transactionState.syndik_prod_registered_users_v1 || []).find(
    (u: any) => u.uid === actor.uid,
  );
  check(
    (actor as any).emailVerified !== false &&
      user?.profile?.emailVerified !== false,
    "Vérifiez votre adresse email.",
  );
  check(
    !user?.profile?.mustChangePassword && !(actor as any).mustChangePassword,
    "Changez votre mot de passe initial avant de continuer.",
  );
  check(!b.archivedAt, "Immeuble archivé.", 409);
  if (actor.role !== "admin") {
    const cab = cabinetFor(actor, b.syndicId);
    check(!cab.archivedAt, "Cabinet archivé.", 409);
    const graceDays =
      resolvePlatformBillingConfig(transactionState).publicConfig
        .commercialPolicy?.gracePeriodDays ?? 0;
    check(
      subscriptionCanWrite(cab, graceDays),
      "Abonnement expiré : consultation et export disponibles.",
      402,
    );
  }
}
function appendAudit(
  state: State,
  actor: Actor,
  operation: string,
  buildingId?: string,
  detail?: any,
) {
  (transactionState.syndik_prod_audit_v1 ??= []).push({
    id: randomUUID(),
    actorUid: actor.uid,
    actorRole: actor.role,
    syndicId: buildingId
      ? buildings().find((b: any) => b.id === buildingId)?.syndicId
      : actor.syndicId,
    buildingId,
    operation,
    detail,
    createdAt: new Date().toISOString(),
  });
}
function record(actor: Actor, key: string, id: any, managed = true) {
  const item = (state[key] || []).find((x: any) => x.id === id);
  check(item, "Enregistrement introuvable.", 404);
  const b = buildingFor(actor, item.buildingId, managed);
  canWrite(actor, b);
  return { item, b };
}
function nested(actor: Actor, key: string, id: string) {
  const b = buildings().find((b: any) => b[key]?.some((x: any) => x.id === id));
  check(b, "Enregistrement introuvable.", 404);
  buildingFor(actor, b.id);
  canWrite(actor, b);
  return { b, item: b[key].find((x: any) => x.id === id) };
}
function links(b: any, apt: any) {
  for (const field of ["ownerId", "tenantId"])
    if (apt[field])
      check(
        b.residents.some(
          (r: any) =>
            r.id === apt[field] &&
            !r.archivedAt &&
            r.isOwner === (field === "ownerId"),
        ),
        "Occupant non lié.",
        400,
      );
  const normalizedNumber = String(apt.number || "").trim().toLowerCase();
  check(
    !b.apartments.some(
      (a: any) =>
        String(a.number || "").trim().toLowerCase() === normalizedNumber &&
        a.id !== apt.id &&
        !a.archivedAt,
    ),
    "Numéro de lot déjà utilisé.",
    409,
  );
}
const secretFields = [
  "password",
  "passwordHash",
  "generatedPassword",
  "invitationToken",
  "invitationCode",
  "invitationExpiresAt",
  "invitationStatus",
  "credentialsCreatedAt",
  "credentialsSharedAt",
  "credentialsLastSharedMethod",
  "credentialsAuditLog",
  "mustChangePassword",
];
function revoke(id: string) {
  const state = transactionState;
  for (const user of transactionState.syndik_prod_registered_users_v1 || [])
    if (user.profile?.residentId === id || user.profile?.prestataireId === id)
      (transactionState.__sessionVersions ??= {})[user.uid] =
        (transactionState.__sessionVersions?.[user.uid] || 0) + 1;
}
const SAFE_MEDIA_URL_RE = /^(\/api\/uploads\/[A-Za-z0-9_-]+|https:\/\/[^\s]+)$/;

function validateMediaUrls(urls: unknown): string[] | undefined {
  if (urls === undefined || urls === null) return undefined;
  const list = z.array(z.string().trim().min(1).max(2048)).max(10).parse(urls);
  for (const url of list) {
    check(
      SAFE_MEDIA_URL_RE.test(url),
      "URL de média invalide (HTTPS ou /api/uploads/ requis).",
      400,
    );
  }
  return list;
}

function validateMediaUrl(url: unknown): string | undefined {
  if (url === undefined || url === null || String(url).trim() === "")
    return undefined;
  const clean = z.string().trim().min(1).max(2048).parse(url);
  check(
    SAFE_MEDIA_URL_RE.test(clean),
    "URL de média invalide (HTTPS ou /api/uploads/ requis).",
    400,
  );
  return clean;
}

function cabinetSyndicUids(b: any): Set<string> {
  const uids = new Set<string>();
  const cab = cabinets().find((s: any) => s.id === b?.syndicId);
  if (cab?.createdBy) uids.add(cab.createdBy);
  for (const u of transactionState.syndik_prod_registered_users_v1 || []) {
    if (u?.disabled) continue;
    if (
      u?.profile?.role === "syndic" &&
      (u.profile.syndicId === b?.syndicId || u.uid === cab?.createdBy)
    ) {
      uids.add(u.uid);
    }
  }
  return uids;
}

function actorDisplayName(actor: Actor, b?: any): string {
  const id = actorIdentity(actor);
  if (actor.role === "resident") {
    const res = (b?.residents || []).find(
      (r: any) => r.id === id || r.id === actor.uid,
    );
    if (res?.name) return res.name;
    const reg = (transactionState.syndik_prod_registered_users_v1 || []).find(
      (u: any) => u.uid === actor.uid,
    );
    return reg?.profile?.displayName || "Copropriétaire";
  }
  if (actor.role === "provider") {
    const prov = (transactionState.syndik_prod_prestataires_v1 || []).find(
      (p: any) => p.id === id || p.id === actor.uid,
    );
    if (prov?.name) return prov.name;
    const reg = (transactionState.syndik_prod_registered_users_v1 || []).find(
      (u: any) => u.uid === actor.uid,
    );
    return reg?.profile?.displayName || "Prestataire";
  }
  const reg = (transactionState.syndik_prod_registered_users_v1 || []).find(
    (u: any) => u.uid === actor.uid,
  );
  if (reg?.profile?.displayName) return reg.profile.displayName;
  const cab = cabinets().find(
    (s: any) => s.id === (b?.syndicId || actor.syndicId),
  );
  if (cab?.name) return cab.name;
  return actor.role === "admin" ? "Administration" : "Syndic";
}

function residentApartmentLabel(b: any, residentId: string): string | undefined {
  const res = (b?.residents || []).find(
    (r: any) => !r.archivedAt && r.id === residentId,
  );
  const apts = (b?.apartments || []).filter((a: any) => !a.archivedAt);
  const linked =
    (res?.apartmentId &&
      apts.find(
        (a: any) =>
          a.id === res.apartmentId &&
          (a.ownerId === residentId || a.tenantId === residentId),
      )) ||
    apts.find((a: any) => a.ownerId === residentId || a.tenantId === residentId);
  return linked?.number
    ? `Lot ${String(linked.number).replace(/^(Lot|شقة)\s+/i, "").trim()}`
    : undefined;
}

function maintenanceStatusFr(status?: string, completionPending?: boolean): string {
  if (completionPending) return "Intervention à valider";
  if (status === "completed") return "Clôturée";
  if (status === "in_progress") return "En cours";
  return "En attente";
}

function defaultNotificationLink(type: string): string {
  if (type === "invoice") return "/financials";
  if (type === "maintenance") return "/maintenance";
  if (type === "announcement") return "/announcements";
  return "/";
}

function pushUserNotification(
  uid: string,
  b: any,
  title: string,
  message: string,
  type: string,
  link?: string,
) {
  const resolvedLink = link || defaultNotificationLink(type);
  const account = (transactionState.syndik_prod_registered_users_v1 || []).find(
    (u: any) => !u.disabled && u.uid === uid,
  );
  const rawResId = uid.replace(/^(user-res-|res-)/, "");
  const residentAccount = (
    transactionState.syndik_prod_resident_accounts_v1 || []
  ).find((a: any) => !a.disabled && a.residentId === rawResId);
  const residentRecord = (b?.residents || []).find(
    (r: any) => !r.archivedAt && (r.id === rawResId || r.id === uid),
  );
  const recipientEmail = (
    account?.email ||
    residentAccount?.email ||
    residentRecord?.email ||
    ""
  ).trim();
  if (recipientEmail && mailIsConfigured())
    queueMail(
      transactionState,
      recipientEmail,
      title,
      `${message}\n\n${process.env.PUBLIC_APP_URL || "http://localhost:3000"}`,
    );
  queuePushNotification(transactionState, {
    uid,
    title,
    body: message,
    type,
    link: resolvedLink,
  });
  (transactionState.syndik_prod_notifications_v1 ??= []).push({
    id: randomUUID(),
    userId: uid,
    buildingId: b.id,
    title,
    message,
    type,
    link: resolvedLink,
    read: false,
    createdAt: new Date().toISOString(),
  });
}

function notice(
  residentId: string,
  b: any,
  title: string,
  message: string,
  type: string,
  link = "/resident",
) {
  const regUsers = transactionState.syndik_prod_registered_users_v1 || [];
  const account = regUsers.find(
    (u: any) =>
      !u.disabled &&
      (u.uid === residentId || u.profile?.residentId === residentId),
  );
  if (account?.uid) {
    pushUserNotification(account.uid, b, title, message, type, link);
    return;
  }
  const isKnownResident = (b?.residents || []).some(
    (r: any) => !r.archivedAt && r.id === residentId,
  );
  if (!isKnownResident) return;
  pushUserNotification(`user-res-${residentId}`, b, title, message, type, link);
}

function notifyCabinetSyndics(
  b: any,
  title: string,
  message: string,
  type: string,
  link?: string,
) {
  for (const uid of cabinetSyndicUids(b)) {
    pushUserNotification(uid, b, title, message, type, link);
  }
}
function validateAttachments(actor: Actor, b: any, input: unknown, existing?: unknown) {
  const previous = privateAttachments(existing);
  for (const url of privateAttachments(input)) {
    const meta = transactionState.__files?.[url.slice('/api/uploads/'.length)];
    check(meta && meta.buildingId === b.id &&
      (['admin', 'syndic'].includes(actor.role) || meta.uploadedBy === actor.uid || previous.has(url)),
      'Pièce jointe privée ou non liée à cet immeuble.');
  }
}
function assertPeriod(b: any, date: any) {
  const s = String(date || "");
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(s);
  const valid =
    Boolean(m) &&
    Number.isFinite(Date.parse(s)) &&
    (() => {
      const y = Number(m![1]);
      const mo = Number(m![2]);
      const d = Number(m![3]);
      const dt = new Date(Date.UTC(y, mo - 1, d));
      return (
        dt.getUTCFullYear() === y &&
        dt.getUTCMonth() === mo - 1 &&
        dt.getUTCDate() === d
      );
    })();
  check(valid, "Date comptable invalide.", 400);
  check(
    !transactionState.__closedPeriods?.[`${b.id}:${s.slice(0, 7)}`],
    "Période comptable clôturée.",
    409,
  );
}

  async function issueChargeInvoices(actor: Actor, b: any, charges: any[]) {
    const before = new Set(
      (transactionState.syndik_prod_invoices_v1 || []).map((i: any) => i.id),
    );
    for (const residentId of new Set(
      charges
        .filter(
          (c) =>
            c.amount > 0 &&
            !c.invoiceId &&
            c.syndicId === b.syndicId &&
            c.buildingId === b.id &&
            (c.paidAmount || 0) < c.amount,
        )
        .map((c) => c.residentId),
    )) {
      await dispatch(
        actor,
        'createInvoiceForResident',
        [residentId, b.id, b.syndicId],
        { cabinetId: b.syndicId, buildingId: b.id },
      );
    }
    for (const invoice of transactionState.syndik_prod_invoices_v1 || [])
      if (!before.has(invoice.id))
        notice(
          invoice.residentId,
          b,
          'Nouvel avis de charges',
          `${invoice.invoiceNumber} : ${invoice.totalAmount} MAD`,
          'invoice',
        );
  }

  function emailAvailable(
    email: string,
    field?: 'residentId' | 'prestataireId',
    id?: string,
  ) {
    return isCanonicalEmailAvailable(transactionState, email, field, id);
  }

  function disableAccount(id: string, field: 'residentId' | 'prestataireId') {
    disableCanonicalAccount(transactionState, id, field);
    revoke(id);
  }

  const dependencies: CommandDependencies = {
    issueChargeInvoices,
    check,
    object,
    str,
    cents,
    appendAudit,
    assertPeriod,
    cabinetFor,
    buildingFor,
    canWrite,
    record,
    actorIdentity,
    dispatch,
    emailAvailable,
    manager,
    nested,
    links,
    pick,
  };

  const financeCommands = createFinanceCommands(transactionState, dependencies);
  const buildingCommands = createBuildingCommands(transactionState, dependencies);
  const assemblyCommands = createAssemblyCommands(transactionState, dependencies);

  async function executeDispatched(
    actor: Actor,
    operation: CommandName,
    args: any[],
    operationId: string,
    opts: DispatchedExecutionOptions = {},
  ): Promise<any> {
    const b = opts.building;
    const buildingId = opts.buildingId ?? b?.id;
    const changedCredentials = opts.changedCredentials;
  if (
    b &&
    [
      "recordPayment",
      "createQuittance",
      "addTransaction",
      "reviewPaymentProof",
      "approvePaymentProofsBatch",
      "reconcileBankStatementCSV",
    ].includes(operation)
  ) {
    check(
      b.financials?.openingBalancesRecordedAt,
      "Confirmez les soldes initiaux dans les outils financiers.",
      409,
    );
    const method =
      operation === "recordPayment"
        ? args[2]
        : operation === "createQuittance"
          ? args[0].paymentMethod
          : operation === "addTransaction"
            ? args[1].paymentMethod
            : undefined;
    if (method)
      check(
        ["virement", "versement", "versement_especes", "cheque", "especes"].includes(method),
        "Mode de paiement indisponible.",
        400,
      );
  }
  if (
    b &&
    [
      "recordPayment",
      "createQuittance",
      "addTransaction",
      "reviewPaymentProof",
      "approvePaymentProofsBatch",
      "reconcileBankStatementCSV",
    ].includes(operation)
  )
    if (
      !["reviewPaymentProof", "approvePaymentProofsBatch", "reconcileBankStatementCSV"].includes(operation) &&
      !(operation === "createQuittance" && args[0]?.addTransactionToLedger === false)
    )
      assertPeriod(
        b,
        operation === "createQuittance"
          ? (args[0].postingDate ?? args[0].paymentDate)
          : operation === "recordPayment"
            ? (args[4]?.postingDate ?? args[4]?.bankTransactionDate ?? new Date().toISOString())
            : operation === "addTransaction"
              ? args[1].date
              : new Date().toISOString(),
      );
  const oldJournalIds = new Set(
    (b?.financials?.transactions || []).map((t: any) => t.id),
  );
  if (
    b &&
    operation === "generateMonthlyCharges" &&
    typeof args[2] === "string"
  )
    assertPeriod(b, normalizeBillingPeriodKey(args[2]) + "-01");
  const oldInvoices = new Set(
    (transactionState.syndik_prod_invoices_v1 || []).map((i: any) => i.id),
  );
  let result: any;
  try {
    result = await dispatch(actor, operation, args, {cabinetId:b?.syndicId,buildingId:b?.id});
  } catch (e: any) {
    throw new OperationError(
      e.message,
      e instanceof OperationError ? e.status : 400,
      e instanceof OperationError ? e.code : undefined,
    );
  }
  if (operation === "reconcileBankStatementCSV" && args[2]?.preview === true) return result;
  if (operation === "deleteDocument") {
    const docUrl = String(args[0]?.url || "");
    if (docUrl.startsWith("/api/uploads/")) {
      const fileId = docUrl.slice("/api/uploads/".length);
      const meta = transactionState.__files?.[fileId];
      if (meta && !fileIsReferenced(transactionState, { id: fileId, key: meta.key })) {
        meta.deletedAt = new Date().toISOString();
      }
    }
  }
  if (operation === "savePrestataire") {
    const prestId = result?.id || args[0]?.id;
    if (args[0]?.active === false && prestId) {
      disableAccount(prestId, "prestataireId");
    } else if (args[0]?.active !== false && prestId) {
      const prestEmail = String(result?.email || args[0]?.email || "").trim().toLowerCase();
      if (!prestEmail || emailAvailable(prestEmail, "prestataireId", prestId)) {
        enableCanonicalAccount(transactionState, prestId, "prestataireId");
      }
    }
  }
  if (
    b &&
    [
      "recordPayment",
      "createQuittance",
      "reviewPaymentProof",
      "approvePaymentProofsBatch",
      "reconcileBankStatementCSV",
      "addTransaction",
    ].includes(operation)
  ) {
    const updated = buildingFor(actor, b.id);
    for (const entry of updated.financials?.transactions || [])
      if (!oldJournalIds.has(entry.id)) assertPeriod(updated, entry.date);
  }
  if (changedCredentials) {
    result = await dispatch(actor,
      `regenerate${changedCredentials.kind}Credentials`,
      [changedCredentials.id],
    );
    revoke(changedCredentials.id);
  }
  if (operation === "generateMonthlyCharges" && Array.isArray(result))
    await issueChargeInvoices(actor, b, result);
  for (const invoice of transactionState.syndik_prod_invoices_v1 || [])
    if (operation !== "generateMonthlyCharges" && !oldInvoices.has(invoice.id))
      notice(
        invoice.residentId,
        b,
        "Nouvel avis de charges",
        `${invoice.invoiceNumber} : ${invoice.totalAmount} MAD`,
        "invoice",
        "/resident",
      );
  if (operation === "submitPaymentProof" && actor.role === "resident") {
    notifyCabinetSyndics(
      b,
      "Nouveau justificatif de paiement",
      `${args[0].residentName} (${args[0].apartmentNumber}) : ${args[0].amount} MAD`,
      "invoice",
      "/financials",
    );
  }
  if (operation === "addAnnouncement")
    for (const r of b.residents.filter((r: any) => !r.archivedAt))
      notice(
        r.id,
        b,
        args[1].priority === "urgent" ? "Annonce urgente" : "Nouvelle annonce",
        args[1].title,
        "announcement",
        "/resident",
      );
  if (operation === "addMaintenanceRequest" && actor.role === "resident") {
    notifyCabinetSyndics(
      b,
      "Nouveau signalement",
      `${args[0].residentName} : ${args[0].title || args[0].description.slice(0, 80)}`,
      "maintenance",
      "/maintenance",
    );
  }
  if (operation === "updateMaintenanceRequest") {
    const item = (transactionState.syndik_prod_maintenance_v1 || []).find(
      (x: any) => x.id === args[0],
    );
    if (item) {
      const statusText = maintenanceStatusFr(item.status, item.completionPending);
      if (actor.role === "resident") {
        notifyCabinetSyndics(
          b,
          "Mise à jour d'un signalement",
          `${actorDisplayName(actor, b)} a mis à jour : ${item.title || "Intervention"}`,
          "maintenance",
          "/maintenance",
        );
      } else {
        const isBuildingResident = (b.residents || []).some(
          (r: any) => !r.archivedAt && r.id === item.residentId,
        );
        if (isBuildingResident) {
          notice(
            item.residentId,
            b,
            "Suivi intervention",
            statusText,
            "maintenance",
            "/resident",
          );
        }
        if (actor.role === "provider") {
          notifyCabinetSyndics(
            b,
            "Suivi intervention prestataire",
            `${item.title || "Intervention"} : ${statusText}`,
            "maintenance",
            "/maintenance",
          );
        }
      }
    }
  }
  if (
    [
      "regenerateResidentCredentials",
      "regeneratePrestataireCredentials",
    ].includes(operation) ||
    (operation === "savePrestataire" && args[1])
  )
    revoke(result?.id || args[0]);
  appendAudit(transactionState, actor, operation, buildingId, { operationId });
  return result;
  }

  const registry = createCommandRegistry({
    transactionState,
    check,
    object,
    str,
    pick,
    cents,
    actorIdentity,
    cabinets,
    buildings,
    manager,
    cabinetFor,
    buildingFor,
    canWrite,
    appendAudit,
    record,
    nested,
    links,
    secretFields,
    validateMediaUrl,
    validateMediaUrls,
    validateAttachments,
    cabinetSyndicUids,
    actorDisplayName,
    residentApartmentLabel,
    maintenanceStatusFr,
    notice,
    notifyCabinetSyndics,
    assertPeriod,
    emailAvailable,
    disableAccount,
    dispatch,
    executeDispatched,
    buildingCommands,
    financeCommands,
    assemblyCommands,
  });

  async function runOperation(
    actor: Actor,
    operation: string,
    rawArgs: any[],
    operationId: string,
  ): Promise<any> {
    check(
      Array.isArray(rawArgs) && rawArgs.length <= 10,
      'Arguments invalides.',
      400,
    );
    const args = cloneDetached(rawArgs);
    const user = getCanonicalAccounts(transactionState).find(
      (u) => u.uid === actor.uid,
    );
    check(
      (actor as any).emailVerified !== false &&
        user?.profile?.emailVerified !== false,
      'Vérifiez votre adresse email.',
    );
    check(
      !user?.profile?.mustChangePassword && !(actor as any).mustChangePassword,
      'Changez votre mot de passe initial avant de continuer.',
    );
    if (!Object.hasOwn(registry, operation)) {
      throw new OperationError('Opération inconnue.', 400);
    }
    const handler = registry[operation as CommandName];
    const result = await handler(actor, args, operationId);
    if (
      Array.isArray(transactionState.syndik_prod_resident_accounts_v1) ||
      Array.isArray(transactionState.syndik_prod_prestataire_accounts_v1)
    ) {
      reconcileCanonicalAccountTable(transactionState);
    }
    return result;
  }

  return {
    runOperation,
    registry,
    cabinetFor,
    buildingFor,
    canWrite,
    appendAudit,
    actorIdentity,
    recomputeMeeting: assemblyCommands.recomputeMeeting,
  };
}
