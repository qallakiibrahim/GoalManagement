// SafeQMS Hoshin X-Matrix Comprehensive Verification Suite (Phases 1–7).
// Pure offline + jsdom execution. ZERO live Firebase imports or mutations.

import './setupJsdom.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useCallback, useMemo, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { LanguageProvider } from '../../src/context/LanguageContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import {
  InjectedHierarchyData,
  WorkspaceContextValue,
  WorkspaceDataProvider,
} from '../../src/context/WorkspaceDataContext';
import { AppShell } from '../../src/components/layout/AppShell';
import { XMatrixPage } from '../../src/components/pages/XMatrixPage';
import { GoalsKpisHubPage } from '../../src/components/pages/GoalsKpisHubPage';
import { OverviewPage } from '../../src/components/pages/OverviewPage';
import {
  LOCAL_HIERARCHY_ENABLED_MODULES,
  LOCAL_HIERARCHY_SESSION_KEY,
  LOCAL_HIERARCHY_WORKSPACE_DOC,
  LOCAL_HIERARCHY_WORKSPACE_ID,
  LOCAL_ORG_UNITS,
  LocalHierarchySessionState,
  applyLocalCatchballUpdate,
  applyLocalConvertToPdcaDecision,
  applyLocalCreateReview,
  applyLocalCreateUnitKpi,
  applyLocalDecideApproval,
  applyLocalPrepareManagementReview,
  applyLocalSaveGoal,
  applyLocalSaveInitiative,
  applyLocalSubmitApproval,
  applyLocalUpdateKpiMonth,
  buildScopedLocalWorkspaceProjection,
  clearLocalHierarchySessionState,
  createInitialLocalHierarchyBundle,
  createInitialLocalHierarchyState,
  getLocalPersonaByUid,
  loadLocalHierarchyBundle,
  loadLocalHierarchySessionState,
  saveLocalHierarchyBundle,
  saveLocalHierarchySessionState,
} from '../../src/domain/localHierarchyWorkspace';
import {
  buildOrgHierarchyIndex,
  getUnitBreadcrumb,
} from '../../src/domain/orgHierarchy';
import {
  buildReadOnlyLegacyMappingReport,
  countUniqueGoalsById,
  runMatrixCompletenessChecks,
  upsertKpiOwnerLink,
  upsertMatrixRelation,
  validateExplicitKpiBinding,
  validateGoalParentLink,
  validateStrategicAlignmentLink,
} from '../../src/domain/planningModel';
import {
  evaluateKpiAtMonth,
  getKpiPeriodSummary,
  makeKpiDraftKey,
  parseDecimalInput,
} from '../../src/domain/reportingPeriod';
import { ISO_EXAMPLE_CATALOG } from '../../src/domain/seedData';
import type { AppRoute, EnabledModules, LocalExampleScenario, UiMode } from '../../src/types/safeqms';

