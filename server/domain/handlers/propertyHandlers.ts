import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { resolveLegalFramework } from '../../../shared/legalFramework';
import { getBuildingCapacity, PLANS, subscriptionCanWrite } from '../../../utils/subscriptionPolicy';
import {
  ApartmentSchema,
  BuildingSchema,
  PrestataireSchema,
  ResidentSchema,
} from '../../../utils/validation';
import { resolvePlatformBillingConfig } from '../../paypalBilling';
import {
  firebaseLinkedResidentIds,
  LINKED_RESIDENT_EMAIL_CODE,
  LINKED_RESIDENT_EMAIL_MESSAGE,
} from '../../residentIdentity';
import { syncResidentAccountApartment } from '../building.service';
import { OperationError } from '../errors';
import type { CommandHandlerContext, CommandRegistry, DispatchedExecutionOptions } from './types';

export type PropertyCommandKeys =
  | 'addBuilding'
  | 'updateBuilding'
  | 'deleteBuilding'
  | 'addApartment'
  | 'addApartmentsBulk'
  | 'rebalanceBuildingTantiemes'
  | 'updateApartment'
  | 'deleteApartment'
  | 'assignApartmentOwner'
  | 'importCoproprieteBatch'
  | 'setResidentRole'
  | 'addResident'
  | 'updateResident'
  | 'regenerateResidentCredentials'
  | 'recordResidentCredentialShare'
  | 'deleteResident'
  | 'savePrestataire'
  | 'regeneratePrestataireCredentials'
  | 'recordPrestataireCredentialShare'
  | 'deletePrestataire'
  | 'addPrestataireReview'
  | 'deleteDocument';

