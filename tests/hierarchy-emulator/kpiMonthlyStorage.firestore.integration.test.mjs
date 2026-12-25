// Real Firestore Emulator End-to-End Integration Tests for FirestoreKpiMonthlyStorageAdapter.
//
// Runs against offline demo-* Firestore Emulator (`demo-safeqms-kpi-series`, 127.0.0.1:8089) with
// `tests/hierarchy-emulator/firestore.kpi-months.draft.rules` loaded verbatim.
// ZERO live Firebase connection, ZERO live writes, ZERO edits to live `/firestore.rules` or app UI.
//
// Run on any host with Java >= 17 (no global Firebase CLI required):
//   npx --prefix tests/hierarchy-emulator firebase emulators:exec \
//     --config tests/hierarchy-emulator/firebase.kpi-series.emulator.json \
//     --project demo-safeqms-kpi-series --only firestore \
//     "npx --prefix tests/hierarchy-emulator tsx --test tests/hierarchy-emulator/kpiMonthlyStorage.firestore.integration.test.mjs"

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';
import {
  FirestoreKpiMonthlyStorageAdapter,
  buildKpiListQuerySpecs,
  isKpiMonthlyStorageAdapterAllowed,
  validateKpiClassificationLock,
} from '../../src/domain/kpiMonthlyStorageFirestoreAdapter.ts';
import { projectKpisForSelectedYear } from '../../src/domain/kpiAnnualSeries.ts';
import {
  createSyntheticKpiSeriesFixture,
  SYNTH_KPI_SERIES_WORKSPACE_ID,
} from '../../src/domain/kpiAnnualSeriesSandboxAdapter.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ID = 'demo-safeqms-kpi-series';
const RULES_PATH = path.join(__dirname, '..', '..', 'firestore.rules');
const WS_ID = SYNTH_KPI_SERIES_WORKSPACE_ID;

let testEnv;

test.before(async () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: '127.0.0.1',
      port: 8089,
      rules,
    },
  });
});

test.after(async () => {
  if (testEnv) await testEnv.cleanup();
});

async function seedFixtureInEmulator(extraKpis = []) {
  await testEnv.clearFirestore();
  const fixture = createSyntheticKpiSeriesFixture();

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'workspaces', WS_ID), fixture.workspace);
    for (const m of fixture.members) {
      await setDoc(doc(db, 'workspaces', WS_ID, 'members', m.uid), m);
    }
    for (const g of fixture.goals) {
      await setDoc(doc(db, 'workspaces', WS_ID, 'goals', g.id), g);
    }
    for (const k of [...fixture.legacyKpis, ...extraKpis]) {
      await setDoc(doc(db, 'workspaces', WS_ID, 'kpis', k.id), k);
    }
  });

  return fixture;
}

function makeAdapterForUser(uid, { flagEnabled = true, emailVerified = true } = {}) {
  const ctx = testEnv.authenticatedContext(uid, {
    email: `${uid}@sandbox.local`,
    email_verified: emailVerified,
  });
  const db = ctx.firestore();
  return {
    db,
    adapter: new FirestoreKpiMonthlyStorageAdapter({
      db,
      projectId: PROJECT_ID,
      workspaceId: WS_ID,
      emulatorConnected: true,
      flagEnabled,
    }),
  };
}

test('EMU-MON-INT-01: Unified write activation flag defaults OFF for all organizations and activates cleanly per workspaceId', () => {
  assert.equal(isKpiMonthlyStorageAdapterAllowed({ flagEnabled: false, workspaceId: WS_ID }), false);
  assert.equal(isKpiMonthlyStorageAdapterAllowed({ flagEnabled: false, workspaceId: 'ws-nordic-operations' }), false);
  assert.equal(isKpiMonthlyStorageAdapterAllowed({ flagEnabled: true, workspaceId: '' }), false);
  assert.equal(isKpiMonthlyStorageAdapterAllowed({ flagEnabled: true, workspaceId: WS_ID }), true);
  assert.equal(isKpiMonthlyStorageAdapterAllowed({ flagEnabled: true, workspaceId: 'ws-nordic-operations' }), true);
});

