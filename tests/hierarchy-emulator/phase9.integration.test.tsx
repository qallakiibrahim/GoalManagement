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
  canWriteUnitGoal,
} from '../../src/domain/orgHierarchy';
import type { SafeQmsRole } from '../../src/types/safeqms';
import {
  type ExplicitMigrationDecisions,
  applyMigrationPlanInMemory,
  buildSharedWorkspaceDiscrepancyReport,
  createDryRunMigrationPlan,
  normalizeLegacyGoalForRead,
  parseLegacyGoalHorizon,
  rollbackMigrationInMemory,
} from '../../src/domain/sharedHierarchyBridge';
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
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import { XMatrixPage } from '../../src/components/pages/XMatrixPage';
import { OverviewPage } from '../../src/components/pages/OverviewPage';
import { PillarsPage, CascadePage } from '../../src/components/pages/StrategyPages';
import { evaluateGoalKpiComparison } from '../../src/domain/reportingPeriod';
import {
  NORDIC_OPS_DEMO_WORKSPACE_ID,
  NORDIC_OPS_SYNTH_APPROVALS,
  NORDIC_OPS_SYNTH_CATCHBALLS,
  NORDIC_OPS_SYNTH_INITIATIVES,
  NORDIC_OPS_SYNTH_MEMBERS,
  NORDIC_OPS_SYNTH_ORG_UNITS,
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

test('P9-3: Dry-run migration blocks unresolved manual decisions, protects against double runs, and rolls back losslessly', () => {
  const snapshot = buildNordicSeedSnapshot();
  const originalJson = JSON.stringify(snapshot);
  const units = buildDefaultPrototypeUnits(true);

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

  // Acknowledge every manual decision explicitly and supply overrides for horizons & K-003 split
  const explicitDecisions: ExplicitMigrationDecisions = {
    acknowledgedDiscrepancyIds: blockedPlan.unresolvedBlockers.map((d) => d.id),
    goalHorizonOverrides: {
      'G-001': { horizon: 'strategic', year: '2027', endYear: '2029' },
      'G-005': { horizon: 'strategic', year: '2027', endYear: '2029' },
      'G-008': { horizon: 'strategic', year: '2027', endYear: '2029' },
      'G-009': { horizon: 'strategic', year: '2027', endYear: '2029' },
    },
    kpiSplitDecisions: {
      'G-012': { newDefinitionId: 'kdef_microstops', newSeriesId: 'kser_microstops_upp_prod_2027', unit: 'stops/wk' },
    },
  };

  const readyPlan = createDryRunMigrationPlan(snapshot, units, explicitDecisions);
  assert.equal(readyPlan.canApply, true);
  assert.equal(readyPlan.unresolvedBlockers.length, 0);

  // Tampered snapshot fails checksum check
  const tampered = JSON.parse(originalJson);
  tampered.goals[0].target = 99;
  const tamperedResult = applyMigrationPlanInMemory(tampered, readyPlan);
  assert.equal(tamperedResult.ok, false);
  if (!tamperedResult.ok) assert.equal(tamperedResult.code, 'checksum_mismatch');

  // Clean apply preserves all 14 goal IDs, pads 7-month arrays with null (never 0)
  const applied = applyMigrationPlanInMemory(snapshot, readyPlan);
  assert.equal(applied.ok, true);
  assert.ok(applied.migratedSnapshot.goals && applied.migratedSnapshot.kpis);
  assert.equal(applied.migratedSnapshot.goals.length, 14);
  assert.equal(applied.migratedSnapshot.goals.find((g) => g.id === 'G-001')?.horizon, 'strategic');
  assert.equal(applied.migratedSnapshot.goals.find((g) => g.id === 'G-001')?.endYear, '2029');
  assert.equal(applied.migratedSnapshot.goals.find((g) => g.id === 'G-012')?.kpiDefinitionId, 'kdef_microstops');
  const k001 = applied.migratedSnapshot.kpis.find((k) => k.id === 'K-001');
  assert.ok(k001);
  assert.equal(k001.values.length, 12);
  assert.equal(k001.values[6], 73);
  assert.equal(k001.values[7], null);
  assert.notEqual(k001.values[7], 0);

  // Double-run protection (idempotency guard)
  const doubleRun = applyMigrationPlanInMemory(applied.migratedSnapshot, readyPlan);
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


