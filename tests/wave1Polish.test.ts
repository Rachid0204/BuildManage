import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCommandService } from '../server/domain/command.service';
import type { State } from '../server/repository';

const syndicActor = { uid: 'owner-1', role: 'syndic', syndicId: 'cab-1' } as const;
const residentActor = {
  uid: 'user-res-res-invited',
  role: 'resident',
  syndicId: 'cab-1',
  buildingId: 'bld-1',
} as const;
const providerActor = {
  uid: 'user-prest-prov-1',
  role: 'provider',
  syndicId: 'cab-1',
  buildingId: 'bld-1',
} as const;

let opSeq = 0;
function runOp(
  service: ReturnType<typeof createCommandService>,
  actor: any,
  operation: string,
  args: any[],
) {
  opSeq += 1;
  return service.runOperation(actor, operation, args, `wave1-op-${opSeq}`);
}

function createWave1Fixture(): State {
  return {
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
        uid: 'user-prest-prov-1',
        email: 'provider@test.ma',
        profile: {
          uid: 'user-prest-prov-1',
          email: 'provider@test.ma',
          role: 'provider',
          syndicId: 'cab-1',
          buildingId: 'bld-1',
          prestataireId: 'prov-1',
          emailVerified: true,
        },
      },
    ],
    syndik_prod_resident_accounts_v1: [
      {
        residentId: 'res-invited',
        email: 'invited.resident@test.ma',
        name: 'Invited Resident',
        phone: '0661000011',
        cin: 'BK100200',
        isOwner: true,
        syndicId: 'cab-1',
        buildingId: 'bld-1',
        apartmentId: 'apt-1',
        passwordHash: 'hash-1',
        mustChangePassword: true,
      },
    ],
    syndik_prod_prestataire_accounts_v1: [
      {
        prestataireId: 'prov-1',
        email: 'provider@test.ma',
        name: 'Artisan Atlas',
        contactPerson: 'Hassan',
        category: 'Plomberie',
        syndicId: 'cab-1',
        buildingId: 'bld-1',
        passwordHash: 'hash-p',
        mustChangePassword: false,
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
        phone: '0661999999',
        email: 'provider@test.ma',
        hasAccount: true,
        active: true,
      },
    ],
    syndik_prod_syndics_v1: [
      {
        id: 'cab-1',
        name: 'Cabinet Atlas',
        createdBy: 'owner-1',
        subscriptionPlan: 'pro',
        subscriptionStatus: 'active',
        subscriptionExpiry: '2099-01-01',
        buildings: [
          {
            id: 'bld-1',
            syndicId: 'cab-1',
            name: 'Résidence Anfa',
            address: '12 Bd Anfa',
            city: 'Casablanca',
            monthlySyndicFees: 400,
            totalTantiemes: 1000,
            reserveFundRate: 5,
            apartments: [
              {
                id: 'apt-1',
                buildingId: 'bld-1',
                number: 'A1',
                floor: 1,
                area: 90,
                tantiemes: 500,
                ownerId: 'res-invited',
                tenantId: null,
                monthlyFees: 400,
              },
              {
                id: 'apt-2',
                buildingId: 'bld-1',
                number: 'A2',
                floor: 2,
                area: 90,
                tantiemes: 500,
                ownerId: null,
                tenantId: null,
                monthlyFees: 400,
              },
            ],
            residents: [
              {
                id: 'res-invited',
                syndicId: 'cab-1',
                buildingId: 'bld-1',
                apartmentId: 'apt-1',
                name: 'Invited Resident',
                email: 'invited.resident@test.ma',
                phone: '0661000011',
                cin: 'BK100200',
                isOwner: true,
                hasAccount: true,
                mustChangePassword: true,
              },
            ],
            documents: [],
            announcements: [],
            financials: {
              balance: 0,
              reserveFundBalance: 0,
              transactions: [],
              openingWorkingBalance: 0,
              openingReserveBalance: 0,
              openingBalancesRecordedAt: '2026-01-01T00:00:00.000Z',
            },
          },
          {
            id: 'bld-2',
            syndicId: 'cab-1',
            name: 'Résidence Racine',
            address: '5 Rue Racine',
            city: 'Casablanca',
            monthlySyndicFees: 500,
            totalTantiemes: 10000,
            reserveFundRate: 5,
            apartments: [
              {
                id: 'apt-b2-1',
                buildingId: 'bld-2',
                number: 'B1',
                floor: 1,
                area: 120,
                tantiemes: 2500,
                ownerId: null,
                tenantId: null,
                monthlyFees: 500,
              },
            ],
            residents: [],
            documents: [],
            announcements: [],
            financials: {
              balance: 0,
              reserveFundBalance: 0,
              transactions: [],
              openingWorkingBalance: 0,
              openingReserveBalance: 0,
              openingBalancesRecordedAt: '2026-01-01T00:00:00.000Z',
            },
          },
        ],
      },
    ],
    syndik_prod_charges_v1: [],
    syndik_prod_maintenance_v1: [],
    syndik_prod_chat_v1: [],
    syndik_prod_notifications_v1: [],
  };
}

