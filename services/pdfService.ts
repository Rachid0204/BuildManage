import { normalFont,boldFont } from '../assets/pdfFonts';
import { jsPDF } from "jspdf";
import { buildAnnualRepartitionSummary } from '../shared/annualRepartition';
import { getActiveLegalFramework } from '../shared/legalFramework';
import { getRecordedReserveSplit, isIncomeTransaction } from '../utils/security';
import { saveOrShareBlob, saveOrSharePdf } from '../utils/nativeBridge';
import type {
  Invoice,
  Building,
  Resident,
  Syndic,
  Quittance,
  AssembleeGenerale,
  Apartment,
  Transaction,
  Prestataire,
  Charge,
  MaintenanceRequest,
  Document as BuildingDocument,
  PlatformIssuerProfile,
  SubscriptionPayment,
} from "../types";

const currencyFormatter = new Intl.NumberFormat('fr-MA', {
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

// 1. GENERATE INVOICE PDF
export const generateInvoicePDF = (invoice: Invoice, building: Building, resident: Resident, syndic?: Syndic) => {
  const doc=new jsPDF(),recipient=invoice.issuedTo||resident;
  const header=()=>{doc.setFillColor(15,118,110);doc.rect(0,0,210,32,'F');doc.setTextColor(255,255,255);doc.setFont('helvetica','bold');doc.setFontSize(16);doc.text('AVIS DE CHARGES',14,19);doc.setFontSize(9);doc.text(sanitizePdfText(invoice.invoiceNumber),196,19,{align:'right'});doc.setTextColor(30,41,59);doc.setFont('helvetica','normal');doc.setFontSize(10);};
  header();doc.setFont('helvetica','normal');doc.setFontSize(10);let y=44;
  const write=(value:string,width=180)=>{const lines=doc.splitTextToSize(sanitizePdfText(value),width);for(const line of lines){if(y>267){doc.addPage();header();y=44;}doc.text(line,14,y);y+=5;}y+=2;};
  write(`${syndic?.name||'Syndic'} · ${building.name}`);write(`${building.address||'Adresse à renseigner'} · ${building.city||''}`);write(`Destinataire : ${recipient.name}`);write(`Émis le ${new Date(invoice.createdAt).toLocaleDateString('fr-MA')} · Échéance ${new Date(invoice.dueDate).toLocaleDateString('fr-MA')}`);y+=4;
  const items=invoice.items?.length?invoice.items:[{description:'Charges de copropriété',period:'',amount:invoice.totalAmount}];
  for(const item of items){const lines=doc.splitTextToSize(sanitizePdfText(`${item.description}${item.period?' · '+item.period:''}`),135);if(y+lines.length*5>247){doc.addPage();header();y=44;}for(const [index,line] of lines.entries()){if(y>247){doc.addPage();header();y=44;}doc.text(line,14,y);if(index===0)doc.text(currencyFormatter.format(item.amount),196,y,{align:'right'});y+=5;}y+=3;}
  y+=5;write(`Montant facturé : ${currencyFormatter.format(invoice.totalAmount)}`);write(`Déjà réglé : ${currencyFormatter.format(invoice.paidAmount||0)}`);doc.setFont('helvetica','bold');write(`Reste à payer : ${currencyFormatter.format(Math.max(0,invoice.totalAmount-(invoice.paidAmount||0)))}`);doc.setFont('helvetica','normal');y+=6;write(`Banque : ${building.bankName||syndic?.bankName||'Non renseignée - contacter le syndic'}`);write(`RIB : ${building.bankRib||syndic?.rib||'Non renseigné - contacter le syndic'}`);write(`Référence du virement : ${invoice.invoiceNumber}`);
  for(let page=1;page<=doc.getNumberOfPages();page++){doc.setPage(page);doc.setFontSize(8);doc.text(`${page} / ${doc.getNumberOfPages()}`,196,285,{align:'right'});}
  void saveOrSharePdf(doc, `Avis_Charges_${invoice.invoiceNumber}.pdf`);return doc;
};

// 2. GENERATE OFFICIAL QUITTANCE DE PAIEMENT
export const generateQuittancePDF = (
  quittance: Quittance,
  building: Building,
  syndic?: Syndic,
  apartment?: Apartment,
  resident?: Resident,
  options: { autoDownload?: boolean } = { autoDownload: true }
) => {
  const legal = getActiveLegalFramework();
  const receiptLawFr = quittance.legalCitationFr || legal.citations.statuteShortFr;
  const doc=new jsPDF(),q=quittance as any;
  doc.setFillColor(15,118,110);doc.rect(0,0,210,34,'F');doc.setTextColor(255,255,255);doc.setFont('helvetica','bold');doc.setFontSize(18);doc.text(q.voidedAt?'QUITTANCE ANNULÉE':'QUITTANCE DE PAIEMENT',14,18);doc.setFontSize(10);doc.text(sanitizePdfText(String(quittance.quittanceNumber)),14,27);doc.setTextColor(30,41,59);doc.setFont('helvetica','normal');doc.setFontSize(10);let y=48;
  const write=(label:string,value:any)=>{const lines=doc.splitTextToSize(`${label} : ${sanitizePdfText(value!=null?String(value):'')||'Non renseigné'}`,180);if(y+lines.length*6>265){doc.addPage();y=24;}doc.text(lines,14,y);y+=lines.length*6+5;};
  write('Syndic',syndic?.name||building.managerName);write('Immeuble',`${building.name} · ${building.address||''} · ${building.city||''}`);write('Résident',resident?.name||quittance.residentName);write('Lot',apartment?.number||quittance.apartmentNumber);write('Période couverte',quittance.periodCovered);write('Date du paiement',new Date(quittance.paymentDate).toLocaleDateString('fr-MA'));write('Date bancaire',quittance.bankTransactionDate || 'Non renseignée');write('Date de comptabilisation',quittance.postingDate || quittance.paymentDate);write('Date de soumission',quittance.submissionDate || 'Non renseignée');write('Mode de règlement',quittance.paymentMethod);write('Référence du règlement',quittance.referenceNumber||q.paymentId);write('Cadre légal',receiptLawFr);write('Identifiant du reçu',quittance.id);
  const allocation = getRecordedReserveSplit(quittance);
  doc.setFont('helvetica','bold');write('Montant enregistré',currencyFormatter.format(quittance.amount));doc.setFont('helvetica','normal');write('Fonds courant',allocation ? currencyFormatter.format(allocation.chargesCourantesAmount) : 'Non documenté');write('Fonds de réserve',allocation ? currencyFormatter.format(allocation.reserveFundAmount) : 'Non documenté');
  if(q.voidedAt){write('Annulation',new Date(q.voidedAt).toLocaleDateString('fr-MA'));write('Motif',q.voidReason);}else{y+=6;write('Signature du syndic','________________________________');}
  doc.setFontSize(8);doc.setTextColor(100,116,139);doc.text(sanitizePdfText(`Reçu établi dans SyndicUnion · ${receiptLawFr}.`),14,285);
  const fileName=`Quittance_${quittance.quittanceNumber}_Lot_${quittance.apartmentNumber.replace(/\s+/g,'_')}.pdf`;if(options.autoDownload!==false)void saveOrSharePdf(doc, fileName);return{doc,fileName,outputBlobUri:()=>doc.output('bloburl')};
};

// 4. GENERATE PROCÈS-VERBAL D'ASSEMBLÉE GÉNÉRALE (PV AG)
const formatAgMajorityLabel = (maj?: string) => {
  const { citations } = getActiveLegalFramework();
  const map: Record<string, string> = {
    simple: `Majorité simple des voix exprimées (${citations.agMajoritySimpleRefFr})`,
    simple_24: `Majorité simple des voix exprimées (${citations.agMajoritySimpleRefFr})`,
    absolute: `Majorité absolue des tantièmes (${citations.agMajorityAbsoluteRefFr})`,
    absolue_25: `Majorité absolue des tantièmes (${citations.agMajorityAbsoluteRefFr})`,
    three_quarters: `Majorité des 3/4 des voix (${citations.agMajorityThreeQuartersRefFr})`,
    trois_quarts_26: `Majorité des 3/4 des voix (${citations.agMajorityThreeQuartersRefFr})`,
    unanimity: `Unanimité de tous les copropriétaires (${citations.agMajorityUnanimityRefFr})`,
    unanimite: `Unanimité de tous les copropriétaires (${citations.agMajorityUnanimityRefFr})`,
  };
  return map[maj || 'simple'] || `Majorité simple (${citations.statuteShortFr})`;
};

const formatAgTypeLabel = (type?: string) =>
  type === 'AGE' || type === 'extraordinaire'
    ? 'EXTRAORDINAIRE (AGE)'
    : 'ORDINAIRE (AGO)';

export const generatePvAgPDF = (ag: AssembleeGenerale, building: Building, syndic?: Syndic) => {
  const legal = getActiveLegalFramework();
  const agLawFr = ag.legalCitationFr || legal.citations.statuteShortFr;
  const doc = new jsPDF();
  const isClosed = ['completed', 'closed'].includes(ag.status);
  const convocationNum = ag.convocationNumber === 2 ? 2 : 1;
  const totalTant = ag.totalTantiemes || building.totalTantiemes || 1000;
  const quorumReq = ag.quorumRequired ?? Math.floor(totalTant / 2) + 1;
  const presentTant = ag.presentTantiemes || 0;
  const attendancePct = totalTant > 0 ? Math.round((presentTant / totalTant) * 100) : 0;

  const ensureSpace = (needed: number) => {
    if (y + needed > 274) {
      doc.addPage();
      y = 20;
    }
  };

  // Header
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, 210, 34, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text(sanitizePdfText(`PROCÈS-VERBAL D'ASSEMBLÉE GÉNÉRALE ${formatAgTypeLabel(ag.type)}`), 105, 15, { align: 'center' });
  doc.setFontSize(9.5);
  doc.setFont("helvetica", "normal");
  doc.text(sanitizePdfText(`Copropriété : ${building.name} — ${building.city || ''}`), 105, 23, { align: 'center' });
  doc.text(
    sanitizePdfText(
      `${convocationNum === 2 ? '2ème convocation (sans condition de quorum)' : '1ère convocation'} · ${ag.title || ''}`,
    ),
    105,
    29.5,
    { align: 'center' },
  );

  let y = 40;
  if (!isClosed) {
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(217, 119, 6);
    doc.rect(14, y, 182, 10, 'FD');
    doc.setTextColor(146, 64, 14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(
      sanitizePdfText('PROJET — ASSEMBLÉE NON CLÔTURÉE (DOCUMENT PROVISOIRE SANS VALEUR DE PV DÉFINITIF)'),
      105,
      y + 6.5,
      { align: 'center' },
    );
    y += 15;
  }

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.setFont("helvetica", "bold");
  doc.text(sanitizePdfText(`Date et heure : Le ${ag.date || '—'} à ${ag.time || '—'}`), 14, y);
  doc.text(sanitizePdfText(`Lieu de réunion : ${ag.location || '—'}`), 14, y + 5.5);
  doc.text(sanitizePdfText(`Président de séance : ${ag.presidentName || 'Élu en séance'}`), 14, y + 11);
  doc.text(sanitizePdfText(`Secrétaire de séance : ${ag.secretaryName || syndic?.name || 'Le Syndic'}`), 14, y + 16.5);
  if (ag.scrutineerName?.trim()) {
    doc.text(sanitizePdfText(`Scrutateur / Assesseur : ${ag.scrutineerName.trim()}`), 14, y + 22);
    y += 5.5;
  }

  // Quorum section
  y += 24;
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, 182, 24, 'F');
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text(sanitizePdfText(`CONSTATATION DU QUORUM LÉGAL (${agLawFr}) :`), 18, y + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    sanitizePdfText(
      `Tantièmes présents et représentés : ${presentTant} / ${totalTant} tantièmes (${attendancePct}%) — Seuil 1ère convocation : ${quorumReq} tantièmes.`,
    ),
    18,
    y + 12.5,
  );
  doc.setFont("helvetica", "bold");
  const canDeliberate = ag.quorumReached || convocationNum === 2;
  doc.setTextColor(canDeliberate ? 15 : 185, canDeliberate ? 118 : 28, canDeliberate ? 110 : 28);
  const quorumStatusLine = convocationNum === 2
    ? "-> 2ÈME CONVOCATION : L'Assemblée délibère valablement quel que soit le nombre de tantièmes présents."
    : ag.quorumReached
      ? "-> QUORUM ATTEINT : L'Assemblée peut valablement délibérer."
      : `-> QUORUM NON ATTEINT : Deuxième convocation requise (${legal.citations.agConvocationRefFr}).`;
  doc.text(sanitizePdfText(quorumStatusLine), 18, y + 19);

  // Feuille de présence
  y += 30;
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(sanitizePdfText(`FEUILLE DE PRÉSENCE (${legal.citations.agAttendanceRefFr}) :`), 14, y);
  y += 5;

  const attendees = ag.attendees || [];
  if (attendees.length === 0) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    doc.text(sanitizePdfText('Aucun copropriétaire inscrit sur la feuille de présence.'), 18, y + 3);
    y += 9;
  } else {
    // Table header
    doc.setFillColor(226, 232, 240);
    doc.rect(14, y, 182, 6.5, 'F');
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text('Lot', 16, y + 4.5);
    doc.text('Copropriétaire', 34, y + 4.5);
    doc.text('Tantièmes', 102, y + 4.5);
    doc.text('Statut / Mandataire', 126, y + 4.5);
    y += 7;
    doc.setFont("helvetica", "normal");
    for (const att of attendees) {
      ensureSpace(7);
      const statusText =
        att.status === 'present'
          ? 'Présent'
          : att.status === 'represented'
            ? `Représenté (${att.proxyHolderName || 'Mandataire'})`
            : 'Absent';
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(sanitizePdfText(String(att.apartmentNumber || '—')).slice(0, 12), 16, y + 4);
      doc.text(sanitizePdfText(String(att.residentName || '—')).slice(0, 34), 34, y + 4);
      doc.text(sanitizePdfText(`${att.tantiemes || 0}`), 102, y + 4);
      doc.text(sanitizePdfText(statusText).slice(0, 36), 126, y + 4);
      doc.setDrawColor(226, 232, 240);
      doc.line(14, y + 5.8, 196, y + 5.8);
      y += 6.2;
    }
    y += 3;
  }

  // Order of business
  ensureSpace(16);
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text('ORDRE DU JOUR :', 14, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  y += 5.5;
  (ag.agendaItems ?? []).forEach((item, index) => {
    const cleanItem = String(item || '').replace(/^\s*\d+[\.\-\)]\s*/, '').trim();
    const agendaLines = doc.splitTextToSize(sanitizePdfText(`${index + 1}. ${cleanItem}`), 174);
    ensureSpace(agendaLines.length * 4.8 + 2);
    doc.text(agendaLines, 18, y);
    y += agendaLines.length * 4.8 + 1.5;
  });

  // Resolutions & Votes
  y += 6;
  ensureSpace(16);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text('DÉLIBÉRATIONS ET VOTES DES RÉSOLUTIONS :', 14, y);
  y += 6;

  (ag.resolutions || []).forEach((res) => {
    doc.setFontSize(9.5);
    const titleLines = doc.splitTextToSize(
      sanitizePdfText(`Résolution N° ${res.number} : ${res.title}`),
      174,
    );
    doc.setFontSize(8);
    const metaText = [
      `Règle : ${formatAgMajorityLabel(res.majorityType)}`,
      res.budgetAmount !== undefined && res.budgetAmount > 0
        ? `Budget : ${Number(res.budgetAmount).toLocaleString('fr-MA')} MAD`
        : '',
    ]
      .filter(Boolean)
      .join('  |  ');
    const metaLines = doc.splitTextToSize(sanitizePdfText(metaText), 174);
    const descLines = res.description
      ? doc.splitTextToSize(sanitizePdfText(res.description), 174)
      : [];

    // Art. 16-8 / 16-10: record dissenting/abstaining owners and reserves
    const ballots = res.voterChoices ?? res.voters ?? [];
    const dissenters = ballots.filter((v) => {
      const c = v.choice || v.vote;
      return c === 'against' || c === 'abstain' || Boolean(v.comment?.trim());
    });
    const dissenterLines = dissenters.length > 0
      ? doc.splitTextToSize(
          sanitizePdfText(
            `Opposants / Abstentions / Réserves (Art. 16-8) : ${dissenters
              .map((v) => {
                const c = v.choice || v.vote;
                const tag = c === 'against' ? 'CONTRE' : c === 'abstain' ? 'ABST.' : 'POUR';
                const reserve = v.comment?.trim() ? ` — « ${v.comment.trim()} »` : '';
                return `${v.residentName} (Lot ${v.apartmentNumber}, ${v.tantiemes} t.) [${tag}]${reserve}`;
              })
              .join(' ; ')}`,
          ),
          174,
        )
      : [];

    const boxHeight =
      18 +
      titleLines.length * 4.5 +
      metaLines.length * 3.8 +
      descLines.length * 4.0 +
      (dissenterLines.length > 0 ? dissenterLines.length * 3.8 + 2.5 : 0);

    ensureSpace(boxHeight + 4);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(14, y, 182, boxHeight, 'FD');

    let curY = y + 5.5;
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(titleLines, 18, curY);
    curY += titleLines.length * 4.5;

    doc.setFont("helvetica", "italic");
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    doc.text(metaLines, 18, curY);
    curY += metaLines.length * 3.8 + 0.8;

    if (descLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.3);
      doc.setTextColor(30, 41, 59);
      doc.text(descLines, 18, curY);
      curY += descLines.length * 4.0 + 1;
    }

    // Separate vote tallies line and outcome line cleanly so text never overlaps
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.3);
    doc.setTextColor(15, 23, 42);
    doc.text(
      sanitizePdfText(
        `Votes : POUR : ${res.votesFor}  |  CONTRE : ${res.votesAgainst}  |  ABSTENTION : ${res.votesAbstain}`,
      ),
      18,
      curY + 1.5,
    );
    const statusLabel =
      res.status === 'approved'
        ? 'ADOPTÉE'
        : res.status === 'rejected'
          ? 'REJETÉE'
          : 'EN DÉLIBÉRATION';
    const [rCol, gCol, bCol] =
      res.status === 'approved'
        ? [15, 118, 110]
        : res.status === 'rejected'
          ? [185, 28, 28]
          : [180, 83, 9];
    doc.setTextColor(rCol, gCol, bCol);
    doc.text(sanitizePdfText(`RÉSULTAT : ${statusLabel}`), 192, curY + 1.5, { align: 'right' });
    curY += 6;

    if (dissenterLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.6);
      doc.setTextColor(71, 85, 105);
      doc.text(dissenterLines, 18, curY);
    }

    doc.setTextColor(15, 23, 42);
    y += boxHeight + 4;
  });

  if (ag.pvSummary?.trim()) {
    ensureSpace(22);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('OBSERVATIONS & SYNTHÈSE DU PROCÈS-VERBAL :', 14, y + 2);
    y += 7;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    const summaryLines = doc.splitTextToSize(sanitizePdfText(ag.pvSummary.trim()), 178);
    ensureSpace(summaryLines.length * 4.5 + 4);
    doc.text(summaryLines, 16, y);
    y += summaryLines.length * 4.5 + 4;
  }

  // Signatures
  y += 10;
  ensureSpace(26);
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(15, 23, 42);
  doc.text('Le Président de séance', 25, y);
  doc.text('Le Secrétaire de séance', 85, y);
  doc.text('Le Syndic', 150, y);

  doc.setFont("helvetica", "normal");
  doc.text('(Signature)', 25, y + 14);
  doc.text('(Signature)', 85, y + 14);
  doc.text('(Signature & Cachet)', 150, y + 14);

  const safeName = (building.name || 'Immeuble').replace(/\s+/g, '_');
  void saveOrSharePdf(doc, `PV_Assemblee_Generale_${safeName}_${ag.date || 'session'}.pdf`);
};

