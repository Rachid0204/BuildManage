import { randomUUID } from 'node:crypto';
import { createAssemblyService } from '../../server/domain/assembly.service';
import { createBuildingService } from '../../server/domain/building.service';
import { createCommandService } from '../../server/domain/command.service';
import type { DomainContext } from '../../server/domain/context';
import type { Actor } from '../../server/domain/errors';
import { createFinanceService } from '../../server/domain/finance.service';
import { STORAGE_KEYS } from '../../server/domain/records';
import { createSupportingService } from '../../server/domain/supporting.service';
import type { State } from '../../server/repository';
import { remoteMutation } from '../../firebase/services';
import type {
  AssembleeGenerale,
  Building,
  Charge,
  Invoice,
  PaymentMethod,
  PaymentProof,
  Prestataire,
  Quittance,
  Resident,
  Syndic,
  Transaction,
} from '../../types';

export { STORAGE_KEYS, remoteMutation };

const KNOWN_STATE_KEYS = [
  ...Object.values(STORAGE_KEYS),
  'syndik_deleted_building_ids_v1',
  '__sessionVersions',
  '__legalFrameworkConfig',
];

let queue: Promise<unknown> = Promise.resolve();

function readStateFromLocalStorage(): State {
  const state: State = {};
  const ls = globalThis.localStorage;
  if (!ls) return state;
  for (const key of KNOWN_STATE_KEYS) {
    const raw = ls.getItem(key);
    if (raw !== null && raw !== undefined) {
      state[key] = JSON.parse(raw);
    }
  }
  return state;
}

function writeStateToLocalStorage(state: State): void {
  const ls = globalThis.localStorage;
  if (!ls) return;
  for (const key of KNOWN_STATE_KEYS) {
    if (state[key] !== undefined) {
      ls.setItem(key, JSON.stringify(state[key]));
    }
  }
}

function defaultAdminActor(cabinetId?: string, buildingId?: string): Actor {
  return {
    uid: 'live-domain-harness-admin',
    role: 'admin',
    ...(cabinetId ? { syndicId: cabinetId } : {}),
    ...(buildingId ? { buildingId } : {}),
  };
}

function resolveScope(
  state: State,
  hints: { cabinetId?: string; buildingId?: string } = {},
): DomainContext {
  const cabinets: Syndic[] = state[STORAGE_KEYS.SYNDICS] || [];
  let buildingId = hints.buildingId;
  let cabinetId = hints.cabinetId;
  if (buildingId && !cabinetId) {
    cabinetId = cabinets.find((s) => s.buildings?.some((b) => b.id === buildingId))?.id;
  }
  if (!cabinetId && cabinets.length === 1) {
    cabinetId = cabinets[0].id;
  }
  const actor = defaultAdminActor(cabinetId, buildingId);
  return {
    state,
    cabinetId,
    buildingId,
    authenticatedUserRole: actor.role,
    actor,
  };
}

