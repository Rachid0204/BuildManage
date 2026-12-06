import { getActiveLegalFramework } from '../../shared/legalFramework';
import type { Apartment, Building, Prestataire, Resident, Syndic } from '../../types';
import { COPRO_TYPE_LABELS, currencyFormatter, jsPDF, sanitizePdfText, saveOrSharePdf } from './core';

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
