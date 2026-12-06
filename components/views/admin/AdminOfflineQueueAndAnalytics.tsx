import React, { useState } from 'react';
import Card from '../../common/Card';
import { useI18n } from '../../../hooks/useI18n';
import { PLANS, PLAN_CATALOG } from '../../../utils/subscriptionPolicy';
import { getCashChannelLabel, getDaysRemaining, parseExpiryMs } from './adminBillingHelpers';
import type {
  SubscriptionBankTransferRequest,
  SubscriptionPlan,
  SubscriptionStatus,
  Syndic,
} from '../../../types';

export type AdminQueueFilter = 'all' | 'virement' | 'cash';

interface GatewayRevenueRow {
  key: string;
  label: string;
  count: number;
  total: number;
  color: string;
}

interface MonthlyTrendRow {
  key: string;
  label: string;
  total: number;
  pct: number;
}

interface AdminOfflineQueueAndAnalyticsProps {
  queueFilter: AdminQueueFilter;
  filteredPendingRequests: SubscriptionBankTransferRequest[];
  reviewedTransferRequests: SubscriptionBankTransferRequest[];
  busyRequestId: string | null;
  requestActionError: string;
  requestActionMessage: string;
  revenueByGateway: GatewayRevenueRow[];
  totalCollected: number;
  monthlyRevenueTrend: MonthlyTrendRow[];
  statusBreakdown: Record<SubscriptionStatus | 'archived', number>;
  planSummary: Record<SubscriptionPlan, { cabinets: number; activeSubscribers: number; collected: number }>;
  expiringSoonSyndics: Syndic[];
  busyReminderId: string | null;
  reminderFeedback: { ok: boolean; text: string } | null;
  onChangeQueueFilter: (f: AdminQueueFilter) => void;
  onPreviewProof: (proofUrl: string) => Promise<void>;
  onApproveTransferRequest: (req: SubscriptionBankTransferRequest) => Promise<void>;
  onOpenReject: (req: SubscriptionBankTransferRequest) => void;
  onSendReminder: (syndic: Syndic) => Promise<void>;
  onOpenManage: (syndic: Syndic) => void;
}

