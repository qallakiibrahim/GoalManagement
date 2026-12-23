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
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  EMULATOR_PROJECT_ID,
  SYNTH_GOALS,
  SYNTH_KPI_DEFINITIONS,
  SYNTH_KPI_SERIES,
  SYNTH_MEMBERS,
  SYNTH_ORG_UNITS,
  SYNTH_PULSE_CARDS,
  SYNTH_TASKS,
  SYNTH_WORKSPACE_ID,
  summarizeOrgGoalsWithoutDoubleCounting,
} from './syntheticFixtures.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RULES_PATH = path.join(__dirname, 'firestore.hierarchy.rules');

// Safety guard: NEVER connect to any live Firebase project!
assert.ok(
  EMULATOR_PROJECT_ID.startsWith('demo-'),
  'Emulator tests MUST strictly use an offline demo-* project ID.'
);

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1';
const EMULATOR_PORT = Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8088);

let testEnv;

function dbFor(uid) {
  return testEnv.authenticatedContext(uid, { email_verified: true }).firestore();
}

function wsDoc(db, subcollection, id) {
  return doc(db, 'workspaces', SYNTH_WORKSPACE_ID, subcollection, id);
}

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: EMULATOR_PROJECT_ID,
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
    await setDoc(doc(adminDb, 'workspaces', SYNTH_WORKSPACE_ID), {
      id: SYNTH_WORKSPACE_ID,
      name: 'Synthetic Isolation Workspace',
    });
    for (const u of SYNTH_ORG_UNITS) {
      await setDoc(wsDoc(adminDb, 'orgUnits', u.id), u);
    }
    for (const m of SYNTH_MEMBERS) {
      await setDoc(wsDoc(adminDb, 'members', m.uid), m);
    }
    for (const g of SYNTH_GOALS) {
      await setDoc(wsDoc(adminDb, 'goals', g.id), g);
    }
    for (const tk of SYNTH_TASKS) {
      await setDoc(wsDoc(adminDb, 'tasks', tk.id), tk);
    }
    for (const pc of SYNTH_PULSE_CARDS) {
      await setDoc(wsDoc(adminDb, 'pulseCards', pc.id), pc);
    }
    for (const def of SYNTH_KPI_DEFINITIONS) {
      await setDoc(wsDoc(adminDb, 'kpiDefinitions', def.id), def);
    }
    for (const ser of SYNTH_KPI_SERIES) {
      await setDoc(wsDoc(adminDb, 'kpiSeries', ser.id), ser);
    }
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

test('1. Same department name (Produktion) on Uppsala & Falkenberg: strict cross-site read/write isolation', async () => {
  const uppBasic = dbFor('uid_upp_basic');
  const uppDir = dbFor('uid_upp_dir');

  // Uppsala Produktion Basic user reads own approved goal & ancestor context, NOT Falkenberg Produktion
  await assertSucceeds(getDoc(wsDoc(uppBasic, 'goals', 'G_UPP_PROD_APP')));
  await assertSucceeds(getDoc(wsDoc(uppBasic, 'goals', 'G_UPP_SITE')));
  await assertSucceeds(getDoc(wsDoc(uppBasic, 'goals', 'G_ORG_01')));
  await assertFails(getDoc(wsDoc(uppBasic, 'goals', 'G_UPP_PROD_DRAFT'))); // Draft hidden for Basic user
  await assertFails(getDoc(wsDoc(uppBasic, 'goals', 'G_FAL_PROD_PRIV'))); // Same dept name on Falkenberg DENIED
  await assertFails(getDoc(wsDoc(uppBasic, 'goals', 'G_FAL_SITE')));
  await assertFails(getDoc(wsDoc(uppBasic, 'goals', 'G_UPP_MAINT')));
  await assertFails(getDoc(wsDoc(uppBasic, 'tasks', 'T_FAL_PRIV')));
  await assertFails(getDoc(wsDoc(uppBasic, 'pulseCards', 'PC_FAL_01')));

  // Uppsala Department director reads/writes Uppsala Produktion, DENIED on Falkenberg Produktion
  await assertSucceeds(getDoc(wsDoc(uppDir, 'goals', 'G_UPP_PROD_DRAFT')));
  await assertSucceeds(updateDoc(wsDoc(uppDir, 'goals', 'G_UPP_PROD_DRAFT'), { title: 'Uppdaterat utkast Uppsala' }));
  await assertFails(getDoc(wsDoc(uppDir, 'goals', 'G_FAL_PROD_PRIV')));
  await assertFails(updateDoc(wsDoc(uppDir, 'goals', 'G_FAL_PROD_PRIV'), { title: 'Obehörig ändring Falkenberg' }));
  await assertFails(updateDoc(wsDoc(uppDir, 'goals', 'G_UPP_PROD_DRAFT'), { approval: 'Approved' })); // Director cannot self-approve

  // Unauthorized list queries remain strictly DENIED
  await assertFails(getDocs(collection(uppBasic, 'workspaces', SYNTH_WORKSPACE_ID, 'goals')));
  await assertFails(getDocs(collection(uppDir, 'workspaces', SYNTH_WORKSPACE_ID, 'goals')));
  await assertFails(
    getDocs(
      query(
        collection(uppBasic, 'workspaces', SYNTH_WORKSPACE_ID, 'pulseCards'),
        where('unitId', '==', 'dept_falkenberg_prod')
      )
    )
  );
  await assertFails(
    getDocs(
      query(
        collection(uppDir, 'workspaces', SYNTH_WORKSPACE_ID, 'pulseCards'),
        where('unitId', 'in', ['dept_uppsala_prod', 'dept_falkenberg_prod'])
      )
    )
  );
});

