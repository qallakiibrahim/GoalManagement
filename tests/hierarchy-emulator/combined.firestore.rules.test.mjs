// Combined Firestore Security Rules Verification Suite (for offline Java Firestore Emulator).
// Targets the EXACT combined `/firestore.rules` file (ZERO live Firebase writes, demo-* only).
//
// Run on any host with Java >= 17:
//   npm --prefix tests/hierarchy-emulator run test:combined-rules

import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RULES_PATH = path.join(__dirname, '..', '..', 'firestore.rules');
const PROJECT_ID = 'demo-safeqms-kpi-series';
const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1';
const EMULATOR_PORT = Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8089);

const WS_A = 'ws-synth-combined-01';
const WS_B = 'ws-synth-other-02';
const MEMBERS_A = [
  'uid-admin',
  'uid-gd',
  'uid-alpha-dir',
  'uid-beta-dir',
  'uid-auditor',
  'uid-revoked',
];

let testEnv;

function dbFor(uid, emailVerified = true) {
  return testEnv.authenticatedContext(uid, { email_verified: emailVerified }).firestore();
}

function monthRef(db, wsId, kpiId, year, idx) {
  const mk = String(idx + 1).padStart(2, '0');
  return doc(db, 'workspaces', wsId, 'kpis', kpiId, 'series', year, 'months', mk);
}

function makeFullKpi(wsId, kpiId, overrides = {}) {
  return {
    id: kpiId,
    workspaceId: wsId,
    ownerUid: 'uid-admin',
    memberUids: MEMBERS_A,
    name: `KPI ${kpiId}`,
    unit: 'st',
    direction: 'lower',
    tolerance: 1,
    values: [14, 13, 12, null, null, null, null, null, null, null, null, null],
    targets: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
    source: 'Legacy baseline',
    sourceUpdated: '2026-12-01',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: EMULATOR_HOST,
      port: EMULATOR_PORT,
      rules: fs.readFileSync(RULES_PATH, 'utf8'),
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = new Date('2026-12-01T10:00:00.000Z');
    await setDoc(doc(db, 'workspaces', WS_A), {
      id: WS_A,
      name: 'Combined Synth Org',
      ownerUid: 'uid-admin',
      memberUids: MEMBERS_A,
      scope: 'Organization',
      year: '2027',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'workspaces', WS_B), {
      id: WS_B,
      name: 'Other Tenant',
      ownerUid: 'uid-other-owner',
      memberUids: ['uid-other-owner'],
      scope: 'Organization',
      year: '2027',
      createdAt: now,
      updatedAt: now,
    });
    const members = [
      { uid: 'uid-admin', displayName: 'Admin', safeqmsRole: 'Administratör', assignedUnitIds: ['unit-alpha', 'unit-beta'] },
      { uid: 'uid-gd', displayName: 'General Director', safeqmsRole: 'General director', assignedUnitIds: ['unit-alpha', 'unit-beta'] },
      { uid: 'uid-alpha-dir', displayName: 'Alpha Dir', safeqmsRole: 'Department director', assignedUnitIds: ['unit-alpha'] },
      { uid: 'uid-beta-dir', displayName: 'Beta Dir', safeqmsRole: 'Department director', assignedUnitIds: ['unit-beta'] },
      { uid: 'uid-auditor', displayName: 'Auditor', safeqmsRole: 'Auditor', assignedUnitIds: ['unit-alpha'] },
      { uid: 'uid-revoked', displayName: 'Revoked Admin', safeqmsRole: 'Administratör', assignedUnitIds: ['unit-alpha'], revoked: true },
    ];
    for (const m of members) {
      await setDoc(doc(db, 'workspaces', WS_A, 'members', m.uid), {
        workspaceId: WS_A,
        ownerUid: 'uid-admin',
        memberUids: MEMBERS_A,
        createdAt: now,
        updatedAt: now,
        ...m,
      });
    }
    await setDoc(doc(db, 'workspaces', WS_A, 'kpis', 'K-ALPHA'), {
      ...makeFullKpi(WS_A, 'K-ALPHA', {
        ownerUnitId: 'unit-alpha',
        isSharedAcrossScopes: false,
        createdAt: now,
        updatedAt: now,
      }),
    });
    await setDoc(doc(db, 'workspaces', WS_A, 'kpis', 'K-LEGACY-UNCLASS'), {
      ...makeFullKpi(WS_A, 'K-LEGACY-UNCLASS', {
        createdAt: now,
        updatedAt: now,
      }),
    });
    await setDoc(doc(db, 'workspaces', WS_A, 'goals', 'G-001'), {
      id: 'G-001',
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids: MEMBERS_A,
      title: 'Zero Defects',
      level: 'Organization',
      owner: 'Admin',
      year: '2027',
      kpi: 'K-ALPHA',
      status: 'Active',
      approval: 'Approved',
      performance: 'On track',
      revision: 1,
      createdAt: now,
      updatedAt: now,
    });
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

test('COMB-01: Old clients cannot overwrite legacy KPI values or targets; safe metadata updates succeed', async () => {
  const adminDb = dbFor('uid-admin');
  const gdDb = dbFor('uid-gd');
  const alphaDb = dbFor('uid-alpha-dir');

  // Admin, GD, and Dept director are ALL blocked from modifying values or targets
  for (const db of [adminDb, gdDb, alphaDb]) {
    await assertFails(updateDoc(doc(db, 'workspaces', WS_A, 'kpis', 'K-ALPHA'), {
      values: [99, 13, 12],
      updatedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(db, 'workspaces', WS_A, 'kpis', 'K-ALPHA'), {
      targets: [1, 1, 1],
      updatedAt: serverTimestamp(),
    }));
  }

  // Safe metadata update by Admin succeeds
  await assertSucceeds(updateDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA'), {
    name: 'KPI K-ALPHA Renamed',
    source: 'Updated metadata label',
    updatedAt: serverTimestamp(),
  }));

  // Safe metadata update by Dept director denied (only monthly writes allowed)
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA'), {
    source: 'Dept overwrite attempt',
    updatedAt: serverTimestamp(),
  }));
});

