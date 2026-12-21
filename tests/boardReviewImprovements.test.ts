import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createCommandService } from '../server/domain/command.service';
import type { State } from '../server/repository';
import {
  generateSubscriptionInvoicePDF,
  resolveSubscriptionInvoiceClientMeta,
} from '../services/pdf/subscriptionPdf';
import {
  buildingNeedsOpeningBalances,
  computeCabinetPortfolioOverview,
} from '../utils/portfolioOverview';
import { PLAN_CATALOG, PLANS } from '../utils/subscriptionPolicy';
import {
  buildQuittanceConfirmationWhatsApp,
  buildWhatsAppUrl,
} from '../utils/whatsapp';

const adminActor = { uid: 'admin-1', role: 'admin' } as const;
const syndicActor = { uid: 'owner-1', role: 'syndic', syndicId: 'cab-1' } as const;

let seq = 0;
function runOp(
  service: ReturnType<typeof createCommandService>,
  actor: any,
  operation: string,
  args: any[],
) {
  seq += 1;
  return service.runOperation(actor, operation, args, `board-review-op-${seq}`);
}

test('Item 1: PLAN_CATALOG and manifest.webmanifest eliminate retired Le Souk / 4-channel copy and use regulatory-neutral wording', () => {
  const forbiddenPatterns = [
    /le souk/i,
    /سوق الإقامة/,
    /4 canaux/i,
    /4 قنوات/,
  ];

  for (const planKey of ['starter', 'professional', 'enterprise'] as const) {
    const entry = PLAN_CATALOG[planKey];
    assert.ok(entry.highlightsFr.length >= 5, `${planKey} highlightsFr count`);
    assert.ok(entry.highlightsAr.length >= 5, `${planKey} highlightsAr count`);
    for (const line of [...entry.highlightsFr, ...entry.highlightsAr]) {
      for (const pat of forbiddenPatterns) {
        assert.equal(
          pat.test(line),
          false,
          `Unexpected retired feature copy in ${planKey}: "${line}"`,
        );
      }
    }
  }

  // Verify Wave 2 selling points are surfaced in public plan catalog
  assert.ok(
    PLAN_CATALOG.starter.highlightsFr.some((l) => l.includes('10 000') && l.includes('tantièmes')),
    'Starter highlights 1 000 / 10 000 tantièmes support',
  );
  assert.ok(
    PLAN_CATALOG.professional.highlightsFr.some((l) => /Import Excel\s*\/\s*CSV/i.test(l)),
    'Pro highlights Excel/CSV onboarding',
  );
  assert.ok(
    PLAN_CATALOG.professional.highlightsFr.some((l) => /Quitus PDF/i.test(l)),
    'Pro highlights Vente / Mutation & Quitus PDF',
  );
  assert.ok(
    PLAN_CATALOG.enterprise.highlightsFr.some((l) => /Portefeuille Cabinet/i.test(l)),
    'Enterprise highlights Vue Portefeuille Cabinet cockpit',
  );

  const manifestPath = path.resolve(process.cwd(), 'public/manifest.webmanifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.name, 'SyndicUnion');
  assert.equal(manifest.short_name, 'SyndicUnion');
  assert.equal(
    /18-00|106-12|le souk/i.test(manifest.description),
    false,
    'Manifest description should remain regulatory-neutral and free of retired modules',
  );
});

test('Item 2: SaaS invoices freeze buyer fiscal snapshot (CGI Art. 145) and allow expired cabinets to save ICE at renewal checkout', async () => {
  const state: State = {
    __platformBillingConfig: {
      bankTransfer: {
        enabled: true,
        bankName: 'Attijariwafa Bank',
        accountHolder: 'SyndicUnion SARL',
        rib: '007780001234567890123456',
      },
    } as any,
    syndik_prod_syndics_v1: [
      {
        id: 'cab-1',
        name: 'Cabinet Atlas Gestion',
        email: 'contact@atlas-syndic.ma',
        phone: '0522001122',
        address: '45 Bd Zerktouni',
        city: 'Casablanca',
        rc: 'RC-CASA-4455',
        taxId: 'IF-889900',
        logoUrl: '',
        createdBy: 'owner-1',
        subscriptionPlan: 'professional',
        subscriptionStatus: 'expired',
        subscriptionExpiry: '2025-01-01T00:00:00.000Z',
        buildings: [],
      },
    ],
  } as any;

  const service = createCommandService(state);

  // Non-fiscal cabinet profile edits while expired must still be rejected with 402
  await assert.rejects(
    () =>
      runOp(service, syndicActor, 'saveSyndic', [
        { id: 'cab-1', name: 'Renamed While Expired' },
      ]),
    (err: any) => err?.status === 402,
  );

  // Invalid ICE length is rejected with 400
  await assert.rejects(
    () =>
      runOp(service, syndicActor, 'saveSyndic', [
        { id: 'cab-1', ice: '12345' },
      ]),
    (err: any) => err?.status === 400,
  );

  // Fiscal-only ICE update at checkout succeeds even while expired and normalizes whitespace
  const updatedCab = await runOp(service, syndicActor, 'saveSyndic', [
    { id: 'cab-1', ice: '001 234 567 000 089' },
  ]);
  assert.equal(updatedCab.ice, '001234567000089');

  // Submitting a bank transfer request records syndicIce, and approving it freezes full buyer fiscal snapshot
  const transferReq = await runOp(
    service,
    syndicActor,
    'submitSubscriptionBankTransfer',
    [
      {
        syndicId: 'cab-1',
        plan: 'professional',
        months: 1,
        transferReference: 'VIR-ATLAS-2026-01',
        bankName: 'Attijariwafa Bank',
        transferDate: '2026-12-20',
      },
    ],
  );
  assert.equal(transferReq.syndicIce, '001234567000089');

  await runOp(service, adminActor, 'reviewSubscriptionBankTransfer', [
    {
      requestId: transferReq.id,
      action: 'approve',
    },
  ]);

  const payments = state.syndik_prod_subscription_payments_v1 || [];
  assert.equal(payments.length, 1);
  const frozenPayment = payments[0];
  assert.equal(frozenPayment.syndicIce, '001234567000089');
  assert.equal(frozenPayment.syndicRc, 'RC-CASA-4455');
  assert.equal(frozenPayment.syndicTaxId, 'IF-889900');
  assert.equal(frozenPayment.syndicAddress, '45 Bd Zerktouni');
  assert.equal(frozenPayment.syndicCity, 'Casablanca');

  // Mutate live cabinet fiscal fields afterwards and verify historical PDF keeps frozen snapshot
  await runOp(service, syndicActor, 'saveSyndic', [
    {
      id: 'cab-1',
      ice: '999888777000011',
      rc: 'RC-RABAT-9999',
      city: 'Rabat',
    },
  ]);

  const liveCabinet = state.syndik_prod_syndics_v1![0];
  assert.equal(liveCabinet.ice, '999888777000011');

  const frozenMeta = resolveSubscriptionInvoiceClientMeta(
    frozenPayment,
    liveCabinet as any,
  );
  assert.deepEqual(frozenMeta, [
    '45 Bd Zerktouni, Casablanca',
    'ICE : 001234567000089',
    'RC : RC-CASA-4455',
    'IF : IF-889900',
    'Email : contact@atlas-syndic.ma',
  ]);

  const doc = generateSubscriptionInvoicePDF(frozenPayment, liveCabinet as any, {
    companyName: 'SyndicUnion SARL',
    legalForm: 'SARL',
    address: 'Technopark',
    city: 'Casablanca',
    ice: '002233445000066',
    rc: '556677',
    ifNumber: '11223344',
    patente: '33445566',
    email: 'billing@syndicunion.ma',
    phone: '+212522000000',
    vatRate: 20,
    invoicePrefix: 'FAC',
    receiptPrefix: 'REC',
  });
  assert.ok(doc.output().startsWith('%PDF-'), 'Produces valid PDF binary');

  // Legacy pre-snapshot payments without syndicIce still fall back cleanly to syndic.ice
  const legacyPayment = {
    ...frozenPayment,
    id: 'legacy-pay-1',
    amount: PLANS.professional.price,
    syndicIce: undefined,
    syndicRc: undefined,
    syndicCity: undefined,
  };
  const legacyMeta = resolveSubscriptionInvoiceClientMeta(
    legacyPayment as any,
    liveCabinet as any,
  );
  assert.ok(
    legacyMeta.includes('ICE : 999888777000011'),
    'Pre-snapshot legacy payment falls back to current syndic ICE',
  );
  assert.ok(
    legacyMeta.includes('RC : RC-RABAT-9999'),
    'Pre-snapshot legacy payment falls back to current syndic RC',
  );
});

test('Item 3: buildQuittanceConfirmationWhatsApp supports FR/AR and +212 / MRE numbers', () => {
  const frMsg = buildQuittanceConfirmationWhatsApp({
    residentName: 'Mme Nadia El Fassi',
    buildingName: 'Résidence Anfa Sky',
    lotLabel: 'Lot A12',
    quittanceNumber: 'QUIT-2026-0042',
    amountFormatted: '450,00 MAD',
    periodLabel: 'Décembre 2026',
    paymentMethodLabel: 'Espèces',
    syndicName: 'Cabinet Atlas',
    isAr: false,
  });
  assert.ok(frMsg.includes('QUIT-2026-0042'));
  assert.ok(frMsg.includes('450,00 MAD'));
  assert.ok(frMsg.includes('Espèces'));
  assert.ok(frMsg.includes('Résidence Anfa Sky (Lot A12)'));

  const arMsg = buildQuittanceConfirmationWhatsApp({
    residentName: 'السيد كريم بناني',
    buildingName: 'إقامة النخيل',
    lotLabel: 'شقة B4',
    quittanceNumber: 'QUIT-2026-0043',
    amountFormatted: '600,00 MAD',
    periodLabel: 'دجنبر 2026',
    paymentMethodLabel: 'شيك',
    syndicName: 'مكتب الأطلس',
    isAr: true,
  });
  assert.ok(arMsg.includes('QUIT-2026-0043'));
  assert.ok(arMsg.includes('شيك'));
  assert.ok(arMsg.includes('إقامة النخيل (شقة B4)'));

  const localUrl = buildWhatsAppUrl('06 61 22 33 44', frMsg);
  assert.ok(localUrl?.startsWith('https://wa.me/212661223344?text='));

  const mreUrl = buildWhatsAppUrl('+33 6 12 34 56 78', frMsg);
  assert.ok(mreUrl?.startsWith('https://wa.me/33612345678?text='));
});

test('Items 4 & 5: Multi-building portfolio overview and opening-balance cutover detection', () => {
  const b1: any = {
    id: 'b-1',
    name: 'Résidence Al Manar',
    city: 'Casablanca',
    apartments: [{ id: 'a1', number: '1' }, { id: 'a2', number: '2' }],
    residents: [],
    financials: {
      openingWorkingBalance: 15000,
      openingReserveBalance: 5000,
      openingBalancesRecordedAt: '2026-01-01T00:00:00.000Z',
      transactions: [],
    },
  };
  const b2: any = {
    id: 'b-2',
    name: 'Résidence Les Orangers',
    city: 'Rabat',
    apartments: [
      { id: 'b2-a1', number: '1' },
      { id: 'b2-a2', number: '2' },
      { id: 'b2-a3', number: '3', archivedAt: '2026-06-01T00:00:00.000Z' },
    ],
    residents: [],
    financials: {
      transactions: [],
    },
  };
  const bArchived: any = {
    id: 'b-arch',
    name: 'Ancienne Résidence',
    archivedAt: '2026-05-01T00:00:00.000Z',
    apartments: [{ id: 'x1', number: '1' }],
    residents: [],
    financials: { transactions: [] },
  };

  assert.equal(buildingNeedsOpeningBalances(b1), false);
  assert.equal(buildingNeedsOpeningBalances(b2), true);

  // Single active building -> portfolio cockpit hidden (null)
  assert.equal(computeCabinetPortfolioOverview([b1, bArchived]), null);

  const overview = computeCabinetPortfolioOverview(
    [b1, b2, bArchived],
    [
      {
        id: 'c-1',
        syndicId: 'cab-1',
        buildingId: 'b-1',
        apartmentId: 'a1',
        residentId: 'r1',
        amount: 500,
        paidAmount: 500,
        status: 'paid',
        dueDate: '2026-01-10',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'c-2',
        syndicId: 'cab-1',
        buildingId: 'b-2',
        apartmentId: 'b2-a1',
        residentId: 'r2',
        amount: 800,
        paidAmount: 200,
        status: 'overdue',
        dueDate: '2025-11-10',
        createdAt: '2025-11-01T00:00:00.000Z',
      },
    ] as any,
    [
      {
        id: 'p-1',
        buildingId: 'b-2',
        chargeId: 'c-2',
        residentId: 'r2',
        residentName: 'Karim',
        apartmentNumber: '1',
        amount: 600,
        paymentMethod: 'virement',
        bankName: 'CIH',
        referenceNumber: 'VIR-1',
        submissionDate: '2026-12-19',
        status: 'pending',
      },
    ] as any,
    [
      {
        id: 'm-1',
        buildingId: 'b-2',
        title: 'Panne ascenseur bloc A',
        description: 'Bloqué au 3ème',
        priority: 'high',
        status: 'pending',
        createdAt: '2026-12-20T08:00:00.000Z',
      },
      {
        id: 'm-2',
        buildingId: 'b-1',
        title: 'Ampoule parking',
        description: 'Remplacée',
        priority: 'low',
        status: 'completed',
        createdAt: '2026-12-10T08:00:00.000Z',
      },
    ] as any,
  );

  assert.ok(overview);
  assert.equal(overview.buildingsCount, 2);
  assert.equal(overview.totalPortfolioLots, 4); // 2 in b1 + 2 non-archived in b2
  assert.equal(overview.totalPortfolioOperating, 15000);
  assert.equal(overview.totalPortfolioReserve, 5000);
  assert.equal(overview.totalPendingProofs, 1);
  assert.equal(overview.totalOpenMaintenance, 1);
  assert.equal(overview.totalUrgentMaintenance, 1);
  assert.equal(overview.totalOverdueAmountMad, 600);
  assert.equal(overview.buildingsNeedingOpeningBalances, 1);
  assert.equal(overview.buildingsWithAttentionCount, 1);

  const row1 = overview.rows.find((r) => r.building.id === 'b-1')!;
  assert.equal(row1.collectionRate, 100);
  assert.equal(row1.attentionCount, 0);

  const row2 = overview.rows.find((r) => r.building.id === 'b-2')!;
  assert.equal(row2.collectionRate, 25);
  assert.equal(row2.pendingProofsCount, 1);
  assert.equal(row2.urgentMaintenanceCount, 1);
  assert.equal(row2.needsOpeningBalances, true);
  assert.equal(row2.attentionCount, 3);
});
