import React from 'react';
import { Tag } from 'lucide-react';
import { useI18n } from '../../../hooks/useI18n';
import { PLAN_CATALOG, PLANS, countActiveBuildings } from '../../../utils/subscriptionPolicy';
import type { PublicPlatformBillingConfig, SubscriptionPlan, Syndic } from '../../../types';
import { DURATIONS, getMultiMonthDiscountPct } from './subscriptionPricing';

interface EffectivePricingSummary {
  baseAmountMad: number;
  totalDiscountMad: number;
  amountMad: number;
  vatRate: number;
  totalHtMad: number;
  vatAmountMad: number;
  paypalAmount: number;
}

interface PlanDurationPromoSelectorProps {
  syndic: Syndic;
  billingConfig?: PublicPlatformBillingConfig;
  selectedPlan: SubscriptionPlan;
  selectedMonths: number;
  promoInput: string;
  appliedPromoCode?: string;
  appliedPromoDesc: string;
  promoLoading: boolean;
  promoError: string;
  effectivePricing: EffectivePricingSummary;
  totalMad: number;
  paypalAmount: number;
  onSelectPlan: (plan: SubscriptionPlan) => void;
  onSelectMonths: (months: number) => void;
  onChangePromoInput: (val: string) => void;
  onApplyPromo: () => Promise<void>;
  onClearPromo: () => void;
}

/** Step 1 of subscription renewal: plan cards, duration pills, promo code bar, and TTC summary strip. */
const PlanDurationPromoSelector: React.FC<PlanDurationPromoSelectorProps> = ({
  syndic,
  billingConfig,
  selectedPlan,
  selectedMonths,
  promoInput,
  appliedPromoCode,
  appliedPromoDesc,
  promoLoading,
  promoError,
  effectivePricing,
  totalMad,
  paypalAmount,
  onSelectPlan: setSelectedPlan,
  onSelectMonths: setSelectedMonths,
  onChangePromoInput: setPromoInput,
  onApplyPromo: handleApplyPromo,
  onClearPromo: handleClearPromo,
}) => {
  const { tr, language } = useI18n();
  const activeBuildingsCount = countActiveBuildings(syndic.buildings);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
          {tr('1. Choisissez votre forfait & durée', '1. اختر الباقة والمدة')}
        </span>
        <span className="text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-full">
          {syndic.name}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {(['starter', 'professional', 'enterprise'] as const).map((planId) => {
          const entry = PLAN_CATALOG[planId];
          const active = selectedPlan === planId;
          const planLimit = PLANS[planId].buildings;
          const overCapacity = activeBuildingsCount > planLimit;
          return (
            <button
              key={planId}
              type="button"
              disabled={overCapacity}
              onClick={() => {
                if (!overCapacity) setSelectedPlan(planId);
              }}
              title={
                overCapacity
                  ? tr(
                      `${activeBuildingsCount} immeubles actifs (limite ${planLimit})`,
                      `${activeBuildingsCount} عمارات نشطة (الحد الأقصى ${planLimit})`,
                    )
                  : undefined
              }
              className={`p-3 rounded-xl border text-start transition-all ${
                overCapacity
                  ? 'border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                  : active
                    ? 'border-teal-700 bg-teal-50/70 ring-2 ring-teal-600/20'
                    : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-bold text-slate-900 text-sm">
                  {language === 'ar' ? entry.nameAr : entry.nameFr}
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                  {language === 'ar' ? entry.badgeAr : entry.badgeFr}
                </span>
              </div>
              <div className="mt-1 font-mono text-base font-extrabold text-teal-800">
                {entry.priceMad} MAD
                <span className="text-[11px] font-normal text-slate-500">
                  /{tr('mois', 'شهر')}
                </span>
              </div>
              {overCapacity && (
                <div className="mt-1 text-[10px] font-semibold text-amber-800">
                  {tr(
                    `${activeBuildingsCount} immeubles actifs > max ${planLimit}`,
                    `${activeBuildingsCount} عمارات نشطة > الحد ${planLimit}`,
                  )}
                </div>
              )}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {DURATIONS.map((d) => {
          const active = selectedMonths === d.months;
          const multiPct = getMultiMonthDiscountPct(billingConfig, d.months);
          return (
            <button
              key={d.months}
              type="button"
              onClick={() => setSelectedMonths(d.months)}
              className={`py-2 px-3 rounded-lg border text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
                active
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>{language === 'ar' ? d.labelAr : d.labelFr}</span>
              {multiPct > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                    active
                      ? 'bg-emerald-400 text-slate-950'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  -{multiPct}%
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Optional Promo Code Bar */}
      <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
        <Tag className="w-4 h-4 text-teal-700 flex-shrink-0" />
        <input
          type="text"
          value={promoInput}
          onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleApplyPromo();
            }
          }}
          placeholder={tr('Code promo (optionnel)', 'رمز ترويجي (اختياري)')}
          aria-label={tr('Code promo', 'رمز ترويجي')}
          className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs uppercase"
        />
        {appliedPromoCode ? (
          <button
            type="button"
            onClick={handleClearPromo}
            className="px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold"
          >
            {tr('Retirer', 'إزالة')}
          </button>
        ) : (
          <button
            type="button"
            disabled={promoLoading || !promoInput.trim()}
            onClick={() => void handleApplyPromo()}
            className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-bold"
          >
            {promoLoading
              ? tr('Vérification...', 'جاري التحقق...')
              : tr('Appliquer', 'تطبيق')}
          </button>
        )}
        {appliedPromoCode && (
          <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-full">
            ✓ {appliedPromoCode}
            {appliedPromoDesc ? ` — ${appliedPromoDesc}` : ''}
          </span>
        )}
        {promoError && (
          <span
            role="alert"
            className="w-full text-[11px] font-semibold text-rose-700"
          >
            {promoError}
          </span>
        )}
      </div>

      {/* Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900 text-white">
        <div className="space-y-0.5">
          <div className="text-[11px] text-slate-300">
            {tr('Montant total TTC de la période', 'المبلغ الإجمالي للفترة')}
          </div>
          <div className="flex flex-wrap items-baseline gap-2">
            {effectivePricing.totalDiscountMad > 0 && (
              <span className="text-sm font-mono line-through text-slate-400">
                {effectivePricing.baseAmountMad.toLocaleString('fr-MA')} MAD
              </span>
            )}
            <span className="text-lg font-extrabold font-mono">
              {totalMad.toLocaleString('fr-MA')} MAD
            </span>
            {effectivePricing.totalDiscountMad > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-bold">
                -{effectivePricing.totalDiscountMad.toLocaleString('fr-MA')}{' '}
                MAD
              </span>
            )}
          </div>
          {effectivePricing.vatRate > 0 && (
            <div className="text-[11px] text-slate-400 font-mono">
              HT: {effectivePricing.totalHtMad.toFixed(2)} MAD · TVA (
              {effectivePricing.vatRate}%):{' '}
              {effectivePricing.vatAmountMad.toFixed(2)} MAD
            </div>
          )}
        </div>
        {billingConfig?.paypal.enabled && (
          <div className="text-end">
            <div className="text-[11px] text-teal-300">
              {tr(
                `Équivalent PayPal (${billingConfig.paypal.currency})`,
                `المعادل عبر PayPal (${billingConfig.paypal.currency})`,
              )}
            </div>
            <div className="text-base font-bold font-mono text-white">
              {paypalAmount.toFixed(2)} {billingConfig.paypal.currency}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default PlanDurationPromoSelector;