test('COMB-02: Old clients cannot bypass history protection via deleteDoc or setDoc recreate/overwrite', async () => {
  const adminDb = dbFor('uid-admin');
  const gdDb = dbFor('uid-gd');

  // deleteDoc denied for everyone including Admin
  await assertFails(deleteDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA')));
  await assertFails(deleteDoc(doc(gdDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA')));

  // Full setDoc overwriting an existing KPI doc denied
  await assertFails(setDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA'), makeFullKpi(WS_A, 'K-ALPHA', {
    values: [0],
    ownerUnitId: 'unit-alpha',
    isSharedAcrossScopes: false,
  })));
});

test('COMB-03: KPI classification can be set once on unclassified KPI and locks permanently once established', async () => {
  const adminDb = dbFor('uid-admin');

  // Setting isSharedAcrossScopes: false WITHOUT ownerUnitId denied
  await assertFails(updateDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-LEGACY-UNCLASS'), {
    isSharedAcrossScopes: false,
    updatedAt: serverTimestamp(),
  }));

  // Initial valid classification on unclassified KPI succeeds
  await assertSucceeds(updateDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-LEGACY-UNCLASS'), {
    ownerUnitId: 'unit-alpha',
    isSharedAcrossScopes: false,
    updatedAt: serverTimestamp(),
  }));

  // Reclassification attempts on established classification are DENIED
  await assertFails(updateDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-LEGACY-UNCLASS'), {
    isSharedAcrossScopes: true,
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-LEGACY-UNCLASS'), {
    ownerUnitId: 'unit-beta',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA'), {
    isSharedAcrossScopes: true,
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA'), {
    ownerUnitId: 'unit-beta',
    updatedAt: serverTimestamp(),
  }));
});

