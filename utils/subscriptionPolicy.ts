import type { SubscriptionPlan, SubscriptionStatus } from '../types';
import { PLANS } from '../shared/domain/subscription';
export * from '../shared/domain/subscription';

export const SUBSCRIPTION_TRIAL_DAYS = 30;

export interface PlanCatalogEntry {
  id: SubscriptionPlan;
  priceMad: number;
  buildingsLimit: number;
  popular?: boolean;
  nameFr: string;
  nameAr: string;
  targetFr: string;
  targetAr: string;
  badgeFr: string;
  badgeAr: string;
  limitLabelFr: string;
  limitLabelAr: string;
  ctaFr: string;
  ctaAr: string;
  highlightsFr: string[];
  highlightsAr: string[];
}

export const PLAN_CATALOG: Record<SubscriptionPlan, PlanCatalogEntry> = {
  starter: {
    id: 'starter',
    priceMad: PLANS.starter.price,
    buildingsLimit: PLANS.starter.buildings,
    nameFr: 'Essentiel',
    nameAr: 'الأساسية',
    targetFr: 'Idéal pour syndic bénévole & petites copropriétés',
    targetAr: 'مثالية للسنديك التطوعي والإقامات الصغيرة',
    badgeFr: '≤ 4 immeubles',
    badgeAr: 'حتى 4 عمارات',
    limitLabelFr: "Jusqu'à 4 immeubles actifs",
    limitLabelAr: 'حتى 4 عمارات نشطة',
    ctaFr: 'Essayer Essentiel gratuitement',
    ctaAr: 'جرّب الباقة الأساسية مجاناً',
    highlightsFr: [
      'Jusqu’à 4 immeubles & lots illimités (base 1 000 ou 10 000 tantièmes)',
      'Appels mensuels automatisés & répartition aux tantièmes',
      'Quittances PDF numérotées & Fonds de Réserve dédié',
      'Portails Résidents & Prestataires + Relances WhatsApp (+212 & MRE)',
      'Assemblées Générales hybrides (vote digital & séance) + Messagerie d’immeuble',
    ],
    highlightsAr: [
      'حتى 4 عمارات وشقق غير محدودة (قاعدة 1000 أو 10000 حصة)',
      'فوترة شهرية تلقائية وتوزيع حصص التانتييم',
      'وصولات PDF مرقمة وصندوق الاحتياط المخصص',
      'بوابات السكان والمهنيين + تذكير واتساب (+212 ومغاربة العالم)',
      'الجموع العامة الهجينة (تصويت رقمي وحضوري) + مراسلة الإقامة',
    ],
  },
  professional: {
    id: 'professional',
    priceMad: PLANS.professional.price,
    buildingsLimit: PLANS.professional.buildings,
    popular: true,
    nameFr: 'Pro',
    nameAr: 'الاحترافية',
    targetFr: 'Pour les cabinets syndics professionnels en croissance',
    targetAr: 'لمكاتب السنديك المهنية في طور النمو',
    badgeFr: '≤ 8 immeubles',
    badgeAr: 'حتى 8 عمارات',
    limitLabelFr: "Jusqu'à 8 immeubles actifs",
    limitLabelAr: 'حتى 8 عمارات نشطة',
    ctaFr: 'Démarrer avec Pro (30 j offerts)',
    ctaAr: 'ابدأ بالباقة الاحترافية (30 يوماً مجاناً)',
    highlightsFr: [
      'Jusqu’à 8 immeubles actifs (archives conservées à vie)',
      'Import Excel / CSV (lots, tantièmes & arriérés de reprise en 1 clic)',
      'Rapprochement bancaire CSV & validation groupée des virements',
      'Vente / Mutation notariale & Attestation de Quitus PDF en 1 étape',
      'Prestataires agréés (ICE/RC/RIB), rapports photo & comptabilisation 1-clic',
    ],
    highlightsAr: [
      'حتى 8 عمارات نشطة (مع حفظ الأرشيف مدى الحياة)',
      'استيراد Excel / CSV (الشقق والحصص ومتأخرات الافتتاح بنقرة)',
      'مطابقة الكشف البنكي CSV واعتماد التحويلات المجمعة',
      'بيع / تفويت عقاري وشهادة إبراء الذمة (Quitus PDF) في خطوة واحدة',
      'تتبع المزودين المعتمدين (ICE/RC/RIB) وتقارير الصور وقيد المصاريف بنقرة',
    ],
  },
  enterprise: {
    id: 'enterprise',
    priceMad: PLANS.enterprise.price,
    buildingsLimit: PLANS.enterprise.buildings,
    nameFr: 'Entreprise',
    nameAr: 'المقاولات',
    targetFr: 'Pour les grands cabinets & gestionnaires multi-villes',
    targetAr: 'للمكاتب الكبرى ومديري العقارات متعددي المدن',
    badgeFr: 'Illimité',
    badgeAr: 'غير محدود',
    limitLabelFr: 'Immeubles & résidences illimités',
    limitLabelAr: 'عدد غير محدود من العمارات',
    ctaFr: 'Choisir Entreprise',
    ctaAr: 'اختر باقة المقاولات',
    highlightsFr: [
      'Immeubles, lots, résidents & prestataires illimités',
      'Cockpit Vue Portefeuille Cabinet multi-immeubles avec alertes temps réel',
      'Toutes les fonctionnalités Finance, Banque CSV, AG hybride & Quitus PDF',
      'Reprise guidée des soldes bancaires initiaux & arriérés d’ouverture',
      'Accompagnement démarrage & support prioritaire WhatsApp',
    ],
    highlightsAr: [
      'عدد غير محدود من العمارات والشقق والسكان والمزودين',
      'لوحة قيادة لمحفظة المكتب متعددة العمارات مع تنبيهات فورية',
      'جميع خصائص المالية والبنك CSV والجموع العامة وشهادة Quitus PDF',
      'مواكبة استيراد الأرصدة البنكية الافتتاحية والمتأخرات السابقة',
      'مواكبة الإطلاق ودعم فني ذو أولوية عبر واتساب',
    ],
  },
};

