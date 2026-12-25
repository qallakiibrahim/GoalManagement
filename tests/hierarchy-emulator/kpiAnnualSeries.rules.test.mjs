// Real Firebase Firestore Emulator Security Rules Suite for Option A KPI Annual Series.
// Targets ONLY the separate non-deployable draft rules file:
//   tests/hierarchy-emulator/firestore.kpi-series.draft.rules
//
// Run when Java + Firebase Emulator are available:
//   firebase emulators:exec --config tests/hierarchy-emulator/firebase.kpi-series.emulator.json \
//     --project demo-safeqms-kpi-series "node --test tests/hierarchy-emulator/kpiAnnualSeries.rules.test.mjs"
//
// Safety guard: strictly uses offline `demo-*` project ID, NEVER touches live Firebase.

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
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RULES_PATH = path.join(__dirname, 'firestore.kpi-series.draft.rules');
const PROJECT_ID = 'demo-safeqms-kpi-series';
const WS_A = 'synth-kpi-series-ws-a';
const WS_B = 'synth-kpi-series-ws-b';

assert.ok(PROJECT_ID.startsWith('demo-'), 'Emulator tests MUST use an offline demo-* project ID.');

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1';
const EMULATOR_PORT = Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8089);

let testEnv;

function dbFor(uid, emailVerified = true) {
  return testEnv.authenticatedContext(uid, { email_verified: emailVerified }).firestore();
}

function seriesRef(db, wsId, kpiId, year) {
  return doc(db, 'workspaces', wsId, 'kpis', kpiId, 'series', year);
}

function makeValidSeriesPayload(overrides = {}) {
  return {
    id: '2029',
    year: '2029',
    workspaceId: WS_A,
    kpiId: 'K-PROD-1',
    ownerUid: 'uid-admin',
    memberUids: ['uid-admin', 'uid-prod-dir', 'uid-maint-dir', 'uid-auditor', 'uid-basic'],
    direction: 'lower',
    values: [0, null, null, null, null, null, null, null, null, null, null, null],
    targets: [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
    sourceType: 'direct_entry',
    sourceLabel: 'Manual entry (Department director)',
    sourceUpdated: '2029-01-15',
    version: 1,
    monthRevisions: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    isSharedAcrossScopes: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByUid: 'uid-prod-dir',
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
    const adminDb = ctx.firestore();
    const memberUids = ['uid-admin', 'uid-prod-dir', 'uid-maint-dir', 'uid-auditor', 'uid-basic', 'uid-revoked'];
    await setDoc(doc(adminDb, 'workspaces', WS_A), {
      id: WS_A,
      name: 'Synth WS A',
      ownerUid: 'uid-admin',
      memberUids,
    });
    await setDoc(doc(adminDb, 'workspaces', WS_B), {
      id: WS_B,
      name: 'Synth WS B (Other Tenant)',
      ownerUid: 'uid-other-tenant',
      memberUids: ['uid-other-tenant'],
    });

    const members = [
      { uid: 'uid-admin', safeqmsRole: 'Administratör', assignedDepartment: 'Department: Production' },
      { uid: 'uid-prod-dir', safeqmsRole: 'Department director', assignedDepartment: 'Department: Production' },
      { uid: 'uid-maint-dir', safeqmsRole: 'Department director', assignedDepartment: 'Department: Maintenance' },
      { uid: 'uid-auditor', safeqmsRole: 'Auditor', assignedDepartment: 'Department: Production' },
      { uid: 'uid-basic', safeqmsRole: 'Basic user', assignedDepartment: 'Department: Production' },
      { uid: 'uid-revoked', safeqmsRole: 'Administratör', assignedDepartment: 'Department: Production', revoked: true },
    ];
    for (const m of members) {
      await setDoc(doc(adminDb, 'workspaces', WS_A, 'members', m.uid), {
        workspaceId: WS_A,
        ownerUid: 'uid-admin',
        memberUids,
        displayName: m.uid,
        ...m,
      });
    }

    await setDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-PROD-1'), {
      id: 'K-PROD-1',
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids,
      name: 'Production Defects',
      unit: 'st',
      direction: 'lower',
      tolerance: 2,
      values: [14, 13, 12],
      targets: [10, 10, 10],
      primaryScope: 'Department: Production',
      isSharedAcrossScopes: false,
    });

    await setDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-SHARED-1'), {
      id: 'K-SHARED-1',
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids,
      name: 'Shared Plant Energy',
      unit: 'kWh',
      direction: 'lower',
      tolerance: 5,
      values: [92, 91],
      targets: [85, 85],
      primaryScope: 'Organization',
      isSharedAcrossScopes: true,
    });
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

