import { isNativeApp, openExternalUrl } from './nativeBridge';

/**
 * Normalizes Moroccan GSM/landline numbers and MRE international numbers
 * into WhatsApp-compatible digits (E.164 without '+' or '00').
 *
 * Examples:
 * - '06 61 22 33 44'   -> '212661223344'
 * - '07-70-11-22-33'   -> '212770112233'
 * - '+212 661 223344'  -> '212661223344'
 * - '+212 0661223344'  -> '212661223344'
 * - '00212661223344'   -> '212661223344'
 * - '661223344'        -> '212661223344'
 * - '+33 6 12 34 56 78'-> '33612345678'
 */
export function normalizeMoroccanWhatsAppNumber(rawPhone?: string | null): string | null {
  if (!rawPhone) return null;
  const trimmed = String(rawPhone).trim();
  if (!trimmed) return null;

  const hasExplicitPlus = trimmed.startsWith('+');
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (!digitsOnly) return null;

  let normalized = digitsOnly;
  if (normalized.startsWith('00')) {
    normalized = normalized.slice(2);
  }

  // Handle +21206... or 0021206... where a trunk '0' was kept after country code 212
  if (normalized.startsWith('2120') && normalized.length === 13) {
    normalized = `212${normalized.slice(4)}`;
  }

  if (normalized.startsWith('212') && normalized.length === 12) {
    return normalized;
  }

  // Standard 10-digit Moroccan national format: 05XXXXXXXX, 06XXXXXXXX, 07XXXXXXXX
  if (!hasExplicitPlus && /^0[567]\d{8}$/.test(normalized)) {
    return `212${normalized.slice(1)}`;
  }

  // 9-digit Moroccan national format omitting leading 0: 6XXXXXXXX, 7XXXXXXXX, 5XXXXXXXX
  if (!hasExplicitPlus && /^[567]\d{8}$/.test(normalized)) {
    return `212${normalized}`;
  }

  // International E.164 (e.g., MRE owners in France 33..., Belgium 32..., Spain 34..., Canada/US 1...)
  if (!normalized.startsWith('0') && normalized.length >= 10 && normalized.length <= 15) {
    return normalized;
  }

  return null;
}

export function buildWhatsAppUrl(phone: string | undefined | null, message?: string): string | null {
  const clean = normalizeMoroccanWhatsAppNumber(phone);
  if (!clean) return null;
  if (!message || !message.trim()) {
    return `https://wa.me/${clean}`;
  }
  return `https://wa.me/${clean}?text=${encodeURIComponent(message)}`;
}

export function openWhatsAppChat(phone: string | undefined | null, message?: string): boolean {
  const url = buildWhatsAppUrl(phone, message);
  if (!url) return false;
  if (isNativeApp()) {
    void openExternalUrl(url);
    return true;
  }
  if (typeof window !== 'undefined') {
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    return Boolean(opened);
  }
  return false;
}

export function buildOverdueReminderWhatsApp(params: {
  residentName: string;
  buildingName: string;
  lotLabel: string;
  totalOverdueFormatted: string;
  overdueCount: number;
  bankName?: string;
  bankRib?: string;
  syndicName?: string;
  isAr?: boolean;
}): string {
  const {
    residentName,
    buildingName,
    lotLabel,
    totalOverdueFormatted,
    overdueCount,
    bankName,
    bankRib,
    syndicName,
    isAr,
  } = params;
  if (isAr) {
    const ribLine = bankRib
      ? `\n• البنك: ${bankName || 'حساب اتحاد الملاك'}\n• RIB: ${bankRib}`
      : '';
    return `السلام عليكم ${residentName}،\nتذكير ودي بخصوص مساهمات الملكية المشتركة بإقامة ${buildingName} (${lotLabel}).\n• المبلغ المتبقي للأداء: ${totalOverdueFormatted} (${overdueCount} استحقاقات).${ribLine}\nيرجى إرسال وصل التحويل عبر فضائكم الخاص أو الرد على هذه الرسالة.\nشكراً لتعاونكم — ${syndicName || 'مكتب السنديك'}.`;
  }
  const ribLine = bankRib
    ? `\n• Banque : ${bankName || 'Compte Syndicat'}\n• RIB : ${bankRib}`
    : '';
  return `Bonjour ${residentName},\nRappel amiable concernant vos cotisations de copropriété à ${buildingName} (${lotLabel}).\n• Solde restant à régulariser : ${totalOverdueFormatted} (${overdueCount} échéance(s)).${ribLine}\nMerci de transmettre votre justificatif depuis votre espace résident ou en réponse à ce message.\nCordialement — ${syndicName || 'Le Syndic'}.`;
}

