// Real Firebase Firestore Emulator Security Rules Suite for Option A KPI Annual Series (Hardened).
// Targets ONLY the separate non-deployable draft rules file:
//   tests/hierarchy-emulator/firestore.kpi-series.draft.rules
//
// Run on any host with Java/JRE + Firebase CLI installed:
//   npm --prefix tests/hierarchy-emulator run test:kpi-series-rules
// or directly:
//   firebase emulators:exec --config tests/hierarchy-emulator/firebase.kpi-series.emulator.json \
//     --project demo-safeqms-kpi-series --only firestore \
//     "node --test tests/hierarchy-emulator/kpiAnnualSeries.rules.test.mjs"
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
  runTransaction,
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

const ALL_MEMBER_UIDS = [
  'uid-admin',
  'uid-alpha-prod-dir',
  'uid-beta-prod-dir',
  'uid-maint-dir',
  'uid-empty-grant-dir',
  'uid-auditor',
  'uid-basic',
  'uid-revoked',
];

function makeValidSeriesPayload(overrides = {}) {
  return {
    id: '2029',
    year: '2029',
    workspaceId: WS_A,
    kpiId: 'K-ALPHA-PROD',
    ownerUid: 'uid-admin',
    memberUids: ALL_MEMBER_UIDS,
    direction: 'lower',
    values: [0, null, null, null, null, null, null, null, null, null, null, null],
    targets: [5, null, null, null, null, null, null, null, null, null, null, null],
    createdOrigin: 'direct_entry',
    sourceType: 'direct_entry',
    sourceLabel: 'Manual entry (Department director)',
    sourceUpdated: '2029-01-15',
    version: 1,
    monthRevisions: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    isSharedAcrossScopes: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByUid: 'uid-alpha-prod-dir',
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
    await setDoc(doc(adminDb, 'workspaces', WS_A), {
      id: WS_A,
      name: 'Synth WS A',
      ownerUid: 'uid-admin',
      memberUids: ALL_MEMBER_UIDS,
    });
    await setDoc(doc(adminDb, 'workspaces', WS_B), {
      id: WS_B,
      name: 'Synth WS B (Other Tenant)',
      ownerUid: 'uid-other-tenant',
      memberUids: ['uid-other-tenant'],
    });

    const members = [
      {
        uid: 'uid-admin',
        safeqmsRole: 'Administratör',
        assignedSite: 'Site: Alpha',
        assignedDepartment: 'Department: Production',
        assignedUnitIds: ['unit-site-alpha-prod', 'unit-site-beta-prod', 'unit-site-alpha-maint'],
      },
      // Site Alpha Production — SAME department label as Site Beta Production, DIFFERENT stable unitId
      {
        uid: 'uid-alpha-prod-dir',
        safeqmsRole: 'Department director',
        assignedSite: 'Site: Alpha',
        assignedDepartment: 'Department: Production',
        assignedUnitIds: ['unit-site-alpha-prod'],
      },
      // Site Beta Production — SAME department label as Site Alpha Production, DIFFERENT stable unitId
      {
        uid: 'uid-beta-prod-dir',
        safeqmsRole: 'Department director',
        assignedSite: 'Site: Beta',
        assignedDepartment: 'Department: Production',
        assignedUnitIds: ['unit-site-beta-prod'],
      },
      {
        uid: 'uid-maint-dir',
        safeqmsRole: 'Department director',
        assignedSite: 'Site: Alpha',
        assignedDepartment: 'Department: Maintenance',
        assignedUnitIds: ['unit-site-alpha-maint'],
      },
      // Director with matching display label but EMPTY assignedUnitIds -> MUST BE DENIED
      {
        uid: 'uid-empty-grant-dir',
        safeqmsRole: 'Department director',
        assignedSite: 'Site: Alpha',
        assignedDepartment: 'Department: Production',
        assignedUnitIds: [],
      },
      {
        uid: 'uid-auditor',
        safeqmsRole: 'Auditor',
        assignedSite: 'Site: Alpha',
        assignedDepartment: 'Department: Production',
        assignedUnitIds: ['unit-site-alpha-prod'],
      },
      {
        uid: 'uid-basic',
        safeqmsRole: 'Basic user',
        assignedSite: 'Site: Alpha',
        assignedDepartment: 'Department: Production',
        assignedUnitIds: ['unit-site-alpha-prod'],
      },
      {
        uid: 'uid-revoked',
        safeqmsRole: 'Administratör',
        assignedSite: 'Site: Alpha',
        assignedDepartment: 'Department: Production',
        assignedUnitIds: ['unit-site-alpha-prod'],
        revoked: true,
      },
    ];
    for (const m of members) {
      await setDoc(doc(adminDb, 'workspaces', WS_A, 'members', m.uid), {
        workspaceId: WS_A,
        ownerUid: 'uid-admin',
        memberUids: ALL_MEMBER_UIDS,
        displayName: m.uid,
        ...m,
      });
    }

    // Verified non-shared single-unit KPI on Site Alpha Production
    await setDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA-PROD'), {
      id: 'K-ALPHA-PROD',
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids: ALL_MEMBER_UIDS,
      name: 'Production Defects (Site Alpha)',
      unit: 'st',
      direction: 'lower',
      tolerance: 2,
      values: [14, 13, 12],
      targets: [10, 10, 10],
      primaryScope: 'Department: Production',
      ownerUnitId: 'unit-site-alpha-prod',
      isSharedAcrossScopes: false,
    });

    // Verified non-shared single-unit KPI on Site Beta Production (SAME display label, DIFFERENT ownerUnitId)
    await setDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-BETA-PROD'), {
      id: 'K-BETA-PROD',
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids: ALL_MEMBER_UIDS,
      name: 'Production Defects (Site Beta)',
      unit: 'st',
      direction: 'lower',
      tolerance: 2,
      values: [22, 20],
      targets: [15, 15],
      primaryScope: 'Department: Production',
      ownerUnitId: 'unit-site-beta-prod',
      isSharedAcrossScopes: false,
    });

    // Shared multi-scope KPI
    await setDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-SHARED-1'), {
      id: 'K-SHARED-1',
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids: ALL_MEMBER_UIDS,
      name: 'Shared Plant Energy',
      unit: 'kWh',
      direction: 'lower',
      tolerance: 5,
      values: [92, 91],
      targets: [85, 85],
      primaryScope: 'Organization',
      isSharedAcrossScopes: true,
    });

    // Parent KPI MISSING `isSharedAcrossScopes` -> MUST FAIL-CLOSED (treated as shared, DENIED for Department director)
    await setDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-MISSING-SHARED-FLAG'), {
      id: 'K-MISSING-SHARED-FLAG',
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids: ALL_MEMBER_UIDS,
      name: 'Unverified Legacy KPI (Missing Shared Flag)',
      unit: 'st',
      direction: 'lower',
      tolerance: 2,
      values: [7, 8],
      targets: [5, 5],
      primaryScope: 'Department: Production',
      ownerUnitId: 'unit-site-alpha-prod',
    });

    // Parent KPI MISSING `ownerUnitId` (only has display label primaryScope) -> MUST FAIL-CLOSED
    await setDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-MISSING-UNIT-ID'), {
      id: 'K-MISSING-UNIT-ID',
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids: ALL_MEMBER_UIDS,
      name: 'Unverified Legacy KPI (Missing ownerUnitId)',
      unit: 'st',
      direction: 'lower',
      tolerance: 2,
      values: [7, 8],
      targets: [5, 5],
      primaryScope: 'Department: Production',
      isSharedAcrossScopes: false,
    });
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