test('2. Multi-unit assignment (both Uppsala & Falkenberg Produktion) reads both, blocked from unassigned Maintenance', async () => {
  const bothBasic = dbFor('uid_both_basic');

  await assertSucceeds(getDoc(wsDoc(bothBasic, 'goals', 'G_UPP_PROD_APP')));
  await assertSucceeds(getDoc(wsDoc(bothBasic, 'goals', 'G_FAL_PROD_PRIV')));
  await assertSucceeds(getDoc(wsDoc(bothBasic, 'pulseCards', 'PC_UPP_01')));
  await assertSucceeds(getDoc(wsDoc(bothBasic, 'pulseCards', 'PC_FAL_01')));

  // Unassigned departments on both sites remain strictly DENIED
  await assertFails(getDoc(wsDoc(bothBasic, 'goals', 'G_UPP_MAINT')));
  await assertFails(getDoc(wsDoc(bothBasic, 'goals', 'G_FAL_MAINT')));

  // List query scoped to assigned unit IDs succeeds with exact matching docs
  const snap = await assertSucceeds(
    getDocs(
      query(
        collection(bothBasic, 'workspaces', SYNTH_WORKSPACE_ID, 'pulseCards'),
        where('unitId', 'in', ['dept_uppsala_prod', 'dept_falkenberg_prod'])
      )
    )
  );
  assert.equal(snap.size, 2);

  // Unauthorized list queries for multi-unit Basic user remain strictly DENIED
  await assertFails(getDocs(collection(bothBasic, 'workspaces', SYNTH_WORKSPACE_ID, 'pulseCards')));
  await assertFails(
    getDocs(
      query(
        collection(bothBasic, 'workspaces', SYNTH_WORKSPACE_ID, 'pulseCards'),
        where('unitId', 'in', ['dept_uppsala_prod', 'dept_falkenberg_maint'])
      )
    )
  );
  await assertFails(
    getDocs(
      query(
        collection(bothBasic, 'workspaces', SYNTH_WORKSPACE_ID, 'goals'),
        where('unitId', 'in', ['dept_uppsala_prod', 'dept_falkenberg_prod'])
      )
    )
  ); // Missing approval == 'Approved' filter would expose Draft goals
});

test('3. Zero assignment grants ZERO access (never falls back to Organization access)', async () => {
  for (const uid of ['uid_none_basic', 'uid_none_dir', 'uid_none_auditor']) {
    const db = dbFor(uid);
    await assertFails(getDoc(wsDoc(db, 'goals', 'G_ORG_01')));
    await assertFails(getDoc(wsDoc(db, 'goals', 'G_UPP_PROD_APP')));
    await assertFails(getDoc(wsDoc(db, 'goals', 'G_FAL_PROD_PRIV')));
    await assertFails(getDoc(wsDoc(db, 'tasks', 'T_UPP_OWN')));
    await assertFails(getDoc(wsDoc(db, 'pulseCards', 'PC_UPP_01')));
    await assertFails(getDoc(wsDoc(db, 'kpiDefinitions', 'kdef_oee')));
    await assertFails(getDoc(wsDoc(db, 'kpiSeries', 'kser_oee_koncern_2027')));
    await assertFails(getDocs(collection(db, 'workspaces', SYNTH_WORKSPACE_ID, 'goals')));
    await assertFails(
      getDocs(
        query(
          collection(db, 'workspaces', SYNTH_WORKSPACE_ID, 'pulseCards'),
          where('unitId', '==', 'dept_uppsala_prod')
        )
      )
    );
    await assertFails(getDocs(collection(db, 'workspaces', SYNTH_WORKSPACE_ID, 'kpiDefinitions')));
  }
});

