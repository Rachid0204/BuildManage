import { z } from 'zod';
import { DEFAULT_LEGAL_FRAMEWORK } from '../shared/legalFramework';

export const ResidentSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(2, "Name must be at least 2 characters"),
  email: z
    .union([z.literal(''), z.string().trim().email("Invalid email address")])
    .optional()
    .default(''),
  phone: z.string().min(6, "Phone number must be at least 6 digits"),
  isOwner: z.boolean(),
  syndicId: z.string(),
  buildingId: z.string(),
  apartmentId: z.string().nullable().optional(),
  cin: z.string().optional(),
  hasAccount: z.boolean().optional(),
  generatedPassword: z.string().optional(),
  invitationToken: z.string().optional(),
  invitationCode: z.string().optional(),
  invitationExpiresAt: z.string().optional(),
  invitationStatus: z.enum(['pending', 'accepted', 'expired']).optional(),
  credentialsCreatedAt: z.string().optional(),
  credentialsSharedAt: z.string().optional(),
  credentialsLastSharedMethod: z.enum(['pdf', 'copy']).optional(),
  credentialsAuditLog: z
    .array(
      z.object({
        action: z.enum(['generated', 'regenerated', 'shared_pdf', 'shared_copy']),
        timestamp: z.string(),
      })
    )
    .optional(),
  mustChangePassword: z.boolean().optional(),
});

export const ApartmentSchema = z.object({
  id: z.string().optional(),
  number: z.string().min(1, "Apartment number is required"),
  floor: z.number().int().min(-5, "Invalid floor (must be -5 or higher)"),
  area: z.number().nonnegative("Area must be non-negative"),
  buildingId: z.string(),
  monthlyFees: z.number().nonnegative("Fees cannot be negative"),
  tantiemes: z.number().nonnegative().optional().default(100),
  coproType: z.enum(['apartment', 'duplex', 'villa', 'commercial', 'parking', 'box']).optional().default('apartment'),
  ownerId: z.string().nullable().optional(),
  tenantId: z.string().nullable().optional(),
});

export const BuildingSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(2, "Building name is required"),
  address: z.string().min(3, "Address is required"),
  city: z.string().min(2, "City is required"),
  postalCode: z.string().max(20).optional(),
  ice: z.string().max(50).optional(),
  rc: z.string().max(50).optional(),
  monthlySyndicFees: z.number().nonnegative(),
  totalTantiemes: z.number().int().positive().max(1_000_000).optional().default(1000),
  reserveFundRate: z
    .number()
    .finite()
    .min(0)
    .max(100)
    .optional()
    .default(DEFAULT_LEGAL_FRAMEWORK.rules.defaultReserveFundPercent),
  bankName: z.string().optional(),
  bankRib: z.string().optional(),
  managerName: z.string().optional(),
  managerPhone: z.string().optional(),
  disableCommunityChat: z.boolean().optional(),
  syndicId: z.string(),
});

const DATA_IMAGE_LOGO_RE = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;

export const SyndicSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(2, "Company name is required"),
  logoUrl: z
    .string()
    .max(250_000, "Logo image is too large")
    .refine((val) => {
      if (!val) return true;
      if (DATA_IMAGE_LOGO_RE.test(val)) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    }, "Logo URL must be a valid HTTP(S) URL or image upload")
    .optional(),
  syndicType: z.enum(['professionnel', 'benevole']).optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  ice: z.string().optional(),
  taxId: z.string().optional(),
  rc: z.string().optional(),
  patente: z.string().optional(),
  bankName: z.string().optional(),
  rib: z.string().optional(),
});

export const TransactionSchema = z.object({
  id: z.string().optional(),
  description: z.string().min(3, "Le libellé de l'opération est obligatoire (min 3 caractères)"),
  amount: z.number().finite().positive("Le montant doit être supérieur à 0").refine((n) => Math.round(n * 100) > 0, "Le montant doit être supérieur à 0.01"),
  type: z.enum(['income', 'expense']),
  category: z
    .enum([
      'maintenance',
      'fees',
      'salary',
      'utility',
      'reserve',
      'insurance',
      'bank_fees',
      'legal',
      'cleaning',
      'security',
      'elevator',
      'reimbursement',
      'other',
    ])
    .optional(),
  fundType: z.enum(['courant', 'reserve']).default('courant'),
  paymentMethod: z.enum(['virement', 'cmi', 'versement', 'versement_especes', 'cheque', 'especes']).optional(),
  date: z.string(),
  reference: z.string().optional(),
  documentType: z.enum(['facture', 'quittance', 'recu', 'devis', 'releve', 'autre']).optional(),
  invoiceNumber: z.string().optional(),
  thirdPartyName: z.string().optional(),
  thirdPartyIce: z.string().optional(),
  bankName: z.string().optional(),
  lotNumber: z.string().optional(),
  notes: z.string().optional(),
  overdraftOverrideReason: z.string().trim().min(3, "Motif de dépassement requis (min 3 caractères)").max(1000).optional(),
});

export const PrestataireSchema = z.object({
  id: z.string().min(1).max(120).optional(),
  syndicId: z.string().max(120).optional(),
  buildingId: z.string().min(1).max(120),
  name: z.string().trim().min(1).max(200),
  contactPerson: z.string().max(200).optional(),
  category: z.enum([
    'plumbing',
    'electrical',
    'elevator',
    'security',
    'cleaning',
    'gardener',
    'locksmith',
    'painting',
    'air_conditioning',
    'insurance',
    'other',
  ]),
  phone: z.string().trim().min(4).max(40),
  whatsapp: z.string().max(40).optional(),
  email: z.string().max(200).optional().default(''),
  city: z.string().max(120).optional(),
  address: z.string().max(300).optional(),
  ice: z.string().max(60).optional(),
  rc: z.string().max(60).optional(),
  ifNumber: z.string().max(60).optional(),
  rib: z.string().max(60).optional(),
  bankName: z.string().max(120).optional(),
  contractRef: z.string().max(120).optional(),
  contractType: z.enum(['mensuel', 'annuel', 'ponctuel']).optional(),
  monthlyRetainer: z.number().finite().nonnegative().max(1e9).optional(),
  hourlyRate: z.union([z.number().finite().nonnegative().max(1e7), z.string().max(60)]).optional(),
  availability: z.enum(['24/7', 'business_hours', 'on_call']).optional(),
  verified: z.boolean().optional(),
  isVerifiedBySyndic: z.boolean().optional(),
  isEmergency247: z.boolean().optional(),
  active: z.boolean().optional(),
  responseTimeHours: z.number().finite().nonnegative().max(10000).optional(),
  description: z.string().max(2000).optional(),
  notes: z.string().max(5000).optional(),
  specialties: z.array(z.string().max(100)).max(30).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export type ValidResident = z.infer<typeof ResidentSchema>;
export type ValidApartment = z.infer<typeof ApartmentSchema>;
export type ValidBuilding = z.infer<typeof BuildingSchema>;
export type ValidSyndic = z.infer<typeof SyndicSchema>;
export type ValidTransaction = z.infer<typeof TransactionSchema>;
export type ValidPrestataire = z.infer<typeof PrestataireSchema>;