test('EMU-MON-INT-02: Read/write with 0 !== null, unit-ID RBAC, auditor read-only, revoked & unverified denied, legacy parent untouched', async () => {
  const fixture = await seedFixtureInEmulator();
  const alphaKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD');
  const alphaMember = fixture.members.find((m) => m.uid === 'uid-synth-prod-dir');
  const betaMember = fixture.members.find((m) => m.uid === 'uid-synth-beta-prod-dir');
  const auditorMember = fixture.members.find((m) => m.uid === 'uid-synth-auditor');
  const revokedMember = fixture.members.find((m) => m.uid === 'uid-synth-revoked');

  const { adapter: alphaAdapter } = makeAdapterForUser('uid-synth-prod-dir');
  const alphaAuth = { uid: 'uid-synth-prod-dir', emailVerified: true, member: alphaMember };

  // Write Jan actual=0, target=null (explicitly verifying 0 !== null)
  const w1 = await alphaAdapter.upsertMonth({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 0,
    updateActual: true,
    updateTarget: false,
  });
  assert.equal(w1.ok, true, `Expected Jan=0 write to succeed, got: ${w1.message}`);
  assert.strictEqual(w1.data.actual, 0);
  assert.strictEqual(w1.data.target, null);
  assert.equal(w1.data.monthRevision, 1);

  // Update Jan target=5 without overwriting actual=0
  const w2 = await alphaAdapter.upsertMonth({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    target: 5,
    updateActual: false,
    updateTarget: true,
  });
  assert.equal(w2.ok, true, `Expected Jan target update to succeed, got: ${w2.message}`);
  assert.strictEqual(w2.data.actual, 0);
  assert.strictEqual(w2.data.target, 5);
  assert.equal(w2.data.monthRevision, 2);

  // Read back full series projection
  const readRes = await alphaAdapter.readYearAsSeries({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(readRes.ok, true, `Expected readYearAsSeries to succeed, got: ${readRes.message}`);
  assert.strictEqual(readRes.data.values[0], 0);
  assert.strictEqual(readRes.data.targets[0], 5);
  assert.strictEqual(readRes.data.values[1], null);
  assert.equal(readRes.data.monthRevisions[0], 2);

  // Empty month cannot be created with both actual=null and target=null
  const emptyCreate = await alphaAdapter.upsertMonth({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 5,
    actual: null,
    target: null,
    updateActual: true,
    updateTarget: true,
  });
  assert.equal(emptyCreate.ok, false);
  assert.equal(emptyCreate.errorCode, 'invalid_value');

  // Auditor can read, cannot write
  const { adapter: auditorAdapter } = makeAdapterForUser('uid-synth-auditor');
  const auditorAuth = { uid: 'uid-synth-auditor', emailVerified: true, member: auditorMember };
  const audRead = await auditorAdapter.readYearAsSeries({
    auth: auditorAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(audRead.ok, true);
  assert.strictEqual(audRead.data.values[0], 0);

  const audWrite = await auditorAdapter.upsertMonth({
    auth: auditorAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 1,
    actual: 3,
  });
  assert.equal(audWrite.ok, false);
  assert.equal(audWrite.errorCode, 'forbidden_role');

  // Site Beta Prod Director (identical dept label, distinct unitId) denied read & write
  const { adapter: betaAdapter } = makeAdapterForUser('uid-synth-beta-prod-dir');
  const betaAuth = { uid: 'uid-synth-beta-prod-dir', emailVerified: true, member: betaMember };
  const betaRead = await betaAdapter.readYearAsSeries({
    auth: betaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(betaRead.ok, false);
  assert.equal(betaRead.errorCode, 'forbidden_scope');

  const betaWrite = await betaAdapter.upsertMonth({
    auth: betaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 1,
    actual: 5,
  });
  assert.equal(betaWrite.ok, false);
  assert.equal(betaWrite.errorCode, 'forbidden_scope');

  // Revoked Admin denied read & write
  const { adapter: revokedAdapter } = makeAdapterForUser('uid-synth-revoked');
  const revokedAuth = { uid: 'uid-synth-revoked', emailVerified: true, member: revokedMember };
  const revRead = await revokedAdapter.readYearAsSeries({
    auth: revokedAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(revRead.ok, false);
  assert.equal(revRead.errorCode, 'membership_revoked');

  // Unverified email denied at Firestore rules boundary (even if auth context passes client guard)
  const { adapter: unverifiedAdapter } = makeAdapterForUser('uid-synth-prod-dir', { emailVerified: false });
  const unverifiedWrite = await unverifiedAdapter.upsertMonth({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 2,
    actual: 7,
  });
  assert.equal(unverifiedWrite.ok, false);
  assert.equal(unverifiedWrite.errorCode, 'forbidden_scope');

  // Legacy parent KPI document remains untouched bit-for-bit
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const parentSnap = await getDoc(doc(ctx.firestore(), 'workspaces', WS_ID, 'kpis', 'K-SYN-PROD'));
    assert.deepEqual(parentSnap.data().values, alphaKpi.values);
    assert.deepEqual(parentSnap.data().targets, alphaKpi.targets);
    assert.equal(parentSnap.data().year, undefined);
  });
});

test('EMU-MON-INT-03: Full 12-month CSV batch create & simultaneous update, duplicate-row merge, wrong-year atomic rejection', async () => {
  const fixture = await seedFixtureInEmulator();
  const alphaKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD');
  const alphaMember = fixture.members.find((m) => m.uid === 'uid-synth-prod-dir');
  const { adapter: alphaAdapter } = makeAdapterForUser('uid-synth-prod-dir');
  const alphaAuth = { uid: 'uid-synth-prod-dir', emailVerified: true, member: alphaMember };

  // Wrong-year row rejects entire batch atomically
  const badBatch = await alphaAdapter.commitCsvBatch({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpis: fixture.legacyKpis,
    goals: fixture.goals,
    year: '2029',
    records: [
      { key: 'K-SYN-PROD', month: '2029-01', year: '2029', index: 0, actual: 0, target: 4 },
      { key: 'K-SYN-PROD', month: '2028-02', year: '2028', index: 1, actual: 2, target: 4 },
    ],
  });
  assert.equal(badBatch.ok, false);
  assert.equal(badBatch.errorCode, 'invalid_year');

  const afterBad = await alphaAdapter.readYearAsSeries({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(afterBad.ok, true);
  assert.equal(afterBad.data, null);

  // Full 12-month create batch including actual=0, target=0, and duplicate row for month 02
  const createRows = Array.from({ length: 12 }, (_, i) => ({
    key: 'K-SYN-PROD',
    month: `2029-${String(i + 1).padStart(2, '0')}`,
    year: '2029',
    index: i,
    actual: i === 0 ? 0 : i + 1,
    target: i === 0 ? 0 : 10,
  }));
  // Duplicate month 02 row: updates actual to 0 while preserving previous non-null target 10
  createRows.push({
    key: 'K-SYN-PROD',
    month: '2029-02',
    year: '2029',
    index: 1,
    actual: 0,
    target: null,
  });

  const c1 = await alphaAdapter.commitCsvBatch({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpis: fixture.legacyKpis,
    goals: fixture.goals,
    year: '2029',
    records: createRows,
  });
  assert.equal(c1.ok, true, `Expected 12-month CSV create to succeed, got: ${c1.message}`);
  assert.equal(c1.data, 12);

  const read1 = await alphaAdapter.readYearAsSeries({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(read1.ok, true);
  assert.strictEqual(read1.data.values[0], 0);
  assert.strictEqual(read1.data.targets[0], 0);
  assert.strictEqual(read1.data.values[1], 0);
  assert.strictEqual(read1.data.targets[1], 10);
  assert.strictEqual(read1.data.values[11], 12);
  assert.deepEqual(read1.data.monthRevisions, Array(12).fill(1));

  // Full 12-month simultaneous actual+target update batch (all 12 docs advance rev 1 -> 2)
  const updateRows = Array.from({ length: 12 }, (_, i) => ({
    key: 'K-SYN-PROD',
    month: `2029-${String(i + 1).padStart(2, '0')}`,
    year: '2029',
    index: i,
    actual: i === 0 ? 1 : i + 20,
    target: i === 0 ? 2 : 15,
  }));
  const c2 = await alphaAdapter.commitCsvBatch({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpis: fixture.legacyKpis,
    goals: fixture.goals,
    year: '2029',
    records: updateRows,
  });
  assert.equal(c2.ok, true, `Expected 12-month CSV update to succeed, got: ${c2.message}`);
  assert.equal(c2.data, 12);

  const read2 = await alphaAdapter.readYearAsSeries({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(read2.ok, true);
  assert.strictEqual(read2.data.values[0], 1);
  assert.strictEqual(read2.data.targets[0], 2);
  assert.strictEqual(read2.data.values[11], 31);
  assert.strictEqual(read2.data.targets[11], 15);
  assert.deepEqual(read2.data.monthRevisions, Array(12).fill(2));
});

test('EMU-MON-INT-04: Confirmed 12-month legacy copy (standard + dirty strings -> null) & immutable provenance on follow-up edit', async () => {
  const dirtyKpi = {
    id: 'K-SYN-DIRTY12',
    workspaceId: WS_ID,
    ownerUid: 'uid-synth-admin',
    memberUids: createSyntheticKpiSeriesFixture().workspace.memberUids,
    name: 'Dirty Legacy Series (Isolated Test)',
    unit: 'st',
    direction: 'lower',
    tolerance: 1,
    values: ['DIRTY', 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    targets: [10, 'BAD', 10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
    source: 'Dirty legacy fixture',
    sourceUpdated: '',
    ownerUnitId: 'unit-site-alpha-prod',
    isSharedAcrossScopes: false,
  };
  const fixture = await seedFixtureInEmulator([dirtyKpi]);
  const alphaKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD');
  const adminMember = fixture.members.find((m) => m.uid === 'uid-synth-admin');
  const alphaMember = fixture.members.find((m) => m.uid === 'uid-synth-prod-dir');

  const { adapter: adminAdapter } = makeAdapterForUser('uid-synth-admin');
  const adminAuth = { uid: 'uid-synth-admin', emailVerified: true, member: adminMember };
  const { adapter: alphaAdapter } = makeAdapterForUser('uid-synth-prod-dir');
  const alphaAuth = { uid: 'uid-synth-prod-dir', emailVerified: true, member: alphaMember };

  // Unconfirmed copy rejected
  const unconfirmed = await adminAdapter.confirmCopyLegacyToYear({
    auth: adminAuth,
    workspace: fixture.workspace,
    legacyKpi: alphaKpi,
    goals: fixture.goals,
    targetYear: '2027',
    confirmed: false,
  });
  assert.equal(unconfirmed.ok, false);
  assert.equal(unconfirmed.errorCode, 'confirmation_required');

  // Confirmed 12-month copy of K-SYN-PROD into 2027
  const copy1 = await adminAdapter.confirmCopyLegacyToYear({
    auth: adminAuth,
    workspace: fixture.workspace,
    legacyKpi: alphaKpi,
    goals: fixture.goals,
    targetYear: '2027',
    confirmed: true,
  });
  assert.equal(copy1.ok, true, `Expected legacy copy to succeed, got: ${copy1.message}`);
  assert.equal(copy1.data.values[0], 14);
  assert.equal(copy1.data.values[1], 13);
  assert.equal(copy1.data.values[2], 12);
  assert.strictEqual(copy1.data.values[3], null);
  assert.equal(copy1.data.targets[11], 10);
  assert.equal(copy1.data.createdOrigin, 'human_confirmed_legacy_copy');
  assert.equal(copy1.data.legacyCopyProvenance.confirmedByUid, 'uid-synth-admin');

  // Re-copying into existing year rejected
  const copyDup = await adminAdapter.confirmCopyLegacyToYear({
    auth: adminAuth,
    workspace: fixture.workspace,
    legacyKpi: alphaKpi,
    goals: fixture.goals,
    targetYear: '2027',
    confirmed: true,
  });
  assert.equal(copyDup.ok, false);
  assert.equal(copyDup.errorCode, 'conflict_year_exists');

  // User B updates April (index 3) while Admin's legacyCopyProvenance remains immutable
  const followUp = await alphaAdapter.upsertMonth({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2027',
    monthIndex: 3,
    actual: 9,
    updateActual: true,
  });
  assert.equal(followUp.ok, true, `Expected User B edit to succeed, got: ${followUp.message}`);

  const afterFollowUp = await alphaAdapter.readYearAsSeries({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2027',
  });
  assert.equal(afterFollowUp.ok, true);
  assert.strictEqual(afterFollowUp.data.values[3], 9);
  assert.equal(afterFollowUp.data.monthRevisions[3], 2);
  assert.equal(afterFollowUp.data.createdOrigin, 'human_confirmed_legacy_copy');
  assert.equal(afterFollowUp.data.sourceType, 'direct_entry');
  assert.equal(afterFollowUp.data.legacyCopyProvenance.confirmedByUid, 'uid-synth-admin');
  assert.equal(afterFollowUp.data.legacyCopyProvenance.copiedFromLegacyKpiId, 'K-SYN-PROD');

  // Full 12-month copy of dirty legacy KPI normalizes 'DIRTY' and 'BAD' to null atomically
  const dirtyCopy = await adminAdapter.confirmCopyLegacyToYear({
    auth: adminAuth,
    workspace: fixture.workspace,
    legacyKpi: dirtyKpi,
    goals: fixture.goals,
    targetYear: '2027',
    confirmed: true,
  });
  assert.equal(dirtyCopy.ok, true, `Expected dirty 12-month legacy copy to succeed, got: ${dirtyCopy.message}`);
  const readDirty = await alphaAdapter.readYearAsSeries({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: dirtyKpi,
    goals: fixture.goals,
    year: '2027',
  });
  assert.equal(readDirty.ok, true);
  assert.strictEqual(readDirty.data.values[0], null);
  assert.strictEqual(readDirty.data.values[1], 2);
  assert.strictEqual(readDirty.data.values[11], 12);
  assert.strictEqual(readDirty.data.targets[0], 10);
  assert.strictEqual(readDirty.data.targets[1], null);
  assert.strictEqual(readDirty.data.targets[11], 10);
});

test('EMU-MON-INT-05: Per-month concurrency isolation, stale revision rejection, and flag OFF/ON rollback', async () => {
  const fixture = await seedFixtureInEmulator();
  const alphaKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD');
  const alphaMember = fixture.members.find((m) => m.uid === 'uid-synth-prod-dir');
  const { adapter: alphaAdapter } = makeAdapterForUser('uid-synth-prod-dir');
  const alphaAuth = { uid: 'uid-synth-prod-dir', emailVerified: true, member: alphaMember };

  const m0 = await alphaAdapter.upsertMonth({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 10,
  });
  const m1 = await alphaAdapter.upsertMonth({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 1,
    actual: 20,
  });
  assert.equal(m0.ok, true);
  assert.equal(m1.ok, true);

  // Stale expectedMonthRevision on month 01 rejected cleanly
  const stale = await alphaAdapter.upsertMonth({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 99,
    expectedMonthRevision: 0,
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.errorCode, 'conflict_concurrent_write');
  assert.deepEqual(stale.conflictedMonths, [0]);

  // Independent month 02 updates cleanly with expectedMonthRevision=1 without affecting month 01
  const m1Next = await alphaAdapter.upsertMonth({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 1,
    actual: 25,
    expectedMonthRevision: 1,
  });
  assert.equal(m1Next.ok, true);
  assert.equal(m1Next.data.monthRevision, 2);

  // Rollback AFTER a real monthly write:
  // 1) All KPI writes MUST stop immediately (feature_disabled).
  // 2) Already-saved monthly outcomes MUST remain readable and visible (NEVER revert to writable legacy).
  alphaAdapter.setFlagEnabled(false);
  assert.equal(alphaAdapter.isWriteEnabled(), false);

  const rollbackRead = await alphaAdapter.readYearAsSeries({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(rollbackRead.ok, true, 'Rollback must keep saved monthly values readable');
  assert.strictEqual(rollbackRead.data.values[0], 10);
  assert.strictEqual(rollbackRead.data.values[1], 25);
  assert.equal(rollbackRead.data.monthRevisions[0], 1);
  assert.equal(rollbackRead.data.monthRevisions[1], 2);

  const rollbackList = await alphaAdapter.listSeriesForYear({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpis: [alphaKpi],
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(rollbackList.ok, true);
  assert.equal(rollbackList.data.length, 1);
  assert.strictEqual(rollbackList.data[0].values[0], 10);
  assert.strictEqual(rollbackList.data[0].values[1], 25);

  const disabledWrite = await alphaAdapter.upsertMonth({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 2,
    actual: 30,
  });
  assert.equal(disabledWrite.ok, false);
  assert.equal(disabledWrite.errorCode, 'feature_disabled');

  const disabledCsv = await alphaAdapter.commitCsvBatch({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpis: [alphaKpi],
    goals: fixture.goals,
    year: '2029',
    records: [{ key: alphaKpi.id, month: '2029-03', year: '2029', index: 2, actual: 30, target: 10 }],
  });
  assert.equal(disabledCsv.ok, false);
  assert.equal(disabledCsv.errorCode, 'feature_disabled');

  const disabledCopy = await alphaAdapter.confirmCopyLegacyToYear({
    auth: alphaAuth,
    workspace: fixture.workspace,
    legacyKpi: alphaKpi,
    goals: fixture.goals,
    targetYear: '2027',
    confirmed: true,
  });
  assert.equal(disabledCopy.ok, false);
  assert.equal(disabledCopy.errorCode, 'feature_disabled');

  const projectedInRollback = projectKpisForSelectedYear({
    legacyKpis: [alphaKpi],
    selectedYear: '2029',
    goals: fixture.goals,
    enabled: true,
    allSeries: rollbackList.data,
  });
  assert.strictEqual(projectedInRollback[0].values[0], 10);
  assert.strictEqual(projectedInRollback[0].values[1], 25);
  assert.notDeepEqual(projectedInRollback[0].values, alphaKpi.values);

  // Re-enable write flag -> previously stored monthly docs remain intact and writable again
  alphaAdapter.setFlagEnabled(true);
  const restored = await alphaAdapter.readYearAsSeries({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(restored.ok, true);
  assert.strictEqual(restored.data.values[0], 10);
  assert.strictEqual(restored.data.values[1], 25);
  assert.equal(restored.data.monthRevisions[0], 1);
  assert.equal(restored.data.monthRevisions[1], 2);
});

test('EMU-MON-INT-06: confirmCopyLegacyToYear checks all 12 months so an occupied disjoint month blocks copying', async () => {
  const shortLegacyKpi = {
    id: 'K-SYN-SHORT2',
    workspaceId: WS_ID,
    ownerUid: 'uid-synth-admin',
    memberUids: createSyntheticKpiSeriesFixture().workspace.memberUids,
    name: 'Short Legacy KPI (Jan-Feb only)',
    unit: 'st',
    direction: 'lower',
    tolerance: 1,
    values: [4, 5],
    targets: [3, 3],
    source: 'Short legacy fixture',
    sourceUpdated: '',
    ownerUnitId: 'unit-site-alpha-prod',
    isSharedAcrossScopes: false,
  };
  const fixture = await seedFixtureInEmulator([shortLegacyKpi]);
  const adminMember = fixture.members.find((m) => m.uid === 'uid-synth-admin');
  const { adapter: adminAdapter } = makeAdapterForUser('uid-synth-admin');
  const adminAuth = { uid: 'uid-synth-admin', emailVerified: true, member: adminMember };

  // Seed ONLY December (index 11), which is empty/null in shortLegacyKpi
  const decWrite = await adminAdapter.upsertMonth({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi: shortLegacyKpi,
    goals: fixture.goals,
    year: '2027',
    monthIndex: 11,
    actual: 8,
  });
  assert.equal(decWrite.ok, true);

  // Legacy copy MUST still reject the entire year with conflict_year_exists
  const copyRes = await adminAdapter.confirmCopyLegacyToYear({
    auth: adminAuth,
    workspace: fixture.workspace,
    legacyKpi: shortLegacyKpi,
    goals: fixture.goals,
    targetYear: '2027',
    confirmed: true,
  });
  assert.equal(copyRes.ok, false);
  assert.equal(copyRes.errorCode, 'conflict_year_exists');

  // Verify Jan-Feb were NOT written and Dec remains intact
  const after = await adminAdapter.readYearAsSeries({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi: shortLegacyKpi,
    goals: fixture.goals,
    year: '2027',
  });
  assert.equal(after.ok, true);
  assert.strictEqual(after.data.values[0], null);
  assert.strictEqual(after.data.values[1], null);
  assert.strictEqual(after.data.values[11], 8);
});

test('EMU-MON-INT-07: KPI classification lock rejects conflicting reclassifications with clear error', async () => {
  // Pure guard checks
  const flipShared = validateKpiClassificationLock({
    previousKpi: { id: 'K-SYN-PROD', ownerUnitId: 'unit-site-alpha-prod', isSharedAcrossScopes: false },
    nextIsSharedAcrossScopes: true,
  });
  assert.equal(flipShared.ok, false);
  assert.equal(flipShared.errorCode, 'classification_conflict');
  assert.match(flipShared.message, /redan fastställd/i);

  const changeUnit = validateKpiClassificationLock({
    previousKpi: { id: 'K-SYN-PROD', ownerUnitId: 'unit-site-alpha-prod', isSharedAcrossScopes: false },
    nextOwnerUnitId: 'unit-site-beta-prod',
  });
  assert.equal(changeUnit.ok, false);
  assert.equal(changeUnit.errorCode, 'classification_conflict');

  const missingUnit = validateKpiClassificationLock({
    previousKpi: { id: 'K-UNCLASS' },
    nextIsSharedAcrossScopes: false,
  });
  assert.equal(missingUnit.ok, false);
  assert.equal(missingUnit.errorCode, 'classification_conflict');

  const initialValid = validateKpiClassificationLock({
    previousKpi: { id: 'K-UNCLASS' },
    nextOwnerUnitId: 'unit-site-alpha-prod',
    nextIsSharedAcrossScopes: false,
  });
  assert.equal(initialValid.ok, true);

  // Runtime transaction conflict check when an existing month doc conflicts with parent classification
  const fixture = await seedFixtureInEmulator();
  const alphaKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD');
  const adminMember = fixture.members.find((m) => m.uid === 'uid-synth-admin');
  const adminAuth = { uid: 'uid-synth-admin', emailVerified: true, member: adminMember };
  const { adapter: adminAdapter } = makeAdapterForUser('uid-synth-admin');

  // Seed conflicting month doc (isSharedAcrossScopes: true while parent KPI is false)
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'workspaces', WS_ID, 'kpis', 'K-SYN-PROD', 'series', '2029', 'months', '01'), {
      id: '01',
      year: '2029',
      monthIndex: 0,
      monthKey: '01',
      workspaceId: WS_ID,
      kpiId: 'K-SYN-PROD',
      ownerUid: alphaKpi.ownerUid,
      memberUids: fixture.workspace.memberUids,
      direction: alphaKpi.direction,
      actual: 5,
      target: 10,
      createdOrigin: 'direct_entry',
      sourceType: 'direct_entry',
      sourceLabel: 'Seeded conflict',
      sourceUpdated: '2029-01-10',
      monthRevision: 1,
      isSharedAcrossScopes: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      updatedByUid: 'uid-synth-admin',
    });
  });

  const conflictRes = await adminAdapter.upsertMonth({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 9,
  });
  assert.equal(conflictRes.ok, false);
  assert.equal(conflictRes.errorCode, 'classification_conflict');
  assert.match(conflictRes.message, /krockar/i);
});

test('EMU-MON-INT-08: buildKpiListQuerySpecs against real emulator & syncTargetPlanForYear preserves history, actual=0, and rollback', async () => {
  const fixture = await seedFixtureInEmulator();
  const alphaKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD');
  const adminMember = fixture.members.find((m) => m.uid === 'uid-synth-admin');
  const alphaMember = fixture.members.find((m) => m.uid === 'uid-synth-prod-dir');
  const revokedMember = fixture.members.find((m) => m.uid === 'uid-synth-revoked');

  const execSpecs = async (db, specs) => {
    const colRef = collection(db, 'workspaces', WS_ID, 'kpis');
    const seen = new Set();
    for (const spec of specs) {
      const q =
        spec.kind === 'lead'
          ? query(colRef, where('memberUids', 'array-contains', spec.memberUid))
          : spec.kind === 'shared'
          ? query(
              colRef,
              where('memberUids', 'array-contains', spec.memberUid),
              where('isSharedAcrossScopes', '==', true)
            )
          : query(
              colRef,
              where('memberUids', 'array-contains', spec.memberUid),
              where('ownerUnitId', 'in', spec.ownerUnitIds)
            );
      const snap = await getDocs(q);
      for (const d of snap.docs) seen.add(d.id);
    }
    return Array.from(seen).sort();
  };

  // Admin gets all KPIs via lead query
  const { db: adminDb, adapter: adminAdapter } = makeAdapterForUser('uid-synth-admin');
  const adminSpecs = buildKpiListQuerySpecs({
    workspaceId: WS_ID,
    uid: 'uid-synth-admin',
    workspace: fixture.workspace,
    member: adminMember,
  });
  assert.equal(adminSpecs.length, 1);
  assert.equal(adminSpecs[0].kind, 'lead');
  const adminIds = await execSpecs(adminDb, adminSpecs);
  assert.deepEqual(adminIds, fixture.legacyKpis.map((k) => k.id).sort());

  // Alpha Dir gets ONLY K-SYN-PROD + shared KPIs, NEVER Beta KPIs
  const { db: alphaDb, adapter: alphaAdapter } = makeAdapterForUser('uid-synth-prod-dir');
  const alphaSpecs = buildKpiListQuerySpecs({
    workspaceId: WS_ID,
    uid: 'uid-synth-prod-dir',
    workspace: fixture.workspace,
    member: alphaMember,
  });
  const alphaIds = await execSpecs(alphaDb, alphaSpecs);
  assert.ok(alphaIds.includes('K-SYN-PROD'));
  assert.ok(!alphaIds.some((id) => id.includes('BETA')));

  // Revoked produces zero queries
  const revSpecs = buildKpiListQuerySpecs({
    workspaceId: WS_ID,
    uid: 'uid-synth-revoked',
    workspace: fixture.workspace,
    member: revokedMember,
  });
  assert.deepEqual(revSpecs, []);

  // Seed Jan (actual=14, target=10) and Feb (actual=0, target=10) in 2029
  const alphaAuth = { uid: 'uid-synth-prod-dir', emailVerified: true, member: alphaMember };
  assert.equal(
    (await alphaAdapter.upsertMonth({
      auth: alphaAuth,
      workspace: fixture.workspace,
      kpi: alphaKpi,
      goals: fixture.goals,
      year: '2029',
      monthIndex: 0,
      actual: 14,
      target: 10,
      updateActual: true,
      updateTarget: true,
    })).ok,
    true
  );
  assert.equal(
    (await alphaAdapter.upsertMonth({
      auth: alphaAuth,
      workspace: fixture.workspace,
      kpi: alphaKpi,
      goals: fixture.goals,
      year: '2029',
      monthIndex: 1,
      actual: 0,
      target: 10,
      updateActual: true,
      updateTarget: true,
    })).ok,
    true
  );

  // syncTargetPlanForYear updates Feb..Dec target=6 while preserving Jan target=10, Feb actual=0, and legacy parent
  const syncRes = await alphaAdapter.syncTargetPlanForYear({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    targets: [6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6],
    startMonthIndex: 0, // intentionally lower than lastActualIdx (1) to verify transaction-side history guard
    sourceLabel: 'Goal target sync (G-TEST)',
  });
  assert.equal(syncRes.ok, true, `Expected syncTargetPlanForYear to succeed, got: ${syncRes.message}`);
  assert.equal(syncRes.data.startMonthIndex, 1);
  assert.equal(syncRes.data.updatedMonths.length, 11);

  const afterSync = await alphaAdapter.readYearAsSeries({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(afterSync.ok, true);
  assert.strictEqual(afterSync.data.values[0], 14);
  assert.strictEqual(afterSync.data.targets[0], 10);
  assert.strictEqual(afterSync.data.values[1], 0);
  assert.strictEqual(afterSync.data.targets[1], 6);
  assert.strictEqual(afterSync.data.values[2], null);
  assert.strictEqual(afterSync.data.targets[11], 6);

  // No-op re-sync updates 0 months
  const noopRes = await alphaAdapter.syncTargetPlanForYear({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    targets: [6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6],
  });
  assert.equal(noopRes.ok, true);
  assert.equal(noopRes.data.updatedMonths.length, 0);

  // Rollback stops syncTargetPlanForYear cleanly
  adminAdapter.setFlagEnabled(false);
  const rollbackRes = await adminAdapter.syncTargetPlanForYear({
    auth: { uid: 'uid-synth-admin', emailVerified: true, member: adminMember },
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    targets: Array(12).fill(4),
  });
  assert.equal(rollbackRes.ok, false);
  assert.equal(rollbackRes.errorCode, 'feature_disabled');

  // Legacy parent targets remain untouched
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const parentSnap = await getDoc(doc(ctx.firestore(), 'workspaces', WS_ID, 'kpis', 'K-SYN-PROD'));
    assert.deepEqual(parentSnap.data().targets, alphaKpi.targets);
  });
});