export function buildChargeNoticeWhatsApp(params: {
  residentName: string;
  buildingName: string;
  lotLabel: string;
  periodLabel: string;
  amountFormatted: string;
  dueDateLabel: string;
  bankRib?: string;
  syndicName?: string;
  isAr?: boolean;
}): string {
  const {
    residentName,
    buildingName,
    lotLabel,
    periodLabel,
    amountFormatted,
    dueDateLabel,
    bankRib,
    syndicName,
    isAr,
  } = params;
  if (isAr) {
    return `السلام عليكم ${residentName}،\nإشعار بالأداء لإقامة ${buildingName} (${lotLabel}) — الفترة: ${periodLabel}.\n• المبلغ المطلوب: ${amountFormatted}\n• تاريخ الاستحقاق: ${dueDateLabel}${bankRib ? `\n• RIB: ${bankRib}` : ''}\nشكراً لكم — ${syndicName || 'مكتب السنديك'}.`;
  }
  return `Bonjour ${residentName},\nAvis d'appel de fonds pour ${buildingName} (${lotLabel}) — ${periodLabel}.\n• Montant appelé : ${amountFormatted}\n• Échéance : ${dueDateLabel}${bankRib ? `\n• RIB : ${bankRib}` : ''}\nCordialement — ${syndicName || 'Le Syndic'}.`;
}

export function buildAgConvocationWhatsApp(params: {
  buildingName: string;
  agTitle: string;
  dateLabel: string;
  time: string;
  location: string;
  agendaSummary?: string;
  syndicName?: string;
  isAr?: boolean;
}): string {
  const { buildingName, agTitle, dateLabel, time, location, agendaSummary, syndicName, isAr } = params;
  if (isAr) {
    return `السلام عليكم السادة الملاك المشتركين بإقامة ${buildingName}،\nندعوكم لحضور ${agTitle}:\n📅 التاريخ: ${dateLabel} على الساعة ${time}\n📍 المكان: ${location}${agendaSummary ? `\n📋 جدول الأعمال:\n${agendaSummary}` : ''}\nيمكنكم أيضاً الاطلاع على الوثائق والتصويت الرقمي عبر بوابة الساكن.\n${syndicName || 'مكتب السنديك'}`;
  }
  return `Bonjour chers copropriétaires de ${buildingName},\nVous êtes conviés à l'Assemblée Générale « ${agTitle} » :\n📅 Date : ${dateLabel} à ${time}\n📍 Lieu : ${location}${agendaSummary ? `\n📋 Ordre du jour :\n${agendaSummary}` : ''}\nRetrouvez votre convocation officielle et le vote digital sur votre portail résident.\n${syndicName || 'Le Syndic'}`;
}

export function buildMaintenanceOrderWhatsApp(params: {
  providerName: string;
  buildingName: string;
  buildingAddress?: string;
  ticketTitle: string;
  locationLabel: string;
  priorityLabel: string;
  description: string;
  syndicName?: string;
  isAr?: boolean;
}): string {
  const {
    providerName,
    buildingName,
    buildingAddress,
    ticketTitle,
    locationLabel,
    priorityLabel,
    description,
    syndicName,
    isAr,
  } = params;
  if (isAr) {
    return `السلام عليكم ${providerName}،\nطلب تدخل تقني بإقامة ${buildingName}${buildingAddress ? ` (${buildingAddress})` : ''}:\n• الموضوع: ${ticketTitle}\n• الموقع: ${locationLabel}\n• الأولوية: ${priorityLabel}\n• التفاصيل: ${description}\nيرجى تأكيد موعد التدخل عبر بوابة المهنيين أو الرد على هذه الرسالة — ${syndicName || 'مكتب السنديك'}.`;
  }
  return `Bonjour ${providerName},\nOrdre d'intervention pour ${buildingName}${buildingAddress ? ` (${buildingAddress})` : ''} :\n• Objet : ${ticketTitle}\n• Emplacement : ${locationLabel}\n• Priorité : ${priorityLabel}\n• Détails : ${description}\nMerci de confirmer votre passage depuis votre portail prestataire ou par retour de message — ${syndicName || 'Le Syndic'}.`;
}

export function buildQuittanceConfirmationWhatsApp(params: {
  residentName: string;
  buildingName: string;
  lotLabel: string;
  quittanceNumber: string;
  amountFormatted: string;
  periodLabel: string;
  paymentMethodLabel?: string;
  syndicName?: string;
  isAr?: boolean;
}): string {
  const {
    residentName,
    buildingName,
    lotLabel,
    quittanceNumber,
    amountFormatted,
    periodLabel,
    paymentMethodLabel,
    syndicName,
    isAr,
  } = params;
  if (isAr) {
    const methodLine = paymentMethodLabel ? `\n• طريقة الأداء: ${paymentMethodLabel}` : '';
    return `السلام عليكم ${residentName}،\nنؤكد لكم استلام وتسجيل دفعتكم بإقامة ${buildingName} (${lotLabel}):\n• رقم الوصل الرسمي: ${quittanceNumber}\n• المبلغ المؤدى: ${amountFormatted}\n• الفترة المؤداة: ${periodLabel}${methodLine}\nتجدون وصلكم الرسمي PDF في فضاء الساكن الخاص بكم.\nشكراً لكم — ${syndicName || 'مكتب السنديك'}.`;
  }
  const methodLine = paymentMethodLabel ? `\n• Mode de règlement : ${paymentMethodLabel}` : '';
  return `Bonjour ${residentName},\nNous vous confirmons la bonne réception de votre règlement pour ${buildingName} (${lotLabel}) :\n• Quittance officielle N° : ${quittanceNumber}\n• Montant quittancé : ${amountFormatted}\n• Période réglée : ${periodLabel}${methodLine}\nVotre quittance PDF officielle est disponible dans votre espace résident.\nCordialement — ${syndicName || 'Le Syndic'}.`;
}