export function createPropertyHandlers(
  ctx: CommandHandlerContext,
): Pick<CommandRegistry, PropertyCommandKeys> {
  const check: CommandHandlerContext['check'] = ctx.check;
  const {
    transactionState,
    object,
    str,
    pick,
    cents,
    actorIdentity,
    manager,
    cabinetFor,
    buildingFor,
    canWrite,
    appendAudit,
    record,
    nested,
    links,
    secretFields,
    actorDisplayName,
    residentApartmentLabel,
    emailAvailable,
    disableAccount,
    executeDispatched,
    buildingCommands,
  } = ctx;

  const state = transactionState;

  const handleUpsertApartment = (
    operation: 'addApartment' | 'updateApartment',
    actor: any,
    args: any[],
    operationId: string,
  ) => {
    const apt = ApartmentSchema.parse(args[0]);
    const b = buildingFor(actor, apt.buildingId);
    canWrite(actor, b);
    links(b, apt);
    if (operation === 'updateApartment') {
      const existingApt = b.apartments.find((a: any) => a.id === apt.id && !a.archivedAt);
      check(existingApt, 'Lot introuvable.', 404);
      check(
        (existingApt.ownerId || null) === (apt.ownerId || null),
        'Utilisez la procédure explicite de transfert de copropriétaire (assignApartmentOwner).',
        409,
      );
    } else {
      delete apt.id;
    }
    args[0] = apt;
    return executeDispatched(actor, operation, args, operationId, {
      building: b,
      buildingId: b.id,
    });
  };

  const handleUpsertResident = (
    operation: 'addResident' | 'updateResident',
    actor: any,
    args: any[],
    operationId: string,
  ) => {
    let b: any;
    let buildingId: string | undefined;
    let changedCredentials: DispatchedExecutionOptions['changedCredentials'];
    const r = ResidentSchema.parse(args[0]);
    b = buildingFor(actor, r.buildingId);
    buildingId = b.id;
    canWrite(actor, b);
    r.syndicId = b.syndicId;
    r.email = (r.email || "").trim().toLowerCase();
    for (const field of secretFields) Reflect.deleteProperty(r, field);
    if (operation === "addResident" && r.apartmentId)
      check(
        b.apartments.some((a: any) => a.id === r.apartmentId && !a.archivedAt),
        "Lot non lié.",
        400,
      );
    let wantsAccount = false;
    if (operation === "updateResident") {
      const old = b.residents.find((x: any) => x.id === r.id);
      check(old, "Résident introuvable.", 404);
      check(r.isOwner === old.isOwner &&
        (r.apartmentId === undefined || (r.apartmentId || undefined) === old.apartmentId),
        "Utilisez une affectation explicite du lot pour modifier les associations.", 409);
      r.apartmentId = old.apartmentId;
      const oldEmail = (old.email || "").trim().toLowerCase();
      if (oldEmail !== r.email && firebaseLinkedResidentIds(state).has(old.id))
        throw new OperationError(LINKED_RESIDENT_EMAIL_MESSAGE, 409, LINKED_RESIDENT_EMAIL_CODE);
      if (old.hasAccount) {
        check(
          Boolean(r.email),
          "Un résident disposant d'un compte portail doit conserver une adresse email valide.",
          400,
        );
        wantsAccount = true;
      }
      if (old.hasAccount && oldEmail !== r.email)
        changedCredentials = { kind: "Resident", id: r.id! };
    } else {
      const apt = b.apartments.find((a: any) => a.id === r.apartmentId);
      check(!apt || !(r.isOwner ? apt.ownerId : apt.tenantId),
        "Lot déjà occupé. Utilisez une affectation explicite du lot.", 409);
      if (args[1] === true) {
        check(
          Boolean(r.email),
          "Adresse email requise pour créer un accès portail.",
          400,
        );
      }
      if (!r.email) args[1] = false;
      wantsAccount = Boolean(r.email && args[1] !== false);
      delete r.id;
    }
    if (r.email) {
      check(
        !(b.residents || []).some(
          (x: any) =>
            !x.archivedAt &&
            x.id !== r.id &&
            String(x.email || "").trim().toLowerCase() === r.email,
        ),
        "Email déjà lié à un compte.",
        409,
      );
      if (wantsAccount) {
        check(
          emailAvailable(r.email, "residentId", r.id),
          "Email déjà lié à un compte.",
          409,
        );
      } else {
        const nonResidentConflict =
          (transactionState.syndik_prod_prestataire_accounts_v1 || []).some(
            (u: any) => !u.disabled && u.email?.toLowerCase() === r.email,
          ) ||
          (transactionState.syndik_prod_registered_users_v1 || []).some(
            (u: any) =>
              !u.disabled &&
              u.email?.toLowerCase() === r.email &&
              u.profile?.role !== "resident",
          );
        check(!nonResidentConflict, "Email déjà lié à un compte.", 409);
      }
    }
    args[0] = r;
    return executeDispatched(actor, operation, args, operationId, {
      building: b,
      buildingId,
      changedCredentials,
    });
  };

  return {
    addBuilding: (actor, args, operationId) => {
    manager(actor);
    const s = cabinetFor(actor, str(args[0]));
    const graceDays =
      resolvePlatformBillingConfig(transactionState).publicConfig
        .commercialPolicy?.gracePeriodDays ?? 0;
    check(
      actor.role === "admin" || subscriptionCanWrite(s, graceDays),
      "Abonnement expiré.",
      402,
    );
    const plan = PLANS[s.subscriptionPlan as keyof typeof PLANS];
    check(plan, "Forfait invalide.", 400);
    check(
      getBuildingCapacity(s).canAdd,
      "Limite du forfait atteinte.",
      409,
    );
    const defaultReserveRate = resolveLegalFramework(
      transactionState.__legalFrameworkConfig,
    ).rules.defaultReserveFundPercent;
    const data = BuildingSchema.omit({ id: true }).parse({
        ...args[1],
        reserveFundRate: args[1].reserveFundRate !== undefined ? args[1].reserveFundRate
          : args[1].reserveFundPercentage !== undefined ? args[1].reserveFundPercentage : defaultReserveRate,
        syndicId: s.id,
      });
    if (data.bankRib && data.bankRib.trim() !== "")
      check(
        /^\d{24}$/.test(data.bankRib.replace(/\s/g, "")),
        "RIB invalide (24 chiffres requis).",
        400,
      );
    const initialLotSchema = ApartmentSchema.omit({
      id: true,
      buildingId: true,
      tantiemes: true,
    }).extend({
      tantiemes: z.number().nonnegative().optional(),
    });
    const lots = z
      .array(initialLotSchema)
      .max(500)
      .parse(args[1].apartments || []);
    check(
      lots.every((a) => !a.ownerId && !a.tenantId) &&
        new Set(lots.map((a) => a.number.trim().toLowerCase())).size ===
          lots.length,
      "Lots initiaux invalides.",
      400,
    );
    args[1] = { ...data, apartments: lots };
      return executeDispatched(actor, 'addBuilding', args, operationId);
    },

    updateBuilding: (actor, args, operationId) => {
      const buildingId = str(args[0]);
      const b = buildingFor(actor, buildingId);
      canWrite(actor, b);
      check(
        Object.keys(object(args[1])).every((k) =>
          [
            ...Object.keys(BuildingSchema.shape).filter(
              (k) => !["id", "syndicId"].includes(k),
            ),
            "syncApartmentFees",
          ].includes(k),
        ),
        "Champ immeuble protégé.",
      );
      BuildingSchema.partial().parse(args[1]);
      if (args[1].bankRib && String(args[1].bankRib).trim() !== "")
        check(
          /^\d{24}$/.test(String(args[1].bankRib).replace(/\s/g, "")),
          "RIB invalide (24 chiffres requis).",
          400,
        );
      return executeDispatched(actor, 'updateBuilding', args, operationId, {
        building: b,
        buildingId,
      });
    },

    deleteBuilding: (actor, args) => {
      const buildingId = str(args[0]);
      const b = buildingFor(actor, buildingId);
      canWrite(actor, b);
      return buildingCommands.archiveBuilding(actor, b);
    },

    addApartment: (actor, args, operationId) =>
      handleUpsertApartment('addApartment', actor, args, operationId),

    updateApartment: (actor, args, operationId) =>
      handleUpsertApartment('updateApartment', actor, args, operationId),

    addApartmentsBulk: (actor, args, operationId) => {
      const buildingId = str(args[0]);
      const b = buildingFor(actor, buildingId);
      canWrite(actor, b);
      args[1] = z
        .array(ApartmentSchema.omit({ id: true, buildingId: true }))
        .max(500)
        .parse(args[1]);
      for (const a of args[1]) links(b, a);
      check(
        new Set(args[1].map((a: any) => String(a.number || "").trim().toLowerCase())).size ===
          args[1].length,
        "Numéros en double.",
        409,
      );
      return executeDispatched(actor, 'addApartmentsBulk', args, operationId, {
        building: b,
        buildingId,
      });
    },

    rebalanceBuildingTantiemes: (actor, args, operationId) => {
      const buildingId = str(args[0]);
      const b = buildingFor(actor, buildingId);
      canWrite(actor, b);
      return executeDispatched(actor, 'rebalanceBuildingTantiemes', args, operationId, {
        building: b,
        buildingId,
      });
    },

    deleteApartment: (actor, args) => {
    const row = nested(actor, "apartments", str(args[0]));
    const openVotingAg = (transactionState.syndik_prod_ag_v1 || []).some(
      (ag: any) =>
        ag.buildingId === row.b.id &&
        ag.isVotingOpen === true &&
        !["completed", "closed"].includes(ag.status),
    );
    check(
      !openVotingAg,
      "Impossible d'archiver ce lot : une Assemblée Générale a un scrutin ouvert.",
      409,
    );
    const pendingProof = (
      transactionState.syndik_prod_payment_proofs_v1 || []
    ).some((p: any) => {
      if (p.buildingId !== row.b.id || p.status !== "pending") return false;
      if (p.apartmentId === row.item.id) return true;
      const charge = (transactionState.syndik_prod_charges_v1 || []).find(
        (c: any) => c.id === p.chargeId,
      );
      return charge?.apartmentId === row.item.id;
    });
    check(
      !pendingProof,
      "Impossible d'archiver ce lot : un justificatif de paiement est en attente de validation.",
      409,
    );
    const affectedResidentIds = new Set<string>();
    if (row.item.ownerId) affectedResidentIds.add(row.item.ownerId);
    if (row.item.tenantId) affectedResidentIds.add(row.item.tenantId);
    row.item.archivedAt = new Date().toISOString();
    row.item.ownerId = null;
    row.item.tenantId = null;
    for (const res of row.b.residents || []) {
      if (res.apartmentId === row.item.id) {
        res.apartmentId = (row.b.apartments || []).find(
          (a: any) =>
            !a.archivedAt &&
            a.id !== row.item.id &&
            (a.ownerId === res.id || a.tenantId === res.id),
        )?.id;
        affectedResidentIds.add(res.id);
      }
    }
    for (const resId of affectedResidentIds) {
      syncResidentAccountApartment(transactionState, row.b, resId);
    }
    appendAudit(transactionState, actor, "deleteApartment", row.b.id);
    return true;
    },

    assignApartmentOwner: (actor, args, operationId) => {
      let b: any;
    const input = object(args[0]);
    b = buildingFor(actor, str(input.buildingId));
    canWrite(actor, b);
    const apt = b.apartments.find((a: any) => a.id === input.apartmentId && !a.archivedAt);
    check(apt, "Lot introuvable.", 404);
    check(Object.prototype.hasOwnProperty.call(input, "expectedOwnerId") &&
      (apt.ownerId || null) === input.expectedOwnerId,
      "Le propriétaire a changé. Actualisez le lot avant le transfert.", 409);
    const reason = str(input.reason).trim();
    check(reason.length >= 3 && reason.length <= 1000, "Motif du transfert requis.", 400);
    const next = input.residentId === null ? null : b.residents.find((r: any) =>
      r.id === input.residentId && r.isOwner && !r.archivedAt && r.buildingId === b.id && r.syndicId === b.syndicId);
    check(input.residentId === null || next, "Propriétaire non lié.", 400);
    const previousOwnerId = apt.ownerId || null;
    const nextOwnerId = next?.id || null;
    check(
      previousOwnerId !== nextOwnerId,
      "Ce copropriétaire est déjà titulaire de ce lot.",
      409,
    );
    apt.ownerId = nextOwnerId;
    const previous = b.residents.find((r: any) => r.id === previousOwnerId);
    if (previous && previous.apartmentId === apt.id && previousOwnerId !== apt.ownerId)
      previous.apartmentId = b.apartments.find((a: any) => !a.archivedAt && a.ownerId === previous.id)?.id;
    if (
      next &&
      (!next.apartmentId ||
        !b.apartments.some(
          (a: any) =>
            !a.archivedAt && a.id === next.apartmentId && a.ownerId === next.id,
        ))
    )
      next.apartmentId = apt.id;
    if (previous) syncResidentAccountApartment(transactionState, b, previous.id);
    if (next) syncResidentAccountApartment(transactionState, b, next.id);
    appendAudit(transactionState, actor, "assignApartmentOwner", b.id, {
      apartmentId: apt.id, previousOwnerId, ownerId: apt.ownerId, reason, operationId,
    });
    return apt;
    },

    importCoproprieteBatch: (actor, args, operationId) => {
      let b: any;
      let buildingId: string | undefined;
    const input = object(args[0]);
    b = buildingFor(actor, str(input.buildingId));
    buildingId = b.id;
    canWrite(actor, b);
    const rawRows = z.array(z.any()).min(1).max(300).parse(input.rows);

    const ImportRowSchema = z.object({
      number: z.string().trim().min(1).max(40),
      floor: z.number().int().min(-5).max(200),
      area: z.number().positive().max(100000),
      tantiemes: z.number().nonnegative().max(1000000),
      monthlyFees: z.number().nonnegative().max(1000000).optional(),
      coproType: z
        .enum(["apartment", "duplex", "villa", "commercial", "parking", "box", "bureau"])
        .optional(),
      ownerName: z.string().trim().max(160).optional(),
      ownerPhone: z.string().trim().max(40).optional(),
      ownerEmail: z.string().trim().max(160).optional(),
      ownerCin: z.string().trim().max(30).optional(),
      tenantName: z.string().trim().max(160).optional(),
      tenantPhone: z.string().trim().max(40).optional(),
      tenantEmail: z.string().trim().max(160).optional(),
      openingArrearsAmount: z.number().nonnegative().max(10000000).optional(),
      openingArrearsPeriod: z.string().trim().max(120).optional(),
    });

    const parsedRows = rawRows.map((row) => ImportRowSchema.parse(row));
    const existingLotNumbers = new Set(
      (b.apartments || [])
        .filter((a: any) => !a.archivedAt)
        .map((a: any) => String(a.number).trim().toLowerCase()),
    );
    const batchLotNumbers = new Set<string>();
    for (const row of parsedRows) {
      const normNum = row.number.toLowerCase();
      check(
        !existingLotNumbers.has(normNum),
        `Le lot « ${row.number} » existe déjà dans cet immeuble.`,
        409,
      );
      check(
        !batchLotNumbers.has(normNum),
        `Numéro de lot en double dans l'import : « ${row.number} ».`,
        400,
      );
      batchLotNumbers.add(normNum);
      if (row.ownerEmail && row.ownerEmail !== "") {
        z.string().email("Email propriétaire invalide.").parse(row.ownerEmail);
      }
      if (row.tenantEmail && row.tenantEmail !== "") {
        z.string().email("Email locataire invalide.").parse(row.tenantEmail);
      }
      if (row.openingArrearsAmount && cents(row.openingArrearsAmount) > 0) {
        check(
          Boolean(row.ownerName && row.ownerName.length >= 2),
          `Renseignez le propriétaire du lot « ${row.number} » pour importer un arriéré initial.`,
          400,
        );
      }
    }

    b.apartments = b.apartments || [];
    b.residents = b.residents || [];
    const charges = (transactionState.syndik_prod_charges_v1 ??= []);
    const nowIso = new Date().toISOString();
    const defaultArrearsPeriod = `${new Date().getUTCFullYear() - 1}-12`;

    let createdLotsCount = 0;
    let createdResidentsCount = 0;
    let createdArrearsCount = 0;

    const findOrCreateBuildingResident = (params: {
      name?: string;
      phone?: string;
      email?: string;
      cin?: string;
      isOwner: boolean;
      apartmentId: string;
    }): string | null => {
      const cleanName = (params.name || "").trim();
      if (cleanName.length < 2) return null;
      const cleanEmail = (params.email || "").trim().toLowerCase();
      const cleanPhone = (params.phone || "").trim() || "0600000000";
      const cleanCin = (params.cin || "").trim() || undefined;

      const existing = b.residents.find((r: any) => {
        if (r.archivedAt || Boolean(r.isOwner) !== params.isOwner) return false;
        if (cleanEmail && String(r.email || "").trim().toLowerCase() === cleanEmail) {
          return true;
        }
        if (cleanCin && String(r.cin || "").trim().toLowerCase() === cleanCin.toLowerCase()) {
          return true;
        }
        return (
          r.name.trim().toLowerCase() === cleanName.toLowerCase() &&
          String(r.phone || "").replace(/\D/g, "") === cleanPhone.replace(/\D/g, "")
        );
      });
      if (existing) return existing.id;

      if (cleanEmail) {
        check(
          !b.residents.some(
            (r: any) =>
              !r.archivedAt &&
              String(r.email || "").trim().toLowerCase() === cleanEmail,
          ),
          `L'email « ${cleanEmail} » est déjà associé à un autre rôle dans cet immeuble.`,
          409,
        );
      }

      const newResId = `res-${randomUUID().slice(0, 8)}`;
      b.residents.push({
        id: newResId,
        syndicId: b.syndicId,
        buildingId: b.id,
        apartmentId: params.apartmentId,
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        ...(cleanCin ? { cin: cleanCin } : {}),
        isOwner: params.isOwner,
        hasAccount: false,
      });
      createdResidentsCount += 1;
      return newResId;
    };

    for (const row of parsedRows) {
      const aptId = `apt-${randomUUID().slice(0, 8)}`;
      const ownerId = findOrCreateBuildingResident({
        name: row.ownerName,
        phone: row.ownerPhone,
        email: row.ownerEmail,
        cin: row.ownerCin,
        isOwner: true,
        apartmentId: aptId,
      });
      const tenantId = findOrCreateBuildingResident({
        name: row.tenantName,
        phone: row.tenantPhone,
        email: row.tenantEmail,
        isOwner: false,
        apartmentId: aptId,
      });

      const newApt = {
        id: aptId,
        buildingId: b.id,
        number: row.number,
        floor: row.floor,
        area: row.area,
        tantiemes: row.tantiemes,
        monthlyFees:
          row.monthlyFees !== undefined
            ? row.monthlyFees
            : b.monthlySyndicFees ?? 250,
        coproType: row.coproType || "apartment",
        ownerId: ownerId || null,
        tenantId: tenantId || null,
      };
      b.apartments.push(newApt);
      createdLotsCount += 1;

      const arrearsCents = row.openingArrearsAmount ? cents(row.openingArrearsAmount) : 0;
      if (arrearsCents > 0 && ownerId) {
        const period = row.openingArrearsPeriod || defaultArrearsPeriod;
        const chgId = `opening:${b.id}:${aptId}:${period}`;
        if (!charges.some((c: any) => c.id === chgId)) {
          const dueDate = /^\d{4}-(0[1-9]|1[0-2])$/.test(period)
            ? `${period}-01`
            : `${defaultArrearsPeriod}-01`;
          charges.push({
            id: chgId,
            buildingId: b.id,
            syndicId: b.syndicId,
            apartmentId: aptId,
            residentId: ownerId,
            period,
            periodKey: period,
            amount: arrearsCents / 100,
            paidAmount: 0,
            status: "overdue",
            dueDate,
            chargeType: "opening_arrears",
            openingArrears: true,
            description: `Arriéré initial importé (${period}) — Lot ${row.number}`,
            createdAt: nowIso,
          });
          createdArrearsCount += 1;
        }
      }
    }

    appendAudit(transactionState, actor, "importCoproprieteBatch", b.id, {
      createdLotsCount,
      createdResidentsCount,
      createdArrearsCount,
      operationId,
    });
    return { createdLotsCount, createdResidentsCount, createdArrearsCount };
    },

    setResidentRole: (actor, args, operationId) => {
      let b: any;
      let buildingId: string | undefined;
    const input = object(args[0]);
    b = buildingFor(actor, str(input.buildingId));
    buildingId = b.id;
    canWrite(actor, b);
    const residentId = str(input.residentId, 120);
    const nextIsOwner = z.boolean().parse(input.isOwner);
    const target = (b.residents || []).find(
      (x: any) => x.id === residentId && !x.archivedAt,
    );
    check(target, "Résident introuvable.", 404);
    const hasLinkedLots = (b.apartments || []).some(
      (a: any) =>
        !a.archivedAt &&
        (a.ownerId === residentId || a.tenantId === residentId),
    );
    check(
      !hasLinkedLots,
      "Retirez d'abord les lots associés avant de changer le statut Propriétaire / Locataire.",
      409,
    );
    target.isOwner = nextIsOwner;
    for (const acc of transactionState.syndik_prod_resident_accounts_v1 || []) {
      if (acc.residentId === residentId) acc.isOwner = nextIsOwner;
    }
    for (const u of transactionState.syndik_prod_registered_users_v1 || []) {
      if (
        u?.uid === `user-res-${residentId}` ||
        u?.uid === `res-${residentId}` ||
        u?.profile?.residentId === residentId
      ) {
        if (u.profile) u.profile.isOwner = nextIsOwner;
      }
    }
    appendAudit(transactionState, actor, "setResidentRole", b.id, {
      residentId,
      isOwner: nextIsOwner,
      operationId,
    });
    return target;
    },

    addResident: (actor, args, operationId) =>
      handleUpsertResident('addResident', actor, args, operationId),

    updateResident: (actor, args, operationId) =>
      handleUpsertResident('updateResident', actor, args, operationId),

    deleteResident: (actor, args) => {
      const row = nested(actor, 'residents', str(args[0]));
      const b = row.b;
      const openVotingAg = (transactionState.syndik_prod_ag_v1 || []).some(
        (ag: any) =>
          ag.buildingId === b.id &&
          ag.isVotingOpen === true &&
          !["completed", "closed"].includes(ag.status),
      );
      check(
        !openVotingAg,
        "Impossible d'archiver ce résident : une Assemblée Générale a un scrutin ouvert.",
        409,
      );
      const pendingProof = (
        transactionState.syndik_prod_payment_proofs_v1 || []
      ).some(
        (p: any) =>
          p.buildingId === b.id &&
          p.residentId === row.item.id &&
          p.status === "pending",
      );
      check(
        !pendingProof,
        "Impossible d'archiver ce résident : un justificatif de paiement est en attente de validation.",
        409,
      );
      row.item.archivedAt = new Date().toISOString();
      row.item.hasAccount = false;
      row.item.apartmentId = undefined;
      for (const apt of b.apartments)
        for (const field of ["ownerId", "tenantId"])
          if (apt[field] === row.item.id) apt[field] = null;
      for (const item of transactionState.syndik_prod_marketplace_v1 || []) {
        if (
          item.buildingId === b.id &&
          (item.residentId === row.item.id || item.sellerId === row.item.id) &&
          item.status !== "sold"
        ) {
          item.status = "sold";
        }
      }
      syncResidentAccountApartment(transactionState, b, row.item.id);
      disableAccount(row.item.id, "residentId");
      appendAudit(transactionState, actor, "deleteResident", b.id);
      return true;
    },

    regenerateResidentCredentials: (actor, args, operationId) => {
      const row = nested(actor, 'residents', str(args[0]));
      check(!row.item.archivedAt, 'Résident archivé.', 409);
      const residentEmail = String(row.item.email || '').trim().toLowerCase();
      check(Boolean(residentEmail), 'Adresse email requise.', 400);
      check(
        emailAvailable(residentEmail, 'residentId', row.item.id),
        'Email déjà lié à un compte.',
        409,
      );
      return executeDispatched(actor, 'regenerateResidentCredentials', args, operationId, {
        building: row.b,
        buildingId: row.b.id,
      });
    },

    recordResidentCredentialShare: (actor, args, operationId) => {
      const row = nested(actor, 'residents', str(args[0]));
      check(!row.item.archivedAt, 'Résident archivé.', 409);
      return executeDispatched(actor, 'recordResidentCredentialShare', args, operationId, {
        building: row.b,
        buildingId: row.b.id,
      });
    },

    savePrestataire: (actor, args, operationId) => {
      let b: any;
      let buildingId: string | undefined;
      let changedCredentials: DispatchedExecutionOptions['changedCredentials'];
    const raw = object(args[0]);
    b = buildingFor(actor, str(raw.buildingId));
    buildingId = b.id;
    canWrite(actor, b);
    const cleaned = { ...raw };
    for (const field of [
      ...secretFields,
      "hasAccount",
      "rating",
      "reviews",
      "reviewsCount",
      "archivedAt",
      "completedJobsCount",
      "interventionsCount",
      "totalPaid",
    ])
      delete cleaned[field];
    const p = PrestataireSchema.parse(cleaned);
    const resolvedId =
      typeof p.id === "string" && p.id.trim()
        ? p.id.trim()
        : `prest-${randomUUID()}`;
    const old = (transactionState.syndik_prod_prestataires_v1 || []).find(
      (x: any) => x.id === resolvedId,
    );
    check(!old || old.buildingId === b.id, "Prestataire non lié.");
    check(!old?.archivedAt, "Prestataire archivé.", 409);
    const isActive = p.active !== false;
    if (!isActive) args[1] = false;
    const needsAccount = Boolean(args[1] || (old?.hasAccount && isActive));
    const email = String(p.email || "").trim().toLowerCase();
    p.email = needsAccount || email ? z.string().email().parse(email) : "";
    if (p.email && isActive)
      check(
        emailAvailable(String(p.email), "prestataireId", resolvedId),
        "Email déjà lié.",
        409,
      );
    if (old?.hasAccount && isActive && old.email.toLowerCase() !== p.email)
      changedCredentials = { kind: "Prestataire", id: resolvedId };
    args[0] = { ...p, id: resolvedId, active: isActive, syndicId: b.syndicId };
      return executeDispatched(actor, 'savePrestataire', args, operationId, {
        building: b,
        buildingId,
        changedCredentials,
      });
    },

    deletePrestataire: (actor, args) => {
      const row = record(actor, 'syndik_prod_prestataires_v1', str(args[0]), true);
      const b = row.b;
      row.item.archivedAt = new Date().toISOString();
      row.item.active = false;
      for (const req of transactionState.syndik_prod_maintenance_v1 || []) {
        if (
          req.buildingId === b.id &&
          req.status !== "completed" &&
          (req.prestataireId === row.item.id || req.assignedTo === row.item.id)
        ) {
          req.prestataireId = "";
          req.assignedTo = "";
          req.completionPending = false;
          (req.updates ??= []).push({
            id: randomUUID(),
            status: req.status,
            title: "Prestataire désaffecté",
            note: `Le prestataire ${row.item.name} a été archivé et désaffecté de cette intervention.`,
            updatedBy: actorDisplayName(actor, b),
            updatedByRole: actor.role === "admin" ? "syndic" : actor.role,
            timestamp: new Date().toISOString(),
          });
        }
      }
      disableAccount(row.item.id, "prestataireId");
      appendAudit(transactionState, actor, "deletePrestataire", b.id);
      return true;
    },

    regeneratePrestataireCredentials: (actor, args, operationId) => {
      const row = record(actor, 'syndik_prod_prestataires_v1', str(args[0]), true);
      check(!row.item.archivedAt, 'Prestataire archivé.', 409);
      check(row.item.active !== false, 'Prestataire inactif.', 409);
      const slug =
        String(row.item.name || '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
          .slice(0, 12) || 'prestataire';
      const targetEmail =
        String(row.item.email || '').trim().toLowerCase() || `contact@${slug}.ma`;
      check(
        emailAvailable(targetEmail, 'prestataireId', row.item.id),
        'Email déjà lié.',
        409,
      );
      return executeDispatched(actor, 'regeneratePrestataireCredentials', args, operationId, {
        building: row.b,
        buildingId: row.b.id,
      });
    },

    recordPrestataireCredentialShare: (actor, args, operationId) => {
      const row = record(actor, 'syndik_prod_prestataires_v1', str(args[0]), true);
      check(!row.item.archivedAt, 'Prestataire archivé.', 409);
      check(row.item.active !== false, 'Prestataire inactif.', 409);
      return executeDispatched(actor, 'recordPrestataireCredentialShare', args, operationId, {
        building: row.b,
        buildingId: row.b.id,
      });
    },

    addPrestataireReview: (actor, args, operationId) => {
      const row = record(actor, 'syndik_prod_prestataires_v1', str(args[0]), false);
      const b = row.b;
      check(actor.role === "resident", "Avis réservé aux résidents.");
      check(
        !row.item.archivedAt && row.item.active !== false,
        "Impossible d'évaluer un prestataire archivé ou inactif.",
        409,
      );
      const reviewerId = actorIdentity(actor);
      check(
        !(row.item.reviews || []).some((rev: any) => rev.residentId === reviewerId),
        "Vous avez déjà publié un avis pour ce prestataire.",
        409,
      );
      const rawReview = pick(args[1], ["rating", "comment"]);
      const rating = Number(rawReview.rating);
      check(
        Number.isInteger(rating) && rating >= 1 && rating <= 5,
        "Note invalide (entier de 1 à 5 requis).",
        400,
      );
      const comment =
        typeof rawReview.comment === "string" ? rawReview.comment.trim() : "";
      check(comment.length <= 2000, "Commentaire trop long.", 400);
      const reviewerName = actorDisplayName(actor, b);
      const reviewerApt = residentApartmentLabel(b, reviewerId);
      args[1] = {
        rating,
        comment,
        residentId: reviewerId,
        residentName: reviewerName,
        apartmentNumber: reviewerApt,
        authorName: reviewerName,
        authorRole: "resident",
        date: new Date().toISOString(),
      };
      return executeDispatched(actor, 'addPrestataireReview', args, operationId, {
        building: b,
        buildingId: b.id,
      });
    },

    deleteDocument: (actor, args, operationId) => {
      const row = nested(actor, 'documents', str(args[0]?.id));
      args[0] = row.item;
      return executeDispatched(actor, 'deleteDocument', args, operationId, {
        building: row.b,
        buildingId: row.b.id,
      });
    },
  };
}