// 4B. GENERATE CONVOCATION & BLANK PROCURATION PDF
export const generateConvocationAgPDF = (ag: AssembleeGenerale, building: Building, syndic?: Syndic) => {
  const legal = getActiveLegalFramework();
  const agLawFr = ag.legalCitationFr || legal.citations.statuteShortFr;
  const noticeDays = legal.rules.convocationNoticeDays;
  const doc = new jsPDF();
  const convocationNum = ag.convocationNumber === 2 ? 2 : 1;
  const totalTant = ag.totalTantiemes || building.totalTantiemes || 1000;
  const quorumReq = ag.quorumRequired ?? Math.floor(totalTant / 2) + 1;

  let y = 16;
  const ensureSpace = (needed: number) => {
    if (y + needed > 274) {
      doc.addPage();
      y = 20;
    }
  };

  // Header
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, 210, 34, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text(
    sanitizePdfText(`CONVOCATION À L'ASSEMBLÉE GÉNÉRALE ${formatAgTypeLabel(ag.type)}`),
    105,
    14,
    { align: 'center' },
  );
  doc.setFontSize(9.5);
  doc.setFont("helvetica", "normal");
  doc.text(
    sanitizePdfText(
      `Copropriété : ${building.name} — ${building.address || ''} ${building.city || ''}`,
    ),
    105,
    22,
    { align: 'center' },
  );
  doc.text(
    sanitizePdfText(
      `${convocationNum === 2 ? '2ème convocation' : '1ère convocation'} · Conformité ${agLawFr} (${legal.citations.agConvocationRefFr})`,
    ),
    105,
    29,
    { align: 'center' },
  );

  y = 42;
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(sanitizePdfText(`Objet : ${ag.title || 'Assemblée Générale des Copropriétaires'}`), 14, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(sanitizePdfText(`Syndic convoquant : ${syndic?.name || 'Le Syndic'}`), 14, y);
  doc.text(sanitizePdfText(`Date d'émission : ${new Date().toLocaleDateString('fr-MA')}`), 196, y, { align: 'right' });
  y += 7;

  // Statutory convocation notice check
  const agTimestamp = Date.parse(ag.date || '');
  const daysUntilAg = Number.isFinite(agTimestamp)
    ? Math.floor((agTimestamp - Date.now()) / 86_400_000)
    : null;
  if (daysUntilAg !== null && daysUntilAg < noticeDays) {
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(217, 119, 6);
    doc.rect(14, y, 182, 11, 'FD');
    doc.setTextColor(146, 64, 14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.text(
      sanitizePdfText(
        `Rappel légal (${legal.citations.agConvocationRefFr}) : le délai légal de convocation est de ${noticeDays} jours francs (séance prévue dans ${Math.max(0, daysUntilAg)} jour(s)).`,
      ),
      18,
      y + 7,
    );
    y += 15;
  }

  // Meeting details box
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, 182, 26, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text('INFORMATIONS PRATIQUES DE LA SÉANCE :', 18, y + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(sanitizePdfText(`Date & Heure : Le ${ag.date || '—'} à ${ag.time || '—'}`), 18, y + 12.5);
  doc.text(sanitizePdfText(`Lieu : ${ag.location || '—'}`), 18, y + 18);
  doc.text(
    sanitizePdfText(
      convocationNum === 2
        ? "Quorum : 2ème convocation — l'assemblée délibérera valablement quel que soit le nombre de tantièmes présents (Art. 18)."
        : `Quorum requis (1ère convocation) : ${quorumReq} / ${totalTant} tantièmes (> 50%).`,
    ),
    18,
    y + 23.5,
  );
  y += 32;

  // Agenda & Draft resolutions
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text('ORDRE DU JOUR ET PROJETS DE RÉSOLUTIONS :', 14, y);
  y += 6;

  (ag.resolutions || []).forEach((res) => {
    const titleLines = doc.splitTextToSize(
      sanitizePdfText(`Résolution N° ${res.number} : ${res.title}`),
      174,
    );
    const metaLine = sanitizePdfText(
      `Majorité requise : ${formatAgMajorityLabel(res.majorityType)}${
        res.budgetAmount && res.budgetAmount > 0
          ? `  |  Budget proposé : ${Number(res.budgetAmount).toLocaleString('fr-MA')} MAD`
          : ''
      }`,
    );
    const descLines = res.description
      ? doc.splitTextToSize(sanitizePdfText(res.description), 174)
      : [];
    const blockH = 10 + titleLines.length * 4.5 + descLines.length * 4.0;
    ensureSpace(blockH + 4);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(titleLines, 18, y);
    y += titleLines.length * 4.5;
    doc.setFont("helvetica", "italic");
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    doc.text(metaLine, 18, y);
    y += 4.2;
    if (descLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      doc.setTextColor(30, 41, 59);
      doc.text(descLines, 18, y);
      y += descLines.length * 4.0 + 1;
    }
    y += 3;
  });

  // Detachable blank Procuration / Pouvoir form (Art. 16-6)
  ensureSpace(78);
  y += 4;
  doc.setDrawColor(148, 163, 184);
  doc.setLineDashPattern([2, 2], 0);
  doc.line(14, y, 196, y);
  doc.setLineDashPattern([], 0);
  y += 6;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, 182, 64, 'FD');
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(sanitizePdfText(`POUVOIR / PROCURATION (${agLawFr} · ${legal.citations.agProxyRefFr})`), 105, y + 7, { align: 'center' });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text('Je soussigné(e) : ________________________________________________   CIN : ___________________', 18, y + 16);
  doc.text(
    sanitizePdfText(`Copropriétaire du lot N° : ___________  dans la copropriété ${building.name},`),
    18,
    y + 23,
  );
  doc.text('Donne par la présente pouvoir à M. / Mme : _________________________________________________', 18, y + 30);
  doc.text(
    sanitizePdfText(`Pour me représenter à l'Assemblée Générale du ${ag.date || '___/___/_____'} et prendre part à tous votes.`),
    18,
    y + 37,
  );
  doc.setFont("helvetica", "italic");
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    sanitizePdfText(
      `Rappel (${legal.citations.agProxyRefFr}) : Un mandataire ne peut détenir plus de ${legal.rules.maxProxiesPerHolder} procuration(s) ni cumuler plus de ${legal.rules.maxProxyTantiemesSharePercent}% des voix.`,
    ),
    18,
    y + 44,
  );
  doc.text(
    sanitizePdfText('Le syndic, son conjoint et ses préposés ne peuvent recevoir de procuration.'),
    18,
    y + 48.5,
  );
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Fait à ________________, le ___/___/20___', 18, y + 58);
  doc.text('Signature précédée de « Bon pour pouvoir »', 192, y + 58, { align: 'right' });

  const safeName = (building.name || 'Immeuble').replace(/\s+/g, '_');
  void saveOrSharePdf(doc, `Convocation_AG_${safeName}_${ag.date || 'session'}.pdf`);
};

// 5. GENERATE TRANSACTION ACCOUNTING VOUCHER (PIÈCE COMPTABLE)
export const generateTransactionVoucherPDF = (
  trx: Transaction,
  building: Building,
  syndic?: Syndic
) => {
  const legal = getActiveLegalFramework();
  const doc = new jsPDF();
  const isIncome = isIncomeTransaction(trx);
  const absAmount = Math.abs(trx.amount);

  // Top header banner
  doc.setFillColor(isIncome ? 13 : 30, isIncome ? 148 : 41, isIncome ? 136 : 59); // Teal 600 or Slate 800
  doc.rect(0, 0, 210, 36, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(
    isIncome ? "PIÈCE COMPTABLE : REÇU D'ENCAISSEMENT" : "PIÈCE COMPTABLE : BORDEREAU DE DÉPENSE",
    14,
    20
  );
  doc.setFontSize(8.5);
  doc.setFont("helvetica", "normal");
  doc.text(sanitizePdfText(`Conformité Comptabilité Syndic · ${legal.citations.accountingRefFr}`), 14, 27);

  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text(sanitizePdfText(`Réf Écriture : ${trx.id}`), 145, 16);
  doc.setFont("helvetica", "normal");
  doc.text(`Date : ${new Date(trx.date).toLocaleDateString('fr-MA')}`, 145, 22);
  doc.text(sanitizePdfText(`Fonds : ${trx.fundType === 'reserve' ? `FONDS DE RÉSERVE (${legal.citations.reserveFundRefFr})` : 'COMPTE COURANT'}`), 145, 28);

  // General details
  doc.setTextColor(15, 23, 42);
  let y = 48;

  // Syndic & Copropriété box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.rect(14, y, 88, 38, 'FD');

  doc.setFontSize(9.5);
  doc.setFont("helvetica", "bold");
  doc.text("SYNDICAT DES COPROPRIÉTAIRES :", 18, y + 7);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text(sanitizePdfText(`Résidence : ${building.name}`), 18, y + 14);
  doc.text(sanitizePdfText(`Adresse : ${building.address}, ${building.city}`), 18, y + 20);
  doc.text(sanitizePdfText(`Gestionnaire : ${syndic?.name || building.managerName || 'Syndic'}`), 18, y + 26);
  if (building.bankName) doc.text(sanitizePdfText(`Banque : ${building.bankName}`), 18, y + 32);

  // Third party box (Prestataire ou Copropriétaire)
  doc.rect(108, y, 88, 38, 'FD');
  doc.setFontSize(9.5);
  doc.setFont("helvetica", "bold");
  doc.text(isIncome ? "PAYEUR / COPROPRIÉTAIRE :" : "BÉNÉFICIAIRE / PRESTATAIRE :", 112, y + 7);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text(sanitizePdfText(`Nom : ${trx.thirdPartyName || (isIncome ? 'Copropriétaire' : 'Fournisseur')}`), 112, y + 14);
  if (trx.thirdPartyIce) {
    doc.text(sanitizePdfText(`ICE (Entr.) : ${trx.thirdPartyIce}`), 112, y + 20);
  } else if (trx.lotNumber) {
    doc.text(sanitizePdfText(`Lot / Apt : ${trx.lotNumber}`), 112, y + 20);
  }
  doc.text(sanitizePdfText(`Mode : ${trx.paymentMethod ? trx.paymentMethod.toUpperCase() : 'VIREMENT'}`), 112, y + 26);
  if (trx.reference) {
    doc.text(sanitizePdfText(`Réf / Chèque N° : ${trx.reference}`), 112, y + 32);
  }

  // Voucher details box
  y = 94;
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, 182, 9, 'F');
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("DÉTAIL DE L'OPÉRATION COMPTABLE", 18, y + 6);
  doc.text("MONTANT NET", 155, y + 6);

  y += 18;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(sanitizePdfText(trx.description), 18, y);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(currencyFormatter.format(absAmount), 155, y);

  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(sanitizePdfText(`Catégorie comptable : ${trx.category || 'Général'}`), 18, y);
  if (trx.documentType || trx.invoiceNumber) {
    doc.text(
      sanitizePdfText(`Pièce justificative : ${trx.documentType ? trx.documentType.toUpperCase() : 'PIÈCE'} ${
        trx.invoiceNumber ? 'N° ' + trx.invoiceNumber : ''
      }`),
      18,
      y + 6
    );
    y += 6;
  }
  if (trx.notes) {
    doc.text(sanitizePdfText(`Observations / Résolution : ${trx.notes}`), 18, y + 6);
    y += 6;
  }

  // Amount in letters box
  y += 14;
  doc.setFillColor(254, 252, 232); // Amber 50
  doc.setDrawColor(254, 240, 138); // Amber 200
  doc.rect(14, y, 182, 18, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("MONTANT TOTAL ARRETÉ EN TOUTES LETTRES :", 18, y + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(numberToFrenchWords(absAmount), 18, y + 12);

  // Legal declaration
  y += 26;
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  const legalLines = doc.splitTextToSize(
    sanitizePdfText(
      `Le présent document tient lieu de justificatif d'écriture comptable pour le syndicat des copropriétaires conformément aux dispositions de la ${legal.citations.statuteFullTitleFr}.`,
    ),
    182,
  );
  doc.text(legalLines, 14, y);

  // Signatures
  y += 18;
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, 56, 32);
  doc.rect(77, y, 56, 32);
  doc.rect(140, y, 56, 32);

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text("VISA DU SYNDIC", 18, y + 6);
  doc.text("BÉNÉFICIAIRE / TIERS", 81, y + 6);
  doc.text("CONSEIL SYNDICAL", 144, y + 6);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text("(Cachet et Signature)", 18, y + 26);
  doc.text("(Émargement / Reçu)", 81, y + 26);
  doc.text("(Vérification comptes)", 144, y + 26);

  void saveOrSharePdf(doc, `Piece_Comptable_${trx.id}_${trx.date.split('T')[0]}.pdf`);
};

// Helper to trigger browser download or native Share Sheet of a UTF-8 CSV file (with BOM for Excel compatibility)
const downloadCSVFile = (csvContent: string, fileName: string) => {
  const bom = '\uFEFF';
  const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8;' });
  void saveOrShareBlob(blob, fileName, fileName);
};

export const escapeCSVCell = (value: string | number | undefined | null): string => {
  if (value === null || value === undefined) return '""';
  const str = String(value)
    .replace(/^(?=[\s\t\r]*[=+\-@]|[\t\r])/, "'")
    .replace(/"/g, '""');
  return `"${str}"`;
};

const COPRO_TYPE_LABELS: Record<string, string> = {
  apartment: 'Appartement',
  duplex: 'Duplex / Penthouse',
  commercial: 'Local Commercial',
  parking: 'Parking',
  box: 'Box / Garage',
};

// 6. EXPORT RESIDENT LIST AS CSV
export const exportResidentsCSV = (building: Building) => {
  const aptByResidentId = new Map<string, Apartment>();
  building.apartments.forEach((apt) => {
    if (apt.ownerId) aptByResidentId.set(apt.ownerId, apt);
    if (apt.tenantId) aptByResidentId.set(apt.tenantId, apt);
  });
  building.residents.forEach((res) => {
    if (res.apartmentId && !aptByResidentId.has(res.id)) {
      const found = building.apartments.find((a) => a.id === res.apartmentId);
      if (found) aptByResidentId.set(res.id, found);
    }
  });

  const headers = [
    'Immeuble',
    'Ville',
    'Nom Complet',
    'N° CIN',
    'Qualité / Rôle',
    'Lot Assigné',
    'Étage',
    'Superficie (m²)',
    `Tantièmes (/${building.totalTantiemes || 1000})`,
    'Cotisation Mensuelle (MAD)',
    'Email',
    'Téléphone',
    'Accès Portail Actif',
  ];

  const rows = building.residents.map((res) => {
    const apt = aptByResidentId.get(res.id);
    return [
      building.name,
      building.city,
      res.name,
      res.cin || 'Non renseigné',
      res.isOwner ? 'Copropriétaire' : 'Locataire',
      apt ? `Lot ${apt.number}` : 'Non assigné',
      apt ? String(apt.floor) : '-',
      apt ? String(apt.area) : '-',
      apt ? String(apt.tantiemes || 100) : '-',
      apt ? String(apt.monthlyFees || building.monthlySyndicFees || 0) : '-',
      res.email,
      res.phone,
      res.hasAccount ? 'Oui' : 'Non',
    ].map(escapeCSVCell).join(';');
  });

  const csvContent = [headers.map(escapeCSVCell).join(';'), ...rows].join('\r\n');
  const dateStr = new Date().toISOString().split('T')[0];
  const safeName = building.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  downloadCSVFile(csvContent, `Registre_Residents_${safeName}_${dateStr}.csv`);
};

// 7. EXPORT RESIDENT LIST AS OFFICIAL PDF REPORT
export const exportResidentsPDF = (building: Building, syndic?: Syndic) => {
  const legal = getActiveLegalFramework();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;
  const pageHeight = 210;

  const aptByResidentId = new Map<string, Apartment>();
  building.apartments.forEach((apt) => {
    if (apt.ownerId) aptByResidentId.set(apt.ownerId, apt);
    if (apt.tenantId) aptByResidentId.set(apt.tenantId, apt);
  });
  building.residents.forEach((res) => {
    if (res.apartmentId && !aptByResidentId.has(res.id)) {
      const found = building.apartments.find((a) => a.id === res.apartmentId);
      if (found) aptByResidentId.set(res.id, found);
    }
  });

  const totalResidents = building.residents.length;
  const ownersCount = building.residents.filter((r) => r.isOwner).length;
  const tenantsCount = totalResidents - ownersCount;
  const assignedCount = building.residents.filter((r) => aptByResidentId.has(r.id)).length;
  const issueDate = new Date().toLocaleDateString('fr-MA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const drawHeader = (pageNumber: number) => {
    doc.setFillColor(15, 118, 110); // Teal 700
    doc.rect(0, 0, pageWidth, 28, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(sanitizePdfText(`REGISTRE OFFICIEL DES COPROPRIÉTAIRES ET RÉSIDENTS (${legal.citations.statuteShortFr})`), 14, 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(
      `Copropriété : ${sanitizePdfText(building.name)} — ${sanitizePdfText(building.address)}, ${sanitizePdfText(building.city)}`,
      14,
      19
    );
    doc.text(
      `Syndic : ${sanitizePdfText(syndic?.name || building.managerName || 'Syndicat des Copropriétaires')}`,
      14,
      24
    );

    doc.setFont('helvetica', 'bold');
    doc.text(`Édité le : ${issueDate}`, pageWidth - 14, 13, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.text(`Page ${pageNumber}`, pageWidth - 14, 21, { align: 'right' });
  };

  drawHeader(1);

  // Summary KPI Strip
  let y = 34;
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, pageWidth - 28, 14, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`Total Résidents : ${totalResidents}`, 20, y + 8.5);
  doc.text(`Copropriétaires : ${ownersCount}`, 80, y + 8.5);
  doc.text(`Locataires : ${tenantsCount}`, 140, y + 8.5);
  doc.text(`Lots rattachés : ${assignedCount} / ${totalResidents}`, 195, y + 8.5);

  // Table Header
  y += 20;
  const drawTableHeader = (topY: number) => {
    doc.setFillColor(30, 41, 59); // Slate 800
    doc.rect(14, topY, pageWidth - 28, 9, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('N°', 17, topY + 6);
    doc.text('NOM COMPLET', 28, topY + 6);
    doc.text('CIN', 86, topY + 6);
    doc.text('STATUT', 112, topY + 6);
    doc.text('LOT / ÉTAGE', 142, topY + 6);
    doc.text('TANTIÈMES', 176, topY + 6);
    doc.text('TÉLÉPHONE', 204, topY + 6);
    doc.text('EMAIL', 238, topY + 6);
    return topY + 9;
  };

  y = drawTableHeader(y);
  let pageNum = 1;

  building.residents.forEach((res, idx) => {
    if (y > pageHeight - 24) {
      doc.addPage();
      pageNum++;
      drawHeader(pageNum);
      y = drawTableHeader(34);
    }

    const apt = aptByResidentId.get(res.id);
    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(14, y, pageWidth - 28, 8, 'F');
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(14, y + 8, pageWidth - 14, y + 8);

    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(String(idx + 1), 17, y + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.text(sanitizePdfText(res.name).slice(0, 30), 28, y + 5.5);

    doc.setFont('helvetica', 'normal');
    doc.text(sanitizePdfText(res.cin) || '-', 86, y + 5.5);

    doc.setTextColor(res.isOwner ? 15 : 3, res.isOwner ? 118 : 105, res.isOwner ? 110 : 161);
    doc.setFont('helvetica', 'bold');
    doc.text(res.isOwner ? 'Copropriétaire' : 'Locataire', 112, y + 5.5);

    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.text(apt ? `Lot ${sanitizePdfText(apt.number)} (Ét. ${apt.floor})` : 'Non assigné', 142, y + 5.5);

    doc.setFont('helvetica', 'normal');
    doc.text(apt ? `${apt.tantiemes || 100} / ${building.totalTantiemes || 1000}` : '-', 176, y + 5.5);
    doc.text(sanitizePdfText(res.phone) || '-', 204, y + 5.5);
    doc.text((sanitizePdfText(res.email) || '-').slice(0, 28), 238, y + 5.5);

    y += 8;
  });

  // Footer
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    sanitizePdfText(`Document officiel généré pour le reporting syndic — ${building.name} (${building.city}) — ${legal.citations.statuteShortFr}`),
    pageWidth / 2,
    pageHeight - 8,
    { align: 'center' }
  );

  const dateStr = new Date().toISOString().split('T')[0];
  const safeName = building.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  void saveOrSharePdf(doc, `Registre_Residents_${safeName}_${dateStr}.pdf`);
};

// 8. EXPORT APARTMENT INVENTORY AS CSV
export const exportApartmentsCSV = (building: Building, residents?: Resident[]) => {
  const allResidents = residents || building.residents || [];
  const residentMap = new Map<string, Resident>(allResidents.map((r) => [r.id, r]));

  const buildingTantiemesBase = building.totalTantiemes || 1000;

  const headers = [
    'Immeuble',
    'Ville',
    'N° Lot',
    'Type de Bien',
    'Étage',
    'Superficie (m²)',
    `Quote-part Tantièmes (/${buildingTantiemesBase})`,
    'Cotisation Mensuelle (MAD)',
    'Statut Occupation',
    'Copropriétaire',
    'Téléphone Copropriétaire',
    'CIN Copropriétaire',
    'Locataire',
    'Téléphone Locataire',
  ];

  const rows = building.apartments.map((apt) => {
    const owner = apt.ownerId ? residentMap.get(apt.ownerId) : undefined;
    const tenant = apt.tenantId ? residentMap.get(apt.tenantId) : undefined;
    const isOccupied = Boolean(owner || tenant);

    return [
      building.name,
      building.city,
      apt.number,
      COPRO_TYPE_LABELS[apt.coproType || 'apartment'] || 'Appartement',
      String(apt.floor),
      String(apt.area),
      String(apt.tantiemes || 0),
      String(apt.monthlyFees || building.monthlySyndicFees || 0),
      isOccupied ? 'Assigné / Occupé' : 'Vacant / Non assigné',
      owner ? owner.name : 'Non assigné',
      owner ? owner.phone : '-',
      owner?.cin || '-',
      tenant ? tenant.name : '-',
      tenant ? tenant.phone : '-',
    ].map(escapeCSVCell).join(';');
  });

  // Add a summary footer row
  const totalArea = building.apartments.reduce((s, a) => s + (a.area || 0), 0);
  const totalTantiemes = building.apartments.reduce((s, a) => s + (a.tantiemes || 0), 0);
  const totalMonthlyFees = building.apartments.reduce(
    (s, a) => s + (a.monthlyFees || building.monthlySyndicFees || 0),
    0
  );

  const summaryRow = [
    'TOTAL IMMEUBLE',
    building.city,
    `${building.apartments.length} lots`,
    '-',
    '-',
    `${totalArea} m²`,
    `${totalTantiemes} / ${buildingTantiemesBase}`,
    `${totalMonthlyFees} MAD`,
    '-',
    '-',
    '-',
    '-',
    '-',
    '-',
  ].map(escapeCSVCell).join(';');

  const csvContent = [headers.map(escapeCSVCell).join(';'), ...rows, summaryRow].join('\r\n');
  const dateStr = new Date().toISOString().split('T')[0];
  const safeName = building.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  downloadCSVFile(csvContent, `Inventaire_Lots_Tantiemes_${safeName}_${dateStr}.csv`);
};

// 9. EXPORT APARTMENT INVENTORY AS OFFICIAL PDF REPORT
export const exportApartmentsPDF = (
  building: Building,
  residents?: Resident[],
  syndic?: Syndic
) => {
  const legal = getActiveLegalFramework();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;
  const pageHeight = 210;

  const allResidents = residents || building.residents || [];
  const residentMap = new Map<string, Resident>(allResidents.map((r) => [r.id, r]));

  const buildingTantiemesBase = building.totalTantiemes || 1000;
  const totalLots = building.apartments.length;
  const occupiedLots = building.apartments.filter((a) => a.ownerId || a.tenantId).length;
  const totalArea = building.apartments.reduce((sum, a) => sum + (a.area || 0), 0);
  const totalTantiemes = building.apartments.reduce((sum, a) => sum + (a.tantiemes || 0), 0);
  const totalMonthlyFees = building.apartments.reduce(
    (sum, a) => sum + (a.monthlyFees || building.monthlySyndicFees || 0),
    0
  );

  const issueDate = new Date().toLocaleDateString('fr-MA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const drawHeader = (pageNumber: number) => {
    doc.setFillColor(15, 118, 110); // Teal 700
    doc.rect(0, 0, pageWidth, 28, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(
      sanitizePdfText(`ÉTAT DESCRIPTIF DE DIVISION & INVENTAIRE DES LOTS DE COPROPRIÉTÉ (${legal.citations.statuteShortFr})`),
      14,
      12
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(
      `Copropriété : ${sanitizePdfText(building.name)} — ${sanitizePdfText(building.address)}, ${sanitizePdfText(building.city)}`,
      14,
      19
    );
    doc.text(
      `Syndic : ${sanitizePdfText(syndic?.name || building.managerName || 'Syndicat des Copropriétaires')}`,
      14,
      24
    );

    doc.setFont('helvetica', 'bold');
    doc.text(`Édité le : ${issueDate}`, pageWidth - 14, 13, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.text(`Page ${pageNumber}`, pageWidth - 14, 21, { align: 'right' });
  };

  drawHeader(1);

  // Summary KPI Strip
  let y = 34;
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, pageWidth - 28, 14, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`Total Lots : ${totalLots} (${occupiedLots} occupés)`, 18, y + 8.5);
  doc.text(`Superficie Totale : ${totalArea} m²`, 82, y + 8.5);
  doc.text(`Total Tantièmes : ${totalTantiemes} / ${buildingTantiemesBase}`, 145, y + 8.5);
  doc.text(
    `Budget Mensuel Global : ${currencyFormatter.format(totalMonthlyFees)}`,
    210,
    y + 8.5
  );

  // Table Header
  y += 20;
  const drawTableHeader = (topY: number) => {
    doc.setFillColor(30, 41, 59); // Slate 800
    doc.rect(14, topY, pageWidth - 28, 9, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('N° LOT', 17, topY + 6);
    doc.text('TYPE DE BIEN', 42, topY + 6);
    doc.text('ÉTAGE', 80, topY + 6);
    doc.text('SURFACE', 100, topY + 6);
    doc.text('TANTIÈMES', 125, topY + 6);
    doc.text('COTISATION', 154, topY + 6);
    doc.text('COPROPRIÉTAIRE', 188, topY + 6);
    doc.text('LOCATAIRE', 240, topY + 6);
    return topY + 9;
  };

  y = drawTableHeader(y);
  let pageNum = 1;

  building.apartments.forEach((apt, idx) => {
    if (y > pageHeight - 28) {
      doc.addPage();
      pageNum++;
      drawHeader(pageNum);
      y = drawTableHeader(34);
    }

    const owner = apt.ownerId ? residentMap.get(apt.ownerId) : undefined;
    const tenant = apt.tenantId ? residentMap.get(apt.tenantId) : undefined;

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(14, y, pageWidth - 28, 8, 'F');
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(14, y + 8, pageWidth - 14, y + 8);

    doc.setTextColor(15, 118, 110);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(`Lot ${sanitizePdfText(apt.number)}`, 17, y + 5.5);

    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(COPRO_TYPE_LABELS[apt.coproType || 'apartment'] || 'Appartement', 42, y + 5.5);
    doc.text(apt.floor === 0 ? 'RDC' : `Étage ${apt.floor}`, 80, y + 5.5);
    doc.text(`${apt.area} m²`, 100, y + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.text(`${apt.tantiemes || 0} / ${buildingTantiemesBase}`, 125, y + 5.5);
    doc.text(
      currencyFormatter.format(apt.monthlyFees || building.monthlySyndicFees || 0),
      154,
      y + 5.5
    );

    doc.setFont('helvetica', owner ? 'bold' : 'normal');
    doc.setTextColor(owner ? 15 : 148, owner ? 23 : 163, owner ? 42 : 184);
    doc.text(owner ? sanitizePdfText(owner.name).slice(0, 25) : 'Non assigné', 188, y + 5.5);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(tenant ? sanitizePdfText(tenant.name).slice(0, 22) : '---', 240, y + 5.5);

    y += 8;
  });

  // Totals Footer Row
  if (y > pageHeight - 24) {
    doc.addPage();
    pageNum++;
    drawHeader(pageNum);
    y = 34;
  }

  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, pageWidth - 28, 9, 'F');
  doc.setDrawColor(15, 118, 110);
  doc.line(14, y, pageWidth - 14, y);
  doc.line(14, y + 9, pageWidth - 14, y + 9);

  doc.setTextColor(15, 118, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(`TOTAL (${totalLots} LOTS)`, 17, y + 6);
  doc.text(`${totalArea} m²`, 100, y + 6);
  doc.text(`${totalTantiemes} / ${buildingTantiemesBase}`, 125, y + 6);
  doc.text(currencyFormatter.format(totalMonthlyFees), 154, y + 6);

  // Legal Footer
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(
    sanitizePdfText(`Inventaire officiel des lots et quotes-parts d'indivision — ${building.name} (${building.city}) — Conforme ${legal.citations.statuteShortFr}`),
    pageWidth / 2,
    pageHeight - 8,
    { align: 'center' }
  );

  const dateStr = new Date().toISOString().split('T')[0];
  const safeName = building.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  void saveOrSharePdf(doc, `Inventaire_Lots_Tantiemes_${safeName}_${dateStr}.pdf`);
};

/**
 * Generates an official printable PDF Access Sheet (Fiche d'Identifiants d'Accès)
 * for a Resident (Copropriétaire or Locataire), issued by the Syndic.
 */
export const exportResidentCredentialsPDF = (
  resident: Resident,
  building: Building,
  apartmentNumber?: string,
  syndic?: Syndic | null
) => {
  const legal = getActiveLegalFramework();
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const issueDate = new Date().toLocaleDateString('fr-MA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  // Top Header Banner
  doc.setFillColor(15, 118, 110); // Teal 700
  doc.rect(0, 0, 210, 42, 'F');
  doc.setFillColor(245, 158, 11); // Amber 500 accent line
  doc.rect(0, 42, 210, 2, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(
    sanitizePdfText(`ROYAUME DU MAROC · SYNDICAT DES COPROPRIÉTAIRES (${legal.citations.statuteShortFr})`),
    105,
    13,
    { align: 'center' }
  );

  doc.setFontSize(17);
  doc.text("FICHE OFFICIELLE D'IDENTIFIANTS D'ACCÈS", 105, 24, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Portail Numérique Copropriétaire & Résident — SyndicUnion Maroc', 105, 32, {
    align: 'center',
  });
  doc.setFontSize(8.5);
  doc.text(`Document confidentiel émis le ${issueDate}`, 105, 38, { align: 'center' });

  let y = 54;

  // Building & Syndic Info Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, 182, 34, 'FD');

  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, 182, 8, 'F');
  doc.setTextColor(15, 118, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('1. IDENTIFICATION DE LA COPROPRIÉTÉ & DU SYNDIC GESTIONNAIRE', 18, y + 5.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(`Résidence / Immeuble : ${sanitizePdfText(building.name)}`, 18, y + 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Adresse : ${sanitizePdfText(building.address)}, ${sanitizePdfText(building.city)}`, 18, y + 20);
  doc.text(
    `Cabinet Syndic : ${sanitizePdfText(syndic?.name || building.managerName || 'Syndic de la Copropriété')}`,
    18,
    y + 26
  );
  if (syndic?.phone || building.managerPhone) {
    doc.text(
      `Contact Syndic : ${sanitizePdfText(syndic?.phone || building.managerPhone)}`,
      120,
      y + 26
    );
  }

  y += 42;

  // Resident & Lot Details Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, 182, 36, 'FD');

  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, 182, 8, 'F');
  doc.setTextColor(15, 118, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('2. TITULAIRE DU COMPTE & LOT RATTACHÉ', 18, y + 5.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.text(`Nom & Prénom : ${sanitizePdfText(resident.name)}`, 18, y + 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Qualité : ${resident.isOwner ? 'Copropriétaire Titulaire' : 'Locataire Occupant'}`,
    18,
    y + 22
  );
  doc.text(`Téléphone GSM : ${sanitizePdfText(resident.phone) || 'Non renseigné'}`, 18, y + 29);

  doc.setFont('helvetica', 'bold');
  doc.text(
    `Lot / Appartement : ${apartmentNumber ? `Lot ${sanitizePdfText(apartmentNumber)}` : 'Rattaché à la résidence'}`,
    115,
    y + 15
  );
  doc.setFont('helvetica', 'normal');
  doc.text(`N° CIN : ${sanitizePdfText(resident.cin) || 'Non renseigné'}`, 115, y + 22);
  doc.text(`Email : ${sanitizePdfText(resident.email)}`, 115, y + 29);

  y += 44;

  // Credentials Block (Highlighted Dark Slate / Emerald Accent)
  doc.setFillColor(15, 23, 42); // Slate 900
  doc.rect(14, y, 182, 48, 'F');
  doc.setDrawColor(15, 118, 110);
  doc.setLineWidth(0.6);
  doc.rect(14, y, 182, 48, 'S');
  doc.setLineWidth(0.2);

  doc.setTextColor(45, 212, 191); // Teal 400
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('3. VOS IDENTIFIANTS DE CONNEXION PERSONNELS (ESPACE RÉSIDENT)', 20, y + 9);

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Adresse du Portail :', 20, y + 18);
  doc.setTextColor(255, 255, 255);
  doc.setFont('courier', 'bold');
  doc.text(`${window.location.origin}/login`, 78, y + 18);

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.text('Identifiant (Email ou CIN) :', 20, y + 27);
  doc.setTextColor(253, 224, 71); // Amber 300
  doc.setFont('courier', 'bold');
  doc.setFontSize(10.5);
  doc.text(
    `${sanitizePdfText(resident.email)}${resident.cin ? `  (ou CIN : ${sanitizePdfText(resident.cin)})` : ''}`,
    78,
    y + 27
  );

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Mot de passe temporaire :', 20, y + 38);

  // Password Pill Box
  doc.setFillColor(30, 41, 59);
  doc.setDrawColor(52, 211, 153);
  doc.rect(78, y + 32, 75, 9, 'FD');
  doc.setTextColor(110, 231, 183);
  doc.setFont('courier', 'bold');
  doc.setFontSize(12);
  doc.text(
    resident.generatedPassword || resident.invitationCode || resident.invitationToken || '—',
    83,
    y + 38
  );

  y += 56;

  // Mandatory First-Login Security Notice
  doc.setFillColor(255, 251, 235); // Amber 50
  doc.setDrawColor(251, 191, 36); // Amber 400
  doc.rect(14, y, 182, 24, 'FD');

  doc.setTextColor(180, 83, 9);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(
    'IMPORTANT — SÉCURISATION DE VOTRE COMPTE À LA PREMIÈRE CONNEXION :',
    18,
    y + 7
  );
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(120, 53, 15);
  doc.setFontSize(8.5);
  doc.text(
    "1. Lors de votre première connexion avec ce mot de passe temporaire, la plateforme vous demandera",
    18,
    y + 13.5
  );
  doc.text(
    "   obligatoirement de choisir un nouveau mot de passe personnel et confidentiel.",
    18,
    y + 18.5
  );

  y += 32;

  // Services Available in Resident Portal
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, 182, 34, 'FD');

  doc.setTextColor(15, 118, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('SERVICES DISPONIBLES SUR VOTRE ESPACE COPROPRIÉTAIRE :', 18, y + 7);

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('• Consultation de vos appels de charges et envoi de justificatifs de virement.', 18, y + 14);
  doc.text(sanitizePdfText(`• Téléchargement immédiat de vos Quittances Officielles de Copropriété (${legal.citations.statuteShortFr}).`), 18, y + 20);
  doc.text('• Vote numérique pondéré par tantièmes aux Assemblées Générales (AGO / AGE).', 18, y + 26);
  doc.text('• Déclaration et suivi photo des incidents de maintenance & messagerie de l’immeuble.', 18, y + 31);

  // Footer
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Fiche d'accès individuelle générée par le Syndic — ${sanitizePdfText(building.name)} (${sanitizePdfText(building.city)}) — SyndicUnion Maroc`,
    105,
    286,
    { align: 'center' }
  );

  const safeName = resident.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  void saveOrSharePdf(doc, `Fiche_Acces_Resident_${safeName}.pdf`);
};

/**
 * Generates an official printable PDF Access Sheet (Fiche d'Identifiants d'Accès Prestataire)
 * for a Service Provider (Prestataire Agréé), issued by the Syndic.
 */
export const exportPrestataireCredentialsPDF = (
  prestataire: Prestataire,
  building: Building,
  syndic?: Syndic | null
) => {
  const legal = getActiveLegalFramework();
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const issueDate = new Date().toLocaleDateString('fr-MA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  // Top Header Banner
  doc.setFillColor(15, 23, 42); // Slate 900
  doc.rect(0, 0, 210, 42, 'F');
  doc.setFillColor(245, 158, 11); // Amber 500
  doc.rect(0, 42, 210, 2.5, 'F');

  doc.setTextColor(253, 224, 71);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(
    sanitizePdfText(`ROYAUME DU MAROC · GESTION TECHNIQUE DE COPROPRIÉTÉ (${legal.citations.statuteShortFr})`),
    105,
    13,
    { align: 'center' }
  );

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16.5);
  doc.text("FICHE D'ACCÈS — PORTAIL PRESTATAIRE AGRÉÉ", 105, 24, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Espace Partenaire Technique & Suivi des Bons d’Intervention', 105, 32, {
    align: 'center',
  });
  doc.setFontSize(8.5);
  doc.text(`Accréditation délivrée le ${issueDate}`, 105, 38, { align: 'center' });

  let y = 54;

  // Box 1: Syndic & Copropriété
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, 182, 32, 'FD');

  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, 182, 8, 'F');
  doc.setTextColor(15, 118, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('1. CABINET SYNDIC DONNEUR D’ORDRE & RÉSIDENCE RATTACHÉE', 18, y + 5.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(`Résidence / Immeuble : ${sanitizePdfText(building.name)} (${sanitizePdfText(building.city)})`, 18, y + 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Adresse du site : ${sanitizePdfText(building.address)}, ${sanitizePdfText(building.city)}`, 18, y + 20);
  doc.text(
    `Syndic Gestionnaire : ${sanitizePdfText(syndic?.name || building.managerName || 'Bureau du Syndic')}`,
    18,
    y + 26
  );

  y += 40;

  // Box 2: Prestataire Details
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, 182, 36, 'FD');

  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, 182, 8, 'F');
  doc.setTextColor(15, 118, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('2. IDENTIFICATION DE L’ENTREPRISE / ARTISAN AGRÉÉ', 18, y + 5.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.text(`Raison Sociale : ${sanitizePdfText(prestataire.name)}`, 18, y + 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Responsable Technique : ${sanitizePdfText(prestataire.contactPerson) || 'Non spécifié'}`, 18, y + 22);
  doc.text(`Téléphone / Astreinte : ${sanitizePdfText(prestataire.phone)}`, 18, y + 29);

  doc.setFont('helvetica', 'bold');
  doc.text(`Spécialité : ${sanitizePdfText(prestataire.category).toUpperCase()}`, 115, y + 15);
  doc.setFont('helvetica', 'normal');
  doc.text(`N° ICE : ${sanitizePdfText(prestataire.ice) || 'Enregistré'}`, 115, y + 22);
  doc.text(`N° RC : ${sanitizePdfText(prestataire.rc) || 'Enregistré'}`, 115, y + 29);

  y += 44;

  // Box 3: Credentials Block
  doc.setFillColor(15, 23, 42);
  doc.rect(14, y, 182, 48, 'F');
  doc.setDrawColor(245, 158, 11);
  doc.setLineWidth(0.6);
  doc.rect(14, y, 182, 48, 'S');
  doc.setLineWidth(0.2);

  doc.setTextColor(253, 224, 71);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('3. VOS IDENTIFIANTS DE CONNEXION AU PORTAIL PRESTATAIRE (/provider)', 20, y + 9);

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('URL de connexion :', 20, y + 18);
  doc.setTextColor(255, 255, 255);
  doc.setFont('courier', 'bold');
  doc.text(`${window.location.origin}/login`, 78, y + 18);

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.text('Email Professionnel (Login) :', 20, y + 27);
  doc.setTextColor(253, 224, 71);
  doc.setFont('courier', 'bold');
  doc.setFontSize(10.5);
  doc.text(sanitizePdfText(prestataire.email) || 'contact@prestataire.ma', 78, y + 27);

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Mot de passe temporaire :', 20, y + 38);

  doc.setFillColor(30, 41, 59);
  doc.setDrawColor(251, 191, 36);
  doc.rect(78, y + 32, 75, 9, 'FD');
  doc.setTextColor(110, 231, 183);
  doc.setFont('courier', 'bold');
  doc.setFontSize(12);
  doc.text(
    prestataire.generatedPassword ||
      prestataire.invitationToken ||
      prestataire.invitationCode ||
      '—',
    83,
    y + 38
  );

  y += 56;

  // Security & Usage Notice
  doc.setFillColor(255, 251, 235);
  doc.setDrawColor(251, 191, 36);
  doc.rect(14, y, 182, 26, 'FD');

  doc.setTextColor(180, 83, 9);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('INSTRUCTIONS DE PREMIÈRE CONNEXION & SUIVI DES INTERVENTIONS :', 18, y + 7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(120, 53, 15);
  doc.setFontSize(8.5);
  doc.text(
    "• À votre première connexion, il vous sera demandé de définir votre propre mot de passe sécurisé.",
    18,
    y + 13.5
  );
  doc.text(
    "• Depuis votre portail (/provider), consultez vos ordres de travail, mettez à jour l'avancement",
    18,
    y + 18.5
  );
  doc.text(
    "  technique et transmettez vos comptes-rendus d'intervention directement au Syndic.",
    18,
    y + 23.5
  );

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Accréditation Prestataire émise par le Syndic — ${sanitizePdfText(building.name)} — SyndicUnion Maroc`,
    105,
    286,
    { align: 'center' }
  );

  const safeName = prestataire.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  void saveOrSharePdf(doc, `Fiche_Acces_Prestataire_${safeName}.pdf`);
};

/**
 * Generates an executive PDF Summary Report for the Building Dashboard:
 * 1. Current Financial Status (Working Fund, Reserve Fund, Collection Rate, Charges & Quittances)
 * 2. Occupancy & Tantièmes Summary (Lots, Occupied vs Vacant, Owners vs Tenants, Total Shares)
 * 3. Pending & Active Maintenance Requests
 */
export const exportBuildingSummaryReportPDF = (
  building: Building,
  syndic?: Syndic | null,
  summaryData?: {
    workingBalance: number;
    reserveBalance: number;
    collectionRate: number;
    totalChargesAmount: number;
    paidChargesAmount: number;
    overdueChargesCount: number;
    pendingProofsCount: number;
    quittancesCount: number;
    charges?: Charge[];
    maintenanceRequests?: MaintenanceRequest[];
  }
) => {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const issueDate = new Date().toLocaleDateString('fr-MA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const apartments = building.apartments || [];
  const residents = building.residents || [];
  const occupiedApartments = apartments.filter(
    (apt) =>
      Boolean(apt.ownerId || apt.tenantId) ||
      residents.some((r) => r.apartmentId === apt.id)
  );
  const vacantApartmentsCount = Math.max(0, apartments.length - occupiedApartments.length);
  const occupancyRate =
    apartments.length > 0 ? Math.round((occupiedApartments.length / apartments.length) * 100) : 0;
  const ownersCount = residents.filter((r) => r.isOwner).length;
  const tenantsCount = residents.filter((r) => !r.isOwner).length;
  const totalTantiemes =
    apartments.reduce((sum, a) => sum + (Number(a.tantiemes) || 0), 0) ||
    building.totalTantiemes ||
    1000;

  const openMaintenance = (summaryData?.maintenanceRequests || []).filter(
    (m) => m.status !== 'completed'
  );

  const legal = getActiveLegalFramework();
  // Header Banner
  doc.setFillColor(15, 118, 110); // Teal 700
  doc.rect(0, 0, 210, 38, 'F');
  doc.setFillColor(15, 23, 42); // Slate 900 accent bar
  doc.rect(0, 38, 210, 2.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(sanitizePdfText(`ROYAUME DU MAROC · SYNDICAT DES COPROPRIÉTAIRES (${legal.citations.statuteShortFr})`), 14, 12);

  doc.setFontSize(16);
  doc.text('RAPPORT DE SYNTHÈSE DE LA COPROPRIÉTÉ', 14, 22);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `Résidence : ${sanitizePdfText(building.name)} — ${sanitizePdfText(building.address)}, ${sanitizePdfText(building.city) || 'Maroc'}`,
    14,
    30
  );
  doc.setFontSize(8.5);
  doc.text(
    `Édité le ${issueDate} · Gestionnaire : ${sanitizePdfText(syndic?.name || building.managerName) || 'Cabinet Syndic'}`,
    14,
    35.5
  );

  let y = 48;

  // SECTION 1: FINANCIAL STATUS
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, 182, 8, 'F');
  doc.setTextColor(15, 118, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('1. SITUATION FINANCIÈRE & TRÉSORERIE (MAD)', 18, y + 5.5);

  y += 11;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, 182, 38, 'FD');

  doc.setTextColor(30, 41, 59);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('Fonds de Roulement (Courant) :', 18, y + 8);
  doc.setTextColor(15, 118, 110);
  doc.text(currencyFormatter.format(summaryData?.workingBalance ?? 0), 75, y + 8);

  doc.setTextColor(30, 41, 59);
  doc.text(sanitizePdfText(`Fonds de Réserve (${legal.citations.reserveFundRefFr}) :`), 18, y + 16);
  doc.setTextColor(67, 56, 202);
  doc.text(currencyFormatter.format(summaryData?.reserveBalance ?? 0), 75, y + 16);

  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Total Appels de Fonds : ${currencyFormatter.format(summaryData?.totalChargesAmount ?? 0)}`,
    18,
    y + 24
  );
  doc.text(
    `Montant Encaissé : ${currencyFormatter.format(summaryData?.paidChargesAmount ?? 0)}`,
    18,
    y + 31
  );

  doc.setFont('helvetica', 'bold');
  doc.text(`Taux de Recouvrement : ${summaryData?.collectionRate ?? 0}%`, 115, y + 8);
  doc.setFont('helvetica', 'normal');
  doc.text(`Appels en retard (Impayés) : ${summaryData?.overdueChargesCount ?? 0}`, 115, y + 16);
  doc.text(`Justificatifs en attente : ${summaryData?.pendingProofsCount ?? 0}`, 115, y + 24);
  doc.text(`Quittances officielles émises : ${summaryData?.quittancesCount ?? 0}`, 115, y + 31);

  y += 45;

  // SECTION 2: OCCUPANCY & LOTS SUMMARY
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, 182, 8, 'F');
  doc.setTextColor(15, 118, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text("2. ÉTAT D'OCCUPATION & RÉPARTITION DES LOTS", 18, y + 5.5);

  y += 11;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, 182, 32, 'FD');

  doc.setTextColor(30, 41, 59);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text(`Nombre total de lots : ${apartments.length}`, 18, y + 8);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Lots occupés : ${occupiedApartments.length}  |  Lots vacants : ${vacantApartmentsCount}`,
    18,
    y + 16
  );
  doc.text(`Quote-part totale : ${totalTantiemes} / ${building.totalTantiemes || 1000} tantièmes`, 18, y + 24);

  doc.setFont('helvetica', 'bold');
  doc.text(`Taux d'Occupation : ${occupancyRate}%`, 115, y + 8);
  doc.setFont('helvetica', 'normal');
  doc.text(`Copropriétaires inscrits : ${ownersCount}`, 115, y + 16);
  doc.text(`Locataires déclarés : ${tenantsCount}`, 115, y + 24);

  y += 40;

  // SECTION 3: PENDING & IN-PROGRESS MAINTENANCE REQUESTS
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, 182, 8, 'F');
  doc.setTextColor(15, 118, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    `3. TRAVAUX & DEMANDES D'INTERVENTION EN ATTENTE (${openMaintenance.length})`,
    18,
    y + 5.5
  );

  y += 11;

  if (openMaintenance.length === 0) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(14, y, 182, 16, 'FD');
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.text(
      'Aucune demande de travaux ou de maintenance en attente pour cet immeuble.',
      18,
      y + 10
    );
    y += 22;
  } else {
    // Table Header
    doc.setFillColor(15, 23, 42);
    doc.rect(14, y, 182, 8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('Date', 17, y + 5.5);
    doc.text('Catégorie', 40, y + 5.5);
    doc.text('Priorité', 72, y + 5.5);
    doc.text('Statut', 96, y + 5.5);
    doc.text('Description / Intervention', 124, y + 5.5);
    y += 8;

    openMaintenance.slice(0, 10).forEach((req, idx) => {
      if (y > 260) {
        doc.addPage();
        y = 20;
      }
      doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
      doc.setDrawColor(226, 232, 240);
      doc.rect(14, y, 182, 9, 'FD');

      doc.setTextColor(30, 41, 59);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      const reqDate = req.createdAt
        ? new Date(req.createdAt).toLocaleDateString('fr-MA')
        : issueDate;
      const statusLabel = req.status === 'in_progress' ? 'En cours' : 'En attente';
      const priorityLabel =
        req.priority === 'high' ? 'Urgente' : req.priority === 'medium' ? 'Moyenne' : 'Basse';
      const rawDesc = sanitizePdfText(req.description || '') || '-';
      const descShort =
        rawDesc.length > 38
          ? `${rawDesc.substring(0, 38)}...`
          : rawDesc;

      doc.text(reqDate, 17, y + 6);
      doc.text(sanitizePdfText(String(req.category || 'Général')).toUpperCase(), 40, y + 6);
      doc.text(priorityLabel, 72, y + 6);
      doc.text(statusLabel, 96, y + 6);
      doc.text(descShort, 124, y + 6);
      y += 9;
    });
  }

  // Footer
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Rapport de Synthèse Copropriété généré via SyndicUnion Maroc — ${sanitizePdfText(building.name)} (${issueDate})`,
    105,
    287,
    { align: 'center' }
  );

  const safeBld = building.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  void saveOrSharePdf(doc, `Rapport_Synthese_${safeBld}.pdf`);
};

/**
 * Generates an official PDF representation for an archived copropriété document
 * so it can be previewed in-browser via a Blob URL or downloaded.
 */
function buildArchiveDocumentJsPDF(docItem: BuildingDocument, building: Building): jsPDF {
  const legal = getActiveLegalFramework();
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const uploadDate = new Date(docItem.uploadedAt || new Date()).toLocaleDateString('fr-MA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, 210, 36, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(sanitizePdfText(`ARCHIVES LÉGALES DE LA COPROPRIÉTÉ · ${legal.citations.statuteShortFr}`), 14, 13);

  doc.setFontSize(14);
  doc.text(sanitizePdfText(docItem.name), 14, 23);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Résidence : ${sanitizePdfText(building.name)} (${sanitizePdfText(building.address)}, ${sanitizePdfText(building.city) || 'Maroc'})`, 14, 31);

  let y = 48;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, y, 182, 34, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('MÉTADONNÉES DU DOCUMENT ARCHIVÉ', 18, y + 9);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Nom du fichier : ${sanitizePdfText(docItem.name)}`, 18, y + 17);
  doc.text(`Taille : ${sanitizePdfText(docItem.size) || '0.4 MB'} · Date de dépôt : ${uploadDate}`, 18, y + 24);
  doc.text(`Référence Archive : ${sanitizePdfText(docItem.id)}`, 18, y + 30);

  y += 44;
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('EXTRAIT CERTIFIÉ DU DOCUMENT DE COPROPRIÉTÉ', 14, y);

  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const lines = doc.splitTextToSize(
    sanitizePdfText(`Ce document officiel (« ${docItem.name} ») fait partie intégrante du registre d'archives numériques de la copropriété ${building.name}, sise à ${building.address}, ${building.city || 'Maroc'}, conformément aux dispositions de la ${legal.citations.statuteFullTitleFr}.\n\nIl est mis à la disposition des copropriétaires et du syndic pour consultation directe en ligne et conservation légale.`),
    180
  );
  doc.text(lines, 14, y);

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Archive Numérique Certifiée — ${sanitizePdfText(building.name)} — Consultation Directe SyndicUnion`,
    105,
    285,
    { align: 'center' }
  );

  return doc;
}

export const generateArchiveDocumentPDFBlobUrl = (
  docItem: BuildingDocument,
  building: Building
): string => {
  const doc = buildArchiveDocumentJsPDF(docItem, building);
  return String(doc.output('bloburl'));
};

export const downloadArchiveDocumentPDF = (
  docItem: BuildingDocument,
  building: Building
): void => {
  const doc = buildArchiveDocumentJsPDF(docItem, building);
  const safeName = docItem.name.endsWith('.pdf')
    ? docItem.name
    : `${docItem.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  void saveOrSharePdf(doc, safeName);
};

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

/**
 * Phase 4.2: État de Répartition Annuel & Clôture d'Exercice
 */
export const exportAnnualRepartitionPDF = (
  building: Building,
  syndic?: Syndic,
  charges: Charge[] = [],
  quittances: Quittance[] = [],
  fiscalYear: number = new Date().getFullYear()
) => {
  const legal = getActiveLegalFramework();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const summary = buildAnnualRepartitionSummary(
    building,
    charges,
    quittances,
    fiscalYear
  );

  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, 210, 38, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(sanitizePdfText(`ROYAUME DU MAROC · SYNDICAT DES COPROPRIÉTAIRES (${legal.citations.statuteShortFr})`), 105, 13, {
    align: 'center',
  });
  doc.setFontSize(14);
  doc.text(
    `ÉTAT DE RÉPARTITION ANNUEL & CLÔTURE D'EXERCICE ${fiscalYear}`,
    105,
    23,
    { align: 'center' }
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Copropriété : ${sanitizePdfText(building.name)} · ${sanitizePdfText(building.address)}, ${sanitizePdfText(building.city)}`,
    105,
    31,
    { align: 'center' }
  );

  let y = 46;
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    `Syndic Gestionnaire : ${sanitizePdfText(syndic?.name || 'Cabinet Syndic')}   |   Base tantièmes : ${summary.totalTantiemes}`,
    14,
    y
  );

  const drawTableHeader = (topY: number) => {
    doc.setFillColor(241, 245, 249);
    doc.rect(14, topY, 182, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text('Lot', 17, topY + 5.5);
    doc.text('Copropriétaire', 35, topY + 5.5);
    doc.text('Tantièmes', 92, topY + 5.5);
    doc.text('Appelé (MAD)', 116, topY + 5.5);
    doc.text('Réglé (MAD)', 144, topY + 5.5);
    doc.text('Dont Réserve', 168, topY + 5.5);
    return topY + 12;
  };

  y = drawTableHeader(y + 8);
  doc.setFont('helvetica', 'normal');

  for (const row of summary.rows) {
    if (y > 265) {
      doc.addPage();
      y = drawTableHeader(20);
      doc.setFont('helvetica', 'normal');
    }

    doc.text(
      row.archived ? `${sanitizePdfText(row.apartmentNumber)} (arch.)` : sanitizePdfText(row.apartmentNumber),
      17,
      y
    );
    doc.text(sanitizePdfText(row.ownerName).slice(0, 26), 35, y);
    doc.text(`${row.tantiemes}/${summary.totalTantiemes}`, 92, y);
    doc.text(row.calledMad.toFixed(2), 116, y);
    doc.text(row.paidMad.toFixed(2), 144, y);
    doc.text(row.reserveMad === undefined ? 'Non documenté' : row.reserveMad.toFixed(2), 168, y);

    doc.setDrawColor(226, 232, 240);
    doc.line(14, y + 2, 196, y + 2);
    y += 7;
  }

  if (y > 256) {
    doc.addPage();
    y = 24;
  }
  y += 4;
  doc.setFont('helvetica', 'bold');
  doc.setFillColor(240, 253, 250);
  doc.rect(14, y - 4, 182, 9, 'F');
  doc.text('TOTAL EXERCICE', 17, y + 1.5);
  doc.text(`${summary.totalCalledMad.toFixed(2)} MAD`, 116, y + 1.5);
  doc.text(`${summary.totalPaidMad.toFixed(2)} MAD`, 144, y + 1.5);
  doc.text(
    summary.reserveDocumented ? `${summary.totalReserveMad.toFixed(2)} MAD` : 'Non documenté',
    168,
    y + 1.5
  );

  doc.setFontSize(8.5);
  doc.setTextColor(153, 27, 27);
  doc.text(
    `Reste à recouvrer sur l'exercice ${fiscalYear} : ${summary.totalRemainingMad.toFixed(2)} MAD`,
    14,
    y + 11
  );

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(
    sanitizePdfText(`Arrêté des comptes exercice ${fiscalYear} certifié conforme (${legal.citations.accountingRefFr}) — Quittances exercice : ${summary.receiptCount}`),
    105,
    284,
    { align: 'center' }
  );

  void saveOrSharePdf(doc, `Etat_Repartition_Annuel_${building.name.replace(/\s+/g, '_')}_${fiscalYear}.pdf`);
};

/**
 * Phase 5.2: Mise en Demeure Officielle de Payer
 */
export const exportMiseEnDemeurePDF = (
  building: Building,
  syndic: Syndic | undefined,
  resident: Resident,
  apartmentOrList: Apartment | Apartment[] | undefined,
  unpaidCharges: Charge[]
) => {
  const legal = getActiveLegalFramework();
  const noticeDays = legal.rules.miseEnDemeureNoticeDays;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const totalTantiemes = building.totalTantiemes || 1000;
  const apartments = Array.isArray(apartmentOrList)
    ? apartmentOrList
    : apartmentOrList
      ? [apartmentOrList]
      : [];
  const lotsLabel = apartments.length
    ? apartments
        .map((a) => `${sanitizePdfText(a.number)} (${a.tantiemes ?? 100}/${totalTantiemes})`)
        .join(', ')
    : 'N/A';
  const totalDueCents = unpaidCharges.reduce(
    (s, c) =>
      s +
      Math.max(
        0,
        Math.round((Number(c.amount) || 0) * 100) -
          Math.round((Number(c.paidAmount) || 0) * 100),
      ),
    0
  );
  const totalDue = totalDueCents / 100;
  const issueDate = new Date().toLocaleDateString('fr-MA');

  doc.setFillColor(153, 27, 27); // Rose/Red 800
  doc.rect(0, 0, 210, 38, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(sanitizePdfText(`ROYAUME DU MAROC · PROCÉDURE LÉGALE DE RECOUVREMENT (${legal.citations.collectionNoticeRefFr})`), 105, 13, {
    align: 'center',
  });
  doc.setFontSize(15);
  doc.text('MISE EN DEMEURE DE PAYER LES CHARGES DE COPROPRIÉTÉ', 105, 23, {
    align: 'center',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    sanitizePdfText(`Lettre recommandée avec accusé de réception · Délai légal de ${noticeDays} jours avant injonction de payer`),
    105,
    31,
    { align: 'center' }
  );

  let y = 50;
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text(`Émetteur : ${sanitizePdfText(syndic?.name || 'Syndic de Copropriété')}`, 14, y);
  doc.setFont('helvetica', 'normal');
  doc.text(`Immeuble : ${sanitizePdfText(building.name)} (${sanitizePdfText(building.address)}, ${sanitizePdfText(building.city)})`, 14, y + 6);
  doc.text(`Date d'émission : ${issueDate}`, 14, y + 12);
  if (building.bankRib) {
    doc.text(`RIB Copropriété : ${sanitizePdfText(building.bankRib)}`, 14, y + 18);
  }

  doc.setFont('helvetica', 'bold');
  doc.text(`Destinataire Débiteur : ${sanitizePdfText(resident.name)}`, 115, y);
  doc.setFont('helvetica', 'normal');
  const wrappedLots = doc.splitTextToSize(`Lot(s) : ${lotsLabel}`, 80);
  doc.text(wrappedLots, 115, y + 6);
  if (resident.cin) {
    doc.text(`CIN : ${sanitizePdfText(resident.cin)}`, 115, y + 6 + wrappedLots.length * 5);
  }

  y += Math.max(26, 14 + wrappedLots.length * 5);
  const bodyText = doc.splitTextToSize(
    sanitizePdfText(`Madame, Monsieur,\n\nMalgré nos précédents rappels amiables, nous constatons qu'à la date du ${issueDate}, votre compte copropriétaire au sein de la résidence « ${building.name} » présente un solde débiteur exigible de ${currencyFormatter.format(totalDue)} au titre des cotisations votées en Assemblée Générale.\n\nPar la présente, nous vous mettons formellement en demeure, conformément aux dispositions applicables (${legal.citations.collectionNoticeRefFr}), de régulariser ce montant sous un délai de ${noticeDays} jours à compter de la réception de cet avis.`),
    180
  );
  doc.text(bodyText, 14, y);

  y += bodyText.length * 4.8 + 6;
  const drawChargesHeader = (topY: number) => {
    doc.setFillColor(241, 245, 249);
    doc.rect(14, topY, 182, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    doc.text('Lot', 17, topY + 5.5);
    doc.text('Période / Désignation de la charge impayée', 36, topY + 5.5);
    doc.text('Échéance', 132, topY + 5.5);
    doc.text('Reste dû (MAD)', 162, topY + 5.5);
    return topY + 13;
  };
  if (y > 245) {
    doc.addPage();
    y = 24;
  }
  y = drawChargesHeader(y);
  doc.setFont('helvetica', 'normal');
  for (const chg of unpaidCharges) {
    if (y > 258) {
      doc.addPage();
      y = drawChargesHeader(24);
      doc.setFont('helvetica', 'normal');
    }
    const remCents = Math.max(
      0,
      Math.round((Number(chg.amount) || 0) * 100) -
        Math.round((Number(chg.paidAmount) || 0) * 100),
    );
    const chgApt =
      apartments.find((a) => a.id === chg.apartmentId) ||
      building.apartments.find((a) => a.id === chg.apartmentId);
    doc.text(sanitizePdfText(chgApt?.number || '-'), 17, y);
    doc.text(sanitizePdfText(chg.description || chg.period || 'Appel de charges').slice(0, 44), 36, y);
    doc.text(new Date(chg.dueDate).toLocaleDateString('fr-MA'), 132, y);
    doc.text(currencyFormatter.format(remCents / 100), 162, y);
    y += 7;
  }

  if (y > 262) {
    doc.addPage();
    y = 24;
  }
  y += 5;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(153, 27, 27);
  doc.setFontSize(11);
  doc.text(`TOTAL EXIGIBLE : ${currencyFormatter.format(totalDue)}`, 125, y);

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text(
    sanitizePdfText(`À défaut de règlement dans le délai de ${noticeDays} jours, le Président du Tribunal de Première Instance pourra être saisi d'une requête en injonction de payer (${legal.citations.collectionNoticeRefFr}).`),
    105,
    283,
    { align: 'center' }
  );

  const fileLotSuffix =
    apartments.length > 1
      ? `Lots_${apartments.map((a) => a.number).join('-')}`
      : `Lot_${apartments[0]?.number || resident.id}`;
  void saveOrSharePdf(doc, `Mise_En_Demeure_${fileLotSuffix.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
};

/**
 * Relevé de Compte Individuel Copropriétaire (Historique chronologique appels / règlements / solde)
 */
export const exportResidentStatementPDF = (
  building: Building,
  syndic: Syndic | undefined,
  resident: Resident,
  apartments: Apartment[],
  charges: Charge[],
  quittances: Quittance[]
) => {
  const legal = getActiveLegalFramework();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const totalTantiemes = building.totalTantiemes || 1000;
  const residentCharges = charges.filter(
    (c) => c.buildingId === building.id && c.residentId === resident.id
  );
  const residentQuittances = quittances.filter(
    (q) =>
      q.buildingId === building.id &&
      q.residentId === resident.id &&
      !q.voidedAt
  );

  type LedgerRow = {
    date: string;
    lot: string;
    label: string;
    debitCents: number;
    creditCents: number;
  };
  const entries: LedgerRow[] = [
    ...residentCharges.map((c) => {
      const apt =
        apartments.find((a) => a.id === c.apartmentId) ||
        building.apartments.find((a) => a.id === c.apartmentId);
      return {
        date: (c.dueDate || c.createdAt || '').slice(0, 10),
        lot: apt?.number || '-',
        label: c.description || `Appel de charges (${c.period || '-'})`,
        debitCents: Math.round((Number(c.amount) || 0) * 100),
        creditCents: 0,
      };
    }),
    ...residentQuittances.map((q) => ({
      date: (
        q.postingDate ||
        q.bankTransactionDate ||
        q.paymentDate ||
        q.createdAt ||
        ''
      ).slice(0, 10),
      lot: q.apartmentNumber || '-',
      label: `Quittance ${q.quittanceNumber} (${q.paymentMethod || 'règlement'})`,
      debitCents: 0,
      creditCents: Math.round((Number(q.amount) || 0) * 100),
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const totalDebitCents = entries.reduce((s, e) => s + e.debitCents, 0);
  const totalCreditCents = entries.reduce((s, e) => s + e.creditCents, 0);
  const netBalanceCents = totalDebitCents - totalCreditCents;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 36, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(sanitizePdfText(`ROYAUME DU MAROC · RELEVÉ DE COMPTE COPROPRIÉTAIRE (${legal.citations.statuteShortFr})`), 105, 12, {
    align: 'center',
  });
  doc.setFontSize(14);
  doc.text(`SITUATION FINANCIÈRE : ${sanitizePdfText(resident.name)}`, 105, 22, {
    align: 'center',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Résidence ${sanitizePdfText(building.name)} · Arrêté au ${new Date().toLocaleDateString('fr-MA')}`,
    105,
    30,
    { align: 'center' }
  );

  let y = 44;
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`Syndic : ${sanitizePdfText(syndic?.name || 'Cabinet Syndic')}`, 14, y);
  doc.setFont('helvetica', 'normal');
  const lotsSummary = apartments.length
    ? apartments
        .map((a) => `Lot ${sanitizePdfText(a.number)} (${a.tantiemes ?? 100}/${totalTantiemes})`)
        .join(' · ')
    : 'Lot non assigné';
  doc.text(lotsSummary, 14, y + 6);
  if (resident.cin) doc.text(`CIN : ${sanitizePdfText(resident.cin)}`, 145, y);
  doc.text(
    `Statut : ${netBalanceCents <= 0 ? 'À JOUR / SOLDÉ' : `RESTE DÛ : ${currencyFormatter.format(netBalanceCents / 100)}`}`,
    145,
    y + 6
  );

  const drawHeader = (topY: number) => {
    doc.setFillColor(241, 245, 249);
    doc.rect(14, topY, 182, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text('Date', 16, topY + 5.5);
    doc.text('Lot', 38, topY + 5.5);
    doc.text('Libellé', 52, topY + 5.5);
    doc.text('Appelé', 124, topY + 5.5);
    doc.text('Réglé', 148, topY + 5.5);
    doc.text('Solde cumulé', 170, topY + 5.5);
    return topY + 12;
  };

  y = drawHeader(y + 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);

  let runningCents = 0;
  for (const row of entries) {
    if (y > 266) {
      doc.addPage();
      y = drawHeader(20);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
    }
    runningCents += row.debitCents - row.creditCents;
    doc.setTextColor(30, 41, 59);
    doc.text(row.date || '-', 16, y);
    doc.text(sanitizePdfText(row.lot).slice(0, 8), 38, y);
    doc.text(sanitizePdfText(row.label).slice(0, 40), 52, y);
    doc.text(row.debitCents ? (row.debitCents / 100).toFixed(2) : '-', 124, y);
    doc.text(row.creditCents ? (row.creditCents / 100).toFixed(2) : '-', 148, y);
    doc.setTextColor(runningCents > 0 ? 153 : 15, runningCents > 0 ? 27 : 118, runningCents > 0 ? 27 : 110);
    doc.text((runningCents / 100).toFixed(2), 170, y);

    doc.setDrawColor(226, 232, 240);
    doc.line(14, y + 2, 196, y + 2);
    y += 6.5;
  }

  if (y > 258) {
    doc.addPage();
    y = 24;
  }
  y += 4;
  doc.setFillColor(240, 253, 250);
  doc.rect(14, y - 4, 182, 9, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAUX', 16, y + 1.5);
  doc.text(`${(totalDebitCents / 100).toFixed(2)}`, 124, y + 1.5);
  doc.text(`${(totalCreditCents / 100).toFixed(2)}`, 148, y + 1.5);
  doc.setTextColor(netBalanceCents > 0 ? 153 : 15, netBalanceCents > 0 ? 27 : 118, netBalanceCents > 0 ? 27 : 110);
  doc.text(`${(netBalanceCents / 100).toFixed(2)} MAD`, 170, y + 1.5);

  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(
    sanitizePdfText(`Relevé de compte généré par ${syndic?.name || 'SyndicUnion'} — Conforme (${legal.citations.statuteShortFr})`),
    105,
    284,
    { align: 'center' }
  );

  void saveOrSharePdf(doc, 
    `Releve_Compte_${sanitizePdfText(resident.name).replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`
  );
};

// 14. OFFICIAL MOROCCAN SAAS SUBSCRIPTION INVOICE & CASH RECEIPT PDF (FACTURE / RECU DE CAISSE)
export const generateSubscriptionInvoicePDF = (
  payment: SubscriptionPayment,
  syndic?: Partial<Syndic> | null,
  issuer?: Partial<PlatformIssuerProfile> | null,
) => {
  const doc = new jsPDF();
  const isCashReceipt = Boolean(
    payment.receiptNumber ||
      ['cash', 'wafacash', 'cashplus', 'baridcash', 'check'].includes(
        String(payment.method || ''),
      ),
  );
  const docTitle = payment.voidedAt
    ? 'AVOIR / FACTURE ANNULEE'
    : isCashReceipt
      ? 'FACTURE & RECU DE CAISSE'
      : 'FACTURE D\'ABONNEMENT SAAS';
  const docNumber =
    payment.invoiceNumber ||
    payment.receiptNumber ||
    `FAC-${payment.id.slice(0, 8).toUpperCase()}`;

  // Header Banner (Atlas Emerald & Warm Gold accent)
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 36, 'F');
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 36, 150, 3, 'F');
  doc.setFillColor(217, 119, 6);
  doc.rect(150, 36, 60, 3, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(sanitizePdfText(issuer?.companyName || 'SyndicUnion Maroc'), 14, 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  const legalLine = [issuer?.legalForm, issuer?.city || 'Casablanca', 'Maroc']
    .filter(Boolean)
    .join(' · ');
  doc.text(sanitizePdfText(legalLine), 14, 22);
  if (issuer?.address) {
    doc.text(sanitizePdfText(issuer.address).slice(0, 70), 14, 28);
  }

  doc.setTextColor(251, 191, 36);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(docTitle, 196, 15, { align: 'right' });
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9.5);
  doc.text(`N° ${sanitizePdfText(docNumber)}`, 196, 22, { align: 'right' });
  if (payment.receiptNumber && payment.receiptNumber !== docNumber) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Recu : ${sanitizePdfText(payment.receiptNumber)}`, 196, 28, {
      align: 'right',
    });
  }

  // Issuer vs Client Boxes
  let y = 48;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 247, 244);
  doc.roundedRect(14, y, 88, 42, 2, 2, 'FD');
  doc.roundedRect(108, y, 88, 42, 2, 2, 'FD');

  doc.setTextColor(15, 118, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('EMETTEUR (PRESTATAIRE SAAS)', 18, y + 6);
  doc.text('CLIENT (CABINET SYNDIC)', 112, y + 6);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  doc.text(
    sanitizePdfText(
      `${issuer?.companyName || 'SyndicUnion Maroc'}${issuer?.legalForm ? ` ${issuer.legalForm}` : ''}`,
    ).slice(0, 42),
    18,
    y + 13,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const issuerMeta = [
    issuer?.ice ? `ICE : ${issuer.ice}` : null,
    issuer?.rc ? `RC : ${issuer.rc}` : null,
    issuer?.ifNumber ? `IF : ${issuer.ifNumber}` : null,
    issuer?.patente ? `Patente : ${issuer.patente}` : null,
    issuer?.phone ? `Tel : ${issuer.phone}` : null,
    issuer?.email ? `Email : ${issuer.email}` : null,
  ].filter(Boolean) as string[];
  issuerMeta.slice(0, 5).forEach((line, idx) => {
    doc.text(sanitizePdfText(line).slice(0, 46), 18, y + 19 + idx * 4.4);
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(
    sanitizePdfText(
      payment.syndicName || syndic?.name || payment.syndicId,
    ).slice(0, 42),
    112,
    y + 13,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const clientMeta = [
    syndic?.address
      ? `${syndic.address}${syndic.city ? `, ${syndic.city}` : ''}`
      : syndic?.city || null,
    syndic?.ice ? `ICE : ${syndic.ice}` : null,
    syndic?.rc ? `RC : ${syndic.rc}` : null,
    syndic?.taxId ? `IF : ${syndic.taxId}` : null,
    payment.syndicEmail || syndic?.email
      ? `Email : ${payment.syndicEmail || syndic?.email}`
      : null,
  ].filter(Boolean) as string[];
  clientMeta.slice(0, 5).forEach((line, idx) => {
    doc.text(sanitizePdfText(line).slice(0, 46), 112, y + 19 + idx * 4.4);
  });

  // Payment metadata strip
  y += 49;
  const methodLabels: Record<string, string> = {
    cmi: 'Carte Bancaire Maroc (CMI 3DS)',
    card: 'Carte Bancaire (PayPal)',
    paypal: 'PayPal',
    virement: 'Virement Bancaire Maroc',
    cash: 'Especes (Guichet / Bureau)',
    wafacash: 'Especes — Agence Wafacash',
    cashplus: 'Especes — Agence Cash Plus',
    baridcash: 'Especes — Barid Cash',
    check: 'Cheque Bancaire',
    manual: 'Reglement Manuel',
  };
  const dateLabel = payment.createdAt
    ? new Date(payment.createdAt).toLocaleDateString('fr-MA')
    : new Date().toLocaleDateString('fr-MA');
  const expiryLabel = payment.subscriptionExpiry
    ? new Date(payment.subscriptionExpiry).toLocaleDateString('fr-MA')
    : '—';

  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(153, 246, 228);
  doc.roundedRect(14, y, 182, 18, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 118, 110);
  doc.text('Date d\'emission', 18, y + 6);
  doc.text('Mode de reglement', 58, y + 6);
  doc.text('Reference', 118, y + 6);
  doc.text('Valide jusqu\'au', 165, y + 6);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(dateLabel, 18, y + 13);
  doc.text(
    sanitizePdfText(methodLabels[String(payment.method || 'manual')] || 'Manuel').slice(0, 32),
    58,
    y + 13,
  );
  doc.text(sanitizePdfText(payment.reference).slice(0, 24), 118, y + 13);
  doc.text(expiryLabel, 165, y + 13);

  // Line-items table
  y += 26;
  doc.setFillColor(15, 23, 42);
  doc.rect(14, y, 182, 8.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('DESIGNATION', 18, y + 5.7);
  doc.text('DUREE', 120, y + 5.7, { align: 'right' });
  doc.text('MONTANT (MAD)', 192, y + 5.7, { align: 'right' });

  y += 14;
  const planNames: Record<string, string> = {
    starter: 'Forfait Essentiel (Starter)',
    professional: 'Forfait Pro (Professionnel)',
    enterprise: 'Forfait Entreprise (Illimite)',
  };
  const subtotal = Number(payment.subtotalMad ?? payment.amount ?? 0);
  const discount = Number(payment.discountMad ?? 0);
  const totalTtc = Number(payment.amount ?? 0);
  const vatRate = Number(payment.vatRate ?? 0);
  const totalHt = Number(
    payment.totalHtMad ??
      (vatRate > 0 ? totalTtc / (1 + vatRate / 100) : totalTtc),
  );
  const vatAmount = Number(payment.vatAmountMad ?? totalTtc - totalHt);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(
    sanitizePdfText(`Abonnement plateforme SaaS — ${planNames[payment.plan] || payment.plan}`),
    18,
    y,
  );
  doc.setFont('helvetica', 'normal');
  doc.text(`${payment.months} mois`, 120, y, { align: 'right' });
  doc.text(`${subtotal.toFixed(2)} MAD`, 192, y, { align: 'right' });
  doc.setDrawColor(226, 232, 240);
  doc.line(14, y + 4, 196, y + 4);
  y += 10;

  if (discount > 0) {
    const discountLabelParts = [];
    if (payment.multiMonthDiscountPct) {
      discountLabelParts.push(`Remise duree -${payment.multiMonthDiscountPct}%`);
    }
    if (payment.promoCode) {
      discountLabelParts.push(`Code promo ${payment.promoCode}`);
    }
    doc.setTextColor(15, 118, 110);
    doc.text(
      sanitizePdfText(
        discountLabelParts.length > 0
          ? `Remise commerciale (${discountLabelParts.join(' + ')})`
          : 'Remise commerciale',
      ),
      18,
      y,
    );
    doc.text(`-${discount.toFixed(2)} MAD`, 192, y, { align: 'right' });
    doc.line(14, y + 4, 196, y + 4);
    y += 10;
  }

  // Totals Box
  y += 4;
  const boxX = 114;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(boxX, y, 82, 32, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Total HT', boxX + 4, y + 7);
  doc.text(`${totalHt.toFixed(2)} MAD`, boxX + 78, y + 7, { align: 'right' });

  doc.text(vatRate > 0 ? `TVA (${vatRate}%)` : 'TVA (Exonere 0%)', boxX + 4, y + 14);
  doc.text(`${vatAmount.toFixed(2)} MAD`, boxX + 78, y + 14, { align: 'right' });

  doc.setDrawColor(15, 118, 110);
  doc.line(boxX + 4, y + 18, boxX + 78, y + 18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('NET PAYE TTC', boxX + 4, y + 26);
  doc.setTextColor(15, 118, 110);
  doc.text(`${totalTtc.toFixed(2)} MAD`, boxX + 78, y + 26, { align: 'right' });

  // Amount in words & metadata notes
  y += 40;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Arretee la presente facture a la somme de :', 14, y);
  doc.setFont('helvetica', 'normal');
  doc.text(sanitizePdfText(numberToFrenchWords(totalTtc)), 14, y + 5.5);
  y += 14;

  if (
    payment.currency &&
    payment.currency !== 'MAD' &&
    payment.chargedAmount !== undefined
  ) {
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Equivalent debite sur passerelle internationale : ${payment.chargedAmount.toFixed(2)} ${payment.currency}`,
      14,
      y,
    );
    y += 6;
  }
  if (payment.agencyLocation) {
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      sanitizePdfText(`Agence / Guichet d'encaissement : ${payment.agencyLocation}`),
      14,
      y,
    );
    y += 6;
  }
  if (payment.notes) {
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(sanitizePdfText(`Observations : ${payment.notes}`).slice(0, 110), 14, y);
    y += 6;
  }

  if (payment.voidedAt) {
    doc.setTextColor(185, 28, 28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('DOCUMENT ANNULE / AVOIR', 105, y + 14, { align: 'center' });
    if (payment.voidReason) {
      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'normal');
      doc.text(
        sanitizePdfText(`Motif : ${payment.voidReason}`).slice(0, 95),
        105,
        y + 21,
        { align: 'center' },
      );
    }
  } else {
    doc.setDrawColor(16, 185, 129);
    doc.setFillColor(236, 253, 245);
    doc.roundedRect(14, y + 4, 62, 12, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(4, 120, 87);
    doc.text('STATUT : PAYE & ACQUITTE', 45, y + 11.5, { align: 'center' });
  }

  // Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  const footerLegal = [
    issuer?.companyName || 'SyndicUnion Maroc',
    issuer?.ice ? `ICE ${issuer.ice}` : null,
    issuer?.rc ? `RC ${issuer.rc}` : null,
    issuer?.ifNumber ? `IF ${issuer.ifNumber}` : null,
    issuer?.patente ? `TP ${issuer.patente}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  doc.text(sanitizePdfText(footerLegal), 105, 282, { align: 'center' });
  doc.text('Document comptable genere electroniquement — Valable sans signature manuscrite', 105, 287, {
    align: 'center',
  });

  const safeNum = sanitizePdfText(docNumber).replace(/[^A-Za-z0-9_-]/g, '_');
  void saveOrSharePdf(doc, `${isCashReceipt ? 'Recu_Facture' : 'Facture_SaaS'}_${safeNum}.pdf`);
  return doc;
};

/**
 * Generates an official Attestation de Quitus de Charges de Copropriété (Notaire / Adoul)
 * certifying that the seller is clear of all due copropriété charges on the transferred lot.
 */
export const generateQuitusPDF = (
  building: Building,
  apartment: Apartment,
  seller: Resident | { name: string; email?: string; phone?: string },
  syndic?: Syndic,
  options?: { buyerName?: string; reference?: string; issuedDate?: string },
) => {
  const doc = new jsPDF();
  const legal = getActiveLegalFramework();
  const issuedDateStr = options?.issuedDate
    ? new Date(options.issuedDate).toLocaleDateString('fr-MA')
    : new Date().toLocaleDateString('fr-MA');
  const refCode =
    options?.reference ||
    `QUITUS-${new Date().getFullYear()}-${String(apartment.number || apartment.id).replace(/[^A-Za-z0-9]/g, '')}`;

  // Header banner
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, 210, 36, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(sanitizePdfText('ATTESTATION DE QUITUS DE COPROPRIÉTÉ'), 14, 17);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    sanitizePdfText(`Mainlevée / Mutation de Lot — ${legal.citations.statuteShortFr}`),
    14,
    25,
  );
  doc.setFont('helvetica', 'bold');
  doc.text(sanitizePdfText(`Réf. : ${refCode}`), 196, 17, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(sanitizePdfText(`Date : ${issuedDateStr}`), 196, 25, { align: 'right' });

  let y = 48;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(sanitizePdfText(syndic?.name || 'Syndicat des Copropriétaires'), 14, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  y += 6;
  doc.text(
    sanitizePdfText(
      `Résidence / Immeuble : ${building.name} — ${building.address || ''}${building.city ? `, ${building.city}` : ''}`,
    ),
    14,
    y,
  );
  if (syndic?.ice || building.ice) {
    y += 5.5;
    doc.text(sanitizePdfText(`ICE : ${building.ice || syndic?.ice}`), 14, y);
  }

  // Lot & Seller card
  y += 12;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, y, 182, options?.buyerName ? 38 : 31, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 118, 110);
  doc.text(sanitizePdfText('IDENTIFICATION DU LOT ET DU CÉDANT'), 19, y + 7);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    sanitizePdfText(
      `Lot privatif : N° ${apartment.number} (Étage ${apartment.floor ?? 0} · Quote-part : ${apartment.tantiemes ?? 100} / ${building.totalTantiemes ?? 1000} tantièmes)`,
    ),
    19,
    y + 14.5,
  );
  doc.text(
    sanitizePdfText(`Copropriétaire cédant (Vendeur) : ${seller.name}`),
    19,
    y + 21.5,
  );
  doc.text(
    sanitizePdfText(`Solde exigible arrêté au ${issuedDateStr} : 0,00 MAD (Zéro dirham)`),
    19,
    y + 28,
  );
  if (options?.buyerName) {
    doc.text(
      sanitizePdfText(`Acquéreur déclaré : ${options.buyerName}`),
      19,
      y + 34.5,
    );
    y += 7;
  }

  y += 42;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  const bodyParagraphs = [
    `Je soussigné(e), ${building.managerName || syndic?.name || 'Le Syndic en exercice'}, agissant en qualité de Syndic de la copropriété « ${building.name} », certifie et atteste par la présente que M./Mme ${seller.name}, propriétaire du lot privatif N° ${apartment.number}, est entièrement à jour du règlement de l'ensemble de ses charges courantes et exceptionnelles de copropriété arrêtées à la date du ${issuedDateStr}.`,
    `En conséquence, le Syndicat des Copropriétaires délivre le présent QUITUS DE CHARGES (solde débiteur : 0,00 MAD) conformément aux dispositions de : ${legal.citations.statuteFullTitleFr}.`,
    `La présente attestation est délivrée à l'intéressé(e) pour servir et valoir ce que de droit, notamment auprès de Maître le Notaire ou des Adouls dans le cadre de la mutation de propriété dudit lot.`,
  ];

  for (const paragraph of bodyParagraphs) {
    const lines = doc.splitTextToSize(sanitizePdfText(paragraph), 180);
    for (const line of lines) {
      doc.text(line, 14, y);
      y += 5.5;
    }
    y += 4;
  }

  // Stamp & Signature box
  y += 8;
  doc.setDrawColor(16, 185, 129);
  doc.setFillColor(236, 253, 245);
  doc.roundedRect(14, y, 80, 22, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(4, 120, 87);
  doc.text(sanitizePdfText('SITUATION COMPTABLE : LIBRE DE TOUTE DETTE'), 54, y + 9, {
    align: 'center',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(sanitizePdfText('Solde exigible : 0,00 MAD'), 54, y + 16, { align: 'center' });

  doc.setDrawColor(148, 163, 184);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(116, y, 80, 32, 2, 2, 'FD');
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(sanitizePdfText('Cachet et Signature du Syndic'), 156, y + 7, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    sanitizePdfText(`Fait à ${building.city || syndic?.city || 'Casablanca'}, le ${issuedDateStr}`),
    156,
    y + 27,
    { align: 'center' },
  );

  // Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    sanitizePdfText(
      `${syndic?.name || 'Syndicat des Copropriétaires'} · ${building.name} · ${legal.citations.regimeBadgeFr}`,
    ),
    105,
    284,
    { align: 'center' },
  );

  const safeLot = sanitizePdfText(String(apartment.number || apartment.id)).replace(
    /[^A-Za-z0-9_-]/g,
    '_',
  );
  void saveOrSharePdf(doc, `Quitus_Lot_${safeLot}_${new Date().toISOString().slice(0, 10)}.pdf`);
  return doc;
};
