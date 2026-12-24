import './setupJsdom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { createSeedDataset } from '../../src/domain/seedData';
import {
  type OrgUnit,
  type OrgUnitKind,
  type ScopedPrincipal,
  buildDefaultPrototypeUnits,
  buildOrgHierarchyIndex,
  canReadUnitGoal,
  canReadUnitTask,
  canWriteUnitGoal,
  canWriteUnitTask,
} from '../../src/domain/orgHierarchy';
import type { Initiative, SafeQmsRole } from '../../src/types/safeqms';
import {
  type ExplicitMigrationDecisions,
  type LegacyWorkspaceSnapshot,
  applyMigrationPlanInMemory,
  buildReadOnlyMatrixChecks,
  buildSharedWorkspaceDiscrepancyReport,
  createDryRunMigrationPlan,
  normalizeLegacyGoalForRead,
  parseLegacyGoalHorizon,
  rollbackMigrationInMemory,
} from '../../src/domain/sharedHierarchyBridge';
import { runMatrixCompletenessChecks } from '../../src/domain/planningModel';
import {
  LOCAL_HIERARCHY_PERSONAS,
  applyLocalCatchballUpdate,
  applyLocalDecideApproval,
  applyLocalSaveGoal,
  applyLocalSubmitApproval,
  applyLocalUpdateKpiMonth,
  createInitialLocalHierarchyState,
} from '../../src/domain/localHierarchyWorkspace';
import { LanguageProvider } from '../../src/context/LanguageContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import { XMatrixPage } from '../../src/components/pages/XMatrixPage';
import { OverviewPage } from '../../src/components/pages/OverviewPage';
import { PillarsPage, CascadePage } from '../../src/components/pages/StrategyPages';
import {
  ONBOARDING_STEP1_CONFIRMED_KEY,
  OnboardingWizardPage,
} from '../../src/components/pages/OnboardingWizardPage';
import { MyFocusPage } from '../../src/components/pages/MyFocusPage';
import { BasicWorkPage } from '../../src/components/pages/BasicWorkPage';
import { AppShell } from '../../src/components/layout/AppShell';
import { buildBasicGoalContext } from '../../src/domain/basicWorkView';
import { evaluateGoalKpiComparison } from '../../src/domain/reportingPeriod';
import { resolveInitialLandingRoute } from '../../src/domain/defaultLandingRoute';
import {
  NORDIC_OPS_DEMO_WORKSPACE_ID,
  NORDIC_OPS_PILOT_SYNTH_MEMBERS,
  NORDIC_OPS_SYNTH_APPROVALS,
  NORDIC_OPS_SYNTH_CATCHBALLS,
  NORDIC_OPS_SYNTH_INITIATIVES,
  NORDIC_OPS_SYNTH_MEMBERS,
  NORDIC_OPS_SYNTH_ORG_UNITS,
  buildNordicPilotSyntheticDecisions,
} from './nordicOpsFixture.mjs';

function buildNordicSeedSnapshot() {
  const seed = createSeedDataset(NORDIC_OPS_DEMO_WORKSPACE_ID, 'uid_seed_owner', 'Seed Owner', 'SafeQMS · Nordic Operations');
  return {
    workspaceId: seed.workspace.id,
    workspaceName: seed.workspace.name,
    plans: seed.plans,
    goals: seed.goals,
    kpis: seed.kpis,
    initiatives: seed.initiatives,
    projects: seed.projects,
    tasks: seed.tasks,
    relations: seed.relations,
    kpiOwners: seed.kpiOwners,
    pulseCards: seed.pulseCards,
    safetyCross: seed.safetyCross,
    blockers: seed.blockers,
    reviews: seed.reviews,
    catchballs: seed.catchballs,
    approvals: seed.approvals,
    members: [seed.ownerMember],
  };
}

test('P9-1: Read-only discrepancy report catches every real Nordic Operations gap with zero mutation', () => {
  const snapshot = buildNordicSeedSnapshot();
  const beforeJson = JSON.stringify(snapshot);
  const units = buildDefaultPrototypeUnits(true);

  const report = buildSharedWorkspaceDiscrepancyReport(snapshot, units);
  assert.equal(report.readOnly, true);

  // Exact zero mutation on input snapshot
  assert.equal(JSON.stringify(snapshot), beforeJson);

  // Critical unit mismatch: K-003 (h) vs G-012 (stops/wk)
  const k003Mismatch = report.discrepancies.find(
    (d) => d.category === 'kpi_unit_mismatch' && d.recordId === 'K-003' && d.relatedIds.includes('G-012')
  );
  assert.ok(k003Mismatch, 'Expected critical unit mismatch for K-003 vs G-012');
  assert.equal(k003Mismatch.severity, 'critical');
  assert.equal(k003Mismatch.requiresManualDecision, true);

  // Unit label variance: K-005 (index) vs G-006 (kWh/unit index)
  const k005Variance = report.discrepancies.find(
    (d) => d.category === 'kpi_unit_label_variance' && d.recordId === 'K-005' && d.relatedIds.includes('G-006')
  );
  assert.ok(k005Variance, 'Expected unit label variance for K-005 vs G-006');
  assert.equal(k005Variance.requiresManualDecision, true);

  // Shared KPIs with conflicting targets: K-001 (80 vs 75 vs 74) and K-007 (96 vs 97)
  assert.ok(report.discrepancies.some((d) => d.category === 'shared_kpi_target_conflict' && d.recordId === 'K-001'));
  assert.ok(report.discrepancies.some((d) => d.category === 'shared_kpi_target_conflict' && d.recordId === 'K-007'));
  assert.ok(report.discrepancies.some((d) => d.category === 'shared_kpi_across_units' && d.recordId === 'K-006'));

  // Multi-year string horizons on G-001, G-005, G-008, G-009
  const multiYearIds = report.discrepancies
    .filter((d) => d.category === 'multi_year_string_horizon')
    .map((d) => d.recordId)
    .sort();
  assert.deepEqual(multiYearIds, ['G-001', 'G-005', 'G-008', 'G-009']);

  // Incomplete 7-month KPI actual arrays (K-001..K-008)
  const incompleteKpis = report.discrepancies
    .filter((d) => d.category === 'incomplete_kpi_actuals')
    .map((d) => d.recordId)
    .sort();
  assert.equal(incompleteKpis.length, 8);

  // Legacy approvals AP-001..AP-007 lack immutable snapshots
  const incompleteApprovals = report.discrepancies
    .filter((d) => d.category === 'incomplete_approval_snapshot')
    .map((d) => d.recordId);
  assert.equal(incompleteApprovals.length, 7);

  // Site-less Safety Cross records flagged as critical manual decisions (never guessed)
  const scManual = report.manualDecisionsRequired.filter((d) => d.collection === 'safetyCross');
  assert.equal(scManual.length, 2);
  assert.ok(scManual.every((d) => d.severity === 'critical'));

  // Role-text task owners flagged as manual decisions (never guessed)
  const taskManual = report.manualDecisionsRequired.filter((d) => d.collection === 'tasks');
  assert.equal(taskManual.length, 16);
});

test('P9-2: Backward-compatible read adapter parses multi-year string ranges without fabricating approval metadata', () => {
  const enDash = parseLegacyGoalHorizon('2027–2029');
  assert.deepEqual(enDash, {
    horizon: 'strategic',
    year: '2027',
    endYear: '2029',
    horizonSource: 'parsed_range',
    rawYear: '2027–2029',
  });

  const hyphen = parseLegacyGoalHorizon('2027-2029');
  assert.equal(hyphen.horizon, 'strategic');
  assert.equal(hyphen.endYear, '2029');

  const annual = parseLegacyGoalHorizon('2027');
  assert.equal(annual.horizon, 'annual');
  assert.equal(annual.year, '2027');
  assert.equal(annual.endYear, undefined);

  const seed = buildNordicSeedSnapshot();
  const g001 = seed.goals.find((g) => g.id === 'G-001');
  assert.ok(g001);
  const readG001 = normalizeLegacyGoalForRead(g001, 'org-root');
  assert.equal(readG001.id, 'G-001');
  assert.equal(readG001.horizon, 'strategic');
  assert.equal(readG001.year, '2027');
  assert.equal(readG001.endYear, '2029');
  assert.equal(readG001.hasCompleteApprovedSnapshot, false);
  // Original stored goal remains untouched
  assert.equal(g001.year, '2027–2029');
  assert.equal(g001.horizon, undefined);
});

test('P9-3: Dry-run migration blocks unresolved manual decisions, rejects ack-only bypass, protects against double runs, and rolls back losslessly', () => {
  const { snapshot, units, decisions } = buildNordicPilotSourceSnapshot();
  const originalJson = JSON.stringify(snapshot);

  // Without explicit decisions, apply MUST be blocked
  const blockedPlan = createDryRunMigrationPlan(snapshot, units);
  assert.equal(blockedPlan.dryRun, true);
  assert.equal(blockedPlan.canApply, false);
  assert.equal(blockedPlan.blockReason, 'unresolved_manual_decisions');
  assert.ok(blockedPlan.unresolvedBlockers.length > 0);
  assert.equal(JSON.stringify(snapshot), originalJson);

  const blockedApply = applyMigrationPlanInMemory(snapshot, blockedPlan);
  assert.equal(blockedApply.ok, false);
  if (!blockedApply.ok) assert.equal(blockedApply.code, 'unresolved_manual_decisions');

  // Acknowledging blocker IDs alone MUST NEVER bypass structural decisions
  const ackOnlyPlan = createDryRunMigrationPlan(snapshot, units, {
    acknowledgedDiscrepancyIds: blockedPlan.unresolvedBlockers.map((d) => d.id),
  });
  assert.equal(ackOnlyPlan.canApply, false);

  // With complete validated explicit decisions, plan is GO
  const readyPlan = createDryRunMigrationPlan(snapshot, units, decisions, '2027-07-15T10:00:00.000Z');
  assert.equal(readyPlan.canApply, true);
  assert.equal(readyPlan.unresolvedBlockers.length, 0);

  // Tampered snapshot fails checksum check
  const tampered = JSON.parse(originalJson);
  tampered.goals[0].target = 99;
  const tamperedResult = applyMigrationPlanInMemory(tampered, readyPlan, '2027-07-15T10:00:00.000Z');
  assert.equal(tamperedResult.ok, false);
  if (!tamperedResult.ok) assert.equal(tamperedResult.code, 'checksum_mismatch');

  // Clean apply preserves all 14 goal IDs, pads surviving 7-month arrays with null (never 0)
  const applied = applyMigrationPlanInMemory(snapshot, readyPlan, '2027-07-15T10:00:00.000Z');
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  assert.ok(applied.migratedSnapshot.goals && applied.migratedSnapshot.kpis);
  assert.equal(applied.migratedSnapshot.goals.length, 14);
  assert.equal(applied.migratedSnapshot.goals.find((g) => g.id === 'G-001')?.horizon, 'strategic');
  assert.equal(applied.migratedSnapshot.goals.find((g) => g.id === 'G-001')?.endYear, '2029');
  assert.equal(applied.migratedSnapshot.goals.find((g) => g.id === 'G-012')?.kpiDefinitionId, 'kdef_microstops_line2');
  const k002 = applied.migratedSnapshot.kpis.find((k) => k.id === 'K-002');
  assert.ok(k002);
  assert.equal(k002.values.length, 12);
  assert.equal(k002.values[6], 49);
  assert.equal(k002.values[7], null);
  assert.notEqual(k002.values[7], 0);

  // Double-run protection (idempotency guard)
  const doubleRun = applyMigrationPlanInMemory(applied.migratedSnapshot, readyPlan, '2027-07-15T10:00:00.000Z');
  assert.equal(doubleRun.ok, false);
  if (!doubleRun.ok) assert.equal(doubleRun.code, 'already_migrated');

  // Lossless rollback restores exact original snapshot
  const restored = rollbackMigrationInMemory(readyPlan.backupSnapshot);
  assert.equal(JSON.stringify(restored), originalJson);
});

test('P9-4: Shared workspace stays strictly read-only for new X-Matrix planning writes', async () => {
  const seed = createSeedDataset('ws_shared_nordic_test', 'uid_gd', 'GD User', 'SafeQMS · Nordic Operations');
  const mockValue = {
    activeWorkspace: seed.workspace,
    activeLocalPersonaUid: null,
    localExampleScenario: 'default_9',
    isLocalExampleWorkspace: false,
    matrixPlanningWriteEnabled: false,
    scope: 'Site: Uppsala',
    year: '2027',
    reportingMonth: 6,
    setReportingMonth: () => {},
    activeRole: 'General director',
    goals: seed.goals,
    initiatives: seed.initiatives,
    relations: seed.relations,
    kpiOwners: seed.kpiOwners,
    kpiCorrectionHistory: [],
    localNotificationIntents: [],
    domainSnapshot: {
      scope: 'Site: Uppsala',
      year: '2027',
      activeRole: 'General director',
      kpis: seed.kpis,
      goals: seed.goals,
      initiatives: seed.initiatives,
      projects: seed.projects,
      tasks: seed.tasks,
      relations: seed.relations,
      kpiOwners: seed.kpiOwners,
      catchballs: seed.catchballs,
      approvals: seed.approvals,
      reviews: seed.reviews,
      blockers: seed.blockers,
      isoStandards: seed.workspace.isoStandards || [],
      isoCatalogSource: seed.workspace.isoCatalogSource || '',
      activities: seed.activities,
    },
    navigate: () => {},
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(
          WorkspaceContext.Provider,
          { value: mockValue as unknown as WorkspaceContextValue },
          React.createElement(XMatrixPage)
        )
      )
    );
  });

  const notice = container.querySelector('[data-testid="xmatrix-readonly-notice"]');
  assert.ok(notice, 'Expected shared workspace read-only notice');
  // No planning edit button exposed while shared writes remain locked
  assert.equal(container.querySelector('[data-testid="xmatrix-new-goal-btn"]'), null);

  await act(async () => {
    root.unmount();
  });
  container.remove();
});

test('P9-5: Synthetic Nordic Ops fixture & 6-role RBAC invariants + OEE/SMED Hoshin chain integrity', () => {
  const units: OrgUnit[] = NORDIC_OPS_SYNTH_ORG_UNITS.map((u) => ({
    id: u.id,
    kind: u.kind as OrgUnitKind,
    name: u.name,
    parentId: u.parentId,
    legacyScopeKey: u.legacyScopeKey,
  }));
  const index = buildOrgHierarchyIndex(units);

  // Verify all 6 roles exist in synthetic Nordic Ops fixture
  const roles = new Set(NORDIC_OPS_SYNTH_MEMBERS.map((m) => m.safeqmsRole));
  assert.deepEqual(
    [...roles].sort(),
    ['Administratör', 'Auditor', 'Basic user', 'Department director', 'General director', 'QMS auditor']
  );

  // Fixture sanity: initiatives, catchballs, approvals have explicit unitIds & immutable snapshots
  assert.ok(NORDIC_OPS_SYNTH_INITIATIVES.every((i) => Boolean(i.unitId)));
  assert.ok(NORDIC_OPS_SYNTH_CATCHBALLS.every((c) => Boolean(c.originUnitId && c.recipientUnitId && c.revision === 1)));
  assert.ok(NORDIC_OPS_SYNTH_APPROVALS.every((a) => Boolean(a.proposedSnapshot && a.currentSnapshot && a.requesterUid)));

  // Cross-unit RBAC check using same domain helpers as emulator rules
  const uppDir: ScopedPrincipal = { uid: 'uid_no_upp_dir', role: 'Department director' as SafeQmsRole, assignedUnitIds: ['dept_uppsala_prod'] };
  const falGoal = { id: 'G_FAL_PRIV', title: 'Private Falkenberg', unitId: 'dept_falkenberg_prod', approval: 'Approved' as const, isPrivate: true };
  const uppGoal = { id: 'G_UPP_PROD', title: 'Uppsala Prod', unitId: 'dept_uppsala_prod', approval: 'Approved' as const };
  const orgGoal = { id: 'G_ORG_01', title: 'Group Strategy', unitId: 'org_koncern', approval: 'Approved' as const };

  assert.equal(canReadUnitGoal(index, uppDir, falGoal).allowed, false);
  assert.equal(canWriteUnitGoal(index, uppDir, falGoal), false);
  assert.equal(canReadUnitGoal(index, uppDir, uppGoal).allowed, true);
  assert.equal(canWriteUnitGoal(index, uppDir, uppGoal), true);
  assert.equal(canReadUnitGoal(index, uppDir, orgGoal).relation, 'parent_context');
  assert.equal(canWriteUnitGoal(index, uppDir, orgGoal), false);

  // Full Hoshin chain sanity on isolated OEE/SMED state + intact default_9
  const defaultState = createInitialLocalHierarchyState('default_9');
  assert.equal(new Set(defaultState.goals.map((g) => g.id)).size, 9);

  let s = createInitialLocalHierarchyState('oee_smed');
  const uppDirectorPersona = LOCAL_HIERARCHY_PERSONAS.find((p) => p.uid === 'uid_upp_dir');
  const gdPersona = LOCAL_HIERARCHY_PERSONAS.find((p) => p.uid === 'uid_ceo');
  assert.ok(uppDirectorPersona && gdPersona);

  // Verify strategy G_SMED_ORG (85% 2027-2029) -> annual G_SMED_UPP (75% Uppsala) -> dept G_SMED_PROD (30 min)
  const strat = s.goals.find((g) => g.id === 'G_SMED_ORG');
  const siteAnnual = s.goals.find((g) => g.id === 'G_SMED_UPP');
  const deptGoal = s.goals.find((g) => g.id === 'G_SMED_PROD');
  assert.ok(strat && siteAnnual && deptGoal);
  assert.equal(strat.horizon, 'strategic');
  assert.equal(strat.target, 85);
  assert.equal(siteAnnual.horizon, 'annual');
  assert.equal(siteAnnual.target, 75);
  assert.equal(deptGoal.target, 30);

  // Director proposes Catchball counterproposal 32 min; self-approval attempt MUST fail
  const cbRec = s.catchballs[0];
  const cbId = cbRec.thread.id;
  const cpRes = applyLocalCatchballUpdate(s, uppDirectorPersona, cbId, {
    status: 'Awaiting director',
    kind: 'Counterproposal',
    text: 'Counterproposal 32 min',
    target: 32,
    resources: 'Dedicated shift setup prep',
    expectedRevision: cbRec.thread.revision || 1,
  });
  assert.equal(cpRes.ok, true);
  s = cpRes.next;

  // Stale revision check MUST fail
  const staleRes = applyLocalCatchballUpdate(s, gdPersona, cbId, {
    status: 'Aligned',
    kind: 'Agreement',
    text: 'Stale write attempt',
    expectedRevision: cbRec.thread.revision || 1,
  });
  assert.equal(staleRes.ok, false);

  const alignRes = applyLocalCatchballUpdate(s, gdPersona, cbId, {
    status: 'Aligned',
    kind: 'Agreement',
    text: 'Aligned at 32 min',
    target: 32,
    expectedRevision: (cbRec.thread.revision || 1) + 1,
  });
  assert.equal(alignRes.ok, true);
  s = alignRes.next;

  const submitRes = applyLocalSubmitApproval(s, gdPersona, deptGoal.id, cbId);
  assert.equal(submitRes.ok, true);
  s = submitRes.next;

  const pendingApproval = s.approvals.find((a) => a.approval.id === submitRes.approvalId);
  assert.ok(pendingApproval);
  const selfApprove = applyLocalDecideApproval(
    s,
    uppDirectorPersona,
    pendingApproval.approval.id,
    'Approved',
    pendingApproval.approval.revision,
    'Attempted self-approval'
  );
  assert.equal(selfApprove.ok, false);

  // Separate formal approval by General director succeeds and preserves revision history
  const gdApprove = applyLocalDecideApproval(
    s,
    gdPersona,
    pendingApproval.approval.id,
    'Approved',
    pendingApproval.approval.revision,
    'Formally approved'
  );
  assert.equal(gdApprove.ok, true);
  s = gdApprove.next;
  const updatedDeptGoal = s.goals.find((g) => g.id === deptGoal.id);
  assert.ok(updatedDeptGoal);
  assert.equal(updatedDeptGoal.target, 32);
  assert.equal(updatedDeptGoal.revision, 2);
  assert.ok((updatedDeptGoal.approvedHistory?.length || 0) >= 1);

  // Record off-track KPI actual (38 min > 32 min) then verified effect (29 min)
  assert.ok(deptGoal.kpiSeriesId);
  const kpiRes1 = applyLocalUpdateKpiMonth(s, uppDirectorPersona, deptGoal.kpiSeriesId, 6, 38, null, 'Pilot delay');
  assert.equal(kpiRes1.ok, true);
  s = kpiRes1.next;
  const kpiRes2 = applyLocalUpdateKpiMonth(s, uppDirectorPersona, deptGoal.kpiSeriesId, 7, 29, null, 'Verified SMED countermeasure');
  assert.equal(kpiRes2.ok, true);
  s = kpiRes2.next;
  assert.equal(s.kpiSeries.find((x) => x.id === deptGoal.kpiSeriesId)?.values[7], 29);

  // Ensure default_9 untouched
  const defaultCheck = createInitialLocalHierarchyState('default_9');
  assert.equal(defaultCheck.goals.length, 9);

  // Ensure director cannot save edits onto another site's goal
  const crossEdit = applyLocalSaveGoal(s, uppDirectorPersona, {
    id: 'G_FAL_PROD_PRIV',
    unitId: 'dept_falkenberg_prod',
    horizon: 'annual',
    title: 'Unauthorized',
  });
  assert.equal(crossEdit.ok, false);
});

