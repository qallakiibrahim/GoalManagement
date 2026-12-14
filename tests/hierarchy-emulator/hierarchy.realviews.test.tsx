// End-to-End Integration Test of the REAL BasicWorkPage and REAL GoalsKpisHubPage
// wired via WorkspaceDataProvider to the local loopback Firestore Emulator (demo-safeqms-hierarchy).
// Uses separate authenticated synthetic identities and real firestore.hierarchy.rules.
// NEVER imports src/lib/firebase.ts or connects to the workspace's live Firebase project.

import { dom } from './setupJsdom.mjs';
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { getApps } from 'firebase/app';
import {
  assertFails,
  initializeTestEnvironment,
  RulesTestEnvironment,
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
} from './syntheticFixtures.mjs';
import { BasicWorkPage } from '../../src/components/pages/BasicWorkPage';
import { GoalsKpisHubPage } from '../../src/components/pages/GoalsKpisHubPage';
import {
  isHierarchyDevTestModeAllowed,
  isOfflineDemoHierarchyActive,
} from '../../src/domain/hierarchyDevFlag';
import { EmulatorWorkspaceBridge } from '../hierarchy-preview/EmulatorWorkspaceBridge';
import {
  FirestoreSdkOps,
  assertOfflineEmulatorConfig,
  completeOwnTaskInEmulator,
  saveUnitKpiActualInEmulator,
} from '../hierarchy-preview/emulatorDataClient';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RULES_PATH = path.join(__dirname, 'firestore.hierarchy.rules');

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1';
const EMULATOR_PORT = Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8088);

assertOfflineEmulatorConfig(EMULATOR_PROJECT_ID, EMULATOR_HOST);

const FIRESTORE_OPS: FirestoreSdkOps = {
  collection,
  doc,
  query,
  where,
  getDoc,
  getDocs,
  updateDoc,
};

let testEnv: RulesTestEnvironment;

async function waitForSelector(selector: string, timeoutMs = 4000): Promise<HTMLElement> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = document.querySelector(selector) as HTMLElement | null;
    if (el) return el;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(
    `Timed out waiting for selector "${selector}". Rendered text:\n${(document.body.textContent || '').slice(0, 1200)}`
  );
}

async function waitForCondition(predicate: () => boolean, label: string, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(
    `Timed out waiting for "${label}". Rendered text:\n${(document.body.textContent || '').slice(0, 1200)}`
  );
}

function setReactInputValue(input: HTMLInputElement, value: string): void {
  const prevValue = input.value;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  if (!setter) throw new Error('HTMLInputElement value setter missing');
  setter.call(input, value);
  const tracker = (input as any)._valueTracker;
  if (tracker) tracker.setValue(prevValue);
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

function wsDoc(db: any, subcollection: string, id: string) {
  return doc(db, 'workspaces', SYNTH_WORKSPACE_ID, subcollection, id);
}

async function mountRealPage(params: {
  uid: string;
  page: 'BasicWorkPage' | 'GoalsKpisHubPage';
  onNavigate?: (route: string, id?: string) => void;
}): Promise<{ db: any; unmount: () => Promise<void> }> {
  const { uid, page, onNavigate } = params;
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const db = testEnv.authenticatedContext(uid, { email_verified: true }).firestore();
  let root: Root | null = null;

  const pageEl =
    page === 'BasicWorkPage'
      ? React.createElement(BasicWorkPage)
      : React.createElement(GoalsKpisHubPage);

  await act(async () => {
    root = createRoot(container);
    root.render(
      React.createElement(
        EmulatorWorkspaceBridge,
        {
          db,
          ops: FIRESTORE_OPS,
          workspaceId: SYNTH_WORKSPACE_ID,
          uid,
          projectId: EMULATOR_PROJECT_ID,
          host: EMULATOR_HOST,
          onNavigate,
        },
        pageEl
      )
    );
  });

  await waitForSelector('[data-testid="bridge-ready"]');

  return {
    db,
    unmount: async () => {
      if (root) {
        await act(async () => {
          root!.unmount();
        });
      }
      container.innerHTML = '';
    },
  };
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
    for (const u of SYNTH_ORG_UNITS) await setDoc(wsDoc(adminDb, 'orgUnits', u.id), u);
    for (const m of SYNTH_MEMBERS) await setDoc(wsDoc(adminDb, 'members', m.uid), m);
    for (const g of SYNTH_GOALS) await setDoc(wsDoc(adminDb, 'goals', g.id), g);
    for (const tk of SYNTH_TASKS) await setDoc(wsDoc(adminDb, 'tasks', tk.id), tk);
    for (const pc of SYNTH_PULSE_CARDS) await setDoc(wsDoc(adminDb, 'pulseCards', pc.id), pc);
    for (const def of SYNTH_KPI_DEFINITIONS) await setDoc(wsDoc(adminDb, 'kpiDefinitions', def.id), def);
    for (const ser of SYNTH_KPI_SERIES) await setDoc(wsDoc(adminDb, 'kpiSeries', ser.id), ser);
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
  if (dom) dom.window.close();
});

