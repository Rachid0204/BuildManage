import { z } from 'zod';
import { TransactionSchema } from '../../../utils/validation';
import type { CommandHandlerContext, CommandRegistry } from './types';

export type FinanceCommandKeys =
  | 'generateMonthlyCharges'
  | 'submitPaymentProof'
  | 'submitPaymentProofsBatch'
  | 'reviewPaymentProof'
  | 'approvePaymentProofsBatch'
  | 'reconcileBankStatementCSV'
  | 'createQuittance'
  | 'generateQuittanceForCharge'
  | 'addTransaction'
  | 'createInvoiceForResident'
  | 'recordPayment'
  | 'setOpeningBalances'
  | 'closeFinancialPeriod'
  | 'reopenFinancialPeriod'
  | 'importOpeningArrears'
  | 'reversePayment'
  | 'transferFunds'
  | 'voidInvoice'
  | 'reverseExpense'
  | 'attachDocument';

export function createFinanceHandlers(
  ctx: CommandHandlerContext,
): Pick<CommandRegistry, FinanceCommandKeys> {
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
    notifyCabinetSyndics,
    appendAudit,
    dispatch,
    executeDispatched,
    financeCommands,
  } = ctx;

  const runDirectFinancialOp =
    (op: FinanceCommandKeys) => (actor: any, args: any[], operationId: string) => {
      const buildingId = str(args[0]);
      const b = buildingFor(actor, buildingId);
      canWrite(actor, b);
      return financeCommands.financialOperation(actor, op, args, b, operationId);
    };

  return {
    setOpeningBalances: runDirectFinancialOp('setOpeningBalances'),
    closeFinancialPeriod: runDirectFinancialOp('closeFinancialPeriod'),
    reopenFinancialPeriod: runDirectFinancialOp('reopenFinancialPeriod'),
    importOpeningArrears: runDirectFinancialOp('importOpeningArrears'),
    reversePayment: runDirectFinancialOp('reversePayment'),
    transferFunds: runDirectFinancialOp('transferFunds'),
    voidInvoice: runDirectFinancialOp('voidInvoice'),
    reverseExpense: runDirectFinancialOp('reverseExpense'),
    attachDocument: runDirectFinancialOp('attachDocument'),

    generateMonthlyCharges: (actor, args, operationId) => {
      const buildingId = str(args[0]);
      const b = buildingFor(actor, buildingId);
      canWrite(actor, b);
      check(
        b.address?.trim() && b.city?.trim(),
        "Renseignez l’adresse et la ville avant facturation.",
        400,
      );
      check(
        b.apartments
          .filter((a: any) => !a.archivedAt)
          .every((a: any) => Number.isFinite(a.tantiemes) && a.tantiemes >= 0),
        "Tantièmes invalides.",
        400,
      );
      args[1] = b.syndicId;
      if (typeof args[2] !== "string") {
        const requestedPeriod =
          args[2] && typeof args[2] === "object" && typeof args[2].periodName === "string"
            ? args[2].periodName.trim()
            : "";
        if (args[2] && typeof args[2] === "object") args[3] = args[2];
        if (requestedPeriod) {
          args[2] = requestedPeriod;
        } else {
          const parts = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Africa/Casablanca",
            year: "numeric",
            month: "2-digit",
          }).formatToParts(new Date());
          args[2] = `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}`;
        }
      }
      return executeDispatched(actor, 'generateMonthlyCharges', args, operationId, {
        building: b,
        buildingId,
      });
    },

    approvePaymentProofsBatch: (actor, args, operationId) => {
      const buildingId = str(args[0]);
      const b = buildingFor(actor, buildingId);
      canWrite(actor, b);
      return executeDispatched(actor, 'approvePaymentProofsBatch', args, operationId, {
        building: b,
        buildingId,
      });
    },

    reconcileBankStatementCSV: (actor, args, operationId) => {
      const buildingId = str(args[0]);
      const b = buildingFor(actor, buildingId);
      canWrite(actor, b);
      return executeDispatched(actor, 'reconcileBankStatementCSV', args, operationId, {
        building: b,
        buildingId,
      });
    },

    addTransaction: (actor, args, operationId) => {
      const buildingId = str(args[0]);
      const b = buildingFor(actor, buildingId);
      canWrite(actor, b);
      args[1] = TransactionSchema.parse(args[1]);
      args[1].paymentId = `journal:${operationId}`;
      return executeDispatched(actor, 'addTransaction', args, operationId, {
        building: b,
        buildingId,
      });
    },

    submitPaymentProof: (actor, args, operationId) => {
      let b: any;
      let buildingId: string | undefined;
    const proof = object(args[0]),
      row = record(actor, "syndik_prod_charges_v1", str(proof.chargeId), false),
      charge = row.item;
    b = row.b;
    buildingId = b.id;
    check(
      ["admin", "syndic", "resident"].includes(actor.role),
      "Rôle interdit.",
    );
    if (actor.role === "resident") {
      check(charge.residentId === actorIdentity(actor), "Charge non liée.");
      const rawUrl = String(proof.receiptUrl || "");
      check(rawUrl.startsWith("/api/uploads/"), "Justificatif non lié.");
      const meta = transactionState.__files?.[rawUrl.slice("/api/uploads/".length)];
      check(
        meta?.uploadedBy === actor.uid && meta.buildingId === b.id,
        "Justificatif non lié.",
      );
    } else if (proof.receiptUrl !== undefined && proof.receiptUrl !== "") {
      const rawUrl = String(proof.receiptUrl);
      check(rawUrl.startsWith("/api/uploads/"), "Justificatif non lié.", 400);
      const meta = transactionState.__files?.[rawUrl.slice("/api/uploads/".length)];
      check(meta?.buildingId === b.id, "Justificatif non lié à cet immeuble.");
    }
    const pendingProofsCents = (
      transactionState.syndik_prod_proofs_v1 || []
    )
      .filter(
        (p: any) =>
          p.chargeId === charge.id &&
          p.buildingId === b.id &&
          p.status === "pending",
      )
      .reduce((sum: number, p: any) => sum + cents(p.amount), 0);
    const availableCents =
      cents(charge.amount) - cents(charge.paidAmount || 0) - pendingProofsCents;
    check(
      cents(proof.amount) > 0 && cents(proof.amount) <= availableCents,
      pendingProofsCents > 0
        ? "Montant supérieur au solde disponible (des justificatifs sont déjà en attente de validation)."
        : "Montant supérieur au solde.",
      400,
    );
    const resident = b.residents.find((r: any) => r.id === charge.residentId),
      apartment = b.apartments.find((a: any) => a.id === charge.apartmentId);
    check(resident && apartment, "Résident ou lot non lié à la charge.", 400);
    args[0] = {
      ...pick(proof, [
        "amount",
        "bankTransactionDate",
        "receiptUrl",
        "referenceNumber",
        "bankName",
        "paymentMethod",
        "receiptNote",
      ]),
      bankTransactionDate: proof.bankTransactionDate ?? proof.date,
      chargeId: charge.id,
      buildingId: b.id,
      syndicId: b.syndicId,
      residentId: charge.residentId,
      residentName: resident.name,
      apartmentId: apartment.id,
      apartmentNumber: apartment.number,
      status: "pending",
      submittedAt: new Date().toISOString(),
    };
      return executeDispatched(actor, 'submitPaymentProof', args, operationId, {
        building: b,
        buildingId,
      });
    },

    submitPaymentProofsBatch: async (actor, args, operationId) => {
      let b: any;
      let buildingId: string | undefined;
    const input = object(args[0]);
    b = buildingFor(actor, str(input.buildingId), false);
    buildingId = b.id;
    check(
      ["admin", "syndic", "resident"].includes(actor.role),
      "Rôle interdit.",
    );
    const rawAllocations = z.array(z.any()).min(1).max(24).parse(input.allocations);
    const rawUrl = String(input.receiptUrl || "");
    if (actor.role === "resident") {
      check(rawUrl.startsWith("/api/uploads/"), "Justificatif non lié.");
      const meta = transactionState.__files?.[rawUrl.slice("/api/uploads/".length)];
      check(
        meta?.uploadedBy === actor.uid && meta.buildingId === b.id,
        "Justificatif non lié.",
      );
    } else if (rawUrl) {
      check(rawUrl.startsWith("/api/uploads/"), "Justificatif non lié.", 400);
      const meta = transactionState.__files?.[rawUrl.slice("/api/uploads/".length)];
      check(meta?.buildingId === b.id, "Justificatif non lié à cet immeuble.");
    }

    const referenceNumber = str(input.referenceNumber, 120).trim();
    const bankName = str(input.bankName, 120).trim();
    const paymentMethod = z
      .enum(["virement", "versement", "versement_especes", "cheque", "especes"])
      .parse(input.paymentMethod || "virement");
    const receiptNote =
      typeof input.receiptNote === "string" ? input.receiptNote.trim().slice(0, 1000) : "";
    const bankTransactionDate =
      typeof input.bankTransactionDate === "string" && input.bankTransactionDate.trim()
        ? input.bankTransactionDate.trim()
        : undefined;

    const seenChargeIds = new Set<string>();
    const validatedItems: Array<{
      charge: any;
      resident: any;
      apartment: any;
      amount: number;
    }> = [];

    for (const alloc of rawAllocations) {
      const chargeId = str(alloc?.chargeId, 150);
      check(!seenChargeIds.has(chargeId), "Échéance sélectionnée plusieurs fois.", 400);
      seenChargeIds.add(chargeId);

      const row = record(actor, "syndik_prod_charges_v1", chargeId, false);
      const charge = row.item;
      check(row.b.id === b.id, "Toutes les échéances doivent appartenir au même immeuble.", 400);
      if (actor.role === "resident") {
        check(charge.residentId === actorIdentity(actor), "Charge non liée.");
      }

      const pendingProofsCents = (transactionState.syndik_prod_proofs_v1 || [])
        .filter(
          (p: any) =>
            p.chargeId === charge.id &&
            p.buildingId === b.id &&
            p.status === "pending",
        )
        .reduce((sum: number, p: any) => sum + cents(p.amount), 0);
      const availableCents =
        cents(charge.amount) - cents(charge.paidAmount || 0) - pendingProofsCents;
      const allocCents = cents(alloc?.amount);
      check(
        allocCents > 0 && allocCents <= availableCents,
        pendingProofsCents > 0
          ? "Montant supérieur au solde disponible (des justificatifs sont déjà en attente de validation)."
          : "Montant supérieur au solde.",
        400,
      );
      const resident = b.residents.find((r: any) => r.id === charge.residentId);
      const apartment = b.apartments.find((a: any) => a.id === charge.apartmentId);
      check(resident && apartment, "Résident ou lot non lié à la charge.", 400);
      validatedItems.push({
        charge,
        resident,
        apartment,
        amount: allocCents / 100,
      });
    }

    const createdProofs: any[] = [];
    const submittedAt = new Date().toISOString();
    let totalBatchCents = 0;

    for (const item of validatedItems) {
      totalBatchCents += cents(item.amount);
      const created = await dispatch(
        actor,
        "submitPaymentProof",
        [
          {
            amount: item.amount,
            bankTransactionDate,
            receiptUrl: rawUrl,
            referenceNumber,
            bankName,
            paymentMethod,
            receiptNote:
              validatedItems.length > 1
                ? `${receiptNote ? `${receiptNote} · ` : ""}Virement groupé (${validatedItems.length} échéances)`
                : receiptNote,
            chargeId: item.charge.id,
            buildingId: b.id,
            syndicId: b.syndicId,
            residentId: item.charge.residentId,
            residentName: item.resident.name,
            apartmentId: item.apartment.id,
            apartmentNumber: item.apartment.number,
            status: "pending",
            submittedAt,
          },
        ],
        { cabinetId: b.syndicId, buildingId: b.id },
      );
      createdProofs.push(created);
    }

    if (actor.role === "resident" && createdProofs.length > 0) {
      const firstItem = validatedItems[0];
      notifyCabinetSyndics(
        b,
        "Nouveau justificatif groupé",
        `${firstItem.resident.name} (${createdProofs.length} échéances) : ${(totalBatchCents / 100).toFixed(2)} MAD`,
        "invoice",
        "/financials",
      );
    }
    appendAudit(transactionState, actor, "submitPaymentProofsBatch", b.id, {
      count: createdProofs.length,
      totalAmount: totalBatchCents / 100,
      referenceNumber,
      operationId,
    });
    return createdProofs;
    },

    reviewPaymentProof: (actor, args, operationId) => {
      const row = record(actor, 'syndik_prod_proofs_v1', str(args[0]));
      check(['approved', 'rejected'].includes(args[1]), 'Décision invalide.', 400);
      return executeDispatched(actor, 'reviewPaymentProof', args, operationId, {
        building: row.b,
        buildingId: row.b.id,
      });
    },

    createQuittance: (actor, args, operationId) => {
      const b = buildingFor(actor, str(args[0]?.buildingId));
      canWrite(actor, b);
      if (args[0].addTransactionToLedger !== undefined)
        z.boolean().parse(args[0].addTransactionToLedger);
      if (args[0].paymentId !== undefined)
        z.string().trim().min(1).max(3000).parse(args[0].paymentId);
      args[0] = {
        ...args[0],
        syndicId: b.syndicId,
        paymentId:
          args[0].paymentId ||
          (args[0].addTransactionToLedger === false ||
          String(args[0].referenceNumber || '').trim()
            ? undefined
            : operationId),
      };
      return executeDispatched(actor, 'createQuittance', args, operationId, {
        building: b,
        buildingId: b.id,
      });
    },

    generateQuittanceForCharge: (actor, args, operationId) => {
      const row = record(
        actor,
        'syndik_prod_charges_v1',
        typeof args[0] === 'string' ? args[0] : args[0]?.id,
      );
      args[0] = row.item.id;
      return executeDispatched(actor, 'generateQuittanceForCharge', args, operationId, {
        building: row.b,
        buildingId: row.b.id,
      });
    },

    createInvoiceForResident: (actor, args, operationId) => {
      const b = buildingFor(actor, str(args[1]));
      canWrite(actor, b);
      check(
        b.residents.some((r: any) => !r.archivedAt && r.id === args[0]),
        'Résident non lié.',
        400,
      );
      args[2] = b.syndicId;
      return executeDispatched(actor, 'createInvoiceForResident', args, operationId, {
        building: b,
        buildingId: b.id,
      });
    },

    recordPayment: (actor, args, operationId) => {
      const row = record(actor, 'syndik_prod_invoices_v1', str(args[0]?.id));
      const b = row.b;
      args[0] = row.item;
      args[3] ||= operationId;
      check(cents(args[1]) > 0, 'Montant invalide.', 400);
      check(
        !b.financials?.transactions.some((t: any) => t.reversalOf === args[3]),
        'Paiement contrepassé.',
        409,
      );
      return executeDispatched(actor, 'recordPayment', args, operationId, {
        building: b,
        buildingId: b.id,
      });
    },
  };
}