function runSerialized<T>(fn: (state: State) => Promise<T> | T): Promise<T> {
  const next = queue.then(async () => {
    const state = readStateFromLocalStorage();
    const result = await fn(state);
    writeStateToLocalStorage(state);
    return result;
  });
  queue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function runReadOnly<T>(fn: (state: State) => Promise<T> | T): Promise<T> {
  const next = queue.then(async () => {
    const state = readStateFromLocalStorage();
    return fn(state);
  });
  queue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export const getSyndics = async (): Promise<Syndic[]> =>
  runReadOnly((state) => {
    const deletedIds = new Set<string>(
      (state.syndik_deleted_building_ids_v1 as string[] | undefined) || [],
    );
    return ((state[STORAGE_KEYS.SYNDICS] || []) as Syndic[])
      .filter((s) => !s.archivedAt)
      .map((s) => ({
        ...s,
        logoUrl: s.logoUrl ?? '',
        buildings: (s.buildings || [])
          .filter((b) => !b.archivedAt && !deletedIds.has(b.id))
          .map((b) => ({
            ...b,
            residents: (b.residents || []).filter((r) => !r.archivedAt),
            apartments: (b.apartments || []).filter((a) => !a.archivedAt),
          })),
      }));
  });

export const getChargesForBuilding = async (buildingId: string): Promise<Charge[]> =>
  runReadOnly((state) =>
    ((state[STORAGE_KEYS.CHARGES] || []) as Charge[]).filter((c) => c.buildingId === buildingId),
  );

export const getQuittancesForBuilding = async (buildingId: string): Promise<Quittance[]> =>
  runReadOnly((state) =>
    ((state[STORAGE_KEYS.QUITTANCES] || []) as Quittance[]).filter(
      (q) => q.buildingId === buildingId,
    ),
  );

export const getInvoicesForBuilding = async (buildingId: string): Promise<Invoice[]> =>
  runReadOnly((state) =>
    ((state[STORAGE_KEYS.INVOICES] || []) as Invoice[]).filter((i) => i.buildingId === buildingId),
  );

export const saveSyndic = async (syndic: Syndic): Promise<Syndic> =>
  runSerialized((state) => createSupportingService(resolveScope(state, { cabinetId: syndic.id })).saveSyndic(syndic));

export const addBuilding = async (
  syndicId: string,
  // Loose input (like the legacy client): the live service fills defaults for omitted fields.
  buildingData: Partial<Omit<Building, 'id' | 'syndicId' | 'apartments' | 'residents' | 'financials'>> & {
    name: string;
    apartments?: Array<Partial<Omit<Building['apartments'][number], 'id' | 'buildingId'>>>;
  },
): Promise<Building> =>
  runSerialized((state) =>
    createBuildingService(resolveScope(state, { cabinetId: syndicId })).addBuilding(
      syndicId,
      buildingData as any,
    ),
  );

export const updateBuilding = async (
  buildingId: string,
  updates: Partial<Building>,
): Promise<Building> =>
  runSerialized((state) =>
    createBuildingService(resolveScope(state, { buildingId })).updateBuilding(buildingId, updates),
  );

export const deleteBuilding = async (buildingId: string): Promise<boolean> =>
  runSerialized((state) =>
    createBuildingService(resolveScope(state, { buildingId })).deleteBuilding(buildingId),
  );

export const addResident = async (
  residentData: Omit<Resident, 'id'>,
  generateCredentials = false,
): Promise<Resident> =>
  runSerialized((state) =>
    createSupportingService(
      resolveScope(state, {
        cabinetId: residentData.syndicId,
        buildingId: residentData.buildingId,
      }),
    ).addResident(residentData, generateCredentials),
  );

export const updateResident = async (resident: Resident): Promise<Resident> =>
  runSerialized((state) =>
    createSupportingService(
      resolveScope(state, { cabinetId: resident.syndicId, buildingId: resident.buildingId }),
    ).updateResident(resident),
  );

export const regenerateResidentCredentials = async (residentId: string): Promise<Resident> =>
  runSerialized((state) =>
    createSupportingService(resolveScope(state)).regenerateResidentCredentials(residentId),
  );

export const savePrestataire = async (
  prestataire: Prestataire,
  generateCredentials = false,
): Promise<Prestataire> =>
  runSerialized((state) =>
    createSupportingService(
      resolveScope(state, {
        cabinetId: prestataire.syndicId || undefined,
        buildingId: prestataire.buildingId,
      }),
    ).savePrestataire(prestataire, generateCredentials),
  );

export const regeneratePrestataireCredentials = async (
  prestataireId: string,
): Promise<Prestataire> =>
  runSerialized((state) =>
    createSupportingService(resolveScope(state)).regeneratePrestataireCredentials(prestataireId),
  );

export const generateMonthlyCharges = async (
  buildingId: string,
  syndicId: string,
  period: string,
  dueImmediately = false,
): Promise<Charge[]> =>
  runSerialized((state) =>
    createFinanceService(resolveScope(state, { cabinetId: syndicId, buildingId })).generateMonthlyCharges(
      buildingId,
      syndicId,
      period,
      dueImmediately,
    ),
  );

export const submitPaymentProof = async (
  proof: Omit<PaymentProof, 'id' | 'status' | 'submissionDate'>,
): Promise<PaymentProof> =>
  runSerialized((state) =>
    createFinanceService(
      resolveScope(state, { cabinetId: proof.syndicId, buildingId: proof.buildingId }),
    ).submitPaymentProof(proof),
  );

export const reviewPaymentProof = async (
  proofId: string,
  status: 'approved' | 'rejected',
  rejectionReason?: string,
) =>
  runSerialized((state) =>
    createFinanceService(resolveScope(state)).reviewPaymentProof(proofId, status, rejectionReason),
  );

export const approvePaymentProofsBatch = async (
  buildingId: string,
): Promise<{ approvedCount: number; totalAmountMad: number }> =>
  runSerialized((state) =>
    createFinanceService(resolveScope(state, { buildingId })).approvePaymentProofsBatch(buildingId),
  );

export const reconcileBankStatementCSV = async (
  buildingId: string,
  rows: Array<{ date: string; label: string; amount: number; reference?: string }>,
) =>
  runSerialized((state) =>
    createFinanceService(resolveScope(state, { buildingId })).reconcileBankStatementCSV(
      buildingId,
      rows,
    ),
  );

export const createQuittance = async (
  // Loose input (like the legacy client): createdAt/quittanceNumber may be supplied or omitted.
  data: Partial<Quittance> &
    Pick<Quittance, 'syndicId' | 'buildingId'> & {
      addTransactionToLedger?: boolean;
    },
): Promise<Quittance> =>
  runSerialized((state) =>
    createFinanceService(
      resolveScope(state, { cabinetId: data.syndicId, buildingId: data.buildingId }),
    ).createQuittance(data as Parameters<ReturnType<typeof createFinanceService>['createQuittance']>[0]),
  );

export const generateQuittanceForCharge = async (
  chargeId: string,
  buildingId?: string,
): Promise<Quittance> =>
  runSerialized((state) =>
    createFinanceService(resolveScope(state, { buildingId })).generateQuittanceForCharge(
      chargeId,
      buildingId,
    ),
  );

export const addTransaction = async (
  buildingId: string,
  transaction: Omit<Transaction, 'id'>,
): Promise<Transaction | undefined> =>
  runSerialized((state) =>
    createFinanceService(resolveScope(state, { buildingId })).addTransaction(
      buildingId,
      transaction,
    ),
  );

export const createInvoiceForResident = async (
  residentId: string,
  buildingId: string,
  syndicId: string,
): Promise<Invoice> =>
  runSerialized((state) =>
    createFinanceService(
      resolveScope(state, { cabinetId: syndicId, buildingId }),
    ).createInvoiceForResident(residentId, buildingId, syndicId),
  );

export const recordPayment = async (
  invoice: Invoice,
  amount: number,
  paymentMethod: PaymentMethod = 'virement',
  referenceNumber?: string,
) =>
  runSerialized((state) =>
    createFinanceService(
      resolveScope(state, { cabinetId: invoice.syndicId, buildingId: invoice.buildingId }),
    ).recordPayment(invoice, amount, paymentMethod, referenceNumber),
  );

export const createAssembleeGenerale = async (
  agInput: Partial<AssembleeGenerale> & { buildingId: string; syndicId: string; title: string },
): Promise<AssembleeGenerale> =>
  runSerialized(async (state) => {
    const cmd = createCommandService(state);
    const actor = defaultAdminActor(agInput.syndicId, agInput.buildingId);
    const normalizedType =
      (agInput.type as string) === 'ordinaire'
        ? 'AGO'
        : (agInput.type as string) === 'extraordinaire'
          ? 'AGE'
          : agInput.type || 'AGO';
    const created = (await cmd.runOperation(
      actor,
      'createAssembleeGenerale',
      [
        {
          ...agInput,
          type: normalizedType,
          status: 'planned',
        },
      ],
      randomUUID(),
    )) as AssembleeGenerale;
    if (agInput.status === 'closed' || agInput.status === 'completed') {
      created.status = agInput.status;
      created.isVotingOpen = false;
    } else if (agInput.status === 'in_progress') {
      created.status = 'in_progress';
      created.isVotingOpen = true;
      if (Array.isArray(agInput.attendees) && agInput.attendees.length > 0) {
        created.attendees = agInput.attendees as AssembleeGenerale['attendees'];
      }
    }
    return created;
  });

export const castResidentAGVote = async (
  agId: string,
  resolutionId: string,
  ballot: {
    residentId: string;
    residentName?: string;
    apartmentId?: string;
    apartmentNumber?: string;
    tantiemes?: number;
    choice: 'for' | 'against' | 'abstain';
    comment?: string;
  },
): Promise<AssembleeGenerale> =>
  runSerialized(async (state) => {
    const agList = (state[STORAGE_KEYS.AG] || []) as AssembleeGenerale[];
    const ag = agList.find((item) => item.id === agId);
    if (!ag) throw new Error('Assemblée introuvable.');
    const cabinets = (state[STORAGE_KEYS.SYNDICS] || []) as Syndic[];
    const building = cabinets
      .flatMap((s) => s.buildings)
      .find((b) => b.id === ag.buildingId);
    let resolvedApartmentId = ballot.apartmentId;
    if (!resolvedApartmentId && ballot.apartmentNumber && building) {
      const lotByNumber = building.apartments.find((a) => a.number === ballot.apartmentNumber);
      if (lotByNumber) resolvedApartmentId = lotByNumber.id;
    }
    const cmd = createCommandService(state);
    const actor = defaultAdminActor(ag.syndicId, ag.buildingId);
    return (await cmd.runOperation(
      actor,
      'recordAGVote',
      [
        agId,
        resolutionId,
        ballot.choice,
        ballot.tantiemes ?? 0,
        {
          residentId: ballot.residentId,
          residentName: ballot.residentName,
          ...(resolvedApartmentId ? { apartmentId: resolvedApartmentId } : {}),
        },
        ballot.comment,
      ],
      randomUUID(),
    )) as AssembleeGenerale;
  });

export const generateChargesFromAGResolution = async (agId: string, resolutionId: string) =>
  runSerialized((state) => {
    const ag = ((state[STORAGE_KEYS.AG] || []) as AssembleeGenerale[]).find((a) => a.id === agId);
    return createAssemblyService(
      resolveScope(state, { cabinetId: ag?.syndicId, buildingId: ag?.buildingId }),
    ).generateChargesFromAGResolution(agId, resolutionId);
  });