test('RV-1. Importing real BasicWorkPage & GoalsKpisHubPage never initializes live Firebase, and flag/project guard fails closed', () => {
  // No default live Firebase app may be initialized from importing real pages
  const liveApps = getApps().filter(
    (app) => app.options.projectId && !String(app.options.projectId).startsWith('demo-')
  );
  assert.equal(liveApps.length, 0);

  // Flag is enabled ONLY via SAFEQMS_HIERARCHY_EMULATOR_TEST=1; non-demo project IDs are rejected
  assert.equal(isHierarchyDevTestModeAllowed(), true);
  assert.equal(isOfflineDemoHierarchyActive('demo-safeqms-hierarchy'), true);
  assert.equal(isOfflineDemoHierarchyActive('ai-studio-safeqmsgoalmanag-64442976-521d-41b0-bb6c-b0b9298b1e20'), false);

  // Temporarily clearing flag turns mode OFF immediately
  const prev = process.env.SAFEQMS_HIERARCHY_EMULATOR_TEST;
  delete process.env.SAFEQMS_HIERARCHY_EMULATOR_TEST;
  try {
    assert.equal(isHierarchyDevTestModeAllowed(), false);
    assert.equal(isOfflineDemoHierarchyActive('demo-safeqms-hierarchy'), false);
  } finally {
    process.env.SAFEQMS_HIERARCHY_EMULATOR_TEST = prev;
  }
});

test('RV-2. Real BasicWorkPage (single unit Uppsala Prod): own task completion persists after fresh reload, pulse card opens without status change, cross-site blocked', async () => {
  const navEvents: Array<{ route: string; id?: string }> = [];
  const mounted = await mountRealPage({
    uid: 'uid_upp_basic',
    page: 'BasicWorkPage',
    onNavigate: (route, id) => navEvents.push({ route, id }),
  });

  try {
    await waitForSelector('[data-testid="basic-work-hierarchy-view"]');
    const crumbs = document.querySelector('[data-testid="basic-work-breadcrumbs"]')?.textContent || '';
    assert.equal(crumbs.trim(), 'Koncern › Uppsala › Produktion');

    // Own task has Klarmarkera; colleague task has NO Klarmarkera; only Uppsala pulse card shown
    const completeBtn = await waitForSelector('[data-testid="bw-complete-task-T_UPP_OWN"]');
    assert.ok(document.querySelector('[data-testid="bw-readonly-task-T_UPP_OTHER"]'));
    assert.equal(document.querySelector('[data-testid="bw-complete-task-T_UPP_OTHER"]'), null);
    assert.ok(document.querySelector('[data-testid="bw-open-pulse-PC_UPP_01"]'));
    assert.equal(document.querySelector('[data-testid="bw-pulse-row-PC_FAL_01"]'), null);

    // Direct approved goal separated from parent context goals; Draft & Falkenberg hidden
    assert.ok(document.querySelector('[data-testid="bw-direct-goal-G_UPP_PROD_APP"]'));
    assert.equal(document.querySelector('[data-testid="bw-direct-goal-G_UPP_PROD_DRAFT"]'), null);
    assert.equal(document.querySelector('[data-testid="bw-direct-goal-G_FAL_PROD_PRIV"]'), null);
    assert.ok(document.querySelector('[data-testid="bw-parent-goal-G_UPP_SITE"]'));
    assert.ok(document.querySelector('[data-testid="bw-parent-goal-G_ORG_01"]'));

    // Open pulse card -> opens detail view & navigates without changing status in emulator
    await act(async () => {
      (document.querySelector('[data-testid="bw-open-pulse-PC_UPP_01"]') as HTMLButtonElement).click();
    });
    const detail = await waitForSelector('[data-testid="bw-pulse-detail"]');
    assert.match(detail.textContent || '', /Mikrostopp etikettering Uppsala/);
    assert.ok(navEvents.some((e) => e.route === 'daily' && e.id === 'PC_UPP_01'));

    // Click real Klarmarkera button on own task -> persists to Firestore Emulator
    await act(async () => {
      (completeBtn as HTMLButtonElement).click();
    });
    await waitForCondition(
      () => document.querySelector('[data-testid="bw-task-row-T_UPP_OWN"]') === null,
      'T_UPP_OWN removed from Att göra nu after save & reload'
    );

    // Colleague task write strictly denied by rules
    await assertFails(
      completeOwnTaskInEmulator({
        db: mounted.db,
        ops: FIRESTORE_OPS,
        projectId: EMULATOR_PROJECT_ID,
        host: EMULATOR_HOST,
        workspaceId: SYNTH_WORKSPACE_ID,
        taskId: 'T_UPP_OTHER',
      })
    );
  } finally {
    await mounted.unmount();
  }

  // Full fresh remount from Firestore Emulator verifies persistence & untouched pulse card
  const reloaded = await mountRealPage({ uid: 'uid_upp_basic', page: 'BasicWorkPage' });
  try {
    assert.equal(document.querySelector('[data-testid="bw-task-row-T_UPP_OWN"]'), null);
    const taskSnap = await getDoc(wsDoc(reloaded.db, 'tasks', 'T_UPP_OWN'));
    assert.equal(taskSnap.data()?.status, 'Done');
    const pulseSnap = await getDoc(wsDoc(reloaded.db, 'pulseCards', 'PC_UPP_01'));
    assert.equal(pulseSnap.data()?.status, 'Team action');
  } finally {
    await reloaded.unmount();
  }
});