test('4. Basic user can ONLY mark own task as Done within assigned unit (cannot edit colleague task or other fields)', async () => {
  const uppBasic = dbFor('uid_upp_basic');
  const bothBasic = dbFor('uid_both_basic');

  // Allowed: mark own task in assigned unit as Done (status + updatedAt only)
  await assertSucceeds(updateDoc(wsDoc(uppBasic, 'tasks', 'T_UPP_OWN'), { status: 'Done', updatedAt: '2027-02-02' }));

  // Denied: changing title/assigneeUid on own task
  await assertFails(updateDoc(wsDoc(uppBasic, 'tasks', 'T_UPP_OWN'), { title: 'Ändrad titel', updatedAt: '2027-02-02' }));

  // Denied: marking colleague's task in same unit
  await assertFails(updateDoc(wsDoc(uppBasic, 'tasks', 'T_UPP_OTHER'), { status: 'Done', updatedAt: '2027-02-02' }));

  // Denied: marking task on Falkenberg (not assigned)
  await assertFails(updateDoc(wsDoc(uppBasic, 'tasks', 'T_FAL_PRIV'), { status: 'Done', updatedAt: '2027-02-02' }));

  // Denied: Basic user cannot create tasks or update goals
  await assertFails(
    setDoc(wsDoc(uppBasic, 'tasks', 'T_NEW_DENIED'), {
      id: 'T_NEW_DENIED',
      workspaceId: SYNTH_WORKSPACE_ID,
      unitId: 'dept_uppsala_prod',
      assigneeUid: 'uid_upp_basic',
      title: 'Ny uppgift',
      status: 'Open',
    })
  );
  await assertFails(updateDoc(wsDoc(uppBasic, 'goals', 'G_UPP_PROD_APP'), { title: 'Får ej ändras' }));

  // Multi-site Basic user can mark own Falkenberg task Done, NOT Uppsala colleague task
  await assertSucceeds(updateDoc(wsDoc(bothBasic, 'tasks', 'T_FAL_BOTH'), { status: 'Done', updatedAt: '2027-02-02' }));
  await assertFails(updateDoc(wsDoc(bothBasic, 'tasks', 'T_UPP_OWN'), { status: 'Done', updatedAt: '2027-02-02' }));
});

test('5. Auditor has strict read-only access within assigned unit and ZERO write permissions', async () => {
  const aud = dbFor('uid_upp_auditor');

  // Reads assigned unit (including Draft) + parent context
  await assertSucceeds(getDoc(wsDoc(aud, 'goals', 'G_UPP_PROD_DRAFT')));
  await assertSucceeds(getDoc(wsDoc(aud, 'goals', 'G_ORG_01')));
  await assertSucceeds(getDoc(wsDoc(aud, 'tasks', 'T_UPP_OWN')));

  // Cannot read Falkenberg private goal or Falkenberg pulse card (get & list)
  await assertFails(getDoc(wsDoc(aud, 'goals', 'G_FAL_PROD_PRIV')));
  await assertFails(getDoc(wsDoc(aud, 'pulseCards', 'PC_FAL_01')));
  await assertFails(getDocs(collection(aud, 'workspaces', SYNTH_WORKSPACE_ID, 'goals')));
  await assertFails(
    getDocs(
      query(
        collection(aud, 'workspaces', SYNTH_WORKSPACE_ID, 'pulseCards'),
        where('unitId', '==', 'dept_falkenberg_prod')
      )
    )
  );

  // Strictly read-only: ALL writes DENIED
  await assertFails(updateDoc(wsDoc(aud, 'tasks', 'T_UPP_OWN'), { status: 'Done', updatedAt: '2027-02-02' }));
  await assertFails(updateDoc(wsDoc(aud, 'goals', 'G_UPP_PROD_DRAFT'), { title: 'Nej' }));
  await assertFails(updateDoc(wsDoc(aud, 'pulseCards', 'PC_UPP_01'), { status: 'Done' }));
  await assertFails(updateDoc(wsDoc(aud, 'kpiSeries', 'kser_oee_uppsala_prod_2027'), { values: [70, 72] }));
});

