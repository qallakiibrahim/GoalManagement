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
