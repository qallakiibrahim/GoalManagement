// Real Firebase Firestore Emulator Suite for Additive O(1) Monthly KPI Storage Proposal.
// Targets ONLY:
//   tests/hierarchy-emulator/firestore.kpi-months.draft.rules
//
// Run on any host with Java 17/21:
//   firebase emulators:exec --config tests/hierarchy-emulator/firebase.kpi-series.emulator.json \
//     --project demo-safeqms-kpi-series --only firestore \
//     "node --test tests/hierarchy-emulator/kpiMonthlyStorage.rules.test.mjs"
//
// Strictly offline `demo-*` project ID — ZERO live Firebase access.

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
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RULES_PATH = path.join(__dirname, 'firestore.kpi-months.draft.rules');
const PROJECT_ID = 'demo-safeqms-kpi-series';
const WS_A = 'synth-kpi-series-ws-a';
const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1';
const EMULATOR_PORT = Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8089);

const ALL_MEMBER_UIDS = [
  'uid-admin',
  'uid-alpha-prod-dir',
  'uid-beta-prod-dir',
  'uid-auditor',
  'uid-revoked',
];

let testEnv;

function dbFor(uid, emailVerified = true) {
  return testEnv.authenticatedContext(uid, { email_verified: emailVerified }).firestore();
}

function monthKey(idx) {
  return String(idx + 1).padStart(2, '0');
}

function monthRef(db, wsId, kpiId, year, idx) {
  return doc(db, 'workspaces', wsId, 'kpis', kpiId, 'series', year, 'months', monthKey(idx));
}

function makeMonthPayload(idx, overrides = {}) {
  const mk = monthKey(idx);
  return {
    id: mk,
    year: '2029',
    monthIndex: idx,
    monthKey: mk,
    workspaceId: WS_A,
    kpiId: 'K-ALPHA-PROD',
    ownerUid: 'uid-admin',
    memberUids: ALL_MEMBER_UIDS,
    direction: 'lower',
    actual: 0,
    target: 5,
    createdOrigin: 'direct_entry',
    sourceType: 'direct_entry',
    sourceLabel: 'Monthly entry',
    sourceUpdated: '2029-01-15',
    monthRevision: 1,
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
    const members = [
      { uid: 'uid-admin', safeqmsRole: 'Administratör', assignedUnitIds: ['unit-site-alpha-prod', 'unit-site-beta-prod'] },
      { uid: 'uid-alpha-prod-dir', safeqmsRole: 'Department director', assignedUnitIds: ['unit-site-alpha-prod'] },
      { uid: 'uid-beta-prod-dir', safeqmsRole: 'Department director', assignedUnitIds: ['unit-site-beta-prod'] },
      { uid: 'uid-auditor', safeqmsRole: 'Auditor', assignedUnitIds: ['unit-site-alpha-prod'] },
      { uid: 'uid-revoked', safeqmsRole: 'Administratör', assignedUnitIds: ['unit-site-alpha-prod'], revoked: true },
    ];
    for (const m of members) {
      await setDoc(doc(adminDb, 'workspaces', WS_A, 'members', m.uid), {
        workspaceId: WS_A,
        ownerUid: 'uid-admin',
        memberUids: ALL_MEMBER_UIDS,
        ...m,
      });
    }
    await setDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-ALPHA-PROD'), {
      id: 'K-ALPHA-PROD',
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids: ALL_MEMBER_UIDS,
      direction: 'lower',
      values: ['DIRTY', 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      targets: [10, 'BAD', 10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
      ownerUnitId: 'unit-site-alpha-prod',
      isSharedAcrossScopes: false,
    });
    await setDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-MISSING-SHARED'), {
      id: 'K-MISSING-SHARED',
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids: ALL_MEMBER_UIDS,
      direction: 'lower',
      values: [7, 8],
      targets: [5, 5],
      ownerUnitId: 'unit-site-alpha-prod',
    });
    await setDoc(doc(adminDb, 'workspaces', WS_A, 'kpis', 'K-VALUES-ONLY'), {
      id: 'K-VALUES-ONLY',
      workspaceId: WS_A,
      ownerUid: 'uid-admin',
      memberUids: ALL_MEMBER_UIDS,
      direction: 'lower',
      values: [0, 5],
      ownerUnitId: 'unit-site-alpha-prod',
      isSharedAcrossScopes: false,
    });
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

