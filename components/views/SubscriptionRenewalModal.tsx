import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Banknote, CreditCard, Landmark, ShieldCheck } from 'lucide-react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import { useI18n } from '../../hooks/useI18n';
import {
  getSubscriptionBankTransferRequests,
  getSubscriptionBillingConfig,
  getSubscriptionPayments,
  validateSubscriptionPromoCode,
} from '../../firebase/services';
import type { SubscriptionPricingPreview } from '../../firebase/services';
import { generateSubscriptionInvoicePDF } from '../../services/pdfOnDemand';
import { isIosNativeApp } from '../../utils/nativeBridge';
import type {
  SubscriptionPayment,
  SubscriptionPlan,
  Syndic,
} from '../../types';
import {
  computeLocalEstimatedPricing,
  type PaymentTab,
} from './subscription/subscriptionPricing';
import PlanDurationPromoSelector from './subscription/PlanDurationPromoSelector';
import CmiCheckoutTab from './subscription/CmiCheckoutTab';
import PayPalCheckoutTab from './subscription/PayPalCheckoutTab';
import BankTransferTab from './subscription/BankTransferTab';
import CashPaymentTab from './subscription/CashPaymentTab';
import {
  IosSubscriptionReadOnlyModal,
  SubscriptionHistorySection,
} from './subscription/SubscriptionHistorySection';

const SubscriptionRenewalModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  syndic: Syndic;
}> = ({ isOpen, onClose, syndic }) => {
  const { tr } = useI18n();

  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan>(
    syndic.subscriptionPlan || 'professional',
  );
  const [selectedMonths, setSelectedMonths] = useState<number>(6);
  const [paymentTab, setPaymentTab] = useState<PaymentTab>('cmi');

  // Promo code state
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | undefined>(
    undefined,
  );
  const [appliedPromoDesc, setAppliedPromoDesc] = useState('');
  const [promoPricing, setPromoPricing] =
    useState<SubscriptionPricingPreview | null>(null);
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState('');

  // PDF busy indicator
  const [pdfDownloadingId, setPdfDownloadingId] = useState<string | null>(null);

  const { data: billingConfig, isLoading: loadingConfig } = useQuery({
    queryKey: ['subscriptionBillingConfig'],
    queryFn: getSubscriptionBillingConfig,
    enabled: isOpen,
    staleTime: 30_000,
  });

  const { data: transferRequests = [], refetch: refetchRequests } = useQuery({
    queryKey: ['subscriptionBankRequests', syndic.id],
    queryFn: () => getSubscriptionBankTransferRequests(syndic.id),
    enabled: isOpen,
    staleTime: 10_000,
  });

  const { data: allPayments = [], refetch: refetchPayments } = useQuery({
    queryKey: ['subscriptionPayments'],
    queryFn: getSubscriptionPayments,
    enabled: isOpen,
    staleTime: 10_000,
  });

  const cabinetPayments = useMemo(
    () => allPayments.filter((p) => p.syndicId === syndic.id),
    [allPayments, syndic.id],
  );

  const enabledTabs = useMemo<PaymentTab[]>(() => {
    if (!billingConfig) return [];
    const tabs: PaymentTab[] = [];
    if (billingConfig.cmi?.enabled) tabs.push('cmi');
    if (billingConfig.paypal.enabled) tabs.push('paypal');
    if (billingConfig.bankTransfer.enabled) tabs.push('virement');
    if (billingConfig.cashPayment?.enabled) tabs.push('cash');
    return tabs;
  }, [billingConfig]);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedPlan(syndic.subscriptionPlan || 'professional');
    setPromoError('');
  }, [isOpen, syndic.id, syndic.subscriptionPlan]);

  useEffect(() => {
    if (enabledTabs.length > 0 && !enabledTabs.includes(paymentTab)) {
      setPaymentTab(enabledTabs[0]);
    }
  }, [enabledTabs, paymentTab]);

  // Re-validate applied promo code whenever plan or duration changes
  useEffect(() => {
    if (!isOpen || !appliedPromoCode) return;
    let active = true;
    setPromoLoading(true);
    setPromoError('');
    void validateSubscriptionPromoCode({
      plan: selectedPlan,
      months: selectedMonths,
      promoCode: appliedPromoCode,
    })
      .then((res) => {
        if (!active) return;
        setPromoPricing(res.pricing);
        setAppliedPromoDesc(res.promo?.description || '');
      })
      .catch((err: unknown) => {
        if (!active) return;
        setPromoPricing(null);
        setAppliedPromoCode(undefined);
        setAppliedPromoDesc('');
        setPromoError(
          err instanceof Error
            ? err.message
            : tr(
                'Ce code promo ne s’applique pas à cette formule ou durée.',
                'هذا الرمز الترويجي غير صالح لهذه الباقة أو المدة.',
              ),
        );
      })
      .finally(() => {
        if (active) setPromoLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, appliedPromoCode, selectedPlan, selectedMonths, tr]);

  const localPricing = useMemo(
    () =>
      computeLocalEstimatedPricing(billingConfig, selectedPlan, selectedMonths),
    [billingConfig, selectedPlan, selectedMonths],
  );

  const effectivePricing = promoPricing || localPricing;
  const totalMad = effectivePricing.amountMad;
  const paypalAmount = effectivePricing.paypalAmount;
  const motifSuggestion = `SYNDICUNION-${syndic.id.slice(0, 8).toUpperCase()}`;

  const handleApplyPromo = async () => {
    const clean = promoInput.trim().toUpperCase();
    setPromoError('');
    if (!clean) {
      setAppliedPromoCode(undefined);
      setPromoPricing(null);
      setAppliedPromoDesc('');
      return;
    }
    setPromoLoading(true);
    try {
      const res = await validateSubscriptionPromoCode({
        plan: selectedPlan,
        months: selectedMonths,
        promoCode: clean,
      });
      setAppliedPromoCode(res.promo?.code || clean);
      setAppliedPromoDesc(res.promo?.description || '');
      setPromoPricing(res.pricing);
      setPromoInput(res.promo?.code || clean);
    } catch (err: unknown) {
      setAppliedPromoCode(undefined);
      setPromoPricing(null);
      setAppliedPromoDesc('');
      setPromoError(
        err instanceof Error
          ? err.message
          : tr('Code promo invalide ou expiré.', 'رمز ترويجي غير صالح أو منتهي.'),
      );
    } finally {
      setPromoLoading(false);
    }
  };

  const handleClearPromo = () => {
    setPromoInput('');
    setAppliedPromoCode(undefined);
    setAppliedPromoDesc('');
    setPromoPricing(null);
    setPromoError('');
  };

  const handleDownloadInvoice = async (payment: SubscriptionPayment) => {
    setPdfDownloadingId(payment.id);
    try {
      await generateSubscriptionInvoicePDF(
        payment,
        syndic,
        billingConfig?.issuerProfile,
      );
    } finally {
      setPdfDownloadingId(null);
    }
  };

  const noMethodsConfigured =
    !loadingConfig && billingConfig && enabledTabs.length === 0;


  if (isIosNativeApp()) {
    return (
      <IosSubscriptionReadOnlyModal
        isOpen={isOpen}
        onClose={onClose}
        syndic={syndic}
        cabinetPayments={cabinetPayments}
        pdfDownloadingId={pdfDownloadingId}
        onDownloadInvoice={handleDownloadInvoice}
      />
    );
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-3xl"
      title={tr(
        'Renouveler ou changer votre abonnement SyndicUnion',
        'تجديد أو تغيير اشتراك منصة SyndicUnion',
      )}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {tr('Fermer', 'إغلاق')}
        </Button>
      }
    >
      <div className="space-y-5">
        {/* Step 1: Select Plan, Duration & Promo Code */}
        <PlanDurationPromoSelector
          syndic={syndic}
          billingConfig={billingConfig}
          selectedPlan={selectedPlan}
          selectedMonths={selectedMonths}
          promoInput={promoInput}
          appliedPromoCode={appliedPromoCode}
          appliedPromoDesc={appliedPromoDesc}
          promoLoading={promoLoading}
          promoError={promoError}
          effectivePricing={effectivePricing}
          totalMad={totalMad}
          paypalAmount={paypalAmount}
          onSelectPlan={setSelectedPlan}
          onSelectMonths={setSelectedMonths}
          onChangePromoInput={setPromoInput}
          onApplyPromo={handleApplyPromo}
          onClearPromo={handleClearPromo}
        />

        {/* Step 2: Payment Methods */}
        {loadingConfig ? (
          <div className="py-6 text-center text-xs text-slate-500">
            {tr(
              'Chargement des moyens de paiement...',
              'جاري تحميل طرق الدفع...',
            )}
          </div>
        ) : noMethodsConfigured ? (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
            <div className="font-bold">
              {tr(
                'Paiement en ligne en cours de configuration',
                'الدفع الإلكتروني قيد التهيئة حالياً',
              )}
            </div>
            <p>
              {tr(
                'Aucun moyen de paiement (CMI, PayPal, Virement ou Espèces) n’est encore activé par l’administrateur. Contactez le support SyndicUnion pour activer votre renouvellement.',
                'لم تقم الإدارة بتفعيل بوابات الدفع بعد. تواصلوا مع دعم المنصة لتجديد اشتراككم.',
              )}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
              {billingConfig?.cmi?.enabled && (
                <button
                  type="button"
                  onClick={() => setPaymentTab('cmi')}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${
                    paymentTab === 'cmi'
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  {tr('Carte Marocaine (CMI — MAD)', 'البطاقة المغربية CMI')}
                </button>
              )}
              {billingConfig?.paypal.enabled && (
                <button
                  type="button"
                  onClick={() => setPaymentTab('paypal')}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${
                    paymentTab === 'paypal'
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <CreditCard className="w-4 h-4" />
                  {billingConfig.paypal.checkoutMode === 'expanded'
                    ? tr('PayPal & Carte Intl', 'PayPal وبطاقة دولية')
                    : 'PayPal'}
                </button>
              )}
              {billingConfig?.bankTransfer.enabled && (
                <button
                  type="button"
                  onClick={() => setPaymentTab('virement')}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${
                    paymentTab === 'virement'
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Landmark className="w-4 h-4" />
                  {tr('Virement RIB Maroc', 'تحويل بنكي RIB')}
                </button>
              )}
              {billingConfig?.cashPayment?.enabled && (
                <button
                  type="button"
                  onClick={() => setPaymentTab('cash')}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${
                    paymentTab === 'cash'
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Banknote className="w-4 h-4" />
                  {tr('Espèces / Agences / Chèque', 'نقداً / وكالات / شيك')}
                </button>
              )}
            </div>


            {/* Tab 1: Moroccan CMI 3D-Secure */}
            {paymentTab === 'cmi' && billingConfig?.cmi?.enabled && (
              <CmiCheckoutTab
                syndic={syndic}
                billingConfig={billingConfig as typeof billingConfig & { cmi: NonNullable<typeof billingConfig.cmi> }}
                selectedPlan={selectedPlan}
                selectedMonths={selectedMonths}
                appliedPromoCode={appliedPromoCode}
                totalMad={totalMad}
              />
            )}

            {/* Tab 2: PayPal / International Card */}
            {paymentTab === 'paypal' && billingConfig?.paypal.enabled && (
              <PayPalCheckoutTab
                isOpen={isOpen}
                syndic={syndic}
                billingConfig={billingConfig}
                selectedPlan={selectedPlan}
                selectedMonths={selectedMonths}
                appliedPromoCode={appliedPromoCode}
                paypalAmount={paypalAmount}
                refetchPayments={refetchPayments}
                onDownloadInvoice={handleDownloadInvoice}
              />
            )}

            {/* Tab 3: Moroccan Bank Transfer (RIB) */}
            {paymentTab === 'virement' && billingConfig?.bankTransfer.enabled && (
              <BankTransferTab
                syndic={syndic}
                billingConfig={billingConfig}
                selectedPlan={selectedPlan}
                selectedMonths={selectedMonths}
                appliedPromoCode={appliedPromoCode}
                totalMad={totalMad}
                motifSuggestion={motifSuggestion}
                refetchRequests={refetchRequests}
              />
            )}

            {/* Tab 4: Moroccan Hybrid Cash / Agency / Check */}
            {paymentTab === 'cash' && billingConfig?.cashPayment?.enabled && (
              <CashPaymentTab
                syndic={syndic}
                billingConfig={billingConfig as typeof billingConfig & { cashPayment: NonNullable<typeof billingConfig.cashPayment> }}
                selectedPlan={selectedPlan}
                selectedMonths={selectedMonths}
                appliedPromoCode={appliedPromoCode}
                totalMad={totalMad}
                motifSuggestion={motifSuggestion}
                refetchRequests={refetchRequests}
              />
            )}
          </div>
        )}

        {/* Step 3: Cabinet Pending/Reviewed Requests + Confirmed SaaS Factures / Reçus PDF */}
        <SubscriptionHistorySection
          transferRequests={transferRequests}
          cabinetPayments={cabinetPayments}
          pdfDownloadingId={pdfDownloadingId}
          onDownloadInvoice={handleDownloadInvoice}
        />
      </div>
    </Modal>
  );
};

export default SubscriptionRenewalModal;
