import { saveOrShareBlob } from './nativeBridge';
import type { Apartment, Building, Resident } from '../types';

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

export const COPRO_TYPE_LABELS: Record<string, string> = {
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