test('Wave 1: updateBuilding persists 10,000 tantièmes and disableCommunityChat blocks neighbor chat while allowing syndic channel', async () => {
  const state = createWave1Fixture();
  const service = createCommandService(state);

  await runOp(service, syndicActor, 'updateBuilding', [
    'bld-1',
    {
      totalTantiemes: 10000,
      postalCode: '20100',
      ice: '001234567000089',
      rc: 'RC-9988',
      disableCommunityChat: true,
    },
  ]);

  const updated = state.syndik_prod_syndics_v1[0].buildings[0];
  assert.equal(updated.totalTantiemes, 10000);
  assert.equal(updated.postalCode, '20100');
  assert.equal(updated.ice, '001234567000089');
  assert.equal(updated.rc, 'RC-9988');
  assert.equal(updated.disableCommunityChat, true);

  await assert.rejects(
    () =>
      runOp(service, residentActor, 'sendChatMessage', [
        {
          buildingId: 'bld-1',
          channelId: 'general',
          channelType: 'general',
          senderName: 'Invited Resident',
          content: 'Bonjour les voisins',
        },
      ]),
    /désactivée par le syndic/i,
  );

  const directMsg: any = await runOp(service, residentActor, 'sendChatMessage', [
    {
      buildingId: 'bld-1',
      channelId: 'syndic',
      channelType: 'syndic',
      senderName: 'Invited Resident',
      content: 'Bonjour Monsieur le Syndic',
    },
  ]);
  assert.equal(directMsg.channelId, 'syndic');
});

test('Wave 1: phone-only resident creation, multi-building contact email, and explicit setResidentRole guardrails', async () => {
  const state = createWave1Fixture();
  const service = createCommandService(state);

  // 1) Phone-only copropriétaire without email
  const phoneOnlyRes: any = await runOp(service, syndicActor, 'addResident', [
    {
      syndicId: 'cab-1',
      buildingId: 'bld-1',
      name: 'Haj Mohamed',
      email: '',
      phone: '0661223344',
      cin: 'BE998877',
      isOwner: true,
    },
    false,
  ]);
  assert.equal(phoneOnlyRes.email, '');
  assert.equal(phoneOnlyRes.hasAccount, false);

  // 2) Multi-building investor using the same contact email in building 2 without credentials
  const secondBuildingRes: any = await runOp(service, syndicActor, 'addResident', [
    {
      syndicId: 'cab-1',
      buildingId: 'bld-2',
      name: 'Invited Resident',
      email: 'invited.resident@test.ma',
      phone: '0661000011',
      cin: 'BK100200',
      isOwner: true,
    },
    false,
  ]);
  assert.equal(secondBuildingRes.email, 'invited.resident@test.ma');

  // 3) Duplicate contact email in the SAME building is still rejected
  await assert.rejects(
    () =>
      runOp(service, syndicActor, 'addResident', [
        {
          syndicId: 'cab-1',
          buildingId: 'bld-2',
          name: 'Duplicate Same Building',
          email: 'invited.resident@test.ma',
          phone: '0661000099',
          isOwner: false,
        },
        false,
      ]),
    /Email déjà lié à un compte/i,
  );

  // 4) setResidentRole switches role when 0 lots are linked, but rejects when a lot is linked
  const switched: any = await runOp(service, syndicActor, 'setResidentRole', [
    {
      buildingId: 'bld-1',
      residentId: phoneOnlyRes.id,
      isOwner: false,
    },
  ]);
  assert.equal(switched.isOwner, false);

  await assert.rejects(
    () =>
      runOp(service, syndicActor, 'setResidentRole', [
        {
          buildingId: 'bld-1',
          residentId: 'res-invited',
          isOwner: false,
        },
      ]),
    /Retirez d'abord les lots associés/i,
  );
});