test('EMU-KPI-01: Authorized Department director can create 2029 series with 0 actual, Auditor & Basic & wrong scope & revoked & other tenant are denied', async () => {
  // Own department director succeeds
  await assertSucceeds(
    setDoc(seriesRef(dbFor('uid-prod-dir'), WS_A, 'K-PROD-1', '2029'), makeValidSeriesPayload())
  );

  // Auditor can read, CANNOT write
  await assertSucceeds(getDoc(seriesRef(dbFor('uid-auditor'), WS_A, 'K-PROD-1', '2029')));
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-auditor'), WS_A, 'K-PROD-1', '2028'),
      makeValidSeriesPayload({ id: '2028', year: '2028', updatedByUid: 'uid-auditor' })
    )
  );

  // Basic user CANNOT write
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-basic'), WS_A, 'K-PROD-1', '2028'),
      makeValidSeriesPayload({ id: '2028', year: '2028', updatedByUid: 'uid-basic' })
    )
  );

  // Wrong-scope Department director (Maintenance -> Production KPI) CANNOT write
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-maint-dir'), WS_A, 'K-PROD-1', '2028'),
      makeValidSeriesPayload({ id: '2028', year: '2028', updatedByUid: 'uid-maint-dir' })
    )
  );

  // Department director CANNOT write shared multi-scope KPI (fail-closed)
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-prod-dir'), WS_A, 'K-SHARED-1', '2029'),
      makeValidSeriesPayload({ kpiId: 'K-SHARED-1', isSharedAcrossScopes: true })
    )
  );

  // Admin CAN write shared multi-scope KPI
  await assertSucceeds(
    setDoc(
      seriesRef(dbFor('uid-admin'), WS_A, 'K-SHARED-1', '2029'),
      makeValidSeriesPayload({
        kpiId: 'K-SHARED-1',
        isSharedAcrossScopes: true,
        updatedByUid: 'uid-admin',
      })
    )
  );

  // Revoked member CANNOT read or write
  await assertFails(getDoc(seriesRef(dbFor('uid-revoked'), WS_A, 'K-PROD-1', '2029')));
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-revoked'), WS_A, 'K-PROD-1', '2028'),
      makeValidSeriesPayload({ id: '2028', year: '2028', updatedByUid: 'uid-revoked' })
    )
  );

  // Other-tenant user CANNOT read or write
  await assertFails(getDoc(seriesRef(dbFor('uid-other-tenant'), WS_A, 'K-PROD-1', '2029')));

  // Unverified email CANNOT read or write
  await assertFails(getDoc(seriesRef(dbFor('uid-admin', false), WS_A, 'K-PROD-1', '2029')));
});

test('EMU-KPI-02: Strict year==docId, 12-slot array, direction match, optimistic version increment, no delete, no legacy overwrite', async () => {
  const adminDb = dbFor('uid-admin');

  // Mismatched year vs doc ID denied
  await assertFails(
    setDoc(
      seriesRef(adminDb, WS_A, 'K-PROD-1', '2029'),
      makeValidSeriesPayload({ id: '2029', year: '2027', updatedByUid: 'uid-admin' })
    )
  );

  // Non-4-digit year denied
  await assertFails(
    setDoc(
      seriesRef(adminDb, WS_A, 'K-PROD-1', '29'),
      makeValidSeriesPayload({ id: '29', year: '29', updatedByUid: 'uid-admin' })
    )
  );

  // Array length != 12 denied
  await assertFails(
    setDoc(
      seriesRef(adminDb, WS_A, 'K-PROD-1', '2029'),
      makeValidSeriesPayload({ values: [1, 2, 3], updatedByUid: 'uid-admin' })
    )
  );

  // Invalid direction mismatch denied
  await assertFails(
    setDoc(
      seriesRef(adminDb, WS_A, 'K-PROD-1', '2029'),
      makeValidSeriesPayload({ direction: 'higher', updatedByUid: 'uid-admin' })
    )
  );

  // Valid create (version 1) succeeds
  await assertSucceeds(
    setDoc(
      seriesRef(adminDb, WS_A, 'K-PROD-1', '2029'),
      makeValidSeriesPayload({ updatedByUid: 'uid-admin' })
    )
  );

  // Stale version update (version stays 1 instead of 2) denied
  await assertFails(
    updateDoc(seriesRef(adminDb, WS_A, 'K-PROD-1', '2029'), {
      values: [2, null, null, null, null, null, null, null, null, null, null, null],
      version: 1,
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-admin',
    })
  );

  // Valid transactional update (version 1 -> 2) succeeds
  await assertSucceeds(
    updateDoc(seriesRef(adminDb, WS_A, 'K-PROD-1', '2029'), {
      values: [0, 3, null, null, null, null, null, null, null, null, null, null],
      version: 2,
      monthRevisions: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-admin',
    })
  );

  // Delete always denied
  await assertFails(deleteDoc(seriesRef(adminDb, WS_A, 'K-PROD-1', '2029')));

  // Legacy parent KPI overwrite & delete denied
  await assertFails(
    updateDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-PROD-1'), { values: [99] })
  );
  await assertFails(deleteDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-PROD-1')));
});