function setReactInputValue(input: HTMLInputElement, value: string): void {
  const prevValue = input.value;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  if (!setter) throw new Error('HTMLInputElement value setter missing');
  setter.call(input, value);
  const tracker = (input as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
  if (tracker) tracker.setValue(prevValue);
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

async function waitForSelector(selector: string, timeoutMs = 3000): Promise<HTMLElement> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = document.querySelector(selector) as HTMLElement | null;
    if (el) return el;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for "${selector}". Body:\n${(document.body.textContent || '').slice(0, 1000)}`);
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearLocalHierarchySessionState();
  document.body.innerHTML = '<div id="root"></div>';
});

// -----------------------------------------------------------------------------
// Phase 1: Scenarios, Persistence, Reset, Legacy Session Migration
// -----------------------------------------------------------------------------

test('XM-1: default_9 preserves exact 9 unique goals (2 group, 4 Uppsala, 3 Falkenberg) with complete & incomplete chains', () => {
  const state = createInitialLocalHierarchyState('default_9');
  assert.equal(state.goals.length, 9);
  assert.equal(countUniqueGoalsById(state.goals), 9);
  assert.equal(state.goals.filter((g) => g.unitId === 'org_koncern').length, 2);
  assert.equal(state.goals.filter((g) => g.unitId === 'site_uppsala' || g.unitId.startsWith('dept_uppsala_')).length, 4);
  assert.equal(state.goals.filter((g) => g.unitId === 'site_falkenberg' || g.unitId.startsWith('dept_falkenberg_')).length, 3);

  // Complete chain exists: G_ORG_01 -> G_UPP_SITE -> G_UPP_PROD_APP -> init -> kser_oee_uppsala_prod_2027
  const prodGoal = state.goals.find((g) => g.id === 'G_UPP_PROD_APP');
  assert.ok(prodGoal);
  assert.equal(prodGoal.parentGoalId, 'G_UPP_SITE');
  assert.equal(prodGoal.kpiSeriesId, 'kser_oee_uppsala_prod_2027');
  assert.ok(state.initiatives.some((i) => i.initiative.goal === 'G_UPP_PROD_APP'));

  // Incomplete chain exists for guided completion check
  const maintGoal = state.goals.find((g) => g.id === 'G_UPP_MAINT');
  assert.ok(maintGoal);
  assert.equal(maintGoal.kpiSeriesId, undefined);
});

test('XM-2: oee_smed scenario models 85% -> 75% (from 65%) -> 45->30 min with lower-is-better driver KPI', () => {
  const state = createInitialLocalHierarchyState('oee_smed');
  const strat = state.goals.find((g) => g.id === 'G_SMED_ORG');
  const plant = state.goals.find((g) => g.id === 'G_SMED_UPP');
  const dept = state.goals.find((g) => g.id === 'G_SMED_PROD');
  assert.ok(strat && plant && dept);
  assert.equal(strat.horizon, 'strategic');
  assert.equal(strat.target, 85);
  assert.equal(plant.baseline, 65);
  assert.equal(plant.target, 75);
  assert.equal(dept.baseline, 45);
  assert.equal(dept.target, 30);

  const changeoverDef = state.kpiDefinitions.find((d) => d.unit === 'min');
  assert.ok(changeoverDef);
  assert.equal(changeoverDef.direction, 'lower');
  const changeoverSeries = state.kpiSeries.find((s) => s.definitionId === changeoverDef.id);
  assert.ok(changeoverSeries);
  // Jan 38 vs 30 (Off track), Feb 35 vs 30 (Off track)
  const febEval = evaluateKpiAtMonth(
    {
      values: changeoverSeries.values,
      targets: changeoverSeries.targets,
      direction: changeoverDef.direction,
      tolerance: changeoverDef.tolerance,
      unit: changeoverDef.unit,
    },
    1
  );
  assert.equal(febEval.actual, 35);
  assert.equal(febEval.target, 30);
  assert.equal(febEval.label, 'Off track');

  // Counterfactual: 28 vs 30 is On track (lower is better)
  const onTrackEval = evaluateKpiAtMonth(
    {
      values: [38, 28],
      targets: [30, 30],
      direction: 'lower',
      tolerance: changeoverDef.tolerance,
      unit: 'min',
    },
    1
  );
  assert.equal(onTrackEval.label, 'On track');
});

test('XM-3: old local session JSON without new Hoshin fields migrates safely without throwing', () => {
  const legacySession = {
    goals: createInitialLocalHierarchyState('default_9').goals.map(({ id, unitId, title, approval }) => ({
      id,
      unitId,
      title,
      approval,
    })),
    tasks: [],
    kpiSeries: createInitialLocalHierarchyState('default_9').kpiSeries,
    catchballs: [],
    blockers: [],
    changeCount: 3,
  };
  window.localStorage.setItem(LOCAL_HIERARCHY_SESSION_KEY, JSON.stringify(legacySession));
  const loaded = loadLocalHierarchySessionState();
  assert.equal(loaded.goals.length, 9);
  assert.equal(loaded.scenario, 'default_9');
  assert.equal(loaded.reportingMonth, 1);
  assert.ok(Array.isArray(loaded.initiatives));
  assert.ok(Array.isArray(loaded.kpiCorrectionHistory));
  assert.ok(Array.isArray(loaded.notificationIntents));
});

// -----------------------------------------------------------------------------
// Phase 2: Hierarchy, Horizon, Cycles, Dual Produktion, Cross-Unit KPI Rejection
// -----------------------------------------------------------------------------

test('XM-4: planningModel rejects self-link, cycle, dangling target, and cross-unit KPI name mismatch', () => {
  const state = createInitialLocalHierarchyState('default_9');
  const index = buildOrgHierarchyIndex(LOCAL_ORG_UNITS);
  assert.equal(getUnitBreadcrumb(index, 'dept_uppsala_prod'), 'Koncern › Uppsala › Produktion');
  assert.equal(getUnitBreadcrumb(index, 'dept_falkenberg_prod'), 'Koncern › Falkenberg › Produktion');

  // Self link rejected
  assert.equal(
    validateGoalParentLink({ goalId: 'G_UPP_SITE', parentGoalId: 'G_UPP_SITE', allGoals: state.goals }).ok,
    false
  );
  // Cycle rejected (G_ORG_01 -> G_UPP_PROD_APP -> G_UPP_SITE -> G_ORG_01)
  assert.equal(
    validateGoalParentLink({ goalId: 'G_ORG_01', parentGoalId: 'G_UPP_PROD_APP', allGoals: state.goals }).code,
    'cycle_detected'
  );
  // Dangling parent rejected
  assert.equal(
    validateGoalParentLink({ goalId: 'G_UPP_SITE', parentGoalId: 'G_NON_EXISTENT', allGoals: state.goals }).code,
    'missing_target'
  );
  // Strategic alignment self link rejected
  assert.equal(
    validateStrategicAlignmentLink({ goalId: 'G_UPP_SITE', alignedStrategyGoalId: 'G_UPP_SITE', allGoals: state.goals }).ok,
    false
  );
  // Cross-unit KPI mismatch rejected even though both are OEE!
  const crossUnit = validateExplicitKpiBinding({
    goalUnitId: 'dept_uppsala_prod',
    goalYear: '2027',
    kpiSeriesId: 'kser_oee_falkenberg_prod_2027',
    definitions: state.kpiDefinitions,
    series: state.kpiSeries,
  });
  assert.equal(crossUnit.ok, false);
  assert.equal(crossUnit.code, 'cross_unit_kpi_mismatch');

  // Duplicate relation/owner upsert never creates duplicates
  const rels = upsertMatrixRelation(
    upsertMatrixRelation([], { id: 'r1', workspaceId: 'w', ownerUid: 'u', memberUids: ['u'], from: 'G1', to: 'I1', strength: 1 }),
    { id: 'r2', workspaceId: 'w', ownerUid: 'u', memberUids: ['u'], from: 'G1', to: 'I1', strength: 2 }
  );
  assert.equal(rels.length, 1);
  assert.equal(rels[0].strength, 2);
  const removed = upsertMatrixRelation(rels, { id: 'r3', workspaceId: 'w', ownerUid: 'u', memberUids: ['u'], from: 'G1', to: 'I1', strength: 0 });
  assert.equal(removed.length, 0);

  const owners = upsertKpiOwnerLink(
    upsertKpiOwnerLink([], { id: 'o1', workspaceId: 'w', ownerUid: 'u', memberUids: ['u'], kpi: 'K1', owner: 'Anna', strength: 1 }),
    { id: 'o2', workspaceId: 'w', ownerUid: 'u', memberUids: ['u'], kpi: 'K1', owner: 'Anna', strength: 2 }
  );
  assert.equal(owners.length, 1);
  assert.equal(owners[0].strength, 2);
});

test('XM-5: completeness checks never leak private records outside visible projection', () => {
  const state = createInitialLocalHierarchyState('oee_smed');
  const uppDir = getLocalPersonaByUid('uid_upp_dir');
  const proj = buildScopedLocalWorkspaceProjection(uppDir, state);
  const index = buildOrgHierarchyIndex(LOCAL_ORG_UNITS);
  const checks = runMatrixCompletenessChecks({
    visibleGoals: proj.allGoals,
    visibleInitiatives: proj.legacyInitiatives,
    visibleSeries: proj.kpiSeries,
    kpiDefinitions: proj.kpiDefinitions,
    relations: proj.legacyRelations,
    kpiOwners: proj.legacyKpiOwners,
    activeMonthIndex: 1,
    index,
  });
  // Falkenberg private goal must never appear in Uppsala director's checks
  const serialized = JSON.stringify(checks);
  assert.ok(!serialized.includes('G_SMED_FAL_PROD'));
  assert.ok(!serialized.includes('Falkenberg'));
});

// -----------------------------------------------------------------------------
// Phase 5: Catchball Negotiation, Stale Revision Guard & Formal Approval Separation
// -----------------------------------------------------------------------------

test('XM-6: Catchball counterproposal requires formal approval and rejects stale revisions', () => {
  let state = createInitialLocalHierarchyState('oee_smed');
  const uppDir = getLocalPersonaByUid('uid_upp_dir');
  const ceo = getLocalPersonaByUid('uid_ceo');

  const goalBefore = state.goals.find((g) => g.id === 'G_SMED_PROD')!;
  const origTarget = goalBefore.target;

  // Department director sends counterproposal (target 32 instead of 30) at rev 1
  const counterRes = applyLocalCatchballUpdate(state, uppDir, 'CB_SMED_OEE', {
    status: 'Awaiting director',
    kind: 'Counterproposal',
    text: 'Behöver 2 extra minuters buffert under inkörning.',
    target: 32,
    resources: 'SMED-stöd 4h/vecka',
    expectedRevision: 1,
  });
  assert.equal(counterRes.ok, true);
  if (!counterRes.ok) return;
  state = counterRes.next;

  // Stale revision rejected!
  const staleRes = applyLocalCatchballUpdate(state, ceo, 'CB_SMED_OEE', {
    status: 'Aligned',
    kind: 'Alignment',
    text: 'Försök med gammal revision',
    expectedRevision: 1,
  });
  assert.equal(staleRes.ok, false);

  // Formal goal target MUST NOT have changed during negotiation
  assert.equal(state.goals.find((g) => g.id === 'G_SMED_PROD')?.target, origTarget);

  // Local notification intent created without sending external messages
  assert.ok(state.notificationIntents.some((n) => n.channel === 'local-only'));

  // Align + submit formal approval + approve explicitly
  const alignRes = applyLocalCatchballUpdate(state, ceo, 'CB_SMED_OEE', {
    status: 'Aligned',
    kind: 'Alignment',
    text: 'Enade om 32 min under Q1.',
    expectedRevision: 2,
  });
  assert.equal(alignRes.ok, true);
  if (!alignRes.ok) return;
  state = alignRes.next;

  const submitRes = applyLocalSubmitApproval(state, uppDir, 'G_SMED_PROD', 'CB_SMED_OEE');
  assert.equal(submitRes.ok, true);
  if (!submitRes.ok) return;
  state = submitRes.next;

  // Department director CANNOT formally approve
  const unauthorizedApprove = applyLocalDecideApproval(state, uppDir, submitRes.approvalId, 'Approved');
  assert.equal(unauthorizedApprove.ok, false);

  // CEO formally approves -> goal target updates AND approvedSnapshot saved
  const approveRes = applyLocalDecideApproval(state, ceo, submitRes.approvalId, 'Approved');
  assert.equal(approveRes.ok, true);
  if (!approveRes.ok) return;
  state = approveRes.next;

  assert.equal(state.goals.find((g) => g.id === 'G_SMED_PROD')?.target, 32);
  assert.equal(state.goals.find((g) => g.id === 'G_SMED_PROD')?.approval, 'Approved');
  const savedApproval = state.approvals.find((a) => a.approval.id === submitRes.approvalId);
  assert.equal(savedApproval?.approval.approvedSnapshot?.target, 32);
});

// -----------------------------------------------------------------------------
// Phase 6: Shared Reporting Period, Higher/Lower/Range, Zero vs Null, Comma/Point
// -----------------------------------------------------------------------------

test('XM-7: decimal parsing, higher/lower/range, null vs 0, and month isolation across units', () => {
  assert.deepEqual(parseDecimalInput('73,5'), { ok: true, value: 73.5 });
  assert.deepEqual(parseDecimalInput('73.5'), { ok: true, value: 73.5 });
  assert.deepEqual(parseDecimalInput('0'), { ok: true, value: 0 });
  assert.equal(parseDecimalInput('').ok, false);
  assert.equal(parseDecimalInput('abc').ok, false);

  // Null is NOT zero
  const missingEval = evaluateKpiAtMonth({ values: [null], targets: [75], direction: 'higher', tolerance: 2, unit: '%' }, 0);
  assert.equal(missingEval.label, 'Not measured');
  const zeroEval = evaluateKpiAtMonth({ values: [0], targets: [0], direction: 'higher', tolerance: 0, unit: 'st' }, 0);
  assert.equal(zeroEval.label, 'On track');

  // Range direction
  const rangeOk = evaluateKpiAtMonth({ values: [21], targets: [20], direction: 'range', tolerance: 2, unit: '°C' }, 0);
  assert.equal(rangeOk.label, 'At risk');
  const rangeExact = evaluateKpiAtMonth({ values: [20], targets: [20], direction: 'range', tolerance: 2, unit: '°C' }, 0);
  assert.equal(rangeExact.label, 'On track');

  // Distinct draft keys per unit & month
  const k1 = makeKpiDraftKey({ workspaceId: 'ws', principalUid: 'u', unitId: 'dept_uppsala_prod', seriesId: 's1', year: '2027', monthIndex: 1 });
  const k2 = makeKpiDraftKey({ workspaceId: 'ws', principalUid: 'u', unitId: 'dept_uppsala_prod', seriesId: 's1', year: '2027', monthIndex: 2 });
  assert.notEqual(k1, k2);

  // Uppsala March 73% keeps Uppsala Feb unchanged and Falkenberg Feb unchanged
  let state = createInitialLocalHierarchyState('default_9');
  const uppDir = getLocalPersonaByUid('uid_upp_dir');
  const uppFebBefore = state.kpiSeries.find((s) => s.id === 'kser_oee_uppsala_prod_2027')!.values[1];
  const falFebBefore = state.kpiSeries.find((s) => s.id === 'kser_oee_falkenberg_prod_2027')!.values[1];
  const upd = applyLocalUpdateKpiMonth(state, uppDir, 'kser_oee_uppsala_prod_2027', 2, 73, null, 'Mars utfall');
  assert.equal(upd.ok, true);
  if (!upd.ok) return;
  state = upd.next;
  assert.equal(state.kpiSeries.find((s) => s.id === 'kser_oee_uppsala_prod_2027')!.values[2], 73);
  assert.equal(state.kpiSeries.find((s) => s.id === 'kser_oee_uppsala_prod_2027')!.values[1], uppFebBefore);
  assert.equal(state.kpiSeries.find((s) => s.id === 'kser_oee_falkenberg_prod_2027')!.values[1], falFebBefore);
  assert.equal(state.kpiCorrectionHistory.length, 1);

  const sum = getKpiPeriodSummary(
    { values: state.kpiSeries.find((s) => s.id === 'kser_oee_uppsala_prod_2027')!.values, targets: state.kpiSeries.find((s) => s.id === 'kser_oee_uppsala_prod_2027')!.targets, direction: 'higher', tolerance: 2, unit: '%' },
    1
  );
  assert.equal(sum.selectedActual, uppFebBefore);
  assert.equal(sum.latestMeasuredActual, 73);
});

test('XM-8: legacy mapping audit report is read-only and returns cleanly', () => {
  const report = buildReadOnlyLegacyMappingReport(
    {
      goals: [{ id: 'G1', title: 'OEE', level: 'Department: Production', target: 75, unit: '%' }],
      initiatives: [],
      projects: [],
      tasks: [],
      kpis: [],
      pulseCards: [],
      blockers: [],
      catchballs: [],
      approvals: [],
    },
    LOCAL_ORG_UNITS
  );
  assert.equal(typeof report.totalRecords, 'number');
  assert.ok(report.totalRecords >= 1);
  assert.equal(typeof report.ambiguousCount, 'number');
});

// -----------------------------------------------------------------------------
// Integrated Real UI Tests (XMatrixPage + AppShell + EditorPanel + Roles + Packages)
// -----------------------------------------------------------------------------

const XMatrixHarness: React.FC<{
  initialPersonaUid?: string;
  initialRoute?: AppRoute;
  initialUiMode?: UiMode;
  initialScenario?: LocalExampleScenario;
  modulesOverride?: EnabledModules;
  matrixWriteOverride?: boolean;
}> = ({
  initialPersonaUid = 'uid_ceo',
  initialRoute = 'matrix',
  initialUiMode = 'focus',
  initialScenario = 'default_9',
  modulesOverride,
  matrixWriteOverride,
}) => {
  const [personaUid, setPersonaUid] = useState(initialPersonaUid);
  const [route, setRoute] = useState<AppRoute>(initialRoute);
  const [routeId, setRouteId] = useState('');
  const [uiMode, setUiMode] = useState<UiMode>(initialUiMode);
  const [state, setState] = useState<LocalHierarchySessionState>(() => createInitialLocalHierarchyState(initialScenario));

  const persona = getLocalPersonaByUid(personaUid);
  const role = persona.safeqmsRole;
  const proj = useMemo(() => buildScopedLocalWorkspaceProjection(persona, state), [persona, state]);

  const hierarchyData: InjectedHierarchyData = useMemo(
    () => ({
      enabled: true,
      source: 'workspace-id-model',
      projectId: 'local-synthetic',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      memberUid: persona.uid,
      memberDisplayName: persona.displayName,
      assignedUnitIds: persona.assignedUnitIds,
      contextAncestorUnitIds: proj.contextAncestorUnitIds,
      units: LOCAL_ORG_UNITS,
      directGoals: proj.directGoals,
      parentContextGoals: proj.parentContextGoals,
      allGoals: proj.allGoals,
      tasks: proj.tasks,
      pulseCards: proj.pulseCards,
      kpiDefinitions: proj.kpiDefinitions,
      kpiSeries: proj.kpiSeries,
      catchballs: proj.hierarchyCatchballs,
      blockers: proj.hierarchyBlockers,
      completeOwnTask: async () => true,
      saveUnitKpiActual: async () => true,
      reload: async () => {},
    }),
    [persona, proj]
  );

  const navigate = useCallback((nextRoute: AppRoute, id?: string) => {
    setRoute(nextRoute);
    setRouteId(id || '');
  }, []);

  const enabledModules = modulesOverride || LOCAL_HIERARCHY_ENABLED_MODULES;
  const matrixWriteEnabled = matrixWriteOverride ?? (role !== 'Basic user' && role !== 'Auditor');

  const value: WorkspaceContextValue = {
    hierarchyData,
    isLocalExampleWorkspace: true,
    localExampleScenario: state.scenario,
    switchLocalExampleScenario: (sc) => {
      const fresh = createInitialLocalHierarchyState(sc);
      setState(fresh);
      saveLocalHierarchySessionState(fresh);
    },
    reportingMonth: state.reportingMonth,
    setReportingMonth: (m) => setState((prev) => ({ ...prev, reportingMonth: m })),
    matrixPlanningWriteEnabled: matrixWriteEnabled,
    kpiCorrectionHistory: state.kpiCorrectionHistory,
    localNotificationIntents: state.notificationIntents,
    saveLocalHierarchyGoal: async (input) => {
      const res = applyLocalSaveGoal(state, persona, input);
      if (res.ok) {
        setState(res.next);
        return {
          ok: true,
          id: res.id,
          pendingApproval: res.pendingApproval,
          pendingRevision: res.pendingRevision,
        };
      }
      return { ok: false, error: res.error };
    },
    saveLocalInitiative: async (input) => {
      const res = applyLocalSaveInitiative(state, persona, input);
      if (res.ok) {
        setState(res.next);
        return { ok: true, id: res.id };
      }
      return { ok: false, error: res.error };
    },
    createLocalUnitKpi: async (input) => {
      const res = applyLocalCreateUnitKpi(state, persona, input);
      if (res.ok) {
        setState(res.next);
        return res.seriesId;
      }
      return null;
    },
    authReady: true,
    user: { uid: persona.uid, displayName: persona.displayName, email: 'test@local.safeqms' } as any,
    userProfile: { uid: persona.uid, email: 'test@local.safeqms', displayName: persona.displayName, defaultWorkspaceId: LOCAL_HIERARCHY_WORKSPACE_ID },
    loadingWorkspace: false,
    firestoreError: null,
    clearFirestoreError: () => {},
    signInWithGoogle: async () => {},
    signOutUser: async () => {},
    workspaces: [LOCAL_HIERARCHY_WORKSPACE_DOC],
    activeWorkspace: LOCAL_HIERARCHY_WORKSPACE_DOC,
    enabledModules,
    packageTier: 'enterprise',
    isModuleEnabled: (k) => (k === 'core' ? true : Boolean(enabledModules[k])),
    updateWorkspaceModules: async () => {},
    applyPackageTier: async () => {},
    switchWorkspace: async () => {},
    createWorkspace: async () => {},
    createBlankWorkspace: async () => null,
    createWorkspaceFromWizard: async () => null,
    seedOrResetWorkspace: async () => {},
    retryWorkspaceSetup: async () => {},
    theme: 'light',
    toggleTheme: () => {},
    uiMode,
    setUiMode,
    quickCreateOpen: false,
    openQuickCreate: () => {},
    closeQuickCreate: () => {},
    route,
    routeId,
    routeGroup: 'overview',
    navigate,
    scope: 'Organization',
    year: state.reportingYear,
    setScope: async () => {},
    setYear: async () => {},
    actualRole: role,
    activeRole: role,
    isActualAdmin: false,
    setPreviewRole: () => {},
    myFocusOwner: persona.displayName,
    setMyFocusOwner: () => {},
    members: proj.legacyMembers,
    plans: proj.legacyPlans,
    goals: proj.legacyGoals,
    kpis: proj.legacyKpis,
    initiatives: proj.legacyInitiatives,
    projects: proj.legacyProjects,
    tasks: proj.legacyTasks,
    relations: proj.legacyRelations,
    kpiOwners: proj.legacyKpiOwners,
    pulseCards: proj.legacyPulseCards,
    safetyCross: [],
    blockers: proj.legacyBlockers,
    reviews: proj.legacyReviews,
    catchballs: proj.legacyCatchballs,
    approvals: proj.legacyApprovals,
    activities: proj.legacyActivities,
    isoStandards: ISO_EXAMPLE_CATALOG,
    isoCatalogSource: 'Local',
    domainSnapshot: {
      scope: 'Organization',
      year: state.reportingYear,
      activeRole: role,
      goals: proj.legacyGoals,
      kpis: proj.legacyKpis,
      initiatives: proj.legacyInitiatives,
      projects: proj.legacyProjects,
      tasks: proj.legacyTasks,
      relations: proj.legacyRelations,
      kpiOwners: proj.legacyKpiOwners,
      blockers: proj.legacyBlockers,
      reviews: proj.legacyReviews,
      catchballs: proj.legacyCatchballs,
      approvals: proj.legacyApprovals,
      isoStandards: ISO_EXAMPLE_CATALOG,
      isoCatalogSource: 'Local',
      activities: proj.legacyActivities,
    },
    dailyTier: 'tier1',
    setDailyTier: () => {},
    safetyMonth: '2027-02',
    setSafetyMonth: () => {},
    toasts: [],
    toast: () => {},
    modal: { isOpen: false, type: 'alert', title: '', message: '' },
    showModal: async () => null,
    closeModal: () => {},
    saveGoal: async () => null,
    submitGoal: async () => {},
    decideApproval: async () => {},
    revisePlan: async () => {},
    recordKpiActual: async () => {},
    updateKpiMonth: async () => {},
    createKpi: async () => null,
    commitCsvImport: async () => false,
    cycleMatrixRelation: async () => {},
    setMatrixRelationStrength: async () => {},
    editMatrixNote: async () => {},
    cycleKpiOwner: async () => {},
    setKpiOwnerStrength: async () => {},
    editKpiOwnerNote: async () => {},
    createInitiative: async () => null,
    updateInitiativeFocus: async () => {},
    createProjectA3: async () => null,
    saveProjectA3: async () => {},
    addProjectTask: async () => {},
    toggleTaskStatus: async () => true,
    createPulseCard: async () => {},
    savePulseCardDetails: async () => {},
    movePulseCardStatus: async () => {},
    togglePulseCardDone: async () => {},
    escalatePulseCard: async () => {},
    delegatePulseCard: async () => {},
    addPulseCardComment: async () => {},
    toggleSafetyDay: async () => {},
    escalateBlocker: async () => {},
    resolveBlocker: async () => {},
    reopenBlocker: async () => {},
    convertToPdcaDecision: async () => null,
    createReview: async () => null,
    toggleDecision: async () => {},
    addDecision: async () => {},
    prepareManagementReview: async () => null,
    createCatchball: async () => null,
    commentCatchball: async () => {},
    sendCatchball: async () => {},
    counterCatchball: async () => {},
    alignCatchball: async () => {},
    requestChangesCatchball: async () => {},
    submitCatchballForApproval: async () => {},
    decideCatchballApproval: async () => {},
    markActivityRead: async () => {},
    importIsoCatalog: async () => {},
    restoreDemoIso: async () => {},
    addTeamMember: async () => {},
    updateTeamMember: async () => {},
    removeTeamMember: async () => {},
    localExamplePersonas: undefined,
    selectLocalExamplePersona: (uid) => setPersonaUid(uid),
  };

  return (
    <LanguageProvider>
      <WorkspaceDataProvider value={value}>
        <WalkthroughProvider>
          <AppShell>
            {route === 'matrix' && <XMatrixPage />}
            {route === 'overview' && <OverviewPage />}
            {route === 'goalskpis' && <GoalsKpisHubPage />}
          </AppShell>
        </WalkthroughProvider>
      </WorkspaceDataProvider>
    </LanguageProvider>
  );
};

async function mount(node: React.ReactElement): Promise<Root> {
  const root = createRoot(document.getElementById('root')!);
  await act(async () => {
    root.render(node);
  });
  return root;
}

test('XM-9: X-matris · Målsättning appears in Focus mode for CEO, hidden in Base package and for Basic user', async () => {
  // CEO in Focus mode sees X-matris · Målsättning
  const r1 = await mount(<XMatrixHarness initialPersonaUid="uid_ceo" initialUiMode="focus" />);
  await waitForSelector('[data-testid="xmatrix-page"]');
  const navText = Array.from(document.querySelectorAll('nav button')).map((b) => b.textContent?.trim() || '');
  assert.ok(navText.some((txt) => /X-matris · Målsättning|X-Matrix · Goal planning/.test(txt)), `Expected X-Matrix nav label, got: ${navText.join(' | ')}`);
  await act(async () => r1.unmount());

  // Base package with xMatrix: false hides it
  const baseModules: EnabledModules = {
    dailyBoard: false,
    xMatrix: false,
    strategyA3: false,
    catchball: false,
    pdca: false,
    approvals: false,
    iso: false,
  };
  const r2 = await mount(<XMatrixHarness initialPersonaUid="uid_ceo" initialUiMode="focus" modulesOverride={baseModules} />);
  const baseNavText = Array.from(document.querySelectorAll('nav button')).map((b) => b.textContent?.trim() || '');
  assert.ok(!baseNavText.some((txt) => /X-matris|X-Matrix/.test(txt)));
  await act(async () => r2.unmount());

  // Basic user never sees X-Matrix planning entry
  const r3 = await mount(<XMatrixHarness initialPersonaUid="uid_upp_basic" initialUiMode="focus" initialRoute="goalskpis" />);
  const basicNavText = Array.from(document.querySelectorAll('nav button')).map((b) => b.textContent?.trim() || '');
  assert.ok(!basicNavText.some((txt) => /X-matris|X-Matrix/.test(txt)));
  await act(async () => r3.unmount());
});

test('XM-10: XMatrixEditorPanel opens, guards unsaved changes on Escape, and saves a new goal', async () => {
  const root = await mount(<XMatrixHarness initialPersonaUid="uid_ceo" initialScenario="oee_smed" />);
  const openBtn = await waitForSelector('[data-testid="xmatrix-open-editor-btn"]');
  await act(async () => openBtn.click());
  await waitForSelector('[data-testid="xmatrix-editor-panel"]');

  const titleInput = (await waitForSelector('[data-testid="editor-goal-title"]')) as HTMLInputElement;
  await act(async () => setReactInputValue(titleInput, 'Minska kassation till 1%'));

  // Escape triggers unsaved changes guard
  await act(async () => {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  await waitForSelector('[data-testid="xmatrix-unsaved-guard"]');

  // Save goal directly
  const saveBtn = await waitForSelector('[data-testid="editor-save-goal-btn"]');
  await act(async () => saveBtn.click());
  const feedback = await waitForSelector('[data-testid="xmatrix-editor-feedback"]');
  assert.match(feedback.textContent || '', /sparats|saved/i);
  assert.ok(!(feedback.textContent || '').includes('G_LOC_'), 'Raw technical ID should stay hidden from end users');

  await act(async () => root.unmount());
});

test('XM-11: shared workspace read-only notice displays when matrixPlanningWriteEnabled is false & Auditor has zero write buttons', async () => {
  const r1 = await mount(<XMatrixHarness initialPersonaUid="uid_ceo" matrixWriteOverride={false} />);
  await waitForSelector('[data-testid="xmatrix-readonly-notice"]');
  assert.equal(document.querySelector('[data-testid="xmatrix-open-editor-btn"]'), null);
  await act(async () => r1.unmount());

  // Auditor on GoalsKpisHubPage still has strictly 0 inputs and 0 buttons
  const r2 = await mount(<XMatrixHarness initialPersonaUid="uid_upp_auditor" initialRoute="goalskpis" />);
  const audView = await waitForSelector('[data-testid="gk-auditor-hierarchy"]');
  assert.equal(audView.querySelectorAll('input').length, 0);
  assert.equal(audView.querySelectorAll('button').length, 0);
  await act(async () => r2.unmount());
});

test('XM-12: editing an approved goal preserves active target (Rev 1) and creates a pending draft (Rev 2) until approved or rejected', () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const initial = createInitialLocalHierarchyState('oee_smed');
  const original = initial.goals.find((g) => g.id === 'G_SMED_PROD')!;
  assert.equal(original.approval, 'Approved');
  assert.equal(original.target, 30);
  assert.equal(original.revision, 1);

  // CEO edits approved target 30 -> 44
  const edited = applyLocalSaveGoal(initial, ceo, {
    id: original.id,
    unitId: original.unitId,
    title: original.title,
    horizon: 'annual',
    year: original.year,
    parentGoalId: original.parentGoalId,
    alignedStrategyGoalId: original.alignedStrategyGoalId,
    baseline: original.baseline,
    target: 44,
    unit: 'min',
    ownerName: original.ownerName,
    kpiSeriesId: original.kpiSeriesId,
  });
  assert.equal(edited.ok, true);
  if (!edited.ok) return;
  assert.equal(edited.pendingApproval, true);
  assert.equal(edited.pendingRevision, 2);

  // Active approved target MUST stay 30 min · Rev 1!
  const afterEdit = edited.next.goals.find((g) => g.id === 'G_SMED_PROD')!;
  assert.equal(afterEdit.approval, 'Approved');
  assert.equal(afterEdit.target, 30);
  assert.equal(afterEdit.revision, 1);
  assert.equal(afterEdit.pendingRevision?.status, 'Pending');
  assert.equal(afterEdit.pendingRevision?.revision, 2);
  assert.equal(afterEdit.pendingRevision?.changes.target, 44);

  const pendingApr = edited.next.approvals.find((a) => a.approval.goal === 'G_SMED_PROD' && a.approval.status === 'Pending')!;
  assert.ok(pendingApr);
  assert.equal(pendingApr.approval.revision, 2);

  // Rejecting Rev 2 leaves 30 min · Rev 1 completely untouched
  const rejected = applyLocalDecideApproval(edited.next, ceo, pendingApr.approval.id, 'Changes requested', 2, 'Håll kvar 30 min');
  assert.equal(rejected.ok, true);
  if (!rejected.ok) return;
  const afterReject = rejected.next.goals.find((g) => g.id === 'G_SMED_PROD')!;
  assert.equal(afterReject.target, 30);
  assert.equal(afterReject.revision, 1);
  assert.equal(afterReject.pendingRevision, undefined);

  // Re-propose 44 min and formally approve Rev 2 -> active becomes 44 min · Rev 2
  const edited2 = applyLocalSaveGoal(rejected.next, ceo, {
    id: original.id,
    unitId: original.unitId,
    title: original.title,
    horizon: 'annual',
    year: original.year,
    parentGoalId: original.parentGoalId,
    alignedStrategyGoalId: original.alignedStrategyGoalId,
    baseline: original.baseline,
    target: 44,
    unit: 'min',
    ownerName: original.ownerName,
    kpiSeriesId: original.kpiSeriesId,
  });
  assert.equal(edited2.ok, true);
  if (!edited2.ok) return;
  const pendingApr2 = edited2.next.approvals.find((a) => a.approval.goal === 'G_SMED_PROD' && a.approval.status === 'Pending')!;
  const approved = applyLocalDecideApproval(edited2.next, ceo, pendingApr2.approval.id, 'Approved', pendingApr2.approval.revision);
  assert.equal(approved.ok, true);
  if (!approved.ok) return;
  const afterApprove = approved.next.goals.find((g) => g.id === 'G_SMED_PROD')!;
  assert.equal(afterApprove.approval, 'Approved');
  assert.equal(afterApprove.target, 44);
  assert.equal(afterApprove.revision, 2);
  assert.equal(afterApprove.pendingRevision, undefined);
});

test('XM-13: stale or superseded approval can never overwrite a newer goal revision', () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const initial = createInitialLocalHierarchyState('oee_smed');
  const goal = initial.goals.find((g) => g.id === 'G_SMED_PROD')!;

  // First edit creates Rev 2 approval
  const e1 = applyLocalSaveGoal(initial, ceo, {
    id: goal.id,
    unitId: goal.unitId,
    title: goal.title,
    horizon: 'annual',
    year: goal.year,
    parentGoalId: goal.parentGoalId,
    alignedStrategyGoalId: goal.alignedStrategyGoalId,
    baseline: goal.baseline,
    target: 40,
    unit: 'min',
    kpiSeriesId: goal.kpiSeriesId,
  });
  assert.equal(e1.ok, true);
  if (!e1.ok) return;
  const rev2Apr = e1.next.approvals.find((a) => a.approval.goal === goal.id && a.approval.status === 'Pending')!;

  // Second edit supersedes Rev 2 approval and creates Rev 3
  const e2 = applyLocalSaveGoal(e1.next, ceo, {
    id: goal.id,
    unitId: goal.unitId,
    title: goal.title,
    horizon: 'annual',
    year: goal.year,
    parentGoalId: goal.parentGoalId,
    alignedStrategyGoalId: goal.alignedStrategyGoalId,
    baseline: goal.baseline,
    target: 36,
    unit: 'min',
    kpiSeriesId: goal.kpiSeriesId,
  });
  assert.equal(e2.ok, true);
  if (!e2.ok) return;

  const staleAttempt = applyLocalDecideApproval(e2.next, ceo, rev2Apr.approval.id, 'Approved', 2);
  assert.equal(staleAttempt.ok, false);
  const afterStale = e2.next.goals.find((g) => g.id === goal.id)!;
  assert.equal(afterStale.target, 30);
  assert.equal(afterStale.pendingRevision?.changes.target, 36);
});

test('XM-14: department director can edit own SMED goal keeping ancestor parent link, cannot edit parent or self-approve', async () => {
  const dir = getLocalPersonaByUid('uid_upp_dir');
  const initial = createInitialLocalHierarchyState('oee_smed');
  const ownGoal = initial.goals.find((g) => g.id === 'G_SMED_PROD')!;
  const parentGoal = initial.goals.find((g) => g.id === 'G_SMED_UPP')!;

  // Saving own department goal with ancestor parent link succeeds as pending revision draft
  const resOwn = applyLocalSaveGoal(initial, dir, {
    id: ownGoal.id,
    unitId: ownGoal.unitId,
    title: ownGoal.title,
    horizon: 'annual',
    year: ownGoal.year,
    parentGoalId: ownGoal.parentGoalId,
    alignedStrategyGoalId: ownGoal.alignedStrategyGoalId,
    baseline: ownGoal.baseline,
    target: 32,
    unit: 'min',
    kpiSeriesId: ownGoal.kpiSeriesId,
  });
  assert.equal(resOwn.ok, true);
  if (!resOwn.ok) return;
  assert.equal(resOwn.pendingApproval, true);

  // Director CANNOT edit upstream plant goal
  const resParent = applyLocalSaveGoal(resOwn.next, dir, {
    id: parentGoal.id,
    unitId: parentGoal.unitId,
    title: 'Försök ändra anläggningsmål',
    horizon: 'annual',
    target: 60,
  });
  assert.equal(resParent.ok, false);

  // Director CANNOT self-approve their own revision
  const apr = resOwn.next.approvals.find((a) => a.approval.goal === ownGoal.id && a.approval.status === 'Pending')!;
  const selfApprove = applyLocalDecideApproval(resOwn.next, dir, apr.approval.id, 'Approved', apr.approval.revision);
  assert.equal(selfApprove.ok, false);

  // UI check: XMatrixEditorPanel lets Department director save their own SMED goal with parent G_SMED_UPP intact
  const root = await mount(<XMatrixHarness initialPersonaUid="uid_upp_dir" initialScenario="oee_smed" />);
  const chainRows = Array.from(document.querySelectorAll('[data-testid="xmatrix-chain-view"] .divide-y > div'));
  const parentRow = chainRows.find((d) => d.textContent?.includes('Årsmål OEE 75 %'));
  assert.ok(parentRow, 'Expected upstream parent goal row');
  assert.equal(
    Array.from(parentRow.querySelectorAll('button')).some((b) => /^(Redigera|Edit)$/.test(b.textContent?.trim() || '')),
    false,
    'Upstream parent goal must not expose an Edit button for department director'
  );
  const prodRow = chainRows.find((d) => d.textContent?.includes('Ställtid 45 → 30 min med SMED'));
  const prodEditBtn = prodRow
    ? Array.from(prodRow.querySelectorAll('button')).find((b) => /^(Redigera|Edit)$/.test(b.textContent?.trim() || ''))
    : undefined;
  assert.ok(prodEditBtn, 'Expected Edit button for SMED Production goal');
  await act(async () => prodEditBtn.click());
  const targetInput = (await waitForSelector('[data-testid="editor-goal-target"]')) as HTMLInputElement;
  await act(async () => setReactInputValue(targetInput, '33'));
  const saveBtn = await waitForSelector('[data-testid="editor-save-goal-btn"]');
  await act(async () => saveBtn.click());
  const fb = await waitForSelector('[data-testid="xmatrix-editor-feedback"]');
  assert.ok(!(fb.textContent || '').includes('utanför din behöriga struktur'), `Unexpected hierarchy error: ${fb.textContent}`);
  assert.match(fb.textContent || '', /utkast|draft/i);
  await act(async () => root.unmount());
});

test('XM-15: independent scenario storage preserves saved changes across default_9 <-> oee_smed switches', () => {
  clearLocalHierarchySessionState();
  const ceo = getLocalPersonaByUid('uid_ceo');
  const bundle = createInitialLocalHierarchyBundle('default_9');

  // Record 74% OEE for Uppsala in default_9
  const updatedDefault = applyLocalUpdateKpiMonth(
    bundle.scenarios.default_9,
    ceo,
    'kser_oee_uppsala_prod_2027',
    1,
    74,
    71
  );
  assert.equal(updatedDefault.ok, true);
  if (!updatedDefault.ok) return;

  saveLocalHierarchyBundle({
    activeScenario: 'default_9',
    scenarios: {
      default_9: updatedDefault.next,
      oee_smed: bundle.scenarios.oee_smed,
    },
  });

  // Switch to oee_smed and save
  const loaded1 = loadLocalHierarchyBundle();
  saveLocalHierarchyBundle({ ...loaded1, activeScenario: 'oee_smed' });

  // Switch back to default_9 — 74% MUST still be there!
  const loaded2 = loadLocalHierarchyBundle();
  saveLocalHierarchyBundle({ ...loaded2, activeScenario: 'default_9' });
  const final = loadLocalHierarchyBundle();
  const ser = final.scenarios.default_9.kpiSeries.find((s) => s.id === 'kser_oee_uppsala_prod_2027')!;
  assert.equal(ser.values[1], 74);
});

test('XM-16: local PDCA review, blocker decision conversion, and management review draft work with role guards', () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const dir = getLocalPersonaByUid('uid_upp_dir');
  const basic = getLocalPersonaByUid('uid_upp_basic');
  const initial = createInitialLocalHierarchyState('oee_smed');

  // Create review
  const rev = applyLocalCreateReview(initial, dir, {
    title: 'Veckogenomgång SMED',
    date: '2027-02-22',
    scope: 'Department: Production',
    notes: 'Följer upp ställtid.',
  });
  assert.equal(rev.ok, true);
  if (!rev.ok) return;

  // Convert blocker to PDCA decision
  const conv = applyLocalConvertToPdcaDecision(rev.next, dir, {
    blockerId: 'BLK_SMED_01',
    targetType: 'kpi',
    targetId: 'kser_smed_changeover_upp_prod_2027',
    reviewId: rev.id,
    text: 'Montera snabbfästen vecka 9',
    owner: dir.displayName,
    due: '2027-03-05',
  });
  assert.equal(conv.ok, true);
  if (!conv.ok) return;
  assert.equal(conv.next.blockers.find((b) => b.blocker.id === 'BLK_SMED_01')?.blocker.status, 'In review');

  // Basic user cannot create review
  assert.equal(applyLocalCreateReview(conv.next, basic, { title: 'Test', date: '2027-02-22', scope: 'Organization', notes: '' }).ok, false);
  // Department director cannot prepare management review draft
  assert.equal(
    applyLocalPrepareManagementReview(conv.next, dir, {
      scope: 'Organization',
      onTrackCount: 1,
      atRiskCount: 1,
      offTrackCount: 1,
      notMeasuredCount: 0,
      openBlockers: [],
      incompleteGoalTitles: [],
      openDecisionCount: 1,
    }).ok,
    false
  );
  // CEO can prepare management review draft
  const mgmt = applyLocalPrepareManagementReview(conv.next, ceo, {
    scope: 'Organization',
    onTrackCount: 1,
    atRiskCount: 1,
    offTrackCount: 1,
    notMeasuredCount: 0,
    openBlockers: conv.next.blockers.map((b) => b.blocker),
    incompleteGoalTitles: [],
    openDecisionCount: 1,
  });
  assert.equal(mgmt.ok, true);
});

test('XM-17: readable chain view shows child initiatives on upstream plant goal and hides raw technical IDs', async () => {
  const root = await mount(<XMatrixHarness initialPersonaUid="uid_ceo" initialScenario="oee_smed" />);
  const chainView = await waitForSelector('[data-testid="xmatrix-chain-view"]');
  const text = chainView.textContent || '';

  // Raw technical IDs must NOT appear in readable chain cards
  assert.ok(!text.includes('G_SMED_UPP'), 'Expected G_SMED_UPP to be hidden');
  assert.ok(!text.includes('G_SMED_PROD'), 'Expected G_SMED_PROD to be hidden');
  assert.ok(!text.includes('kser_smed_oee_upp_prod_2027'), 'Expected raw KPI series ID to be hidden');

  // Contributing child initiative & next action must be visible
  assert.match(text, /Bidrag från underordnade mål|Contributing via child goals/);
  assert.match(text, /Nästa steg|Next action/);
  await act(async () => root.unmount());
});
