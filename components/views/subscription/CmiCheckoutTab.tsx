import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import Button from '../../common/Button';
import { useI18n } from '../../../hooks/useI18n';
import { createCmiSubscriptionPayment } from '../../../firebase/services';
import type { PublicPlatformBillingConfig, SubscriptionPlan, Syndic } from '../../../types';
import { submitHiddenCmiForm } from './subscriptionPricing';

interface CmiCheckoutTabProps {
  syndic: Syndic;
  billingConfig: PublicPlatformBillingConfig & {
    cmi: NonNullable<PublicPlatformBillingConfig['cmi']>;
  };
  selectedPlan: SubscriptionPlan;
  selectedMonths: number;
  appliedPromoCode?: string;
  totalMad: number;
}

/** Moroccan CMI 3D-Secure card payment tab. */
const CmiCheckoutTab: React.FC<CmiCheckoutTabProps> = ({
  syndic,
  billingConfig,
  selectedPlan,
  selectedMonths,
  appliedPromoCode,
  totalMad,
}) => {
  const { tr, language } = useI18n();
  const [cmiRedirecting, setCmiRedirecting] = useState(false);
  const [cmiError, setCmiError] = useState('');

  const handleStartCmiPayment = async () => {
    setCmiError('');
    setCmiRedirecting(true);
    try {
      const result = await createCmiSubscriptionPayment({
        syndicId: syndic.id,
        plan: selectedPlan,
        months: selectedMonths,
        lang: language === 'ar' ? 'ar' : 'fr',
        ...(appliedPromoCode ? { promoCode: appliedPromoCode } : {}),
      });
      submitHiddenCmiForm(result.gatewayUrl, result.fields);
    } catch (err: unknown) {
      setCmiRedirecting(false);
      setCmiError(
        err instanceof Error
          ? err.message
          : tr(
              'Impossible d’initialiser le paiement sécurisé CMI.',
              'تعذر بدء عملية الدفع عبر CMI.',
            ),
      );
    }
  };

  return (
    <div className="space-y-4">
      {cmiError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"
        >
          {cmiError}
        </div>
      )}
      <div className="p-4 rounded-xl border border-teal-200 bg-gradient-to-br from-teal-50/80 to-white space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-teal-700" />
            <div>
              <div className="text-sm font-bold text-slate-900">
                {tr(
                  'Paiement Sécurisé CMI — Centre Monétique Interbancaire',
                  'الدفع الإلكتروني الآمن عبر CMI المغرب',
                )}
              </div>
              <div className="text-[11px] text-slate-600">
                {tr(
                  'Cartes bancaires marocaines (CMI, Visa, Mastercard) en Dirhams · Activation immédiate après validation 3D Secure.',
                  'البطاقات البنكية المغربية بالدرهم · تفعيل فوري بعد تأكيد 3D Secure.',
                )}
              </div>
            </div>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold font-mono ${
              billingConfig.cmi.env === 'production'
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {billingConfig.cmi.env === 'production'
              ? 'CMI LIVE'
              : 'CMI TEST'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-700">
          <div className="p-2.5 rounded-lg bg-white border border-slate-200">
            <div className="font-bold text-slate-900">
              {tr('Devise officielle', 'العملة الرسمية')}
            </div>
            <div className="font-mono text-teal-800 font-bold">
              {billingConfig.cmi.currencyCode === '504'
                ? 'MAD (504)'
                : billingConfig.cmi.currencyCode === '978'
                  ? 'EUR (978)'
                  : 'USD (840)'}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-white border border-slate-200">
            <div className="font-bold text-slate-900">
              {tr('Signature cryptographique', 'التشفير والحماية')}
            </div>
            <div className="text-slate-600">
              CMI 3DS · SHA-512
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-white border border-slate-200">
            <div className="font-bold text-slate-900">
              {tr('Facture officielle', 'الفاتورة الرسمية')}
            </div>
            <div className="text-slate-600">
              {tr('PDF disponible dès retour', 'PDF متاح فور التأكيد')}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs text-slate-600">
            {tr(
              'Vous serez redirigé vers la page de paiement officielle du CMI puis ramené automatiquement sur SyndicUnion.',
              'سيتم توجيهكم إلى صفحة الدفع الرسمية CMI ثم العودة تلقائياً إلى المنصة.',
            )}
          </div>
          <Button
            type="button"
            disabled={cmiRedirecting}
            onClick={() => void handleStartCmiPayment()}
            className="bg-teal-700 hover:bg-teal-800 text-white font-bold"
          >
            {cmiRedirecting
              ? tr(
                  'Redirection sécurisée vers CMI...',
                  'جاري التحويل إلى CMI...',
                )
              : tr(
                  `Payer ${totalMad.toLocaleString('fr-MA')} MAD via CMI →`,
                  `دفع ${totalMad.toLocaleString('fr-MA')} درهم عبر CMI ←`,
                )}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default CmiCheckoutTab;