test('6. Shared KPI definition with separate per-unit targets & actuals (no overwrite across sites)', async () => {
  const uppDir = dbFor('uid_upp_dir');
  const uppBasic = dbFor('uid_upp_basic');
  const ceo = dbFor('uid_ceo');

  // Both Uppsala director and Basic user can read shared KPI definition
  await assertSucceeds(getDoc(wsDoc(uppDir, 'kpiDefinitions', 'kdef_oee')));
  await assertSucceeds(getDoc(wsDoc(uppBasic, 'kpiDefinitions', 'kdef_oee')));

  // Director CANNOT overwrite shared KPI definition (org-wide roles only)
  await assertFails(updateDoc(wsDoc(uppDir, 'kpiDefinitions', 'kdef_oee'), { name: 'Omdöpt av avdelning' }));

  // Director CAN update Uppsala Production's own KPI series, DENIED on Falkenberg's & Koncern's series
  const updatedUppsalaValues = [69, 71, 73, null, null, null, null, null, null, null, null, null];
  await assertSucceeds(updateDoc(wsDoc(uppDir, 'kpiSeries', 'kser_oee_uppsala_prod_2027'), { values: updatedUppsalaValues }));
  await assertFails(updateDoc(wsDoc(uppDir, 'kpiSeries', 'kser_oee_falkenberg_prod_2027'), { values: updatedUppsalaValues }));
  await assertFails(updateDoc(wsDoc(uppDir, 'kpiSeries', 'kser_oee_koncern_2027'), { values: updatedUppsalaValues }));
  await assertFails(updateDoc(wsDoc(uppBasic, 'kpiSeries', 'kser_oee_uppsala_prod_2027'), { values: updatedUppsalaValues }));

  // Verify Falkenberg's series & targets remain completely untouched
  const falSnap = await assertSucceeds(getDoc(wsDoc(ceo, 'kpiSeries', 'kser_oee_falkenberg_prod_2027')));
  const uppSnap = await assertSucceeds(getDoc(wsDoc(ceo, 'kpiSeries', 'kser_oee_uppsala_prod_2027')));
  assert.deepEqual(falSnap.data().values.slice(0, 3), [75, 76, null]);
  assert.equal(falSnap.data().targets[11], 74);
  assert.deepEqual(uppSnap.data().values.slice(0, 3), [69, 71, 73]);
  assert.equal(uppSnap.data().targets[11], 75);
});

test('7. Executive / VD org-wide read counts every goal ONCE without double-counting across sites', async () => {
  const ceo = dbFor('uid_ceo');
  const qms = dbFor('uid_qms');
  const admin = dbFor('uid_admin');

  // Leadership roles can read all goals and approve Draft goals; Admin can manage orgUnits
  const allSnap = await assertSucceeds(getDocs(collection(ceo, 'workspaces', SYNTH_WORKSPACE_ID, 'goals')));
  const goalsFromDb = allSnap.docs.map((d) => d.data());
  const summary = summarizeOrgGoalsWithoutDoubleCounting(SYNTH_ORG_UNITS, goalsFromDb);

  assert.equal(summary.orgDirectCount, 2);
  assert.equal(summary.totalUniqueGoals, 9);
  const uppRow = summary.sites.find((s) => s.siteId === 'site_uppsala');
  const falRow = summary.sites.find((s) => s.siteId === 'site_falkenberg');
  assert.equal(uppRow.siteOwnTotal, 4);
  assert.equal(uppRow.sharedOrgContextCount, 2);
  assert.equal(falRow.siteOwnTotal, 3);
  assert.equal(falRow.sharedOrgContextCount, 2);
  assert.equal(summary.orgDirectCount + uppRow.siteOwnTotal + falRow.siteOwnTotal, summary.totalUniqueGoals);

  // QMS auditor can approve goal; Admin can update orgUnit label
  await assertSucceeds(updateDoc(wsDoc(qms, 'goals', 'G_UPP_PROD_DRAFT'), { approval: 'Approved' }));
  await assertSucceeds(updateDoc(wsDoc(admin, 'orgUnits', 'dept_falkenberg_prod'), { name: 'Produktion (Syd)' }));
});

