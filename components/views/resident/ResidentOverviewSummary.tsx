import React from 'react';
import { Copy } from 'lucide-react';
import type { Apartment, AssembleeGenerale, Building, Charge, Quittance, Resident, Syndic } from '../../../types';
import Card from '../../common/Card';
import Button from '../../common/Button';
import { useToast } from '../../common/Toast';
import { FinancialsIcon, QuittanceIcon } from '../../icons/IconComponents';
import { useI18n } from '../../../hooks/useI18n';
import { exportResidentStatementPDF } from '../../../services/pdfOnDemand';
import type { ResidentTab } from './residentTypes';

interface ResidentOverviewSummaryProps {
  activeBuilding: Building;
  activeSyndic?: Syndic;
  currentResident: Resident;
  currentApartment?: Apartment;
  myApartments: Apartment[];
  myCharges: Charge[];
  pendingCharges: Charge[];
  payableCharges: Charge[];
  myQuittances: Quittance[];
  totalPendingAmount: number;
  isOwnerResident: boolean;
  isActiveAGVotingOpen: boolean;
  activeAGSession?: AssembleeGenerale;
  totalOwnedTantiemes: number;
  unvotedResolutionsCount: number;
  currencyFormatter: Intl.NumberFormat;
  onSelectTab: (tab: ResidentTab) => void;
  onOpenPaymentProof: (chargeId: string) => void;
}