test('EMU-MON-01: Unit-ID RBAC, fail-closed missing flag, revoked admin denied, 0 !== null', async () => {
  await assertSucceeds(setDoc(monthRef(dbFor('uid-alpha-prod-dir'), WS_A, 'K-ALPHA-PROD', '2029', 0), makeMonthPayload(0)));
  await assertFails(setDoc(monthRef(dbFor('uid-beta-prod-dir'), WS_A, 'K-ALPHA-PROD', '2029', 1), makeMonthPayload(1, { updatedByUid: 'uid-beta-prod-dir' })));
  await assertFails(setDoc(monthRef(dbFor('uid-alpha-prod-dir'), WS_A, 'K-MISSING-SHARED', '2029', 0), makeMonthPayload(0, { kpiId: 'K-MISSING-SHARED' })));
  await assertFails(setDoc(monthRef(dbFor('uid-revoked'), WS_A, 'K-ALPHA-PROD', '2029', 2), makeMonthPayload(2, { updatedByUid: 'uid-revoked' })));
  await assertFails(getDoc(monthRef(dbFor('uid-beta-prod-dir'), WS_A, 'K-ALPHA-PROD', '2029', 0)));
  await assertFails(getDoc(monthRef(dbFor('uid-revoked'), WS_A, 'K-ALPHA-PROD', '2029', 0)));
  await assertSucceeds(getDoc(monthRef(dbFor('uid-auditor'), WS_A, 'K-ALPHA-PROD', '2029', 0)));
  await assertFails(setDoc(monthRef(dbFor('uid-auditor'), WS_A, 'K-ALPHA-PROD', '2029', 3), makeMonthPayload(3, { updatedByUid: 'uid-auditor' })));
  await assertFails(deleteDoc(monthRef(dbFor('uid-admin'), WS_A, 'K-ALPHA-PROD', '2029', 0)));
});