test('EMU-KPI-01: Fail-closed unit-ID RBAC — same-named departments across sites isolated, missing flags & spoofed client flags & revoked denied', async () => {
  // 1. Site Alpha Prod Director SUCCEEDS on Site Alpha Production KPI
  await assertSucceeds(
    setDoc(seriesRef(dbFor('uid-alpha-prod-dir'), WS_A, 'K-ALPHA-PROD', '2029'), makeValidSeriesPayload())
  );

  // 2. Site Beta Prod Director (IDENTICAL display label "Department: Production", DIFFERENT site/unitId) DENIED on Site Alpha KPI!
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-beta-prod-dir'), WS_A, 'K-ALPHA-PROD', '2028'),
      makeValidSeriesPayload({ id: '2028', year: '2028', updatedByUid: 'uid-beta-prod-dir' })
    )
  );

  // 3. Site Beta Prod Director SUCCEEDS on own Site Beta KPI
  await assertSucceeds(
    setDoc(
      seriesRef(dbFor('uid-beta-prod-dir'), WS_A, 'K-BETA-PROD', '2029'),
      makeValidSeriesPayload({ kpiId: 'K-BETA-PROD', updatedByUid: 'uid-beta-prod-dir' })
    )
  );

  // 4. Parent KPI missing `isSharedAcrossScopes` -> FAIL-CLOSED DENIED for Department director
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-alpha-prod-dir'), WS_A, 'K-MISSING-SHARED-FLAG', '2029'),
      makeValidSeriesPayload({ kpiId: 'K-MISSING-SHARED-FLAG', isSharedAcrossScopes: false })
    )
  );

  // 5. Parent KPI missing `ownerUnitId` -> FAIL-CLOSED DENIED for Department director (even though primaryScope label matches!)
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-alpha-prod-dir'), WS_A, 'K-MISSING-UNIT-ID', '2029'),
      makeValidSeriesPayload({ kpiId: 'K-MISSING-UNIT-ID', isSharedAcrossScopes: false })
    )
  );

  // 6. Director with empty `assignedUnitIds: []` -> DENIED
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-empty-grant-dir'), WS_A, 'K-ALPHA-PROD', '2028'),
      makeValidSeriesPayload({ id: '2028', year: '2028', updatedByUid: 'uid-empty-grant-dir' })
    )
  );

  // 7. Client spoofing `isSharedAcrossScopes: false` on shared KPI (even Admin!) -> DENIED
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-admin'), WS_A, 'K-SHARED-1', '2029'),
      makeValidSeriesPayload({
        kpiId: 'K-SHARED-1',
        isSharedAcrossScopes: false,
        updatedByUid: 'uid-admin',
      })
    )
  );

  // 8. Admin writing shared KPI with truthful `isSharedAcrossScopes: true` -> SUCCEEDS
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

  // 9. Unit-ID read isolation: Alpha director can read own KPI & shared KPI, DENIED reading Beta KPI & series!
  await assertSucceeds(getDoc(doc(dbFor('uid-alpha-prod-dir'), 'workspaces', WS_A, 'kpis', 'K-ALPHA-PROD')));
  await assertSucceeds(getDoc(seriesRef(dbFor('uid-alpha-prod-dir'), WS_A, 'K-ALPHA-PROD', '2029')));
  await assertSucceeds(getDoc(seriesRef(dbFor('uid-alpha-prod-dir'), WS_A, 'K-SHARED-1', '2029')));
  await assertFails(getDoc(doc(dbFor('uid-alpha-prod-dir'), 'workspaces', WS_A, 'kpis', 'K-BETA-PROD')));
  await assertFails(getDoc(seriesRef(dbFor('uid-alpha-prod-dir'), WS_A, 'K-BETA-PROD', '2029')));
  await assertFails(getDoc(seriesRef(dbFor('uid-beta-prod-dir'), WS_A, 'K-ALPHA-PROD', '2029')));

  // 10. Auditor can read granted unit KPI, CANNOT read other site or write; Basic user, Maintenance director, Revoked, Other-tenant, Unverified all DENIED
  await assertSucceeds(getDoc(seriesRef(dbFor('uid-auditor'), WS_A, 'K-ALPHA-PROD', '2029')));
  await assertFails(getDoc(seriesRef(dbFor('uid-auditor'), WS_A, 'K-BETA-PROD', '2029')));
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-auditor'), WS_A, 'K-ALPHA-PROD', '2028'),
      makeValidSeriesPayload({ id: '2028', year: '2028', updatedByUid: 'uid-auditor' })
    )
  );
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-basic'), WS_A, 'K-ALPHA-PROD', '2028'),
      makeValidSeriesPayload({ id: '2028', year: '2028', updatedByUid: 'uid-basic' })
    )
  );
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-maint-dir'), WS_A, 'K-ALPHA-PROD', '2028'),
      makeValidSeriesPayload({ id: '2028', year: '2028', updatedByUid: 'uid-maint-dir' })
    )
  );
  await assertFails(getDoc(doc(dbFor('uid-revoked'), 'workspaces', WS_A, 'kpis', 'K-ALPHA-PROD')));
  await assertFails(getDoc(seriesRef(dbFor('uid-revoked'), WS_A, 'K-ALPHA-PROD', '2029')));
  await assertFails(
    setDoc(
      seriesRef(dbFor('uid-revoked'), WS_A, 'K-ALPHA-PROD', '2028'),
      makeValidSeriesPayload({ id: '2028', year: '2028', updatedByUid: 'uid-revoked' })
    )
  );
  await assertFails(getDoc(seriesRef(dbFor('uid-other-tenant'), WS_A, 'K-ALPHA-PROD', '2029')));
  await assertFails(getDoc(seriesRef(dbFor('uid-admin', false), WS_A, 'K-ALPHA-PROD', '2029')));
});