test('COMB-04: Unclassified legacy KPIs fail closed for Department director while Admin/Leadership retain access', async () => {
  const adminDb = dbFor('uid-admin');
  const gdDb = dbFor('uid-gd');
  const alphaDb = dbFor('uid-alpha-dir');

  await assertSucceeds(getDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-LEGACY-UNCLASS')));
  await assertSucceeds(getDoc(doc(gdDb, 'workspaces', WS_A, 'kpis', 'K-LEGACY-UNCLASS')));
  await assertFails(getDoc(doc(alphaDb, 'workspaces', WS_A, 'kpis', 'K-LEGACY-UNCLASS')));

  await assertFails(setDoc(monthRef(alphaDb, WS_A, 'K-LEGACY-UNCLASS', '2029', 0), {
    id: '01',
    year: '2029',
    monthIndex: 0,
    monthKey: '01',
    workspaceId: WS_A,
    kpiId: 'K-LEGACY-UNCLASS',
    ownerUid: 'uid-admin',
    memberUids: MEMBERS_A,
    direction: 'lower',
    actual: 1,
    target: 2,
    createdOrigin: 'direct_entry',
    sourceType: 'direct_entry',
    sourceLabel: 'Should be blocked',
    sourceUpdated: '2029-01-10',
    monthRevision: 1,
    isSharedAcrossScopes: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByUid: 'uid-alpha-dir',
  }));
});

test('COMB-05: Monolithic series/{year} writes stay blocked while O(1) months/{01..12} supports full 12-month batch, list/get, and 0 !== null', async () => {
  const adminDb = dbFor('uid-admin');
  const alphaDb = dbFor('uid-alpha-dir');

  // Monolithic annual series doc writes permanently denied
  await assertFails(setDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA', 'series', '2029'), {
    id: '2029',
    year: '2029',
    values: [1, 2, 3],
  }));

  const batch = writeBatch(alphaDb);
  for (let i = 0; i < 12; i++) {
    const mk = String(i + 1).padStart(2, '0');
    batch.set(monthRef(alphaDb, WS_A, 'K-ALPHA', '2029', i), {
      id: mk,
      year: '2029',
      monthIndex: i,
      monthKey: mk,
      workspaceId: WS_A,
      kpiId: 'K-ALPHA',
      ownerUid: 'uid-admin',
      memberUids: MEMBERS_A,
      direction: 'lower',
      actual: i === 0 ? 0 : i,
      target: i === 1 ? null : 5,
      createdOrigin: 'direct_entry',
      sourceType: 'direct_entry',
      sourceLabel: 'Batch',
      sourceUpdated: '2029-01-10',
      monthRevision: 1,
      isSharedAcrossScopes: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-alpha-dir',
    });
  }
  await assertSucceeds(batch.commit());

  const listSnap = await assertSucceeds(
    getDocs(collection(alphaDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA', 'series', '2029', 'months'))
  );
  assert.equal(listSnap.size, 12);
  const byId = Object.fromEntries(listSnap.docs.map((d) => [d.id, d.data()]));
  assert.strictEqual(byId['01'].actual, 0);
  assert.strictEqual(byId['02'].target, null);

  // delete denied on month doc
  await assertFails(deleteDoc(monthRef(adminDb, WS_A, 'K-ALPHA', '2029', 0)));
});

test('COMB-06: Revoked member denied across existing & monthly collections; cross-tenant denied', async () => {
  const revokedDb = dbFor('uid-revoked');
  const otherDb = dbFor('uid-other-owner');

  await assertFails(getDoc(doc(revokedDb, 'workspaces', WS_A, 'members', 'uid-admin')));
  await assertFails(getDoc(doc(revokedDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA')));
  await assertFails(updateDoc(doc(revokedDb, 'workspaces', WS_A, 'goals', 'G-001'), {
    performance: 'Off track',
    updatedAt: serverTimestamp(),
  }));

  await assertFails(getDoc(doc(otherDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA')));
  await assertFails(getDocs(collection(otherDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA', 'series', '2029', 'months')));
});

test('COMB-07: Existing core collections (goals, pulseCards, activities) continue to work normally', async () => {
  const alphaDb = dbFor('uid-alpha-dir');
  const auditorDb = dbFor('uid-auditor');
  await assertSucceeds(setDoc(doc(alphaDb, 'workspaces', WS_A, 'pulseCards', 'PC-001'), {
    id: 'PC-001',
    workspaceId: WS_A,
    ownerUid: 'uid-admin',
    memberUids: MEMBERS_A,
    title: 'Check line 1',
    scope: 'Site Alpha',
    routeType: 'Direct fix',
    owner: 'Alpha Dir',
    status: 'Team action',
    comments: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));

  // Seed verified own-unit goal (G-FULL), ambiguous legacy goal (G-LEGACY-AMBIG), and foreign-unit goal (G-BETA)
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = new Date('2026-12-01T10:00:00.000Z');
    const fullBase = {
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids: MEMBERS_A,
      year: '2027',
      kpi: 'K-ALPHA',
      baseline: 14,
      target: 8,
      unit: 'st',
      status: 'Active',
      approval: 'Approved',
      performance: 'On track',
      iso: 'ISO 9001:2015 — 6.2',
      description: 'Full synthetic goal document mirroring WorkspaceContext payload.',
      planWhat: 'Standardize die calibration weekly',
      resources: '2 technicians',
      planDue: '2027-12-31',
      evaluation: 'Monthly trend review',
      isoRefs: ['ISO9001-6.2', 'ISO9001-9.1'],
      riskRefs: 'R-001',
      processRefs: 'P-01',
      evidenceRefs: 'E-01',
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(doc(db, 'workspaces', WS_A, 'goals', 'G-FULL'), {
      ...fullBase,
      id: 'G-FULL',
      title: 'Reduce Scrap Rate',
      level: 'Department: Production',
      unitId: 'unit-alpha',
      parent: 'G-001',
      owner: 'Alpha Dir',
    });
    await setDoc(doc(db, 'workspaces', WS_A, 'goals', 'G-LEGACY-AMBIG'), {
      ...fullBase,
      id: 'G-LEGACY-AMBIG',
      title: 'Ambiguous Legacy Dept Goal',
      level: 'Department: Production',
      parent: 'G-001',
      owner: 'Legacy Mgr',
    });
    await setDoc(doc(db, 'workspaces', WS_A, 'goals', 'G-BETA'), {
      ...fullBase,
      id: 'G-BETA',
      title: 'Beta Production Yield',
      level: 'Department: Production',
      unitId: 'unit-beta',
      parent: 'G-001',
      owner: 'Beta Dir',
    });
  });

  const adminDb = dbFor('uid-admin');
  const gdDb = dbFor('uid-gd');

  // REPORTED REGRESSION: Department director MUST be denied updating Organization goal G-001
  // (fast-path target/Draft/rev2, fast-path performance, and full update path).
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-001'), {
    target: 999,
    approval: 'Draft',
    revision: 2,
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-001'), {
    performance: 'At risk',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-001'), {
    title: 'Unauthorized Org Edit',
    target: 999,
    approval: 'Draft',
    revision: 2,
    updatedAt: serverTimestamp(),
  }));

  // Ambiguous legacy goal (no unitId, even with matching label & K-ALPHA) MUST be denied for Dept director
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-LEGACY-AMBIG'), {
    performance: 'At risk',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-LEGACY-AMBIG'), {
    target: 5,
    approval: 'Draft',
    revision: 2,
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-LEGACY-AMBIG'), {
    title: 'Ambiguous Rewrite',
    approval: 'Draft',
    revision: 2,
    updatedAt: serverTimestamp(),
  }));

  // Foreign unit goal (unit-beta, identical Department: Production label) MUST be denied for uid-alpha-dir
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-BETA'), {
    performance: 'At risk',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-BETA'), {
    target: 1,
    approval: 'Draft',
    revision: 2,
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-BETA'), {
    title: 'Cross-Unit Edit',
    approval: 'Draft',
    revision: 2,
    updatedAt: serverTimestamp(),
  }));

  // Legitimate operations on own verified unit goal (unit-alpha) succeed
  await assertSucceeds(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-FULL'), {
    performance: 'At risk',
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-FULL'), {
    target: 6,
    approval: 'Draft',
    revision: 2,
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-FULL'), {
    title: 'Reduce Scrap Rate (Revised)',
    target: 5,
    approval: 'Draft',
    revision: 3,
    updatedAt: serverTimestamp(),
  }));

  // Security intact on own unit goal: Auditor cannot update; Dept director cannot self-approve,
  // reassign unitId, or promote level to Organization.
  await assertFails(updateDoc(doc(auditorDb, 'workspaces', WS_A, 'goals', 'G-FULL'), {
    performance: 'Off track',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-FULL'), {
    approval: 'Approved',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-FULL'), {
    unitId: 'unit-beta',
    approval: 'Draft',
    revision: 4,
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-FULL'), {
    level: 'Organization',
    approval: 'Draft',
    revision: 4,
    updatedAt: serverTimestamp(),
  }));

  // Goal create rules: Dept director ONLY creates Draft/Pending inside own verified unitId
  const newGoalBase = {
    workspaceId: WS_A,
    ownerUid: 'uid-alpha-dir',
    memberUids: MEMBERS_A,
    title: 'Dept Draft Goal',
    owner: 'Alpha Dir',
    year: '2027',
    status: 'Planned',
    approval: 'Draft',
    performance: 'Not measured',
    revision: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await assertSucceeds(setDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-ALPHA-NEW'), {
    ...newGoalBase,
    id: 'G-ALPHA-NEW',
    level: 'Department: Production',
    unitId: 'unit-alpha',
  }));
  await assertFails(setDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-ORG-NEW'), {
    ...newGoalBase,
    id: 'G-ORG-NEW',
    level: 'Organization',
    unitId: 'unit-alpha',
  }));
  await assertFails(setDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-BETA-NEW'), {
    ...newGoalBase,
    id: 'G-BETA-NEW',
    level: 'Department: Production',
    unitId: 'unit-beta',
  }));
  await assertFails(setDoc(doc(alphaDb, 'workspaces', WS_A, 'goals', 'G-NOUNIT-NEW'), {
    ...newGoalBase,
    id: 'G-NOUNIT-NEW',
    level: 'Department: Production',
  }));

  // Authorized leadership retains full access to Organization and ambiguous legacy goals
  await assertSucceeds(updateDoc(doc(adminDb, 'workspaces', WS_A, 'goals', 'G-001'), {
    performance: 'At risk',
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(gdDb, 'workspaces', WS_A, 'goals', 'G-LEGACY-AMBIG'), {
    target: 7,
    approval: 'Draft',
    revision: 2,
    updatedAt: serverTimestamp(),
  }));
});

