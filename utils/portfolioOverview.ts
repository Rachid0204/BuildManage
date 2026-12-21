import type {
  Building,
  Charge,
  MaintenanceRequest,
  PaymentProof,
} from '../types';
import { isChargeEffectivelyOverdue } from '../shared/moroccoDate';
import { computeBuildingFundBalances } from './security';

export interface PortfolioBuildingMetrics {
  building: Building;
  lotsCount: number;
  operatingBalance: number;
  reserveBalance: number;
  collectionRate: number;
  pendingProofsCount: number;
  openMaintenanceCount: number;
  urgentMaintenanceCount: number;
  overdueChargesCount: number;
  overdueAmountMad: number;
  needsOpeningBalances: boolean;
  attentionCount: number;
}

export interface CabinetPortfolioOverview {
  buildingsCount: number;
  totalPortfolioOperating: number;
  totalPortfolioReserve: number;
  totalPortfolioLots: number;
  totalPendingProofs: number;
  totalOpenMaintenance: number;
  totalUrgentMaintenance: number;
  totalOverdueAmountMad: number;
  buildingsNeedingOpeningBalances: number;
  buildingsWithAttentionCount: number;
  rows: PortfolioBuildingMetrics[];
}

export function buildingNeedsOpeningBalances(building: Building): boolean {
  return (
    building.financials?.openingWorkingBalance == null &&
    !building.financials?.openingBalancesRecordedAt
  );
}

export function computeCabinetPortfolioOverview(
  buildings: Building[] | undefined | null,
  charges: Charge[] = [],
  proofs: PaymentProof[] = [],
  maintenanceRequests: MaintenanceRequest[] = [],
): CabinetPortfolioOverview | null {
  const activeBuildings = (buildings ?? []).filter((b) => !b.archivedAt);
  if (activeBuildings.length <= 1) return null;

  const chargesByBuilding = new Map<string, Charge[]>();
  for (const c of charges) {
    if (!c?.buildingId) continue;
    const arr = chargesByBuilding.get(c.buildingId);
    if (arr) arr.push(c);
    else chargesByBuilding.set(c.buildingId, [c]);
  }

  const proofsByBuilding = new Map<string, PaymentProof[]>();
  for (const p of proofs) {
    if (!p?.buildingId) continue;
    const arr = proofsByBuilding.get(p.buildingId);
    if (arr) arr.push(p);
    else proofsByBuilding.set(p.buildingId, [p]);
  }

  const maintByBuilding = new Map<string, MaintenanceRequest[]>();
  for (const m of maintenanceRequests) {
    if (!m?.buildingId) continue;
    const arr = maintByBuilding.get(m.buildingId);
    if (arr) arr.push(m);
    else maintByBuilding.set(m.buildingId, [m]);
  }

  let totalPortfolioOperating = 0;
  let totalPortfolioReserve = 0;
  let totalPortfolioLots = 0;
  let totalPendingProofs = 0;
  let totalOpenMaintenance = 0;
  let totalUrgentMaintenance = 0;
  let totalOverdueCents = 0;
  let buildingsNeedingOpeningBalances = 0;
  let buildingsWithAttentionCount = 0;

  const rows: PortfolioBuildingMetrics[] = activeBuildings.map((b) => {
    const bal = computeBuildingFundBalances(b);
    const lotsCount = (b.apartments ?? []).filter((a) => !a.archivedAt).length;
    const bCharges = chargesByBuilding.get(b.id) ?? [];
    const bProofs = proofsByBuilding.get(b.id) ?? [];
    const bMaint = maintByBuilding.get(b.id) ?? [];

    let totalChargesCents = 0;
    let paidChargesCents = 0;
    let overdueChargesCount = 0;
    let overdueCents = 0;

    for (const c of bCharges) {
      const amountCents = Math.round((c.amount || 0) * 100);
      const rawPaid = c.paidAmount ?? (c.status === 'paid' ? c.amount : 0);
      const paidCents = Math.max(
        0,
        Math.min(amountCents, Math.round((rawPaid || 0) * 100)),
      );
      totalChargesCents += amountCents;
      paidChargesCents += paidCents;
      if (isChargeEffectivelyOverdue(c)) {
        const remainingCents = Math.max(0, amountCents - paidCents);
        if (remainingCents > 0) {
          overdueChargesCount += 1;
          overdueCents += remainingCents;
        }
      }
    }

    const collectionRate =
      totalChargesCents > 0
        ? Math.round((paidChargesCents / totalChargesCents) * 100)
        : 0;

    const pendingProofsCount = bProofs.filter(
      (p) =>
        p.status === 'pending' || (p.status as string) === 'pending_review',
    ).length;

    const openMaint = bMaint.filter((m) => m.status !== 'completed');
    const openMaintenanceCount = openMaint.length;
    const urgentMaintenanceCount = openMaint.filter(
      (m) => m.priority === 'high' || (m.priority as string) === 'urgent',
    ).length;

    const needsOpeningBalances = buildingNeedsOpeningBalances(b);
    const attentionCount =
      pendingProofsCount +
      urgentMaintenanceCount +
      (needsOpeningBalances ? 1 : 0);

    totalPortfolioOperating += bal.operatingBalance;
    totalPortfolioReserve += bal.reserveBalance;
    totalPortfolioLots += lotsCount;
    totalPendingProofs += pendingProofsCount;
    totalOpenMaintenance += openMaintenanceCount;
    totalUrgentMaintenance += urgentMaintenanceCount;
    totalOverdueCents += overdueCents;
    if (needsOpeningBalances) buildingsNeedingOpeningBalances += 1;
    if (attentionCount > 0) buildingsWithAttentionCount += 1;

    return {
      building: b,
      lotsCount,
      operatingBalance: bal.operatingBalance,
      reserveBalance: bal.reserveBalance,
      collectionRate,
      pendingProofsCount,
      openMaintenanceCount,
      urgentMaintenanceCount,
      overdueChargesCount,
      overdueAmountMad: overdueCents / 100,
      needsOpeningBalances,
      attentionCount,
    };
  });

  return {
    buildingsCount: activeBuildings.length,
    totalPortfolioOperating,
    totalPortfolioReserve,
    totalPortfolioLots,
    totalPendingProofs,
    totalOpenMaintenance,
    totalUrgentMaintenance,
    totalOverdueAmountMad: totalOverdueCents / 100,
    buildingsNeedingOpeningBalances,
    buildingsWithAttentionCount,
    rows,
  };
}