/** Resident overview top half: active AG banner, 3 KPI cards, building RIB card, and owner financial transparency summary. */
const ResidentOverviewSummary: React.FC<ResidentOverviewSummaryProps> = ({
  activeBuilding,
  activeSyndic,
  currentResident,
  currentApartment,
  myApartments,
  myCharges,
  pendingCharges,
  payableCharges,
  myQuittances,
  totalPendingAmount,
  isOwnerResident,
  isActiveAGVotingOpen,
  activeAGSession,
  totalOwnedTantiemes,
  unvotedResolutionsCount,
  currencyFormatter,
  onSelectTab,
  onOpenPaymentProof,
}) => {
  const { tr } = useI18n();
  const { showToast } = useToast();

  return (
    <>
    {/* AG Digital Voting Banner if session is actively open for owner residents */}
    {isOwnerResident && isActiveAGVotingOpen && activeAGSession && (
      <Card className="p-4 bg-gradient-to-r from-teal-900 to-slate-900 text-white border-none shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-800 text-teal-200 flex items-center justify-center font-bold text-lg shrink-0">
              🗳️
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-500/30">
                  {tr('Scrutin en cours', 'تصويت جاري')}
                </span>
                <span className="text-xs text-teal-200">{activeAGSession.title}</span>
              </div>
              <p className="text-xs text-teal-100 mt-1">
                {tr('Vous disposez de', 'تتوفرون على')}{' '}
                <strong>
                  {totalOwnedTantiemes} {tr('tantièmes', 'جزءاً عقارياً')}
                </strong>{' '}
                {tr('de copropriété pour voter.', 'من الملكية المشتركة للتصويت.')}
                {unvotedResolutionsCount > 0 ? (
                  <span className="text-amber-300 font-semibold ms-1">
                    (
                    {tr(
                      `${unvotedResolutionsCount} délibération(s) en attente de votre vote`,
                      `${unvotedResolutionsCount} قرار(ات) في انتظار تصويتكم`
                    )}
                    )
                  </span>
                ) : (
                  <span className="text-emerald-300 font-semibold ms-1">
                    ({tr('Tous vos votes ont été enregistrés ✓', 'تم تسجيل جميع أصواتكم ✓')})
                  </span>
                )}
              </p>
            </div>
          </div>

          <Button
            variant="light"
            onClick={() => onSelectTab('voting')}
            className="text-xs font-bold shrink-0 shadow-xs min-h-[38px]"
          >
            {tr('Accéder au Scrutin Numérique →', 'الولوج إلى التصويت الرقمي ←')}
          </Button>
        </div>
      </Card>
    )}

    {/* KPI Row */}
    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
      {/* My Lot Card */}
      <Card className="p-5 border-s-4 border-s-teal-600 bg-white">
        <div className="flex justify-between items-start gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              {myApartments.length > 1
                ? tr('Mes Lots', 'وحداتي السكنية')
                : tr('Mon Logement', 'وحدتي السكنية')}
            </p>
            <h3 className="text-xl font-bold text-slate-900 mt-1">
              {activeBuilding?.name || tr('Résidence', 'الإقامة')}
            </h3>
            {myApartments.length > 1 ? (
              <p className="text-sm text-teal-800 font-semibold mt-0.5">
                {tr('Lots', 'الوحدات')}{' '}
                {myApartments.map((a) => a.number).join(', ')} ({myApartments.length})
              </p>
            ) : (
              <p className="text-sm text-teal-800 font-semibold mt-0.5">
                {tr('Appartement Lot', 'شقة رقم')} {currentApartment?.number || '—'} (
                {tr('Étage', 'الطابق')} {currentApartment?.floor ?? '—'})
              </p>
            )}
          </div>
          <span className="text-xs font-mono font-bold text-teal-700 bg-teal-50 px-2.5 py-1 rounded shrink-0">
            {myApartments.reduce((sum, a) => sum + (a.tantiemes || 0), 0)} /{' '}
            {activeBuilding?.totalTantiemes || 1000}
          </span>
        </div>
        <div className="mt-4 pt-3 border-t border-slate-100 flex justify-between text-xs text-slate-600 font-mono">
          <span>
            {tr('Superficie :', 'المساحة :')}{' '}
            {myApartments.length > 0
              ? myApartments.reduce((sum, a) => sum + (a.area || 0), 0)
              : '—'}{' '}
            m²
          </span>
          <span>
            {tr('Statut :', 'الصفة :')}{' '}
            {currentResident?.isOwner
              ? tr('Propriétaire', 'مالك مشترك')
              : tr('Locataire', 'مكتري')}
          </span>
        </div>
      </Card>

      {/* Pending Charges Card */}
      <Card className="p-5 border-s-4 border-s-amber-500 bg-white">
        <div className="flex justify-between items-start">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              {tr('Charges en Attente', 'المساهمات قيد الأداء')}
            </p>
            <p className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
              {currencyFormatter.format(totalPendingAmount)}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              {pendingCharges.length}{' '}
              {tr('appel(s) de fonds à régulariser', 'طلب(ات) أداء للتسوية')}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-amber-50 text-amber-700">
            <FinancialsIcon />
          </div>
        </div>
        <div className="mt-4 pt-3 border-t border-slate-100 flex justify-between items-center text-xs">
          <span className="text-slate-500">
            {tr('Par virement bancaire :', 'عبر تحويل بنكي :')}
          </span>
          <button
            onClick={() => {
              if (payableCharges.length > 0) {
                onOpenPaymentProof(payableCharges[0].id);
              } else {
                showToast(
                  tr(
                    'Aucune charge à régler ou un justificatif est déjà en cours de validation.',
                    'لا توجد مساهمة مستحقة أو أن إثبات الأداء قيد التحقق.'
                  ),
                  'info'
                );
              }
            }}
            className="text-xs font-semibold text-teal-700 hover:text-teal-900 underline"
          >
            {tr('Déposer un reçu de virement', 'إيداع وصل التحويل البنكي')}
          </button>
        </div>
      </Card>

      {/* Quittances Certified Card */}
      <Card className="p-5 border-s-4 border-s-emerald-600 bg-white">
        <div className="flex justify-between items-start">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              {tr('Quittances Certifiées', 'وصولات الأداء المعتمدة')}
            </p>
            <p className="text-2xl font-bold font-mono text-emerald-800 mt-1 tabular-nums">
              {myQuittances.length}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              {tr('Attestations officielles', 'شهادات إبراء رسمية')}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700">
            <QuittanceIcon />
          </div>
        </div>
        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-emerald-700 font-medium">
          <span>
            {tr(
              'Téléchargeables pour notaire ou archivage',
              'قابلة للتحميل بصيغة PDF للتوثيق أو الأرشفة'
            )}
          </span>
          {activeBuilding && currentResident && (
            <button
              type="button"
              onClick={() => {
                void exportResidentStatementPDF(
                  activeBuilding,
                  activeSyndic,
                  currentResident,
                  myApartments,
                  myCharges,
                  myQuittances
                );
              }}
              className="text-xs font-bold text-teal-700 hover:text-teal-900 underline shrink-0"
            >
              {tr('Relevé PDF', 'كشف الحساب PDF')}
            </button>
          )}
        </div>
      </Card>
    </div>

    {/* Bank Details for Wire Transfers */}
    <Card className="p-4 bg-teal-50 border border-teal-200">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div>
          <span className="font-bold text-teal-950 uppercase tracking-wider block">
            {tr(
              'Coordonnées Bancaires de la Copropriété (Pour vos virements)',
              'المعلومات البنكية للملكية المشتركة (لتحويلاتكم البنكية)'
            )}
          </span>
          <p className="text-teal-800 mt-0.5">
            {tr('Banque :', 'البنك :')}{' '}
            <strong>{activeBuilding?.bankName || tr('Non renseignée', 'غير محدد')}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="bg-white px-3 py-1.5 rounded border border-teal-300 font-mono font-bold text-teal-900 text-sm select-all">
            {activeBuilding?.bankRib
              ? <>RIB : {activeBuilding.bankRib}</>
              : tr('Contactez votre syndic pour obtenir les coordonnées bancaires avant tout virement.', 'تواصل مع السنديك للحصول على المعلومات البنكية قبل أي تحويل.')}
          </div>
          {activeBuilding?.bankRib && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(activeBuilding.bankRib!);
                  showToast(tr('RIB copié dans le presse-papiers.', 'تم نسخ رقم الحساب البنكي.'), 'success');
                } catch {
                  showToast(tr('Impossible de copier automatiquement le RIB.', 'تعذر نسخ رقم الحساب تلقائياً.'), 'error');
                }
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-teal-300 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{tr('Copier le RIB', 'نسخ RIB')}</span>
            </button>
          )}
        </div>
      </div>
    </Card>

    {/* Owner-Only Collective Financial Transparency Summary (Zero Neighbor PII) */}
    {isOwnerResident && activeBuilding?.financials && (
      <Card className="p-4 sm:p-5 bg-white border border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-bold text-slate-900 text-sm">
              {tr(
                'Transparence Financière de la Copropriété',
                'الشفافية المالية للملكية المشتركة',
              )}
            </h3>
            <p className="text-xs text-slate-500">
              {tr(
                'Situation collective des fonds et répartition des charges communes de la résidence',
                'الوضعية الجماعية لصناديق الإقامة وتوزيع المصاريف المشتركة',
              )}
            </p>
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 px-2.5 py-0.5 rounded-full self-start sm:self-center">
            {tr('Vue Copropriétaire', 'عرض الملاك المشتركين')}
          </span>
        </div>
        {(() => {
          const workingBalance = activeBuilding.financials.balance ?? 0;
          const reserveBalance = activeBuilding.financials.reserveFundBalance ?? 0;
          const txs = activeBuilding.financials.transactions || [];
          const reversedIds = new Set(
            txs.map((tx) => tx.reversalOf).filter(Boolean) as string[],
          );
          const categoryTotals = new Map<string, number>();
          for (const tx of txs) {
            if (
              tx.type === 'expense' &&
              !tx.reversalOf &&
              !reversedIds.has(tx.id)
            ) {
              const cat = tx.category || 'other_expense';
              categoryTotals.set(
                cat,
                Math.round(((categoryTotals.get(cat) || 0) + Math.abs(tx.amount)) * 100) /
                  100,
              );
            }
          }
          const catLabels: Record<string, string> = {
            maintenance: tr('Maintenance & Réparations', 'الصيانة والإصلاحات'),
            utilities: tr('Eau & Électricité communes', 'الماء والكهرباء المشتركة'),
            cleaning: tr('Nettoyage & Ménage', 'النظافة'),
            security: tr('Gardiennage & Sécurité', 'الحراسة والأمن'),
            gardening: tr('Jardinage', 'البستنة'),
            insurance: tr('Assurance', 'التأمين'),
            management: tr('Frais de gestion', 'مصاريف التسيير'),
            other_expense: tr('Autres dépenses', 'مصاريف أخرى'),
          };
          const topCategories = [...categoryTotals.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4);

          return (
            <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[11px] text-slate-500 block">
                  {tr('Trésorerie Courante', 'رصيد الحساب الجاري')}
                </span>
                <span className="font-mono font-bold text-base text-slate-900 mt-0.5 block">
                  {currencyFormatter.format(workingBalance)}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-teal-50/60 border border-teal-200">
                <span className="text-[11px] text-teal-800 block">
                  {tr('Fonds de Réserve (Travaux)', 'صندوق الاحتياط للأشغال')}
                </span>
                <span className="font-mono font-bold text-base text-teal-900 mt-0.5 block">
                  {currencyFormatter.format(reserveBalance)}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                <span className="text-[11px] text-slate-500 block font-semibold">
                  {tr('Principaux postes de dépenses :', 'أهم أبواب المصاريف المشتركة:')}
                </span>
                {topCategories.length > 0 ? (
                  topCategories.map(([cat, amt]) => (
                    <div key={cat} className="flex items-center justify-between gap-2">
                      <span className="text-slate-700 truncate">
                        {catLabels[cat] || cat}
                      </span>
                      <span className="font-mono font-semibold text-slate-900 shrink-0">
                        {currencyFormatter.format(amt)}
                      </span>
                    </div>
                  ))
                ) : (
                  <span className="text-slate-400 italic">
                    {tr('Aucune dépense comptabilisée', 'لا توجد مصاريف مسجلة بعد')}
                  </span>
                )}
              </div>
            </div>
          );
        })()}
      </Card>
    )}
    </>
  );
};

export default ResidentOverviewSummary;
