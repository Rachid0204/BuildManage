import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Copy, FileUp } from 'lucide-react';
import Button from '../../common/Button';
import { useI18n } from '../../../hooks/useI18n';
import {
  submitSubscriptionBankTransfer,
  uploadSubscriptionProof,
} from '../../../firebase/services';
import type { PublicPlatformBillingConfig, SubscriptionPlan, Syndic } from '../../../types';
import { MOROCCAN_BANKS } from './subscriptionPricing';

interface BankTransferTabProps {
  syndic: Syndic;
  billingConfig: PublicPlatformBillingConfig;
  selectedPlan: SubscriptionPlan;
  selectedMonths: number;
  appliedPromoCode?: string;
  totalMad: number;
  motifSuggestion: string;
  refetchRequests: () => Promise<unknown>;
}

/** Moroccan RIB wire transfer instructions + proof declaration tab. */
const BankTransferTab: React.FC<BankTransferTabProps> = ({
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
  const [transferBank, setTransferBank] = useState(MOROCCAN_BANKS[0]);
  const [transferRef, setTransferRef] = useState('');
  const [transferDate, setTransferDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [transferNotes, setTransferNotes] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [proofName, setProofName] = useState('');
  const [uploadingProof, setUploadingProof] = useState(false);
  const [submittingBank, setSubmittingBank] = useState(false);
  const [bankMessage, setBankMessage] = useState('');
  const [bankError, setBankError] = useState('');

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

  const handleUploadBankProof = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBankError('');
    setUploadingProof(true);
    try {
      const uploaded = await uploadSubscriptionProof(syndic.id, file);
      setProofUrl(uploaded.url);
      setProofName(file.name);
    } catch (err) {
      setBankError(
        err instanceof Error
          ? err.message
          : tr('Impossible de téléverser le justificatif.', 'تعذر رفع الوصل.'),
      );
    } finally {
      setUploadingProof(false);
    }
  };

  const handleSubmitBankTransfer = async () => {
    setBankError('');
    setBankMessage('');
    if (transferRef.trim().length < 3) {
      setBankError(
        tr(
          'Saisissez la référence du virement (min. 3 caractères).',
          'أدخل مرجع التحويل (3 أحرف على الأقل).',
        ),
      );
      return;
    }
    setSubmittingBank(true);
    try {
      await submitSubscriptionBankTransfer({
        syndicId: syndic.id,
        plan: selectedPlan,
        months: selectedMonths,
        requestType: 'virement',
        transferReference: transferRef.trim(),
        bankName: transferBank.trim(),
        transferDate,
        ...(appliedPromoCode ? { promoCode: appliedPromoCode } : {}),
        proofUrl: proofUrl || undefined,
        notes: transferNotes.trim() || undefined,
      });
      setBankMessage(
        tr(
          'Demande de virement enregistrée ! L’administration validera votre abonnement dès vérification du reçu.',
          'تم إرسال طلب التحويل بنجاح! ستفعل الإدارة اشتراككم فور التحقق من الوصل.',
        ),
      );
      setTransferRef('');
      setTransferNotes('');
      setProofUrl('');
      setProofName('');
      await Promise.all([
        refetchRequests(),
        queryClient.invalidateQueries({ queryKey: ['syndics'] }),
      ]);
    } catch (err) {
      setBankError(
        err instanceof Error
          ? err.message
          : tr('Envoi impossible.', 'تعذر إرسال الطلب.'),
      );
    } finally {
      setSubmittingBank(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-teal-800">
              {billingConfig.bankTransfer.bankName}
            </div>
            <div className="text-sm font-bold text-slate-900">
              {billingConfig.bankTransfer.accountHolder}
            </div>
          </div>
          {billingConfig.bankTransfer.ice && (
            <span className="text-[11px] font-mono text-slate-600 bg-white border border-slate-200 px-2 py-1 rounded">
              ICE: {billingConfig.bankTransfer.ice}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-white border border-slate-200 rounded-lg">
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-400">
              RIB (24 chiffres)
            </div>
            <div className="font-mono text-sm font-bold text-slate-900">
              {billingConfig.bankTransfer.rib}
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              void handleCopy(
                billingConfig.bankTransfer.rib.replace(/\s+/g, ''),
                'rib',
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
          >
            {copiedField === 'rib' ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copiedField === 'rib'
              ? tr('Copié', 'تم النسخ')
              : tr('Copier RIB', 'نسخ RIB')}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="flex flex-wrap gap-3 font-mono text-[11px]">
            {billingConfig.bankTransfer.iban && (
              <span>IBAN: {billingConfig.bankTransfer.iban}</span>
            )}
            {billingConfig.bankTransfer.swift && (
              <span>SWIFT: {billingConfig.bankTransfer.swift}</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleCopy(motifSuggestion, 'motif')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-teal-50 border border-teal-200 text-teal-800 font-mono text-[11px] font-bold hover:bg-teal-100"
          >
            {copiedField === 'motif' ? (
              <Check className="w-3 h-3" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            {tr('Motif :', 'المرجع:')} {motifSuggestion}
          </button>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          {language === 'ar'
            ? billingConfig.bankTransfer.instructionsAr
            : billingConfig.bankTransfer.instructionsFr}
        </p>
      </div>

      {bankMessage && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold"
        >
          {bankMessage}
        </div>
      )}
      {bankError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"
        >
          {bankError}
        </div>
      )}

      <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
          {tr(
            'Déclarer votre virement effectué',
            'التصريح بالتحويل البنكي المنجز',
          )}
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {tr('Votre banque *', 'البنك المرسل *')}
            </label>
            <input
              type="text"
              list="ma-banks-list"
              value={transferBank}
              onChange={(e) => setTransferBank(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
            <datalist id="ma-banks-list">
              {MOROCCAN_BANKS.map((bank) => (
                <option key={bank} value={bank} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {tr('Référence virement *', 'مرجع التحويل *')}
            </label>
            <input
              type="text"
              value={transferRef}
              onChange={(e) => setTransferRef(e.target.value)}
              placeholder="VIR-2026-..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {tr('Date d’exécution *', 'تاريخ التحويل *')}
            </label>
            <input
              type="date"
              value={transferDate}
              onChange={(e) => setTransferDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs items-start">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {tr(
                'Reçu bancaire (PDF, PNG, JPG — max 5 Mo)',
                'إيصال التحويل (PDF أو صورة — 5 ميجا كحد أقصى)',
              )}
            </label>
            <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer text-slate-700 font-semibold">
              <FileUp className="w-4 h-4 text-teal-700" />
              <span>
                {uploadingProof
                  ? tr('Téléversement...', 'جاري الرفع...')
                  : proofName
                    ? proofName
                    : tr('Joindre un justificatif', 'إرفاق الإيصال')}
              </span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => void handleUploadBankProof(e)}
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
              value={transferNotes}
              onChange={(e) => setTransferNotes(e.target.value)}
              placeholder={motifSuggestion}
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            type="button"
            onClick={() => void handleSubmitBankTransfer()}
            disabled={submittingBank || uploadingProof}
          >
            {submittingBank
              ? tr('Envoi en cours...', 'جاري الإرسال...')
              : tr(
                  `Envoyer le justificatif (${totalMad.toLocaleString('fr-MA')} MAD)`,
                  `إرسال إثبات الدفع (${totalMad.toLocaleString('fr-MA')} درهم)`,
                )}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default BankTransferTab;
