import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Button from '../../common/Button';
import { useI18n } from '../../../hooks/useI18n';
import { recordSubscriptionPayment } from '../../../firebase/services';
import { generateSecureRandomDigits } from '../../../utils/security';
import { PLANS } from '../../../utils/subscriptionPolicy';
import type {
  AdminPlatformBillingConfig,
  SubscriptionPayment,
  SubscriptionPaymentMethod,
  SubscriptionPlan,
  SubscriptionStatus,
  Syndic,
} from '../../../types';

interface AdminCounterPaymentFieldsetProps {
  selectedSyndic: Syndic;
  editPlan: SubscriptionPlan;
  adminBillingConfig?: AdminPlatformBillingConfig;
  onPaymentRecorded: (nextStatus: SubscriptionStatus, nextExpiry?: string) => void;
  onDownloadInvoice: (payment: SubscriptionPayment) => Promise<void>;
}

/** Counter / agency / check / RIB manual subscription collection & extension fieldset inside Manage Cabinet modal. */
const AdminCounterPaymentFieldset: React.FC<AdminCounterPaymentFieldsetProps> = ({
  selectedSyndic,
  editPlan,
  adminBillingConfig,
  onPaymentRecorded,
  onDownloadInvoice: handleDownloadInvoice,
}) => {
  const { tr } = useI18n();
  const queryClient = useQueryClient();

  const [subscriptionMethod, setSubscriptionMethod] =
    useState<SubscriptionPaymentMethod>('cash');
  const [subscriptionReference, setSubscriptionReference] = useState('');
  const [subscriptionMonths, setSubscriptionMonths] = useState(1);
  const [subscriptionPromoCode, setSubscriptionPromoCode] = useState('');
  const [subscriptionAgencyLocation, setSubscriptionAgencyLocation] = useState('');
  const [subscriptionNotes, setSubscriptionNotes] = useState('');
  const [lastRecordedPayment, setLastRecordedPayment] =
    useState<SubscriptionPayment | null>(null);
  const [subscriptionMessage, setSubscriptionMessage] = useState('');
  const [subscriptionError, setSubscriptionError] = useState('');

  const counterEstimatedAmount = useMemo(() => {
    const base = PLANS[editPlan].price * subscriptionMonths;
    const disc = adminBillingConfig?.commercialPolicy?.multiMonthDiscounts;
    const pct =
      subscriptionMonths >= 12
        ? disc?.m12 ?? 0
        : subscriptionMonths >= 6
          ? disc?.m6 ?? 0
          : subscriptionMonths >= 3
            ? disc?.m3 ?? 0
            : 0;
    return {
      base,
      pct,
      afterMulti: Number(((base * (100 - pct)) / 100).toFixed(2)),
    };
  }, [editPlan, subscriptionMonths, adminBillingConfig]);

  const handleGenerateCounterRef = () => {
    const prefix =
      subscriptionMethod === 'check'
        ? 'CHQ'
        : subscriptionMethod === 'virement'
          ? 'VIR'
          : 'ESP';
    setSubscriptionReference(
      `${prefix}-${new Date().getFullYear()}-${generateSecureRandomDigits(6)}`,
    );
  };

  const handleRecordSubscriptionPayment = async () => {
    setSubscriptionError('');
    setSubscriptionMessage('');
    setLastRecordedPayment(null);
    if (selectedSyndic.archivedAt) {
      const msg = tr(
        "Restaurez ce cabinet avant d'enregistrer un paiement.",
        'استعد هذا المكتب قبل تسجيل أي دفع.',
      );
      setSubscriptionError(msg);
      throw new Error(msg);
    }
    const isCashLike = [
      'cash',
      'wafacash',
      'cashplus',
      'baridcash',
      'check',
    ].includes(subscriptionMethod);
    if (!isCashLike && !subscriptionReference.trim()) {
      const msg = tr(
        'La référence bancaire est obligatoire.',
        'المرجع البنكي مطلوب.',
      );
      setSubscriptionError(msg);
      throw new Error(msg);
    }
    if (
      !Number.isInteger(subscriptionMonths) ||
      subscriptionMonths < 1 ||
      subscriptionMonths > 12
    ) {
      const msg = tr(
        'Choisissez entre 1 et 12 mois.',
        'اختر من شهر إلى 12 شهراً.',
      );
      setSubscriptionError(msg);
      throw new Error(msg);
    }
    try {
      const result = await recordSubscriptionPayment({
        syndicId: selectedSyndic.id,
        plan: editPlan,
        months: subscriptionMonths,
        method: subscriptionMethod,
        ...(subscriptionReference.trim()
          ? { reference: subscriptionReference.trim() }
          : {}),
        ...(subscriptionPromoCode.trim()
          ? { promoCode: subscriptionPromoCode.trim().toUpperCase() }
          : {}),
        ...(subscriptionAgencyLocation.trim()
          ? { agencyLocation: subscriptionAgencyLocation.trim() }
          : {}),
        ...(subscriptionNotes.trim()
          ? { notes: subscriptionNotes.trim() }
          : {}),
      });
      const nextExpiry =
        result.subscriptionExpiry || selectedSyndic.subscriptionExpiry;
      const nextStatus: SubscriptionStatus =
        result.subscriptionStatus || 'active';

      onPaymentRecorded(nextStatus, nextExpiry);
      setLastRecordedPayment(result);
      setSubscriptionReference('');
      setSubscriptionPromoCode('');
      setSubscriptionAgencyLocation('');
      setSubscriptionNotes('');
      setSubscriptionMessage(
        tr(
          `Abonnement prolongé et paiement enregistré (${result.invoiceNumber || result.reference}).`,
          `تم تمديد الاشتراك وتسجيل الدفع (${result.invoiceNumber || result.reference}).`,
        ),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['syndics'] }),
        queryClient.invalidateQueries({ queryKey: ['subscriptionPayments'] }),
      ]);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : tr("L'enregistrement du paiement a échoué.", 'فشل تسجيل الدفع.');
      setSubscriptionError(msg);
      throw err;
    }
  };

  return (
    <fieldset className="border border-teal-200 bg-teal-50/40 rounded-xl p-3.5 space-y-2.5">
      <legend className="px-1.5 font-bold text-teal-900">
        {tr(
          'Encaisser l’abonnement (Espèces / Agence / Chèque / Virement) & prolonger',
          'تسجيل دفع اشتراك المنصة (نقداً / وكالة / شيك / تحويل) وتمديده',
        )}
      </legend>
      <div className="flex flex-wrap items-center gap-1.5">
        {[1, 3, 6, 12].map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setSubscriptionMonths(m)}
            className={`px-2.5 py-1 rounded-md text-xs font-bold border transition-colors ${
              subscriptionMonths === m
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {m} {tr('mois', 'أشهر')}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="font-bold text-slate-700">
            {tr('Mode d’encaissement', 'طريقة التحصيل')}
          </span>
          <select
            value={subscriptionMethod}
            onChange={(e) =>
              setSubscriptionMethod(
                e.target.value as SubscriptionPaymentMethod,
              )
            }
            className="mt-1 border border-slate-300 rounded-lg p-2 w-full bg-white font-semibold"
          >
            <option value="cash">{tr('Espèces (Guichet / Bureau)', 'نقداً (الشباك)')}</option>
            <option value="wafacash">Wafacash</option>
            <option value="cashplus">Cash Plus</option>
            <option value="baridcash">Barid Cash</option>
            <option value="check">{tr('Chèque bancaire', 'شيك بنكي')}</option>
            <option value="virement">{tr('Virement bancaire RIB', 'تحويل بنكي')}</option>
            <option value="manual">{tr('Manuel', 'يدوي')}</option>
          </select>
        </label>
        <label className="block">
          <span className="font-bold text-slate-700">
            {tr('Nombre de mois', 'عدد الأشهر')}
          </span>
          <input
            className="mt-1 border border-slate-300 rounded-lg p-2 w-full bg-white font-mono"
            type="number"
            min={1}
            max={12}
            value={subscriptionMonths}
            onChange={(e) =>
              setSubscriptionMonths(
                Math.min(12, Math.max(1, Number(e.target.value) || 1)),
              )
            }
          />
        </label>
        <label className="block">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-slate-700">
              {tr('Référence / N° reçu', 'المرجع / رقم الوصل')}
            </span>
            <button
              type="button"
              onClick={handleGenerateCounterRef}
              className="text-[11px] font-bold text-teal-700 hover:underline"
            >
              {tr('Auto-générer', 'توليد تلقائي')}
            </button>
          </div>
          <input
            className="mt-1 border border-slate-300 rounded-lg p-2 w-full bg-white font-mono"
            placeholder={
              ['cash', 'wafacash', 'cashplus', 'baridcash', 'check'].includes(
                subscriptionMethod,
              )
                ? tr('Auto (ESP-...) si laissé vide', 'تلقائي إذا ترك فارغاً')
                : 'Ex: VIR-2026-001'
            }
            value={subscriptionReference}
            onChange={(e) => setSubscriptionReference(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="font-bold text-slate-700">
            {tr('Code promo (optionnel)', 'رمز ترويجي (اختياري)')}
          </span>
          <input
            className="mt-1 border border-slate-300 rounded-lg p-2 w-full bg-white font-mono uppercase"
            placeholder="Ex: MAROC10"
            value={subscriptionPromoCode}
            onChange={(e) =>
              setSubscriptionPromoCode(e.target.value.toUpperCase())
            }
          />
        </label>
        <label className="block">
          <span className="font-bold text-slate-700">
            {tr('Agence / Guichet (optionnel)', 'الوكالة / المكتب (اختياري)')}
          </span>
          <input
            className="mt-1 border border-slate-300 rounded-lg p-2 w-full bg-white"
            placeholder="Ex: Guichet Casablanca / Agence Maarif"
            value={subscriptionAgencyLocation}
            onChange={(e) =>
              setSubscriptionAgencyLocation(e.target.value)
            }
          />
        </label>
        <label className="block">
          <span className="font-bold text-slate-700">
            {tr('Observation / Caissier (optionnel)', 'ملاحظات (اختياري)')}
          </span>
          <input
            className="mt-1 border border-slate-300 rounded-lg p-2 w-full bg-white"
            placeholder={tr('Ex: Reçu signé en agence', 'مثال: وصل موقع')}
            value={subscriptionNotes}
            onChange={(e) => setSubscriptionNotes(e.target.value)}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="font-mono font-bold text-sm text-teal-900">
          {tr('Montant estimé :', 'المبلغ المقدر:')}{' '}
          {counterEstimatedAmount.afterMulti.toLocaleString('fr-MA')} MAD
          {counterEstimatedAmount.pct > 0 && (
            <span className="ms-1.5 text-[11px] font-sans text-emerald-700">
              (-{counterEstimatedAmount.pct}% multi-mois)
            </span>
          )}
          {subscriptionPromoCode.trim() && (
            <span className="ms-1.5 text-[11px] font-sans text-teal-700">
              + promo {subscriptionPromoCode.trim()}
            </span>
          )}
        </div>
        <Button
          disabled={Boolean(selectedSyndic.archivedAt)}
          onClick={handleRecordSubscriptionPayment}
          className="bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs"
        >
          {tr('Encaisser & Prolonger', 'تحصيل وتمديد')}
        </Button>
      </div>
      {subscriptionError && (
        <p
          role="alert"
          className="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2 font-semibold"
        >
          {subscriptionError}
        </p>
      )}
      {subscriptionMessage && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2 font-semibold"
        >
          <span>{subscriptionMessage}</span>
          {lastRecordedPayment && (
            <button
              type="button"
              onClick={() => void handleDownloadInvoice(lastRecordedPayment)}
              className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px]"
            >
              {tr('Télécharger Reçu / Facture PDF', 'تحميل الوصل / الفاتورة PDF')}
            </button>
          )}
        </div>
      )}
    </fieldset>
  );
};

export default AdminCounterPaymentFieldset;