test('COMB-08: Real KPI list queries succeed for Admin/Leadership and scoped units without exposing unauthorized KPIs', async () => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = new Date('2026-12-01T10:00:00.000Z');
    await setDoc(doc(db, 'workspaces', WS_A, 'kpis', 'K-BETA'), {
      ...makeFullKpi(WS_A, 'K-BETA', {
        ownerUnitId: 'unit-beta',
        isSharedAcrossScopes: false,
        createdAt: now,
        updatedAt: now,
      }),
    });
    await setDoc(doc(db, 'workspaces', WS_A, 'kpis', 'K-SHARED'), {
      ...makeFullKpi(WS_A, 'K-SHARED', {
        isSharedAcrossScopes: true,
        createdAt: now,
        updatedAt: now,
      }),
    });
    await setDoc(doc(db, 'workspaces', WS_A, 'members', 'uid-no-units'), {
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids: [...MEMBERS_A, 'uid-no-units'],
      uid: 'uid-no-units',
      displayName: 'No Units Dir',
      safeqmsRole: 'Department director',
      assignedUnitIds: [],
      createdAt: now,
      updatedAt: now,
    });
    await updateDoc(doc(db, 'workspaces', WS_A), {
      memberUids: [...MEMBERS_A, 'uid-no-units'],
      updatedAt: now,
    });
    for (const kid of ['K-ALPHA', 'K-BETA', 'K-SHARED', 'K-LEGACY-UNCLASS']) {
      await updateDoc(doc(db, 'workspaces', WS_A, 'kpis', kid), {
        memberUids: [...MEMBERS_A, 'uid-no-units'],
        updatedAt: now,
      });
    }
  });

  const adminDb = dbFor('uid-admin');
  const gdDb = dbFor('uid-gd');
  const alphaDb = dbFor('uid-alpha-dir');
  const betaDb = dbFor('uid-beta-dir');
  const noUnitsDb = dbFor('uid-no-units');
  const revokedDb = dbFor('uid-revoked');
  const otherDb = dbFor('uid-other-owner');

  // Admin & GD load all KPIs via WorkspaceContext lead query (no workspaceId filter required)
  const adminSnap = await assertSucceeds(
    getDocs(query(collection(adminDb, 'workspaces', WS_A, 'kpis'), where('memberUids', 'array-contains', 'uid-admin')))
  );
  assert.deepEqual(
    adminSnap.docs.map((d) => d.id).sort(),
    ['K-ALPHA', 'K-BETA', 'K-LEGACY-UNCLASS', 'K-SHARED']
  );

  const gdSnap = await assertSucceeds(
    getDocs(query(collection(gdDb, 'workspaces', WS_A, 'kpis'), where('memberUids', 'array-contains', 'uid-gd')))
  );
  assert.equal(gdSnap.size, 4);

  // Alpha Dir: shared + unit-alpha queries succeed and NEVER expose K-BETA or K-LEGACY-UNCLASS
  const alphaShared = await assertSucceeds(
    getDocs(
      query(
        collection(alphaDb, 'workspaces', WS_A, 'kpis'),
        where('memberUids', 'array-contains', 'uid-alpha-dir'),
        where('isSharedAcrossScopes', '==', true)
      )
    )
  );
  assert.deepEqual(alphaShared.docs.map((d) => d.id), ['K-SHARED']);

  const alphaUnit = await assertSucceeds(
    getDocs(
      query(
        collection(alphaDb, 'workspaces', WS_A, 'kpis'),
        where('memberUids', 'array-contains', 'uid-alpha-dir'),
        where('ownerUnitId', 'in', ['unit-alpha'])
      )
    )
  );
  assert.deepEqual(alphaUnit.docs.map((d) => d.id), ['K-ALPHA']);

  // Beta Dir: only K-BETA in unit query
  const betaUnit = await assertSucceeds(
    getDocs(
      query(
        collection(betaDb, 'workspaces', WS_A, 'kpis'),
        where('memberUids', 'array-contains', 'uid-beta-dir'),
        where('ownerUnitId', 'in', ['unit-beta'])
      )
    )
  );
  assert.deepEqual(betaUnit.docs.map((d) => d.id), ['K-BETA']);

  // Unauthorized list queries MUST be denied
  await assertFails(
    getDocs(query(collection(alphaDb, 'workspaces', WS_A, 'kpis'), where('memberUids', 'array-contains', 'uid-alpha-dir')))
  );
  await assertFails(
    getDocs(
      query(
        collection(alphaDb, 'workspaces', WS_A, 'kpis'),
        where('memberUids', 'array-contains', 'uid-alpha-dir'),
        where('ownerUnitId', 'in', ['unit-beta'])
      )
    )
  );
  await assertFails(
    getDocs(
      query(
        collection(alphaDb, 'workspaces', WS_A, 'kpis'),
        where('memberUids', 'array-contains', 'uid-alpha-dir'),
        where('ownerUnitId', 'in', ['unit-alpha', 'unit-beta'])
      )
    )
  );
  await assertFails(
    getDocs(
      query(
        collection(noUnitsDb, 'workspaces', WS_A, 'kpis'),
        where('memberUids', 'array-contains', 'uid-no-units'),
        where('isSharedAcrossScopes', '==', true)
      )
    )
  );
  await assertFails(
    getDocs(query(collection(revokedDb, 'workspaces', WS_A, 'kpis'), where('memberUids', 'array-contains', 'uid-revoked')))
  );
  await assertFails(
    getDocs(query(collection(otherDb, 'workspaces', WS_A, 'kpis'), where('memberUids', 'array-contains', 'uid-other-owner')))
  );
});

