import React, { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileUp } from 'lucide-react';
import Button from '../../common/Button';
import { useI18n } from '../../../hooks/useI18n';
import {
  submitSubscriptionBankTransfer,
  uploadSubscriptionProof,
} from '../../../firebase/services';
import { getCashChannelLabel } from '../admin/adminBillingHelpers';
import type { CashChannel, PublicPlatformBillingConfig, SubscriptionPlan, Syndic } from '../../../types';

interface CashPaymentTabProps {
  syndic: Syndic;
  billingConfig: PublicPlatformBillingConfig & { cashPayment: NonNullable<PublicPlatformBillingConfig['cashPayment']> };
  selectedPlan: SubscriptionPlan;
  selectedMonths: number;
  appliedPromoCode?: string;
  totalMad: number;
  motifSuggestion: string;
  refetchRequests: () => Promise<unknown>;
}

/** Moroccan hybrid Cash / Wafacash / Cash Plus / Check payment tab. */
const CashPaymentTab: React.FC<CashPaymentTabProps> = ({
  syndic,
  billingConfig,
  selectedPlan,
  selectedMonths,
  appliedPromoCode,
  totalMad,
  motifSuggestion,
  refetchRequests,
}) => {
  const { tr, language } = useI18n();
  const queryClient = useQueryClient();
  const [copiedField, setCopiedField] = useState<'rib' | 'motif' | 'whatsapp' | null>(null);
  const [cashChannel, setCashChannel] = useState<CashChannel>('wafacash');
  const [cashRef, setCashRef] = useState('');
  const [cashAgencyLocation, setCashAgencyLocation] = useState('');
  const [cashDate, setCashDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [cashNotes, setCashNotes] = useState('');
  const [cashProofUrl, setCashProofUrl] = useState('');
  const [cashProofName, setCashProofName] = useState('');
  const [uploadingCashProof, setUploadingCashProof] = useState(false);
  const [submittingCash, setSubmittingCash] = useState(false);
  const [cashMessage, setCashMessage] = useState('');
  const [cashError, setCashError] = useState('');

  useEffect(() => {
    const accepted = billingConfig?.cashPayment?.acceptedChannels;
    if (accepted && accepted.length > 0 && !accepted.includes(cashChannel)) {
      setCashChannel(accepted[0]);
    }
  }, [billingConfig?.cashPayment?.acceptedChannels, cashChannel]);

  const handleCopy = async (
    value: string,
    field: 'rib' | 'motif' | 'whatsapp',
  ) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const handleUploadCashProof = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCashError('');
    setUploadingCashProof(true);
    try {
      const uploaded = await uploadSubscriptionProof(syndic.id, file);
      setCashProofUrl(uploaded.url);
      setCashProofName(file.name);
    } catch (err) {
      setCashError(
        err instanceof Error
          ? err.message
          : tr('Impossible de téléverser le justificatif.', 'تعذر رفع الوصل.'),
      );
    } finally {
      setUploadingCashProof(false);
    }
  };

  const cashMaxAmount = billingConfig?.cashPayment?.maxCashAmountMad ?? 5000;
  const isCashOverCgiCap =
    cashChannel !== 'check' && cashMaxAmount > 0 && totalMad > cashMaxAmount;

  const handleSubmitCashRequest = async () => {
    setCashError('');
    setCashMessage('');
    if (isCashOverCgiCap) {
      setCashError(
        tr(
          `Ce montant (${totalMad.toLocaleString('fr-MA')} MAD) dépasse le plafond espèces autorisé (${cashMaxAmount.toLocaleString('fr-MA')} MAD). Choisissez Chèque, Virement ou CMI.`,
          `هذا المبلغ (${totalMad.toLocaleString('fr-MA')} درهم) يتجاوز السقف النقدي المسموح (${cashMaxAmount.toLocaleString('fr-MA')} درهم). اختر الشيك أو التحويل أو CMI.`,
        ),
      );
      return;
    }
    if (cashRef.trim().length < 3) {
      setCashError(
        tr(
          'Saisissez le code de transfert, numéro de reçu ou numéro de chèque (min. 3 caractères).',
          'أدخل رمز التحويل أو رقم الوصل أو الشيك (3 أحرف على الأقل).',
        ),
      );
      return;
    }
    if (billingConfig?.cashPayment?.requireProofUpload && !cashProofUrl) {
      setCashError(
        tr(
          'Veuillez joindre la photo ou le scan du reçu d’agence / chèque.',
          'يرجى إرفاق صورة أو نسخة من وصل الوكالة أو الشيك.',
        ),
      );
      return;
    }
    setSubmittingCash(true);
    try {
      await submitSubscriptionBankTransfer({
        syndicId: syndic.id,
        plan: selectedPlan,
        months: selectedMonths,
        requestType: cashChannel === 'check' ? 'check' : 'cash',
        cashChannel,
        agencyLocation: cashAgencyLocation.trim() || undefined,
        transferReference: cashRef.trim(),
        bankName: getCashChannelLabel(cashChannel, tr),
        transferDate: cashDate,
        ...(appliedPromoCode ? { promoCode: appliedPromoCode } : {}),
        proofUrl: cashProofUrl || undefined,
        notes: cashNotes.trim() || undefined,
      });
      setCashMessage(
        tr(
          'Déclaration de versement enregistrée ! Votre abonnement sera activé dès validation du reçu par notre service comptable.',
          'تم إرسال تصريح الأداء بنجاح! سيتم تفعيل اشتراككم فور التحقق من الوصل.',
        ),
      );
      setCashRef('');
      setCashAgencyLocation('');
      setCashNotes('');
      setCashProofUrl('');
      setCashProofName('');
      await Promise.all([
        refetchRequests(),
        queryClient.invalidateQueries({ queryKey: ['syndics'] }),
      ]);
    } catch (err) {
      setCashError(
        err instanceof Error
          ? err.message
          : tr('Envoi impossible.', 'تعذر إرسال الطلب.'),
      );
    } finally {
      setSubmittingCash(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-3 text-xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
              {tr(
                'Bénéficiaire du versement',
                'المستفيد من التحويل النقدي',
              )}
            </div>
            <div className="text-sm font-bold text-slate-900">
              {billingConfig.cashPayment.beneficiaryName}
            </div>
          </div>
          {cashMaxAmount > 0 && (
            <span className="px-2 py-1 rounded bg-white border border-amber-300 font-mono text-[11px] font-bold text-amber-900">
              {tr(
                `Plafond espèces : ${cashMaxAmount.toLocaleString('fr-MA')} MAD`,
                `السقف النقدي: ${cashMaxAmount.toLocaleString('fr-MA')} درهم`,
              )}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-700">
          {billingConfig.cashPayment.officeAddress && (
            <div className="p-2 rounded-lg bg-white/80 border border-amber-200/70">
              <span className="font-bold text-slate-900">
                {tr('Adresse guichet :', 'عنوان المكتب:')}{' '}
              </span>
              {billingConfig.cashPayment.officeAddress}
            </div>
          )}
          {billingConfig.cashPayment.officeHours && (
            <div className="p-2 rounded-lg bg-white/80 border border-amber-200/70">
              <span className="font-bold text-slate-900">
                {tr('Horaires :', 'أوقات العمل:')}{' '}
              </span>
              {billingConfig.cashPayment.officeHours}
            </div>
          )}
          {billingConfig.cashPayment.contactPhone && (
            <div className="p-2 rounded-lg bg-white/80 border border-amber-200/70 font-mono">
              <span className="font-sans font-bold text-slate-900">
                {tr('Téléphone :', 'الهاتف:')}{' '}
              </span>
              {billingConfig.cashPayment.contactPhone}
            </div>
          )}
          {billingConfig.cashPayment.whatsapp && (
            <div className="p-2 rounded-lg bg-white/80 border border-amber-200/70 flex items-center justify-between gap-2">
              <span className="font-mono">
                <span className="font-sans font-bold text-slate-900">
                  WhatsApp :{' '}
                </span>
                {billingConfig.cashPayment.whatsapp}
              </span>
              <button
                type="button"
                onClick={() =>
                  void handleCopy(
                    billingConfig.cashPayment!.whatsapp,
                    'whatsapp',
                  )
                }
                className="text-[11px] font-bold text-teal-800 hover:underline"
              >
                {copiedField === 'whatsapp'
                  ? tr('Copié', 'تم النسخ')
                  : tr('Copier', 'نسخ')}
              </button>
            </div>
          )}
        </div>

        <p className="text-slate-700 leading-relaxed">
          {language === 'ar'
            ? billingConfig.cashPayment.instructionsAr
            : billingConfig.cashPayment.instructionsFr}
        </p>
      </div>

      {isCashOverCgiCap && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"
        >
          {tr(
            `Attention (CGI Maroc) : Le montant (${totalMad.toLocaleString('fr-MA')} MAD) dépasse le plafond espèces de ${cashMaxAmount.toLocaleString('fr-MA')} MAD. Sélectionnez « Chèque bancaire », ou utilisez Virement RIB / CMI.`,
            `تنبيه: المبلغ (${totalMad.toLocaleString('fr-MA')} درهم) يتجاوز السقف النقدي المحدد في ${cashMaxAmount.toLocaleString('fr-MA')} درهم. اختر شيكاً بنكياً أو تحويلاً بنكياً.`,
          )}
        </div>
      )}

      {cashMessage && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold"
        >
          {cashMessage}
        </div>
      )}
      {cashError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"
        >
          {cashError}
        </div>
      )}

      <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3 text-xs">
        <h4 className="font-bold uppercase tracking-wider text-slate-700">
          {tr(
            'Déclarer votre dépôt espèces / agence / chèque',
            'التصريح بالأداء النقدي أو عبر وكالة أو شيك',
          )}
        </h4>

        <div>
          <label className="block font-semibold text-slate-700 mb-1.5">
            {tr('Canal de paiement *', 'قناة الأداء *')}
          </label>
          <div className="flex flex-wrap gap-2">
            {billingConfig.cashPayment.acceptedChannels.map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setCashChannel(ch)}
                className={`px-3 py-1.5 rounded-lg border font-bold transition-colors ${
                  cashChannel === ch
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                {getCashChannelLabel(ch, tr)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {cashChannel === 'check'
                ? tr('N° de chèque *', 'رقم الشيك *')
                : tr('Code transfert / N° reçu *', 'رمز التحويل / رقم الوصل *')}
            </label>
            <input
              type="text"
              value={cashRef}
              onChange={(e) => setCashRef(e.target.value)}
              placeholder={
                cashChannel === 'check'
                  ? 'CHQ-2026-...'
                  : 'WFC-2026-...'
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {tr('Agence / Ville', 'الوكالة / المدينة')}
            </label>
            <input
              type="text"
              value={cashAgencyLocation}
              onChange={(e) => setCashAgencyLocation(e.target.value)}
              placeholder={tr('Ex: Maarif Casablanca', 'مثال: المعاريف الدار البيضاء')}
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {tr('Date de dépôt *', 'تاريخ الإيداع *')}
            </label>
            <input
              type="date"
              value={cashDate}
              onChange={(e) => setCashDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {tr('Reçu d’agence / photo', 'صورة الوصل')}{' '}
              {billingConfig.cashPayment.requireProofUpload ? '*' : ''}
            </label>
            <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer text-slate-700 font-semibold">
              <FileUp className="w-4 h-4 text-teal-700" />
              <span>
                {uploadingCashProof
                  ? tr('Téléversement...', 'جاري الرفع...')
                  : cashProofName
                    ? cashProofName
                    : tr('Joindre le reçu', 'إرفاق الوصل')}
              </span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => void handleUploadCashProof(e)}
                className="hidden"
              />
            </label>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {tr('Note facultative', 'ملاحظة اختيارية')}
            </label>
            <input
              type="text"
              value={cashNotes}
              onChange={(e) => setCashNotes(e.target.value)}
              placeholder={motifSuggestion}
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            type="button"
            onClick={() => void handleSubmitCashRequest()}
            disabled={
              submittingCash || uploadingCashProof || isCashOverCgiCap
            }
          >
            {submittingCash
              ? tr('Envoi en cours...', 'جاري الإرسال...')
              : tr(
                  `Soumettre la déclaration (${totalMad.toLocaleString('fr-MA')} MAD)`,
                  `إرسال التصريح (${totalMad.toLocaleString('fr-MA')} درهم)`,
                )}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default CashPaymentTab;