test('8. Phase 9 draft rules: Catchball revision guard, approval separation-of-duties & terminal lock, append-only activities', async () => {
  const uppDir = dbFor('uid_upp_dir');
  const ceo = dbFor('uid_ceo');
  const aud = dbFor('uid_upp_auditor');

  // Seed isolated Phase 9 docs
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const adminDb = ctx.firestore();
    await setDoc(wsDoc(adminDb, 'initiatives', 'I_UPP_01'), {
      id: 'I_UPP_01',
      workspaceId: SYNTH_WORKSPACE_ID,
      unitId: 'dept_uppsala_prod',
      title: 'SMED Line 3',
      isPrivate: false,
    });
    await setDoc(wsDoc(adminDb, 'catchballs', 'CB_UPP_01'), {
      id: 'CB_UPP_01',
      workspaceId: SYNTH_WORKSPACE_ID,
      goal: 'G_UPP_PROD_APP',
      originUnitId: 'dept_uppsala_prod',
      recipientUnitId: 'org_koncern',
      status: 'Awaiting director',
      revision: 1,
    });
    await setDoc(wsDoc(adminDb, 'approvals', 'AP_UPP_01'), {
      id: 'AP_UPP_01',
      workspaceId: SYNTH_WORKSPACE_ID,
      goal: 'G_UPP_PROD_APP',
      unitId: 'dept_uppsala_prod',
      requesterUid: 'uid_upp_dir',
      status: 'Pending',
      expectedRevision: 1,
      currentSnapshot: { target: 75, unit: '%' },
      proposedSnapshot: { target: 77, unit: '%' },
    });
    await setDoc(wsDoc(adminDb, 'activities', 'ACT_UPP_01'), {
      id: 'ACT_UPP_01',
      workspaceId: SYNTH_WORKSPACE_ID,
      unitId: 'dept_uppsala_prod',
      kind: 'history',
      payload: { text: 'Immutable audit entry' },
    });
  });

  // Initiatives: Uppsala director allowed, Auditor read-only
  await assertSucceeds(updateDoc(wsDoc(uppDir, 'initiatives', 'I_UPP_01'), { title: 'SMED Line 3 Rev B' }));
  await assertFails(updateDoc(wsDoc(aud, 'initiatives', 'I_UPP_01'), { title: 'Auditor denied' }));

  // Catchball: optimistic revision must increment by +1; stale/same revision denied; director cannot mark Approved
  await assertFails(updateDoc(wsDoc(uppDir, 'catchballs', 'CB_UPP_01'), { status: 'Aligned', revision: 1 }));
  await assertFails(updateDoc(wsDoc(uppDir, 'catchballs', 'CB_UPP_01'), { status: 'Approved', revision: 2 }));
  await assertSucceeds(updateDoc(wsDoc(uppDir, 'catchballs', 'CB_UPP_01'), { status: 'Pending approval', revision: 2 }));

  // Approvals: director CANNOT self-approve, CEO CANNOT mutate proposedSnapshot, CEO CAN formally approve
  await assertFails(updateDoc(wsDoc(uppDir, 'approvals', 'AP_UPP_01'), { status: 'Approved' }));
  await assertFails(updateDoc(wsDoc(ceo, 'approvals', 'AP_UPP_01'), { status: 'Approved', proposedSnapshot: { target: 99, unit: '%' } }));
  await assertSucceeds(updateDoc(wsDoc(ceo, 'approvals', 'AP_UPP_01'), { status: 'Approved' }));
  // Terminal lock: decided approval can never be reopened
  await assertFails(updateDoc(wsDoc(ceo, 'approvals', 'AP_UPP_01'), { status: 'Pending' }));

  // Activities: strictly append-only (no update ever)
  await assertSucceeds(setDoc(wsDoc(uppDir, 'activities', 'ACT_UPP_02'), {
    id: 'ACT_UPP_02',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'dept_uppsala_prod',
    kind: 'kpiCorrection',
    payload: { text: 'New audit entry' },
  }));
  await assertFails(updateDoc(wsDoc(ceo, 'activities', 'ACT_UPP_01'), { payload: { text: 'Tampered' } }));
});