// ---------------------------------------------------------------------------
// FAS 9B: Integrated Read-Only X-Matrix & Side Panel in Real Shared Workspace
// Representative SafeQMS · Nordic Operations fixture (plan year 2029, 14 goals)
// ---------------------------------------------------------------------------

function setSelectVal(select: HTMLSelectElement, value: string): void {
  const prevValue = select.value;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
  if (!setter) throw new Error('HTMLSelectElement value setter missing');
  setter.call(select, value);
  const tracker = (select as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
  if (tracker) tracker.setValue(prevValue);
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
}

function buildNordicSharedContext(opts?: {
  year?: string;
  scope?: string;
  role?: SafeQmsRole;
  reportingMonth?: number;
  writeSpy?: (op: string) => void;
}) {
  const year = opts?.year ?? '2029';
  const scope = opts?.scope ?? 'Organization';
  const role = opts?.role ?? 'Administratör';
  const reportingMonth = opts?.reportingMonth ?? 6;
  const writeSpy = opts?.writeSpy ?? (() => {});

  const seed = createSeedDataset('ws_nordic_ops_live_sim', 'uid_admin', 'Nordic Admin', 'SafeQMS · Nordic Operations');
  const workspace = { ...seed.workspace, year, scope };
  const spyAsync = (op: string) => async () => {
    writeSpy(op);
  };
  const spyNullAsync = (op: string) => async () => {
    writeSpy(op);
    return null;
  };

  const mockValue = {
    activeWorkspace: workspace,
    activeLocalPersonaUid: undefined,
    localExampleScenario: undefined,
    isLocalExampleWorkspace: false,
    matrixPlanningWriteEnabled: false,
    hierarchyData: undefined,
    scope,
    year,
    reportingMonth,
    setReportingMonth: () => {},
    actualRole: role,
    activeRole: role,
    isActualAdmin: role === 'Administratör',
    goals: seed.goals,
    kpis: seed.kpis,
    initiatives: seed.initiatives,
    projects: seed.projects,
    tasks: seed.tasks,
    relations: seed.relations,
    kpiOwners: seed.kpiOwners,
    catchballs: seed.catchballs,
    approvals: seed.approvals,
    reviews: seed.reviews,
    blockers: seed.blockers,
    activities: seed.activities,
    isoStandards: workspace.isoStandards || [],
    enabledModules: workspace.enabledModules || {
      dailyBoard: true,
      a3: true,
      projects: true,
      reviews: true,
      iso: true,
      catchball: true,
      xmatrix: true,
      strategy: true,
    },
    setScope: () => {},
    setYear: () => {},
    members: [seed.ownerMember],
    kpiCorrectionHistory: [],
    localNotificationIntents: [],
    domainSnapshot: {
      scope,
      year,
      activeRole: role,
      kpis: seed.kpis,
      goals: seed.goals,
      initiatives: seed.initiatives,
      projects: seed.projects,
      tasks: seed.tasks,
      relations: seed.relations,
      kpiOwners: seed.kpiOwners,
      catchballs: seed.catchballs,
      approvals: seed.approvals,
      reviews: seed.reviews,
      blockers: seed.blockers,
      isoStandards: workspace.isoStandards || [],
      isoCatalogSource: workspace.isoCatalogSource || '',
      activities: seed.activities,
    },
    navigate: () => {},
    toast: () => {},
    saveGoal: spyNullAsync('saveGoal'),
    submitGoal: spyAsync('submitGoal'),
    decideApproval: spyAsync('decideApproval'),
    cycleMatrixRelation: spyAsync('cycleMatrixRelation'),
    setMatrixRelationStrength: spyAsync('setMatrixRelationStrength'),
    editMatrixNote: spyAsync('editMatrixNote'),
    cycleKpiOwner: spyAsync('cycleKpiOwner'),
    setKpiOwnerStrength: spyAsync('setKpiOwnerStrength'),
    editKpiOwnerNote: spyAsync('editKpiOwnerNote'),
    createInitiative: spyNullAsync('createInitiative'),
    createKpi: spyNullAsync('createKpi'),
    updateKpiMonth: spyAsync('updateKpiMonth'),
    createCatchball: spyNullAsync('createCatchball'),
    sendCatchball: spyAsync('sendCatchball'),
    counterCatchball: spyAsync('counterCatchball'),
    alignCatchball: spyAsync('alignCatchball'),
    submitCatchballForApproval: spyAsync('submitCatchballForApproval'),
    decideCatchballApproval: spyAsync('decideCatchballApproval'),
  };

  return { seed, mockValue };
}

async function renderNordicXMatrix(
  mockValue: Record<string, unknown>,
  lang: 'sv' | 'en' = 'sv'
): Promise<{ container: HTMLDivElement; unmount: () => Promise<void> }> {
  window.sessionStorage.clear();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <LanguageProvider forcedLang={lang}>
        <WorkspaceContext.Provider value={mockValue as unknown as WorkspaceContextValue}>
          <XMatrixPage />
        </WorkspaceContext.Provider>
      </LanguageProvider>
    );
  });
  return {
    container,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

test('P9B-1: Real shared Nordic Operations (plan year 2029, 14 goals) wires read-only bridge into XMatrixPage and inspectable XMatrixEditorPanel with zero writes', async () => {
  const writes: string[] = [];
  const { mockValue } = buildNordicSharedContext({
    year: '2029',
    scope: 'Organization',
    role: 'Administratör',
    writeSpy: (op) => writes.push(op),
  });
  const { container, unmount } = await renderNordicXMatrix(mockValue, 'sv');

  try {
    // 1. Read-only notice visible, write button absent, inspect button present
    assert.ok(container.querySelector('[data-testid="xmatrix-readonly-notice"]'));
    assert.equal(container.querySelector('[data-testid="xmatrix-open-editor-btn"]'), null);
    const inspectBtn = container.querySelector('[data-testid="xmatrix-inspect-panel-btn"]') as HTMLButtonElement | null;
    assert.ok(inspectBtn, 'Read-only inspect button must be available in real shared workspace');

    // 2. All 14 unique goals rendered across strategic (4) and annual (10) with zero duplicates
    const chainRows = Array.from(container.querySelectorAll('[data-testid^="xmatrix-chain-row-"]'));
    const chainIds = chainRows.map((el) => el.getAttribute('data-testid'));
    assert.equal(chainRows.length, 14, 'All 14 Nordic Operations goals must appear in Chain View');
    assert.equal(new Set(chainIds).size, 14, 'Zero duplicate goal rows allowed');

    // Strategic goals (2027–2029) live in South quadrant, annual goals (2027) in West quadrant
    const corpNodes = container.querySelectorAll('[data-testid^="xm-node-corp-"]');
    const annualNodes = container.querySelectorAll('[data-testid^="xm-node-annual-"]');
    assert.equal(corpNodes.length, 4, 'G-001, G-005, G-008, G-009 must be classified as multi-year strategic goals');
    assert.equal(annualNodes.length, 10, 'Remaining 10 annual goals must be in West quadrant');

    // 3. Discrepancy / completeness checks strip powered by sharedHierarchyBridge
    const checksStrip = container.querySelector('[data-testid="xmatrix-checks-strip"]');
    assert.ok(checksStrip, 'Read-only bridge checks strip must render for Nordic Operations');
    const toggleBtn = container.querySelector('[data-testid="xmatrix-checks-toggle"]') as HTMLButtonElement | null;
    if (toggleBtn) {
      await act(async () => {
        toggleBtn.click();
      });
    }
    assert.ok(container.querySelector('[data-testid="xmatrix-check-KPI_UNIT_MISMATCH-G-012"]'));
    assert.ok(container.querySelector('[data-testid="xmatrix-check-SHARED_KPI_TARGET_CONFLICT-K-001"]'));
    assert.ok(container.querySelector('[data-testid="xmatrix-check-SHARED_KPI_TARGET_CONFLICT-K-007"]'));
    assert.ok(container.querySelector('[data-testid="xmatrix-check-SHARED_KPI_SERIES-K-006"]'));
    assert.ok(container.querySelector('[data-testid="xmatrix-check-MULTI_YEAR_STRATEGIC_HORIZON-G-001"]'));
    assert.ok(container.querySelector('[data-testid="xmatrix-check-LEGACY_APPROVAL_SNAPSHOTS-G-007"]'));

    // 4. Open XMatrixEditorPanel in read-only mode -> inspect steps 1-5 + Catchball/approvals cleanly
    await act(async () => {
      inspectBtn.click();
    });
    const panel = container.querySelector('[data-testid="xmatrix-editor-panel"]');
    assert.ok(panel, 'XMatrixEditorPanel must open in read-only mode');
    assert.ok(panel.querySelector('[data-testid="xmatrix-editor-readonly"]'));

    // Strictly ZERO write action buttons inside panel
    for (const writeId of [
      'editor-save-goal-btn',
      'editor-save-init-btn',
      'editor-save-kpi-btn',
      'editor-save-owners-btn',
      'editor-submit-approval-btn',
      'editor-cb-launch-btn',
      'editor-kpi-align-apply-btn',
    ]) {
      assert.equal(panel.querySelector(`[data-testid="${writeId}"]`), null, `Write button ${writeId} must not render in read-only mode`);
    }

    // Jump to Step 1 -> Legacy scope box transparently reports unassigned unitId (never fabricates unitId)
    const step1Btn = panel.querySelector('[data-testid="xmatrix-step-1"]') as HTMLButtonElement;
    await act(async () => {
      step1Btn.click();
    });
    const legacyScope = panel.querySelector('[data-testid="editor-legacy-scope-box"]');
    assert.ok(legacyScope);
    assert.match(legacyScope.textContent || '', /Enhets-ID ej tilldelat ännu/i);

    // Goal switcher contains all 14 unique goals (plus placeholder empty option for shared-KPI context)
    const goalSelect = panel.querySelector('[data-testid="editor-readonly-goal-select"]') as HTMLSelectElement | null;
    assert.ok(goalSelect);
    const nonEmptyGoalValues = Array.from(goalSelect.options).map((o) => o.value).filter(Boolean);
    assert.equal(nonEmptyGoalValues.length, 14);
    assert.equal(new Set(nonEmptyGoalValues).size, 14);

    // Switch to G-002 (OEE 75%, linked to K-001) and inspect Step 3 & Step 4
    await act(async () => {
      setSelectVal(goalSelect, 'G-002');
    });
    const step3Btn = panel.querySelector('[data-testid="xmatrix-step-3"]') as HTMLButtonElement;
    await act(async () => {
      step3Btn.click();
    });
    assert.ok(panel.querySelector('[data-testid="editor-readonly-initiatives"]'));

    const step4Btn = panel.querySelector('[data-testid="xmatrix-step-4"]') as HTMLButtonElement;
    await act(async () => {
      step4Btn.click();
    });
    // Monthly preview pads Aug-Dec as "—" (never fabricates 0)
    const preview = panel.querySelector('[data-testid="editor-kpi-monthly-preview"]');
    assert.ok(preview, 'Step 4 read-only monthly preview should render for compatible KPI');
    assert.match(preview.textContent || '', /Aug.*—/i);

    // Switch to Catchball & Approval tab -> legacy approval AP-001 shown with honest missing snapshot notice
    const cbTab = panel.querySelector('[data-testid="xmatrix-tab-catchball"]') as HTMLButtonElement;
    await act(async () => {
      cbTab.click();
    });
    const apCard = panel.querySelector('[data-testid="editor-approval-card-AP-002"]') || panel.querySelector('[data-testid^="editor-approval-card-"]');
    assert.ok(apCard, 'Legacy approval record must be inspectable in Catchball & approval tab');
    assert.match(apCard.textContent || '', /Ej dokumenterat|historisk godkännandepost/i);

    assert.equal(writes.length, 0, 'Inspecting real shared workspace must trigger zero write mutations');
  } finally {
    await unmount();
  }
});

test('P9B-2: K-003 unit mismatch, shared KPIs (K-001/K-006/K-007), and multi-year 2027–2029 goals stay transparently separated in both 2029 and 2027', async () => {
  for (const activeYear of ['2029', '2027']) {
    const { mockValue } = buildNordicSharedContext({
      year: activeYear,
      scope: 'Organization',
      role: 'General director',
    });
    const { container, unmount } = await renderNordicXMatrix(mockValue, 'sv');

    try {
      // 1. K-003 vs G-012 (stops/wk vs h): unit mismatch banner in chain view, inspector, and editor Step 4 (never compared!)
      const g012Row = container.querySelector('[data-testid="xmatrix-chain-row-G-012"]');
      assert.ok(g012Row, `G-012 chain row must render in year ${activeYear}`);
      assert.ok(
        g012Row.querySelector('[data-testid="xmatrix-unit-mismatch-G-012"]'),
        `G-012 must show strict unit mismatch badge in chain view (year ${activeYear})`
      );
      assert.equal(
        g012Row.querySelector('[data-testid="xmatrix-kpi-plan-aligned-G-012"]'),
        null,
        'G-012 must never be marked aligned with K-003'
      );

      // Select G-012 node in West quadrant -> Inspector blocks comparison
      const g012Node = container.querySelector('[data-testid="xm-node-annual-G-012"]') as HTMLButtonElement;
      await act(async () => {
        g012Node.click();
      });
      const inspMismatch = container.querySelector('[data-testid="xmatrix-inspector-unit-mismatch-G-012"]');
      assert.ok(inspMismatch, `Inspector must show K-003 unit mismatch for G-012 (year ${activeYear})`);
      assert.match(inspMismatch.textContent || '', /stops\/wk/i);

      // Open panel for G-012 and jump to Step 4 -> shows editor-kpi-unit-mismatch and hides monthly comparison preview
      const inspPanelBtn = container.querySelector('[data-testid="inspector-inspect-panel-btn"]') as HTMLButtonElement;
      await act(async () => {
        inspPanelBtn.click();
      });
      const step4Btn = container.querySelector('[data-testid="xmatrix-step-4"]') as HTMLButtonElement;
      await act(async () => {
        step4Btn.click();
      });
      assert.ok(container.querySelector('[data-testid="editor-kpi-unit-mismatch"]'));
      assert.equal(container.querySelector('[data-testid="editor-kpi-monthly-preview"]'), null);
      assert.equal(container.querySelector('[data-testid="editor-kpi-plan-review"]'), null);

      // Close panel
      await act(async () => {
        (container.querySelector('[data-testid="xmatrix-editor-close"]') as HTMLButtonElement).click();
      });

      // 2. Shared KPI K-001 (G-001 80% 2027-2029, G-002 75% 2027, G-011 74% 2027): never arbitrarily selects G-001 as sole owner
      const k001Node = container.querySelector('[data-testid="xm-node-kpi-K-001"]') as HTMLButtonElement;
      await act(async () => {
        k001Node.click();
      });
      const sharedKpiBox = container.querySelector('[data-testid="xmatrix-inspector-shared-kpi-K-001"]');
      assert.ok(sharedKpiBox, `K-001 inspector must show shared KPI disclosure (year ${activeYear})`);
      assert.match(sharedKpiBox.textContent || '', /80 %/);
      assert.match(sharedKpiBox.textContent || '', /75 %/);
      assert.match(sharedKpiBox.textContent || '', /74 %/);
      assert.match(sharedKpiBox.textContent || '', /gemensamma|inte uppdelade/i);

      // Clicking the shared-KPI check pill opens panel on Step 4 with shared KPI disclosure and WITHOUT arbitrarily picking first goal
      const k001Check = container.querySelector('[data-testid="xmatrix-check-SHARED_KPI_TARGET_CONFLICT-K-001"]') as HTMLButtonElement | null;
      assert.ok(k001Check);
      await act(async () => {
        k001Check.click();
      });
      const sharedDisclosure = container.querySelector('[data-testid="editor-shared-kpi-disclosure"]');
      assert.ok(sharedDisclosure, 'Panel Step 4 must show shared KPI disclosure listing all linked goals');
      assert.match(sharedDisclosure.textContent || '', /80 %/);
      assert.match(sharedDisclosure.textContent || '', /75 %/);
      assert.match(sharedDisclosure.textContent || '', /74 %/);
      const goalSelect = container.querySelector('[data-testid="editor-readonly-goal-select"]') as HTMLSelectElement;
      assert.equal(goalSelect.value, '', 'Opening a shared KPI check must NOT arbitrarily select the first goal');

      // 3. Multi-year strategic goal G-001 (2027–2029): strictly separated from annual goals
      await act(async () => {
        setSelectVal(goalSelect, 'G-001');
      });
      const step1Btn = container.querySelector('[data-testid="xmatrix-step-1"]') as HTMLButtonElement;
      await act(async () => {
        step1Btn.click();
      });
      const stratBadge = container.querySelector('[data-testid="editor-strategic-horizon-badge"]');
      assert.ok(stratBadge, 'G-001 must show multi-year strategic horizon badge in Step 1');
      assert.match(stratBadge.textContent || '', /2027–2029/);

      const g001ChainRow = container.querySelector('[data-testid="xmatrix-chain-row-G-001"]');
      assert.ok(g001ChainRow);
      assert.match(g001ChainRow.textContent || '', /Strategiskt \(2027–2029\)/);
      assert.doesNotMatch(g001ChainRow.textContent || '', /Godkänt årsmål:/);
    } finally {
      await unmount();
    }
  }
});

test('P9B-3: All 6 roles respect read-only/access boundaries and Site: Uppsala scope isolates Falkenberg with zero leakage', async () => {
  const allSixRoles: SafeQmsRole[] = [
    'Administratör',
    'General director',
    'Department director',
    'QMS auditor',
    'Auditor',
    'Basic user',
  ];

  for (const role of allSixRoles) {
    const writes: string[] = [];
    const { mockValue } = buildNordicSharedContext({
      year: '2029',
      scope: 'Organization',
      role,
      writeSpy: (op) => writes.push(op),
    });
    const { container, unmount } = await renderNordicXMatrix(mockValue, 'sv');

    try {
      assert.equal(container.querySelector('[data-testid="xmatrix-open-editor-btn"]'), null);
      if (role === 'Basic user') {
        assert.equal(
          container.querySelector('[data-testid="xmatrix-inspect-panel-btn"]'),
          null,
          'Basic user must not see matrix planning/inspect button'
        );
        assert.equal(container.querySelector('[data-testid="xmatrix-checks-strip"]'), null);
      } else {
        const inspectBtn = container.querySelector('[data-testid="xmatrix-inspect-panel-btn"]') as HTMLButtonElement | null;
        assert.ok(inspectBtn, `${role} should be able to open read-only inspector panel`);
        assert.ok(container.querySelector('[data-testid="xmatrix-readonly-notice"]'));
        await act(async () => {
          inspectBtn.click();
        });
        const panel = container.querySelector('[data-testid="xmatrix-editor-panel"]');
        assert.ok(panel, `${role} panel should open cleanly in read-only mode`);
        assert.ok(panel.querySelector('[data-testid="xmatrix-editor-readonly"]'));
        assert.equal(panel.querySelector('[data-testid="editor-save-goal-btn"]'), null);
      }
      assert.equal(writes.length, 0, `${role} must trigger zero writes`);
    } finally {
      await unmount();
    }
  }

  // Site: Uppsala scope isolation -> zero Falkenberg goals in matrix, chain list, checks, or panel switcher
  const { mockValue: uppCtx } = buildNordicSharedContext({
    year: '2029',
    scope: 'Site: Uppsala',
    role: 'Department director',
  });
  const { container, unmount } = await renderNordicXMatrix(uppCtx, 'sv');
  try {
    const bodyText = container.textContent || '';
    assert.doesNotMatch(bodyText, /Falkenberg/i, 'Uppsala scope must never leak Falkenberg goals or checks');
    assert.equal(container.querySelector('[data-testid="xmatrix-chain-row-G-006"]'), null);
    assert.equal(container.querySelector('[data-testid="xmatrix-chain-row-G-011"]'), null);
    assert.ok(container.querySelector('[data-testid="xmatrix-chain-row-G-002"]'));

    // Open read-only panel -> goal switcher must also exclude Falkenberg goals
    await act(async () => {
      (container.querySelector('[data-testid="xmatrix-inspect-panel-btn"]') as HTMLButtonElement).click();
    });
    const switcher = container.querySelector('[data-testid="editor-readonly-goal-select"]') as HTMLSelectElement;
    const optionValues = Array.from(switcher.options).map((o) => o.value);
    assert.ok(!optionValues.includes('G-006'), 'Panel switcher must not leak Falkenberg G-006');
    assert.ok(!optionValues.includes('G-011'), 'Panel switcher must not leak Falkenberg G-011');
  } finally {
    await unmount();
  }
});

test('P9B-4: Bilingual SV/EN parity and responsive mobile/desktop layout guards on real Nordic Operations view', async () => {
  for (const lang of ['sv', 'en'] as const) {
    const { mockValue } = buildNordicSharedContext({
      year: '2029',
      scope: 'Organization',
      role: 'General director',
    });
    const { container, unmount } = await renderNordicXMatrix(mockValue, lang);

    try {
      const page = container.querySelector('[data-testid="xmatrix-page"]');
      assert.ok(page);
      assert.match(page.className, /overflow-x-clip/, 'XMatrixPage must guard horizontal overflow on mobile viewports');
      assert.match(page.className, /max-w-full/);

      const noticeText = container.querySelector('[data-testid="xmatrix-readonly-notice"]')?.textContent || '';
      const inspectBtnText = container.querySelector('[data-testid="xmatrix-inspect-panel-btn"]')?.textContent || '';
      const checksText = container.querySelector('[data-testid="xmatrix-checks-strip"]')?.textContent || '';

      if (lang === 'sv') {
        assert.match(noticeText, /Delad arbetsyta är skrivskyddad/i);
        assert.match(inspectBtnText, /Planeringspanel \(läsläge\)/i);
        assert.match(checksText, /Kontroller & avvikelser/i);
      } else {
        assert.match(noticeText, /Viewing shared workspace in read-only mode/i);
        assert.match(inspectBtnText, /Plan Panel \(Read-only\)/i);
        assert.match(checksText, /Completeness & Exception Checks/i);
        assert.doesNotMatch(inspectBtnText, /Planeringspanel/);
        assert.doesNotMatch(noticeText, /skrivskyddad/);
      }

      // Open panel and verify localized read-only banner and mobile-safe max-w-full drawer
      await act(async () => {
        (container.querySelector('[data-testid="xmatrix-inspect-panel-btn"]') as HTMLButtonElement).click();
      });
      const panel = container.querySelector('[data-testid="xmatrix-editor-panel"]');
      assert.ok(panel);
      assert.match(panel.className, /max-w-full|w-full/);
      const roBanner = panel.querySelector('[data-testid="xmatrix-editor-readonly"]')?.textContent || '';
      if (lang === 'sv') {
        assert.match(roBanner, /Delad arbetsyta i läsläge/i);
      } else {
        assert.match(roBanner, /Shared workspace read-only inspection/i);
      }
    } finally {
      await unmount();
    }
  }
});

// ---------------------------------------------------------------------------
// FAS 9B – Acceptance fixes before GitHub:
// (1) Consistent unit/period/horizon rules in Overview & Strategy views (G-012 / K-003)
// (2) Shared KPI series & historical year separation in X-Matrix Chain List & Inspector
// (3) Clean read-only copy in XMatrixEditorPanel & Inspector (SV/EN)
// ---------------------------------------------------------------------------

async function renderNordicComponent(
  mockValue: Record<string, unknown>,
  node: React.ReactElement,
  lang: 'sv' | 'en' = 'sv'
): Promise<{ container: HTMLDivElement; unmount: () => Promise<void> }> {
  window.sessionStorage.clear();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <LanguageProvider forcedLang={lang}>
        <WorkspaceContext.Provider value={mockValue as unknown as WorkspaceContextValue}>
          {node}
        </WorkspaceContext.Provider>
      </LanguageProvider>
    );
  });
  return {
    container,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

test('P9B-5: Overview and Strategy views block unit mismatch (G-012/K-003), multi-year and historical-year comparisons consistently while preserving source data', async () => {
  const { seed, mockValue } = buildNordicSharedContext({
    year: '2029',
    scope: 'Organization',
    role: 'Administratör',
  });

  // Domain helper unit checks on real Nordic seed records
  const g012 = seed.goals.find((g) => g.id === 'G-012')!;
  const k003 = seed.kpis.find((k) => k.id === 'K-003')!;
  const g012Cmp = evaluateGoalKpiComparison({
    goal: g012,
    kpi: k003,
    activePlanYear: '2029',
    sharingGoals: seed.goals.filter((g) => g.kpi === k003.id),
  });
  assert.equal(g012Cmp.comparable, false);
  assert.equal(g012Cmp.issue, 'unit_mismatch');

  // Single-owner same-year goal on plan year 2027 (G-003 -> K-002) remains comparable
  const g003 = seed.goals.find((g) => g.id === 'G-003')!;
  const k002 = seed.kpis.find((k) => k.id === 'K-002')!;
  const g003SameYear = evaluateGoalKpiComparison({
    goal: g003,
    kpi: k002,
    activePlanYear: '2027',
    sharingGoals: seed.goals.filter((g) => g.kpi === k002.id),
  });
  assert.equal(g003SameYear.comparable, true);
  assert.equal(g003SameYear.issue, null);

  // OverviewPage on plan year 2029 (SV & EN)
  for (const lang of ['sv', 'en'] as const) {
    const { container, unmount } = await renderNordicComponent(mockValue, <OverviewPage />, lang);
    try {
      // G-012 must NEVER show "82 / 18 stops/wk" or "Off track" / "Avvikelse"
      const g012Row = container.querySelector('[data-testid="overview-goal-row-G-012"]');
      assert.ok(g012Row, 'G-012 must be rendered in OverviewPage');
      const g012TargetText = container.querySelector('[data-testid="overview-goal-target-G-012"]')?.textContent || '';
      const g012StatusText = container.querySelector('[data-testid="overview-goal-status-G-012"]')?.textContent || '';
      assert.match(g012TargetText, /18\s*stops\/wk/i, 'Source target 18 stops/wk must be preserved');
      assert.doesNotMatch(g012TargetText, /82\s*\/\s*18/, 'Must never compare K-003 value 82 (h) against 18 stops/wk');
      assert.doesNotMatch(g012TargetText, /\b82\b/, 'K-003 hours figure must not be rendered as G-012 actual');
      assert.doesNotMatch(g012StatusText, /Off track|Avvikelse|I fas|On track/i);
      if (lang === 'sv') {
        assert.match(g012StatusText, /Ej jämförbar/i);
        assert.match(g012TargetText, /Enhetskonflikt/i);
      } else {
        assert.match(g012StatusText, /Not comparable/i);
        assert.match(g012TargetText, /Unit mismatch/i);
      }

      // Strategic 2027-2029 pillar G-001 must not display single-year actual/target ratio "73 / 80 %"
      const pillarG001 = container.querySelector('[data-testid="overview-pillar-card-G-001"]')?.textContent || '';
      assert.match(pillarG001, /80\s*%/);
      assert.doesNotMatch(pillarG001, /73\s*\/\s*80/);
      assert.doesNotMatch(pillarG001, /Off track|Avvikelse/i);
      if (lang === 'sv') {
        assert.match(pillarG001, /Strategiskt/i);
      } else {
        assert.match(pillarG001, /Strategic/i);
      }

      // Historical 2027 annual goal G-011 on 2029 plan year must be marked historical, not 2029 Off track
      const g011Status = container.querySelector('[data-testid="overview-goal-status-G-011"]')?.textContent || '';
      assert.doesNotMatch(g011Status, /Off track|Avvikelse/i);
      assert.match(g011Status, /2027/);

      // Goals summary tile must not count non-comparable goals as on-track or off-track
      const summaryText = container.querySelector('[data-testid="overview-goals-status-summary"]')?.textContent || '';
      assert.match(summaryText, /0\s*(i fas|on track)/i);
      assert.match(summaryText, /0\s*(risk\/avvikelse|risk\/off)/i);
      assert.match(summaryText, /14\s*(ej jämförbara|not comparable)/i);
    } finally {
      await unmount();
    }
  }

  // PillarsPage and CascadePage enforce identical unit-mismatch and horizon protection
  const { container: pillarsEl, unmount: unmountPillars } = await renderNordicComponent(mockValue, <PillarsPage />, 'sv');
  try {
    const pText = pillarsEl.textContent || '';
    assert.doesNotMatch(pText, /73\s*\/\s*80/);
    assert.match(pText, /Strategiskt/i);
  } finally {
    await unmountPillars();
  }

  const { container: cascadeEl, unmount: unmountCascade } = await renderNordicComponent(mockValue, <CascadePage />, 'sv');
  try {
    const cText = cascadeEl.textContent || '';
    assert.doesNotMatch(cText, /82\s*\/\s*18/);
    assert.match(cText, /Ej jämförbar/i);
  } finally {
    await unmountCascade();
  }
});

test('P9B-6: X-Matrix Chain List and Inspector label shared KPIs as shared non-unit-specific series and keep 2027 annual goals separate from 2029 evaluation', async () => {
  for (const lang of ['sv', 'en'] as const) {
    const { mockValue } = buildNordicSharedContext({
      year: '2029',
      scope: 'Organization',
      role: 'Administratör',
    });
    const { container, unmount } = await renderNordicXMatrix(mockValue, lang);

    try {
      // G-011 (2027 annual goal, 74%, shared K-001) and G-001 (2027-2029 strategic goal, 80%, shared K-001)
      const g011Row = container.querySelector('[data-testid="xmatrix-chain-row-G-011"]');
      const g001Row = container.querySelector('[data-testid="xmatrix-chain-row-G-001"]');
      assert.ok(g011Row && g001Row, 'G-011 and G-001 must remain traceable in Chain View');

      const g011Shared = g011Row.querySelector('[data-testid="xmatrix-shared-kpi-series-G-011"]')?.textContent || '';
      const g001Shared = g001Row.querySelector('[data-testid="xmatrix-shared-kpi-series-G-001"]')?.textContent || '';
      assert.ok(g011Shared.length > 0, 'G-011 must render dedicated shared KPI series label');
      assert.ok(g001Shared.length > 0, 'G-001 must render dedicated shared KPI series label');

      // Must NOT show misleading goal-specific "KPI-plan 2029" or deviation banner on shared series
      assert.equal(g011Row.querySelector('[data-testid="xmatrix-kpi-plan-mismatch-G-011"]'), null);
      assert.equal(g001Row.querySelector('[data-testid="xmatrix-kpi-plan-mismatch-G-001"]'), null);
      assert.doesNotMatch(g011Row.textContent || '', /KPI-plan 2029|KPI plan 2029/i);
      assert.doesNotMatch(g001Row.textContent || '', /KPI-plan 2029|KPI plan 2029/i);

      // Historical 2027 annual goal G-011 must be explicitly marked as historical and not evaluated as 2029
      const histNote = g011Row.querySelector('[data-testid="xmatrix-historical-year-note-G-011"]')?.textContent || '';
      assert.ok(histNote.length > 0, 'Historical 2027 annual goal must show explicit historical-year note on plan year 2029');
      assert.doesNotMatch(g011Row.textContent || '', /Analysera avvikelsen|Investigate off-track/i);

      if (lang === 'sv') {
        assert.match(g011Shared, /Gemensam KPI-serie \(ej enhetsspecifik\)/i);
        assert.match(g001Shared, /Gemensam KPI-serie \(ej enhetsspecifik\)/i);
        assert.match(histNote, /Historiskt årsmål \(2027\).*bedöms inte som 2029-årsmål/i);
      } else {
        assert.match(g011Shared, /Shared KPI series \(not unit-specific\)/i);
        assert.match(g001Shared, /Shared KPI series \(not unit-specific\)/i);
        assert.match(histNote, /Historical annual goal \(2027\).*not evaluated as a 2029 annual goal/i);
      }

      // Click G-011 node -> Inspector must also show shared KPI series label & historical-year note
      const g011Node = container.querySelector('[data-testid="xm-node-annual-G-011"]') as HTMLButtonElement | null;
      assert.ok(g011Node);
      await act(async () => {
        g011Node.click();
      });
      const inspShared = container.querySelector('[data-testid="xmatrix-inspector-shared-kpi-series-G-011"]')?.textContent || '';
      const inspHist = container.querySelector('[data-testid="xmatrix-inspector-historical-year-G-011"]')?.textContent || '';
      assert.ok(inspShared.length > 0, 'Inspector must disclose shared non-unit-specific KPI series for G-011');
      assert.ok(inspHist.length > 0, 'Inspector must disclose historical 2027 year for G-011');
      if (lang === 'sv') {
        assert.match(inspShared, /Gemensam KPI-serie \(ej enhetsspecifik/i);
        assert.match(inspHist, /Historiskt årsmål \(2027\)/i);
      } else {
        assert.match(inspShared, /Shared KPI series \(not unit-specific/i);
        assert.match(inspHist, /Historical annual goal \(2027\)/i);
      }
    } finally {
      await unmount();
    }
  }
});

test('P9B-7: Read-only XMatrixEditorPanel and Inspector hide misleading editing instructions in both SV and EN while keeping full inspection controls', async () => {
  for (const lang of ['sv', 'en'] as const) {
    const { mockValue } = buildNordicSharedContext({
      year: '2029',
      scope: 'Organization',
      role: 'Administratör',
    });
    const { container, unmount } = await renderNordicXMatrix(mockValue, lang);

    try {
      // 1. Inspector empty hint must not tell read-only users they can adjust strength with one click
      const hintText = container.querySelector('[data-testid="xmatrix-inspector-hint"]')?.textContent || '';
      assert.ok(hintText.length > 0);
      assert.doesNotMatch(hintText, /one click|ett klick|ändra styrka|adjust strength/i);
      if (lang === 'sv') {
        assert.match(hintText, /skrivskyddad|granska/i);
      } else {
        assert.match(hintText, /read-only|inspect/i);
      }

      // 2. Open read-only side panel
      await act(async () => {
        (container.querySelector('[data-testid="xmatrix-inspect-panel-btn"]') as HTMLButtonElement).click();
      });
      const panel = container.querySelector('[data-testid="xmatrix-editor-panel"]');
      assert.ok(panel);

      // Mode toggle must NOT say "Direct edit" or "Direktredigera"
      const modeToggle = panel.querySelector('[data-testid="xmatrix-panel-mode-toggle"]') as HTMLButtonElement | null;
      assert.ok(modeToggle, 'Step/all-steps view toggle remains available in read-only panel');
      const modeText1 = modeToggle.textContent || '';
      assert.doesNotMatch(modeText1, /Direct edit|Direktredigera/i);
      if (lang === 'sv') {
        assert.match(modeText1, /Visa alla steg/i);
      } else {
        assert.match(modeText1, /View all steps/i);
      }

      // Approved-goal revision banner must NOT claim "Saving edits to an approved goal..."
      const revBanner = panel.querySelector('[data-testid="xmatrix-revision-banner"]')?.textContent || '';
      assert.ok(revBanner.length > 0, 'Approved goal revision banner should render for active approved goal');
      assert.doesNotMatch(revBanner, /Saving edits to an approved goal|Om du ändrar ett godkänt mål/i);
      if (lang === 'sv') {
        assert.match(revBanner, /Skrivskyddad granskning av aktivt godkänt mål/i);
      } else {
        assert.match(revBanner, /Read-only inspection of the active approved goal/i);
      }

      // Toggle to all-steps inspection view still works and shows neutral step-by-step label
      await act(async () => {
        modeToggle.click();
      });
      const modeText2 = modeToggle.textContent || '';
      assert.doesNotMatch(modeText2, /Direct edit|Direktredigera/i);
      if (lang === 'sv') {
        assert.match(modeText2, /Steg för steg/i);
      } else {
        assert.match(modeText2, /Step-by-step/i);
      }

      // Overall panel text must never contain forbidden edit-instruction phrases
      const fullPanelText = panel.textContent || '';
      assert.doesNotMatch(fullPanelText, /Direct edit|Direktredigera/i);
      assert.doesNotMatch(fullPanelText, /Saving edits to an approved goal|Om du ändrar ett godkänt mål/i);
    } finally {
      await unmount();
    }
  }
});

// ---------------------------------------------------------------------------
// FAS 9C – Isolated Runnable Synthetic Data-Linkage Pilot (Zero live writes)
// Uses synthetic copy of SafeQMS · Nordic Operations structure & fictional IDs
// ---------------------------------------------------------------------------

function buildNordicPilotSourceSnapshot(): {
  snapshot: LegacyWorkspaceSnapshot;
  units: OrgUnit[];
  decisions: ExplicitMigrationDecisions;
} {
  const seed = createSeedDataset(
    NORDIC_OPS_DEMO_WORKSPACE_ID,
    'uid_no_admin',
    'Synth Admin',
    'SafeQMS · Nordic Operations (Synthetic Pilot Copy)'
  );
  const units: OrgUnit[] = NORDIC_OPS_SYNTH_ORG_UNITS.map((u) => ({
    id: u.id,
    kind: u.kind as OrgUnitKind,
    name: u.name,
    parentId: u.parentId,
    legacyScopeKey: u.legacyScopeKey,
  }));
  const snapshot: LegacyWorkspaceSnapshot = {
    workspaceId: seed.workspace.id,
    workspaceName: seed.workspace.name,
    plans: seed.plans,
    goals: seed.goals,
    kpis: seed.kpis,
    initiatives: seed.initiatives,
    projects: seed.projects,
    tasks: seed.tasks,
    relations: seed.relations,
    kpiOwners: seed.kpiOwners,
    pulseCards: seed.pulseCards,
    safetyCross: seed.safetyCross,
    blockers: seed.blockers,
    reviews: seed.reviews,
    catchballs: seed.catchballs,
    approvals: seed.approvals,
    activities: seed.activities,
    members: NORDIC_OPS_PILOT_SYNTH_MEMBERS as unknown as LegacyWorkspaceSnapshot['members'],
  };
  const decisions = buildNordicPilotSyntheticDecisions() as unknown as ExplicitMigrationDecisions;
  return { snapshot, units, decisions };
}

test('P9C-1: Dry-run with incomplete, missing, or invalid decisions is strictly NO-GO across all 7 decision areas (zero guessing)', () => {
  const { snapshot, units, decisions } = buildNordicPilotSourceSnapshot();

  // 0. Empty decisions -> NO-GO
  const emptyPlan = createDryRunMigrationPlan(snapshot, units, {});
  assert.equal(emptyPlan.canApply, false);
  assert.equal(emptyPlan.blockReason, 'unresolved_manual_decisions');
  assert.ok(emptyPlan.unresolvedBlockers.length >= 25, 'All ambiguous/conflicting items must block');
  const blockedApply = applyMigrationPlanInMemory(snapshot, emptyPlan);
  assert.equal(blockedApply.ok, false);
  if (!blockedApply.ok) assert.equal(blockedApply.code, 'unresolved_manual_decisions');

  // 1. Missing K-003/G-012 micro-stops split -> NO-GO
  const missingG012 = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  delete missingG012.kpiSplitDecisions!['G-012'];
  const planNoG012 = createDryRunMigrationPlan(snapshot, units, missingG012);
  assert.equal(planNoG012.canApply, false);
  assert.ok(planNoG012.unresolvedBlockers.some((d) => d.id === 'disc-unit-mismatch-K-003-G-012'));

  // 1b. Wrong unit ('h') or reusing 'K-003' for G-012 -> NO-GO
  const wrongUnitG012 = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  wrongUnitG012.kpiSplitDecisions!['G-012'].unit = 'h';
  assert.equal(createDryRunMigrationPlan(snapshot, units, wrongUnitG012).canApply, false);

  // 2. Shared KPI K-001 split WITHOUT explicit historical disposition -> NO-GO (never guess unknown historical split!)
  const missingK001Hist = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  delete missingK001Hist.sharedKpiHistoricalDispositions!['K-001'];
  const planNoK001Hist = createDryRunMigrationPlan(snapshot, units, missingK001Hist);
  assert.equal(planNoK001Hist.canApply, false);
  assert.ok(planNoK001Hist.unresolvedBlockers.some((d) => d.id === 'disc-shared-kpi-K-001'));

  // 3. K-005 energy unit label variance WITHOUT explicit standardization confirmation -> NO-GO
  const missingK005Std = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  delete missingK005Std.unitStandardizationDecisions!['K-005'];
  const planNoK005Std = createDryRunMigrationPlan(snapshot, units, missingK005Std);
  assert.equal(planNoK005Std.canApply, false);
  assert.ok(planNoK005Std.unresolvedBlockers.some((d) => d.category === 'kpi_unit_label_variance' && d.recordId === 'K-005'));

  // 4. Safety Cross missing OR unknown unitId -> NO-GO
  const missingSC = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  delete missingSC.unitOverrides!['safetyCross:Department_Production__2027-07'];
  assert.equal(createDryRunMigrationPlan(snapshot, units, missingSC).canApply, false);

  const invalidSC = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  invalidSC.unitOverrides!['safetyCross:Department_Production__2027-07'] = 'dept_nonexistent';
  assert.equal(createDryRunMigrationPlan(snapshot, units, invalidSC).canApply, false);

  // 5. Task assignee missing OR referencing unknown synthetic UID -> NO-GO
  const missingTask = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  delete missingTask.taskAssigneeOverrides!['T-003'];
  assert.equal(createDryRunMigrationPlan(snapshot, units, missingTask).canApply, false);

  const unknownTaskUid = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  unknownTaskUid.taskAssigneeOverrides!['T-003'] = { assigneeUid: 'uid_ghost_user' };
  const planGhostTask = createDryRunMigrationPlan(snapshot, units, unknownTaskUid);
  assert.equal(planGhostTask.canApply, false);
  assert.ok(planGhostTask.unresolvedBlockers.some((d) => d.collection === 'tasks' && d.recordId === 'T-003'));

  // 6. Member with empty/missing unit assignment -> NO-GO
  const snapshotWithUnassignedMember = JSON.parse(JSON.stringify(snapshot)) as LegacyWorkspaceSnapshot;
  snapshotWithUnassignedMember.members!.push({
    uid: 'uid_unassigned',
    displayName: 'Synth Unassigned',
    safeqmsRole: 'Basic user',
    assignedSite: '',
    assignedDepartment: '',
  });
  const planNoMemberUnit = createDryRunMigrationPlan(snapshotWithUnassignedMember, units, decisions);
  assert.equal(planNoMemberUnit.canApply, false);
  assert.ok(planNoMemberUnit.unresolvedBlockers.some((d) => d.collection === 'members' && d.recordId === 'uid_unassigned'));

  // 7. Missing strategic horizon override on G-001 -> NO-GO
  const missingHorizon = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  delete missingHorizon.goalHorizonOverrides!['G-001'];
  assert.equal(createDryRunMigrationPlan(snapshot, units, missingHorizon).canApply, false);
});

test('P9C-2: Synthetic pilot splits K-003/G-012 without copying hours, separates K-001/K-006/K-007 with archived provenance and null starts, and standardizes K-005 without numeric conversion', () => {
  const { snapshot, units, decisions } = buildNordicPilotSourceSnapshot();
  const plan = createDryRunMigrationPlan(snapshot, units, decisions, '2027-07-15T10:00:00.000Z');
  assert.equal(plan.canApply, true, `Expected GO plan, remaining blockers: ${plan.unresolvedBlockers.map((b) => b.id).join(', ')}`);
  assert.equal(plan.unresolvedBlockers.length, 0);

  const applied = applyMigrationPlanInMemory(snapshot, plan, '2027-07-15T10:00:00.000Z');
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  const mig = applied.migratedSnapshot;

  // (1) K-003 stays hours for G-004; G-012 gets separate micro-stops KPI in stops/wk with 12 null actuals (ZERO copied hours!)
  const g004 = mig.goals!.find((g) => g.id === 'G-004')!;
  const g012 = mig.goals!.find((g) => g.id === 'G-012')!;
  const k003 = mig.kpis!.find((k) => k.id === 'K-003')!;
  const kMicro = mig.kpis!.find((k) => k.id === 'K-003-MICRO')!;
  assert.equal(g004.kpi, 'K-003');
  assert.equal(g004.target, 80);
  assert.equal(g004.unit, 'h');
  assert.equal(k003.unit, 'h');
  assert.deepEqual(k003.values, [100, 95, 93, 91, 89, 85, 82, null, null, null, null, null]);

  assert.equal(g012.kpi, 'K-003-MICRO');
  assert.equal(g012.legacyKpiId, 'K-003');
  assert.equal(g012.target, 18);
  assert.equal(g012.unit, 'stops/wk');
  assert.equal(kMicro.unit, 'stops/wk');
  assert.equal(kMicro.direction, 'lower');
  assert.equal(kMicro.unitId, 'dept_uppsala_prod');
  assert.equal(kMicro.values.length, 12);
  assert.ok(kMicro.values.every((v) => v === null), 'G-012 micro-stops series MUST start all-null and never copy K-003 hours');
  assert.ok(kMicro.targets.every((v) => v === null), 'G-012 monthly targets must not fabricate K-003 hour targets');

  // (2) K-001, K-006, K-007 & K-005 preserved separately in archivedSharedKpiSeries with full provenance
  const archived = mig.archivedSharedKpiSeries || [];
  assert.deepEqual(
    archived.map((a) => a.sourceKpiId).sort(),
    ['K-001', 'K-005', 'K-006', 'K-007']
  );
  const archK001 = archived.find((a) => a.sourceKpiId === 'K-001')!;
  assert.equal(archK001.disposition, 'preserved_shared_unknown_split');
  assert.deepEqual(archK001.originalLinkedGoalIds, ['G-001', 'G-002', 'G-011']);
  assert.deepEqual(archK001.values, [68, 69, 70, 71, 70, 72, 73]);
  assert.deepEqual(archK001.targets, [69, 70, 71, 72, 73, 74, 75, 75, 75, 75, 75, 75]);
  assert.ok(archK001.provenanceNote.length > 0);
  // Active KPIs no longer contain unsplit shared K-001/K-005/K-006/K-007
  assert.equal(mig.kpis!.find((k) => k.id === 'K-001'), undefined);
  assert.equal(mig.kpis!.find((k) => k.id === 'K-006'), undefined);
  assert.equal(mig.kpis!.find((k) => k.id === 'K-007'), undefined);
  assert.equal(mig.kpis!.find((k) => k.id === 'K-005'), undefined);

  // Respect approved targets and unit/year bindings on all split series, starting null
  const expectedSplits: Array<[string, string, number, string, string]> = [
    ['G-001', 'K-001-ORG-2027-2029', 80, '%', 'org_koncern'],
    ['G-002', 'K-001-UPP-2027', 75, '%', 'site_uppsala'],
    ['G-011', 'K-001-FAL-2027', 74, '%', 'site_falkenberg'],
    ['G-008', 'K-006-ORG-2027-2029', 95, '%', 'org_koncern'],
    ['G-007', 'K-006-UPP-2027', 95, '%', 'site_uppsala'],
    ['G-010', 'K-007-UPP-2027', 96, '%', 'site_uppsala'],
    ['G-013', 'K-007-UPP-QUAL-2027', 97, '%', 'dept_uppsala_qual'],
    ['G-009', 'K-005-ORG-2027-2029', 85, 'kWh/unit index', 'org_koncern'],
    ['G-006', 'K-005-FAL-2027', 85, 'kWh/unit index', 'site_falkenberg'],
  ];
  for (const [gid, sid, target, unit, unitId] of expectedSplits) {
    const goal = mig.goals!.find((g) => g.id === gid)!;
    const series = mig.kpis!.find((k) => k.id === sid)!;
    assert.equal(goal.kpi, sid);
    assert.equal(goal.target, target, `${gid} approved target must be preserved`);
    assert.equal(goal.unit, unit);
    assert.equal(goal.unitId, unitId);
    assert.ok(series, `Unit-specific series ${sid} must exist`);
    assert.equal(series.unitId, unitId);
    assert.equal(series.unit, unit);
    assert.equal(series.values.length, 12);
    assert.ok(series.values.every((v) => v === null), `${sid} must start null with zero fabricated actuals`);
    assert.ok(series.targets.every((v) => v === null), `${sid} must not fabricate wrong monthly targets`);
  }

  // (3) K-005 standardized unit label with ZERO numeric conversion and full source provenance
  const g009 = mig.goals!.find((g) => g.id === 'G-009')!;
  const g006 = mig.goals!.find((g) => g.id === 'G-006')!;
  const archK005 = archived.find((a) => a.sourceKpiId === 'K-005')!;
  assert.equal(g009.unit, 'kWh/unit index');
  assert.equal(g009.legacyUnit, 'index');
  assert.equal(g009.baseline, 100);
  assert.equal(g009.target, 85);
  assert.equal(g006.unit, 'kWh/unit index');
  assert.equal(g006.baseline, 100);
  assert.equal(g006.target, 85);
  assert.equal(archK005.unit, 'index');
  assert.deepEqual(archK005.values.slice(0, 7), [100, 98, 96, 94, 93, 90, 88]);
});

test('P9C-3: Migrated synthetic pilot preserves all source records, marks historical approvals as Not recorded, resolves all discrepancies in audit and UI views with zero double-counting', async () => {
  const { snapshot, units, decisions } = buildNordicPilotSourceSnapshot();
  const plan = createDryRunMigrationPlan(snapshot, units, decisions, '2027-07-15T10:00:00.000Z');
  const applied = applyMigrationPlanInMemory(snapshot, plan, '2027-07-15T10:00:00.000Z');
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  const mig = applied.migratedSnapshot;

  // Goal uniqueness: exact 4 strategic (2027-2029) + 10 annual (2027) = 14 unique goals
  assert.equal(mig.goals!.length, 14);
  assert.equal(new Set(mig.goals!.map((g) => g.id)).size, 14);
  const stratGoals = mig.goals!.filter((g) => g.horizon === 'strategic');
  const annualGoals = mig.goals!.filter((g) => g.horizon === 'annual');
  assert.equal(stratGoals.length, 4);
  assert.deepEqual(stratGoals.map((g) => g.id).sort(), ['G-001', 'G-005', 'G-008', 'G-009']);
  for (const sg of stratGoals) {
    assert.equal(sg.year, '2027');
    assert.equal(sg.endYear, '2029');
    assert.equal(sg.legacyYear, '2027–2029');
  }
  assert.equal(annualGoals.length, 10);
  for (const ag of annualGoals) {
    assert.equal(ag.year, '2027');
  }

  // Exact preservation of every source goal ID, target, revision, approval status, relations, activities, reviews, tasks, safetyCross
  for (const orig of snapshot.goals!) {
    const cur = mig.goals!.find((g) => g.id === orig.id)!;
    assert.ok(cur);
    assert.equal(cur.title, orig.title);
    assert.equal(cur.target, orig.target);
    assert.equal(cur.baseline, orig.baseline);
    assert.equal(cur.revision, orig.revision);
    assert.equal(cur.status, orig.status);
    assert.equal(cur.approval, orig.approval);
  }
  assert.equal(mig.relations!.length, snapshot.relations!.length);
  assert.deepEqual(mig.relations!.map((r) => r.id), snapshot.relations!.map((r) => r.id));
  assert.equal(mig.activities!.length, snapshot.activities!.length);
  assert.deepEqual(mig.activities!.map((a) => a.id), snapshot.activities!.map((a) => a.id));
  assert.equal(mig.reviews!.length, snapshot.reviews!.length);
  assert.equal(mig.catchballs!.length, snapshot.catchballs!.length);
  assert.equal(mig.tasks!.length, 16);
  assert.equal(mig.safetyCross!.length, 5);

  // Historical approvals AP-001..AP-007 preserved without fabricated snapshots/dates/approvers
  assert.equal(mig.approvals!.length, 7);
  for (const ap of mig.approvals!) {
    assert.equal(ap.approvedSnapshot, undefined);
    assert.equal(ap.proposedSnapshot, undefined);
    assert.equal(ap.resolvedAt, undefined);
  }

  // Post-migration discrepancy audit: ZERO critical issues, ZERO manual decisions, ZERO unit/shared/mapping/length/dangling issues
  const postReport = buildSharedWorkspaceDiscrepancyReport(mig, units);
  assert.equal(postReport.summary.criticalCount, 0, `Unexpected critical discrepancies: ${JSON.stringify(postReport.discrepancies.filter((d) => d.severity === 'critical'))}`);
  assert.equal(postReport.summary.manualDecisionCount, 0, `Unexpected manual decisions: ${JSON.stringify(postReport.manualDecisionsRequired)}`);
  const remainingCats = [...new Set(postReport.discrepancies.map((d) => d.category))];
  assert.deepEqual(remainingCats, ['incomplete_approval_snapshot'], 'Only non-fabricated legacy approval provenance notices should remain');
  assert.equal(postReport.discrepancies.length, 7);

  // Read-only bridge checks on migrated view: zero unit mismatch, zero shared-KPI conflict, zero multi-year text range warning
  const bridgeChecks = buildReadOnlyMatrixChecks({
    workspaceId: mig.workspaceId,
    workspaceName: mig.workspaceName,
    visibleGoals: mig.goals!,
    visibleInitiatives: mig.initiatives as unknown as Initiative[],
    visibleKpis: mig.kpis!,
    visibleRelations: mig.relations!,
    visibleKpiOwners: mig.kpiOwners!,
    visibleApprovals: mig.approvals!,
    visibleReviews: mig.reviews!,
    archivedSharedKpiSeries: mig.archivedSharedKpiSeries,
    activeMonthIndex: 6,
    units,
  });
  const checkCodes = new Set(bridgeChecks.checks.map((c) => c.code));
  assert.equal(checkCodes.has('KPI_UNIT_MISMATCH'), false);
  assert.equal(checkCodes.has('SHARED_KPI_TARGET_CONFLICT'), false);
  assert.equal(checkCodes.has('SHARED_KPI_SERIES'), false);
  assert.equal(checkCodes.has('KPI_UNIT_LABEL_VARIANCE'), false);
  assert.equal(checkCodes.has('MULTI_YEAR_STRATEGIC_HORIZON'), false);
  assert.equal(checkCodes.has('KPI_MISSING_PRIMARY_OWNER'), false);
  assert.equal(checkCodes.has('DANGLING_REFERENCE'), false);
  // Legacy approval provenance notice MUST remain visible (not fabricated)
  assert.equal(checkCodes.has('LEGACY_APPROVAL_SNAPSHOTS'), true);

  // Render real XMatrixPage & OverviewPage on migrated synthetic pilot data (plan year 2027)
  const { mockValue: baseCtx } = buildNordicSharedContext({
    year: '2027',
    scope: 'Organization',
    role: 'Administratör',
  });
  const migratedCtx = {
    ...baseCtx,
    goals: mig.goals!,
    kpis: mig.kpis!,
    initiatives: mig.initiatives!,
    projects: mig.projects!,
    tasks: mig.tasks!,
    relations: mig.relations!,
    kpiOwners: mig.kpiOwners!,
    approvals: mig.approvals!,
    reviews: mig.reviews!,
    catchballs: mig.catchballs!,
    activities: mig.activities!,
    domainSnapshot: {
      ...(baseCtx.domainSnapshot as Record<string, unknown>),
      goals: mig.goals!,
      kpis: mig.kpis!,
      relations: mig.relations!,
      kpiOwners: mig.kpiOwners!,
      approvals: mig.approvals!,
      activities: mig.activities!,
    },
  };

  // XMatrixPage view check
  const { container: xmEl, unmount: unmountXm } = await renderNordicXMatrix(migratedCtx, 'sv');
  try {
    const chainRows = Array.from(xmEl.querySelectorAll('[data-testid^="xmatrix-chain-row-"]'));
    assert.equal(chainRows.length, 14, 'Exactly 14 unique goals in migrated X-Matrix Chain View');
    assert.equal(new Set(chainRows.map((el) => el.getAttribute('data-testid'))).size, 14);
    assert.equal(xmEl.querySelectorAll('[data-testid^="xm-node-corp-"]').length, 4);
    assert.equal(xmEl.querySelectorAll('[data-testid^="xm-node-annual-"]').length, 10);
    assert.equal(xmEl.querySelector('[data-testid="xmatrix-unit-mismatch-G-012"]'), null);
    assert.equal(xmEl.querySelector('[data-testid="xmatrix-shared-kpi-series-G-001"]'), null);
    assert.equal(xmEl.querySelector('[data-testid="xmatrix-shared-kpi-series-G-011"]'), null);
    const g012RowText = xmEl.querySelector('[data-testid="xmatrix-chain-row-G-012"]')?.textContent || '';
    assert.match(g012RowText, /18\s*stops\/wk/i);
    assert.doesNotMatch(g012RowText, /\b82\b/, 'K-003 hours 82 must never appear on G-012');
  } finally {
    await unmountXm();
  }

  // OverviewPage view check
  const { container: ovEl, unmount: unmountOv } = await renderNordicComponent(migratedCtx, <OverviewPage />, 'sv');
  try {
    const g012Target = ovEl.querySelector('[data-testid="overview-goal-target-G-012"]')?.textContent || '';
    const g012Status = ovEl.querySelector('[data-testid="overview-goal-status-G-012"]')?.textContent || '';
    assert.match(g012Target, /18\s*stops\/wk/i);
    assert.doesNotMatch(g012Target, /Enhetskonflikt|82/i);
    assert.doesNotMatch(g012Status, /Off track|Avvikelse/i);

    const g004Target = ovEl.querySelector('[data-testid="overview-goal-target-G-004"]')?.textContent || '';
    assert.match(g004Target, /82\s*\/\s*80\s*h/i, 'G-004 keeps K-003 hours 82 / 80 h cleanly');
  } finally {
    await unmountOv();
  }
});

test('P9C-4: Synthetic pilot migration is deterministic/atomic, rejects second run, rejects drifted snapshot across collections, and rolls back bit-for-bit', () => {
  const fixedNow = '2027-07-15T12:00:00.000Z';
  const { snapshot: snap1, units, decisions } = buildNordicPilotSourceSnapshot();
  const { snapshot: snap2 } = buildNordicPilotSourceSnapshot();
  const originalJson = JSON.stringify(snap1);

  // Deterministic & reproducible dry-run + apply
  const plan1 = createDryRunMigrationPlan(snap1, units, decisions, fixedNow);
  const plan2 = createDryRunMigrationPlan(snap2, units, decisions, fixedNow);
  assert.equal(plan1.canApply, true);
  assert.equal(JSON.stringify(plan1), JSON.stringify(plan2), 'Dry-run plan must be bit-for-bit deterministic');

  const res1 = applyMigrationPlanInMemory(snap1, plan1, fixedNow);
  const res2 = applyMigrationPlanInMemory(snap2, plan2, fixedNow);
  assert.equal(res1.ok, true);
  assert.equal(res2.ok, true);
  if (!res1.ok || !res2.ok) return;
  assert.equal(JSON.stringify(res1.migratedSnapshot), JSON.stringify(res2.migratedSnapshot), 'Applied migration must be bit-for-bit reproducible');

  // Input source snapshots were NOT mutated in place (atomic copy)
  assert.equal(JSON.stringify(snap1), originalJson);

  // Second run on already-migrated snapshot MUST be rejected (idempotency)
  const secondRun = applyMigrationPlanInMemory(res1.migratedSnapshot, plan1, fixedNow);
  assert.equal(secondRun.ok, false);
  if (!secondRun.ok) assert.equal(secondRun.code, 'already_migrated');

  // Changed snapshot in ANY collection (goal, task, safetyCross, KPI) MUST be rejected (checksum_mismatch)
  const driftTask = JSON.parse(originalJson) as LegacyWorkspaceSnapshot;
  driftTask.tasks![0].owner = 'Changed Role';
  const driftTaskRes = applyMigrationPlanInMemory(driftTask, plan1, fixedNow);
  assert.equal(driftTaskRes.ok, false);
  if (!driftTaskRes.ok) assert.equal(driftTaskRes.code, 'checksum_mismatch');

  const driftSC = JSON.parse(originalJson) as LegacyWorkspaceSnapshot;
  driftSC.safetyCross![0].scope = 'Site: Falkenberg';
  const driftSCRes = applyMigrationPlanInMemory(driftSC, plan1, fixedNow);
  assert.equal(driftSCRes.ok, false);
  if (!driftSCRes.ok) assert.equal(driftSCRes.code, 'checksum_mismatch');

  const driftKpi = JSON.parse(originalJson) as LegacyWorkspaceSnapshot;
  driftKpi.kpis![0].values[0] = 99;
  const driftKpiRes = applyMigrationPlanInMemory(driftKpi, plan1, fixedNow);
  assert.equal(driftKpiRes.ok, false);
  if (!driftKpiRes.ok) assert.equal(driftKpiRes.code, 'checksum_mismatch');

  // Lossless rollback restores bit-for-bit exact original snapshot
  const rolledBack = rollbackMigrationInMemory(plan1.backupSnapshot);
  assert.equal(JSON.stringify(rolledBack), originalJson);
});

test('P9C-5: Security boundaries fail closed when member identity or unit assignment is missing/unclear and enforce strict site/role isolation on migrated synthetic pilot', () => {
  const { snapshot, units, decisions } = buildNordicPilotSourceSnapshot();
  const plan = createDryRunMigrationPlan(snapshot, units, decisions, '2027-07-15T12:00:00.000Z');
  const applied = applyMigrationPlanInMemory(snapshot, plan, '2027-07-15T12:00:00.000Z');
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  const mig = applied.migratedSnapshot;
  const index = buildOrgHierarchyIndex(units);

  const toUnitGoal = (id: string) => {
    const g = mig.goals!.find((x) => x.id === id)!;
    return { id: g.id, title: g.title, unitId: g.unitId!, isPrivate: false, approval: g.approval };
  };
  const g001Org = toUnitGoal('G-001');
  const g002UppSite = toUnitGoal('G-002');
  const g003UppProd = toUnitGoal('G-003');
  const g012UppProd = toUnitGoal('G-012');
  const g011FalSite = toUnitGoal('G-011');
  const g006FalSite = toUnitGoal('G-006');

  const t003 = mig.tasks!.find((t) => t.id === 'T-003')!;
  const t001 = mig.tasks!.find((t) => t.id === 'T-001')!;
  const task003 = { id: t003.id, title: t003.title, unitId: t003.unitId!, assigneeUid: t003.assigneeUid!, status: 'In progress' as const };
  const task001 = { id: t001.id, title: t001.title, unitId: t001.unitId!, assigneeUid: t001.assigneeUid!, status: 'In progress' as const };

  // 1. Missing/empty assignedUnitIds -> ZERO access (fail-closed)
  const unassignedDir: ScopedPrincipal = { uid: 'uid_unassigned_dir', role: 'Department director', assignedUnitIds: [] };
  const unassignedBasic: ScopedPrincipal = { uid: 'uid_unassigned_basic', role: 'Basic user', assignedUnitIds: [] };
  assert.equal(canReadUnitGoal(index, unassignedDir, g003UppProd).allowed, false);
  assert.equal(canWriteUnitGoal(index, unassignedDir, g003UppProd), false);
  assert.equal(canReadUnitGoal(index, unassignedDir, g001Org).allowed, false);
  assert.equal(canReadUnitTask(index, unassignedBasic, task003), false);
  assert.equal(canWriteUnitTask(index, unassignedBasic, task003), false);

  // 2. Unknown / fabricated unit ID -> ZERO access (fail-closed)
  const ghostUnitUser: ScopedPrincipal = { uid: 'uid_ghost', role: 'Department director', assignedUnitIds: ['dept_ghost_999'] };
  assert.equal(canReadUnitGoal(index, ghostUnitUser, g003UppProd).allowed, false);
  assert.equal(canWriteUnitGoal(index, ghostUnitUser, g003UppProd), false);

  // 3. Cross-site isolation: Uppsala Prod director vs Falkenberg goals
  const uppDir: ScopedPrincipal = { uid: 'uid_no_upp_dir', role: 'Department director', assignedUnitIds: ['dept_uppsala_prod'] };
  const falDir: ScopedPrincipal = { uid: 'uid_no_fal_dir', role: 'Department director', assignedUnitIds: ['dept_falkenberg_prod'] };
  assert.equal(canWriteUnitGoal(index, uppDir, g003UppProd), true);
  assert.equal(canWriteUnitGoal(index, uppDir, g012UppProd), true);
  assert.equal(canReadUnitGoal(index, uppDir, g002UppSite).allowed, true, 'Ancestor site context readable');
  assert.equal(canWriteUnitGoal(index, uppDir, g002UppSite), false, 'Ancestor site context strictly read-only');
  assert.equal(canReadUnitGoal(index, uppDir, g001Org).allowed, true, 'Ancestor org context readable');
  assert.equal(canWriteUnitGoal(index, uppDir, g001Org), false);
  assert.equal(canReadUnitGoal(index, uppDir, g011FalSite).allowed, false, 'Uppsala director must NEVER read Falkenberg G-011');
  assert.equal(canWriteUnitGoal(index, uppDir, g011FalSite), false);
  assert.equal(canReadUnitGoal(index, uppDir, g006FalSite).allowed, false);
  assert.equal(canReadUnitGoal(index, falDir, g003UppProd).allowed, false, 'Falkenberg director must NEVER read Uppsala G-003');
  assert.equal(canReadUnitGoal(index, falDir, g012UppProd).allowed, false);

  // 4. Basic user writes ONLY tasks explicitly assigned to their verified UID (T-003 yes, T-001 no)
  const basicUser: ScopedPrincipal = { uid: 'uid_no_basic', role: 'Basic user', assignedUnitIds: ['dept_uppsala_prod'] };
  assert.equal(canReadUnitTask(index, basicUser, task003), true);
  assert.equal(canWriteUnitTask(index, basicUser, task003), true);
  assert.equal(canWriteUnitTask(index, basicUser, task001), false, 'Basic user must NOT modify another user task T-001');
  assert.equal(canWriteUnitGoal(index, basicUser, g003UppProd), false);

  // 5. Auditor is strictly read-only everywhere; QMS auditor has org-wide leadership/approval access (matches existing SafeQMS RBAC)
  const auditor: ScopedPrincipal = { uid: 'uid_no_auditor', role: 'Auditor', assignedUnitIds: ['dept_uppsala_prod'] };
  const qmsAuditor: ScopedPrincipal = { uid: 'uid_no_qms', role: 'QMS auditor', assignedUnitIds: ['org_koncern'] };
  assert.equal(canReadUnitGoal(index, auditor, g003UppProd).allowed, true);
  assert.equal(canReadUnitGoal(index, auditor, g011FalSite).allowed, false, 'Scoped Auditor must NOT read cross-site Falkenberg goal');
  assert.equal(canWriteUnitGoal(index, auditor, g003UppProd), false);
  assert.equal(canWriteUnitTask(index, auditor, task003), false);
  assert.equal(canReadUnitGoal(index, qmsAuditor, g001Org).allowed, true);
  assert.equal(canReadUnitGoal(index, qmsAuditor, g011FalSite).allowed, true);
});

test('P9C-6: Regression for React duplicate key warning chk-dev-kser_smed_changeover_upp_prod_2027 — unique check IDs and zero double-counted series checks', async () => {
  const s = createInitialLocalHierarchyState('oee_smed');
  const protoUnits = buildDefaultPrototypeUnits(true);
  const index = buildOrgHierarchyIndex(protoUnits);

  // Create a second goal sharing the same off-track SMED KPI series to reproduce the exact XM-33/XM-36 scenario
  const smedGoal = s.goals.find((g) => g.id === 'G_SMED_PROD')!;
  const smedSeries = s.kpiSeries.find((ks) => ks.id === 'kser_smed_changeover_upp_prod_2027')!;
  const offTrackSeries = {
    ...smedSeries,
    values: smedSeries.values.map((v, i) => (i === 6 ? 38 : v)),
  };
  const secondGoalSharingSeries = {
    ...smedGoal,
    id: 'G_SMED_PROD_SECOND',
    title: 'Second goal sharing SMED series',
  };

  const unwrappedInitiatives = s.initiatives.map((i) => i.initiative);
  const checks = runMatrixCompletenessChecks({
    visibleGoals: [smedGoal, secondGoalSharingSeries],
    visibleInitiatives: unwrappedInitiatives,
    visibleSeries: [offTrackSeries],
    kpiDefinitions: s.kpiDefinitions,
    relations: s.relations,
    kpiOwners: s.kpiOwners,
    activeMonthIndex: 6,
    index,
  });

  const ids = checks.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, `All check IDs must be strictly unique; got duplicates: ${ids.join(', ')}`);
  const devChecks = checks.filter((c) => c.id === 'chk-dev-kser_smed_changeover_upp_prod_2027');
  assert.equal(devChecks.length, 1, 'Deviation check for shared series must be emitted exactly once (zero double-counting)');

  // Also verify zero React duplicate-key console.error warnings when rendering XMatrixPage with shared off-track series
  const keyWarnings: string[] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    const joined = args.map((a) => String(a)).join(' ');
    if (/same key|chk-dev-/i.test(joined)) keyWarnings.push(joined);
  };
  try {
    const { mockValue: baseCtx } = buildNordicSharedContext({
      year: '2027',
      scope: 'Organization',
      role: 'General director',
    });
    const hierarchyCtx = {
      ...baseCtx,
      relations: s.relations,
      kpiOwners: s.kpiOwners,
      initiatives: unwrappedInitiatives,
      hierarchyData: {
        units: protoUnits,
        allGoals: [smedGoal, secondGoalSharingSeries],
        directGoals: [smedGoal, secondGoalSharingSeries],
        assignedUnitIds: ['org_koncern'],
        kpiDefinitions: s.kpiDefinitions,
        kpiSeries: [offTrackSeries],
        catchballs: s.catchballs,
        approvals: s.approvals,
        principal: {
          uid: 'uid_gd',
          role: 'General director' as SafeQmsRole,
          assignedUnitIds: ['org_koncern'],
        },
      },
      matrixPlanningWriteEnabled: true,
    };
    const { container, unmount } = await renderNordicXMatrix(hierarchyCtx, 'sv');
    try {
      const toggle = container.querySelector('[data-testid="xmatrix-checks-toggle"]') as HTMLButtonElement | null;
      if (toggle) {
        await act(async () => {
          toggle.click();
        });
      }
      assert.equal(keyWarnings.length, 0, `Expected zero duplicate React key warnings, got: ${keyWarnings.join(' | ')}`);
    } finally {
      await unmount();
    }
  } finally {
    console.error = origError;
  }
});

// -----------------------------------------------------------------------------
// FAS 9C Hardening — Independent Acceptance Negative Security Tests (Groups 1–5)
// -----------------------------------------------------------------------------

test('P9C-7 (Group 1): Full canonical checksum catches mutations on title/payload/snapshot/ancestors/orgUnits, blocks tampered plan/backup, and blocks new plan on migrated snapshot', () => {
  const fixedNow = '2027-07-15T12:00:00.000Z';
  const { snapshot, units, decisions } = buildNordicPilotSourceSnapshot();
  // Seed non-empty contextAncestorUnitIds on a member & approvedSnapshot on an approval to test mutation detection
  snapshot.members![3].contextAncestorUnitIds = ['site_uppsala', 'org_koncern'];
  snapshot.approvals![0].approvedSnapshot = {
    title: 'Initial Snapshot',
    target: 80,
    unit: '%',
    revision: 1,
    provenance: 'verified_approval',
    approvedBy: 'Synth GD',
    approvedAt: '2027-01-05',
  };
  const baseJson = JSON.stringify(snapshot);
  const plan = createDryRunMigrationPlan(snapshot, units, decisions, fixedNow);
  assert.equal(plan.canApply, true, `Expected clean plan GO, blockers: ${plan.unresolvedBlockers.map((b) => b.id).join(', ')}`);

  // 1. Mutate goal.title -> MUST reject with checksum_mismatch
  const mGoalTitle = JSON.parse(baseJson) as LegacyWorkspaceSnapshot;
  mGoalTitle.goals![0].title = 'Tampered Goal Title';
  const rGoalTitle = applyMigrationPlanInMemory(mGoalTitle, plan, fixedNow);
  assert.equal(rGoalTitle.ok, false, 'Mutated goal.title must be rejected');
  if (!rGoalTitle.ok) assert.equal(rGoalTitle.code, 'checksum_mismatch');

  // 2. Mutate task.title -> MUST reject with checksum_mismatch
  const mTaskTitle = JSON.parse(baseJson) as LegacyWorkspaceSnapshot;
  mTaskTitle.tasks![0].title = 'Tampered Task Title';
  const rTaskTitle = applyMigrationPlanInMemory(mTaskTitle, plan, fixedNow);
  assert.equal(rTaskTitle.ok, false, 'Mutated task.title must be rejected');
  if (!rTaskTitle.ok) assert.equal(rTaskTitle.code, 'checksum_mismatch');

  // 3. Mutate activity.payload -> MUST reject with checksum_mismatch
  const mActivity = JSON.parse(baseJson) as LegacyWorkspaceSnapshot;
  mActivity.activities![0].payload = { text: 'Tampered Activity Payload' };
  const rActivity = applyMigrationPlanInMemory(mActivity, plan, fixedNow);
  assert.equal(rActivity.ok, false, 'Mutated activity.payload must be rejected');
  if (!rActivity.ok) assert.equal(rActivity.code, 'checksum_mismatch');

  // 4. Mutate approval.approvedSnapshot -> MUST reject with checksum_mismatch
  const mApproval = JSON.parse(baseJson) as LegacyWorkspaceSnapshot;
  mApproval.approvals![0].approvedSnapshot = {
    ...mApproval.approvals![0].approvedSnapshot!,
    target: 999,
  };
  const rApproval = applyMigrationPlanInMemory(mApproval, plan, fixedNow);
  assert.equal(rApproval.ok, false, 'Mutated approval.approvedSnapshot must be rejected');
  if (!rApproval.ok) assert.equal(rApproval.code, 'checksum_mismatch');

  // 5. Mutate member.contextAncestorUnitIds -> MUST reject with checksum_mismatch
  const mMemberAnc = JSON.parse(baseJson) as LegacyWorkspaceSnapshot;
  mMemberAnc.members![3].contextAncestorUnitIds = ['site_falkenberg', 'org_koncern'];
  const rMemberAnc = applyMigrationPlanInMemory(mMemberAnc, plan, fixedNow);
  assert.equal(rMemberAnc.ok, false, 'Mutated member.contextAncestorUnitIds must be rejected');
  if (!rMemberAnc.ok) assert.equal(rMemberAnc.code, 'checksum_mismatch');

  // 6. Mutated orgUnits must change sourceChecksum
  const mutatedUnits = units.map((u) => (u.id === 'site_uppsala' ? { ...u, name: 'Uppsala Renamed' } : u));
  const planMutatedUnits = createDryRunMigrationPlan(snapshot, mutatedUnits, decisions, fixedNow);
  assert.notEqual(planMutatedUnits.sourceChecksum, plan.sourceChecksum, 'OrgUnit hierarchy must be bound into checksum');

  // 7. Tampered plan (e.g., flipping canApply on blocked plan or mutating backupSnapshot / decisionsApplied) MUST be rejected
  const blockedPlan = createDryRunMigrationPlan(snapshot, units, {}, fixedNow);
  const forgedPlan = JSON.parse(JSON.stringify(blockedPlan));
  forgedPlan.canApply = true;
  forgedPlan.unresolvedBlockers = [];
  const rForged = applyMigrationPlanInMemory(snapshot, forgedPlan, fixedNow);
  assert.equal(rForged.ok, false, 'Forged canApply=true plan must be rejected');

  const tamperedBackupPlan = JSON.parse(JSON.stringify(plan));
  tamperedBackupPlan.backupSnapshot.goals[0].title = 'Tampered Backup';
  const rTamperedBackup = applyMigrationPlanInMemory(snapshot, tamperedBackupPlan, fixedNow);
  assert.equal(rTamperedBackup.ok, false, 'Plan with tampered backupSnapshot must be rejected');

  const tamperedDecisionsPlan = JSON.parse(JSON.stringify(plan));
  tamperedDecisionsPlan.decisionsApplied.kpiSplitDecisions['G-002'].unit = 'h';
  const rTamperedDec = applyMigrationPlanInMemory(snapshot, tamperedDecisionsPlan, fixedNow);
  assert.equal(rTamperedDec.ok, false, 'Plan with tampered decisionsApplied must be rejected');

  // 8. Creating a NEW plan on an already-migrated snapshot MUST be blocked (already_migrated)
  const applied = applyMigrationPlanInMemory(snapshot, plan, fixedNow);
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  const newPlanOnMigrated = createDryRunMigrationPlan(applied.migratedSnapshot, units, decisions, fixedNow);
  assert.equal(newPlanOnMigrated.canApply, false, 'New dry-run plan for already-migrated snapshot MUST be NO-GO');
  assert.equal(newPlanOnMigrated.blockReason, 'already_migrated');
  const applyNewOnMigrated = applyMigrationPlanInMemory(applied.migratedSnapshot, newPlanOnMigrated, fixedNow);
  assert.equal(applyNewOnMigrated.ok, false);
  if (!applyNewOnMigrated.ok) assert.equal(applyNewOnMigrated.code, 'already_migrated');
});

test('P9C-8 (Group 2): acknowledgedDiscrepancyIds alone NEVER bypasses structural blockers or grants GO', () => {
  const { snapshot, units, decisions } = buildNordicPilotSourceSnapshot();
  const emptyPlan = createDryRunMigrationPlan(snapshot, units, {});
  assert.equal(emptyPlan.canApply, false);
  assert.ok(emptyPlan.unresolvedBlockers.length > 0);

  // Passing acknowledgedDiscrepancyIds for every blocker MUST STILL be strictly NO-GO!
  const ackOnlyPlan = createDryRunMigrationPlan(snapshot, units, {
    acknowledgedDiscrepancyIds: emptyPlan.unresolvedBlockers.map((x) => x.id),
  });
  assert.equal(ackOnlyPlan.canApply, false, 'acknowledgedDiscrepancyIds must NEVER bypass structural blockers');
  assert.equal(ackOnlyPlan.unresolvedBlockers.length, emptyPlan.unresolvedBlockers.length);
  const ackApply = applyMigrationPlanInMemory(snapshot, ackOnlyPlan);
  assert.equal(ackApply.ok, false);

  // Even when only ONE structural decision is missing (e.g. G-012 split), acknowledging it MUST NOT resolve it
  const partialDecisions = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  delete partialDecisions.kpiSplitDecisions!['G-012'];
  const partialPlan = createDryRunMigrationPlan(snapshot, units, partialDecisions);
  assert.equal(partialPlan.canApply, false);
  const partialWithAck = createDryRunMigrationPlan(snapshot, units, {
    ...partialDecisions,
    acknowledgedDiscrepancyIds: partialPlan.unresolvedBlockers.map((x) => x.id),
  });
  assert.equal(partialWithAck.canApply, false, 'Acknowledging missing G-012 split must NEVER grant GO');
});

test('P9C-9 (Group 3): Global series/definition ID uniqueness, shared definition compatibility, and rejection of invalid/extra/same-unit decisions', () => {
  const { snapshot, units, decisions } = buildNordicPilotSourceSnapshot();

  // 1. Duplicate newSeriesId across goals (G-012.newSeriesId = G-002.newSeriesId) -> MUST be NO-GO
  const dupSeries = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  dupSeries.kpiSplitDecisions!['G-012'].newSeriesId = dupSeries.kpiSplitDecisions!['G-002'].newSeriesId;
  const planDup = createDryRunMigrationPlan(snapshot, units, dupSeries);
  assert.equal(planDup.canApply, false, 'Duplicate newSeriesId across G-012 and G-002 must be NO-GO');

  // 2. Collision with surviving legacy KPI ID (K-002) -> MUST be NO-GO
  const collideSurviving = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  collideSurviving.kpiSplitDecisions!['G-012'].newSeriesId = 'K-002';
  assert.equal(createDryRunMigrationPlan(snapshot, units, collideSurviving).canApply, false, 'Collision with surviving K-002 must be NO-GO');

  // 3. Collision with archived legacy KPI ID (K-001) -> MUST be NO-GO
  const collideArchived = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  collideArchived.kpiSplitDecisions!['G-012'].newSeriesId = 'K-001';
  assert.equal(createDryRunMigrationPlan(snapshot, units, collideArchived).canApply, false, 'Collision with archived K-001 must be NO-GO');

  // 4. Shared newDefinitionId with incompatible unit/direction (G-012 sharing kdef_oee_group) -> MUST be NO-GO
  const incompatDef = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  incompatDef.kpiSplitDecisions!['G-012'].newDefinitionId = 'kdef_oee_group';
  assert.equal(createDryRunMigrationPlan(snapshot, units, incompatDef).canApply, false, 'Incompatible shared definitionId must be NO-GO');

  // 5. Mutated direction on split of matching KPI (G-011 direction flipped higher -> lower) -> MUST be NO-GO
  const flippedDir = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  flippedDir.kpiSplitDecisions!['G-011'].direction = 'lower';
  assert.equal(createDryRunMigrationPlan(snapshot, units, flippedDir).canApply, false, 'Altering direction on K-001 split must be NO-GO');

  // 6. Invalid decision on normally unambiguous record (G-003 single-goal K-002 split with bad unit, or bogus unitOverride on G-002) -> MUST be NO-GO
  const badUnambiguousSplit = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  badUnambiguousSplit.kpiSplitDecisions!['G-003'] = {
    newDefinitionId: 'kdef_bad_unamb',
    newSeriesId: 'K-002-BOGUS',
    unit: 'kg',
  };
  assert.equal(createDryRunMigrationPlan(snapshot, units, badUnambiguousSplit).canApply, false, 'Invalid split on normally unambiguous G-003 must be NO-GO');

  const badUnambiguousUnitOv = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  badUnambiguousUnitOv.unitOverrides!['goals:G-002'] = 'dept_ghost_999';
  assert.equal(createDryRunMigrationPlan(snapshot, units, badUnambiguousUnitOv).canApply, false, 'Invalid unitOverride on unambiguous G-002 must be NO-GO');

  const nonexistentGoalSplit = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  nonexistentGoalSplit.kpiSplitDecisions!['G-999'] = {
    newDefinitionId: 'kdef_ghost',
    newSeriesId: 'K-999',
    unit: '%',
  };
  assert.equal(createDryRunMigrationPlan(snapshot, units, nonexistentGoalSplit).canApply, false, 'Split on nonexistent G-999 must be NO-GO');

  // 7. Conflicting same-unit/retained split (G-004 retained on K-003 AND also given a split decision) -> MUST be NO-GO
  const retainedPlusSplit = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  retainedPlusSplit.kpiSplitDecisions!['G-004'] = {
    newDefinitionId: 'kdef_dup_k003',
    newSeriesId: 'K-003-DUP',
    unit: 'h',
    direction: 'lower',
    tolerance: 5,
  };
  assert.equal(createDryRunMigrationPlan(snapshot, units, retainedPlusSplit).canApply, false, 'Splitting a retained goal G-004 must be NO-GO');
});

test('P9C-10 (Group 4): Strict validation of monthlyTargets (Dec === approved annual target, strategic forbids annual plan) and ALL split units + K-005 semantics', () => {
  const { snapshot, units, decisions } = buildNordicPilotSourceSnapshot();

  // 1. G-002 monthlyTargets = Array(12).fill(99) vs approved 75% annual target -> MUST be NO-GO
  const wrongDec = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  wrongDec.kpiSplitDecisions!['G-002'].monthlyTargets = Array(12).fill(99);
  assert.equal(createDryRunMigrationPlan(snapshot, units, wrongDec).canApply, false, 'G-002 monthlyTargets ending in 99 instead of 75 must be NO-GO');

  // 2. Wrong array length (< 12) -> MUST be NO-GO
  const shortLen = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  shortLen.kpiSplitDecisions!['G-002'].monthlyTargets = [70, 72, 75];
  assert.equal(createDryRunMigrationPlan(snapshot, units, shortLen).canApply, false, 'monthlyTargets length !== 12 must be NO-GO');

  // 3. Strategic goal G-001 (2027-2029) given annual monthlyTargets -> MUST be NO-GO
  const stratMonthly = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  stratMonthly.kpiSplitDecisions!['G-001'].monthlyTargets = [70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 80];
  assert.equal(createDryRunMigrationPlan(snapshot, units, stratMonthly).canApply, false, 'Strategic multi-year goal G-001 must not accept annual monthlyTargets');

  // 4. Valid stepped monthly plan reaching 75 in Dec with nulls preserved -> MUST be GO and preserve exact array
  const validStepped = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  const steppedPlan: Array<number | null> = [68, 69, 70, 71, 72, 73, 74, null, null, null, null, 75];
  validStepped.kpiSplitDecisions!['G-002'].monthlyTargets = steppedPlan;
  const steppedDryRun = createDryRunMigrationPlan(snapshot, units, validStepped, '2027-07-15T12:00:00.000Z');
  assert.equal(steppedDryRun.canApply, true, `Valid stepped plan should be GO; blockers: ${steppedDryRun.unresolvedBlockers.map((b) => b.summary).join(' | ')}`);
  const steppedApplied = applyMigrationPlanInMemory(snapshot, steppedDryRun, '2027-07-15T12:00:00.000Z');
  assert.equal(steppedApplied.ok, true);
  if (steppedApplied.ok) {
    const kUpp = steppedApplied.migratedSnapshot.kpis!.find((k) => k.id === 'K-001-UPP-2027')!;
    assert.deepEqual(kUpp.targets, steppedPlan, 'Stepped annual plan and null gaps must be preserved verbatim');
  }

  // 5. G-002 split.unit = 'h' (mismatching approved '%' unit) -> MUST be NO-GO
  const wrongUnitG002 = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  wrongUnitG002.kpiSplitDecisions!['G-002'].unit = 'h';
  assert.equal(createDryRunMigrationPlan(snapshot, units, wrongUnitG002).canApply, false, 'G-002 split.unit="h" must be NO-GO');

  // 6. K-005 arbitrary unit change to 'h' (not a compatible label variant) -> MUST be NO-GO
  const badK005Unit = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  badK005Unit.unitStandardizationDecisions!['K-005'].standardizedUnit = 'h';
  badK005Unit.kpiSplitDecisions!['G-009'].unit = 'h';
  badK005Unit.kpiSplitDecisions!['G-006'].unit = 'h';
  assert.equal(createDryRunMigrationPlan(snapshot, units, badK005Unit).canApply, false, 'K-005 arbitrary unit rewrite to "h" must be NO-GO');

  // 7. K-005 without confirmedNoNumericConversion === true -> MUST be NO-GO
  const unconfirmedK005 = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  (unconfirmedK005.unitStandardizationDecisions!['K-005'] as unknown as { confirmedNoNumericConversion: boolean }).confirmedNoNumericConversion = false;
  assert.equal(createDryRunMigrationPlan(snapshot, units, unconfirmedK005).canApply, false, 'K-005 without confirmedNoNumericConversion=true must be NO-GO');
});

test('P9C-11 (Group 5): Structural overrides, genuine ancestors (no cross-site), task assignee unit/role, clean split memberUids, and exact unclipped archive', () => {
  const { snapshot, units, decisions } = buildNordicPilotSourceSnapshot();

  // 1. Cross-site ancestor (site_falkenberg in Uppsala member's contextAncestorUnitIds) -> MUST be NO-GO
  const crossSiteAncestor = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  crossSiteAncestor.memberUnitAssignments!['uid_no_upp_dir'].contextAncestorUnitIds = ['site_falkenberg', 'org_koncern'];
  assert.equal(createDryRunMigrationPlan(snapshot, units, crossSiteAncestor).canApply, false, 'Cross-site contextAncestorUnitIds must be NO-GO');

  // 2. Self as ancestor -> MUST be NO-GO
  const selfAncestor = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  selfAncestor.memberUnitAssignments!['uid_no_upp_dir'].contextAncestorUnitIds = ['dept_uppsala_prod'];
  assert.equal(createDryRunMigrationPlan(snapshot, units, selfAncestor).canApply, false, 'Self unit in contextAncestorUnitIds must be NO-GO');

  // 3. Task assignee from wrong site (Falkenberg director on Uppsala Prod task T-003) -> MUST be NO-GO
  const crossSiteTask = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  crossSiteTask.taskAssigneeOverrides!['T-003'] = { assigneeUid: 'uid_no_fal_dir' };
  assert.equal(createDryRunMigrationPlan(snapshot, units, crossSiteTask).canApply, false, 'Cross-site task assignee must be NO-GO');

  // 4. Task assignee with read-only Auditor role -> MUST be NO-GO
  const auditorTask = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  auditorTask.taskAssigneeOverrides!['T-003'] = { assigneeUid: 'uid_no_auditor' };
  assert.equal(createDryRunMigrationPlan(snapshot, units, auditorTask).canApply, false, 'Read-only Auditor as task assignee must be NO-GO');

  // 5. Task assignee from wrong department on same site (Maintenance on Production task T-003) -> MUST be NO-GO
  const wrongDeptTask = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  wrongDeptTask.taskAssigneeOverrides!['T-003'] = { assigneeUid: 'uid_no_upp_maint' };
  assert.equal(createDryRunMigrationPlan(snapshot, units, wrongDeptTask).canApply, false, 'Wrong department task assignee must be NO-GO');

  // 6. Structurally wrong Safety Cross override (Maintenance dept for Department: Production) -> MUST be NO-GO
  const wrongDeptSC = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  wrongDeptSC.unitOverrides!['safetyCross:Department_Production__2027-07'] = 'dept_uppsala_maint';
  assert.equal(createDryRunMigrationPlan(snapshot, units, wrongDeptSC).canApply, false, 'Safety Cross Department: Production overridden to Maintenance must be NO-GO');

  // 7. Cross-site goal unitOverride (G-003 under Uppsala parent G-002 overridden to Falkenberg) -> MUST be NO-GO
  const crossSiteGoalOv = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  crossSiteGoalOv.unitOverrides!['goals:G-003'] = 'dept_falkenberg_prod';
  assert.equal(createDryRunMigrationPlan(snapshot, units, crossSiteGoalOv).canApply, false, 'Cross-site goal unitOverride violating parent branch must be NO-GO');

  // 8. Downgrading strategic 2027-2029 goal G-001 to annual -> MUST be NO-GO
  const downgradeStrat = JSON.parse(JSON.stringify(decisions)) as ExplicitMigrationDecisions;
  downgradeStrat.goalHorizonOverrides!['G-001'] = { horizon: 'annual', year: '2027' };
  assert.equal(createDryRunMigrationPlan(snapshot, units, downgradeStrat).canApply, false, 'Downgrading 2027-2029 strategic goal to annual must be NO-GO');

  // 9. New split KPI series must NOT inherit unknown legacy UIDs or cross-site memberUids
  const pollutedSnapshot = JSON.parse(JSON.stringify(snapshot)) as LegacyWorkspaceSnapshot;
  const k001Orig = pollutedSnapshot.kpis!.find((k) => k.id === 'K-001')!;
  k001Orig.ownerUid = 'uid_unknown_legacy_admin';
  k001Orig.memberUids = ['uid_unknown_legacy_admin', 'uid_no_upp_dir', 'uid_no_fal_dir'];
  const cleanPlan = createDryRunMigrationPlan(pollutedSnapshot, units, decisions, '2027-07-15T12:00:00.000Z');
  assert.equal(cleanPlan.canApply, true);
  const cleanRes = applyMigrationPlanInMemory(pollutedSnapshot, cleanPlan, '2027-07-15T12:00:00.000Z');
  assert.equal(cleanRes.ok, true);
  if (!cleanRes.ok) return;
  const kFal = cleanRes.migratedSnapshot.kpis!.find((k) => k.id === 'K-001-FAL-2027')!;
  assert.equal(kFal.memberUids.includes('uid_unknown_legacy_admin'), false, 'New Falkenberg series must NOT inherit unknown legacy UID');
  assert.equal(kFal.memberUids.includes('uid_no_upp_dir'), false, 'New Falkenberg series must NOT inherit Uppsala director UID');
  assert.notEqual(kFal.ownerUid, 'uid_unknown_legacy_admin', 'New Falkenberg series must NOT inherit unknown ownerUid');

  // 10. Exact archive preservation: values & targets match exact source length/values (never fabricated or clipped)
  const archK001 = cleanRes.migratedSnapshot.archivedSharedKpiSeries!.find((a) => a.sourceKpiId === 'K-001')!;
  assert.deepEqual(archK001.values, [68, 69, 70, 71, 70, 72, 73], 'Archived values must preserve exact 7 source entries without fabricating trailing nulls');
  assert.deepEqual(archK001.targets, [69, 70, 71, 72, 73, 74, 75, 75, 75, 75, 75, 75], 'Archived targets must preserve exact source array');
});

test('P9C-12 (Groups 3 & 5): Archive never clips >12 historical entries, surviving >12 KPI arrays block silent clipping, and same-unit-same-period split is rejected', () => {
  const { snapshot, units, decisions } = buildNordicPilotSourceSnapshot();

  // 1. Shared KPI with 14 historical values/targets: archive MUST preserve ALL 14 entries without clipping!
  const longHistSnapshot = JSON.parse(JSON.stringify(snapshot)) as LegacyWorkspaceSnapshot;
  const k001 = longHistSnapshot.kpis!.find((k) => k.id === 'K-001')!;
  const fourteenVals = [61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74];
  const fourteenTgts = [62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75];
  k001.values = [...fourteenVals];
  k001.targets = [...fourteenTgts];
  const planLongHist = createDryRunMigrationPlan(longHistSnapshot, units, decisions, '2027-07-15T12:00:00.000Z');
  assert.equal(planLongHist.canApply, true, `Archiving 14-entry shared KPI intact should succeed; blockers: ${planLongHist.unresolvedBlockers.map((b) => b.summary).join(' | ')}`);
  const resLongHist = applyMigrationPlanInMemory(longHistSnapshot, planLongHist, '2027-07-15T12:00:00.000Z');
  assert.equal(resLongHist.ok, true);
  if (resLongHist.ok) {
    const arch = resLongHist.migratedSnapshot.archivedSharedKpiSeries!.find((a) => a.sourceKpiId === 'K-001')!;
    assert.deepEqual(arch.values, fourteenVals, 'Archived historical values > 12 must NEVER be clipped');
    assert.deepEqual(arch.targets, fourteenTgts, 'Archived historical targets > 12 must NEVER be clipped');
  }

  // 2. Surviving single-goal KPI (K-002) with >12 entries MUST block migration rather than silently clipping!
  const overflowSurviving = JSON.parse(JSON.stringify(snapshot)) as LegacyWorkspaceSnapshot;
  const k002 = overflowSurviving.kpis!.find((k) => k.id === 'K-002')!;
  k002.values = [60, 58, 55, 54, 53, 51, 49, 48, 47, 46, 45, 44, 43];
  const planOverflow = createDryRunMigrationPlan(overflowSurviving, units, decisions);
  assert.equal(planOverflow.canApply, false, 'Surviving KPI with >12 entries must block rather than clip silently');

  // 3. Same-unit same-period split conflict: two annual goals sharing K-001 on the exact same unit (site_uppsala) -> MUST be NO-GO
  const sameUnitSnap = JSON.parse(JSON.stringify(snapshot)) as LegacyWorkspaceSnapshot;
  const g011 = sameUnitSnap.goals!.find((g) => g.id === 'G-011')!;
  g011.level = 'Site: Uppsala';
  const planSameUnit = createDryRunMigrationPlan(sameUnitSnap, units, decisions);
  assert.equal(planSameUnit.canApply, false, 'Same-unit same-period split on shared KPI K-001 must be NO-GO');
});

// -----------------------------------------------------------------------------
// FAS 9D — Customer-Ready UX, Honest Onboarding, Comparability & Focus Mode
// -----------------------------------------------------------------------------

async function renderWithWorkspaceProviders(
  mockValue: WorkspaceContextValue,
  element: React.ReactElement,
  lang: 'sv' | 'en' = 'sv'
) {
  window.localStorage.setItem('safeqms_lang', lang);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <LanguageProvider>
        <WorkspaceContext.Provider value={mockValue}>
          <WalkthroughProvider>{element}</WalkthroughProvider>
        </WorkspaceContext.Provider>
      </LanguageProvider>
    );
  });
  return {
    container,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function buildFullUiWorkspaceContext(
  base: ReturnType<typeof buildNordicSharedContext>['mockValue'],
  overrides: Partial<WorkspaceContextValue> = {}
): WorkspaceContextValue {
  const modules = {
    core: true,
    dailyBoard: true,
    xMatrix: true,
    strategyA3: true,
    catchball: true,
    approvals: true,
    pdca: true,
    iso: true,
  };
  const noop = () => {};
  const noopAsync = async () => {};
  const baseWs = {
    id: base.activeWorkspace?.id || NORDIC_OPS_DEMO_WORKSPACE_ID,
    name: base.activeWorkspace?.name || 'SafeQMS · Nordic Operations',
    ownerUid: base.activeWorkspace?.ownerUid || 'uid_admin',
    memberUids: base.activeWorkspace?.memberUids || ['uid_admin'],
    scope: base.scope || 'Organization',
    year: base.year || '2029',
    packageTier: 'hoshin' as const,
    enabledModules: modules,
  };
  const full = {
    ...base,
    authReady: true,
    user: {
      uid: 'uid_test_user',
      displayName: 'Test User',
      email: 'test@safeqms.example',
    },
    userProfile: {
      uid: 'uid_test_user',
      name: 'Test User',
      email: 'test@safeqms.example',
      role: (overrides.actualRole || base.activeRole || 'Administratör') as SafeQmsRole,
    },
    loadingWorkspace: false,
    error: null,
    clearError: noop,
    toastMessage: null,
    toasts: [],
    toast: noop,
    workspaces: [baseWs],
    activeWorkspace: baseWs,
    enabledModules: modules,
    packageTier: 'hoshin' as const,
    isModuleEnabled: (key: keyof typeof modules) => Boolean(modules[key]),
    updateWorkspaceModules: noopAsync,
    applyPackageTier: noopAsync,
    switchWorkspace: noopAsync,
    createWorkspace: noopAsync,
    createBlankWorkspace: async () => null,
    createWorkspaceFromWizard: async () => null,
    seedOrResetWorkspace: noopAsync,
    retryWorkspaceSetup: noopAsync,
    theme: 'light' as const,
    toggleTheme: noop,
    uiMode: 'focus' as const,
    setUiMode: noop,
    quickCreateOpen: false,
    openQuickCreate: noop,
    closeQuickCreate: noop,
    modal: { isOpen: false, type: 'alert', title: '', message: '' },
    closeModal: noop,
    showAlert: noopAsync,
    showConfirm: async () => false,
    showPrompt: async () => null,
    openModal: noop,
    route: 'myfocus' as const,
    routeId: '',
    routeGroup: 'overview',
    navigate: noop,
    setScope: noopAsync,
    setYear: noopAsync,
    actualRole: (base.activeRole || 'Administratör') as SafeQmsRole,
    activeRole: (base.activeRole || 'Administratör') as SafeQmsRole,
    isActualAdmin: base.activeRole === 'Administratör',
    setPreviewRole: noop,
    myFocusOwner: 'Production Manager',
    setMyFocusOwner: noop,
    members: [
      {
        uid: 'uid_admin',
        name: 'Workspace Admin',
        role: 'Administratör' as SafeQmsRole,
      },
    ],
    plans: [],
    projects: [],
    tasks: [],
    pulseCards: [],
    safetyCross: [],
    blockers: [],
    activities: [],
    isoStandards: [],
    signInWithGoogle: noopAsync,
    signOutUser: noopAsync,
    inviteMemberByEmail: noopAsync,
    updateMemberRole: noopAsync,
    removeMember: noopAsync,
    saveGoal: async () => null,
    submitGoal: noopAsync,
    createInitiative: async () => null,
    createProjectA3: async () => null,
    addProjectTask: noopAsync,
    toggleTaskStatus: async () => true,
    createKpi: async () => null,
    updateKpiMonth: noopAsync,
    createPulseCard: noopAsync,
    togglePulseCardDone: noopAsync,
    toggleSafetyDay: noopAsync,
    createReview: async () => null,
    addDecision: noopAsync,
    prepareManagementReview: noopAsync,
    createCatchball: noopAsync,
    sendCatchball: noopAsync,
    alignCatchball: noopAsync,
    submitCatchballForApproval: noopAsync,
    decideApproval: noopAsync,
    ...overrides,
  };
  return full as unknown as WorkspaceContextValue;
}

function buildBlankWorkspaceContext(
  workspaceId: string,
  workspaceName: string,
  role: SafeQmsRole = 'Administratör'
): WorkspaceContextValue {
  const { mockValue: base } = buildNordicSharedContext({
    year: '2027',
    scope: 'Organization',
    role,
  });
  const ws = {
    id: workspaceId,
    name: workspaceName,
    ownerUid: 'uid_admin',
    memberUids: ['uid_admin'],
    scope: 'Organization',
    year: '2027',
    packageTier: 'hoshin' as const,
  };
  return buildFullUiWorkspaceContext(base, {
    activeWorkspace: ws,
    workspaces: [ws],
    actualRole: role,
    activeRole: role,
    isActualAdmin: role === 'Administratör',
    uiMode: 'focus',
    goals: [],
    kpis: [],
    initiatives: [],
    projects: [],
    tasks: [],
    relations: [],
    kpiOwners: [],
    pulseCards: [],
    safetyCross: [],
    blockers: [],
    reviews: [],
    catchballs: [],
    approvals: [],
    activities: [],
    domainSnapshot: {
      scope: 'Organization',
      year: '2027',
      activeRole: role,
      goals: [],
      initiatives: [],
      projects: [],
      tasks: [],
      kpis: [],
      relations: [],
      kpiOwners: [],
      blockers: [],
      reviews: [],
      catchballs: [],
      approvals: [],
      isoStandards: [],
      isoCatalogSource: 'SafeQMS',
      activities: [],
    },
  });
}

test('P9D-1: Blank workspace onboarding starts at Step 1 unconfirmed, persists confirmation per workspace ID, and renders 4 phases with one clear primary CTA', async () => {
  window.localStorage.removeItem(ONBOARDING_STEP1_CONFIRMED_KEY);

  // 1. Fresh blank workspace ws_clean_alpha -> Step 1 MUST NOT be marked done automatically
  const wsAlpha = buildBlankWorkspaceContext('ws_clean_alpha', 'Ny Fabrik Alpha');
  const first = await renderWithWorkspaceProviders(wsAlpha, <OnboardingWizardPage />, 'sv');
  try {
    const page = first.container.querySelector('[data-testid="onboarding-page"]');
    assert.ok(page);
    assert.match(page.className, /overflow-x-clip/);

    // 4 intuitive phases present
    assert.match(first.container.querySelector('[data-testid="onboarding-phase-1"]')?.textContent || '', /Kom igång/i);
    assert.match(first.container.querySelector('[data-testid="onboarding-phase-2"]')?.textContent || '', /Sätt mål/i);
    assert.match(first.container.querySelector('[data-testid="onboarding-phase-3"]')?.textContent || '', /Genomför/i);
    assert.match(first.container.querySelector('[data-testid="onboarding-phase-4"]')?.textContent || '', /Följ upp/i);

    // Honest 0% progress before explicit Step 1 confirmation
    const progressText = first.container.querySelector('[data-testid="onboarding-setup-progress"]')?.textContent || '';
    assert.match(progressText, /0%/);
    assert.match(progressText, /0\//);

    // Exactly ONE primary confirmation button on Step 1 — NO duplicate teal button in header
    assert.equal(
      first.container.querySelector('[data-testid="onboarding-jump-next-btn"]'),
      null,
      'Header must NOT show a duplicate primary CTA while already on Step 1'
    );
    const confirmBtn = first.container.querySelector('[data-testid="onboarding-confirm-step1-btn"]') as HTMLButtonElement;
    assert.ok(confirmBtn);
    assert.match(confirmBtn.textContent || '', /Bekräfta grundinställningar/i);
    await act(async () => {
      confirmBtn.click();
    });

    const afterProgress = first.container.querySelector('[data-testid="onboarding-setup-progress"]')?.textContent || '';
    assert.match(afterProgress, /1\//, 'After explicit confirmation, Step 1 must be counted complete for ws_clean_alpha');
  } finally {
    await first.unmount();
  }

  // 2. Second brand-new blank workspace ws_clean_beta -> MUST still be unconfirmed (per-workspace isolation)
  const wsBeta = buildBlankWorkspaceContext('ws_clean_beta', 'Ny Fabrik Beta');
  const second = await renderWithWorkspaceProviders(wsBeta, <OnboardingWizardPage />, 'sv');
  try {
    const betaProgress = second.container.querySelector('[data-testid="onboarding-setup-progress"]')?.textContent || '';
    assert.match(betaProgress, /0%/, 'Confirmation on ws_clean_alpha must NEVER leak to ws_clean_beta');
    assert.match(betaProgress, /0\//);
  } finally {
    await second.unmount();
    window.localStorage.removeItem(ONBOARDING_STEP1_CONFIRMED_KEY);
  }
});

test('P9D-2: Established Nordic Operations onboarding never shows "Ny kund" and separates data-quality links from setup progress', async () => {
  const { mockValue } = buildNordicSharedContext({
    year: '2029',
    scope: 'Organization',
    role: 'Administratör',
  });
  const ctx = buildFullUiWorkspaceContext(mockValue, {
    actualRole: 'Administratör',
    activeRole: 'Administratör',
    isActualAdmin: true,
    uiMode: 'focus',
  });
  const { container, unmount } = await renderWithWorkspaceProviders(ctx, <OnboardingWizardPage />, 'sv');
  try {
    const text = container.textContent || '';
    assert.doesNotMatch(text, /Ny kund · Starta från noll/i, 'Established workspace must NOT display "Ny kund"');
    assert.match(text, /Uppstartsguide · Granska & fortsätt/i);

    // Separate data quality box must surface Nordic Operations link discrepancies transparently
    const dqText = container.querySelector('[data-testid="onboarding-data-quality"]')?.textContent || '';
    assert.match(dqText, /kopplingar att granska/i, 'Nordic Operations must show separate data-link issues to review');
  } finally {
    await unmount();
  }
});

test('P9D-3: OnboardingWizardPage has full SV/EN localization parity with zero leaked Swedish labels in EN mode', async () => {
  window.localStorage.removeItem(ONBOARDING_STEP1_CONFIRMED_KEY);
  const wsBlank = buildBlankWorkspaceContext('ws_clean_en_check', 'Clean Plant EN');
  const { container, unmount } = await renderWithWorkspaceProviders(wsBlank, <OnboardingWizardPage />, 'en');
  try {
    const text = container.textContent || '';
    assert.match(text, /Get Started · Guided Setup/i);
    assert.match(text, /1\. Get Started/i);
    assert.match(text, /2\. Set Goals/i);
    assert.match(text, /3\. Execute/i);
    assert.match(text, /4\. Follow Up/i);
    assert.match(text, /Confirm basics & go to Step 2/i);
    assert.match(text, /Setup steps/i);
    assert.match(text, /Data quality/i);
    // Zero Swedish leaks in UI chrome
    assert.doesNotMatch(text, /Starta från noll|Ny kund|Bekräfta grundinställningar|Planeringsår|Uppstartssteg|Datakvalitet|Föregående/);
  } finally {
    await unmount();
  }
});

test('P9D-4: MyFocusPage (Department director) and BasicWorkPage enforce shared evaluateGoalKpiComparison on G-012 & 2027 goals and disclose unverified scope honestly', async () => {
  const { mockValue } = buildNordicSharedContext({
    year: '2029',
    scope: 'Department: Production',
    role: 'Department director',
  });
  const dirCtx = buildFullUiWorkspaceContext(mockValue, {
    actualRole: 'Department director',
    activeRole: 'Department director',
    isActualAdmin: false,
    myFocusOwner: 'Production Manager',
    uiMode: 'focus',
  });

  // 1. Department director MyFocusPage on Nordic Operations (year 2029)
  const { container, unmount } = await renderWithWorkspaceProviders(dirCtx, <MyFocusPage />, 'sv');
  try {
    const g012Status = container.querySelector('[data-testid="myfocus-goal-status-G-012"]')?.textContent || '';
    assert.ok(g012Status.length > 0, 'G-012 must render in Department director focus view');
    assert.match(g012Status, /Ej jämförbar/i, 'G-012 (stops/wk vs K-003 h) must show Ej jämförbar');
    assert.doesNotMatch(g012Status, /I fas|On track/i, 'G-012 must NEVER show false I fas / On track');

    // Honest unverified department scope disclosure (legacy workspace has no hierarchyData unit IDs)
    const scopeNotice = container.querySelector('[data-testid="myfocus-unverified-scope-notice"]');
    assert.ok(scopeNotice, 'Legacy Department director view must disclose unverified unit-ID scope honestly');
    assert.match(scopeNotice.textContent || '', /enhets-ID/i);

    // Non-admin must NOT see onboarding link in MyFocusPage
    assert.doesNotMatch(container.textContent || '', /Starta från noll|Öppna Kom igång/i);
  } finally {
    await unmount();
  }

  // 2. BasicWorkPage + buildBasicGoalContext with approved G-012 under year 2029
  const approvedGoals = mockValue.goals.map((g) => (g.id === 'G-012' ? { ...g, approval: 'Approved' as const } : g));
  const basicSv = buildBasicGoalContext({
    goals: approvedGoals,
    kpis: mockValue.kpis,
    initiatives: mockValue.initiatives,
    currentMonthIdx: 1,
    activePlanYear: '2029',
    lang: 'sv',
  });
  const basicG012Sv = basicSv.find((g) => g.id === 'G-012');
  assert.ok(basicG012Sv, 'G-012 must be evaluated in buildBasicGoalContext');
  assert.equal(basicG012Sv.comparable, false);
  assert.equal(basicG012Sv.actual, null, 'Mismatched K-003 hours actual must NOT be exposed as G-012 actual');
  assert.match(basicG012Sv.statusText, /Ej jämförbar/i);
  assert.doesNotMatch(basicG012Sv.statusText, /Enligt plan|I fas|On track/i);

  const basicEn = buildBasicGoalContext({
    goals: approvedGoals,
    kpis: mockValue.kpis,
    initiatives: mockValue.initiatives,
    currentMonthIdx: 1,
    activePlanYear: '2029',
    lang: 'en',
  });
  const basicG012En = basicEn.find((g) => g.id === 'G-012');
  assert.ok(basicG012En);
  assert.match(basicG012En.statusText, /Not comparable/i);

  // Render real BasicWorkPage and verify DOM status badge
  const basicCtx = buildFullUiWorkspaceContext(mockValue, {
    goals: approvedGoals,
    actualRole: 'Basic user',
    activeRole: 'Basic user',
    isActualAdmin: false,
    uiMode: 'focus',
  });
  const basicView = await renderWithWorkspaceProviders(basicCtx, <BasicWorkPage />, 'sv');
  try {
    const basicDomStatus = basicView.container.querySelector('[data-testid="basic-goal-status-G-012"]')?.textContent || '';
    assert.match(basicDomStatus, /Ej jämförbar/i);
    assert.doesNotMatch(basicDomStatus, /Enligt plan/i);
  } finally {
    await basicView.unmount();
  }
});

test('P9D-5: Role-tailored calm Focus navigation hides Get Started (onboarding) for non-admins and removes write actions for Auditor', async () => {
  const nonAdminRoles: SafeQmsRole[] = [
    'Department director',
    'General director',
    'QMS auditor',
    'Auditor',
    'Basic user',
  ];

  for (const role of nonAdminRoles) {
    const { mockValue } = buildNordicSharedContext({
      year: '2029',
      scope: 'Organization',
      role,
    });
    const ctx = buildFullUiWorkspaceContext(mockValue, {
      actualRole: role,
      activeRole: role,
      isActualAdmin: false,
      uiMode: 'focus',
    });
    const { container, unmount } = await renderWithWorkspaceProviders(
      ctx,
      <AppShell><div>Content</div></AppShell>,
      'sv'
    );
    try {
      const navText = container.querySelector('aside')?.textContent || '';
      assert.ok(navText.length > 0, `Sidebar must render for ${role}`);
      assert.doesNotMatch(
        navText,
        /Kom igång|Starta från noll|Get Started/i,
        `${role} must NOT see onboarding link in navigation`
      );
      if (role === 'Department director') {
        assert.match(navText, /Min avdelning/i);
      }
      if (role === 'General director') {
        assert.match(navText, /Koncernöversikt/i);
      }
      if (role === 'Auditor') {
        assert.doesNotMatch(container.textContent || '', /Snabbskapa|Quick Create/i, 'Auditor must have zero Quick Create buttons');
      }
    } finally {
      await unmount();
    }
  }

  // Admin DOES see Kom igång + Team & Inställningar
  const { mockValue: adminBase } = buildNordicSharedContext({
    year: '2029',
    scope: 'Organization',
    role: 'Administratör',
  });
  const adminCtx = buildFullUiWorkspaceContext(adminBase, {
    actualRole: 'Administratör',
    activeRole: 'Administratör',
    isActualAdmin: true,
    uiMode: 'focus',
  });
  const adminRender = await renderWithWorkspaceProviders(
    adminCtx,
    <AppShell><div>Admin content</div></AppShell>,
    'sv'
  );
  try {
    const navText = adminRender.container.querySelector('aside')?.textContent || '';
    assert.doesNotMatch(navText, /Kom igång|Hjälp & SOP-guide/i, 'Admin sidebar must not duplicate moved profile menu links');
    const trigger = adminRender.container.querySelector('[data-testid="profile-menu-trigger"]') as HTMLButtonElement;
    assert.ok(trigger, 'Expected profile menu trigger for Admin');
    await act(async () => {
      trigger.click();
    });
    const menuText = adminRender.container.querySelector('[data-testid="profile-account-menu"]')?.textContent || '';
    assert.match(menuText, /Kom igång/i, 'Admin must see Kom igång in top-right profile menu');
    assert.match(menuText, /Hjälp & SOP-guide/i, 'Admin must see Hjälp & SOP-guide in top-right profile menu');
  } finally {
    await adminRender.unmount();
  }
});

test('P9D-6: XMatrixPage Focus mode defaults to readable Goal Chain with clear Show X-Matrix toggle and compact collapsed data-quality summary bar', async () => {
  window.sessionStorage.clear();
  const { mockValue } = buildNordicSharedContext({
    year: '2029',
    scope: 'Organization',
    role: 'General director',
  });
  const focusCtx = buildFullUiWorkspaceContext(mockValue, {
    uiMode: 'focus',
  });

  const { container, unmount } = await renderWithWorkspaceProviders(focusCtx, <XMatrixPage />, 'sv');
  try {
    // 1. Readable Goal Chain renders immediately; heavy matrix board stays tucked behind explicit toggle
    assert.ok(container.querySelector('[data-testid="xmatrix-chain-view"]'), 'Focus mode must show readable Goal Chain immediately');
    assert.equal(container.querySelector('[data-tour="xmatrix-board"]'), null, 'Focus mode must not overwhelm with full board until user clicks Show X-Matrix');

    const toggleBoardBtn = container.querySelector('[data-testid="xmatrix-focus-toggle-board"]') as HTMLButtonElement;
    assert.ok(toggleBoardBtn, 'Focus mode must provide clear Show X-Matrix toggle button');
    assert.match(toggleBoardBtn.textContent || '', /Visa X-matris/i);

    // 2. Checks strip starts collapsed as a calm summary bar (zero tall alert wall)
    const checksStrip = container.querySelector('[data-testid="xmatrix-checks-strip"]');
    assert.ok(checksStrip);
    assert.equal(
      container.querySelector('[data-testid="xmatrix-check-KPI_UNIT_MISMATCH-G-012"]'),
      null,
      'Checks must stay collapsed by default in Focus mode'
    );

    // 3. Clicking Review details expands the clickable checks cleanly
    const checksToggle = container.querySelector('[data-testid="xmatrix-checks-toggle"]') as HTMLButtonElement;
    assert.ok(checksToggle);
    await act(async () => {
      checksToggle.click();
    });
    assert.ok(
      container.querySelector('[data-testid="xmatrix-check-KPI_UNIT_MISMATCH-G-012"]'),
      'Clicking checks toggle must expand all data-quality checks'
    );

    // 4. Clicking Visa X-matris reveals the visual X-Matrix board cleanly
    await act(async () => {
      toggleBoardBtn.click();
    });
    assert.ok(container.querySelector('[data-tour="xmatrix-board"]'), 'Clicking Visa X-matris must mount the visual matrix board');
    assert.match(toggleBoardBtn.textContent || '', /Visa målkedja/i);
  } finally {
    await unmount();
    window.sessionStorage.clear();
  }
});

test('P9D-7: BasicWorkView & BasicWorkPage evaluate explicit reportingMonth (Jan null, Feb 50, Dec 100, genuine 0, no-KPI neutral) and disclose legacy scope honestly', async () => {
  const { mockValue } = buildNordicSharedContext({
    year: '2027',
    scope: 'Department: Production',
    role: 'Basic user',
  });

  // Exact reproduction scenario from acceptance review:
  // G-003/K-002 (unit min, lower is better, annual 2027, values=[null,50,null,...,null,100], targets=[75 x 12])
  const k002 = {
    id: 'K-002',
    workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID,
    ownerUid: 'uid_admin',
    memberUids: ['uid_admin'],
    name: 'SMED Changeover Time',
    unit: 'min',
    direction: 'lower' as const,
    tolerance: 5,
    targets: Array(12).fill(75),
    values: [null, 50, null, null, null, null, null, null, null, null, null, 100],
  };
  const kZero = {
    id: 'K-ZERO',
    workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID,
    ownerUid: 'uid_admin',
    memberUids: ['uid_admin'],
    name: 'Lost Time Accidents',
    unit: 'cases',
    direction: 'lower' as const,
    tolerance: 0,
    targets: Array(12).fill(0),
    values: [0, null, null, null, null, null, null, null, null, null, null, null],
  };
  const testGoals = [
    {
      id: 'G-003',
      workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID,
      ownerUid: 'uid_admin',
      memberUids: ['uid_admin'],
      title: 'Reduce Line 3 changeover time',
      level: 'Department: Production',
      owner: 'Production Manager',
      target: 75,
      unit: 'min',
      kpi: 'K-002',
      approval: 'Approved' as const,
      performance: 'Off track' as const,
      year: '2027',
      status: 'Active' as const,
      revision: 1,
    },
    {
      id: 'G-ZERO',
      workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID,
      ownerUid: 'uid_admin',
      memberUids: ['uid_admin'],
      title: 'Zero lost-time accidents',
      level: 'Department: Production',
      owner: 'Team Leader',
      target: 0,
      unit: 'cases',
      kpi: 'K-ZERO',
      approval: 'Approved' as const,
      performance: 'Not measured' as const,
      year: '2027',
      status: 'Active' as const,
      revision: 1,
    },
    {
      id: 'G-NOKPI',
      workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID,
      ownerUid: 'uid_admin',
      memberUids: ['uid_admin'],
      title: 'Standardize 5S shift handover',
      level: 'Department: Production',
      owner: 'Team Leader',
      target: 100,
      unit: '%',
      kpi: '',
      approval: 'Approved' as const,
      // Stale colored legacy performance must NEVER leak as false green/red when no KPI is linked
      performance: 'Off track' as const,
      year: '2027',
      status: 'Active' as const,
      revision: 1,
    },
  ];

  // 1. Domain tests: Jan (0) = null -> Ej mätt / Not measured (NEVER 100 from Dec!)
  const janSv = buildBasicGoalContext({
    goals: testGoals,
    kpis: [k002, kZero],
    initiatives: [],
    currentMonthIdx: 0,
    activePlanYear: '2027',
    lang: 'sv',
  });
  const janG003Sv = janSv.find((g) => g.id === 'G-003')!;
  assert.equal(janG003Sv.actual, null, 'Jan actual must be null, never 100 from December');
  assert.equal(janG003Sv.statusTone, 'neutral');
  assert.equal(janG003Sv.statusText, 'Ej mätt');
  assert.match(janG003Sv.periodLabel, /januari 2027/i);

  // Genuine 0 in Jan must be evaluated as real 0 (On track / Enligt plan), NOT Ej mätt
  const janZeroSv = janSv.find((g) => g.id === 'G-ZERO')!;
  assert.equal(janZeroSv.actual, 0);
  assert.equal(janZeroSv.statusTone, 'ok');
  assert.equal(janZeroSv.statusText, 'Enligt plan');

  // No-KPI goal must be neutral, never inherit stale legacy Off track red color
  const noKpiSv = janSv.find((g) => g.id === 'G-NOKPI')!;
  assert.equal(noKpiSv.statusTone, 'neutral');
  assert.equal(noKpiSv.statusText, 'Ingen KPI kopplad');

  const janEn = buildBasicGoalContext({
    goals: testGoals,
    kpis: [k002, kZero],
    initiatives: [],
    currentMonthIdx: 0,
    activePlanYear: '2027',
    lang: 'en',
  });
  assert.equal(janEn.find((g) => g.id === 'G-003')!.statusText, 'Not measured');
  assert.equal(janEn.find((g) => g.id === 'G-ZERO')!.statusText, 'On track');
  assert.equal(janEn.find((g) => g.id === 'G-NOKPI')!.statusText, 'No KPI linked');

  // 2. Domain tests: Feb (1) = 50 -> Enligt plan / On track; Dec (11) = 100 -> Efter plan / Off track
  const febSv = buildBasicGoalContext({
    goals: testGoals,
    kpis: [k002, kZero],
    initiatives: [],
    currentMonthIdx: 1,
    activePlanYear: '2027',
    lang: 'sv',
  });
  assert.equal(febSv.find((g) => g.id === 'G-003')!.actual, 50);
  assert.equal(febSv.find((g) => g.id === 'G-003')!.statusText, 'Enligt plan');
  assert.equal(febSv.find((g) => g.id === 'G-003')!.statusTone, 'ok');

  const decEn = buildBasicGoalContext({
    goals: testGoals,
    kpis: [k002, kZero],
    initiatives: [],
    currentMonthIdx: 11,
    activePlanYear: '2027',
    lang: 'en',
  });
  assert.equal(decEn.find((g) => g.id === 'G-003')!.actual, 100);
  assert.equal(decEn.find((g) => g.id === 'G-003')!.statusText, 'Off track');
  assert.equal(decEn.find((g) => g.id === 'G-003')!.statusTone, 'bad');

  // 3. Real BasicWorkPage component: switching reportingMonth 0 -> 1 -> 11 + honest legacy scope disclosure
  const makeBasicCtx = (monthIdx: number) =>
    buildFullUiWorkspaceContext(mockValue, {
      year: '2027',
      reportingMonth: monthIdx,
      goals: testGoals,
      kpis: [k002, kZero],
      initiatives: [],
      actualRole: 'Basic user',
      activeRole: 'Basic user',
      isActualAdmin: false,
    });

  const janRender = await renderWithWorkspaceProviders(makeBasicCtx(0), <BasicWorkPage />, 'sv');
  try {
    // Honest legacy scope notice (never fake verified "Production · Uppsala")
    const subtitle = janRender.container.querySelector('[data-testid="basic-work-legacy-subtitle"]')?.textContent || '';
    assert.doesNotMatch(subtitle, /Production|Uppsala/i);
    assert.ok(janRender.container.querySelector('[data-testid="basicwork-unverified-scope-notice"]'));

    assert.match(janRender.container.querySelector('[data-testid="basic-goals-period"]')?.textContent || '', /januari 2027/i);
    assert.equal(janRender.container.querySelector('[data-testid="basic-goal-status-G-003"]')?.textContent?.trim(), 'Ej mätt');
    assert.doesNotMatch(janRender.container.querySelector('[data-testid="basic-goal-metrics-G-003"]')?.textContent || '', /\b100\b/);
    assert.equal(janRender.container.querySelector('[data-testid="basic-goal-status-G-ZERO"]')?.textContent?.trim(), 'Enligt plan');
    assert.match(janRender.container.querySelector('[data-testid="basic-goal-metrics-G-ZERO"]')?.textContent || '', /Utfall 0 cases/i);
    assert.equal(janRender.container.querySelector('[data-testid="basic-goal-status-G-NOKPI"]')?.textContent?.trim(), 'Ingen KPI kopplad');
  } finally {
    await janRender.unmount();
  }

  const febRender = await renderWithWorkspaceProviders(makeBasicCtx(1), <BasicWorkPage />, 'en');
  try {
    assert.match(febRender.container.querySelector('[data-testid="basic-goals-period"]')?.textContent || '', /February 2027/i);
    assert.equal(febRender.container.querySelector('[data-testid="basic-goal-status-G-003"]')?.textContent?.trim(), 'On track');
    assert.match(febRender.container.querySelector('[data-testid="basic-goal-metrics-G-003"]')?.textContent || '', /Actual 50 min/i);
  } finally {
    await febRender.unmount();
  }

  const decRender = await renderWithWorkspaceProviders(makeBasicCtx(11), <BasicWorkPage />, 'sv');
  try {
    assert.match(decRender.container.querySelector('[data-testid="basic-goals-period"]')?.textContent || '', /december 2027/i);
    assert.equal(decRender.container.querySelector('[data-testid="basic-goal-status-G-003"]')?.textContent?.trim(), 'Efter plan');
    assert.match(decRender.container.querySelector('[data-testid="basic-goal-metrics-G-003"]')?.textContent || '', /Utfall 100 min/i);
  } finally {
    await decRender.unmount();
  }
});

test('P9D-8: Auditor MyFocusPage shows strictly read-only Review CTAs (never Log KPIs/Registrera) & localized Daily Board, and Admin role preview hides onboarding while keeping exit bar', async () => {
  const { mockValue } = buildNordicSharedContext({
    year: '2029',
    scope: 'Organization',
    role: 'Auditor',
  });
  const auditorCtx = buildFullUiWorkspaceContext(mockValue, {
    actualRole: 'Auditor',
    activeRole: 'Auditor',
    isActualAdmin: false,
    uiMode: 'focus',
  });

  // 1. Real Auditor in SV: Review CTAs only, localized Daglig styrning, zero inputs
  const svAud = await renderWithWorkspaceProviders(auditorCtx, <MyFocusPage />, 'sv');
  try {
    const kpiCta = svAud.container.querySelector('[data-testid="myfocus-kpi-action-cta"]')?.textContent || '';
    const dailyCta = svAud.container.querySelector('[data-testid="myfocus-daily-action-cta"]')?.textContent || '';
    const pdcaCta = svAud.container.querySelector('[data-testid="myfocus-pdca-action-cta"]')?.textContent || '';
    assert.match(kpiCta, /Granska KPI/i);
    assert.doesNotMatch(kpiCta, /Registrera|Log KPIs/i);
    assert.match(dailyCta, /Granska daglig styrning/i);
    assert.doesNotMatch(dailyCta, /Daily Board/i);
    assert.match(pdcaCta, /Granska PDCA/i);
    assert.equal(svAud.container.querySelectorAll('input').length, 0, 'Auditor MyFocusPage must have zero writable inputs');
  } finally {
    await svAud.unmount();
  }

  // 2. Real Auditor in EN: Review CTAs only
  const enAud = await renderWithWorkspaceProviders(auditorCtx, <MyFocusPage />, 'en');
  try {
    const kpiCta = enAud.container.querySelector('[data-testid="myfocus-kpi-action-cta"]')?.textContent || '';
    const dailyCta = enAud.container.querySelector('[data-testid="myfocus-daily-action-cta"]')?.textContent || '';
    assert.match(kpiCta, /Review KPIs/i);
    assert.doesNotMatch(kpiCta, /Log KPIs|Registrera/i);
    assert.match(dailyCta, /Review Daily Board/i);
  } finally {
    await enAud.unmount();
  }

  // 3. Admin Role Preview (isActualAdmin=true, actualRole=Administratör, activeRole=Auditor):
  //    Sidebar MUST hide Kom igång so preview mirrors Auditor, while keeping role preview reset bar!
  const previewCtx = buildFullUiWorkspaceContext(mockValue, {
    actualRole: 'Administratör',
    activeRole: 'Auditor',
    isActualAdmin: true,
    uiMode: 'focus',
  });
  const previewShell = await renderWithWorkspaceProviders(
    previewCtx,
    <AppShell><div>Preview content</div></AppShell>,
    'sv'
  );
  try {
    const navText = previewShell.container.querySelector('aside')?.textContent || '';
    assert.doesNotMatch(navText, /Kom igång|Get Started/i, 'Admin previewing Auditor must NOT see Kom igång in sidebar');
    assert.match(previewShell.container.textContent || '', /Återställ till/i, 'Admin must still be able to exit role preview');
  } finally {
    await previewShell.unmount();
  }
});

test('P9D-9: Onboarding Step 1 has single primary button + focus jump to Step 2, and resolveInitialLandingRoute picks role-appropriate landing on empty hash', async () => {
  window.localStorage.removeItem(ONBOARDING_STEP1_CONFIRMED_KEY);
  const wsBlank = buildBlankWorkspaceContext('ws_focus_check', 'Focus Plant AB');
  const rendered = await renderWithWorkspaceProviders(wsBlank, <OnboardingWizardPage />, 'sv');
  try {
    // Only ONE teal primary button visible on Step 1 (bg-teal-700) — never two competing teal primaries
    const tealButtons = Array.from(rendered.container.querySelectorAll('button')).filter(
      (b) => b.className.includes('bg-teal-700') && !b.getAttribute('data-testid')?.startsWith('onboarding-step-btn-')
    );
    assert.equal(tealButtons.length, 1, 'Step 1 must have strictly one teal primary action button');
    assert.equal(tealButtons[0].getAttribute('data-testid'), 'onboarding-confirm-step1-btn');

    // Clicking Phase 3 while Step 1 is unconfirmed reveals calm secondary jump-to-Step-1 link without marking Step 1 done
    const phase3Btn = rendered.container.querySelector('[data-testid="onboarding-phase-3"]') as HTMLButtonElement;
    await act(async () => {
      phase3Btn.click();
    });
    const jumpBtn = rendered.container.querySelector('[data-testid="onboarding-jump-next-btn"]') as HTMLButtonElement;
    assert.ok(jumpBtn, 'Navigating away from Step 1 must offer secondary jump back to Step 1');
    assert.doesNotMatch(jumpBtn.className, /bg-teal-700/, 'Header jump button must stay secondary, not primary teal');
    assert.match(rendered.container.querySelector('[data-testid="onboarding-setup-progress"]')?.textContent || '', /0%/);

    // Jump back to Step 1 and confirm -> advances to Step 2 and focuses Step 2 KPI name input
    await act(async () => {
      jumpBtn.click();
    });
    const confirmBtn = rendered.container.querySelector('[data-testid="onboarding-confirm-step1-btn"]') as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
    });
    await new Promise((r) => setTimeout(r, 20));
    const step2Input = rendered.container.querySelector('[data-testid="onboarding-step2-kpi-name"]');
    assert.ok(step2Input, 'Confirming Step 1 must advance to Step 2 KPI form');
    assert.equal(document.activeElement, step2Input, 'Focus must move cleanly to Step 2 KPI name input after confirming Step 1');
  } finally {
    await rendered.unmount();
    window.localStorage.removeItem(ONBOARDING_STEP1_CONFIRMED_KEY);
  }

  // Pure initial landing route verification (empty URL hash) across all roles
  const allModules = {
    core: true,
    dailyBoard: true,
    xMatrix: true,
    strategyA3: true,
    catchball: true,
    approvals: true,
    pdca: true,
    iso: true,
  };
  assert.equal(
    resolveInitialLandingRoute({ activeRole: 'General director', isActualAdmin: false, isBlankWorkspace: false, enabledModules: allModules }),
    'overview'
  );
  assert.equal(
    resolveInitialLandingRoute({ activeRole: 'Administratör', isActualAdmin: true, isBlankWorkspace: true, enabledModules: allModules }),
    'onboarding'
  );
  assert.equal(
    resolveInitialLandingRoute({ activeRole: 'Administratör', isActualAdmin: true, isBlankWorkspace: false, enabledModules: allModules }),
    'myfocus'
  );
  assert.equal(
    resolveInitialLandingRoute({ activeRole: 'Basic user', isActualAdmin: false, isBlankWorkspace: false, enabledModules: allModules }),
    'myfocus'
  );
  assert.equal(
    resolveInitialLandingRoute({ activeRole: 'Department director', isActualAdmin: false, isBlankWorkspace: false, enabledModules: allModules }),
    'myfocus'
  );
  assert.equal(
    resolveInitialLandingRoute({ activeRole: 'Auditor', isActualAdmin: false, isBlankWorkspace: false, enabledModules: allModules }),
    'overview'
  );
  // Security invariant: non-admin can NEVER land on onboarding even on a blank workspace
  assert.equal(
    resolveInitialLandingRoute({ activeRole: 'Department director', isActualAdmin: false, isBlankWorkspace: true, enabledModules: allModules }),
    'myfocus'
  );
  assert.equal(
    resolveInitialLandingRoute({ activeRole: 'Auditor', isActualAdmin: false, isBlankWorkspace: true, enabledModules: allModules }),
    'overview'
  );
});






