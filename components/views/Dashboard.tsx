import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { Building, Syndic, View } from '../../types';
import Card from '../common/Card';
import Button from '../common/Button';
import {
  ApartmentsIcon,
  AnnouncementsIcon,
  FinancialsIcon,
  WrenchIcon,
  AGIcon,
  QuittanceIcon,
  ShieldAlertIcon,
} from '../icons/IconComponents';
import {
  getChargesForBuilding,
  getChargesForBuildings,
  getPaymentProofsForBuilding,
  getPaymentProofsForBuildings,
  getMaintenanceRequestsForBuilding,
  getMaintenanceRequestsForBuildings,
  getQuittancesForBuilding,
} from '../../firebase/services';
import { exportBuildingSummaryReportPDF } from '../../services/pdfOnDemand';
import { computeCabinetPortfolioOverview } from '../../utils/portfolioOverview';
import { computeBuildingFundBalances, isIncomeTransaction } from '../../utils/security';
import { isChargeEffectivelyOverdue } from '../../shared/moroccoDate';
import { useI18n } from '../../hooks/useI18n';
import { useToast } from '../common/Toast';
import { useBuilding } from '../../contexts/BuildingContext';
import { ChevronDown, ChevronUp, FileDown, Search } from 'lucide-react';

interface DashboardProps {
  building: Building;
  syndic?: Syndic;
  onNavigate?: (view: View) => void;
}

const currencyFormatter = new Intl.NumberFormat('fr-MA', {
  style: 'currency',
  currency: 'MAD',
  minimumFractionDigits: 2,
});

const StatCard: React.FC<{
  title: string;
  value: string | number;
  subtitle?: string;
  icon: React.ReactNode;
  accentClass?: string;
  onClick?: () => void;
}> = ({ title, value, subtitle, icon, accentClass = 'bg-teal-50 text-teal-700', onClick }) => (
  <Card
    onClick={onClick}
    className={`flex items-start justify-between p-5 border border-slate-200 transition-all ${
      onClick ? 'cursor-pointer hover:border-teal-400 hover:shadow-md' : ''
    }`}
  >
    <div className="min-w-0">
      <p className="text-xs font-bold text-slate-500 uppercase tracking-wider truncate">{title}</p>
      <p className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono mt-1 truncate">
        {value}
      </p>
      {subtitle && <p className="text-xs text-slate-500 mt-1 truncate">{subtitle}</p>}
    </div>
    <div className={`p-3 rounded-xl shrink-0 ms-3 ${accentClass}`}>{icon}</div>
  </Card>
);

