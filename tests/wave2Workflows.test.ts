import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCommandService } from '../server/domain/command.service';
import type { State } from '../server/repository';
import {
  buildOverdueReminderWhatsApp,
  buildWhatsAppUrl,
  normalizeMoroccanWhatsAppNumber,
} from '../utils/whatsapp';

const syndicActor = { uid: 'owner-1', role: 'syndic', syndicId: 'cab-1' } as const;
const residentActor = {
  uid: 'user-res-res-1',
  role: 'resident',
  syndicId: 'cab-1',
  buildingId: 'bld-1',
  residentId: 'res-1',
} as const;
const providerActor = {
  uid: 'user-prest-prov-1',
  role: 'provider',
  syndicId: 'cab-1',
  buildingId: 'bld-1',
  prestataireId: 'prov-1',
} as const;

let opSeq = 0;
function runOp(
  service: ReturnType<typeof createCommandService>,
  actor: any,
  operation: string,
  args: any[],
) {
  opSeq += 1;
  return service.runOperation(actor, operation, args, `wave2-op-${opSeq}`);
}

function createWave2Fixture(): State {
  return {
    __files: {
      'proof-file-1': {
        uploadedBy: 'user-res-res-1',
        syndicId: 'cab-1',
        buildingId: 'bld-1',
        mimeType: 'application/pdf',
        size: 1024,
        createdAt: '2026-11-01T10:00:00.000Z',
      },
    } as any,
    syndik_prod_registered_users_v1: [
      {
        uid: 'owner-1',
        email: 'syndic@test.ma',
        profile: {
          uid: 'owner-1',
          email: 'syndic@test.ma',
          role: 'syndic',
          syndicId: 'cab-1',
          emailVerified: true,
        },
      },
      {
        uid: 'user-res-res-1',
        email: 'karim@test.ma',
        profile: {
          uid: 'user-res-res-1',
          email: 'karim@test.ma',
          role: 'resident',
          syndicId: 'cab-1',
          buildingId: 'bld-1',
          residentId: 'res-1',
          emailVerified: true,
        },
      },
      {
        uid: 'user-prest-prov-1',
        email: 'artisan@test.ma',
        profile: {
          uid: 'user-prest-prov-1',
          email: 'artisan@test.ma',
          role: 'provider',
          syndicId: 'cab-1',
          buildingId: 'bld-1',
          prestataireId: 'prov-1',
          emailVerified: true,
        },
      },
    ],
    syndik_prod_prestataires_v1: [
      {
        id: 'prov-1',
        syndicId: 'cab-1',
        buildingId: 'bld-1',
        name: 'Artisan Atlas',
        contactPerson: 'Hassan',
        category: 'Plomberie',
        phone: '0661998877',
        email: 'artisan@test.ma',
        active: true,
      },
    ],
    syndik_prod_syndics_v1: [
      {
        id: 'cab-1',
        name: 'Cabinet Anfa',
        createdBy: 'owner-1',
        subscriptionPlan: 'pro',
        subscriptionStatus: 'active',
        subscriptionExpiry: '2099-01-01T00:00:00.000Z',
        buildings: [
          {
            id: 'bld-1',
            syndicId: 'cab-1',
            name: 'Résidence Al Yassamine',
            address: 'Bd Anfa',
            city: 'Casablanca',
            monthlySyndicFees: 300,
            totalTantiemes: 1000,
            reserveFundRate: 10,
            apartments: [
              {
                id: 'apt-1',
                buildingId: 'bld-1',
                number: 'A1',
                floor: 1,
                area: 90,
                tantiemes: 400,
                monthlyFees: 300,
                ownerId: 'res-1',
                tenantId: null,
              },
              {
                id: 'apt-2',
                buildingId: 'bld-1',
                number: 'A2',
                floor: 1,
                area: 90,
                tantiemes: 350,
                monthlyFees: 300,
                ownerId: 'res-2',
                tenantId: null,
              },
              {
                id: 'apt-3',
                buildingId: 'bld-1',
                number: 'B1',
                floor: 2,
                area: 70,
                tantiemes: 250,
                monthlyFees: 250,
                ownerId: null,
                tenantId: null,
              },
            ],
            residents: [
              {
                id: 'res-1',
                syndicId: 'cab-1',
                buildingId: 'bld-1',
                apartmentId: 'apt-1',
                name: 'Karim Bennani',
                email: 'karim@test.ma',
                phone: '0661112233',
                isOwner: true,
              },
              {
                id: 'res-2',
                syndicId: 'cab-1',
                buildingId: 'bld-1',
                apartmentId: 'apt-2',
                name: 'Nadia El Fassi',
                email: 'nadia@test.ma',
                phone: '0662445566',
                isOwner: true,
              },
              {
                id: 'res-3',
                syndicId: 'cab-1',
                buildingId: 'bld-1',
                apartmentId: '',
                name: 'Youssef Tazi',
                email: 'youssef@test.ma',
                phone: '0670778899',
                isOwner: true,
              },
            ],
            documents: [],
            announcements: [],
            financials: {
              balance: 5000,
              reserveFundBalance: 2000,
              openingWorkingBalance: 5000,
              openingReserveBalance: 2000,
              openingBalancesRecordedAt: '2026-01-01T00:00:00.000Z',
              transactions: [],
            },
          },
        ],
      },
    ],
    syndik_prod_charges_v1: [
      {
        id: 'chg-1',
        syndicId: 'cab-1',
        buildingId: 'bld-1',
        apartmentId: 'apt-1',
        residentId: 'res-1',
        amount: 300,
        paidAmount: 0,
        dueDate: '2026-10-05T00:00:00.000Z',
        status: 'unpaid',
        period: '2026-10',
        description: 'Cotisation Octobre 2026',
        chargeType: 'courante',
      },
      {
        id: 'chg-2',
        syndicId: 'cab-1',
        buildingId: 'bld-1',
        apartmentId: 'apt-1',
        residentId: 'res-1',
        amount: 300,
        paidAmount: 100,
        dueDate: '2026-11-05T00:00:00.000Z',
        status: 'unpaid',
        period: '2026-11',
        description: 'Cotisation Novembre 2026',
        chargeType: 'courante',
      },
    ],
    syndik_prod_payment_proofs_v1: [],
    syndik_prod_maintenance_v1: [
      {
        id: 'maint-1',
        buildingId: 'bld-1',
        residentId: 'res-1',
        apartmentId: 'apt-1',
        category: 'plumbing',
        priority: 'high',
        title: 'Fuite colonne montante',
        description: 'Fuite importante au sous-sol',
        status: 'in_progress',
        prestataireId: 'prov-1',
        assignedTo: 'prov-1',
        createdAt: '2026-11-10T10:00:00.000Z',
        updates: [],
      },
    ],
    syndik_prod_ag_v1: [],
  };
}

