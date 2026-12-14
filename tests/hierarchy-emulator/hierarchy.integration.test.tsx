// End-to-End Integration Test: Real React Preview UI <-> Real Local Firestore Emulator (demo-safeqms-hierarchy).
// Uses separate authenticated synthetic identities (NEVER a mock role switcher) and real firestore.hierarchy.rules.
// NEVER connects to the workspace's live Firebase project.

import { dom } from './setupJsdom.mjs';
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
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
import { LanguageProvider } from '../../src/context/LanguageContext';
import { HierarchyPreviewView } from '../hierarchy-preview/HierarchyPreviewView';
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

// Hard guard: never run against anything other than demo-* on loopback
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
    `Timed out waiting for selector "${selector}". Rendered HTML:\n${document.body.innerHTML.slice(0, 1200)}`
  );
}

async function waitForCondition(predicate: () => boolean, label: string, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(
    `Timed out waiting for condition "${label}". Rendered text:\n${(document.body.textContent || '').slice(0, 1000)}`
  );
}

function setReactInputValue(input: HTMLInputElement, value: string): void {
  const prevValue = input.value;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  if (!setter) throw new Error('HTMLInputElement value setter missing in jsdom');
  setter.call(input, value);
  const tracker = (input as any)._valueTracker;
  if (tracker) {
    tracker.setValue(prevValue);
  }
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

async function mountPreviewForIdentity(uid: string): Promise<{
  db: any;
  unmount: () => Promise<void>;
}> {
  const container = document.getElementById('root')!;
  container.innerHTML = '';
  const db = testEnv.authenticatedContext(uid, { email_verified: true }).firestore();
  let root: Root | null = null;

  await act(async () => {
    root = createRoot(container);
    root.render(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(HierarchyPreviewView, {
          db,
          ops: FIRESTORE_OPS,
          workspaceId: SYNTH_WORKSPACE_ID,
          uid,
          projectId: EMULATOR_PROJECT_ID,
          host: EMULATOR_HOST,
        })
      )
    );
  });

  await waitForSelector('[data-testid="hierarchy-preview-root"]');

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

function wsDoc(db: any, subcollection: string, id: string) {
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

test('INT-1. Safety guard blocks any live Firebase project ID or non-loopback host', () => {
  assert.throws(() => assertOfflineEmulatorConfig('ai-studio-safeqmsgoalmanag-64442976-521d-41b0-bb6c-b0b9298b1e20', '127.0.0.1'));
  assert.throws(() => assertOfflineEmulatorConfig('demo-safeqms-hierarchy', 'firestore.googleapis.com'));
  assert.doesNotThrow(() => assertOfflineEmulatorConfig('demo-safeqms-hierarchy', '127.0.0.1'));
});

test('INT-2. Basic user (single unit Uppsala Prod): renders scoped Mitt arbete, completes own task via UI, persists after fresh reload', async () => {
  const mounted = await mountPreviewForIdentity('uid_upp_basic');
  try {
    const rootText = document.body.textContent || '';
    assert.match(rootText, /Koncern › Uppsala › Produktion/);
    assert.doesNotMatch(rootText, /Koncern › Falkenberg › Produktion/);

    // Own task has Klarmarkera; colleague task is read-only; pulse card opens detail panel without closing
    const completeBtn = await waitForSelector('[data-testid="complete-task-T_UPP_OWN"]');
    assert.ok(document.querySelector('[data-testid="readonly-task-T_UPP_OTHER"]'));
    assert.equal(document.querySelector('[data-testid="complete-task-T_UPP_OTHER"]'), null);
    assert.ok(document.querySelector('[data-testid="open-pulse-PC_UPP_01"]'));
    assert.equal(document.querySelector('[data-testid="pulse-row-PC_FAL_01"]'), null);

    // Clicking Öppna pulskort opens detail panel only (does not mutate status)
    await act(async () => {
      (document.querySelector('[data-testid="open-pulse-PC_UPP_01"]') as HTMLButtonElement).click();
    });
    const detailPanel = await waitForSelector('[data-testid="pulse-detail-panel"]');
    assert.match(detailPanel.textContent || '', /Mikrostopp etikettering Uppsala/);

    // Direct approved goal separated from parent context goals; Draft & Falkenberg hidden
    assert.ok(document.querySelector('[data-testid="direct-goal-G_UPP_PROD_APP"]'));
    assert.equal(document.querySelector('[data-testid="direct-goal-G_UPP_PROD_DRAFT"]'), null);
    assert.equal(document.querySelector('[data-testid="direct-goal-G_FAL_PROD_PRIV"]'), null);
    assert.ok(document.querySelector('[data-testid="parent-goal-G_UPP_SITE"]'));
    assert.ok(document.querySelector('[data-testid="parent-goal-G_ORG_01"]'));

    // Click real Klarmarkera button -> writes to Firestore Emulator
    await act(async () => {
      (completeBtn as HTMLButtonElement).click();
    });
    await waitForSelector('[data-testid="save-status"]');
    assert.equal(document.querySelector('[data-testid="task-row-T_UPP_OWN"]'), null);

    // Colleague task write remains strictly DENIED by Firestore rules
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

  // Fresh remount (full reload from Firestore Emulator) confirms persistence
  const reloaded = await mountPreviewForIdentity('uid_upp_basic');
  try {
    assert.equal(document.querySelector('[data-testid="task-row-T_UPP_OWN"]'), null);
    const snap = await getDoc(wsDoc(reloaded.db, 'tasks', 'T_UPP_OWN'));
    assert.equal(snap.data()?.status, 'Done');
    const pulseSnap = await getDoc(wsDoc(reloaded.db, 'pulseCards', 'PC_UPP_01'));
    assert.equal(pulseSnap.data()?.status, 'Team action'); // Opened pulse card was never closed
  } finally {
    await reloaded.unmount();
  }
});

test('INT-3. Basic user (both Uppsala & Falkenberg Produktion): clear breadcrumbs, sees both units only, completes Falkenberg task & persists on reload', async () => {
  const mounted = await mountPreviewForIdentity('uid_both_basic');
  try {
    const crumbs = document.querySelector('[data-testid="assigned-breadcrumbs"]')?.textContent || '';
    assert.match(crumbs, /Koncern › Uppsala › Produktion/);
    assert.match(crumbs, /Koncern › Falkenberg › Produktion/);

    // Sees both Produktion pulse cards & both Produktion goals, ZERO Maintenance goals
    assert.ok(document.querySelector('[data-testid="pulse-row-PC_UPP_01"]'));
    assert.ok(document.querySelector('[data-testid="pulse-row-PC_FAL_01"]'));
    assert.ok(document.querySelector('[data-testid="direct-goal-G_UPP_PROD_APP"]'));
    assert.ok(document.querySelector('[data-testid="direct-goal-G_FAL_PROD_PRIV"]'));
    assert.equal(document.querySelector('[data-testid="direct-goal-G_UPP_MAINT"]'), null);
    assert.equal(document.querySelector('[data-testid="direct-goal-G_FAL_MAINT"]'), null);

    // Complete own Falkenberg task via UI button
    const completeFalBtn = await waitForSelector('[data-testid="complete-task-T_FAL_BOTH"]');
    await act(async () => {
      (completeFalBtn as HTMLButtonElement).click();
    });
    await waitForSelector('[data-testid="save-status"]');
  } finally {
    await mounted.unmount();
  }

  // Reload fresh from Firestore Emulator
  const reloaded = await mountPreviewForIdentity('uid_both_basic');
  try {
    assert.equal(document.querySelector('[data-testid="task-row-T_FAL_BOTH"]'), null);
    const snap = await getDoc(wsDoc(reloaded.db, 'tasks', 'T_FAL_BOTH'));
    assert.equal(snap.data()?.status, 'Done');
  } finally {
    await reloaded.unmount();
  }
});

test('INT-4. Basic user with ZERO assignment sees explicit no-access view and zero org fallback in UI & rules', async () => {
  const mounted = await mountPreviewForIdentity('uid_none_basic');
  try {
    const zeroState = await waitForSelector('[data-testid="zero-assignment-state"]');
    assert.match(zeroState.textContent || '', /Ingen tilldelad enhet/);
    assert.equal(document.querySelector('[data-testid="basic-work-preview"]'), null);
    assert.doesNotMatch(document.body.textContent || '', /Koncernmål OEE 80 %/);

    // Direct emulator read of org goal is strictly DENIED
    await assertFails(getDoc(wsDoc(mounted.db, 'goals', 'G_ORG_01')));
  } finally {
    await mounted.unmount();
  }
});

test('INT-5. Department director (Uppsala Prod): scoped Min avdelning, saves Uppsala KPI actual via UI without mixing Falkenberg KPI', async () => {
  const mounted = await mountPreviewForIdentity('uid_upp_dir');
  try {
    const breadcrumb = (await waitForSelector('[data-testid="director-breadcrumb"]')).textContent || '';
    assert.equal(breadcrumb.trim(), 'Koncern › Uppsala › Produktion');

    // Sees Uppsala Draft + Approved separately from parent context; Falkenberg absent
    assert.ok(document.querySelector('[data-testid="dir-direct-goal-G_UPP_PROD_APP"]'));
    assert.ok(document.querySelector('[data-testid="dir-direct-goal-G_UPP_PROD_DRAFT"]'));
    assert.equal(document.querySelector('[data-testid="dir-direct-goal-G_FAL_PROD_PRIV"]'), null);
    assert.ok(document.querySelector('[data-testid="dir-parent-goal-G_UPP_SITE"]'));
    assert.ok(document.querySelector('[data-testid="dir-parent-goal-G_ORG_01"]'));

    // Only Uppsala OEE KPI series is shown for input
    assert.ok(document.querySelector('[data-testid="kpi-series-kser_oee_uppsala_prod_2027"]'));
    assert.equal(document.querySelector('[data-testid="kpi-series-kser_oee_falkenberg_prod_2027"]'), null);
    assert.match(document.querySelector('[data-testid="kpi-actual-kser_oee_uppsala_prod_2027"]')?.textContent || '', /71 %/);

    // Enter new Uppsala OEE value (73) and click Spara utfall
    const input = (await waitForSelector('[data-testid="kpi-input-kser_oee_uppsala_prod_2027"]')) as HTMLInputElement;
    const saveBtn = (await waitForSelector('[data-testid="kpi-save-kser_oee_uppsala_prod_2027"]')) as HTMLButtonElement;
    await act(async () => {
      setReactInputValue(input, '73');
    });
    await act(async () => {
      saveBtn.click();
    });
    await waitForCondition(
      () => (document.querySelector('[data-testid="kpi-actual-kser_oee_uppsala_prod_2027"]')?.textContent || '').includes('73 %'),
      'Uppsala KPI updated to 73 %'
    );

    // Attempting to write Falkenberg KPI series as Uppsala director is DENIED by emulator rules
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

  // Fresh reload as Uppsala director confirms 73 % persisted; separate CEO identity confirms Falkenberg untouched (76 % / target 74)
  const reloadedDir = await mountPreviewForIdentity('uid_upp_dir');
  try {
    assert.match(document.querySelector('[data-testid="kpi-actual-kser_oee_uppsala_prod_2027"]')?.textContent || '', /73 %/);
  } finally {
    await reloadedDir.unmount();
  }

  const ceoDb = testEnv.authenticatedContext('uid_ceo', { email_verified: true }).firestore();
  const falSnap = await getDoc(wsDoc(ceoDb, 'kpiSeries', 'kser_oee_falkenberg_prod_2027'));
  assert.deepEqual(falSnap.data()?.values.slice(0, 3), [75, 76, null]);
  assert.equal(falSnap.data()?.targets[11], 74);
});

test('INT-6. Auditor (Uppsala Prod): strict read-only UI (zero edit buttons) and all Firestore writes denied', async () => {
  const mounted = await mountPreviewForIdentity('uid_upp_auditor');
  try {
    await waitForSelector('[data-testid="auditor-readonly-preview"]');
    await waitForSelector('[data-testid="auditor-readonly-badge"]');

    // Reads Uppsala Production (including Draft), never Falkenberg
    assert.ok(document.querySelector('[data-testid="auditor-goal-G_UPP_PROD_DRAFT"]'));
    assert.ok(document.querySelector('[data-testid="auditor-goal-G_UPP_PROD_APP"]'));
    assert.doesNotMatch(document.body.textContent || '', /Falkenberg/);

    // Strictly ZERO edit inputs or mutation buttons (only reload button in sandbox banner)
    const buttons = [...document.querySelectorAll('button')].map((b) => b.textContent?.trim() || '');
    assert.equal(document.querySelectorAll('input').length, 0);
    assert.ok(!buttons.some((label) => /Klarmarkera|Spara|Godkänn|Ändra/i.test(label)));

    // Direct Firestore Emulator writes are strictly DENIED
    await assertFails(
      completeOwnTaskInEmulator({
        db: mounted.db,
        ops: FIRESTORE_OPS,
        projectId: EMULATOR_PROJECT_ID,
        host: EMULATOR_HOST,
        workspaceId: SYNTH_WORKSPACE_ID,
        taskId: 'T_UPP_OWN',
      })
    );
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

test('INT-7. General director (VD): org overview renders unique counts without double-counting, distinct breadcrumbs, and separated KPI series', async () => {
  const mounted = await mountPreviewForIdentity('uid_ceo');
  try {
    await waitForSelector('[data-testid="executive-org-preview"]');

    assert.equal(document.querySelector('[data-testid="exec-total-unique"]')?.textContent?.trim(), '9');
    assert.equal(document.querySelector('[data-testid="exec-org-direct"]')?.textContent?.trim(), '2');
    assert.equal(document.querySelector('[data-testid="exec-site-own-site_uppsala"]')?.textContent?.trim(), '4');
    assert.equal(document.querySelector('[data-testid="exec-site-shared-site_uppsala"]')?.textContent?.trim(), '2');
    assert.equal(document.querySelector('[data-testid="exec-site-own-site_falkenberg"]')?.textContent?.trim(), '3');
    assert.equal(document.querySelector('[data-testid="exec-site-shared-site_falkenberg"]')?.textContent?.trim(), '2');

    // Distinct breadcrumbs & non-mixed KPI values per unit under shared KPI-OEE definition
    const uppKpiText = document.querySelector('[data-testid="exec-kpi-kser_oee_uppsala_prod_2027"]')?.textContent || '';
    const falKpiText = document.querySelector('[data-testid="exec-kpi-kser_oee_falkenberg_prod_2027"]')?.textContent || '';
    const orgKpiText = document.querySelector('[data-testid="exec-kpi-kser_oee_koncern_2027"]')?.textContent || '';

    assert.match(uppKpiText, /Koncern › Uppsala › Produktion/);
    assert.match(uppKpiText, /Utfall: 71 % · Periodmål: 71 % · Årsmål: 75 %/);
    assert.match(falKpiText, /Koncern › Falkenberg › Produktion/);
    assert.match(falKpiText, /Utfall: 76 % · Periodmål: 72 % · Årsmål: 74 %/);
    assert.match(orgKpiText, /KPI-OEE · Koncern/);
    assert.match(orgKpiText, /Utfall: 75 % · Periodmål: 77 % · Årsmål: 80 %/);
  } finally {
    await mounted.unmount();
  }
});