const Dashboard: React.FC<DashboardProps> = ({ building, syndic }) => {
  const { t, tr, language } = useI18n();
  const { showToast } = useToast();
  const { setSelectedBuilding } = useBuilding();
  const navigate = useNavigate();
  const [portfolioSearch, setPortfolioSearch] = useState('');
  const [showPortfolioTable, setShowPortfolioTable] = useState(false);

  const activePortfolioBuildings = useMemo(
    () => (syndic?.buildings ?? []).filter((b) => !b.archivedAt),
    [syndic?.buildings],
  );
  const portfolioBuildingIds = useMemo(
    () =>
      activePortfolioBuildings.length > 1
        ? activePortfolioBuildings.map((b) => b.id)
        : [],
    [activePortfolioBuildings],
  );
  const portfolioQueryKey = useMemo(
    () => portfolioBuildingIds.join(','),
    [portfolioBuildingIds],
  );

  const { data: portfolioCharges = [] } = useQuery({
    queryKey: ['portfolioCharges', syndic?.id, portfolioQueryKey],
    queryFn: () => getChargesForBuildings(portfolioBuildingIds),
    enabled: portfolioBuildingIds.length > 1,
  });

  const { data: portfolioProofs = [] } = useQuery({
    queryKey: ['portfolioProofs', syndic?.id, portfolioQueryKey],
    queryFn: () => getPaymentProofsForBuildings(portfolioBuildingIds),
    enabled: portfolioBuildingIds.length > 1,
  });

  const { data: portfolioMaintenance = [] } = useQuery({
    queryKey: ['portfolioMaintenance', syndic?.id, portfolioQueryKey],
    queryFn: () => getMaintenanceRequestsForBuildings(portfolioBuildingIds),
    enabled: portfolioBuildingIds.length > 1,
  });

  const portfolioSummary = useMemo(
    () =>
      computeCabinetPortfolioOverview(
        activePortfolioBuildings,
        portfolioCharges,
        portfolioProofs,
        portfolioMaintenance,
      ),
    [
      activePortfolioBuildings,
      portfolioCharges,
      portfolioProofs,
      portfolioMaintenance,
    ],
  );

  const filteredPortfolioRows = useMemo(() => {
    if (!portfolioSummary) return [];
    const q = portfolioSearch.trim().toLowerCase();
    if (!q) return portfolioSummary.rows;
    return portfolioSummary.rows.filter(
      (row) =>
        row.building.name.toLowerCase().includes(q) ||
        (row.building.city || '').toLowerCase().includes(q),
    );
  }, [portfolioSummary, portfolioSearch]);

  const { data: charges = [] } = useQuery({
    queryKey: ['charges', building.id],
    queryFn: () => getChargesForBuilding(building.id),
  });

  const { data: proofs = [] } = useQuery({
    queryKey: ['proofs', building.id],
    queryFn: () => getPaymentProofsForBuilding(building.id),
  });

  const { data: maintenanceRequests = [] } = useQuery({
    queryKey: ['maintenance', building.id],
    queryFn: () => getMaintenanceRequestsForBuilding(building.id),
  });

  const { data: quittances = [] } = useQuery({
    queryKey: ['quittances', building.id],
    queryFn: () => getQuittancesForBuilding(building.id),
  });

  const apartmentsList = building?.apartments || [];
  const residentsList = building?.residents || [];
  const announcementsList = building?.announcements || [];
  const ledgerTransactions = building?.financials?.transactions || (building as any)?.transactions || [];

  const financialStats = useMemo(() => {
    const { operatingBalance: workingBalance, reserveBalance } =
      computeBuildingFundBalances(building);

    const totalChargesCents = charges.reduce(
      (s, c) => s + Math.round((c.amount || 0) * 100),
      0
    );
    const paidChargesCents = charges.reduce((s, c) => {
      const amountCents = Math.round((c.amount || 0) * 100);
      const rawPaid = c.paidAmount ?? (c.status === 'paid' ? c.amount : 0);
      const paidCents = Math.max(0, Math.min(amountCents, Math.round((rawPaid || 0) * 100)));
      return s + paidCents;
    }, 0);
    const totalChargesAmount = totalChargesCents / 100;
    const paidChargesAmount = paidChargesCents / 100;
    const collectionRate =
      totalChargesCents > 0 ? Math.round((paidChargesCents / totalChargesCents) * 100) : 0;

    const pendingProofsCount = proofs.filter(
      (p) => p.status === 'pending' || (p.status as string) === 'pending_review'
    ).length;
    const overdueChargesCount = charges.filter((c) => isChargeEffectivelyOverdue(c)).length;

    return {
      workingBalance,
      reserveBalance,
      collectionRate,
      pendingProofsCount,
      overdueChargesCount,
      paidChargesAmount,
      totalChargesAmount,
    };
  }, [building, ledgerTransactions, charges, proofs]);

  const expensesByCategory = useMemo(() => {
    const reversedIds = new Set(
      ledgerTransactions.map((tx: any) => tx.reversalOf).filter(Boolean),
    );
    const categoryTotals = new Map<string, number>();
    let grandTotal = 0;
    for (const tx of ledgerTransactions as any[]) {
      if (isIncomeTransaction(tx)) continue;
      if (tx.transferId || tx.reversalOf || reversedIds.has(tx.id)) continue;
      const amt = Math.abs(Number(tx.amount) || 0);
      if (amt <= 0) continue;
      const cat = String(tx.category || 'other');
      categoryTotals.set(cat, (categoryTotals.get(cat) || 0) + amt);
      grandTotal += amt;
    }
    const labels: Record<string, { fr: string; ar: string }> = {
      maintenance: { fr: 'Entretien & réparations', ar: 'الصيانة والإصلاحات' },
      cleaning: { fr: 'Nettoyage & ménage', ar: 'النظافة' },
      security: { fr: 'Gardiennage & sécurité', ar: 'الحراسة والأمن' },
      elevator: { fr: 'Ascenseur', ar: 'المصعد' },
      utility: { fr: 'Eau & électricité (parties communes)', ar: 'الماء والكهرباء المشتركة' },
      salary: { fr: 'Salaires & charges sociales', ar: 'الأجور' },
      insurance: { fr: 'Assurance immeuble', ar: 'التأمين' },
      fees: { fr: 'Honoraires de gestion', ar: 'أتعاب التسيير' },
      bank_fees: { fr: 'Frais bancaires', ar: 'مصاريف بنكية' },
      legal: { fr: 'Frais juridiques & contentieux', ar: 'مصاريف قانونية' },
      reserve: { fr: 'Travaux fonds de réserve', ar: 'أشغال صندوق الاحتياط' },
      other: { fr: 'Autres dépenses', ar: 'مصاريف أخرى' },
    };
    return [...categoryTotals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([cat, amount]) => ({
        category: cat,
        label: tr(labels[cat]?.fr || cat, labels[cat]?.ar || cat),
        amount,
        sharePct: grandTotal > 0 ? Math.round((amount / grandTotal) * 100) : 0,
      }));
  }, [ledgerTransactions, tr]);

  const recentAnnouncements = announcementsList.slice(0, 3);
  const recentTransactions = ledgerTransactions.slice(0, 5);
  const openMaintenance = maintenanceRequests.filter((m) => m.status !== 'completed');
  const dateLocale = language === 'ar' ? 'ar-MA' : 'fr-MA';

  return (
    <div className="space-y-6">
      {/* Phase 5.1: Action-Oriented Multi-Building Portfolio Cockpit for Professional Syndics */}
      {portfolioSummary && (
        <Card className="bg-slate-900 text-white p-4 border border-slate-800 shadow-sm space-y-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest px-2 py-0.5 rounded bg-teal-500/20 text-teal-300 border border-teal-500/30 font-bold">
                  {tr('VUE PORTEFEUILLE CABINET', 'نظرة شاملة لمحفظة مكتب السنديك')}
                </span>
                <span className="text-xs text-slate-400">
                  {portfolioSummary.buildingsCount} {tr('immeubles gérés', 'عمارات مُسيّرة')} •{' '}
                  {portfolioSummary.totalPortfolioLots} {tr('lots', 'وحدة')}
                </span>
                {portfolioSummary.totalPendingProofs > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    {portfolioSummary.totalPendingProofs}{' '}
                    {tr('virement(s) à valider', 'تحويلات في انتظار المصادقة')}
                  </span>
                )}
                {portfolioSummary.totalUrgentMaintenance > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40">
                    {portfolioSummary.totalUrgentMaintenance}{' '}
                    {tr('urgence(s) technique(s)', 'تدخلات مستعجلة')}
                  </span>
                )}
                {portfolioSummary.buildingsNeedingOpeningBalances > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/40">
                    {portfolioSummary.buildingsNeedingOpeningBalances}{' '}
                    {tr('solde(s) initial(aux) à confirmer', 'أرصدة افتتاحية للتأكيد')}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs pt-0.5">
                <span>
                  {tr('Trésorerie Globale :', 'الخزينة الإجمالية:')}{' '}
                  <strong className="font-mono text-emerald-400">
                    {currencyFormatter.format(portfolioSummary.totalPortfolioOperating)}
                  </strong>
                </span>
                <span>
                  {tr('Fonds de Réserve Global :', 'صندوق الاحتياط الإجمالي:')}{' '}
                  <strong className="font-mono text-indigo-300">
                    {currencyFormatter.format(portfolioSummary.totalPortfolioReserve)}
                  </strong>
                </span>
                {portfolioSummary.totalOverdueAmountMad > 0 && (
                  <span>
                    {tr('Impayés échus :', 'المتأخرات المستحقة:')}{' '}
                    <strong className="font-mono text-amber-300">
                      {currencyFormatter.format(portfolioSummary.totalOverdueAmountMad)}
                    </strong>
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {portfolioSummary.buildingsCount > 6 && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={portfolioSearch}
                    onChange={(e) => setPortfolioSearch(e.target.value)}
                    placeholder={tr('Filtrer un immeuble...', 'بحث عن عمارة...')}
                    className="ps-8 pe-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-teal-400 w-44"
                  />
                </div>
              )}
              <button
                type="button"
                onClick={() => setShowPortfolioTable((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-teal-200 border border-slate-700 transition-colors"
              >
                <span>
                  {showPortfolioTable
                    ? tr('Masquer le comparatif', 'إخفاء المقارنة')
                    : tr('Comparatif des immeubles', 'مقارنة العمارات')}
                </span>
                {showPortfolioTable ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {filteredPortfolioRows.map((row) => {
              const b = row.building;
              const isCurrent = b.id === building.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelectedBuilding(b)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all border ${
                    isCurrent
                      ? 'bg-teal-500 text-slate-950 border-teal-400'
                      : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                  }`}
                >
                  <span>🏢 {b.name}</span>
                  {row.pendingProofsCount > 0 && (
                    <span
                      title={tr('Virements à valider', 'تحويلات للمصادقة')}
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                        isCurrent
                          ? 'bg-slate-950 text-amber-300'
                          : 'bg-amber-500/25 text-amber-300'
                      }`}
                    >
                      {row.pendingProofsCount}💳
                    </span>
                  )}
                  {row.urgentMaintenanceCount > 0 && (
                    <span
                      title={tr('Incidents urgents', 'أعطاب مستعجلة')}
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                        isCurrent
                          ? 'bg-slate-950 text-rose-300'
                          : 'bg-rose-500/25 text-rose-300'
                      }`}
                    >
                      {row.urgentMaintenanceCount}!
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {showPortfolioTable && (
            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/60">
              <table className="min-w-full divide-y divide-slate-800 text-xs">
                <thead className="bg-slate-900/90 text-slate-400">
                  <tr>
                    <th className="px-3 py-2 text-start">{tr('Immeuble', 'العمارة')}</th>
                    <th className="px-3 py-2 text-end">{tr('Trésorerie', 'الخزينة')}</th>
                    <th className="px-3 py-2 text-end">{tr('Fonds Réserve', 'الاحتياط')}</th>
                    <th className="px-3 py-2 text-end">{tr('Recouvrement', 'التحصيل')}</th>
                    <th className="px-3 py-2 text-center">{tr('Alertes du jour', 'تنبيهات اليوم')}</th>
                    <th className="px-3 py-2 text-end">{tr('Accès direct', 'ولوج مباشر')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredPortfolioRows.map((row) => {
                    const b = row.building;
                    const isCurrent = b.id === building.id;
                    return (
                      <tr
                        key={`pf-row-${b.id}`}
                        className={isCurrent ? 'bg-teal-950/40' : 'hover:bg-slate-900/60'}
                      >
                        <td className="px-3 py-2">
                          <div className="font-bold text-white">{b.name}</div>
                          <div className="text-[11px] text-slate-400">
                            {b.city || 'Maroc'} · {row.lotsCount} {tr('lots', 'شقق')}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-end font-mono font-semibold text-emerald-400 whitespace-nowrap">
                          {currencyFormatter.format(row.operatingBalance)}
                        </td>
                        <td className="px-3 py-2 text-end font-mono text-indigo-300 whitespace-nowrap">
                          {currencyFormatter.format(row.reserveBalance)}
                        </td>
                        <td className="px-3 py-2 text-end font-mono whitespace-nowrap">
                          <span className="font-bold text-white">{row.collectionRate}%</span>
                          {row.overdueAmountMad > 0 && (
                            <span className="block text-[10px] text-amber-300">
                              {currencyFormatter.format(row.overdueAmountMad)}{' '}
                              {tr('impayés', 'متأخرات')}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <div className="inline-flex flex-wrap items-center justify-center gap-1">
                            {row.pendingProofsCount > 0 && (
                              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold text-[11px]">
                                {row.pendingProofsCount} {tr('vir.', 'تحويل')}
                              </span>
                            )}
                            {row.openMaintenanceCount > 0 && (
                              <span
                                className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                                  row.urgentMaintenanceCount > 0
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-slate-800 text-slate-300'
                                }`}
                              >
                                {row.openMaintenanceCount} {tr('inc.', 'عطب')}
                              </span>
                            )}
                            {row.needsOpeningBalances && (
                              <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-semibold text-[11px]">
                                {tr('Solde départ', 'رصيد افتتاحي')}
                              </span>
                            )}
                            {row.pendingProofsCount === 0 &&
                              row.openMaintenanceCount === 0 &&
                              !row.needsOpeningBalances && (
                                <span className="text-[11px] text-emerald-400">
                                  ✓ {tr('À jour', 'منتظم')}
                                </span>
                              )}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-end whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedBuilding(b);
                                navigate('/financials');
                              }}
                              className="px-2 py-1 rounded bg-teal-600/30 hover:bg-teal-600/50 text-teal-200 border border-teal-500/40 font-semibold"
                            >
                              {tr('Finances', 'المالية')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedBuilding(b);
                                navigate('/maintenance');
                              }}
                              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold"
                            >
                              {tr('Travaux', 'الصيانة')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              {building.name}
            </h1>
            <span className="px-2.5 py-0.5 text-xs font-semibold rounded-md bg-teal-50 text-teal-800 border border-teal-200">
              {building.city || 'Maroc'} • {building.totalTantiemes || 1000}{' '}
              {t('dashboard.tantiemes')}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            {building.address} — {t('dashboard.managedBy')}{' '}
            <strong className="text-slate-700">{syndic?.name || 'Cabinet Syndic'}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              exportBuildingSummaryReportPDF(building, syndic, {
                ...financialStats,
                quittancesCount: quittances.length,
                charges,
                maintenanceRequests,
              });
              showToast(
                tr(
                  'Rapport PDF de synthèse téléchargé avec succès.',
                  'تم تحميل تقرير الملخص بصيغة PDF بنجاح.'
                ),
                'success'
              );
            }}
            icon={<FileDown className="w-4 h-4" />}
          >
            {tr('Télécharger Rapport PDF', 'تحميل تقرير PDF')}
          </Button>
          <Button variant="secondary" onClick={() => navigate('/ag')} icon={<AGIcon />}>
            {t('dashboard.conveneAg')}
          </Button>
          <Button onClick={() => navigate('/financials')} icon={<FinancialsIcon />}>
            {t('dashboard.treasuryQuittances')}
          </Button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        <StatCard
          title={t('dashboard.workingFund')}
          value={currencyFormatter.format(financialStats.workingBalance)}
          subtitle={`RIB: ${building.bankName || 'Banque'} (${building.bankRib?.slice(-6) || 'N/A'})`}
          icon={<FinancialsIcon />}
          accentClass="bg-teal-100 text-teal-800"
          onClick={() => navigate('/financials')}
        />
        <StatCard
          title={t('dashboard.reserveFund')}
          value={currencyFormatter.format(financialStats.reserveBalance)}
          subtitle={t('dashboard.reserveRateSubtitle', {
            rate: String(building.reserveFundRate || 5),
          })}
          icon={<QuittanceIcon />}
          accentClass="bg-indigo-100 text-indigo-800"
          onClick={() => navigate('/financials')}
        />
        <StatCard
          title={t('dashboard.collectionRate')}
          value={`${financialStats.collectionRate}%`}
          subtitle={
            financialStats.pendingProofsCount > 0
              ? t('dashboard.proofsToVerify', {
                  count: String(financialStats.pendingProofsCount),
                })
              : t('dashboard.overdueCount', {
                  count: String(financialStats.overdueChargesCount),
                })
          }
          icon={<ShieldAlertIcon />}
          accentClass={
            financialStats.overdueChargesCount > 0
              ? 'bg-amber-100 text-amber-800'
              : 'bg-emerald-100 text-emerald-800'
          }
          onClick={() => navigate('/financials')}
        />
        <StatCard
          title={t('dashboard.lotsAndCopro')}
          value={`${residentsList.length} / ${apartmentsList.length}`}
          subtitle={t('dashboard.openMaintCount', { count: String(openMaintenance.length) })}
          icon={<ApartmentsIcon />}
          accentClass="bg-slate-200 text-slate-800"
          onClick={() => navigate('/apartments')}
        />
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Recent Ledger & Maintenance */}
        <div className="lg:col-span-2 space-y-6">
          <Card className="border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">{t('dashboard.recentLedger')}</h2>
                <p className="text-xs text-slate-500">
                  {t('dashboard.quittancesIssuedCount', { count: String(quittances.length) })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/financials')}
                className="text-xs font-semibold text-teal-700 hover:text-teal-900"
              >
                {t('dashboard.openFullLedger')} {language === 'ar' ? '←' : '→'}
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {recentTransactions.length > 0 ? (
                recentTransactions.map((trx: any) => {
                  const isIncome = isIncomeTransaction(trx);
                  return (
                    <div key={trx.id} className="py-3 flex justify-between items-center gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800 truncate">
                          {trx.description}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-xs text-slate-400 font-mono">
                            {new Date(trx.date).toLocaleDateString(dateLocale)}
                          </span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-semibold uppercase ${
                              trx.fundType === 'reserve'
                                ? 'bg-indigo-50 text-indigo-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {trx.fundType === 'reserve'
                              ? t('dashboard.fundReserveBadge')
                              : t('dashboard.fundWorkingBadge')}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`text-sm font-bold font-mono shrink-0 ${
                          isIncome ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {isIncome ? '+' : '-'}
                        {currencyFormatter.format(Math.abs(trx.amount || 0))}
                      </span>
                    </div>
                  );
                })
              ) : (
                <p className="text-slate-500 py-6 text-center text-sm">
                  {t('dashboard.noTransactions')}
                </p>
              )}
            </div>
          </Card>

          <Card className="border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {tr('Dépenses par catégorie', 'توزيع المصاريف حسب الفئة')}
                </h2>
                <p className="text-xs text-slate-500">
                  {tr(
                    'Synthèse des charges réglées pour cette résidence',
                    'ملخص المصاريف المسددة لهذه الإقامة',
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/financials')}
                className="text-xs font-semibold text-teal-700 hover:text-teal-900"
              >
                {tr('Détails', 'التفاصيل')} {language === 'ar' ? '←' : '→'}
              </button>
            </div>
            {expensesByCategory.length > 0 ? (
              <div className="space-y-3">
                {expensesByCategory.map((item) => (
                  <div key={item.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-semibold text-slate-800 truncate">{item.label}</span>
                      <span className="font-mono font-bold text-slate-900 shrink-0">
                        {currencyFormatter.format(item.amount)}{' '}
                        <span className="text-slate-400 font-normal">({item.sharePct}%)</span>
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-teal-600 rounded-full transition-all"
                        style={{ width: `${Math.max(4, item.sharePct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500 py-4 text-center">
                {tr(
                  'Aucune dépense enregistrée sur cet immeuble.',
                  'لا توجد مصاريف مسجلة لهذه العمارة بعد.',
                )}
              </p>
            )}
          </Card>

          <Card className="border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <WrenchIcon />
                <span>{t('dashboard.activeMaintenance')}</span>
              </h2>
              <button
                type="button"
                onClick={() => navigate('/maintenance')}
                className="text-xs font-semibold text-teal-700 hover:text-teal-900"
              >
                {t('dashboard.manageInterventions')} {language === 'ar' ? '←' : '→'}
              </button>
            </div>
            <div className="space-y-3">
              {openMaintenance.length > 0 ? (
                openMaintenance.slice(0, 3).map((req) => (
                  <div
                    key={req.id}
                    className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            req.priority === 'high' ? 'bg-rose-500' : 'bg-amber-500'
                          }`}
                        />
                        <p className="text-sm font-semibold text-slate-900 truncate">{req.title}</p>
                      </div>
                      <p className="text-xs text-slate-500 truncate mt-0.5">{req.description}</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 shrink-0">
                      {req.status === 'in_progress'
                        ? t('dashboard.statusInProgress')
                        : t('dashboard.statusPending')}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-slate-500 py-4 text-center">
                  {t('dashboard.noActiveMaintenance')}
                </p>
              )}
            </div>
          </Card>
        </div>

        {/* Right Column: Official Notices & Concierge Card */}
        <div className="space-y-6">
          <Card className="border border-slate-200 bg-slate-900 text-white">
            <h3 className="text-xs font-bold uppercase tracking-wider text-teal-400">
              {t('dashboard.siteContactTitle')}
            </h3>
            <p className="text-lg font-bold mt-1">{building.managerName}</p>
            <p className="text-sm text-slate-300 font-mono mt-0.5">{building.managerPhone}</p>
            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
              <span>{t('dashboard.monthlyFeeLabel')}</span>
              <span className="font-mono font-bold text-white">
                {currencyFormatter.format(building.monthlySyndicFees || 0)} / {t('dashboard.perMonth')}
              </span>
            </div>
          </Card>

          <Card className="border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <AnnouncementsIcon />
                <span>{t('dashboard.recentAnnouncements')}</span>
              </h2>
              <button
                type="button"
                onClick={() => navigate('/announcements')}
                className="text-xs font-semibold text-teal-700 hover:text-teal-900"
              >
                {tr('Publier', 'نشر')} {language === 'ar' ? '←' : '→'}
              </button>
            </div>
            <div className="space-y-4">
              {recentAnnouncements.length > 0 ? (
                recentAnnouncements.map((ann) => (
                  <div
                    key={ann.id}
                    className="p-3.5 bg-slate-50 rounded-lg border border-slate-200/80"
                  >
                    <h3 className="font-bold text-sm text-slate-800">{ann.title}</h3>
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2">{ann.content}</p>
                    <p className="text-[11px] text-slate-400 mt-2 font-mono">
                      {new Date(ann.date).toLocaleDateString(dateLocale)}
                    </p>
                  </div>
                ))
              ) : (
                <p className="text-slate-500 py-4 text-center text-sm">
                  {t('dashboard.noAnnouncements')}
                </p>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;