test('Wave 1: invited residents receive queued emails and syndic is notified when provider completes resident ticket', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevTestMode = process.env.SYNDIK_TEST_MODE;
  process.env.NODE_ENV = 'test';
  process.env.SYNDIK_TEST_MODE = 'true';

  try {
    const state = createWave1Fixture();
    const service = createCommandService(state);

    // Announcement queues email even though res-invited is ONLY in syndik_prod_resident_accounts_v1 (not registered_users_v1)
    const ann: any = await runOp(service, syndicActor, 'addAnnouncement', [
      'bld-1',
      {
        title: 'Coupure eau programmée',
        content: 'Intervention ONEE demain de 9h à 12h.',
        priority: 'urgent',
        category: 'travaux',
      },
    ]);
    assert.equal(ann.category, 'travaux');

    const outboxAfterAnn = Object.values(state.__outbox || {}) as any[];
    assert.ok(
      outboxAfterAnn.some((m) => m.to === 'invited.resident@test.ma'),
      'Expected queued email to invited resident in __outbox',
    );

    // Edit & delete announcement
    const editedAnn: any = await runOp(service, syndicActor, 'updateAnnouncement', [
      'bld-1',
      ann.id,
      {
        title: 'Coupure eau reportée',
        content: 'Intervention ONEE reportée à jeudi.',
        priority: 'normal',
        category: 'general',
      },
    ]);
    assert.equal(editedAnn.title, 'Coupure eau reportée');
    assert.equal(editedAnn.category, 'general');

    await runOp(service, syndicActor, 'deleteAnnouncement', ['bld-1', ann.id]);
    assert.equal(state.syndik_prod_syndics_v1[0].buildings[0].announcements.length, 0);

    // Resident ticket assigned to provider -> provider marks status: 'completed' (sets completionPending) -> BOTH resident and syndic notified
    const ticket: any = await runOp(service, residentActor, 'addMaintenanceRequest', [
      {
        buildingId: 'bld-1',
        residentId: 'res-invited',
        residentName: 'Invited Resident',
        apartmentId: 'apt-1',
        apartmentNumber: 'Lot A1',
        title: 'Fuite colonne montante',
        description: 'Fuite visible au 1er étage.',
        category: 'plumbing',
        priority: 'high',
      },
    ]);

    await runOp(service, syndicActor, 'updateMaintenanceRequest', [
      ticket.id,
      { status: 'in_progress', prestataireId: 'prov-1', assignedTo: 'prov-1' },
    ]);

    state.syndik_prod_notifications_v1 = [];
    await runOp(service, providerActor, 'updateMaintenanceRequest', [
      ticket.id,
      { status: 'completed' },
      { note: 'Joint remplacé et testé.', updatedByRole: 'provider' },
    ]);

    const notifications = state.syndik_prod_notifications_v1 as any[];
    const residentNotice = notifications.find((n) => n.userId === 'user-res-res-invited');
    const syndicNotice = notifications.find((n) => n.userId === 'owner-1');
    assert.ok(residentNotice, 'Expected resident notification on provider completion');
    assert.equal(residentNotice.link, '/resident');
    assert.ok(syndicNotice, 'Expected cabinet syndic notification on provider completion');
    assert.equal(syndicNotice.link, '/maintenance');
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevTestMode === undefined) delete process.env.SYNDIK_TEST_MODE;
    else process.env.SYNDIK_TEST_MODE = prevTestMode;
  }
});

test('Wave 1: saveSyndic logoUrl accepts bounded base64 data URI and rejects oversized payloads', async () => {
  const state = createWave1Fixture();
  const service = createCommandService(state);
  const tinyPngDataUri =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6b6sAAAAASUVORK5CYII=';

  await runOp(service, syndicActor, 'saveSyndic', [
    {
      id: 'cab-1',
      name: 'Cabinet Atlas',
      logoUrl: tinyPngDataUri,
      phone: '0522001122',
      city: 'Casablanca',
    },
  ]);
  assert.equal(state.syndik_prod_syndics_v1[0].logoUrl, tinyPngDataUri);
  assert.equal(state.syndik_prod_syndics_v1[0].phone, '0522001122');

  const oversizedDataUri = `data:image/png;base64,${'A'.repeat(260_000)}`;
  await assert.rejects(() =>
    runOp(service, syndicActor, 'saveSyndic', [
      { id: 'cab-1', name: 'Cabinet Atlas', logoUrl: oversizedDataUri },
    ]),
  );
});
