import { PLANS } from '../../../utils/subscriptionPolicy';
import type { PublicPlatformBillingConfig, SubscriptionPlan } from '../../../types';

export interface PayPalButtonsInstance {
  render: (container: HTMLElement) => Promise<void>;
  close?: () => Promise<void>;
}

export interface PayPalFieldInstance {
  render: (container: HTMLElement) => Promise<void>;
  close?: () => Promise<void>;
}

export interface PayPalCardFieldsInstance {
  isEligible: () => boolean;
  NameField: (options?: { style?: Record<string, unknown> }) => PayPalFieldInstance;
  NumberField: (options?: { style?: Record<string, unknown> }) => PayPalFieldInstance;
  ExpiryField: (options?: { style?: Record<string, unknown> }) => PayPalFieldInstance;
  CVVField: (options?: { style?: Record<string, unknown> }) => PayPalFieldInstance;
  submit: () => Promise<void>;
}

export interface PayPalNamespace {
  Buttons?: (options: {
    style?: Record<string, unknown>;
    createOrder: () => Promise<string>;
    onApprove: (data: { orderID: string }) => Promise<void>;
    onCancel?: () => void;
    onError?: (err: unknown) => void;
  }) => PayPalButtonsInstance;
  CardFields?: (options: {
    createOrder: () => Promise<string>;
    onApprove: (data: { orderID: string }) => Promise<void>;
    onCancel?: () => void;
    onError?: (err: unknown) => void;
    inputEvents?: {
      onChange?: (data: { isFormValid?: boolean }) => void;
    };
  }) => PayPalCardFieldsInstance;
}

declare global {
  interface Window {
    paypal?: PayPalNamespace;
  }
}

export type PaymentTab = 'cmi' | 'paypal' | 'virement' | 'cash';

export const MOROCCAN_BANKS = [
  'Attijariwafa Bank',
  'Banque Populaire (BCP)',
  'Bank of Africa (BMCE)',
  'CIH Bank',
  'Société Générale Maroc',
  'Crédit du Maroc',
  'Crédit Agricole du Maroc',
  'Al Barid Bank',
  'CFG Bank',
  'Umnia Bank',
  'Bank Assafa',
];

export const DURATIONS = [
  { months: 1, labelFr: '1 mois', labelAr: 'شهر واحد' },
  { months: 3, labelFr: '3 mois', labelAr: '3 أشهر' },
  { months: 6, labelFr: '6 mois', labelAr: '6 أشهر' },
  { months: 12, labelFr: '12 mois', labelAr: '12 شهراً' },
] as const;

export function getMultiMonthDiscountPct(
  config: PublicPlatformBillingConfig | undefined,
  months: number,
): number {
  const disc = config?.commercialPolicy?.multiMonthDiscounts;
  if (!disc) return 0;
  if (months >= 12) return disc.m12 || 0;
  if (months >= 6) return disc.m6 || 0;
  if (months >= 3) return disc.m3 || 0;
  return 0;
}

export function computeLocalEstimatedPricing(
  config: PublicPlatformBillingConfig | undefined,
  plan: SubscriptionPlan,
  months: number,
) {
  const monthlyMad = PLANS[plan].price;
  const baseAmountMad = monthlyMad * months;
  const multiMonthDiscountPct = getMultiMonthDiscountPct(config, months);
  const multiMonthDiscountMad = Number(
    ((baseAmountMad * multiMonthDiscountPct) / 100).toFixed(2),
  );
  const amountMad = Math.max(
    1,
    Number((baseAmountMad - multiMonthDiscountMad).toFixed(2)),
  );
  const vatRate = config?.issuerProfile?.vatRate === 20 ? 20 : 0;
  const totalHtMad =
    vatRate > 0 ? Number((amountMad / (1 + vatRate / 100)).toFixed(2)) : amountMad;
  const vatAmountMad = Number((amountMad - totalHtMad).toFixed(2));

  const override = config?.paypal.planPrices?.[plan];
  const basePaypalCents =
    typeof override === 'number' && override > 0
      ? Math.round(override * 100) * months
      : Math.max(
          100,
          Math.round((baseAmountMad / (config?.paypal.madPerUnit || 10)) * 100),
        );
  const ratio = baseAmountMad > 0 ? amountMad / baseAmountMad : 1;
  const paypalAmount = Number(
    (Math.max(100, Math.round(basePaypalCents * ratio)) / 100).toFixed(2),
  );

  return {
    baseAmountMad,
    multiMonthDiscountPct,
    multiMonthDiscountMad,
    promoDiscountMad: 0,
    totalDiscountMad: multiMonthDiscountMad,
    amountMad,
    vatRate,
    totalHtMad,
    vatAmountMad,
    paypalAmount,
  };
}

export function loadPayPalSdk(
  config: PublicPlatformBillingConfig['paypal'],
  locale: string,
): Promise<PayPalNamespace> {
  if (!config.enabled || !config.clientId) {
    return Promise.reject(new Error('PayPal non configuré.'));
  }
  const components =
    config.checkoutMode === 'expanded' ? 'buttons,card-fields' : 'buttons';
  const sdkKey = `${config.clientId}:${config.currency}:${components}:${locale}`;
  const existing = document.querySelector<HTMLScriptElement>(
    'script[data-immogest-paypal-sdk="1"]',
  );

  if (existing && existing.dataset.sdkKey === sdkKey && window.paypal) {
    return Promise.resolve(window.paypal);
  }
  if (existing) {
    existing.remove();
    delete window.paypal;
  }

  return new Promise<PayPalNamespace>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(
      config.clientId,
    )}&currency=${encodeURIComponent(config.currency)}&intent=capture&components=${encodeURIComponent(
      components,
    )}&locale=${encodeURIComponent(locale)}`;
    script.async = true;
    script.dataset.immogestPaypalSdk = '1';
    script.dataset.sdkKey = sdkKey;
    script.onload = () => {
      if (window.paypal) resolve(window.paypal);
      else reject(new Error('SDK PayPal indisponible après chargement.'));
    };
    script.onerror = () =>
      reject(
        new Error(
          'Impossible de charger le module de paiement PayPal. Vérifiez votre connexion internet ou choisissez un autre moyen de paiement.',
        ),
      );
    document.head.appendChild(script);
  });
}

export function submitHiddenCmiForm(
  gatewayUrl: string,
  fields: Record<string, string>,
): void {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = gatewayUrl;
  form.acceptCharset = 'UTF-8';
  form.style.display = 'none';
  for (const [key, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = key;
    input.value = String(value ?? '');
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}