test('COMB-09: Goal/Catchball target change updates goal + selected year monthly targets without mutating legacy kpis.targets or history', async () => {
  const adminDb = dbFor('uid-admin');
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = new Date('2026-12-01T10:00:00.000Z');
    // Seed Jan-Feb 2027 historical actuals
    for (const [idx, actual] of [[0, 14], [1, 13]]) {
      const mk = String(idx + 1).padStart(2, '0');
      await setDoc(doc(db, 'workspaces', WS_A, 'kpis', 'K-ALPHA', 'series', '2027', 'months', mk), {
        id: mk,
        year: '2027',
        monthIndex: idx,
        monthKey: mk,
        workspaceId: WS_A,
        kpiId: 'K-ALPHA',
        ownerUid: 'uid-admin',
        memberUids: MEMBERS_A,
        direction: 'lower',
        actual,
        target: 10,
        createdOrigin: 'direct_entry',
        sourceType: 'direct_entry',
        sourceLabel: 'Historical actual',
        sourceUpdated: '2027-02-15',
        monthRevision: 1,
        isSharedAcrossScopes: false,
        createdAt: now,
        updatedAt: now,
        updatedByUid: 'uid-admin',
      });
    }
  });

  // Goal batch updates goal ONLY (no legacy kpis.targets write)
  const batch = writeBatch(adminDb);
  batch.update(doc(adminDb, 'workspaces', WS_A, 'goals', 'G-001'), {
    target: 7,
    revision: 2,
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(batch.commit());

  // Monthly target sync writes ONLY from last measured month (index 1 -> '02') forward, preserving Jan ('01')
  const targetBatch = writeBatch(adminDb);
  targetBatch.update(monthRef(adminDb, WS_A, 'K-ALPHA', '2027', 1), {
    actual: 13,
    target: 7,
    sourceType: 'direct_entry',
    sourceLabel: 'Goal target sync (G-001)',
    sourceUpdated: '2027-02-20',
    monthRevision: 2,
    updatedAt: serverTimestamp(),
    updatedByUid: 'uid-admin',
  });
  for (let i = 2; i < 12; i++) {
    const mk = String(i + 1).padStart(2, '0');
    targetBatch.set(monthRef(adminDb, WS_A, 'K-ALPHA', '2027', i), {
      id: mk,
      year: '2027',
      monthIndex: i,
      monthKey: mk,
      workspaceId: WS_A,
      kpiId: 'K-ALPHA',
      ownerUid: 'uid-admin',
      memberUids: MEMBERS_A,
      direction: 'lower',
      actual: null,
      target: 7,
      createdOrigin: 'direct_entry',
      sourceType: 'direct_entry',
      sourceLabel: 'Goal target sync (G-001)',
      sourceUpdated: '2027-02-20',
      monthRevision: 1,
      isSharedAcrossScopes: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-admin',
    });
  }
  await assertSucceeds(targetBatch.commit());

  // Verify Jan history unchanged, Feb actual preserved, legacy parent targets unchanged
  const jan = (await getDoc(monthRef(adminDb, WS_A, 'K-ALPHA', '2027', 0))).data();
  const feb = (await getDoc(monthRef(adminDb, WS_A, 'K-ALPHA', '2027', 1))).data();
  const mar = (await getDoc(monthRef(adminDb, WS_A, 'K-ALPHA', '2027', 2))).data();
  const parent = (await getDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA'))).data();
  assert.equal(jan.target, 10);
  assert.equal(jan.actual, 14);
  assert.equal(feb.actual, 13);
  assert.equal(feb.target, 7);
  assert.strictEqual(mar.actual, null);
  assert.equal(mar.target, 7);
  assert.deepEqual(parent.targets, [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10]);
});