/** Reports tab upper section: offline transfer/cash validation queue, gateway breakdown, 6-month trend, and dunning reminders. */
const AdminOfflineQueueAndAnalytics: React.FC<AdminOfflineQueueAndAnalyticsProps> = ({
  queueFilter,
  filteredPendingRequests,
  reviewedTransferRequests,
  busyRequestId,
  requestActionError,
  requestActionMessage,
  revenueByGateway,
  totalCollected,
  monthlyRevenueTrend,
  statusBreakdown,
  planSummary,
  expiringSoonSyndics,
  busyReminderId,
  reminderFeedback,
  onChangeQueueFilter: setQueueFilter,
  onPreviewProof: handlePreviewProof,
  onApproveTransferRequest: handleApproveTransferRequest,
  onOpenReject,
  onSendReminder: handleSendReminder,
  onOpenManage: handleOpenManage,
}) => {
  const { tr, language } = useI18n();
  const [showReviewedRequests, setShowReviewedRequests] = useState(false);

  return (
    <>
    {/* Unified Offline Validation Queue (Bank Transfer + Cash / Agencies / Check) */}
    <Card className="p-5 border border-slate-200 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {tr(
              'File de validation — Virements, Espèces & Agences Cash',
              'قائمة التحقق — التحويلات البنكية والدفع النقدي والوكالات',
            )}{' '}
            ({filteredPendingRequests.length}{' '}
            {tr('en attente', 'في الانتظار')})
          </h2>
          <p className="text-xs text-slate-500">
            {tr(
              'Vérifiez le reçu (virement RIB, Wafacash, Cash Plus, Barid Cash, guichet ou chèque) avant d’activer l’abonnement.',
              'تحقق من الوصل قبل تأكيد تفعيل الاشتراك وإصدار الفاتورة.',
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(
            [
              ['all', tr('Tous', 'الكل')],
              ['virement', tr('Virements', 'التحويلات')],
              ['cash', tr('Espèces & Chèque', 'نقداً وشيك')],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setQueueFilter(key)}
              className={`px-3 py-1.5 rounded-lg border font-bold ${
                queueFilter === key
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
          {reviewedTransferRequests.length > 0 && (
            <button
              type="button"
              onClick={() => setShowReviewedRequests((prev) => !prev)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-700"
            >
              {showReviewedRequests
                ? tr('Masquer traités', 'إخفاء المعالجة')
                : tr(
                    `Historique (${reviewedTransferRequests.length})`,
                    `السجل (${reviewedTransferRequests.length})`,
                  )}
            </button>
          )}
        </div>
      </div>

      {requestActionError && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"
        >
          {requestActionError}
        </div>
      )}
      {requestActionMessage && (
        <div
          role="status"
          className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold"
        >
          {requestActionMessage}
        </div>
      )}

      {filteredPendingRequests.length === 0 ? (
        <p className="text-xs text-slate-500 py-2">
          {tr(
            'Aucune demande en attente de validation pour ce filtre.',
            'لا يوجد أي طلب في انتظار التحقق حالياً.',
          )}
        </p>
      ) : (
        <div className="space-y-3">
          {filteredPendingRequests.map((req) => {
            const isBusy = busyRequestId === req.id;
            const planEntry = PLAN_CATALOG[req.plan];
            const isCashLike =
              req.requestType === 'cash' || req.requestType === 'check';
            return (
              <div
                key={req.id}
                className={`p-4 rounded-xl border flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs ${
                  isCashLike
                    ? 'border-orange-200 bg-orange-50/60'
                    : 'border-amber-200 bg-amber-50/60'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-slate-900">
                      {req.syndicName}
                    </span>
                    {req.syndicEmail && (
                      <span className="text-slate-500">
                        ({req.syndicEmail})
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold ${
                        isCashLike
                          ? 'bg-orange-100 text-orange-900'
                          : 'bg-emerald-100 text-emerald-900'
                      }`}
                    >
                      {isCashLike
                        ? getCashChannelLabel(req.cashChannel, tr)
                        : tr('Virement Bancaire', 'تحويل بنكي')}
                    </span>
                    {req.promoCode && (
                      <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-900 font-mono font-bold">
                        {req.promoCode}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700">
                    <span>
                      <strong>{tr('Forfait :', 'الباقة :')}</strong>{' '}
                      {planEntry
                        ? language === 'ar'
                          ? planEntry.nameAr
                          : planEntry.nameFr
                        : req.plan}{' '}
                      · {req.months} {tr('mois', 'أشهر')}
                    </span>
                    <span className="font-mono font-bold text-teal-900">
                      {Number(req.amount || 0).toLocaleString('fr-MA')}{' '}
                      MAD
                    </span>
                    <span>
                      <strong>
                        {isCashLike
                          ? tr('Canal / Agence :', 'القناة / الوكالة :')
                          : tr('Banque :', 'البنك :')}
                      </strong>{' '}
                      {req.bankName}
                      {req.agencyLocation ? ` (${req.agencyLocation})` : ''}
                    </span>
                    <span className="font-mono">
                      <strong>{tr('Réf. :', 'المرجع :')}</strong>{' '}
                      {req.transferReference}
                    </span>
                    <span>
                      <strong>{tr('Date :', 'التاريخ :')}</strong>{' '}
                      {req.transferDate}
                    </span>
                  </div>
                  {req.notes && (
                    <div className="text-slate-600 italic">
                      {tr('Note :', 'ملاحظة :')} {req.notes}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {req.proofUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        void handlePreviewProof(req.proofUrl as string)
                      }
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold"
                    >
                      {tr('Voir justificatif', 'عرض الوصل')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onOpenReject(req)}
                    className="px-3 py-2 rounded-lg border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 font-bold disabled:opacity-50"
                  >
                    {tr('Rejeter', 'رفض')}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleApproveTransferRequest(req)}
                    className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-50"
                  >
                    {isBusy
                      ? tr('Validation...', 'جاري التأكيد...')
                      : tr('Valider & Activer', 'تأكيد وتفعيل')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showReviewedRequests && reviewedTransferRequests.length > 0 && (
        <div className="pt-3 border-t border-slate-200 space-y-2">
          <div className="text-xs font-bold text-slate-700">
            {tr('Historique des demandes traitées', 'سجل الطلبات المعالجة')}
          </div>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {reviewedTransferRequests.slice(0, 20).map((req) => (
              <div
                key={req.id}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs"
              >
                <div>
                  <span className="font-bold text-slate-900">
                    {req.syndicName}
                  </span>{' '}
                  ·{' '}
                  <span className="font-mono font-semibold">
                    {Number(req.amount || 0).toLocaleString('fr-MA')} MAD
                  </span>{' '}
                  · {req.months} {tr('mois', 'أشهر')} ({req.plan}) ·{' '}
                  <span className="font-mono">{req.transferReference}</span>
                  {req.rejectionReason && (
                    <span className="text-rose-700 ms-2">
                      — {req.rejectionReason}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {req.proofUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        void handlePreviewProof(req.proofUrl as string)
                      }
                      className="px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 font-semibold"
                    >
                      {tr('Justificatif', 'الوصل')}
                    </button>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold ${
                      req.status === 'approved'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {req.status === 'approved'
                      ? tr('Validé', 'مقبول')
                      : tr('Rejeté', 'مرفوض')}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>

    {/* Gateway Revenue Breakdown & 6-Month Collection Trend */}
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Card className="p-5 border border-slate-200 space-y-3 text-xs">
        <h3 className="text-sm font-bold text-slate-900">
          {tr(
            'Encaissements par passerelle de paiement',
            'التحصيلات حسب بوابة الدفع',
          )}
        </h3>
        <div className="space-y-2.5">
          {revenueByGateway.map((gw) => {
            const pct =
              totalCollected > 0
                ? Math.round((gw.total / totalCollected) * 100)
                : 0;
            return (
              <div key={gw.key} className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">
                    {gw.label}{' '}
                    <span className="text-slate-400">({gw.count})</span>
                  </span>
                  <span className="font-mono font-bold text-slate-900">
                    {gw.total.toLocaleString('fr-MA')} MAD ({pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${gw.color}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="p-5 border border-slate-200 space-y-3 text-xs">
        <h3 className="text-sm font-bold text-slate-900">
          {tr(
            'Évolution des encaissements (6 derniers mois)',
            'تطور التحصيلات (آخر 6 أشهر)',
          )}
        </h3>
        <div className="grid grid-cols-6 gap-2 items-end h-40 pt-4">
          {monthlyRevenueTrend.map((m) => (
            <div
              key={m.key}
              className="flex flex-col items-center justify-end h-full gap-1.5"
            >
              <span className="font-mono text-[10px] font-bold text-slate-700">
                {m.total > 0 ? m.total.toLocaleString('fr-MA') : '0'}
              </span>
              <div className="w-full bg-slate-100 rounded-t-md h-24 flex items-end overflow-hidden">
                <div
                  className="w-full bg-teal-600 rounded-t-md transition-all"
                  style={{ height: `${Math.max(m.total > 0 ? 8 : 2, m.pct)}%` }}
                />
              </div>
              <span className="text-[10px] font-semibold text-slate-500 capitalize">
                {m.label}
              </span>
            </div>
          ))}
        </div>
      </Card>
    </div>

    {/* Reports Summary Breakdown + Dunning Reminders */}
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <Card className="p-5 border border-slate-200 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          {tr('Santé des abonnements', 'حالة الاشتراكات')}
        </h3>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-100">
            <div className="text-emerald-700 font-semibold">
              {tr('Actifs', 'نشط')}
            </div>
            <div className="text-lg font-bold font-mono text-emerald-900">
              {statusBreakdown.active}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-100">
            <div className="text-sky-700 font-semibold">
              {tr('Essai gratuit', 'تجريبي')}
            </div>
            <div className="text-lg font-bold font-mono text-sky-900">
              {statusBreakdown.trialing}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-100">
            <div className="text-rose-700 font-semibold">
              {tr('Expirés', 'منتهي')}
            </div>
            <div className="text-lg font-bold font-mono text-rose-900">
              {statusBreakdown.expired}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-100 border border-slate-200">
            <div className="text-slate-700 font-semibold">
              {tr('Suspendus / Archivés', 'معلق / مؤرشف')}
            </div>
            <div className="text-lg font-bold font-mono text-slate-900">
              {statusBreakdown.cancelled} / {statusBreakdown.archived}
            </div>
          </div>
        </div>
      </Card>

      <Card className="p-5 border border-slate-200 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          {tr('Revenus par forfait SaaS', 'المداخيل حسب الباقة')}
        </h3>
        <div className="space-y-2 text-xs">
          {(['starter', 'professional', 'enterprise'] as const).map(
            (plan) => {
              const entry = PLAN_CATALOG[plan];
              return (
                <div
                  key={plan}
                  className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200"
                >
                  <div>
                    <span className="font-bold text-slate-900">
                      {language === 'ar' ? entry.nameAr : entry.nameFr}
                    </span>
                    <span className="text-slate-500 ms-1.5 font-mono">
                      ({PLANS[plan].price} MAD)
                    </span>
                    <span className="text-slate-500 ms-2">
                      · {planSummary[plan].cabinets}{' '}
                      {tr('cabinets', 'مكتب')} ·{' '}
                      {planSummary[plan].activeSubscribers}{' '}
                      {tr('actifs', 'نشط')}
                    </span>
                  </div>
                  <div className="font-mono font-bold text-slate-900">
                    {planSummary[plan].collected.toLocaleString('fr-MA')}{' '}
                    MAD
                  </div>
                </div>
              );
            },
          )}
        </div>
      </Card>

      <Card className="p-5 border border-slate-200 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          {tr('Relances & Échéances < 15 jours', 'تذكير بالتجديد < 15 يوماً')}{' '}
          ({expiringSoonSyndics.length})
        </h3>
        {reminderFeedback && (
          <div
            role="status"
            className={`p-2 rounded-lg text-[11px] font-semibold ${
              reminderFeedback.ok
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border border-rose-200 text-rose-800'
            }`}
          >
            {reminderFeedback.text}
          </div>
        )}
        {expiringSoonSyndics.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">
            {tr(
              'Aucun cabinet actif ou en essai n’expire dans les 15 prochains jours.',
              'لا يوجد مكتب نشط أو تجريبي ينتهي اشتراكه خلال 15 يوماً.',
            )}
          </p>
        ) : (
          <div className="space-y-2 max-h-48 overflow-y-auto text-xs">
            {expiringSoonSyndics.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 p-2 rounded-lg bg-amber-50 border border-amber-200"
              >
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">
                    {s.name}
                  </div>
                  <div className="text-[11px] text-amber-800 font-mono">
                    J-{getDaysRemaining(s.subscriptionExpiry)} (
                    {new Date(
                      parseExpiryMs(s.subscriptionExpiry),
                    ).toLocaleDateString('fr-MA')}
                    )
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={busyReminderId === s.id}
                    onClick={() => void handleSendReminder(s)}
                    className="px-2 py-1 rounded border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 font-bold text-[11px] disabled:opacity-50"
                  >
                    {busyReminderId === s.id
                      ? '...'
                      : tr('Rappel', 'تذكير')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenManage(s)}
                    className="px-2.5 py-1 rounded bg-slate-900 text-white font-bold text-[11px]"
                  >
                    {tr('Encaisser', 'تحصيل')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
    </>
  );
};

export default AdminOfflineQueueAndAnalytics;
