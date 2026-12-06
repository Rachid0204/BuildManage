import { normalFont, boldFont } from '../../assets/pdfFonts';
import { jsPDF } from 'jspdf';
import { saveOrSharePdf } from '../../utils/nativeBridge';
import { COPRO_TYPE_LABELS } from '../../utils/csvExport';

export { jsPDF, saveOrSharePdf, COPRO_TYPE_LABELS };

export const currencyFormatter = new Intl.NumberFormat('fr-MA', {
  style: 'currency',
  currency: 'MAD',
  minimumFractionDigits: 2,
});

(jsPDF.API as any).events.push(['addFonts',function(this:jsPDF){this.addFileToVFS('ImmoGest-Regular.ttf',normalFont);this.addFileToVFS('ImmoGest-Bold.ttf',boldFont);for(const family of ['helvetica','courier']){for(const style of ['normal','italic'])this.addFont('ImmoGest-Regular.ttf',family,style);for(const style of ['bold','bolditalic'])this.addFont('ImmoGest-Bold.ttf',family,style);}}]);
// Helper to convert numbers to French words for formal receipts
export function numberToFrenchWords(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const totalCentimes = Math.round(safeAmount * 100);
  const integerPart = Math.floor(totalCentimes / 100);
  const decimalPart = totalCentimes % 100;

  const units = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix",
                 "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
  const tens = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante-dix", "quatre-vingt", "quatre-vingt-dix"];

  function convertChunk(n: number): string {
    if (n === 0) return "";
    if (n < 20) return units[n];
    if (n < 100) {
      const ten = Math.floor(n / 10);
      const unit = n % 10;
      if (ten === 7) return "soixante-" + (unit === 1 ? "et-onze" : units[10 + unit]);
      if (ten === 8) return unit === 0 ? "quatre-vingts" : "quatre-vingt-" + units[unit];
      if (ten === 9) return "quatre-vingt-" + units[10 + unit];
      if (unit === 0) return tens[ten];
      if (unit === 1) return tens[ten] + "-et-un";
      return tens[ten] + "-" + units[unit];
    }
    const hundred = Math.floor(n / 100);
    const rest = n % 100;
    const hundredStr = hundred === 1 ? "cent" : units[hundred] + " cent" + (hundred > 1 && rest === 0 ? "s" : "");
    if (rest === 0) return hundredStr;
    return hundredStr + " " + convertChunk(rest);
  }

  function convert(n: number): string {
    if (n === 0) return "zéro";
    if (n < 1000) return convertChunk(n);
    if (n >= 1_000_000_000) {
      const billions = Math.floor(n / 1_000_000_000);
      const rest = n % 1_000_000_000;
      const billionStr = billions === 1 ? "un milliard" : convert(billions) + " milliards";
      return rest === 0 ? billionStr : billionStr + " " + convert(rest);
    }
    if (n >= 1_000_000) {
      const millions = Math.floor(n / 1_000_000);
      const rest = n % 1_000_000;
      const millionStr = millions === 1 ? "un million" : convert(millions) + " millions";
      return rest === 0 ? millionStr : millionStr + " " + convert(rest);
    }
    const thousands = Math.floor(n / 1000);
    const rest = n % 1000;
    const thousandStr = thousands === 1 ? "mille" : convertChunk(thousands) + " mille";
    if (rest === 0) return thousandStr;
    return thousandStr + " " + convertChunk(rest);
  }

  const intWords = convert(integerPart);
  let res = intWords + " dirhams";
  if (decimalPart > 0) {
    res += " et " + convert(decimalPart) + " centimes";
  }
  return res.charAt(0).toUpperCase() + res.slice(1);
}


// Phase 2.2: Arabic-safe Latin transliteration fallback for jsPDF standard Helvetica font
const ARABIC_TRANSLIT_MAP: Record<string, string> = {
  ا: 'a', أ: 'a', إ: 'i', آ: 'aa', ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h', خ: 'kh',
  د: 'd', ذ: 'dh', ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's', ض: 'd', ط: 't', ظ: 'z',
  ع: 'a', غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', و: 'w',
  ي: 'y', ى: 'a', ة: 'a', ء: '', ئ: 'i', ؤ: 'u',
};

export function sanitizePdfText(input?: string | null): string {
  if (!input) return '';
  const cleaned = String(input)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, ' ');
  if (!/[\u0600-\u06FF]/.test(cleaned)) return cleaned.replace(/\s+/g, ' ').trim();
  return Array.from(cleaned)
    .map((ch) => (ch in ARABIC_TRANSLIT_MAP ? ARABIC_TRANSLIT_MAP[ch] : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

