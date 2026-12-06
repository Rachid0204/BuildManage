import React from 'react';
import { Download } from 'lucide-react';
import Modal from '../../common/Modal';
import Button from '../../common/Button';
import { useI18n } from '../../../hooks/useI18n';
import { openAuthenticatedUpload } from '../../../firebase/services';
import { PLAN_CATALOG } from '../../../utils/subscriptionPolicy';
import { getCashChannelLabel, getMethodBadgeMeta } from '../admin/adminBillingHelpers';
import type { SubscriptionBankTransferRequest, SubscriptionPayment, Syndic } from '../../../types';

interface SubscriptionHistorySectionProps {
  transferRequests: SubscriptionBankTransferRequest[];
  cabinetPayments: SubscriptionPayment[];
  pdfDownloadingId: string | null;
  onDownloadInvoice: (payment: SubscriptionPayment) => Promise<void>;
}

/** Step 3 of subscription renewal: offline transfer requests and downloadable SaaS Factures/Reçus PDF. */
export const SubscriptionHistorySection: React.FC<SubscriptionHistorySectionProps> = ({
  transferRequests,
  cabinetPayments,
  pdfDownloadingId,
  onDownloadInvoice: handleDownloadInvoice,
}) => {
  const { tr, language } = useI18n();
  if (transferRequests.length === 0 && cabinetPayments.length === 0) return null;

  return (
    <div className="pt-4 border-t border-slate-200 space-y-4">
      {transferRequests.length > 0 && (
        <div className="space-y-2">
          <h5 className="text-xs font-bold uppercase tracking-wider text-slate-600">
            {tr(
              `Vos demandes de règlement hors-ligne (${transferRequests.length})`,
              `طلبات الأداء غير الفورية (${transferRequests.length})`,
            )}
          </h5>
          <div className="space-y-1.5 max-h-36 overflow-y-auto text-xs">
            {transferRequests.map((req) => (
              <div
                key={req.id}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50"
              >
                <div>
                  <span className="font-mono font-bold text-slate-900">
                    {req.transferReference}
                  </span>
                  <span className="text-slate-600 ms-2">
                    {Number(req.amount || 0).toLocaleString('fr-MA')} MAD ·{' '}
                    {req.months} {tr('mois', 'أشهر')} (
                    {req.cashChannel
                      ? getCashChannelLabel(req.cashChannel, tr)
                      : req.bankName}
                    )
                  </span>
                  {req.promoCode && (
                    <span className="ms-1.5 text-[10px] font-mono font-bold text-teal-700">
                      [{req.promoCode}]
                    </span>
                  )}
                  {req.rejectionReason && (
                    <div className="text-[11px] text-rose-700 mt-0.5">
                      {tr('Motif :', 'السبب:')} {req.rejectionReason}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {req.proofUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        void openAuthenticatedUpload(req.proofUrl!)
                      }
                      className="px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-semibold text-[11px]"
                    >
                      {tr('Voir reçu', 'عرض الوصل')}
                    </button>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${
                      req.status === 'approved'
                        ? 'bg-emerald-100 text-emerald-800'
                        : req.status === 'rejected'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {req.status === 'approved'
                      ? tr('Validé', 'مصادق عليه')
                      : req.status === 'rejected'
                        ? tr('Refusé', 'مرفوض')
                        : tr('En attente', 'قيد المراجعة')}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {cabinetPayments.length > 0 && (
        <div className="space-y-2">
          <h5 className="text-xs font-bold uppercase tracking-wider text-slate-600">
            {tr(
              `Mes Factures & Reçus Officiels (${cabinetPayments.length})`,
              `فواتيري ووصولاتي الرسمية (${cabinetPayments.length})`,
            )}
          </h5>
          <div className="space-y-1.5 max-h-44 overflow-y-auto text-xs">
            {cabinetPayments.map((p) => {
              const badge = getMethodBadgeMeta(p.method, tr);
              return (
                <div
                  key={p.id}
                  className={`flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border ${
                    p.voidedAt
                      ? 'border-slate-200 bg-slate-50 opacity-75'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-bold text-teal-900">
                        {p.invoiceNumber || p.receiptNumber || p.reference}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${badge.badgeClass}`}
                      >
                        {badge.label}
                      </span>
                      {p.voidedAt && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                          {tr('Annulé / Avoir', 'ملغى')}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {new Date(p.createdAt).toLocaleDateString(
                        language === 'ar' ? 'ar-MA' : 'fr-MA',
                      )}{' '}
                      ·{' '}
                      <span className="font-mono font-bold text-slate-800">
                        {Number(p.amount || 0).toLocaleString('fr-MA')} MAD
                      </span>{' '}
                      · {p.months} {tr('mois', 'أشهر')} ({p.plan})
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={pdfDownloadingId === p.id}
                    onClick={() => void handleDownloadInvoice(p)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-teal-300 bg-teal-50 text-teal-900 hover:bg-teal-100 font-bold text-[11px] disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {pdfDownloadingId === p.id
                      ? tr('Génération...', 'جاري التحميل...')
                      : tr('Facture PDF', 'فاتورة PDF')}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

interface IosSubscriptionReadOnlyModalProps {
  isOpen: boolean;
  onClose: () => void;
  syndic: Syndic;
  cabinetPayments: SubscriptionPayment[];
  pdfDownloadingId: string | null;
  onDownloadInvoice: (payment: SubscriptionPayment) => Promise<void>;
}

/** Read-only subscription & PDF invoice viewer used inside the iOS native wrapper (App Store 3.1.1 compliance). */
export const IosSubscriptionReadOnlyModal: React.FC<IosSubscriptionReadOnlyModalProps> = ({
  isOpen,
  onClose,
  syndic,
  cabinetPayments,
  pdfDownloadingId,
  onDownloadInvoice: handleDownloadInvoice,
}) => {
  const { tr, language } = useI18n();
  const planEntry = PLAN_CATALOG[syndic.subscriptionPlan];
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      title={tr(
        'Mon Abonnement Cabinet Syndic',
        'اشتراك مكتب السنديك',
      )}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {tr('Fermer', 'إغلاق')}
        </Button>
      }
    >
      <div className="space-y-5">
        <div className="p-4 rounded-xl bg-teal-50 border border-teal-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-teal-950">{syndic.name}</span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-teal-700 text-white">
              {planEntry
                ? language === 'ar'
                  ? planEntry.nameAr
                  : planEntry.nameFr
                : syndic.subscriptionPlan}
            </span>
          </div>
          <p className="text-xs text-teal-900">
            {tr('Statut :', 'الحالة :')}{' '}
            <strong className="uppercase">{syndic.subscriptionStatus}</strong>
            {syndic.subscriptionExpiry
              ? ` · ${tr('Échéance', 'تاريخ الانتهاء')} : ${new Date(
                  syndic.subscriptionExpiry,
                ).toLocaleDateString(language === 'ar' ? 'ar-MA' : 'fr-MA')}`
              : ''}
          </p>
          <p className="text-xs text-slate-700 pt-1 leading-relaxed">
            {tr(
              'La gestion commerciale et le renouvellement de votre contrat cabinet B2B s’effectuent depuis votre espace administrateur web. Vous pouvez consulter et partager vos factures officielles PDF ci-dessous.',
              'تتم إدارة وتجديد اشتراك المكتب المهني عبر البوابة الإلكترونية على الويب. يمكنكم الاطلاع على فواتيركم الرسمية PDF ومشاركتها أدناه.',
            )}
          </p>
        </div>

        {cabinetPayments.length > 0 ? (
          <div className="space-y-2">
            <h5 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              {tr(
                `Mes Factures & Reçus Officiels (${cabinetPayments.length})`,
                `فواتيري ووصولاتي الرسمية (${cabinetPayments.length})`,
              )}
            </h5>
            <div className="space-y-1.5 max-h-64 overflow-y-auto text-xs">
              {cabinetPayments.map((p) => {
                const badge = getMethodBadgeMeta(p.method, tr);
                return (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-white"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-teal-900">
                          {p.invoiceNumber || p.receiptNumber || p.reference}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${badge.badgeClass}`}>
                          {badge.label}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {new Date(p.createdAt).toLocaleDateString(
                          language === 'ar' ? 'ar-MA' : 'fr-MA',
                        )}{' '}
                        ·{' '}
                        <span className="font-mono font-bold text-slate-800">
                          {Number(p.amount || 0).toLocaleString('fr-MA')} MAD
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={pdfDownloadingId === p.id}
                      onClick={() => void handleDownloadInvoice(p)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded-lg border border-teal-300 bg-teal-50 text-teal-900 hover:bg-teal-100 font-bold text-[11px] disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {pdfDownloadingId === p.id
                        ? tr('Génération...', 'جاري التحميل...')
                        : tr('Facture PDF', 'فاتورة PDF')}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500 text-center py-4">
            {tr('Aucune facture enregistrée pour le moment.', 'لا توجد فواتير مسجلة حالياً.')}
          </p>
        )}
      </div>
    </Modal>
  );
};