test('Wave 2: Moroccan (+212) and MRE WhatsApp phone normalization', () => {
  assert.equal(normalizeMoroccanWhatsAppNumber('06 61 22 33 44'), '212661223344');
  assert.equal(normalizeMoroccanWhatsAppNumber('07-70-11-22-33'), '212770112233');
  assert.equal(normalizeMoroccanWhatsAppNumber('05 22 44 55 66'), '212522445566');
  assert.equal(normalizeMoroccanWhatsAppNumber('+212 661 223344'), '212661223344');
  assert.equal(normalizeMoroccanWhatsAppNumber('+212 0661223344'), '212661223344');
  assert.equal(normalizeMoroccanWhatsAppNumber('002120770112233'), '212770112233');
  assert.equal(normalizeMoroccanWhatsAppNumber('661223344'), '212661223344');
  assert.equal(normalizeMoroccanWhatsAppNumber('+33 6 12 34 56 78'), '33612345678');
  assert.equal(normalizeMoroccanWhatsAppNumber('123'), null);
  assert.equal(normalizeMoroccanWhatsAppNumber(''), null);

  const url = buildWhatsAppUrl('06 61 22 33 44', 'Bonjour Syndic');
  assert.equal(url, 'https://wa.me/212661223344?text=Bonjour%20Syndic');

  const arMsg = buildOverdueReminderWhatsApp({
    residentName: 'كريم',
    buildingName: 'إقامة الياسمين',
    lotLabel: 'Lot A1',
    totalOverdueFormatted: '600,00 MAD',
    overdueCount: 2,
    bankRib: '007780000123456789000012',
    isAr: true,
  });
  assert.match(arMsg, /إقامة الياسمين/);
  assert.match(arMsg, /007780000123456789000012/);
});

