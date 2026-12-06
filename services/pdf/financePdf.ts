import { buildAnnualRepartitionSummary } from '../../shared/annualRepartition';
import { getActiveLegalFramework } from '../../shared/legalFramework';
import { getRecordedReserveSplit, isIncomeTransaction } from '../../utils/security';
import type {
  Apartment,
  Building,
  Charge,
  Document as BuildingDocument,
  Invoice,
  MaintenanceRequest,
  Quittance,
  Resident,
  Syndic,
  Transaction,
} from '../../types';
import { currencyFormatter, jsPDF, numberToFrenchWords, sanitizePdfText, saveOrSharePdf } from './core';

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