test('RV-3. Real BasicWorkPage & GoalsKpisHubPage (both Uppsala & Falkenberg Produktion): clear breadcrumbs, separated goals, Falkenberg task persists after reload', async () => {
  const bw = await mountRealPage({ uid: 'uid_both_basic', page: 'BasicWorkPage' });
  try {
    const crumbs = (await waitForSelector('[data-testid="basic-work-breadcrumbs"]')).textContent || '';
    assert.match(crumbs, /Koncern › Uppsala › Produktion/);
    assert.match(crumbs, /Koncern › Falkenberg › Produktion/);

    assert.ok(document.querySelector('[data-testid="bw-pulse-row-PC_UPP_01"]'));
    assert.ok(document.querySelector('[data-testid="bw-pulse-row-PC_FAL_01"]'));
    assert.ok(document.querySelector('[data-testid="bw-direct-goal-G_UPP_PROD_APP"]'));
    assert.ok(document.querySelector('[data-testid="bw-direct-goal-G_FAL_PROD_PRIV"]'));
    assert.equal(document.querySelector('[data-testid="bw-direct-goal-G_UPP_MAINT"]'), null);
    assert.equal(document.querySelector('[data-testid="bw-direct-goal-G_FAL_MAINT"]'), null);

    const completeFalBtn = await waitForSelector('[data-testid="bw-complete-task-T_FAL_BOTH"]');
    await act(async () => {
      (completeFalBtn as HTMLButtonElement).click();
    });
    await waitForCondition(
      () => document.querySelector('[data-testid="bw-task-row-T_FAL_BOTH"]') === null,
      'T_FAL_BOTH completed'
    );
  } finally {
    await bw.unmount();
  }

  // Fresh reload of real BasicWorkPage confirms persistence
  const bwReloaded = await mountRealPage({ uid: 'uid_both_basic', page: 'BasicWorkPage' });
  try {
    assert.equal(document.querySelector('[data-testid="bw-task-row-T_FAL_BOTH"]'), null);
    const snap = await getDoc(wsDoc(bwReloaded.db, 'tasks', 'T_FAL_BOTH'));
    assert.equal(snap.data()?.status, 'Done');
  } finally {
    await bwReloaded.unmount();
  }

  // Real GoalsKpisHubPage for multi-unit Basic user separates direct goals from parent context goals
  const gk = await mountRealPage({ uid: 'uid_both_basic', page: 'GoalsKpisHubPage' });
  try {
    await waitForSelector('[data-testid="gk-basic-hierarchy"]');
    const gkCrumbs = document.querySelector('[data-testid="gk-basic-breadcrumbs"]')?.textContent || '';
    assert.match(gkCrumbs, /Koncern › Uppsala › Produktion/);
    assert.match(gkCrumbs, /Koncern › Falkenberg › Produktion/);
    assert.ok(document.querySelector('[data-testid="gk-basic-direct-G_UPP_PROD_APP"]'));
    assert.ok(document.querySelector('[data-testid="gk-basic-direct-G_FAL_PROD_PRIV"]'));
    assert.ok(document.querySelector('[data-testid="gk-basic-parent-G_ORG_01"]'));
    assert.equal(document.querySelector('[data-testid="gk-basic-direct-G_UPP_MAINT"]'), null);
  } finally {
    await gk.unmount();
  }
});