test('Wave 2: importCoproprieteBatch deduplicates multi-lot owners and creates opening arrears', async () => {
  const state = createWave2Fixture();
  const service = createCommandService(state);

  const result = await runOp(service, syndicActor, 'importCoproprieteBatch', [
    {
      buildingId: 'bld-1',
      rows: [
        {
          number: 'C1',
          floor: 3,
          area: 100,
          tantiemes: 120,
          monthlyFees: 350,
          ownerName: 'Salma Berrada',
          ownerPhone: '0663112233',
          ownerEmail: 'salma.berrada@test.ma',
          ownerCin: 'BK778899',
          openingArrearsAmount: 700,
          openingArrearsPeriod: 'Reprise 2025',
        },
        {
          number: 'C2',
          floor: 3,
          area: 80,
          tantiemes: 90,
          monthlyFees: 280,
          ownerName: 'Salma Berrada',
          ownerPhone: '0663112233',
          ownerEmail: 'salma.berrada@test.ma',
          ownerCin: 'BK778899',
          tenantName: 'Omar Idrissi',
          tenantPhone: '0664001122',
        },
      ],
    },
  ]);

  assert.equal(result.createdLotsCount, 2);
  // 1 deduplicated owner + 1 tenant = 2 created residents
  assert.equal(result.createdResidentsCount, 2);
  assert.equal(result.createdArrearsCount, 1);

  const building = state.syndik_prod_syndics_v1![0].buildings[0];
  const lotC1 = building.apartments.find((a: any) => a.number === 'C1');
  const lotC2 = building.apartments.find((a: any) => a.number === 'C2');
  assert.ok(lotC1 && lotC2);
  assert.equal(lotC1.ownerId, lotC2.ownerId, 'Multi-lot owner must share single resident record');
  assert.ok(lotC2.tenantId, 'Tenant must be linked to C2');

  const arrearCharge = state.syndik_prod_charges_v1!.find(
    (c: any) => c.apartmentId === lotC1.id && c.chargeType === 'opening_arrears',
  );
  assert.ok(arrearCharge);
  assert.equal(arrearCharge.amount, 700);

  // Duplicate lot rejection
  await assert.rejects(
    () =>
      runOp(service, syndicActor, 'importCoproprieteBatch', [
        {
          buildingId: 'bld-1',
          rows: [{ number: 'C1', floor: 3, area: 100, tantiemes: 100 }],
        },
      ]),
    /existe déjà/i,
  );
});

test('Wave 2: AG draft with unassigned lot, show-of-hands tally, PV auto-archive, and quarterly operating budget split', async () => {
  const state = createWave2Fixture();
  const service = createCommandService(state);

  // 1. Drafting an AG succeeds even though lot B1 (apt-3) has ownerId: null
  const ag = await runOp(service, syndicActor, 'createAssembleeGenerale', [
    {
      buildingId: 'bld-1',
      title: 'AGO Annuelle 2026',
      type: 'AGO',
      convocationNumber: 1,
      date: '2026-11-15',
      time: '18:30',
      location: 'Hall Résidence',
      scrutineerName: 'Nadia El Fassi',
      resolutions: [
        {
          id: 'res-budget-annuel',
          title: 'Budget prévisionnel 2027',
          description: 'Adoption du budget annuel en 4 trimestres',
          majorityType: 'simple',
          generatesCharges: true,
          budgetAmount: 1000.01,
          budgetKind: 'annual_operating',
          installmentsCount: 4,
        },
      ],
    },
  ]);
  assert.equal(ag.status, 'planned');
  assert.equal(ag.scrutineerName, 'Nadia El Fassi');
  assert.equal(ag.attendees.length, 2, 'Only the 2 lots with owners are in initial draft roll');

  // 2. Opening voting is blocked until lot B1 has an assigned owner
  await assert.rejects(
    () => runOp(service, syndicActor, 'toggleAGVoting', [ag.id, true]),
    /Configurez les tantièmes et copropriétaires avant le vote/i,
  );

  // Assign Youssef Tazi (res-3) to lot B1 (apt-3)
  await runOp(service, syndicActor, 'assignApartmentOwner', [
    {
      buildingId: 'bld-1',
      apartmentId: 'apt-3',
      residentId: 'res-3',
      expectedOwnerId: null,
      reason: 'Acte de vente B1',
    },
  ]);

  // 3. Open voting, mark all 3 owners present, and record 1-click show-of-hands with 1 dissenting lot
  await runOp(service, syndicActor, 'toggleAGVoting', [ag.id, true]);
  await runOp(service, syndicActor, 'updateAGAttendee', [ag.id, 'res-1', 'present']);
  await runOp(service, syndicActor, 'updateAGAttendee', [ag.id, 'res-2', 'present']);
  await runOp(service, syndicActor, 'updateAGAttendee', [ag.id, 'res-3', 'present']);

  const afterHands = await runOp(service, syndicActor, 'recordAGShowOfHands', [
    ag.id,
    'res-budget-annuel',
    {
      defaultChoice: 'for',
      exceptions: { 'apt-3': 'against' },
    },
  ]);
  const resAfter = afterHands.resolutions[0];
  assert.equal(resAfter.votesFor, 750); // apt-1 (400) + apt-2 (350)
  assert.equal(resAfter.votesAgainst, 250); // apt-3 (250)
  assert.equal(resAfter.status, 'approved');

  // 4. Closing the AG auto-archives the PV into building.documents
  const closedAg = await runOp(service, syndicActor, 'saveAssembleeGenerale', [
    {
      ...afterHands,
      status: 'completed',
    },
  ]);
  assert.equal(closedAg.status, 'completed');
  const bldDocs = state.syndik_prod_syndics_v1![0].buildings[0].documents;
  const pvDoc = bldDocs.find((d: any) => d.id === `ag-pv-${ag.id}`);
  assert.ok(pvDoc, 'PV document must be auto-archived on AG completion');
  assert.equal(pvDoc.category, 'pv_ag');
  assert.equal(pvDoc.url, `#pv-ag:${ag.id}`);

  // 5. Generate quarterly annual_operating charges (4 installments x 3 lots = 12 charges, exact centime conservation)
  const genOut = await runOp(service, syndicActor, 'generateChargesFromAGResolution', [
    ag.id,
    'res-budget-annuel',
  ]);
  assert.equal(genOut.createdCharges.length, 12);
  assert.ok(genOut.createdCharges.every((c: any) => c.chargeType === 'courante'));
  const sumCents = genOut.createdCharges.reduce(
    (s: number, c: any) => s + Math.round(c.amount * 100),
    0,
  );
  assert.equal(sumCents, 100001, 'Total centimes across 12 quarterly installments must equal 1000.01 MAD');
});

