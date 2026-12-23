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
import { ApprovalsPage } from '../../src/components/pages/AlignmentPages';
import {
  ApprovalSnapshotDiff,
  HistoricalApprovalMeta,
} from '../../src/components/ui/XMatrixEditorPanel';
import {
  LOCAL_HIERARCHY_ENABLED_MODULES,
  LOCAL_HIERARCHY_SESSION_KEY,
  LOCAL_HIERARCHY_WORKSPACE_DOC,
  LOCAL_HIERARCHY_WORKSPACE_ID,
  LOCAL_ORG_UNITS,
  LocalHierarchySessionState,
  applyLocalAlignKpiFutureTargets,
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
  analyzeGoalKpiTargetAlignment,
  evaluateKpiAtMonth,
  getKpiPeriodSummary,
  makeKpiDraftKey,
  parseDecimalInput,
  resolveSeriesAnnualTargetContext,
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
  initialStateOverride?: LocalHierarchySessionState;
}> = ({
  initialPersonaUid = 'uid_ceo',
  initialRoute = 'matrix',
  initialUiMode = 'focus',
  initialScenario = 'default_9',
  modulesOverride,
  matrixWriteOverride,
  initialStateOverride,
}) => {
  const [personaUid, setPersonaUid] = useState(initialPersonaUid);
  const [route, setRoute] = useState<AppRoute>(initialRoute);
  const [routeId, setRouteId] = useState('');
  const [uiMode, setUiMode] = useState<UiMode>(initialUiMode);
  const [state, setState] = useState<LocalHierarchySessionState>(
    () => initialStateOverride || createInitialLocalHierarchyState(initialScenario)
  );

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
    alignLocalKpiFutureTargets: async (input) => {
      const res = applyLocalAlignKpiFutureTargets(state, persona, input);
      if (res.ok) {
        setState(res.next);
        return {
          ok: true,
          updatedMonthIndices: res.updatedMonthIndices,
          skippedHistoricalMonthIndices: res.skippedHistoricalMonthIndices,
        };
      }
      return { ok: false, error: res.error };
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
    decideApprovalWithRevision: async (approvalId, decision, expectedRevision, comment) => {
      const res = applyLocalDecideApproval(state, persona, approvalId, decision, expectedRevision, comment);
      if (res.ok) {
        setState(res.next);
        return { ok: true };
      }
      return { ok: false, error: res.error };
    },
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
            {route === 'approvals' && <ApprovalsPage />}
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

// -----------------------------------------------------------------------------
// Approval Integrity & Revision Regression Tests (XM-18 through XM-22)
// -----------------------------------------------------------------------------

test('XM-18: pending draft 44 followed by Catchball 32 requires explicit reconciliation and never approves 44', () => {
  const dir = getLocalPersonaByUid('uid_upp_dir');
  const ceo = getLocalPersonaByUid('uid_ceo');
  const initial = createInitialLocalHierarchyState('oee_smed');
  const goal = initial.goals.find((g) => g.id === 'G_SMED_PROD')!;
  assert.equal(goal.target, 30);
  assert.equal(goal.revision, 1);
  assert.equal(goal.approval, 'Approved');

  // Step 3: Department director creates pending change draft with target 44
  const draftRes = applyLocalSaveGoal(initial, dir, {
    id: goal.id,
    unitId: goal.unitId,
    title: goal.title,
    horizon: 'annual',
    year: goal.year,
    parentGoalId: goal.parentGoalId,
    alignedStrategyGoalId: goal.alignedStrategyGoalId,
    baseline: goal.baseline,
    target: 44,
    unit: goal.unit,
    ownerName: goal.ownerName,
    kpiSeriesId: goal.kpiSeriesId,
    resources: 'Utkast-resurs 44 min',
  });
  assert.equal(draftRes.ok, true);
  if (!draftRes.ok) return;
  const draftApproval = draftRes.next.approvals.find((a) => a.approval.goal === goal.id && a.approval.status === 'Pending')!;
  assert.equal(draftApproval.approval.proposedSnapshot?.target, 44);

  // Step 4: Director submits Catchball counterproposal of 32
  const cbThread = draftRes.next.catchballs.find((c) => c.thread.goal === goal.id)!;
  const counterRes = applyLocalCatchballUpdate(draftRes.next, dir, cbThread.thread.id, {
    status: 'Awaiting director',
    kind: 'Counterproposal',
    text: 'Motförslag 32 min med SMED-stöd',
    target: 32,
    resources: '4 h/vecka och snabbkopplingar',
    expectedRevision: cbThread.thread.revision,
  });
  assert.equal(counterRes.ok, true);
  if (!counterRes.ok) return;

  // Step 5: VD aligns at 32 min
  const cbAfterCounter = counterRes.next.catchballs.find((c) => c.thread.id === cbThread.thread.id)!;
  const alignRes = applyLocalCatchballUpdate(counterRes.next, ceo, cbThread.thread.id, {
    status: 'Aligned',
    kind: 'Aligned',
    text: 'Enade på 32 min',
    target: 32,
    resources: '4 h/vecka och snabbkopplingar',
    expectedRevision: cbAfterCounter.thread.revision,
  });
  assert.equal(alignRes.ok, true);
  if (!alignRes.ok) return;

  // Step 6a: Submitting without reconciliation MUST be blocked as conflict (never silently merge/overwrite)
  const blockedSubmit = applyLocalSubmitApproval(alignRes.next, ceo, goal.id, cbThread.thread.id);
  assert.equal(blockedSubmit.ok, false);
  if (!blockedSubmit.ok) {
    assert.equal(blockedSubmit.conflict?.kind, 'pending_draft');
    assert.equal(blockedSubmit.conflict?.existingTarget, 44);
    assert.equal(blockedSubmit.conflict?.proposedTarget, 32);
    assert.ok(blockedSubmit.conflict?.conflictingFields.includes('target'));
  }

  // Step 6b: Explicit reconciliation supersedes the 44 draft with a traceable audit entry
  const submitRes = applyLocalSubmitApproval(alignRes.next, ceo, goal.id, cbThread.thread.id, {
    reconcile: 'supersede_pending_draft',
  });
  assert.equal(submitRes.ok, true);
  if (!submitRes.ok) return;

  const supersededDraft = submitRes.next.approvals.find((a) => a.approval.id === draftApproval.approval.id)!;
  assert.equal(supersededDraft.approval.status, 'Superseded');
  assert.ok(supersededDraft.approval.supersededReason);

  const cbApproval = submitRes.next.approvals.find((a) => a.approval.id === submitRes.approvalId)!;
  assert.equal(cbApproval.approval.proposedTarget, 32);
  assert.equal(cbApproval.approval.proposedSnapshot?.target, 32);
  assert.equal(cbApproval.approval.proposedSnapshot?.resources, '4 h/vecka och snabbkopplingar');

  // Traceable reconciliation log entry exists
  assert.ok(
    submitRes.next.goalRevisions.some((r) => r.goalId === goal.id && r.summary.includes('44') && r.summary.includes('32')),
    'Expected traceable reconciliation entry in goalRevisions'
  );

  // Even attempting to approve a crafted Catchball approval while a stale pending draft exists MUST be blocked
  const tamperedState: LocalHierarchySessionState = {
    ...submitRes.next,
    goals: submitRes.next.goals.map((g) =>
      g.id === goal.id ? { ...g, pendingRevision: draftRes.next.goals.find((x) => x.id === goal.id)!.pendingRevision } : g
    ),
  };
  const blockedApprove = applyLocalDecideApproval(tamperedState, ceo, submitRes.approvalId, 'Approved', cbApproval.approval.revision);
  assert.equal(blockedApprove.ok, false);

  // Step 8: VD approves the reconciled Catchball proposal -> strictly 32 min, NEVER 44 min!
  const approveRes = applyLocalDecideApproval(submitRes.next, ceo, submitRes.approvalId, 'Approved', cbApproval.approval.revision);
  assert.equal(approveRes.ok, true);
  if (!approveRes.ok) return;

  const finalGoal = approveRes.next.goals.find((g) => g.id === goal.id)!;
  const finalApproval = approveRes.next.approvals.find((a) => a.approval.id === submitRes.approvalId)!;
  assert.equal(finalGoal.target, 32);
  assert.equal(finalGoal.resources, '4 h/vecka och snabbkopplingar');
  assert.equal(finalGoal.approvedSnapshot?.target, 32);
  assert.equal(finalApproval.approval.approvedSnapshot?.target, 32);
  assert.equal(finalGoal.pendingRevision, undefined);
  assert.ok((finalGoal.revision || 0) > 1);
  assert.equal(finalGoal.approvedHistory?.find((h) => h.revision === 1)?.target, 30);
});

test('XM-19: approved Catchball target change from 30 to 32 increments approved revision from 1 to 2', () => {
  const dir = getLocalPersonaByUid('uid_upp_dir');
  const ceo = getLocalPersonaByUid('uid_ceo');
  const initial = createInitialLocalHierarchyState('oee_smed');
  const goal = initial.goals.find((g) => g.id === 'G_SMED_PROD')!;
  assert.equal(goal.target, 30);
  assert.equal(goal.revision, 1);

  const cbThread = initial.catchballs.find((c) => c.thread.goal === goal.id)!;
  const counterRes = applyLocalCatchballUpdate(initial, dir, cbThread.thread.id, {
    status: 'Awaiting director',
    kind: 'Counterproposal',
    text: 'Justera till 32 min',
    target: 32,
    resources: goal.resources,
    expectedRevision: cbThread.thread.revision,
  });
  assert.equal(counterRes.ok, true);
  if (!counterRes.ok) return;

  const cbAfterCounter = counterRes.next.catchballs.find((c) => c.thread.id === cbThread.thread.id)!;
  const alignRes = applyLocalCatchballUpdate(counterRes.next, ceo, cbThread.thread.id, {
    status: 'Aligned',
    kind: 'Aligned',
    text: 'Godkänt förhandlingsförslag 32 min',
    target: 32,
    resources: goal.resources,
    expectedRevision: cbAfterCounter.thread.revision,
  });
  assert.equal(alignRes.ok, true);
  if (!alignRes.ok) return;

  const submitRes = applyLocalSubmitApproval(alignRes.next, ceo, goal.id, cbThread.thread.id);
  assert.equal(submitRes.ok, true);
  if (!submitRes.ok) return;

  const pendingApr = submitRes.next.approvals.find((a) => a.approval.id === submitRes.approvalId)!;
  assert.equal(pendingApr.approval.revision, 2);
  assert.equal(pendingApr.approval.baseApprovedRevision, 1);

  const approveRes = applyLocalDecideApproval(submitRes.next, ceo, submitRes.approvalId, 'Approved', 2);
  assert.equal(approveRes.ok, true);
  if (!approveRes.ok) return;

  const updated = approveRes.next.goals.find((g) => g.id === goal.id)!;
  assert.equal(updated.target, 32);
  assert.equal(updated.revision, 2);
  assert.equal(updated.approvedSnapshot?.revision, 2);
  assert.equal(updated.approvedSnapshot?.target, 32);
  // Prior Rev 1 snapshot preserved in approvedHistory
  assert.equal(updated.approvedHistory?.length, 1);
  assert.equal(updated.approvedHistory?.[0].revision, 1);
  assert.equal(updated.approvedHistory?.[0].target, 30);

  // Stale decision against Rev 1-based approval or already-approved record is rejected
  const replay = applyLocalDecideApproval(approveRes.next, ceo, submitRes.approvalId, 'Approved', 2);
  assert.equal(replay.ok, false);
});

test('XM-20: conflicting resource, target, owner, and baseline changes require explicit reconciliation in both directions', () => {
  const dir = getLocalPersonaByUid('uid_upp_dir');
  const ceo = getLocalPersonaByUid('uid_ceo');
  const initial = createInitialLocalHierarchyState('oee_smed');
  const goal = initial.goals.find((g) => g.id === 'G_SMED_PROD')!;

  // Case A: Draft changes target + resources + baseline + owner, then Catchball proposes different target + resources
  const draft = applyLocalSaveGoal(initial, dir, {
    id: goal.id,
    unitId: goal.unitId,
    title: goal.title,
    horizon: 'annual',
    year: goal.year,
    parentGoalId: goal.parentGoalId,
    alignedStrategyGoalId: goal.alignedStrategyGoalId,
    baseline: 48,
    target: 38,
    unit: 'min',
    ownerName: 'Ny Ägare AB',
    kpiSeriesId: goal.kpiSeriesId,
    resources: 'Draft-team 2 h/v',
  });
  assert.equal(draft.ok, true);
  if (!draft.ok) return;

  const cbThread = draft.next.catchballs.find((c) => c.thread.goal === goal.id)!;
  const cbUpd = applyLocalCatchballUpdate(draft.next, dir, cbThread.thread.id, {
    status: 'Aligned',
    kind: 'Aligned',
    text: 'Catchball överenskommelse',
    target: 31,
    resources: 'Catchball-team 6 h/v',
    expectedRevision: cbThread.thread.revision,
  });
  assert.equal(cbUpd.ok, true);
  if (!cbUpd.ok) return;

  const conflictA = applyLocalSubmitApproval(cbUpd.next, ceo, goal.id, cbThread.thread.id);
  assert.equal(conflictA.ok, false);
  if (!conflictA.ok) {
    assert.ok(conflictA.conflict?.conflictingFields.includes('target'));
    assert.ok(conflictA.conflict?.conflictingFields.includes('resources'));
    assert.ok(conflictA.conflict?.conflictingFields.includes('baseline'));
    assert.ok(conflictA.conflict?.conflictingFields.includes('ownerName'));
  }

  // Case B: Active Pending Catchball approval blocks conflicting draft edit unless explicitly reconciled
  const cbClean = applyLocalCatchballUpdate(initial, dir, cbThread.thread.id, {
    status: 'Aligned',
    kind: 'Aligned',
    text: 'Catchball 31 min',
    target: 31,
    resources: 'Catchball-team 6 h/v',
    expectedRevision: cbThread.thread.revision,
  });
  assert.equal(cbClean.ok, true);
  if (!cbClean.ok) return;
  const cbSub = applyLocalSubmitApproval(cbClean.next, ceo, goal.id, cbThread.thread.id);
  assert.equal(cbSub.ok, true);
  if (!cbSub.ok) return;

  const conflictB = applyLocalSaveGoal(cbSub.next, dir, {
    id: goal.id,
    unitId: goal.unitId,
    title: goal.title,
    horizon: 'annual',
    year: goal.year,
    parentGoalId: goal.parentGoalId,
    alignedStrategyGoalId: goal.alignedStrategyGoalId,
    baseline: goal.baseline,
    target: 39,
    unit: 'min',
    ownerName: goal.ownerName,
    kpiSeriesId: goal.kpiSeriesId,
    resources: 'Annan resurs 1 h/v',
  });
  assert.equal(conflictB.ok, false);
  if (!conflictB.ok) {
    assert.equal(conflictB.conflict?.kind, 'pending_catchball_approval');
    assert.ok(conflictB.conflict?.conflictingFields.includes('target'));
    assert.ok(conflictB.conflict?.conflictingFields.includes('resources'));
  }

  // Explicit reconciliation supersedes Catchball approval with traceable log
  const reconciledB = applyLocalSaveGoal(
    cbSub.next,
    dir,
    {
      id: goal.id,
      unitId: goal.unitId,
      title: goal.title,
      horizon: 'annual',
      year: goal.year,
      parentGoalId: goal.parentGoalId,
      alignedStrategyGoalId: goal.alignedStrategyGoalId,
      baseline: goal.baseline,
      target: 39,
      unit: 'min',
      ownerName: goal.ownerName,
      kpiSeriesId: goal.kpiSeriesId,
      resources: 'Annan resurs 1 h/v',
    },
    { reconcile: 'supersede_catchball_approval' }
  );
  assert.equal(reconciledB.ok, true);
  if (!reconciledB.ok) return;
  assert.equal(reconciledB.next.approvals.find((a) => a.approval.id === cbSub.approvalId)?.approval.status, 'Superseded');
});

test('XM-21: rejecting or superseding a proposal preserves the previously approved target, snapshot, and controlled fields', () => {
  const dir = getLocalPersonaByUid('uid_upp_dir');
  const ceo = getLocalPersonaByUid('uid_ceo');
  const initial = createInitialLocalHierarchyState('oee_smed');
  const goalBefore = initial.goals.find((g) => g.id === 'G_SMED_PROD')!;

  // 1. Draft changes target, resources, owner, baseline, planWhat, evaluation -> rejected
  const draft1 = applyLocalSaveGoal(initial, dir, {
    id: goalBefore.id,
    unitId: goalBefore.unitId,
    title: 'Ny titel som ska avslås',
    horizon: 'annual',
    year: goalBefore.year,
    parentGoalId: goalBefore.parentGoalId,
    alignedStrategyGoalId: goalBefore.alignedStrategyGoalId,
    baseline: 50,
    target: 41,
    unit: 'min',
    ownerName: 'Temp Ägare',
    kpiSeriesId: goalBefore.kpiSeriesId,
    resources: 'Avslagen resurs',
    planWhat: 'Avslagen plan',
    evaluation: 'Avslagen utvärdering',
  });
  assert.equal(draft1.ok, true);
  if (!draft1.ok) return;
  const apr1 = draft1.next.approvals.find((a) => a.approval.goal === goalBefore.id && a.approval.status === 'Pending')!;
  const rej1 = applyLocalDecideApproval(draft1.next, ceo, apr1.approval.id, 'Changes requested', apr1.approval.revision, 'Behåll rev 1');
  assert.equal(rej1.ok, true);
  if (!rej1.ok) return;

  const afterReject = rej1.next.goals.find((g) => g.id === goalBefore.id)!;
  assert.equal(afterReject.title, goalBefore.title);
  assert.equal(afterReject.target, 30);
  assert.equal(afterReject.baseline, goalBefore.baseline);
  assert.equal(afterReject.resources, goalBefore.resources);
  assert.equal(afterReject.ownerName, goalBefore.ownerName);
  assert.equal(afterReject.planWhat, goalBefore.planWhat);
  assert.equal(afterReject.evaluation, goalBefore.evaluation);
  assert.equal(afterReject.revision, 1);
  assert.equal(afterReject.approvedSnapshot?.target, 30);
  assert.equal(afterReject.approvedSnapshot?.revision, 1);
  assert.equal(afterReject.pendingRevision, undefined);

  // 2. Draft superseded by another draft -> original approved record stays completely intact until formal approval
  const draft2 = applyLocalSaveGoal(rej1.next, dir, {
    id: goalBefore.id,
    unitId: goalBefore.unitId,
    title: goalBefore.title,
    horizon: 'annual',
    year: goalBefore.year,
    parentGoalId: goalBefore.parentGoalId,
    alignedStrategyGoalId: goalBefore.alignedStrategyGoalId,
    baseline: goalBefore.baseline,
    target: 35,
    unit: 'min',
    ownerName: goalBefore.ownerName,
    kpiSeriesId: goalBefore.kpiSeriesId,
    resources: 'Utkast 2 resurs',
  });
  assert.equal(draft2.ok, true);
  if (!draft2.ok) return;
  const draft3 = applyLocalSaveGoal(draft2.next, dir, {
    id: goalBefore.id,
    unitId: goalBefore.unitId,
    title: goalBefore.title,
    horizon: 'annual',
    year: goalBefore.year,
    parentGoalId: goalBefore.parentGoalId,
    alignedStrategyGoalId: goalBefore.alignedStrategyGoalId,
    baseline: goalBefore.baseline,
    target: 33,
    unit: 'min',
    ownerName: goalBefore.ownerName,
    kpiSeriesId: goalBefore.kpiSeriesId,
    resources: 'Utkast 3 resurs',
  });
  assert.equal(draft3.ok, true);
  if (!draft3.ok) return;

  const afterSupersede = draft3.next.goals.find((g) => g.id === goalBefore.id)!;
  assert.equal(afterSupersede.target, 30);
  assert.equal(afterSupersede.resources, goalBefore.resources);
  assert.equal(afterSupersede.revision, 1);
  assert.equal(afterSupersede.approvedSnapshot?.target, 30);
  assert.equal(draft3.next.approvals.some((a) => a.approval.status === 'Superseded'), true);
});

test('XM-22: approval preview values in editor match exact immutable snapshot applied on approval', async () => {
  const dir = getLocalPersonaByUid('uid_upp_dir');
  const ceo = getLocalPersonaByUid('uid_ceo');
  const initial = createInitialLocalHierarchyState('oee_smed');
  const goal = initial.goals.find((g) => g.id === 'G_SMED_PROD')!;

  const cbThread = initial.catchballs.find((c) => c.thread.goal === goal.id)!;
  const cbUpd = applyLocalCatchballUpdate(initial, dir, cbThread.thread.id, {
    status: 'Aligned',
    kind: 'Aligned',
    text: 'Överenskommet mål 32 min',
    target: 32,
    resources: 'SMED-vagn + 5 h/vecka',
    expectedRevision: cbThread.thread.revision,
  });
  assert.equal(cbUpd.ok, true);
  if (!cbUpd.ok) return;

  const sub = applyLocalSubmitApproval(cbUpd.next, ceo, goal.id, cbThread.thread.id);
  assert.equal(sub.ok, true);
  if (!sub.ok) return;
  const pendingApr = sub.next.approvals.find((a) => a.approval.id === sub.approvalId)!.approval;

  // Domain check: preview matches resulting approved snapshot exactly
  const decided = applyLocalDecideApproval(sub.next, ceo, pendingApr.id, 'Approved', pendingApr.revision);
  assert.equal(decided.ok, true);
  if (!decided.ok) return;
  const decidedGoal = decided.next.goals.find((g) => g.id === goal.id)!;
  const decidedApr = decided.next.approvals.find((a) => a.approval.id === pendingApr.id)!.approval;
  assert.equal(decidedGoal.approvedSnapshot?.title, pendingApr.proposedSnapshot?.title);
  assert.equal(decidedGoal.approvedSnapshot?.target, pendingApr.proposedSnapshot?.target);
  assert.equal(decidedGoal.approvedSnapshot?.baseline, pendingApr.proposedSnapshot?.baseline);
  assert.equal(decidedGoal.approvedSnapshot?.unit, pendingApr.proposedSnapshot?.unit);
  assert.equal(decidedGoal.approvedSnapshot?.resources, pendingApr.proposedSnapshot?.resources);
  assert.equal(decidedGoal.approvedSnapshot?.ownerName, pendingApr.proposedSnapshot?.ownerName);
  assert.equal(decidedApr.approvedSnapshot?.target, pendingApr.proposedSnapshot?.target);
  assert.equal(decidedApr.approvedSnapshot?.resources, pendingApr.proposedSnapshot?.resources);

  // Rendered UI check: approval preview card shows exact values before clicking Approve, and approves them cleanly
  const root = await mount(
    <XMatrixHarness initialPersonaUid="uid_ceo" initialScenario="oee_smed" initialStateOverride={sub.next} />
  );
  const chainRows = Array.from(document.querySelectorAll('[data-testid="xmatrix-chain-view"] .divide-y > div'));
  const prodRow = chainRows.find((d) => d.textContent?.includes('Ställtid 45 → 30 min med SMED'));
  const cbBtn = prodRow
    ? Array.from(prodRow.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Catchball')
    : undefined;
  assert.ok(cbBtn, 'Expected Catchball button on SMED Production goal');
  await act(async () => cbBtn.click());

  const card = await waitForSelector(`[data-testid="editor-approval-card-${pendingApr.id}"]`);
  const cardText = card.textContent || '';
  assert.match(cardText, /32 min/);
  assert.match(cardText, /SMED-vagn \+ 5 h\/vecka/);
  assert.match(cardText, /Revision 2/);
  assert.match(cardText, /Catchball/);

  const approveBtn = await waitForSelector(`[data-testid="editor-approve-btn-${pendingApr.id}"]`);
  await act(async () => approveBtn.click());

  const updatedBanner = await waitForSelector('[data-testid="xmatrix-revision-banner"]');
  assert.match(updatedBanner.textContent || '', /Rev 2/);
  assert.match(updatedBanner.textContent || '', /32 min/);
  await act(async () => root.unmount());
});

// -----------------------------------------------------------------------------
// Traceability & Historical Approval Integrity Tests (XM-23 through XM-25)
// -----------------------------------------------------------------------------

test('XM-23: changed implementation plan (planWhat) and due date (planDue) are visible before approval and match applied snapshot', async () => {
  const dir = getLocalPersonaByUid('uid_upp_dir');
  const initial = createInitialLocalHierarchyState('oee_smed');
  const goal = initial.goals.find((g) => g.id === 'G_SMED_PROD')!;

  const newPlan = 'Inför förberedelsechecklista + SMED-workshops vecka 12–16 på Linje 1.';
  const newDue = '2027-11-15';
  const draftRes = applyLocalSaveGoal(initial, dir, {
    id: goal.id,
    unitId: goal.unitId,
    title: goal.title,
    horizon: 'annual',
    year: goal.year,
    parentGoalId: goal.parentGoalId,
    alignedStrategyGoalId: goal.alignedStrategyGoalId,
    baseline: goal.baseline,
    target: 28,
    unit: 'min',
    ownerName: goal.ownerName,
    kpiSeriesId: goal.kpiSeriesId,
    resources: goal.resources,
    planWhat: newPlan,
    planDue: newDue,
    evaluation: goal.evaluation,
  });
  assert.equal(draftRes.ok, true);
  if (!draftRes.ok) return;

  const pendingApr = draftRes.next.approvals.find((a) => a.approval.goal === goal.id && a.approval.status === 'Pending')!.approval;
  assert.equal(pendingApr.currentSnapshot?.planWhat, goal.planWhat);
  assert.equal(pendingApr.currentSnapshot?.planDue, goal.planDue);
  assert.equal(pendingApr.proposedSnapshot?.planWhat, newPlan);
  assert.equal(pendingApr.proposedSnapshot?.planDue, newDue);

  // Rendered UI check as VD: planWhat, planDue, and target changes MUST be visible before approval
  const root = await mount(
    <XMatrixHarness initialPersonaUid="uid_ceo" initialScenario="oee_smed" initialStateOverride={draftRes.next} />
  );
  const chainRows = Array.from(document.querySelectorAll('[data-testid="xmatrix-chain-view"] .divide-y > div'));
  const prodRow = chainRows.find((d) => d.textContent?.includes('Ställtid 45 → 30 min med SMED'));
  const cbBtn = prodRow
    ? Array.from(prodRow.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Catchball')
    : undefined;
  assert.ok(cbBtn, 'Expected Catchball button');
  await act(async () => cbBtn.click());

  const diffEl = await waitForSelector(`[data-testid="editor-approval-diff-${pendingApr.id}"]`);
  const diffText = diffEl.textContent || '';
  assert.match(diffText, /Genomförandeplan|Implementation plan/);
  assert.ok(diffText.includes(goal.planWhat || ''), 'Current planWhat must be displayed');
  assert.ok(diffText.includes(newPlan), 'Proposed planWhat must be displayed');
  assert.match(diffText, /Måldatum|Due date/);
  assert.ok(diffText.includes(goal.planDue || ''), 'Current planDue must be displayed');
  assert.ok(diffText.includes(newDue), 'Proposed planDue must be displayed');

  const approveBtn = await waitForSelector(`[data-testid="editor-approve-btn-${pendingApr.id}"]`);
  await act(async () => approveBtn.click());

  // Verify active approval metadata shows verified formal approval (not reconstructed)
  const metaEl = await waitForSelector('[data-testid="xmatrix-active-approval-meta"]');
  assert.match(metaEl.textContent || '', /Verifierat formellt godkännande|Verified formal approval/);
  assert.match(metaEl.textContent || '', /Henrik/);

  // Domain check: applied snapshot matches preview
  const ceo = getLocalPersonaByUid('uid_ceo');
  const approvedState = applyLocalDecideApproval(draftRes.next, ceo, pendingApr.id, 'Approved', pendingApr.revision);
  assert.equal(approvedState.ok, true);
  if (approvedState.ok) {
    const gAfter = approvedState.next.goals.find((g) => g.id === goal.id)!;
    assert.equal(gAfter.planWhat, newPlan);
    assert.equal(gAfter.planDue, newDue);
    assert.equal(gAfter.target, 28);
    assert.equal(gAfter.approvedSnapshot?.planWhat, newPlan);
    assert.equal(gAfter.approvedSnapshot?.planDue, newDue);
    assert.equal(gAfter.approvedSnapshot?.provenance, 'verified_approval');
  }
  await act(async () => root.unmount());
});

test('XM-24: historical records without approval metadata never fabricate approver identity or approval date', async () => {
  const dir = getLocalPersonaByUid('uid_upp_dir');
  const ceo = getLocalPersonaByUid('uid_ceo');
  const initial = createInitialLocalHierarchyState('oee_smed');
  const goal = initial.goals.find((g) => g.id === 'G_SMED_PROD')!;
  assert.equal(goal.approvedSnapshot, undefined);

  // 1. Draft save reconstructs missing historical snapshot WITHOUT ownerName or today's date
  const draftRes = applyLocalSaveGoal(initial, dir, {
    id: goal.id,
    unitId: goal.unitId,
    title: goal.title,
    horizon: 'annual',
    year: goal.year,
    parentGoalId: goal.parentGoalId,
    alignedStrategyGoalId: goal.alignedStrategyGoalId,
    baseline: goal.baseline,
    target: 34,
    unit: 'min',
    ownerName: goal.ownerName,
    kpiSeriesId: goal.kpiSeriesId,
  });
  assert.equal(draftRes.ok, true);
  if (!draftRes.ok) return;

  const afterDraft = draftRes.next.goals.find((g) => g.id === goal.id)!;
  assert.equal(afterDraft.approvedSnapshot?.provenance, 'reconstructed_historical');
  assert.equal(afterDraft.approvedSnapshot?.approvedBy, undefined);
  assert.equal(afterDraft.approvedSnapshot?.approvedAt, undefined);
  assert.notEqual(afterDraft.approvedSnapshot?.approvedBy, goal.ownerName);

  // 2. Direct Catchball approval archives Rev 1 WITHOUT ownerName or planDue as approval date
  const cbThread = initial.catchballs.find((c) => c.thread.goal === goal.id)!;
  const cbUpd = applyLocalCatchballUpdate(initial, dir, cbThread.thread.id, {
    status: 'Aligned',
    kind: 'Aligned',
    text: 'Catchball 32 min',
    target: 32,
    resources: goal.resources,
    expectedRevision: cbThread.thread.revision,
  });
  assert.equal(cbUpd.ok, true);
  if (!cbUpd.ok) return;
  const sub = applyLocalSubmitApproval(cbUpd.next, ceo, goal.id, cbThread.thread.id);
  assert.equal(sub.ok, true);
  if (!sub.ok) return;
  const appr = applyLocalDecideApproval(sub.next, ceo, sub.approvalId, 'Approved', 2);
  assert.equal(appr.ok, true);
  if (!appr.ok) return;

  const updated = appr.next.goals.find((g) => g.id === goal.id)!;
  const rev1Archived = updated.approvedHistory?.find((h) => h.revision === 1)!;
  assert.equal(rev1Archived.provenance, 'reconstructed_historical');
  assert.equal(rev1Archived.approvedBy, undefined);
  assert.equal(rev1Archived.approvedAt, undefined);
  assert.notEqual(rev1Archived.approvedAt, goal.planDue);

  // Rev 2 itself IS a verified formal approval with real approver & timestamp
  assert.equal(updated.approvedSnapshot?.provenance, 'verified_approval');
  assert.equal(updated.approvedSnapshot?.approvedBy, ceo.displayName);
  assert.ok(updated.approvedSnapshot?.approvedAt);

  // 3. UI rendering displays "Ej dokumenterat" / "Not recorded" and distinguishes reconstructed records
  const r = await mount(
    <LanguageProvider>
      <HistoricalApprovalMeta snapshot={rev1Archived} testId="hist-meta-test" />
    </LanguageProvider>
  );
  const el = await waitForSelector('[data-testid="hist-meta-test"]');
  assert.match(el.textContent || '', /Rekonstruerad historisk post|Reconstructed historical record/);
  assert.match(el.textContent || '', /Ej dokumenterat|Not recorded/);
  assert.ok(!(el.textContent || '').includes(goal.planDue || '___'));
  assert.ok(!(el.textContent || '').includes(goal.ownerName || '___'));
  await act(async () => r.unmount());
});

test('XM-25: ApprovalSnapshotDiff highlights changed, unchanged, added, and removed controlled values', async () => {
  const r = await mount(
    <LanguageProvider>
      <ApprovalSnapshotDiff
        testId="diff-matrix-test"
        current={{
          title: 'SMED Linje 1',
          target: 30,
          baseline: 45,
          unit: 'min',
          ownerName: 'Karin',
          resources: 'Verktygsvagn',
          planWhat: 'Gammal genomförandeplan',
          planDue: '2027-09-30',
          evaluation: 'Månadsvis i Bowling Chart',
        }}
        proposed={{
          title: 'SMED Linje 1',
          target: 28,
          baseline: 45,
          unit: 'min',
          ownerName: 'Karin',
          resources: 'Verktygsvagn + snabbkoppling',
          planWhat: '',
          planDue: '2027-10-31',
          evaluation: 'Månadsvis i Bowling Chart',
          endYear: '2028',
        }}
      />
    </LanguageProvider>
  );

  const rootEl = await waitForSelector('[data-testid="diff-matrix-test"]');
  const statusOf = (field: string) =>
    rootEl.querySelector(`[data-diff-field="${field}"]`)?.getAttribute('data-diff-status');

  assert.equal(statusOf('title'), 'unchanged');
  assert.equal(statusOf('baseline'), 'unchanged');
  assert.equal(statusOf('unit'), 'unchanged');
  assert.equal(statusOf('ownerName'), 'unchanged');
  assert.equal(statusOf('evaluation'), 'unchanged');
  assert.equal(statusOf('target'), 'changed');
  assert.equal(statusOf('resources'), 'changed');
  assert.equal(statusOf('planDue'), 'changed');
  assert.equal(statusOf('planWhat'), 'removed');
  assert.equal(statusOf('endYear'), 'added');

  // Explicit removed value label must appear for planWhat
  const planWhatEl = rootEl.querySelector('[data-diff-field="planWhat"]')!;
  assert.ok((planWhatEl.textContent || '').includes('Gammal genomförandeplan'));
  assert.match(planWhatEl.textContent || '', /Borttagen|Removed/);

  await act(async () => r.unmount());
});

// -----------------------------------------------------------------------------
// Phase 8: Final Correction & End-to-End Acceptance Tests (XM-26 through XM-29)
// -----------------------------------------------------------------------------

test('XM-26: end-to-end OEE/SMED acceptance test preserves chain consistency, append-only revisions, and intact default_9', async () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const dir = getLocalPersonaByUid('uid_upp_dir');

  // Start clean bundle containing BOTH default_9 and oee_smed
  const bundle = createInitialLocalHierarchyBundle('oee_smed');
  let state = bundle.scenarios.oee_smed;

  // 1. Strategy 85% OEE -> Annual plant goal 75% (from 65%) -> Dept SMED 45 -> 30 min
  const strat = state.goals.find((g) => g.id === 'G_SMED_ORG')!;
  const plant = state.goals.find((g) => g.id === 'G_SMED_UPP')!;
  const dept = state.goals.find((g) => g.id === 'G_SMED_PROD')!;
  assert.equal(strat.target, 85);
  assert.equal(plant.baseline, 65);
  assert.equal(plant.target, 75);
  assert.equal(dept.baseline, 45);
  assert.equal(dept.target, 30);
  assert.equal(dept.parentGoalId, 'G_SMED_UPP');
  assert.equal(plant.parentGoalId, 'G_SMED_ORG');

  // 2. KPI (lower is better, min) & primary owner verified
  const kpiSeries = state.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')!;
  const kpiDef = state.kpiDefinitions.find((d) => d.id === kpiSeries.definitionId)!;
  assert.equal(kpiDef.direction, 'lower');
  assert.equal(kpiDef.unit, 'min');
  assert.ok(dept.ownerName);
  assert.ok(state.kpiOwners.some((o) => o.kpi === kpiSeries.id && o.strength === 2));

  // 3. Catchball counterproposal (32 min) -> VD aligns -> formal approval (rev 1 -> rev 2)
  const cbThread = state.catchballs.find((c) => c.thread.goal === dept.id)!;
  const counterRes = applyLocalCatchballUpdate(state, dir, cbThread.thread.id, {
    status: 'Awaiting director',
    kind: 'Counterproposal',
    text: 'Behöver 32 min under inkörning av snabbfästen.',
    target: 32,
    resources: 'SMED-stöd 4h/vecka',
    expectedRevision: cbThread.thread.revision,
  });
  assert.equal(counterRes.ok, true);
  if (!counterRes.ok) return;
  state = counterRes.next;

  const alignRes = applyLocalCatchballUpdate(state, ceo, cbThread.thread.id, {
    status: 'Aligned',
    kind: 'Alignment',
    text: 'Godkänt att gå vidare till formellt beslut på 32 min.',
    expectedRevision: state.catchballs.find((c) => c.thread.id === cbThread.thread.id)!.thread.revision,
  });
  assert.equal(alignRes.ok, true);
  if (!alignRes.ok) return;
  state = alignRes.next;

  const revisionsBeforeApprove = state.goalRevisions.map((r) => ({ ...r }));
  const submitRes = applyLocalSubmitApproval(state, dir, dept.id, cbThread.thread.id);
  assert.equal(submitRes.ok, true);
  if (!submitRes.ok) return;
  state = submitRes.next;

  const approveRes = applyLocalDecideApproval(state, ceo, submitRes.approvalId, 'Approved', 2, 'Formellt beslut 32 min');
  assert.equal(approveRes.ok, true);
  if (!approveRes.ok) return;
  state = approveRes.next;

  const approvedDept = state.goals.find((g) => g.id === 'G_SMED_PROD')!;
  assert.equal(approvedDept.target, 32);
  assert.equal(approvedDept.revision, 2);
  assert.equal(approvedDept.approvedHistory?.find((h) => h.revision === 1)?.target, 30);
  assert.equal(approvedDept.approvedSnapshot?.provenance, 'verified_approval');
  assert.equal(approvedDept.approvedSnapshot?.approvedBy, ceo.displayName);

  // Revision history must be strictly append-only (no prior entry mutated or dropped)
  for (const prev of revisionsBeforeApprove) {
    const match = state.goalRevisions.find((r) => r.id === prev.id);
    assert.deepEqual(match, prev);
  }
  assert.ok(state.goalRevisions.length >= revisionsBeforeApprove.length);

  // 4. Off-track result (38 min vs 32 min target)
  const offRes = applyLocalUpdateKpiMonth(state, dir, kpiSeries.id, 1, 38, 32, 'Ställtid över mål i februari');
  assert.equal(offRes.ok, true);
  if (!offRes.ok) return;
  state = offRes.next;

  const febAfter = state.kpiSeries.find((s) => s.id === kpiSeries.id)!;
  const offEval = evaluateKpiAtMonth(
    { values: febAfter.values, targets: febAfter.targets, direction: kpiDef.direction, tolerance: kpiDef.tolerance, unit: kpiDef.unit },
    1
  );
  assert.equal(offEval.label, 'Off track');

  // 5. PDCA review + blocker conversion + linked A3 project
  const revRes = applyLocalCreateReview(state, dir, {
    title: 'PDCA-genomgång SMED',
    date: '2027-02-25',
    scope: 'Department: Production',
    notes: 'Utreder avvikelse 38 min mot 32 min.',
  });
  assert.equal(revRes.ok, true);
  if (!revRes.ok) return;
  state = revRes.next;

  const convRes = applyLocalConvertToPdcaDecision(state, dir, {
    blockerId: 'BLK_SMED_01',
    targetType: 'kpi',
    targetId: kpiSeries.id,
    reviewId: revRes.id,
    text: 'Montera snabbfästen och färgkodade distanser på Linje 1',
    owner: dir.displayName,
    due: '2027-03-10',
  });
  assert.equal(convRes.ok, true);
  if (!convRes.ok) return;
  state = convRes.next;
  assert.equal(state.blockers.find((b) => b.blocker.id === 'BLK_SMED_01')?.blocker.status, 'In review');
  const a3 = state.projects.find((p) => p.project.id === 'PRJ_SMED_A3');
  assert.ok(a3);
  assert.equal(a3.project.initiative, 'INIT_SMED_01');

  // 6. Verified effect in March (29 min vs 32 min target -> On track)
  const effRes = applyLocalUpdateKpiMonth(state, dir, kpiSeries.id, 2, 29, 32, 'Verifierad effekt efter SMED-åtgärd');
  assert.equal(effRes.ok, true);
  if (!effRes.ok) return;
  state = effRes.next;

  const marAfter = state.kpiSeries.find((s) => s.id === kpiSeries.id)!;
  const effEval = evaluateKpiAtMonth(
    { values: marAfter.values, targets: marAfter.targets, direction: kpiDef.direction, tolerance: kpiDef.tolerance, unit: kpiDef.unit },
    2
  );
  assert.equal(effEval.label, 'On track');
  // February off-track value remains untouched
  assert.equal(marAfter.values[1], 38);

  // 7. Save into bundle and confirm default_9 remains completely intact at 9 unique goals
  saveLocalHierarchyBundle({
    activeScenario: 'oee_smed',
    scenarios: { default_9: bundle.scenarios.default_9, oee_smed: state },
  });
  const reloaded = loadLocalHierarchyBundle();
  assert.equal(reloaded.scenarios.default_9.goals.length, 9);
  assert.equal(countUniqueGoalsById(reloaded.scenarios.default_9.goals), 9);
  assert.equal(reloaded.scenarios.oee_smed.goals.find((g) => g.id === 'G_SMED_PROD')?.target, 32);
  assert.equal(reloaded.scenarios.oee_smed.kpiSeries.find((s) => s.id === kpiSeries.id)?.values[2], 29);

  // 8. Verify consistent state rendered inside real XMatrixPage UI (chain + opened editor banner)
  const root = await mount(
    <XMatrixHarness initialPersonaUid="uid_ceo" initialScenario="oee_smed" initialStateOverride={state} />
  );
  const chainEl = await waitForSelector('[data-testid="xmatrix-chain-view"]');
  const chainText = chainEl.textContent || '';
  assert.match(chainText, /85/);
  assert.match(chainText, /75/);
  assert.match(chainText, /38 min \/ 32 min/);
  assert.match(chainText, /Analysera avvikelsen i A3 \/ PDCA|Analyze the deviation in A3 \/ PDCA/);

  const chainRows = Array.from(document.querySelectorAll('[data-testid="xmatrix-chain-view"] .divide-y > div'));
  const prodRow = chainRows.find((d) => d.textContent?.includes('Ställtid 45 → 30 min med SMED'));
  const cbBtn = prodRow
    ? Array.from(prodRow.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Catchball')
    : undefined;
  assert.ok(cbBtn, 'Expected Catchball button on SMED Production goal');
  await act(async () => cbBtn.click());
  const revBanner = await waitForSelector('[data-testid="xmatrix-revision-banner"]');
  assert.match(revBanner.textContent || '', /Rev 2/);
  assert.match(revBanner.textContent || '', /32 min/);
  const metaEl = await waitForSelector('[data-testid="xmatrix-active-approval-meta"]');
  assert.match(metaEl.textContent || '', /Verifierat formellt godkännande|Verified formal approval/);
  assert.match(metaEl.textContent || '', /Henrik/);

  assert.equal(reloaded.scenarios.default_9.goals.filter((g) => g.unitId === 'org_koncern').length, 2);
  assert.equal(reloaded.scenarios.default_9.goals.filter((g) => g.unitId.includes('uppsala')).length, 4);
  assert.equal(reloaded.scenarios.default_9.goals.filter((g) => g.unitId.includes('falkenberg')).length, 3);
  await act(async () => root.unmount());
});

test('XM-27: ApprovalSnapshotDiff isolates units per snapshot (30 min -> 1800 s, reverse, and incomplete snapshot)', async () => {
  // Case A: 30 min -> 1800 s (baseline 45 min -> 2700 s)
  const r1 = await mount(
    <LanguageProvider forcedLang="sv">
      <ApprovalSnapshotDiff
        testId="unit-iso-a"
        current={{ target: 30, baseline: 45, unit: 'min' }}
        proposed={{ target: 1800, baseline: 2700, unit: 's' }}
      />
    </LanguageProvider>
  );
  const elA = await waitForSelector('[data-testid="unit-iso-a"]');
  const targetTextA = elA.querySelector('[data-diff-field="target"]')?.textContent || '';
  const baseTextA = elA.querySelector('[data-diff-field="baseline"]')?.textContent || '';
  assert.ok(targetTextA.includes('30 min'), `Expected "30 min", got: ${targetTextA}`);
  assert.ok(targetTextA.includes('1800 s'), `Expected "1800 s", got: ${targetTextA}`);
  assert.ok(!targetTextA.includes('30 s'), `Old target must never use new unit: ${targetTextA}`);
  assert.ok(!targetTextA.includes('1800 min'), `New target must never use old unit: ${targetTextA}`);
  assert.ok(baseTextA.includes('45 min'), `Expected "45 min", got: ${baseTextA}`);
  assert.ok(baseTextA.includes('2700 s'), `Expected "2700 s", got: ${baseTextA}`);
  assert.ok(!baseTextA.includes('45 s'));
  assert.ok(!baseTextA.includes('2700 min'));
  await act(async () => r1.unmount());

  // Case B: reverse direction 1800 s -> 30 min
  const r2 = await mount(
    <LanguageProvider forcedLang="en">
      <ApprovalSnapshotDiff
        testId="unit-iso-b"
        current={{ target: 1800, baseline: 2700, unit: 's' }}
        proposed={{ target: 30, baseline: 45, unit: 'min' }}
      />
    </LanguageProvider>
  );
  const elB = await waitForSelector('[data-testid="unit-iso-b"]');
  const targetTextB = elB.querySelector('[data-diff-field="target"]')?.textContent || '';
  assert.ok(targetTextB.includes('1800 s'));
  assert.ok(targetTextB.includes('30 min'));
  assert.ok(!targetTextB.includes('1800 min'));
  assert.ok(!targetTextB.includes('30 s'));
  await act(async () => r2.unmount());

  // Case C: legacy incomplete proposed snapshot without unit must NOT borrow live fallbackUnit ("s")
  const r3 = await mount(
    <LanguageProvider forcedLang="sv">
      <ApprovalSnapshotDiff
        testId="unit-iso-c"
        isCurrentComplete={true}
        isProposedComplete={false}
        fallbackUnit="s"
        current={{ target: 30, unit: 'min' }}
        proposed={{ target: 1800 }}
      />
    </LanguageProvider>
  );
  const elC = await waitForSelector('[data-testid="unit-iso-c"]');
  const targetTextC = elC.querySelector('[data-diff-field="target"]')?.textContent || '';
  assert.ok(targetTextC.includes('30 min'), `Expected current "30 min", got: ${targetTextC}`);
  assert.ok(!targetTextC.includes('30 s'), `Current must never borrow fallback "s": ${targetTextC}`);
  assert.match(targetTextC, /enhet ej dokumenterad/);
  await act(async () => r3.unmount());
});

test('XM-28: legacy approval records distinguish missing historical fields (not_recorded) from explicit removals across X-Matrix and ApprovalsPage', async () => {
  // 1. Direct diff test: incomplete proposed snapshot shows legacy notice + not_recorded (never "removed")
  const r1 = await mount(
    <LanguageProvider forcedLang="sv">
      <ApprovalSnapshotDiff
        testId="legacy-diff"
        isCurrentComplete={true}
        isProposedComplete={false}
        current={{
          title: 'SMED Linje 1',
          target: 30,
          baseline: 45,
          unit: 'min',
          ownerName: 'Karin',
          resources: 'Verktygsvagn',
          planWhat: 'Gammal plan',
          planDue: '2027-09-30',
          evaluation: 'Månadsvis',
        }}
        proposed={{
          target: 32,
          resources: 'Verktygsvagn + snabbkoppling',
        }}
      />
    </LanguageProvider>
  );
  const legEl = await waitForSelector('[data-testid="legacy-diff"]');
  assert.ok(legEl.querySelector('[data-testid="legacy-diff-legacy-notice"]'));
  assert.equal(legEl.querySelector('[data-diff-field="planWhat"]')?.getAttribute('data-diff-status'), 'not_recorded');
  assert.equal(legEl.querySelector('[data-diff-field="planDue"]')?.getAttribute('data-diff-status'), 'not_recorded');
  assert.equal(legEl.querySelector('[data-diff-field="evaluation"]')?.getAttribute('data-diff-status'), 'not_recorded');
  assert.match(legEl.querySelector('[data-diff-field="planWhat"]')?.textContent || '', /Ej dokumenterat/);
  assert.ok(!(legEl.querySelector('[data-diff-field="planWhat"]')?.textContent || '').includes('Borttagen'));
  await act(async () => r1.unmount());

  // 2. Contrast: complete proposed snapshot with empty planWhat IS explicitly marked removed
  const r2 = await mount(
    <LanguageProvider forcedLang="en">
      <ApprovalSnapshotDiff
        testId="complete-diff"
        isCurrentComplete={true}
        isProposedComplete={true}
        current={{ title: 'SMED Linje 1', target: 30, unit: 'min', planWhat: 'Old plan' }}
        proposed={{ title: 'SMED Linje 1', target: 30, unit: 'min', planWhat: '' }}
      />
    </LanguageProvider>
  );
  const cmpEl = await waitForSelector('[data-testid="complete-diff"]');
  assert.equal(cmpEl.querySelector('[data-testid="complete-diff-legacy-notice"]'), null);
  assert.equal(cmpEl.querySelector('[data-diff-field="planWhat"]')?.getAttribute('data-diff-status'), 'removed');
  assert.match(cmpEl.querySelector('[data-diff-field="planWhat"]')?.textContent || '', /Removed/);
  await act(async () => r2.unmount());

  // 3. Real ApprovalsPage renders legacy approval without fabricating unchanged fields
  const state = createInitialLocalHierarchyState('oee_smed');
  const legacyState: LocalHierarchySessionState = {
    ...state,
    approvals: [
      {
        unitId: 'dept_uppsala_prod',
        approval: {
          id: 'APR_LEGACY_01',
          workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
          ownerUid: 'uid_upp_dir',
          memberUids: ['uid_ceo', 'uid_upp_dir'],
          goal: 'G_SMED_PROD',
          requester: 'Karin',
          approver: 'Henrik',
          date: '2027-01-10',
          status: 'Pending',
          comment: 'Äldre post utan fullständig snapshot',
          proposedTarget: 33,
          revision: 2,
        },
      },
    ],
  };

  const r3 = await mount(
    <XMatrixHarness
      initialPersonaUid="uid_ceo"
      initialRoute="approvals"
      initialScenario="oee_smed"
      initialStateOverride={legacyState}
    />
  );
  const pageText = document.body.textContent || '';
  assert.match(pageText, /Äldre godkännandepost utan fullständig snapshot|Legacy approval record without a complete snapshot/);
  assert.match(pageText, /Ej dokumenterat|Not recorded/);
  await act(async () => r3.unmount());
});

test('XM-29: permissions, cross-unit isolation, SV/EN localization, and reload bundle roundtrip', async () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const uppDir = getLocalPersonaByUid('uid_upp_dir');
  const basic = getLocalPersonaByUid('uid_upp_basic');
  const auditor = getLocalPersonaByUid('uid_upp_auditor');
  const state = createInitialLocalHierarchyState('oee_smed');

  // 1. Cross-unit isolation: Uppsala director cannot see Falkenberg private goal or KPI
  const uppProj = buildScopedLocalWorkspaceProjection(uppDir, state);
  assert.ok(!uppProj.allGoals.some((g) => g.id === 'G_SMED_FAL_PROD'));
  assert.ok(!uppProj.kpiSeries.some((s) => s.id === 'kser_smed_oee_fal_prod_2027'));

  // 2. Role guards: Basic user & Auditor cannot save goals, approve, or create reviews
  const saveBlocked = applyLocalSaveGoal(state, basic, {
    unitId: 'dept_uppsala_prod',
    title: 'Otillåtet mål',
    horizon: 'annual',
    target: 10,
  });
  assert.equal(saveBlocked.ok, false);
  const audSaveBlocked = applyLocalSaveGoal(state, auditor, {
    unitId: 'dept_uppsala_prod',
    title: 'Revisor får inte skriva',
    horizon: 'annual',
    target: 10,
  });
  assert.equal(audSaveBlocked.ok, false);
  assert.equal(applyLocalCreateReview(state, auditor, { title: 'x', date: '2027-02-20', scope: 'Organization', notes: '' }).ok, false);

  // 3. SV vs EN copy in ApprovalSnapshotDiff & HistoricalApprovalMeta
  const rEn = await mount(
    <LanguageProvider forcedLang="en">
      <div>
        <HistoricalApprovalMeta
          testId="meta-en"
          snapshot={{
            revision: 1,
            title: 'SMED',
            horizon: 'annual',
            year: '2027',
            target: 30,
            provenance: 'reconstructed_historical',
          }}
        />
        <ApprovalSnapshotDiff
          testId="diff-en"
          current={{ target: 30, unit: 'min', planWhat: 'Old plan', planDue: '2027-09-01' }}
          proposed={{ target: 28, unit: 'min', planWhat: '', planDue: '2027-10-01' }}
        />
      </div>
    </LanguageProvider>
  );
  const enMeta = await waitForSelector('[data-testid="meta-en"]');
  const enDiff = await waitForSelector('[data-testid="diff-en"]');
  assert.match(enMeta.textContent || '', /Not recorded/);
  assert.match(enMeta.textContent || '', /Reconstructed historical record/);
  assert.match(enDiff.textContent || '', /Implementation plan/);
  assert.match(enDiff.textContent || '', /Due date/);
  assert.match(enDiff.textContent || '', /Removed/);
  await act(async () => rEn.unmount());

  // 4. Reload bundle roundtrip preserves oee_smed edit AND default_9 9-goal integrity
  const bundle = createInitialLocalHierarchyBundle('oee_smed');
  const upd = applyLocalUpdateKpiMonth(bundle.scenarios.oee_smed, ceo, 'kser_smed_changeover_upp_prod_2027', 2, 29, 30, 'Mars verifierad');
  assert.equal(upd.ok, true);
  if (!upd.ok) return;
  saveLocalHierarchyBundle({
    activeScenario: 'oee_smed',
    scenarios: { default_9: bundle.scenarios.default_9, oee_smed: upd.next },
  });
  const afterReload = loadLocalHierarchyBundle();
  assert.equal(afterReload.activeScenario, 'oee_smed');
  assert.equal(afterReload.scenarios.oee_smed.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')?.values[2], 29);
  assert.equal(afterReload.scenarios.default_9.goals.length, 9);
  assert.equal(countUniqueGoalsById(afterReload.scenarios.default_9.goals), 9);
});

// -----------------------------------------------------------------------------
// Approved Annual Goal vs Monthly KPI Plan Alignment Tests (XM-30 through XM-34)
// -----------------------------------------------------------------------------

test('XM-30: approved Catchball 30 -> 32 min immediately updates annual goal target, keeps KPI monthly plan separate, and lets owner align future periods only', async () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const dir = getLocalPersonaByUid('uid_upp_dir');
  let state = createInitialLocalHierarchyState('oee_smed');
  const cb = state.catchballs.find((c) => c.thread.goal === 'G_SMED_PROD')!;

  // 1. Catchball 30 -> 32 min + formal approval
  const counter = applyLocalCatchballUpdate(state, dir, cb.thread.id, {
    status: 'Awaiting director',
    kind: 'Counterproposal',
    text: 'Behöver 32 min under inkörning',
    target: 32,
    expectedRevision: cb.thread.revision,
  });
  assert.equal(counter.ok, true);
  if (!counter.ok) return;
  const sub = applyLocalSubmitApproval(counter.next, dir, 'G_SMED_PROD', cb.thread.id);
  assert.equal(sub.ok, true);
  if (!sub.ok) return;
  const apr = applyLocalDecideApproval(sub.next, ceo, sub.approvalId, 'Approved', 2);
  assert.equal(apr.ok, true);
  if (!apr.ok) return;
  state = apr.next;

  // Goal target updated immediately; KPI actuals & historical monthly targets untouched!
  const kpiBefore = state.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')!;
  assert.equal(state.goals.find((g) => g.id === 'G_SMED_PROD')?.target, 32);
  assert.equal(state.goals.find((g) => g.id === 'G_SMED_PROD')?.revision, 2);
  assert.deepEqual(kpiBefore.values.slice(0, 2), [38, 35]);
  assert.deepEqual(kpiBefore.targets.slice(0, 3), [40, 30, 30]);
  const revCountBefore = state.goalRevisions.length;

  // 2. XMatrixPage shows Godkänt årsmål: 32 min separately from KPI-plan (årsslut): 30 min + mismatch banner
  const root = await mount(
    <XMatrixHarness initialPersonaUid="uid_ceo" initialScenario="oee_smed" initialStateOverride={state} />
  );
  const annualEl = await waitForSelector('[data-testid="xmatrix-goal-annual-target-G_SMED_PROD"]');
  assert.match(annualEl.textContent || '', /32 min/);
  const mismatchEl = await waitForSelector('[data-testid="xmatrix-kpi-plan-mismatch-G_SMED_PROD"]');
  assert.match(mismatchEl.textContent || '', /32 min/);
  assert.match(mismatchEl.textContent || '', /30 min/);

  // 3. Click "Granska KPI-plan" -> opens Step 4 review card -> apply update for future periods only
  const reviewBtn = await waitForSelector('[data-testid="xmatrix-review-kpi-plan-btn-G_SMED_PROD"]');
  await act(async () => reviewBtn.click());
  const reviewCard = await waitForSelector('[data-testid="editor-kpi-plan-review"]');
  assert.match(reviewCard.textContent || '', /32 min/);
  assert.match(reviewCard.textContent || '', /30 min/);

  const applyBtn = await waitForSelector('[data-testid="editor-kpi-align-apply-btn"]');
  await act(async () => applyBtn.click());

  // Mismatch banner disappears on XMatrixPage once future periods align to 32 min
  assert.equal(document.querySelector('[data-testid="xmatrix-kpi-plan-mismatch-G_SMED_PROD"]'), null);
  await act(async () => root.unmount());

  // 4. GoalsKpisHubPage (exec view) also displays approved annual goal target 32 min before alignment
  const rExec = await mount(
    <XMatrixHarness initialPersonaUid="uid_ceo" initialRoute="goalskpis" initialScenario="oee_smed" initialStateOverride={state} />
  );
  const execRow = await waitForSelector('[data-testid="gk-exec-kpi-kser_smed_changeover_upp_prod_2027"]');
  assert.match(execRow.textContent || '', /Årsmål: 32 min|Year target: 32 min/);
  assert.match(execRow.textContent || '', /KPI-plan \(årsslut\): 30 min|KPI plan \(year-end\): 30 min/);
  await act(async () => rExec.unmount());

  // 5. Domain-level check on align: Jan/Feb actuals & targets preserved, Mar-Dec updated, audit trail appended
  const aligned = applyLocalAlignKpiFutureTargets(state, dir, {
    goalId: 'G_SMED_PROD',
    seriesId: 'kser_smed_changeover_upp_prod_2027',
    fromMonthIndex: 2,
  });
  assert.equal(aligned.ok, true);
  if (!aligned.ok) return;
  assert.equal(aligned.updatedMonthIndices.length, 10);
  const kpiAfter = aligned.next.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')!;
  assert.deepEqual(kpiAfter.values.slice(0, 2), [38, 35]); // actuals preserved
  assert.deepEqual(kpiAfter.targets.slice(0, 2), [40, 30]); // historical targets preserved
  assert.ok(kpiAfter.targets.slice(2).every((t) => t === 32)); // Mar-Dec updated
  assert.equal(aligned.next.goals.find((g) => g.id === 'G_SMED_PROD')?.revision, 2); // goal revision unchanged
  assert.equal(aligned.next.kpiCorrectionHistory.length, state.kpiCorrectionHistory.length + 10);
  assert.equal(aligned.next.goalRevisions.length, revCountBefore + 1);
});

test('XM-31: rejecting Catchball proposal preserves approved goal target and blocks aligning unapproved targets to KPI plan', () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const dir = getLocalPersonaByUid('uid_upp_dir');
  let state = createInitialLocalHierarchyState('oee_smed');
  const cb = state.catchballs.find((c) => c.thread.goal === 'G_SMED_PROD')!;

  const counter = applyLocalCatchballUpdate(state, dir, cb.thread.id, {
    status: 'Awaiting director',
    kind: 'Counterproposal',
    text: 'Föreslår 34 min',
    target: 34,
    expectedRevision: cb.thread.revision,
  });
  assert.equal(counter.ok, true);
  if (!counter.ok) return;
  const sub = applyLocalSubmitApproval(counter.next, dir, 'G_SMED_PROD', cb.thread.id);
  assert.equal(sub.ok, true);
  if (!sub.ok) return;
  const rej = applyLocalDecideApproval(sub.next, ceo, sub.approvalId, 'Changes requested', 2, 'Behåll 30 min');
  assert.equal(rej.ok, true);
  if (!rej.ok) return;
  state = rej.next;

  assert.equal(state.goals.find((g) => g.id === 'G_SMED_PROD')?.target, 30);
  assert.equal(state.goals.find((g) => g.id === 'G_SMED_PROD')?.revision, 1);
  assert.deepEqual(
    state.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')?.targets.slice(0, 3),
    [40, 30, 30]
  );

  // Unapproved goal cannot update KPI plan
  const draftState: LocalHierarchySessionState = {
    ...state,
    goals: state.goals.map((g) =>
      g.id === 'G_SMED_PROD' ? { ...g, approval: 'Pending' as const, target: 34 } : g
    ),
  };
  const blocked = applyLocalAlignKpiFutureTargets(draftState, ceo, {
    goalId: 'G_SMED_PROD',
    seriesId: 'kser_smed_changeover_upp_prod_2027',
    fromMonthIndex: 2,
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.code, 'goal_not_approved');
});

test('XM-32: KPI future plan alignment works in both directions for lower-is-better and higher-is-better KPIs', () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  let state = createInitialLocalHierarchyState('oee_smed');

  // Lower-is-better: relax 30 -> 32 min, then tighten 32 -> 28 min
  state = {
    ...state,
    goals: state.goals.map((g) => (g.id === 'G_SMED_PROD' ? { ...g, target: 32 } : g)),
  };
  const relaxLower = applyLocalAlignKpiFutureTargets(state, ceo, {
    goalId: 'G_SMED_PROD',
    seriesId: 'kser_smed_changeover_upp_prod_2027',
    fromMonthIndex: 2,
  });
  assert.equal(relaxLower.ok, true);
  if (!relaxLower.ok) return;
  assert.equal(relaxLower.next.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')?.targets[1], 30);
  assert.equal(relaxLower.next.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')?.targets[2], 32);

  const tightenState: LocalHierarchySessionState = {
    ...relaxLower.next,
    goals: relaxLower.next.goals.map((g) => (g.id === 'G_SMED_PROD' ? { ...g, target: 28 } : g)),
  };
  const tightenLower = applyLocalAlignKpiFutureTargets(tightenState, ceo, {
    goalId: 'G_SMED_PROD',
    seriesId: 'kser_smed_changeover_upp_prod_2027',
    fromMonthIndex: 3, // protect Mar (32) as well as Jan/Feb
  });
  assert.equal(tightenLower.ok, true);
  if (!tightenLower.ok) return;
  const smedAfter = tightenLower.next.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')!;
  assert.deepEqual(smedAfter.targets.slice(0, 4), [40, 30, 32, 28]);

  // Higher-is-better (Uppsala site OEE stepped plan): tighten 75 -> 78 % (preserves progression!), then relax 78 -> 72 %
  let oeeState: LocalHierarchySessionState = {
    ...tightenLower.next,
    goals: tightenLower.next.goals.map((g) => (g.id === 'G_SMED_UPP' ? { ...g, target: 78 } : g)),
  };
  const tightenHigher = applyLocalAlignKpiFutureTargets(oeeState, ceo, {
    goalId: 'G_SMED_UPP',
    seriesId: 'kser_smed_oee_uppsala_2027',
    fromMonthIndex: 2,
  });
  assert.equal(tightenHigher.ok, true);
  if (!tightenHigher.ok) return;
  const oeeMid = tightenHigher.next.kpiSeries.find((s) => s.id === 'kser_smed_oee_uppsala_2027')!;
  assert.equal(oeeMid.targets[1], 69); // Feb protected
  assert.ok(
    typeof oeeMid.targets[2] === 'number' && oeeMid.targets[2] > 69 && oeeMid.targets[2] < 78,
    'Expected stepped progression in March, not flat 78'
  );
  assert.equal(oeeMid.targets[11], 78); // Dec reaches approved target 78
  const marProgressed = oeeMid.targets[2];

  oeeState = {
    ...tightenHigher.next,
    goals: tightenHigher.next.goals.map((g) => (g.id === 'G_SMED_UPP' ? { ...g, target: 72 } : g)),
  };
  const relaxHigher = applyLocalAlignKpiFutureTargets(oeeState, ceo, {
    goalId: 'G_SMED_UPP',
    seriesId: 'kser_smed_oee_uppsala_2027',
    fromMonthIndex: 4, // protect Feb (69), Mar (progressed)
  });
  assert.equal(relaxHigher.ok, true);
  if (!relaxHigher.ok) return;
  const oeeAfter = relaxHigher.next.kpiSeries.find((s) => s.id === 'kser_smed_oee_uppsala_2027')!;
  assert.equal(oeeAfter.targets[1], 69);
  assert.equal(oeeAfter.targets[2], marProgressed);
  assert.equal(oeeAfter.targets[11], 72);
});

test('XM-33: shared KPI series requires explicit confirmation and never modifies other goals sharing the series', async () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const initial = createInitialLocalHierarchyState('oee_smed');
  const sharedState: LocalHierarchySessionState = {
    ...initial,
    goals: [
      ...initial.goals.map((g) => (g.id === 'G_SMED_PROD' ? { ...g, target: 32, revision: 2 } : g)),
      {
        id: 'G_SMED_PROD_LINE2',
        unitId: 'dept_uppsala_prod',
        title: 'Ställtid Linje 2 (delad KPI)',
        horizon: 'annual',
        year: '2027',
        parentGoalId: 'G_SMED_UPP',
        baseline: 42,
        target: 30,
        unit: 'min',
        ownerName: 'Karin',
        kpiSeriesId: 'kser_smed_changeover_upp_prod_2027',
        approval: 'Approved',
        revision: 1,
      },
    ],
  };

  // Without confirmation -> rejected
  const blocked = applyLocalAlignKpiFutureTargets(sharedState, ceo, {
    goalId: 'G_SMED_PROD',
    seriesId: 'kser_smed_changeover_upp_prod_2027',
    fromMonthIndex: 2,
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.code, 'shared_series_requires_confirmation');

  // With confirmation -> updates KPI future months, keeps other goal untouched at 30 min rev 1
  const confirmed = applyLocalAlignKpiFutureTargets(sharedState, ceo, {
    goalId: 'G_SMED_PROD',
    seriesId: 'kser_smed_changeover_upp_prod_2027',
    fromMonthIndex: 2,
    allowSharedSeries: true,
  });
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) return;
  const line2 = confirmed.next.goals.find((g) => g.id === 'G_SMED_PROD_LINE2')!;
  assert.equal(line2.target, 30);
  assert.equal(line2.revision, 1);
  assert.equal(confirmed.next.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')?.targets[2], 32);

  // UI check: apply button stays disabled until shared-series confirmation checkbox is ticked
  const root = await mount(
    <XMatrixHarness initialPersonaUid="uid_ceo" initialScenario="oee_smed" initialStateOverride={sharedState} />
  );
  const reviewBtn = await waitForSelector('[data-testid="xmatrix-review-kpi-plan-btn-G_SMED_PROD"]');
  await act(async () => reviewBtn.click());
  const applyBtn = (await waitForSelector('[data-testid="editor-kpi-align-apply-btn"]')) as HTMLButtonElement;
  assert.equal(applyBtn.disabled, true);
  const checkbox = (await waitForSelector('[data-testid="editor-kpi-align-shared-confirm"]')) as HTMLInputElement;
  await act(async () => checkbox.click());
  assert.equal(applyBtn.disabled, false);
  await act(async () => root.unmount());
});

test('XM-34: KPI plan alignment enforces permissions, unit matching, and keeps default_9 intact', () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const basic = getLocalPersonaByUid('uid_upp_basic');
  const auditor = getLocalPersonaByUid('uid_upp_auditor');
  const falDir = getLocalPersonaByUid('uid_fal_dir');
  const base = createInitialLocalHierarchyState('oee_smed');
  const state: LocalHierarchySessionState = {
    ...base,
    goals: base.goals.map((g) => (g.id === 'G_SMED_PROD' ? { ...g, target: 32 } : g)),
  };

  assert.equal(
    applyLocalAlignKpiFutureTargets(state, basic, {
      goalId: 'G_SMED_PROD',
      seriesId: 'kser_smed_changeover_upp_prod_2027',
      fromMonthIndex: 2,
    }).ok,
    false
  );
  assert.equal(
    applyLocalAlignKpiFutureTargets(state, auditor, {
      goalId: 'G_SMED_PROD',
      seriesId: 'kser_smed_changeover_upp_prod_2027',
      fromMonthIndex: 2,
    }).ok,
    false
  );
  assert.equal(
    applyLocalAlignKpiFutureTargets(state, falDir, {
      goalId: 'G_SMED_PROD',
      seriesId: 'kser_smed_changeover_upp_prod_2027',
      fromMonthIndex: 2,
    }).ok,
    false
  );

  // Unit mismatch rejected (s vs min)
  const unitMismatchState: LocalHierarchySessionState = {
    ...state,
    goals: state.goals.map((g) => (g.id === 'G_SMED_PROD' ? { ...g, unit: 's', target: 1920 } : g)),
  };
  const mmRes = applyLocalAlignKpiFutureTargets(unitMismatchState, ceo, {
    goalId: 'G_SMED_PROD',
    seriesId: 'kser_smed_changeover_upp_prod_2027',
    fromMonthIndex: 2,
  });
  assert.equal(mmRes.ok, false);
  if (!mmRes.ok) assert.equal(mmRes.code, 'unit_mismatch');

  // default_9 remains exact 9 unique goals
  const def9 = createInitialLocalHierarchyState('default_9');
  assert.equal(def9.goals.length, 9);
  assert.equal(countUniqueGoalsById(def9.goals), 9);
});

// -----------------------------------------------------------------------------
// Domain Seal Regression Tests (XM-35 through XM-37)
// -----------------------------------------------------------------------------

test('XM-35: direct call with newTarget differing from formally approved goal target is rejected', () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const base = createInitialLocalHierarchyState('oee_smed');
  const state: LocalHierarchySessionState = {
    ...base,
    goals: base.goals.map((g) => (g.id === 'G_SMED_PROD' ? { ...g, target: 32, revision: 2 } : g)),
  };
  const beforeTargets = [...state.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')!.targets];

  const badHigher = applyLocalAlignKpiFutureTargets(state, ceo, {
    goalId: 'G_SMED_PROD',
    seriesId: 'kser_smed_changeover_upp_prod_2027',
    fromMonthIndex: 2,
    newTarget: 99,
  });
  assert.equal(badHigher.ok, false);
  if (!badHigher.ok) assert.equal(badHigher.code, 'target_mismatch');

  const badLower = applyLocalAlignKpiFutureTargets(state, ceo, {
    goalId: 'G_SMED_PROD',
    seriesId: 'kser_smed_changeover_upp_prod_2027',
    fromMonthIndex: 2,
    newTarget: 30,
  });
  assert.equal(badLower.ok, false);
  if (!badLower.ok) assert.equal(badLower.code, 'target_mismatch');

  const badNaN = applyLocalAlignKpiFutureTargets(state, ceo, {
    goalId: 'G_SMED_PROD',
    seriesId: 'kser_smed_changeover_upp_prod_2027',
    fromMonthIndex: 2,
    newTarget: Number.NaN,
  });
  assert.equal(badNaN.ok, false);
  if (!badNaN.ok) assert.equal(badNaN.code, 'invalid_target');

  // Verify KPI plan and history remain untouched after rejected direct calls
  assert.deepEqual(
    state.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')!.targets,
    beforeTargets
  );

  // Exact match with approved goal target succeeds
  const exact = applyLocalAlignKpiFutureTargets(state, ceo, {
    goalId: 'G_SMED_PROD',
    seriesId: 'kser_smed_changeover_upp_prod_2027',
    fromMonthIndex: 2,
    newTarget: 32,
  });
  assert.equal(exact.ok, true);
});

test('XM-36: shared KPI with conflicting approved goals shows each goal in context and never picks the first goal arbitrarily', async () => {
  const initial = createInitialLocalHierarchyState('oee_smed');
  const g1 = {
    ...initial.goals.find((g) => g.id === 'G_SMED_PROD')!,
    target: 32,
    revision: 2,
  };
  const g2 = {
    id: 'G_SMED_PROD_LINE2',
    unitId: 'dept_uppsala_prod',
    title: 'Ställtid Linje 2 (delad KPI)',
    horizon: 'annual' as const,
    year: '2027',
    parentGoalId: 'G_SMED_UPP',
    baseline: 42,
    target: 30,
    unit: 'min',
    ownerName: 'Karin',
    kpiSeriesId: 'kser_smed_changeover_upp_prod_2027',
    approval: 'Approved' as const,
    revision: 1,
  };

  // Order-independent conflict detection
  assert.equal(resolveSeriesAnnualTargetContext([g1, g2], 'min').mode, 'conflict');
  assert.equal(resolveSeriesAnnualTargetContext([g2, g1], 'min').mode, 'conflict');
  assert.equal(resolveSeriesAnnualTargetContext([g1, { ...g2, target: 32 }], 'min').mode, 'single');

  const conflictState: LocalHierarchySessionState = {
    ...initial,
    goals: [...initial.goals.map((g) => (g.id === 'G_SMED_PROD' ? g1 : g)), g2],
  };

  // Executive GoalsKpisHubPage never collapses to one arbitrary goal target
  const rExec = await mount(
    <XMatrixHarness initialPersonaUid="uid_ceo" initialRoute="goalskpis" initialScenario="oee_smed" initialStateOverride={conflictState} />
  );
  const execRow = await waitForSelector('[data-testid="gk-exec-kpi-kser_smed_changeover_upp_prod_2027"]');
  assert.match(execRow.textContent || '', /Olika godkända årsmål|Multiple approved targets/);
  const conflictList = await waitForSelector('[data-testid="gk-exec-kpi-conflict-kser_smed_changeover_upp_prod_2027"]');
  assert.ok((conflictList.textContent || '').includes('32 min'));
  assert.ok((conflictList.textContent || '').includes('30 min'));
  assert.ok((conflictList.textContent || '').includes('Ställtid Linje 2'));
  await act(async () => rExec.unmount());

  // Auditor view displays both conflicting goals while keeping strictly 0 inputs and 0 buttons
  const rAud = await mount(
    <XMatrixHarness initialPersonaUid="uid_upp_auditor" initialRoute="goalskpis" initialScenario="oee_smed" initialStateOverride={conflictState} />
  );
  const audView = await waitForSelector('[data-testid="gk-auditor-hierarchy"]');
  assert.equal(audView.querySelectorAll('input').length, 0);
  assert.equal(audView.querySelectorAll('button').length, 0);
  assert.match(audView.textContent || '', /Olika godkända årsmål|Multiple approved targets/);
  await act(async () => rAud.unmount());

  // XMatrixPage chain view displays each goal's own approved year target in its own row
  const rMat = await mount(
    <XMatrixHarness initialPersonaUid="uid_ceo" initialScenario="oee_smed" initialStateOverride={conflictState} />
  );
  const row1Target = await waitForSelector('[data-testid="xmatrix-goal-annual-target-G_SMED_PROD"]');
  const row2Target = await waitForSelector('[data-testid="xmatrix-goal-annual-target-G_SMED_PROD_LINE2"]');
  assert.match(row1Target.textContent || '', /32 min/);
  assert.match(row2Target.textContent || '', /30 min/);
  await act(async () => rMat.unmount());
});

test('XM-37: passed months without recorded actuals are strictly protected from KPI target updates', () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const base = createInitialLocalHierarchyState('oee_smed');
  // Set reporting month to April (3), with Jan measured (38) and Feb/Mar UNMEASURED (null)
  const state: LocalHierarchySessionState = {
    ...base,
    reportingMonth: 3,
    goals: base.goals.map((g) => (g.id === 'G_SMED_PROD' ? { ...g, target: 32, revision: 2 } : g)),
    kpiSeries: base.kpiSeries.map((s) =>
      s.id === 'kser_smed_changeover_upp_prod_2027'
        ? {
            ...s,
            targets: [40, 31, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
            values: [38, null, null, null, null, null, null, null, null, null, null, null],
          }
        : s
    ),
  };

  // Alignment analysis must treat Jan (0), Feb (1), Mar (2) as passed even when fromMonthIndex=0
  const align = analyzeGoalKpiTargetAlignment({
    goal: state.goals.find((g) => g.id === 'G_SMED_PROD')!,
    kpi: {
      values: state.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')!.values,
      targets: state.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')!.targets,
      direction: 'lower',
      tolerance: 2,
      unit: 'min',
    },
    selectedMonthIndex: 3,
    fromMonthIndex: 0,
  });
  assert.deepEqual(align.passedMonthIndices, [0, 1, 2]);
  assert.deepEqual(align.futureMismatchMonthIndices, [3, 4, 5, 6, 7, 8, 9, 10, 11]);

  // Direct call trying fromMonthIndex: 0 MUST still protect Jan (0), Feb (1), and Mar (2)!
  const res = applyLocalAlignKpiFutureTargets(state, ceo, {
    goalId: 'G_SMED_PROD',
    seriesId: 'kser_smed_changeover_upp_prod_2027',
    fromMonthIndex: 0,
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.deepEqual(res.skippedHistoricalMonthIndices, [0, 1, 2]);
  assert.deepEqual(res.updatedMonthIndices, [3, 4, 5, 6, 7, 8, 9, 10, 11]);
  const updatedTargets = res.next.kpiSeries.find((s) => s.id === 'kser_smed_changeover_upp_prod_2027')!.targets;
  assert.deepEqual(updatedTargets.slice(0, 3), [40, 31, 30]); // Jan, Feb (unmeasured!), Mar (unmeasured!) untouched
  assert.ok(updatedTargets.slice(3).every((t) => t === 32)); // Apr-Dec updated
});

// -----------------------------------------------------------------------------
// Hoshin Methodology Regression Tests (XM-38 through XM-39)
// -----------------------------------------------------------------------------

test('XM-38: stepped monthly plan reaching Uppsala 75% annual target in Dec is aligned without warning or mass-update, and supports selective progression-preserving updates', async () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const state = createInitialLocalHierarchyState('oee_smed');
  const uppGoal = state.goals.find((g) => g.id === 'G_SMED_UPP')!;
  const uppSeries = state.kpiSeries.find((s) => s.id === 'kser_smed_oee_uppsala_2027')!;
  const beforeTargets = [...uppSeries.targets]; // [67, 69, 70, 71, 72, 73, 74, 75, 75, 75, 75, 75]

  // Domain analysis: stepped plan reaching 75% in Dec is ALIGNED — no review, no mismatch list
  const align = analyzeGoalKpiTargetAlignment({
    goal: uppGoal,
    kpi: {
      values: uppSeries.values,
      targets: uppSeries.targets,
      direction: 'higher',
      tolerance: 2,
      unit: '%',
      year: uppSeries.year,
    },
    selectedMonthIndex: state.reportingMonth,
    sharingGoals: state.goals.filter((g) => g.kpiSeriesId === uppSeries.id),
    allGoals: state.goals,
  });
  assert.equal(align.aligned, true);
  assert.equal(align.needsReview, false);
  assert.equal(align.isSteppedPlan, true);
  assert.equal(align.horizonMismatch, false);
  assert.deepEqual(align.futureMismatchMonthIndices, []);

  // Domain guard: blind mass update on already-aligned stepped plan is blocked
  const blockedFlat = applyLocalAlignKpiFutureTargets(state, ceo, {
    goalId: 'G_SMED_UPP',
    seriesId: 'kser_smed_oee_uppsala_2027',
    fromMonthIndex: 2,
  });
  assert.equal(blockedFlat.ok, false);
  if (!blockedFlat.ok) assert.equal(blockedFlat.code, 'already_aligned');
  assert.deepEqual(
    state.kpiSeries.find((s) => s.id === 'kser_smed_oee_uppsala_2027')!.targets,
    beforeTargets
  );

  // UI check: XMatrixPage shows NO mismatch warning and NO mass-update button in chain or Step 4 editor
  const root = await mount(
    <XMatrixHarness initialPersonaUid="uid_ceo" initialScenario="oee_smed" initialStateOverride={state} />
  );
  assert.equal(document.querySelector('[data-testid="xmatrix-kpi-plan-mismatch-G_SMED_UPP"]'), null);
  assert.equal(document.querySelector('[data-testid="xmatrix-review-kpi-plan-btn-G_SMED_UPP"]'), null);
  const alignedHint = await waitForSelector('[data-testid="xmatrix-kpi-plan-aligned-G_SMED_UPP"]');
  assert.match(alignedHint.textContent || '', /75 %/);

  // Open editor on G_SMED_UPP step 4 -> confirm green aligned card & NO apply button
  const uppRowEl = alignedHint.closest('[data-testid^="xmatrix-chain-goal-"]') || alignedHint.parentElement?.parentElement?.parentElement;
  const editBtn = Array.from(uppRowEl?.querySelectorAll('button') || []).find((b) =>
    /Redigera|Edit/i.test(b.textContent || '')
  ) as HTMLButtonElement | undefined;
  assert.ok(editBtn, 'Expected Edit button on G_SMED_UPP chain row');
  await act(async () => editBtn!.click());
  const step4Btn = await waitForSelector('[data-testid="xmatrix-step-4"]');
  await act(async () => step4Btn.click());
  const alignedNote = await waitForSelector('[data-testid="editor-kpi-plan-aligned-note"]');
  assert.match(alignedNote.textContent || '', /Stegvis månadsplan|Stepped monthly plan/);
  assert.equal(document.querySelector('[data-testid="editor-kpi-align-apply-btn"]'), null);
  await act(async () => root.unmount());

  // When approved annual target rises 75 -> 78 %, owner can selectively adjust Aug–Dec while preserving Jan–Jul progression
  const raisedState: LocalHierarchySessionState = {
    ...state,
    goals: state.goals.map((g) => (g.id === 'G_SMED_UPP' ? { ...g, target: 78, revision: 2 } : g)),
  };
  const badDec = applyLocalAlignKpiFutureTargets(raisedState, ceo, {
    goalId: 'G_SMED_UPP',
    seriesId: 'kser_smed_oee_uppsala_2027',
    fromMonthIndex: 7,
    targetMonthIndices: [7, 8, 9, 10, 11],
    periodTargets: { 7: 75, 8: 76, 9: 76, 10: 77, 11: 75 }, // wrong Dec != 78
  });
  assert.equal(badDec.ok, false);
  if (!badDec.ok) assert.equal(badDec.code, 'target_mismatch');

  const selective = applyLocalAlignKpiFutureTargets(raisedState, ceo, {
    goalId: 'G_SMED_UPP',
    seriesId: 'kser_smed_oee_uppsala_2027',
    fromMonthIndex: 7,
    targetMonthIndices: [7, 8, 9, 10, 11],
    periodTargets: { 7: 75, 8: 76, 9: 76, 10: 77, 11: 78 },
  });
  assert.equal(selective.ok, true);
  if (!selective.ok) return;
  const after = selective.next.kpiSeries.find((s) => s.id === 'kser_smed_oee_uppsala_2027')!.targets;
  assert.deepEqual(after.slice(0, 7), [67, 69, 70, 71, 72, 73, 74]); // Jan–Jul untouched!
  assert.deepEqual(after.slice(7), [75, 76, 76, 77, 78]); // Aug–Dec progressed to 78!
});

test('XM-39: 3-year strategic goal (85%, 2027-2029) is never labeled as annual target or compared directly with 2027 KPI plan', async () => {
  const ceo = getLocalPersonaByUid('uid_ceo');
  const state = createInitialLocalHierarchyState('oee_smed');
  const stratGoal = state.goals.find((g) => g.id === 'G_SMED_ORG')!;
  const stratSeries = state.kpiSeries.find((s) => s.id === 'kser_smed_oee_koncern_2027')!;
  const beforeTargets = [...stratSeries.targets];

  // Domain analysis: horizon mismatch prevents direct annual comparison and mass update
  const align = analyzeGoalKpiTargetAlignment({
    goal: stratGoal,
    kpi: {
      values: stratSeries.values,
      targets: stratSeries.targets,
      direction: 'higher',
      tolerance: 2,
      unit: '%',
      year: stratSeries.year,
    },
    selectedMonthIndex: state.reportingMonth,
    sharingGoals: state.goals.filter((g) => g.kpiSeriesId === stratSeries.id),
    allGoals: state.goals,
  });
  assert.equal(align.horizonMismatch, true);
  assert.equal(align.needsReview, false);
  assert.deepEqual(align.futureMismatchMonthIndices, []);
  assert.ok(align.linkedAnnualGoals.some((g) => g.id === 'G_SMED_UPP' && g.target === 75));

  // resolveSeriesAnnualTargetContext excludes strategic goal from annual targets
  const ctx = resolveSeriesAnnualTargetContext([stratGoal], '%', '2027', state.goals);
  assert.equal(ctx.mode, 'none');
  assert.equal(ctx.strategicGoals.length, 1);
  assert.equal(ctx.strategicGoals[0].id, 'G_SMED_ORG');
  assert.ok(ctx.linkedAnnualGoals.some((g) => g.id === 'G_SMED_UPP'));

  // Domain guard: mass update using 3-year strategic goal is blocked
  const blockedStrat = applyLocalAlignKpiFutureTargets(state, ceo, {
    goalId: 'G_SMED_ORG',
    seriesId: 'kser_smed_oee_koncern_2027',
    fromMonthIndex: 2,
  });
  assert.equal(blockedStrat.ok, false);
  if (!blockedStrat.ok) assert.equal(blockedStrat.code, 'horizon_mismatch');

  // Domain guard: wrong-year annual goal vs 2027 series is blocked
  const wrongYearState: LocalHierarchySessionState = {
    ...state,
    goals: state.goals.map((g) => (g.id === 'G_SMED_UPP' ? { ...g, year: '2028', target: 79 } : g)),
  };
  const blockedYear = applyLocalAlignKpiFutureTargets(wrongYearState, ceo, {
    goalId: 'G_SMED_UPP',
    seriesId: 'kser_smed_oee_uppsala_2027',
    fromMonthIndex: 2,
  });
  assert.equal(blockedYear.ok, false);
  if (!blockedYear.ok) assert.equal(blockedYear.code, 'year_mismatch');

  assert.deepEqual(
    state.kpiSeries.find((s) => s.id === 'kser_smed_oee_koncern_2027')!.targets,
    beforeTargets
  );

  // UI check: XMatrixPage chain row & Step 4 editor label 2027-2029 strategic goal accurately, no mismatch/button
  const rMat = await mount(
    <XMatrixHarness initialPersonaUid="uid_ceo" initialScenario="oee_smed" initialStateOverride={state} />
  );
  assert.equal(document.querySelector('[data-testid="xmatrix-kpi-plan-mismatch-G_SMED_ORG"]'), null);
  const stratTargetEl = await waitForSelector('[data-testid="xmatrix-goal-annual-target-G_SMED_ORG"]');
  const stratRowText = stratTargetEl.parentElement?.parentElement?.textContent || '';
  assert.match(stratRowText, /Strategiskt mål \(2027–2029\)|Strategic goal \(2027–2029\)/);
  assert.ok(!/Godkänt årsmål:\s*85 %|Approved year target:\s*85 %/.test(stratRowText));
  assert.match(stratRowText, /75 %/); // linked annual goal shown

  let stratRowContainer: HTMLElement | null = stratTargetEl.parentElement;
  let editStratBtn: HTMLButtonElement | undefined;
  while (stratRowContainer && stratRowContainer.getAttribute('data-testid') !== 'xmatrix-chain-view') {
    editStratBtn = Array.from(stratRowContainer.querySelectorAll('button')).find((b) =>
      /Redigera|Edit/i.test(b.textContent || '')
    ) as HTMLButtonElement | undefined;
    if (editStratBtn) break;
    stratRowContainer = stratRowContainer.parentElement;
  }
  assert.ok(editStratBtn, 'Expected Edit button on G_SMED_ORG chain row');
  await act(async () => editStratBtn!.click());
  const step4Btn = await waitForSelector('[data-testid="xmatrix-step-4"]');
  await act(async () => step4Btn.click());
  const horizonNotice = await waitForSelector('[data-testid="editor-kpi-horizon-notice"]');
  assert.match(horizonNotice.textContent || '', /2027–2029/);
  assert.match(horizonNotice.textContent || '', /2027/);
  assert.equal(document.querySelector('[data-testid="editor-kpi-align-apply-btn"]'), null);
  await act(async () => rMat.unmount());

  // UI check: GoalsKpisHubPage exec view never labels 85% strategic goal as Årsmål: 85 %
  const rExec = await mount(
    <XMatrixHarness initialPersonaUid="uid_ceo" initialRoute="goalskpis" initialScenario="oee_smed" initialStateOverride={state} />
  );
  const orgExecRow = await waitForSelector('[data-testid="gk-exec-kpi-kser_smed_oee_koncern_2027"]');
  const orgExecText = orgExecRow.textContent || '';
  assert.match(orgExecText, /Strategiskt mål \(2027–2029\): 85 %|Strategic goal \(2027–2029\): 85 %/);
  assert.ok(!/Årsmål:\s*85 %|Year target:\s*85 %/.test(orgExecText));
  assert.match(orgExecText, /KPI-plan 2027 \(årsslut\): 82 %|KPI plan 2027 \(year-end\): 82 %/);
  await act(async () => rExec.unmount());
});