test('EMU-MON-02: Full 12-month legacy copy with dirty non-numeric legacy slots + forged rejection + immutable provenance', async () => {
  const adminDb = dbFor('uid-admin');
  const alphaDb = dbFor('uid-alpha-prod-dir');

  // Forged copy keeping 'DIRTY' instead of normalizing to null -> DENIED
  await assertFails(
    setDoc(monthRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027', 0), {
      ...makeMonthPayload(0, {
        year: '2027',
        actual: 'DIRTY',
        target: 10,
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

  // Full 12-month atomic legacy copy batch (dirty strings normalized to null) -> SUCCEEDS well below 1000 exprs!
  const batch = writeBatch(adminDb);
  const normVals = [null, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const normTgts = [10, null, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10];
  for (let i = 0; i < 12; i++) {
    batch.set(monthRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027', i), {
      ...makeMonthPayload(i, {
        year: '2027',
        actual: normVals[i],
        target: normTgts[i],
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-admin',
      }),
      legacyCopyProvenance: {
        copiedFromLegacyKpiId: 'K-ALPHA-PROD',
        confirmedByUid: 'uid-admin',
        confirmedAt: serverTimestamp(),
      },
    });
  }
  await assertSucceeds(batch.commit());

  // User B updates month 0 (actual: null -> 9) while immutable legacyCopyProvenance stays owned by User A
  await assertSucceeds(
    updateDoc(monthRef(alphaDb, WS_A, 'K-ALPHA-PROD', '2027', 0), {
      actual: 9,
      sourceType: 'direct_entry',
      sourceLabel: 'Updated by alpha dir',
      sourceUpdated: '2027-04-05',
      monthRevision: 2,
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-alpha-prod-dir',
    })
  );

  // Tampering with legacyCopyProvenance -> DENIED
  await assertFails(
    updateDoc(monthRef(alphaDb, WS_A, 'K-ALPHA-PROD', '2027', 1), {
      actual: 99,
      monthRevision: 2,
      legacyCopyProvenance: {
        copiedFromLegacyKpiId: 'K-ALPHA-PROD',
        confirmedByUid: 'uid-alpha-prod-dir',
        confirmedAt: serverTimestamp(),
      },
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-alpha-prod-dir',
    })
  );
});

test('EMU-MON-03: Full 12-month simultaneous value+target batch update + stale monthRevision rejection + runTransaction', async () => {
  const adminDb = dbFor('uid-admin');
  const alphaDb = dbFor('uid-alpha-prod-dir');

  const initBatch = writeBatch(alphaDb);
  for (let i = 0; i < 12; i++) {
    initBatch.set(monthRef(alphaDb, WS_A, 'K-ALPHA-PROD', '2029', i), makeMonthPayload(i, { actual: i, target: i + 1 }));
  }
  await assertSucceeds(initBatch.commit());

  const updateBatch = writeBatch(adminDb);
  for (let i = 0; i < 12; i++) {
    updateBatch.update(monthRef(adminDb, WS_A, 'K-ALPHA-PROD', '2029', i), {
      actual: i + 10,
      target: i + 20,
      sourceType: 'csv_import',
      sourceLabel: 'Full 12-month CSV',
      sourceUpdated: '2029-12-20',
      monthRevision: 2,
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-admin',
    });
  }
  await assertSucceeds(updateBatch.commit());

  // Stale writer trying monthRevision: 2 instead of 3 -> DENIED
  await assertFails(
    updateDoc(monthRef(alphaDb, WS_A, 'K-ALPHA-PROD', '2029', 0), {
      actual: 99,
      monthRevision: 2,
      updatedAt: serverTimestamp(),
      updatedByUid: 'uid-alpha-prod-dir',
    })
  );

  // Real runTransaction advancing monthRevision 2 -> 3
  await assertSucceeds(
    runTransaction(alphaDb, async (tx) => {
      const ref = monthRef(alphaDb, WS_A, 'K-ALPHA-PROD', '2029', 0);
      const snap = await tx.get(ref);
      const cur = snap.data();
      tx.update(ref, {
        actual: 0,
        monthRevision: cur.monthRevision + 1,
        updatedAt: serverTimestamp(),
        updatedByUid: 'uid-alpha-prod-dir',
      });
    })
  );
  const after = (await getDoc(monthRef(adminDb, WS_A, 'K-ALPHA-PROD', '2029', 0))).data();
  assert.strictEqual(after.actual, 0);
  assert.equal(after.monthRevision, 3);
});

test('EMU-MON-04: Disallowed and incomplete legacy copy attempts rejected (incl. missing targets [] fallback)', async () => {
  const adminDb = dbFor('uid-admin');
  const alphaDb = dbFor('uid-alpha-prod-dir');
  const betaDb = dbFor('uid-beta-prod-dir');
  const auditorDb = dbFor('uid-auditor');
  const revokedDb = dbFor('uid-revoked');

  const validProv = (uid = 'uid-admin', kpiId = 'K-ALPHA-PROD') => ({
    copiedFromLegacyKpiId: kpiId,
    confirmedByUid: uid,
    confirmedAt: serverTimestamp(),
  });

  // 1. Disallowed callers for legacy copy
  await assertFails(
    setDoc(monthRef(betaDb, WS_A, 'K-ALPHA-PROD', '2027', 1), {
      ...makeMonthPayload(1, {
        year: '2027',
        actual: 2,
        target: 10,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-beta-prod-dir',
      }),
      legacyCopyProvenance: validProv('uid-beta-prod-dir'),
    })
  );
  await assertFails(
    setDoc(monthRef(auditorDb, WS_A, 'K-ALPHA-PROD', '2027', 1), {
      ...makeMonthPayload(1, {
        year: '2027',
        actual: 2,
        target: 10,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-auditor',
      }),
      legacyCopyProvenance: validProv('uid-auditor'),
    })
  );
  await assertFails(
    setDoc(monthRef(revokedDb, WS_A, 'K-ALPHA-PROD', '2027', 1), {
      ...makeMonthPayload(1, {
        year: '2027',
        actual: 2,
        target: 10,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-revoked',
      }),
      legacyCopyProvenance: validProv('uid-revoked'),
    })
  );
  // Fail-closed KPI missing isSharedAcrossScopes
  await assertFails(
    setDoc(monthRef(alphaDb, WS_A, 'K-MISSING-SHARED', '2027', 0), {
      ...makeMonthPayload(0, {
        kpiId: 'K-MISSING-SHARED',
        year: '2027',
        actual: 7,
        target: 5,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-alpha-prod-dir',
      }),
      legacyCopyProvenance: validProv('uid-alpha-prod-dir', 'K-MISSING-SHARED'),
    })
  );

  // 2. Incomplete / malformed legacy copy payloads
  // Missing legacyCopyProvenance
  await assertFails(
    setDoc(monthRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027', 1), {
      ...makeMonthPayload(1, {
        year: '2027',
        actual: 2,
        target: 10,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-admin',
      }),
    })
  );
  // Incomplete legacyCopyProvenance (missing confirmedByUid)
  await assertFails(
    setDoc(monthRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027', 1), {
      ...makeMonthPayload(1, {
        year: '2027',
        actual: 2,
        target: 10,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-admin',
      }),
      legacyCopyProvenance: {
        copiedFromLegacyKpiId: 'K-ALPHA-PROD',
        confirmedAt: serverTimestamp(),
      },
    })
  );
  // Wrong copiedFromLegacyKpiId
  await assertFails(
    setDoc(monthRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027', 1), {
      ...makeMonthPayload(1, {
        year: '2027',
        actual: 2,
        target: 10,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-admin',
      }),
      legacyCopyProvenance: validProv('uid-admin', 'K-OTHER'),
    })
  );
  // Spoofed confirmer UID (admin claiming alpha-dir confirmed)
  await assertFails(
    setDoc(monthRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027', 1), {
      ...makeMonthPayload(1, {
        year: '2027',
        actual: 2,
        target: 10,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-admin',
      }),
      legacyCopyProvenance: validProv('uid-alpha-prod-dir'),
    })
  );
  // Mismatched createdOrigin vs sourceType
  await assertFails(
    setDoc(monthRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027', 1), {
      ...makeMonthPayload(1, {
        year: '2027',
        actual: 2,
        target: 10,
        createdOrigin: 'direct_entry',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-admin',
      }),
      legacyCopyProvenance: validProv('uid-admin'),
    })
  );
  // Numeric value tampered (99 instead of legacy 2)
  await assertFails(
    setDoc(monthRef(adminDb, WS_A, 'K-ALPHA-PROD', '2027', 1), {
      ...makeMonthPayload(1, {
        year: '2027',
        actual: 99,
        target: 10,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-admin',
      }),
      legacyCopyProvenance: validProv('uid-admin'),
    })
  );
  // Legacy KPI missing `targets` field (exercises `: []` fallback)
  // Forging target: 10 instead of null -> DENIED
  await assertFails(
    setDoc(monthRef(alphaDb, WS_A, 'K-VALUES-ONLY', '2027', 0), {
      ...makeMonthPayload(0, {
        kpiId: 'K-VALUES-ONLY',
        year: '2027',
        actual: 0,
        target: 10,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-alpha-prod-dir',
      }),
      legacyCopyProvenance: validProv('uid-alpha-prod-dir', 'K-VALUES-ONLY'),
    })
  );
  // Preserving actual: 0 (0 !== null) and target: null via `: []` fallback -> SUCCEEDS
  await assertSucceeds(
    setDoc(monthRef(alphaDb, WS_A, 'K-VALUES-ONLY', '2027', 0), {
      ...makeMonthPayload(0, {
        kpiId: 'K-VALUES-ONLY',
        year: '2027',
        actual: 0,
        target: null,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-alpha-prod-dir',
      }),
      legacyCopyProvenance: validProv('uid-alpha-prod-dir', 'K-VALUES-ONLY'),
    })
  );
  // Empty slot copy (both actual & target null out of bounds) -> DENIED
  await assertFails(
    setDoc(monthRef(alphaDb, WS_A, 'K-VALUES-ONLY', '2027', 5), {
      ...makeMonthPayload(5, {
        kpiId: 'K-VALUES-ONLY',
        year: '2027',
        actual: null,
        target: null,
        createdOrigin: 'human_confirmed_legacy_copy',
        sourceType: 'human_confirmed_legacy_copy',
        updatedByUid: 'uid-alpha-prod-dir',
      }),
      legacyCopyProvenance: validProv('uid-alpha-prod-dir', 'K-VALUES-ONLY'),
    })
  );
});