function parseCabinetExpiryMs(rawExpiry?: string): number {
  const trimmed = (rawExpiry || '').trim();
  const normalizedExpiry = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T23:59:59.999Z`
    : trimmed;
  return Date.parse(normalizedExpiry);
}

export function isInGracePeriod(
  cabinet: {
    subscriptionStatus?: string;
    subscriptionExpiry?: string;
  },
  gracePeriodDays: number = 0,
  nowMs: number = Date.now(),
): boolean {
  const safeGrace = Math.max(0, Math.min(30, Math.trunc(gracePeriodDays || 0)));
  if (safeGrace <= 0) return false;
  if (
    cabinet.subscriptionStatus === 'cancelled' ||
    cabinet.subscriptionStatus === 'expired'
  ) {
    return false;
  }
  const expiryMs = parseCabinetExpiryMs(cabinet.subscriptionExpiry);
  if (!Number.isFinite(expiryMs)) return false;
  return expiryMs <= nowMs && nowMs < expiryMs + safeGrace * 86_400_000;
}

export function getGraceDaysRemaining(
  cabinet: {
    subscriptionStatus?: string;
    subscriptionExpiry?: string;
  },
  gracePeriodDays: number = 0,
  nowMs: number = Date.now(),
): number {
  if (!isInGracePeriod(cabinet, gracePeriodDays, nowMs)) return 0;
  const expiryMs = parseCabinetExpiryMs(cabinet.subscriptionExpiry);
  const graceEndMs =
    expiryMs + Math.max(0, Math.min(30, Math.trunc(gracePeriodDays || 0))) * 86_400_000;
  return Math.max(0, Math.ceil((graceEndMs - nowMs) / 86_400_000));
}

export function getEffectiveSubscriptionStatus(
  cabinet: {
    subscriptionStatus?: string;
    subscriptionExpiry?: string;
  },
  nowMs: number = Date.now(),
  gracePeriodDays: number = 0,
): SubscriptionStatus {
  if (cabinet.subscriptionStatus === 'cancelled') return 'cancelled';
  const expiryMs = parseCabinetExpiryMs(cabinet.subscriptionExpiry);
  if (cabinet.subscriptionStatus === 'expired' || !Number.isFinite(expiryMs)) {
    return 'expired';
  }
  if (expiryMs <= nowMs) {
    if (isInGracePeriod(cabinet, gracePeriodDays, nowMs)) {
      return cabinet.subscriptionStatus === 'trialing' ? 'trialing' : 'active';
    }
    return 'expired';
  }
  if (cabinet.subscriptionStatus === 'trialing') return 'trialing';
  if (cabinet.subscriptionStatus === 'active') return 'active';
  return 'expired';
}

export function subscriptionCanWrite(
  cabinet: {
    subscriptionStatus?: string;
    subscriptionExpiry?: string;
  },
  gracePeriodDays: number = 0,
) {
  const effective = getEffectiveSubscriptionStatus(
    cabinet,
    Date.now(),
    gracePeriodDays,
  );
  return effective === 'active' || effective === 'trialing';
}