test('RV-4. Real BasicWorkPage & GoalsKpisHubPage (zero assignment): explicit no-access state and zero Organization fallback', async () => {
  const bw = await mountRealPage({ uid: 'uid_none_basic', page: 'BasicWorkPage' });
  try {
    await waitForSelector('[data-testid="basic-work-zero-assignment"]');
    assert.equal(document.querySelector('[data-testid="basic-work-hierarchy-view"]'), null);
    assert.doesNotMatch(document.body.textContent || '', /Koncernmål OEE 80 %/);
    await assertFails(getDoc(wsDoc(bw.db, 'goals', 'G_ORG_01')));
  } finally {
    await bw.unmount();
  }

  const gk = await mountRealPage({ uid: 'uid_none_basic', page: 'GoalsKpisHubPage' });
  try {
    await waitForSelector('[data-testid="gk-zero-assignment"]');
    assert.doesNotMatch(document.body.textContent || '', /Koncernmål OEE 80 %/);
  } finally {
    await gk.unmount();
  }
});

test('RV-5. Real GoalsKpisHubPage (Department director Uppsala Prod): reports Uppsala KPI actual via UI, Falkenberg KPI stays untouched & denied', async () => {
  const mounted = await mountRealPage({ uid: 'uid_upp_dir', page: 'GoalsKpisHubPage' });
  try {
    await waitForSelector('[data-testid="gk-director-hierarchy"]');
    assert.equal(
      document.querySelector('[data-testid="gk-director-breadcrumb"]')?.textContent?.trim(),
      'Koncern › Uppsala › Produktion'
    );

    // Separated own goals (incl. Draft) vs parent context; Falkenberg private goal hidden
    assert.ok(document.querySelector('[data-testid="gk-dir-direct-G_UPP_PROD_APP"]'));
    assert.ok(document.querySelector('[data-testid="gk-dir-direct-G_UPP_PROD_DRAFT"]'));
    assert.equal(document.querySelector('[data-testid="gk-dir-direct-G_FAL_PROD_PRIV"]'), null);
    assert.ok(document.querySelector('[data-testid="gk-dir-parent-G_UPP_SITE"]'));
    assert.ok(document.querySelector('[data-testid="gk-dir-parent-G_ORG_01"]'));

    // Only Uppsala OEE series shown for reporting
    assert.ok(document.querySelector('[data-testid="gk-kpi-series-kser_oee_uppsala_prod_2027"]'));
    assert.equal(document.querySelector('[data-testid="gk-kpi-series-kser_oee_falkenberg_prod_2027"]'), null);
    assert.match(document.querySelector('[data-testid="gk-kpi-actual-kser_oee_uppsala_prod_2027"]')?.textContent || '', /71 %/);

    // Save 73 via real UI input + button
    const input = (await waitForSelector('[data-testid="gk-kpi-input-kser_oee_uppsala_prod_2027"]')) as HTMLInputElement;
    const saveBtn = (await waitForSelector('[data-testid="gk-kpi-save-kser_oee_uppsala_prod_2027"]')) as HTMLButtonElement;
    await act(async () => {
      setReactInputValue(input, '73');
    });
    await act(async () => {
      saveBtn.click();
    });
    await waitForCondition(
      () => (document.querySelector('[data-testid="gk-kpi-actual-kser_oee_uppsala_prod_2027"]')?.textContent || '').includes('73 %'),
      'Uppsala KPI actual updated to 73 %'
    );

    // Writing Falkenberg's KPI series is strictly denied by emulator rules
    await assertFails(
      saveUnitKpiActualInEmulator({
        db: mounted.db,
        ops: FIRESTORE_OPS,
        projectId: EMULATOR_PROJECT_ID,
        host: EMULATOR_HOST,
        workspaceId: SYNTH_WORKSPACE_ID,
        seriesId: 'kser_oee_falkenberg_prod_2027',
        values: [99, 99, 99],
      })
    );
  } finally {
    await mounted.unmount();
  }

  // Fresh reload confirms 73 % persisted; CEO check confirms Falkenberg untouched (76 % / year target 74)
  const reloaded = await mountRealPage({ uid: 'uid_upp_dir', page: 'GoalsKpisHubPage' });
  try {
    assert.match(document.querySelector('[data-testid="gk-kpi-actual-kser_oee_uppsala_prod_2027"]')?.textContent || '', /73 %/);
  } finally {
    await reloaded.unmount();
  }

  const ceoDb = testEnv.authenticatedContext('uid_ceo', { email_verified: true }).firestore();
  const falSnap = await getDoc(wsDoc(ceoDb, 'kpiSeries', 'kser_oee_falkenberg_prod_2027'));
  assert.deepEqual(falSnap.data()?.values.slice(0, 3), [75, 76, null]);
  assert.equal(falSnap.data()?.targets[11], 74);
});

