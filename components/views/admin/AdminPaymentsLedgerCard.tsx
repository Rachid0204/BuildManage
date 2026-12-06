import React from 'react';
import Card from '../../common/Card';
import { useI18n } from '../../../hooks/useI18n';
import { getMethodBadgeMeta } from './adminBillingHelpers';
import type { SubscriptionPayment, Syndic } from '../../../types';

interface AdminPaymentsLedgerCardProps {
  filteredPayments: SubscriptionPayment[];
  syndicMap: Map<string, Syndic>;
  paymentMethodFilter: string;
  paymentSearch: string;
  includeVoidedPayments: boolean;
  onChangeMethodFilter: (v: string) => void;
  onChangeSearch: (v: string) => void;
  onChangeIncludeVoided: (v: boolean) => void;
  onExportCsv: () => void;
  onDownloadInvoice: (payment: SubscriptionPayment) => Promise<void>;
  onPreviewProof: (proofUrl: string) => Promise<void>;
  onOpenManage: (syndic: Syndic) => void;
  onOpenVoid: (payment: SubscriptionPayment) => void;
}

/** SaaS subscription payments & invoices ledger with filters, CSV export, mobile cards, and desktop table. */
const AdminPaymentsLedgerCard: React.FC<AdminPaymentsLedgerCardProps> = ({
  filteredPayments,
  syndicMap,
  paymentMethodFilter,
  paymentSearch,
  includeVoidedPayments,
  onChangeMethodFilter: setPaymentMethodFilter,
  onChangeSearch: setPaymentSearch,
  onChangeIncludeVoided: setIncludeVoidedPayments,
  onExportCsv: handleExportPaymentsCsv,
  onDownloadInvoice: handleDownloadInvoice,
  onPreviewProof: handlePreviewProof,
  onOpenManage: handleOpenManage,
  onOpenVoid,
}) => {
  const { tr, language } = useI18n();

  return (
    <Card className="p-5 border border-slate-200 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {tr(
              'Journal des paiements & factures SaaS',
              'سجل مدفوعات وفواتير الاشتراكات',
            )}{' '}
            ({filteredPayments.length})
          </h2>
          <p className="text-xs text-slate-500">
            {tr(
              'CMI Maroc, PayPal, Carte, Virement RIB, Espèces / Agences Cash & Chèque — Factures PDF officielles.',
              'CMI المغرب، PayPal، تحويل بنكي، نقداً ووكالات وشيك مع فواتير PDF رسمية.',
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={paymentMethodFilter}
            onChange={(e) => setPaymentMethodFilter(e.target.value)}
            className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
          >
            <option value="all">{tr('Tous modes', 'كل الطرق')}</option>
            <option value="cmi">CMI Maroc (3DS)</option>
            <option value="paypal">PayPal</option>
            <option value="card">{tr('Carte (PayPal)', 'بطاقة (PayPal)')}</option>
            <option value="virement">{tr('Virement RIB', 'تحويل بنكي')}</option>
            <option value="cash_all">{tr('Espèces / Agences / Chèque', 'نقداً / وكالات / شيك')}</option>
            <option value="manual">{tr('Manuel', 'يدوي')}</option>
          </select>
          <input
            type="search"
            value={paymentSearch}
            onChange={(e) => setPaymentSearch(e.target.value)}
            placeholder={tr(
              'Rechercher cabinet, FAC, réf...',
              'بحث بالمكتب أو الفاتورة...',
            )}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white w-52"
          />
          <label className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
            <input
              type="checkbox"
              checked={includeVoidedPayments}
              onChange={(e) =>
                setIncludeVoidedPayments(e.target.checked)
              }
            />
            <span>{tr('Inclure annulés', 'إظهار الملغاة')}</span>
          </label>
          <button
            type="button"
            onClick={handleExportPaymentsCsv}
            className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold"
          >
            {tr('Exporter CSV', 'تصدير CSV')}
          </button>
        </div>
      </div>

      {/* Mobile Cards (< md) */}
      <div className="md:hidden divide-y divide-slate-200 bg-white">
        {filteredPayments.map((p) => {
          const cab = syndicMap.get(p.syndicId);
          const cabName = p.syndicName || cab?.name || p.syndicId;
          const methodBadge = getMethodBadgeMeta(p.method, tr);
          return (
            <div
              key={`pay-card-${p.id}`}
              className={`p-4 space-y-2.5 ${p.voidedAt ? 'bg-slate-50/70 opacity-75' : ''}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-slate-900 truncate">
                    {cabName}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {p.createdAt
                      ? new Date(p.createdAt).toLocaleDateString(
                          language === 'ar' ? 'ar-MA' : 'fr-MA',
                        )
                      : '—'}
                    {p.invoiceNumber ? ` · ${p.invoiceNumber}` : ''}
                  </div>
                </div>
                <div className="text-end shrink-0">
                  <div className="font-mono font-bold text-sm text-slate-900">
                    {Number(p.amount || 0).toLocaleString('fr-MA')} MAD
                  </div>
                  {p.voidedAt ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                      {tr('Annulé', 'ملغى')}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                      {tr('Encaissé', 'محصل')}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${methodBadge.badgeClass}`}
                >
                  {methodBadge.label}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 capitalize font-semibold text-[11px]">
                  {p.plan} · {p.months} {tr('mois', 'أشهر')}
                </span>
                {p.reference && (
                  <span className="font-mono text-[11px] text-slate-500 truncate max-w-[180px]">
                    {p.reference}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleDownloadInvoice(p)}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-teal-300 bg-teal-50/60 text-teal-900 hover:bg-teal-100 font-bold text-xs"
                >
                  {tr('Facture PDF', 'فاتورة PDF')}
                </button>
                {p.proofUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      void handlePreviewProof(p.proofUrl as string)
                    }
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 text-teal-700 hover:bg-slate-50 font-semibold text-xs"
                  >
                    {tr('Justificatif', 'الوصل')}
                  </button>
                )}
                {cab && (
                  <button
                    type="button"
                    onClick={() => handleOpenManage(cab)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold text-xs"
                  >
                    {tr('Cabinet', 'المكتب')}
                  </button>
                )}
                {!p.voidedAt && (
                  <button
                    type="button"
                    onClick={() => onOpenVoid(p)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold text-xs"
                  >
                    {tr('Annuler', 'إلغاء')}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="hidden md:block overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-xs sm:text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-4 py-3 text-start font-bold text-slate-500 uppercase text-xs">
                {tr('Date / N°', 'التاريخ / الرقم')}
              </th>
              <th className="px-4 py-3 text-start font-bold text-slate-500 uppercase text-xs">
                {tr('Cabinet', 'المكتب')}
              </th>
              <th className="px-4 py-3 text-start font-bold text-slate-500 uppercase text-xs">
                {tr('Forfait / Durée', 'الباقة / المدة')}
              </th>
              <th className="px-4 py-3 text-start font-bold text-slate-500 uppercase text-xs">
                {tr('Mode', 'طريقة الدفع')}
              </th>
              <th className="px-4 py-3 text-start font-bold text-slate-500 uppercase text-xs">
                {tr('Référence', 'المرجع')}
              </th>
              <th className="px-4 py-3 text-end font-bold text-slate-500 uppercase text-xs">
                {tr('Montant', 'المبلغ')}
              </th>
              <th className="px-4 py-3 text-start font-bold text-slate-500 uppercase text-xs">
                {tr('Statut', 'الحالة')}
              </th>
              <th className="px-4 py-3 text-end font-bold text-slate-500 uppercase text-xs">
                {tr('Actions', 'إجراءات')}
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-slate-100">
            {filteredPayments.map((p) => {
              const cab = syndicMap.get(p.syndicId);
              const cabName = p.syndicName || cab?.name || p.syndicId;
              const cabEmail = p.syndicEmail || cab?.email || '';
              const methodBadge = getMethodBadgeMeta(p.method, tr);
              return (
                <tr
                  key={p.id}
                  className={
                    p.voidedAt ? 'bg-slate-50/70 opacity-75' : ''
                  }
                >
                  <td className="px-4 py-3 whitespace-nowrap font-mono text-xs text-slate-600">
                    <div>
                      {p.createdAt
                        ? new Date(p.createdAt).toLocaleDateString(
                            language === 'ar' ? 'ar-MA' : 'fr-MA',
                          )
                        : '—'}
                    </div>
                    {p.invoiceNumber && (
                      <div className="text-[11px] font-bold text-teal-800">
                        {p.invoiceNumber}
                      </div>
                    )}
                    {p.receiptNumber && (
                      <div className="text-[10px] text-amber-800">
                        {p.receiptNumber}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="font-bold text-slate-900">
                      {cabName}
                    </div>
                    {cabEmail && (
                      <div className="text-[11px] text-slate-500">
                        {cabEmail}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className="capitalize font-semibold text-slate-800">
                      {p.plan}
                    </span>
                    <span className="ms-1.5 text-xs text-slate-500">
                      · {p.months} {tr('mois', 'أشهر')}
                    </span>
                    {p.promoCode && (
                      <div className="text-[10px] font-mono text-teal-700 font-bold">
                        Promo: {p.promoCode}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold ${methodBadge.badgeClass}`}
                    >
                      {methodBadge.label}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap font-mono text-xs text-slate-700">
                    <div>{p.reference}</div>
                    {p.proofUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          void handlePreviewProof(p.proofUrl as string)
                        }
                        className="text-[11px] font-sans font-semibold text-teal-700 hover:underline mt-0.5"
                      >
                        {tr('Voir justificatif', 'عرض الوصل')}
                      </button>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-end font-mono font-bold text-slate-900">
                    <div>
                      {Number(p.amount || 0).toLocaleString('fr-MA')} MAD
                    </div>
                    {p.discountMad && p.discountMad > 0 ? (
                      <div className="text-[10px] font-normal text-emerald-700">
                        -{p.discountMad.toLocaleString('fr-MA')} MAD
                      </div>
                    ) : null}
                    {p.currency &&
                      p.currency !== 'MAD' &&
                      p.chargedAmount !== undefined && (
                        <div className="text-[11px] font-normal text-slate-500">
                          ({p.chargedAmount} {p.currency})
                        </div>
                      )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {p.voidedAt ? (
                      <div>
                        <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800">
                          {tr('Annulé', 'ملغى')}
                        </span>
                        {p.voidReason && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {p.voidReason}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                        {tr('Encaissé', 'محصل')}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-end">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleDownloadInvoice(p)}
                        className="px-2.5 py-1 rounded border border-teal-300 bg-teal-50/60 text-teal-900 hover:bg-teal-100 font-semibold text-xs"
                      >
                        {tr('Facture PDF', 'فاتورة PDF')}
                      </button>
                      {cab && (
                        <button
                          type="button"
                          onClick={() => handleOpenManage(cab)}
                          className="px-2.5 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold text-xs"
                        >
                          {tr('Cabinet', 'المكتب')}
                        </button>
                      )}
                      {!p.voidedAt && (
                        <button
                          type="button"
                          onClick={() => onOpenVoid(p)}
                          className="px-2.5 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold text-xs"
                        >
                          {tr('Annuler', 'إلغاء')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {filteredPayments.length === 0 && (
        <div className="py-10 text-center text-xs text-slate-500 border-t border-slate-100">
          {tr(
            'Aucun paiement d’abonnement enregistré pour ces critères.',
            'لا توجد مدفوعات اشتراك مسجلة بهذه المعايير.',
          )}
        </div>
      )}
    </Card>
  );
};

export default AdminPaymentsLedgerCard;
