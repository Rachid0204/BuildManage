import React, { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CreditCard, Download, ShieldCheck, Sparkles } from 'lucide-react';
import Button from '../../common/Button';
import { useI18n } from '../../../hooks/useI18n';
import {
  capturePayPalSubscriptionOrder,
  createPayPalSubscriptionOrder,
} from '../../../firebase/services';
import { isIosNativeApp } from '../../../utils/nativeBridge';
import type { PublicPlatformBillingConfig, SubscriptionPayment, SubscriptionPlan, Syndic } from '../../../types';
import {
  loadPayPalSdk,
  type PayPalButtonsInstance,
  type PayPalCardFieldsInstance,
  type PayPalFieldInstance,
} from './subscriptionPricing';

interface PayPalCheckoutTabProps {
  isOpen: boolean;
  syndic: Syndic;
  billingConfig: PublicPlatformBillingConfig;
  selectedPlan: SubscriptionPlan;
  selectedMonths: number;
  appliedPromoCode?: string;
  paypalAmount: number;
  refetchPayments: () => Promise<unknown>;
  onDownloadInvoice: (payment: SubscriptionPayment) => Promise<void>;
}

/** PayPal buttons + expanded 3D-Secure International CardFields checkout tab. */
const PayPalCheckoutTab: React.FC<PayPalCheckoutTabProps> = ({
  isOpen,
  syndic,
  billingConfig,
  selectedPlan,
  selectedMonths,
  appliedPromoCode,
  paypalAmount,
  refetchPayments,
  onDownloadInvoice: handleDownloadInvoice,
}) => {
  const { tr, language } = useI18n();
  const queryClient = useQueryClient();

  const paypalButtonsContainerRef = useRef<HTMLDivElement>(null);
  const cardNameRef = useRef<HTMLDivElement>(null);
  const cardNumberRef = useRef<HTMLDivElement>(null);
  const cardExpiryRef = useRef<HTMLDivElement>(null);
  const cardCvvRef = useRef<HTMLDivElement>(null);
  const cardFieldsInstanceRef = useRef<PayPalCardFieldsInstance | null>(null);
  const [sdkState, setSdkState] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle');
  const [sdkError, setSdkError] = useState('');
  const [cardEligible, setCardEligible] = useState(false);
  const [cardSubmitting, setCardSubmitting] = useState(false);
  const [checkoutSuccess, setCheckoutSuccess] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [lastPaidRecord, setLastPaidRecord] =
    useState<SubscriptionPayment | null>(null);

  const selectionRef = useRef({
    syndicId: syndic.id,
    plan: selectedPlan,
    months: selectedMonths,
    promoCode: appliedPromoCode,
  });
  useEffect(() => {
    selectionRef.current = {
      syndicId: syndic.id,
      plan: selectedPlan,
      months: selectedMonths,
      promoCode: appliedPromoCode,
    };
  }, [syndic.id, selectedPlan, selectedMonths, appliedPromoCode]);

  useEffect(() => {
    if (
      isIosNativeApp() ||
      !isOpen ||
      !billingConfig.paypal.enabled ||
      !billingConfig.paypal.clientId
    ) {
      return;
    }

    let cancelled = false;
    let buttonsInstance: PayPalButtonsInstance | undefined;
    const fieldInstances: PayPalFieldInstance[] = [];
    cardFieldsInstanceRef.current = null;
    setSdkState('loading');
    setSdkError('');
    setCardEligible(false);

    const locale = language === 'ar' ? 'ar_EG' : 'fr_FR';

    void loadPayPalSdk(billingConfig.paypal, locale)
      .then(async (paypal) => {
        if (cancelled) return;

        if (paypal.Buttons && paypalButtonsContainerRef.current) {
          paypalButtonsContainerRef.current.innerHTML = '';
          buttonsInstance = paypal.Buttons({
            style: {
              layout: 'vertical',
              shape: 'rect',
              color: 'gold',
              label: 'pay',
            },
            createOrder: async () => {
              setCheckoutError('');
              setCheckoutSuccess('');
              setLastPaidRecord(null);
              const cur = selectionRef.current;
              const order = await createPayPalSubscriptionOrder({
                syndicId: cur.syndicId,
                plan: cur.plan,
                months: cur.months,
                paymentSourceHint: 'paypal',
                ...(cur.promoCode ? { promoCode: cur.promoCode } : {}),
              });
              return order.orderId;
            },
            onApprove: async (data) => {
              try {
                const cur = selectionRef.current;
                const result = await capturePayPalSubscriptionOrder({
                  orderId: data.orderID,
                  syndicId: cur.syndicId,
                  methodHint: 'paypal',
                });
                if (!cancelled) {
                  setLastPaidRecord(result.payment);
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ['syndics'] }),
                    queryClient.invalidateQueries({
                      queryKey: ['subscriptionPayments'],
                    }),
                    refetchPayments(),
                  ]);
                  setCheckoutSuccess(
                    tr(
                      `Paiement confirmé (${result.payment.reference}). Votre abonnement est actif jusqu'au ${
                        result.payment.subscriptionExpiry
                          ? new Date(
                              result.payment.subscriptionExpiry,
                            ).toLocaleDateString('fr-MA')
                          : '—'
                      }.`,
                      `تم تأكيد الدفع (${result.payment.reference}). اشتراككم نشط الآن.`,
                    ),
                  );
                }
              } catch (err) {
                if (!cancelled) {
                  setCheckoutError(
                    err instanceof Error
                      ? err.message
                      : tr(
                          'Erreur lors de la validation PayPal.',
                          'تعذر تأكيد الدفع عبر PayPal.',
                        ),
                  );
                }
              }
            },
            onCancel: () => {
              if (!cancelled) {
                setCheckoutError(
                  tr('Paiement PayPal annulé.', 'تم إلغاء عملية PayPal.'),
                );
              }
            },
            onError: () => {
              if (!cancelled) {
                setCheckoutError(
                  tr(
                    'Une erreur est survenue avec PayPal. Vous pouvez réessayer ou choisir un autre moyen de paiement.',
                    'حدث خطأ في PayPal. يمكنك إعادة المحاولة أو اختيار طريقة دفع أخرى.',
                  ),
                );
              }
            },
          });
          await buttonsInstance.render(paypalButtonsContainerRef.current);
        }

        if (
          billingConfig.paypal.checkoutMode === 'expanded' &&
          paypal.CardFields
        ) {
          const cf = paypal.CardFields({
            createOrder: async () => {
              setCheckoutError('');
              setCheckoutSuccess('');
              setLastPaidRecord(null);
              const cur = selectionRef.current;
              const order = await createPayPalSubscriptionOrder({
                syndicId: cur.syndicId,
                plan: cur.plan,
                months: cur.months,
                paymentSourceHint: 'card',
                ...(cur.promoCode ? { promoCode: cur.promoCode } : {}),
              });
              return order.orderId;
            },
            onApprove: async (data) => {
              try {
                const cur = selectionRef.current;
                const result = await capturePayPalSubscriptionOrder({
                  orderId: data.orderID,
                  syndicId: cur.syndicId,
                  methodHint: 'card',
                });
                if (!cancelled) {
                  setCardSubmitting(false);
                  setLastPaidRecord(result.payment);
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ['syndics'] }),
                    queryClient.invalidateQueries({
                      queryKey: ['subscriptionPayments'],
                    }),
                    refetchPayments(),
                  ]);
                  setCheckoutSuccess(
                    tr(
                      `Paiement par carte confirmé (${result.payment.reference}). Votre abonnement est actif jusqu'au ${
                        result.payment.subscriptionExpiry
                          ? new Date(
                              result.payment.subscriptionExpiry,
                            ).toLocaleDateString('fr-MA')
                          : '—'
                      }.`,
                      `تم تأكيد الدفع بالبطاقة (${result.payment.reference}). تم تفعيل اشتراككم بنجاح.`,
                    ),
                  );
                }
              } catch (err) {
                if (!cancelled) {
                  setCardSubmitting(false);
                  setCheckoutError(
                    err instanceof Error
                      ? err.message
                      : tr(
                          'Échec de capture du paiement par carte.',
                          'فشل استخلاص الدفع بالبطاقة.',
                        ),
                  );
                }
              }
            },
            onCancel: () => {
              if (!cancelled) {
                setCardSubmitting(false);
                setCheckoutError(
                  tr('Paiement par carte annulé.', 'تم إلغاء الدفع بالبطاقة.'),
                );
              }
            },
            onError: () => {
              if (!cancelled) {
                setCardSubmitting(false);
                setCheckoutError(
                  tr(
                    'Carte refusée ou vérification 3D Secure interrompue.',
                    'تم رفض البطاقة أو إلغاء التحقق 3D Secure.',
                  ),
                );
              }
            },
          });

          if (!cancelled && cf.isEligible()) {
            setCardEligible(true);
            cardFieldsInstanceRef.current = cf;
            const fieldStyle = {
              input: {
                'font-size': '14px',
                'font-family': 'Inter, system-ui, sans-serif',
                color: '#0f172a',
              },
            };
            const bindings: Array<[HTMLDivElement | null, PayPalFieldInstance]> = [
              [cardNameRef.current, cf.NameField({ style: fieldStyle })],
              [cardNumberRef.current, cf.NumberField({ style: fieldStyle })],
              [cardExpiryRef.current, cf.ExpiryField({ style: fieldStyle })],
              [cardCvvRef.current, cf.CVVField({ style: fieldStyle })],
            ];
            for (const [el, field] of bindings) {
              if (el && !cancelled) {
                el.innerHTML = '';
                fieldInstances.push(field);
                await field.render(el);
              }
            }
          }
        }

        if (!cancelled) setSdkState('ready');
      })
      .catch((err) => {
        if (!cancelled) {
          setSdkState('error');
          setSdkError(
            err instanceof Error
              ? err.message
              : tr('Erreur PayPal SDK.', 'خطأ في تحميل PayPal.'),
          );
        }
      });

    return () => {
      cancelled = true;
      cardFieldsInstanceRef.current = null;
      void buttonsInstance?.close?.().catch(() => {});
      for (const f of fieldInstances) {
        void f.close?.().catch(() => {});
      }
    };
  }, [isOpen, billingConfig, language, queryClient, refetchPayments, tr]);

  const handleCardSubmit = async () => {
    const cf = cardFieldsInstanceRef.current;
    if (!cf) return;
    setCheckoutError('');
    setCheckoutSuccess('');
    setCardSubmitting(true);
    try {
      await cf.submit();
    } catch (err) {
      setCardSubmitting(false);
      setCheckoutError(
        err instanceof Error
          ? err.message
          : tr(
              'Vérifiez les champs de votre carte bancaire.',
              'تحقق من بيانات البطاقة البنكية.',
            ),
      );
    }
  };

  return (
    <div className="space-y-4">
      {checkoutSuccess && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-start gap-2">
            <Sparkles className="w-4 h-4 text-emerald-700 flex-shrink-0 mt-0.5" />
            <span>{checkoutSuccess}</span>
          </div>
          {lastPaidRecord && (
            <button
              type="button"
              onClick={() => void handleDownloadInvoice(lastPaidRecord)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px]"
            >
              <Download className="w-3.5 h-3.5" />
              {tr('Télécharger Facture PDF', 'تحميل الفاتورة PDF')}
            </button>
          )}
        </div>
      )}
      {checkoutError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"
        >
          {checkoutError}
        </div>
      )}
      {sdkError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"
        >
          {sdkError}
        </div>
      )}

      {billingConfig.paypal.checkoutMode === 'expanded' && (
        <div
          className={
            cardEligible
              ? 'p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3'
              : 'hidden'
          }
          aria-hidden={!cardEligible}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-xs sm:text-sm">
              <CreditCard className="w-4 h-4 text-teal-700" />
              <span>
                {tr(
                  'Payer directement par Carte Bancaire (Visa / Mastercard)',
                  'الدفع مباشرة بالبطاقة البنكية',
                )}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
              <ShieldCheck className="w-3.5 h-3.5" />
              3D Secure
            </span>
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {tr('Nom sur la carte', 'الاسم على البطاقة')}
              </label>
              <div
                ref={cardNameRef}
                className="h-10 px-3 bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {tr('Numéro de carte', 'رقم البطاقة')}
              </label>
              <div
                ref={cardNumberRef}
                className="h-10 px-3 bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {tr('Expiration (MM/AA)', 'تاريخ الانتهاء')}
                </label>
                <div
                  ref={cardExpiryRef}
                  className="h-10 px-3 bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  CVV
                </label>
                <div
                  ref={cardCvvRef}
                  className="h-10 px-3 bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          <Button
            type="button"
            onClick={handleCardSubmit}
            disabled={cardSubmitting || !cardEligible}
            className="w-full"
          >
            {cardSubmitting
              ? tr('Traitement sécurisé...', 'جاري المعالجة الآمنة...')
              : tr(
                  `Payer ${paypalAmount.toFixed(2)} ${billingConfig.paypal.currency} par carte`,
                  `دفع ${paypalAmount.toFixed(2)} ${billingConfig.paypal.currency} بالبطاقة`,
                )}
          </Button>
        </div>
      )}

      <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-slate-700">
            {cardEligible
              ? tr(
                  'Ou payer avec votre compte PayPal',
                  'أو الدفع عبر PayPal',
                )
              : tr(
                  'Payer avec PayPal ou Carte via PayPal',
                  'الدفع عبر PayPal أو البطاقة البنكية',
                )}
          </span>
          <span className="text-[11px] font-mono text-slate-500">
            {billingConfig.paypal.env === 'sandbox' ? 'SANDBOX' : 'LIVE'}
          </span>
        </div>
        {sdkState === 'loading' && (
          <div className="py-4 text-center text-xs text-slate-500">
            {tr(
              'Chargement des boutons PayPal...',
              'جاري تحميل PayPal...',
            )}
          </div>
        )}
        <div ref={paypalButtonsContainerRef} className="min-h-[48px]" />
      </div>
    </div>
  );
};

export default PayPalCheckoutTab;