test('EMU-MON-05: Reading entire 12-month series allowed for authorized readers and denied for unauthorized callers', async () => {
  const adminDb = dbFor('uid-admin');
  const alphaDb = dbFor('uid-alpha-prod-dir');
  const betaDb = dbFor('uid-beta-prod-dir');
  const auditorDb = dbFor('uid-auditor');
  const revokedDb = dbFor('uid-revoked');
  const unverifiedDb = dbFor('uid-alpha-prod-dir', false);
  const unauthDb = testEnv.unauthenticatedContext().firestore();

  const batch = writeBatch(adminDb);
  for (let i = 0; i < 12; i++) {
    batch.set(monthRef(adminDb, WS_A, 'K-ALPHA-PROD', '2028', i), makeMonthPayload(i, {
      year: '2028',
      actual: i === 0 ? 0 : i,
      target: i === 1 ? null : 10,
      updatedByUid: 'uid-admin',
    }));
  }
  await assertSucceeds(batch.commit());

  const monthsCol = (db) => collection(db, 'workspaces', WS_A, 'kpis', 'K-ALPHA-PROD', 'series', '2028', 'months');

  // Authorized full-series reads succeed with all 12 months and preserve 0 !== null
  for (const db of [adminDb, alphaDb, auditorDb]) {
    const snap = await assertSucceeds(getDocs(monthsCol(db)));
    assert.equal(snap.size, 12);
    const byKey = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
    assert.strictEqual(byKey['01'].actual, 0);
    assert.strictEqual(byKey['02'].target, null);
    assert.strictEqual(byKey['12'].actual, 11);
  }

  // Unauthorized full-series reads denied
  await assertFails(getDocs(monthsCol(betaDb)));
  await assertFails(getDocs(monthsCol(revokedDb)));
  await assertFails(getDocs(monthsCol(unverifiedDb)));
  await assertFails(getDocs(monthsCol(unauthDb)));
});