test('RV-6. Real GoalsKpisHubPage (Auditor Uppsala Prod): strictly read-only UI (0 inputs, 0 write buttons) and emulator writes denied', async () => {
  const mounted = await mountRealPage({ uid: 'uid_upp_auditor', page: 'GoalsKpisHubPage' });
  try {
    await waitForSelector('[data-testid="gk-auditor-hierarchy"]');
    await waitForSelector('[data-testid="gk-auditor-readonly-badge"]');

    assert.ok(document.querySelector('[data-testid="gk-auditor-goal-G_UPP_PROD_DRAFT"]'));
    assert.ok(document.querySelector('[data-testid="gk-auditor-goal-G_UPP_PROD_APP"]'));
    assert.doesNotMatch(document.body.textContent || '', /Falkenberg/);

    assert.equal(document.querySelectorAll('input').length, 0);
    assert.equal(document.querySelectorAll('button').length, 0);

    await assertFails(
      saveUnitKpiActualInEmulator({
        db: mounted.db,
        ops: FIRESTORE_OPS,
        projectId: EMULATOR_PROJECT_ID,
        host: EMULATOR_HOST,
        workspaceId: SYNTH_WORKSPACE_ID,
        seriesId: 'kser_oee_uppsala_prod_2027',
        values: [88],
      })
    );
  } finally {
    await mounted.unmount();
  }
});

test('RV-7. Real GoalsKpisHubPage (General director / VD): 9 unique org goals without double-counting, distinct breadcrumbs, non-mixed KPI series', async () => {
  const mounted = await mountRealPage({ uid: 'uid_ceo', page: 'GoalsKpisHubPage' });
  try {
    await waitForSelector('[data-testid="gk-executive-hierarchy"]');

    assert.equal(document.querySelector('[data-testid="gk-exec-total-unique"]')?.textContent?.trim(), '9');
    assert.equal(document.querySelector('[data-testid="gk-exec-org-direct"]')?.textContent?.trim(), '2');
    assert.equal(document.querySelector('[data-testid="gk-exec-site-own-site_uppsala"]')?.textContent?.trim(), '4');
    assert.equal(document.querySelector('[data-testid="gk-exec-site-shared-site_uppsala"]')?.textContent?.trim(), '2');
    assert.equal(document.querySelector('[data-testid="gk-exec-site-own-site_falkenberg"]')?.textContent?.trim(), '3');
    assert.equal(document.querySelector('[data-testid="gk-exec-site-shared-site_falkenberg"]')?.textContent?.trim(), '2');

    const uppKpi = document.querySelector('[data-testid="gk-exec-kpi-kser_oee_uppsala_prod_2027"]')?.textContent || '';
    const falKpi = document.querySelector('[data-testid="gk-exec-kpi-kser_oee_falkenberg_prod_2027"]')?.textContent || '';
    const orgKpi = document.querySelector('[data-testid="gk-exec-kpi-kser_oee_koncern_2027"]')?.textContent || '';

    assert.match(uppKpi, /Koncern › Uppsala › Produktion/);
    assert.match(uppKpi, /Utfall: 71 % · Periodmål: 71 % · Årsmål: 75 %/);
    assert.match(falKpi, /Koncern › Falkenberg › Produktion/);
    assert.match(falKpi, /Utfall: 76 % · Periodmål: 72 % · Årsmål: 74 %/);
    assert.match(orgKpi, /KPI-OEE · Koncern/);
    assert.match(orgKpi, /Utfall: 75 % · Periodmål: 77 % · Årsmål: 80 %/);
  } finally {
    await mounted.unmount();
  }
});