test('Wave 2: submitPaymentProofsBatch groups multiple charges under a single transfer proof', async () => {
  const state = createWave2Fixture();
  const service = createCommandService(state);

  // Over-balance allocation must be rejected
  await assert.rejects(
    () =>
      runOp(service, residentActor, 'submitPaymentProofsBatch', [
        {
          buildingId: 'bld-1',
          allocations: [
            { chargeId: 'chg-1', amount: 300 },
            { chargeId: 'chg-2', amount: 250 }, // remaining on chg-2 is 200
          ],
          paymentMethod: 'virement',
          bankName: 'CIH Bank',
          referenceNumber: 'VIR-GROUP-01',
          receiptUrl: '/api/uploads/proof-file-1',
        },
      ]),
    /supérieur au solde/i,
  );

  // Valid grouped proof across chg-1 (300 MAD) and chg-2 (200 MAD remaining)
  const proofs = await runOp(service, residentActor, 'submitPaymentProofsBatch', [
    {
      buildingId: 'bld-1',
      allocations: [
        { chargeId: 'chg-1', amount: 300 },
        { chargeId: 'chg-2', amount: 200 },
      ],
      paymentMethod: 'virement',
      bankName: 'CIH Bank',
      referenceNumber: 'VIR-GROUP-01',
      receiptUrl: '/api/uploads/proof-file-1',
    },
  ]);

  assert.equal(proofs.length, 2);
  assert.equal(proofs[0].receiptUrl, '/api/uploads/proof-file-1');
  assert.equal(proofs[1].receiptUrl, '/api/uploads/proof-file-1');
  assert.equal(proofs[0].amount + proofs[1].amount, 500);
});

test('Wave 2: provider proposed cost & 1-click recordMaintenanceExpense with duplicate guard', async () => {
  const state = createWave2Fixture();
  const service = createCommandService(state);

  // Provider submits completion report with proposed cost & invoice ref
  await runOp(service, providerActor, 'updateMaintenanceRequest', [
    'maint-1',
    {
      status: 'completed',
      providerProposedCost: 850,
      providerInvoiceRef: 'FAC-ATLAS-99',
    },
    {
      note: 'Réparation effectuée et testée sous pression.',
    },
  ]);

  const updatedTicket = state.syndik_prod_maintenance_v1![0];
  assert.equal(updatedTicket.providerProposedCost, 850);
  assert.equal(updatedTicket.providerInvoiceRef, 'FAC-ATLAS-99');

  // Syndic posts 1-click accounting expense from the maintenance ticket
  const expResult = await runOp(service, syndicActor, 'recordMaintenanceExpense', [
    {
      buildingId: 'bld-1',
      requestId: 'maint-1',
      fundType: 'courant',
    },
  ]);

  assert.ok(expResult.transaction);
  assert.equal(expResult.transaction.amount, -850);
  assert.equal(updatedTicket.expenseTransactionId, expResult.transaction.id);
  assert.equal(state.syndik_prod_syndics_v1![0].buildings[0].financials.balance, 4150);

  // Attempting to double-post the same maintenance ticket as an expense is rejected with 409
  await assert.rejects(
    () =>
      runOp(service, syndicActor, 'recordMaintenanceExpense', [
        {
          buildingId: 'bld-1',
          requestId: 'maint-1',
          fundType: 'courant',
        },
      ]),
    /déjà été comptabilisée/i,
  );
});