test('EMU-KPI-02: Verified 12-slot legacy copy, forged copy rejection, immutable legacyCopyProvenance & two-user subsequent edit', async () => {
  const adminDb = dbFor('uid-admin');
  const alphaDirDb = dbFor('uid-alpha-prod-dir');

  const validLegacyValues = [14, 13, 12, null, null, null, null, null, null, null, null, null];
  const validLegacyTargets = [10, 10, 10, null, null, null, null, null, null, null, null, null];
  const validLegacyRevs = [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0];

  // 1. FORGED legacy copy with tampered value (99 instead of 14) -> DENIED
  await assertFails(
    setDoc(seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027'), {
      ...makeValidSeriesPayload({
        id: '2027',
        year: '2027',
        values: [99, 13, 12, null, null, null, null, null, null, null, null, null],
        targets: validLegacyTargets,
        monthRevisions: validLegacyRevs,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-admin',
      }),
      legacyCopyProvenance: {
        copiedFromLegacyKpiId: 'K-ALPHA-PROD',
        confirmedByUid: 'uid-admin',
        confirmedAt: serverTimestamp(),
      },
    })
  );

  // 2. FORGED legacy copy with tampered target (99 instead of 10) -> DENIED
  await assertFails(
    setDoc(seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027'), {
      ...makeValidSeriesPayload({
        id: '2027',
        year: '2027',
        values: validLegacyValues,
        targets: [99, 10, 10, null, null, null, null, null, null, null, null, null],
        monthRevisions: validLegacyRevs,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-admin',
      }),
      legacyCopyProvenance: {
        copiedFromLegacyKpiId: 'K-ALPHA-PROD',
        confirmedByUid: 'uid-admin',
        confirmedAt: serverTimestamp(),
      },
    })
  );

  // 3. FORGED confirmedByUid (admin pretending to be alpha-prod-dir) -> DENIED
  await assertFails(
    setDoc(seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027'), {
      ...makeValidSeriesPayload({
        id: '2027',
        year: '2027',
        values: validLegacyValues,
        targets: validLegacyTargets,
        monthRevisions: validLegacyRevs,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-admin',
      }),
      legacyCopyProvenance: {
        copiedFromLegacyKpiId: 'K-ALPHA-PROD',
        confirmedByUid: 'uid-alpha-prod-dir',
        confirmedAt: serverTimestamp(),
      },
    })
  );

  // 4. Smuggling `legacyCopyProvenance` on `direct_entry` create -> DENIED
  await assertFails(
    setDoc(seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2028'), {
      ...makeValidSeriesPayload({ id: '2028', year: '2028', updatedByUid: 'uid-admin' }),
      legacyCopyProvenance: {
        copiedFromLegacyKpiId: 'K-ALPHA-PROD',
        confirmedByUid: 'uid-admin',
        confirmedAt: serverTimestamp(),
      },
    })
  );

  // 5. Valid human_confirmed_legacy_copy by User A (uid-admin) -> SUCCEEDS!
  await assertSucceeds(
    setDoc(seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027'), {
      ...makeValidSeriesPayload({
        id: '2027',
        year: '2027',
        values: validLegacyValues,
        targets: validLegacyTargets,
        monthRevisions: validLegacyRevs,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        sourceLabel: 'Verified legacy copy (K-ALPHA-PROD -> 2027)',
        updatedByUid: 'uid-admin',
      }),
      legacyCopyProvenance: {
        copiedFromLegacyKpiId: 'K-ALPHA-PROD',
        confirmedByUid: 'uid-admin',
        confirmedAt: serverTimestamp(),
      },
    })
  );

  // 6. User B (uid-alpha-prod-dir) CANNOT tamper with legacyCopyProvenance or createdOrigin on update
  await assertFails(
    updateDoc(seriesRef(alphaDirDb, WS_A, 'K-ALPHA-PROD', '2027'), {
      values: [14, 13, 12, 9, null, null, null, null, null, null, null, null],
      sourceType: 'direct_entry',
      monthRevisions: [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
      version: 2,
      legacyCopyProvenance: {
        copiedFromLegacyKpiId: 'K-ALPHA-PROD',
        confirmedByUid: 'uid-alpha-prod-dir',
        confirmedAt: serverTimestamp(),
      },
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-alpha-prod-dir',
    })
  );

  // 7. User B (uid-alpha-prod-dir) SUCCEEDS logging Apr (index 3) via normal `direct_entry`
  //    while User A's immutable `legacyCopyProvenance` remains untouched!
  await assertSucceeds(
    updateDoc(seriesRef(alphaDirDb, WS_A, 'K-ALPHA-PROD', '2027'), {
      values: [14, 13, 12, 9, null, null, null, null, null, null, null, null],
      sourceType: 'direct_entry',
      sourceLabel: 'Manual entry (Department director)',
      sourceUpdated: '2027-04-05',
      monthRevisions: [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
      version: 2,
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-alpha-prod-dir',
    })
  );

  const afterTwoUsers = (await getDoc(seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027'))).data();
  assert.equal(afterTwoUsers.createdOrigin, 'human_confirmed_legacy_copy');
  assert.equal(afterTwoUsers.sourceType, 'direct_entry');
  assert.equal(afterTwoUsers.updatedByUid, 'uid-alpha-prod-dir');
  assert.equal(afterTwoUsers.legacyCopyProvenance.confirmedByUid, 'uid-admin');
});

test('EMU-KPI-03: Strict per-month revision concurrency, stale-write blocking, real Firestore runTransaction, no delete, no legacy overwrite', async () => {
  const adminDb = dbFor('uid-admin');
  const alphaDirDb = dbFor('uid-alpha-prod-dir');

  // Mismatched year vs doc ID, non-4-digit year, array != 12, direction mismatch -> DENIED
  await assertFails(
    setDoc(
      seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2029'),
      makeValidSeriesPayload({ id: '2029', year: '2027', updatedByUid: 'uid-admin' })
    )
  );
  await assertFails(
    setDoc(
      seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '29'),
      makeValidSeriesPayload({ id: '29', year: '29', updatedByUid: 'uid-admin' })
    )
  );
  await assertFails(
    setDoc(
      seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2029'),
      makeValidSeriesPayload({ values: [1, 2, 3], updatedByUid: 'uid-admin' })
    )
  );
  await assertFails(
    setDoc(
      seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2029'),
      makeValidSeriesPayload({ direction: 'higher', updatedByUid: 'uid-admin' })
    )
  );

  // Wrong initial monthRevisions (month 0 has value 0 but rev 0 instead of 1) -> DENIED
  await assertFails(
    setDoc(
      seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2029'),
      makeValidSeriesPayload({
        monthRevisions: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        updatedByUid: 'uid-admin',
      })
    )
  );

  // Valid create (version 1, Jan=0 rev=1) -> SUCCEEDS
  await assertSucceeds(
    setDoc(
      seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2029'),
      makeValidSeriesPayload({ updatedByUid: 'uid-admin' })
    )
  );

  // Writer A updates Jan (0 -> 5, monthRev 1 -> 2, version 1 -> 2) -> SUCCEEDS
  await assertSucceeds(
    updateDoc(seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2029'), {
      values: [5, null, null, null, null, null, null, null, null, null, null, null],
      monthRevisions: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      version: 2,
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-admin',
    })
  );

  // Stale Writer B tries to write Feb=3 using STALE Jan=0 and STALE monthRevisions[0]=1 (even if version=3!) -> DENIED!
  await assertFails(
    updateDoc(seriesRef(alphaDirDb, WS_A, 'K-ALPHA-PROD', '2029'), {
      values: [0, 3, null, null, null, null, null, null, null, null, null, null],
      monthRevisions: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      version: 3,
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-alpha-prod-dir',
    })
  );

  // Stale Writer B tries to update Jan (5 -> 9) without advancing monthRevisions[0] to 3 -> DENIED!
  await assertFails(
    updateDoc(seriesRef(alphaDirDb, WS_A, 'K-ALPHA-PROD', '2029'), {
      values: [9, null, null, null, null, null, null, null, null, null, null, null],
      monthRevisions: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      version: 3,
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-alpha-prod-dir',
    })
  );

  // Real Firestore `runTransaction`: Writer B (uid-alpha-prod-dir) reads latest state, checks expected Feb rev=0,
  // preserves Writer A's Jan=5 (rev=2), writes Feb=3 (rev=1), version=3 -> SUCCEEDS!
  await assertSucceeds(
    runTransaction(alphaDirDb, async (tx) => {
      const ref = seriesRef(alphaDirDb, WS_A, 'K-ALPHA-PROD', '2029');
      const snap = await tx.get(ref);
      const cur = snap.data();
      assert.equal(cur.monthRevisions[1], 0);
      const nextValues = [...cur.values];
      const nextRevs = [...cur.monthRevisions];
      nextValues[1] = 3;
      nextRevs[1] = cur.monthRevisions[1] + 1;
      tx.update(ref, {
        values: nextValues,
        monthRevisions: nextRevs,
        version: cur.version + 1,
        updatedAt: serverTimestamp(),
        updatedByUid: 'uid-alpha-prod-dir',
      });
    })
  );

  const merged = (await getDoc(seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2029'))).data();
  assert.strictEqual(merged.values[0], 5);
  assert.strictEqual(merged.values[1], 3);
  assert.deepEqual(merged.monthRevisions.slice(0, 2), [2, 1]);
  assert.equal(merged.version, 3);

  // Delete always denied; legacy parent KPI overwrite & delete denied
  await assertFails(deleteDoc(seriesRef(adminDb, WS_A, 'K-ALPHA-PROD', '2029')));
  await assertFails(
    updateDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA-PROD'), { values: [99] })
  );
  await assertFails(deleteDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA-PROD')));
});
