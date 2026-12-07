import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { TransactionSchema } from '../../../utils/validation';
import type { CommandHandlerContext, CommandRegistry } from './types';

export type MaintenanceCommandKeys =
  | 'addMaintenanceRequest'
  | 'updateMaintenanceRequest'
  | 'confirmMaintenanceCompletion'
  | 'reopenMaintenance'
  | 'recordMaintenanceExpense';

const ALLOWED_MAINTENANCE_CATEGORIES = [
  'elevator',
  'plumbing',
  'electrical',
  'common_area',
  'cleaning',
  'security',
  'other',
] as const;

const ALLOWED_MAINTENANCE_PRIORITIES = [
  'low',
  'medium',
  'high',
  'emergency',
] as const;

export function createMaintenanceHandlers(
  ctx: CommandHandlerContext,
): Pick<CommandRegistry, MaintenanceCommandKeys> {
  const check: CommandHandlerContext['check'] = ctx.check;
  const {
    transactionState,
    object,
    str,
    pick,
    cents,
    actorIdentity,
    buildingFor,
    canWrite,
    record,
    validateAttachments,
    validateMediaUrl,
    validateMediaUrls,
    actorDisplayName,
    maintenanceStatusFr,
    notice,
    notifyCabinetSyndics,
    assertPeriod,
    appendAudit,
    dispatch,
    executeDispatched,
  } = ctx;

  const handleConfirmOrReopen = (
    operation: 'confirmMaintenanceCompletion' | 'reopenMaintenance',
    actor: any,
    args: any[],
  ) => {
    let b: any;
    let buildingId: string | undefined;
    const row = record(
        actor,
        "syndik_prod_maintenance_v1",
        str(args[0]),
        false,
      ),
      request = row.item;
    b = row.b;
    buildingId = b.id;
    if (actor.role === "resident")
      check(
        request.residentId === actorIdentity(actor),
        "Signalement non lié.",
      );
    if (actor.role === "provider")
      check(
        [request.prestataireId, request.assignedTo].includes(
          actorIdentity(actor),
        ),
        "Intervention non affectée.",
      );
    validateAttachments(actor, b, [args[1], args[2]], request);
    const displayActor = actorDisplayName(actor, b);
    const stepRole = actor.role === "admin" ? "syndic" : actor.role;
      check(
        actor.role !== "provider",
        "Validation réservée au demandeur ou syndic.",
      );
      if (operation === "confirmMaintenanceCompletion") {
        check(
          request.completionPending,
          "Aucune intervention à valider.",
          409,
        );
      } else {
        check(
          request.status === "completed",
          "Seule une intervention clôturée peut être réouverte.",
          409,
        );
      }
      request.completionPending = false;
      request.status =
        operation === "confirmMaintenanceCompletion" ? "completed" : "pending";
      request.completedAt =
        request.status === "completed" ? new Date().toISOString() : undefined;
      (request.updates ??= []).push({
        id: randomUUID(),
        title:
          operation === "confirmMaintenanceCompletion"
            ? "Intervention validée"
            : "Intervention réouverte",
        note: str(args[1]),
        status: request.status,
        updatedBy: displayActor,
        updatedByRole: stepRole,
        timestamp: new Date().toISOString(),
      });
      const label = request.title || "Intervention";
      if (actor.role === "resident") {
        notifyCabinetSyndics(
          b,
          operation === "confirmMaintenanceCompletion"
            ? "Intervention validée par le résident"
            : "Intervention réouverte par le résident",
          `${displayActor} : ${label}`,
          "maintenance",
          "/maintenance",
        );
      } else {
        notice(
          request.residentId,
          b,
          "Suivi intervention",
          `${label} : ${maintenanceStatusFr(request.status, false)}`,
          "maintenance",
          "/resident",
        );
      }
      appendAudit(transactionState, actor, operation, b.id);
      return request;
  };

  return {
    addMaintenanceRequest: (actor, args, operationId) => {
      let b: any;
      let buildingId: string | undefined;
    const input = object(args[0]);
    b = buildingFor(actor, str(input.buildingId), false);
    buildingId = b.id;
    canWrite(actor, b);
    check(actor.role !== "provider", "Rôle interdit.");
    validateAttachments(actor, b, input);
    const id = actor.role === "resident" ? actorIdentity(actor) : actor.uid;
    const category =
      input.category !== undefined && String(input.category).trim() !== ""
        ? z.enum(ALLOWED_MAINTENANCE_CATEGORIES).parse(input.category)
        : "other";
    const priority =
      input.priority !== undefined && String(input.priority).trim() !== ""
        ? z.enum(ALLOWED_MAINTENANCE_PRIORITIES).parse(input.priority)
        : "medium";
    const title =
      input.title !== undefined && String(input.title).trim() !== ""
        ? z.string().trim().min(1).max(200).parse(input.title)
        : undefined;
    const description = z.string().trim().min(1).max(5000).parse(input.description);
    const location =
      input.location !== undefined && String(input.location).trim() !== ""
        ? z.string().trim().max(200).parse(input.location)
        : undefined;
    const photoUrl = validateMediaUrl(input.photoUrl);
    const photos = validateMediaUrls(input.photos);

    let apartmentId: string | undefined;
    let apartmentNumber: string | undefined;
    const rawAptId =
      typeof input.apartmentId === "string" ? input.apartmentId.trim() : "";
    const rawAptNum =
      typeof input.apartmentNumber === "string"
        ? input.apartmentNumber.trim()
        : "";
    if (
      rawAptId === "common" ||
      /^(parties\s*communes|common|common_area|المناطق\s*المشتركة)$/i.test(rawAptNum)
    ) {
      apartmentId = "common";
      apartmentNumber = "Parties Communes";
    } else if (rawAptId) {
      const apt = (b.apartments || []).find(
        (a: any) => !a.archivedAt && a.id === rawAptId,
      );
      check(apt, "Lot introuvable dans cet immeuble.", 400);
      if (actor.role === "resident") {
        check(
          apt.ownerId === id || apt.tenantId === id,
          "Vous ne pouvez signaler que pour vos propres lots ou les parties communes.",
          403,
        );
      }
      apartmentId = apt.id;
      apartmentNumber = `Lot ${String(apt.number).replace(/^(Lot|شقة)\s+/i, "").trim()}`;
    } else if (actor.role === "resident") {
      const apts = (b.apartments || []).filter((a: any) => !a.archivedAt);
      const res = (b.residents || []).find((r: any) => !r.archivedAt && r.id === id);
      const linked =
        (res?.apartmentId &&
          apts.find(
            (a: any) =>
              a.id === res.apartmentId &&
              (a.ownerId === id || a.tenantId === id),
          )) ||
        apts.find((a: any) => a.ownerId === id || a.tenantId === id);
      if (linked) {
        apartmentId = linked.id;
        apartmentNumber = `Lot ${String(linked.number).replace(/^(Lot|شقة)\s+/i, "").trim()}`;
      }
    } else if (rawAptNum) {
      apartmentNumber = rawAptNum.slice(0, 80);
    }

    args[0] = {
      ...(title ? { title } : {}),
      description,
      category,
      priority,
      ...(location ? { location } : {}),
      ...(photoUrl ? { photoUrl } : {}),
      ...(photos ? { photos } : {}),
      ...(apartmentId ? { apartmentId } : {}),
      ...(apartmentNumber ? { apartmentNumber } : {}),
      residentId: id,
      residentName: actorDisplayName(actor, b),
      buildingId: b.id,
      syndicId: b.syndicId,
      status: "pending",
      createdAt: new Date().toISOString(),
    };
      return executeDispatched(actor, 'addMaintenanceRequest', args, operationId, {
        building: b,
        buildingId,
      });
    },

    confirmMaintenanceCompletion: (actor, args) =>
      handleConfirmOrReopen('confirmMaintenanceCompletion', actor, args),

    reopenMaintenance: (actor, args) =>
      handleConfirmOrReopen('reopenMaintenance', actor, args),

    updateMaintenanceRequest: (actor, args, operationId) => {
      let b: any;
      let buildingId: string | undefined;
    const row = record(
        actor,
        "syndik_prod_maintenance_v1",
        str(args[0]),
        false,
      ),
      request = row.item;
    b = row.b;
    buildingId = b.id;
    if (actor.role === "resident")
      check(
        request.residentId === actorIdentity(actor),
        "Signalement non lié.",
      );
    if (actor.role === "provider")
      check(
        [request.prestataireId, request.assignedTo].includes(
          actorIdentity(actor),
        ),
        "Intervention non affectée.",
      );
    validateAttachments(actor, b, [args[1], args[2]], request);
    const displayActor = actorDisplayName(actor, b);
    const stepRole = actor.role === "admin" ? "syndic" : actor.role;
    const isManager = ["admin", "syndic"].includes(actor.role);
    if (!isManager) {
      check(
        request.status !== "completed",
        "Intervention clôturée : modification non autorisée.",
        409,
      );
    }
    const fields =
      actor.role === "resident"
        ? ["description", "photos", "photoUrl"]
        : actor.role === "provider"
          ? [
              "status",
              "photos",
              "photoUrl",
              "estimatedCompletionDate",
              "providerProposedCost",
              "providerInvoiceRef",
            ]
          : [
              "description",
              "status",
              "priority",
              "assignedTo",
              "prestataireId",
              "estimatedCompletionDate",
              "cost",
              "invoiceRef",
              "providerProposedCost",
              "providerInvoiceRef",
              "photos",
              "photoUrl",
              "syndicNotes",
            ];
    check(
      Object.keys(object(args[1])).every((k) => fields.includes(k)),
      "Champ de suivi protégé.",
    );
    if ("providerProposedCost" in args[1]) {
      if (args[1].providerProposedCost === null || args[1].providerProposedCost === "") {
        args[1].providerProposedCost = null;
      } else if (args[1].providerProposedCost !== undefined) {
        check(cents(args[1].providerProposedCost) >= 0, "Montant proposé invalide.", 400);
        args[1].providerProposedCost = cents(args[1].providerProposedCost) / 100;
      }
    }
    if ("providerInvoiceRef" in args[1]) {
      if (args[1].providerInvoiceRef === null || String(args[1].providerInvoiceRef).trim() === "") {
        args[1].providerInvoiceRef = "";
      } else {
        args[1].providerInvoiceRef = z.string().trim().max(120).parse(args[1].providerInvoiceRef);
      }
    }
    if ("priority" in args[1] && args[1].priority !== undefined) {
      args[1].priority = z.enum(ALLOWED_MAINTENANCE_PRIORITIES).parse(args[1].priority);
    }
    if ("photoUrl" in args[1] && args[1].photoUrl !== undefined && args[1].photoUrl !== null && args[1].photoUrl !== "") {
      args[1].photoUrl = validateMediaUrl(args[1].photoUrl);
    }
    if ("photos" in args[1] && args[1].photos !== undefined) {
      args[1].photos = validateMediaUrls(args[1].photos) || [];
    }
    if (args[2]?.stepPhotos !== undefined) {
      args[2] = { ...args[2], stepPhotos: validateMediaUrls(args[2].stepPhotos) };
    }
    if ("prestataireId" in args[1] || "assignedTo" in args[1]) {
      const id = args[1].prestataireId ?? args[1].assignedTo ?? "";
      check(
        !args[1].prestataireId ||
          !args[1].assignedTo ||
          args[1].prestataireId === args[1].assignedTo,
        "Sélectionnez un seul prestataire.",
        400,
      );
      if (id)
        check(
          (transactionState.syndik_prod_prestataires_v1 || []).some(
            (p: any) =>
              p.id === id &&
              p.buildingId === b.id &&
              !p.archivedAt &&
              p.active !== false,
          ),
          "Sélectionnez un prestataire actif de cet immeuble.",
          400,
        );
      args[1].prestataireId = id;
      args[1].assignedTo = id;
    }
    if (args[1].status) {
      check(
        ["pending", "in_progress", "completed"].includes(args[1].status),
        "Statut invalide.",
        400,
      );
      if (actor.role === "provider") {
        check(
          !(request.status === "in_progress" && args[1].status === "pending"),
          "Transition de statut non autorisée pour un prestataire.",
          409,
        );
      }
    }
    if ("cost" in args[1]) {
      if (args[1].cost === null || args[1].cost === "") {
        args[1].cost = null;
      } else if (args[1].cost !== undefined) {
        check(cents(args[1].cost) >= 0, "Coût invalide.", 400);
      }
    }
    if ("invoiceRef" in args[1]) {
      if (args[1].invoiceRef === null || String(args[1].invoiceRef).trim() === "") {
        args[1].invoiceRef = "";
      } else {
        args[1].invoiceRef = z.string().trim().max(120).parse(args[1].invoiceRef);
      }
    }
    if ("syndicNotes" in args[1]) {
      if (args[1].syndicNotes === null || String(args[1].syndicNotes).trim() === "") {
        args[1].syndicNotes = "";
      } else {
        args[1].syndicNotes = z.string().trim().max(2000).parse(args[1].syndicNotes);
      }
    }
    if (actor.role === "provider" && args[1].status === "completed") {
      request.completionPending = true;
      args[1].status = "in_progress";
    } else if (args[1].status) {
      if (["completed", "pending"].includes(args[1].status)) {
        request.completionPending = false;
      }
      request.completedAt =
        args[1].status === "completed" ? new Date().toISOString() : undefined;
    }
    args[2] = {
      ...pick(args[2] || {}, ["title", "note", "stepPhotos"]),
      updatedBy: displayActor,
      updatedByRole: stepRole,
    };
      return executeDispatched(actor, 'updateMaintenanceRequest', args, operationId, {
        building: b,
        buildingId,
      });
    },

    recordMaintenanceExpense: async (actor, args, operationId) => {
      let b: any;
      let buildingId: string | undefined;
    const input = object(args[0]);
    b = buildingFor(actor, str(input.buildingId));
    buildingId = b.id;
    canWrite(actor, b);
    check(
      b.financials?.openingBalancesRecordedAt,
      "Confirmez les soldes initiaux dans les outils financiers avant de comptabiliser une dépense.",
      409,
    );
    const reqRow = record(actor, "syndik_prod_maintenance_v1", str(input.requestId));
    const reqItem = reqRow.item;
    check(reqRow.b.id === b.id, "Intervention non liée à cet immeuble.", 400);
    check(
      !reqItem.expenseTransactionId,
      "Cette intervention a déjà été comptabilisée en dépense.",
      409,
    );

    const rawAmount =
      input.amount !== undefined
        ? input.amount
        : reqItem.cost ?? reqItem.providerProposedCost;
    const amountCents = cents(rawAmount);
    check(amountCents > 0, "Indiquez un montant de dépense strictement positif.", 400);

    const todayIso = new Date().toISOString().slice(0, 10);
    assertPeriod(b, todayIso);

    const categoryMap: Record<string, string> = {
      elevator: "elevator",
      plumbing: "maintenance",
      electrical: "maintenance",
      cleaning: "cleaning",
      security: "security",
      common_area: "maintenance",
      other: "maintenance",
    };
    const resolvedCategory =
      typeof input.category === "string" && input.category.trim()
        ? input.category.trim()
        : categoryMap[reqItem.category] || "maintenance";
    const fundType = input.fundType === "reserve" ? "reserve" : "courant";
    const providerRecord = (transactionState.syndik_prod_prestataires_v1 || []).find(
      (p: any) => p.id === (reqItem.prestataireId || reqItem.assignedTo),
    );
    const invoiceNumber =
      typeof input.invoiceNumber === "string" && input.invoiceNumber.trim()
        ? input.invoiceNumber.trim().slice(0, 120)
        : reqItem.invoiceRef || reqItem.providerInvoiceRef || undefined;
    const description =
      typeof input.description === "string" && input.description.trim()
        ? input.description.trim().slice(0, 300)
        : `Intervention technique : ${reqItem.title || reqItem.description.slice(0, 80)}`;

    const parsedTx = TransactionSchema.parse({
      date: todayIso,
      description,
      amount: amountCents / 100,
      type: "expense",
      category: resolvedCategory,
      fundType,
      paymentMethod: "virement",
      documentType: invoiceNumber ? "facture" : "autre",
      ...(invoiceNumber ? { invoiceNumber, reference: invoiceNumber } : {}),
      ...(providerRecord?.name ? { thirdPartyName: providerRecord.name } : {}),
      ...(providerRecord?.ice ? { thirdPartyIce: providerRecord.ice } : {}),
      ...(input.allowOverdraft ? { allowOverdraft: true } : {}),
      ...(typeof input.overdraftOverrideReason === "string" && input.overdraftOverrideReason.trim()
        ? { overdraftOverrideReason: input.overdraftOverrideReason.trim() }
        : {}),
    });
    (parsedTx as any).paymentId = `journal:${operationId}`;

    await dispatch(
      actor,
      "addTransaction",
      [b.id, parsedTx],
      { cabinetId: b.syndicId, buildingId: b.id },
    );

    const updatedBuilding = buildingFor(actor, b.id);
    const createdTx = (updatedBuilding.financials?.transactions || []).find(
      (t: any) => t.paymentId === `journal:${operationId}`,
    );
    check(createdTx, "Écriture comptable introuvable après enregistrement.", 500);

    reqItem.expenseTransactionId = createdTx.id;
    reqItem.cost = amountCents / 100;
    if (invoiceNumber) reqItem.invoiceRef = invoiceNumber;

    appendAudit(transactionState, actor, "recordMaintenanceExpense", b.id, {
      requestId: reqItem.id,
      transactionId: createdTx.id,
      amount: amountCents / 100,
      operationId,
    });
    return { transaction: createdTx, requestId: reqItem.id };
    },
  };
}
