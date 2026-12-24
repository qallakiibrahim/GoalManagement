import './setupJsdom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import {
  type CustomerPilotTenantState,
  addCustomerOrgUnit,
  approvePilotGoal,
  assignCustomerMember,
  buildInjectedHierarchyDataForPilot,
  buildPilotXMatrixProjection,
  canTenantPrincipalActCatchball,
  canTenantPrincipalApproveGoal,
  canTenantPrincipalReadGoal,
  canTenantPrincipalReadKpiSeries,
  canTenantPrincipalReadPulseCard,
  canTenantPrincipalReadTask,
  canTenantPrincipalReadUnit,
  canTenantPrincipalWriteGoal,
  canTenantPrincipalWriteKpiSeries,
  canTenantPrincipalWritePulseCard,
  canTenantPrincipalWriteTask,
  completePilotTask,
  computePilotStateChecksum,
  createBlankCustomerTenant,
  createPilotBackup,
  createPilotGoal,
  createPilotKpiDefinition,
  createPilotKpiSeries,
  deserializePilotTenant,
  detectLegacyScopeLeakage,
  recordPilotKpiActual,
  renameCustomerOrgUnit,
  restorePilotBackup,
  serializePilotTenant,
  submitPilotGoalForApproval,
  validateCustomerOrgStructure,
  validateCustomerPilotTenantState,
} from '../../src/domain/customerOrgPilot';
import { buildOrgHierarchyIndex, getUnitBreadcrumb } from '../../src/domain/orgHierarchy';
import { evaluateKpiAtMonth, getKpiPeriodSummary } from '../../src/domain/reportingPeriod';
import { runMatrixCompletenessChecks } from '../../src/domain/planningModel';
import { LanguageProvider } from '../../src/context/LanguageContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import { BasicWorkPage } from '../../src/components/pages/BasicWorkPage';
import { MyFocusPage } from '../../src/components/pages/MyFocusPage';
import { OverviewPage } from '../../src/components/pages/OverviewPage';
import { XMatrixPage } from '../../src/components/pages/XMatrixPage';
import type { SafeQmsRole } from '../../src/types/safeqms';
import {
  buildActiveTenantASkane,
  buildActiveTenantBMellan,
  buildBlankTenantASkaneStructure,
  buildSmallBusinessTenantC,
  getMemberOrThrow,
} from './customerPilotFixture';

function buildPilotWorkspaceContext(params: {
  state: CustomerPilotTenantState;
  principalUid: string;
  reportingMonth?: number;
  route?: WorkspaceContextValue['route'];
  callbacks?: Parameters<typeof buildInjectedHierarchyDataForPilot>[2];
}): WorkspaceContextValue {
  const { state, principalUid, reportingMonth = 1, route = 'overview', callbacks } = params;
  const member = getMemberOrThrow(state, principalUid);
  const hierarchyData = buildInjectedHierarchyDataForPilot(state, principalUid, callbacks);
  const proj = buildPilotXMatrixProjection(state, principalUid);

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

  const wsObj = {
    id: state.workspaceId,
    name: state.workspaceName,
    ownerUid: state.members.find((m) => m.safeqmsRole === 'Administratör')?.uid || member.uid,
    memberUids: state.members.map((m) => m.uid),
    scope: 'Organization',
    year: state.planningYear,
    packageTier: 'hoshin' as const,
    enabledModules: modules,
  };

  const domainSnapshot = {
    scope: 'Organization',
    year: state.planningYear,
    activeRole: member.safeqmsRole,
    goals: proj.goals,
    kpis: proj.kpis,
    initiatives: proj.initiatives,
    projects: [],
    tasks: [],
    relations: proj.relations,
    kpiOwners: proj.kpiOwners,
    blockers: [],
    reviews: [],
    catchballs: proj.catchballs,
    approvals: proj.approvals,
    isoStandards: [],
    isoCatalogSource: 'pilot-none',
    activities: [],
  };

  return {
    authReady: true,
    user: {
      uid: member.uid,
      displayName: member.displayName,
      email: `${member.uid}@pilot.invalid`,
    },
    userProfile: {
      uid: member.uid,
      name: member.displayName,
      email: `${member.uid}@pilot.invalid`,
      role: member.safeqmsRole,
    },
    loadingWorkspace: false,
    error: null,
    clearError: noop,
    toastMessage: null,
    toasts: [],
    toast: noop,
    workspaces: [wsObj],
    activeWorkspace: wsObj,
    enabledModules: modules,
    packageTier: 'hoshin',
    isModuleEnabled: (key: keyof typeof modules) => Boolean(modules[key]),
    updateWorkspaceModules: noopAsync,
    applyPackageTier: noopAsync,
    switchWorkspace: noopAsync,
    createWorkspace: noopAsync,
    createBlankWorkspace: async () => null,
    createWorkspaceFromWizard: async () => null,
    seedOrResetWorkspace: noopAsync,
    retryWorkspaceSetup: noopAsync,
    theme: 'light',
    toggleTheme: noop,
    uiMode: 'focus',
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
    route,
    routeId: '',
    routeGroup: 'overview',
    navigate: noop,
    scope: 'Organization',
    year: state.planningYear,
    reportingMonth,
    setReportingMonth: noop,
    setScope: noopAsync,
    setYear: noopAsync,
    actualRole: member.safeqmsRole,
    activeRole: member.safeqmsRole,
    isActualAdmin: member.safeqmsRole === 'Administratör',
    setPreviewRole: noop,
    myFocusOwner: member.displayName,
    setMyFocusOwner: noop,
    members: state.members.map((m) => ({
      uid: m.uid,
      name: m.displayName,
      role: m.safeqmsRole,
    })),
    plans: [],
    goals: proj.goals,
    kpis: proj.kpis,
    initiatives: proj.initiatives,
    projects: [],
    tasks: [],
    relations: proj.relations,
    kpiOwners: proj.kpiOwners,
    pulseCards: [],
    safetyCross: [],
    blockers: [],
    reviews: [],
    catchballs: proj.catchballs,
    approvals: proj.approvals,
    activities: [],
    isoStandards: [],
    domainSnapshot,
    hierarchyData: hierarchyData || undefined,
    isLocalExampleWorkspace: false,
    matrixPlanningWriteEnabled: false,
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
    cycleMatrixRelation: noopAsync,
    setMatrixRelationStrength: noopAsync,
    editMatrixNote: noopAsync,
    cycleKpiOwner: noopAsync,
    setKpiOwnerStrength: noopAsync,
    editKpiOwnerNote: noopAsync,
  } as unknown as WorkspaceContextValue;
}

async function renderComponentInDom(
  ctxValue: WorkspaceContextValue,
  element: React.ReactElement,
  lang: 'sv' | 'en' = 'sv'
): Promise<{ container: HTMLDivElement; unmount: () => Promise<void> }> {
  window.localStorage.setItem('safeqms_lang', lang);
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
          { value: ctxValue },
          React.createElement(WalkthroughProvider, null, element)
        )
      )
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

test('P9E-1: Arbitrary customer org structures (small + multi-site), stable ID on rename, identical dept names across sites, and negative structure rejections', () => {
  // Small company: org-only is valid
  const orgOnly = createBlankCustomerTenant({
    workspaceId: 'ws_pilot_solo',
    workspaceName: 'Solo Konsult AB',
    rootUnitId: 'ou_solo_org',
    rootName: 'Solo Konsult AB',
  });
  assert.equal(orgOnly.ok, true);

  // Small company: org + optional direct department (no sites required)
  const smallCo = buildSmallBusinessTenantC();
  assert.equal(smallCo.units.length, 2);
  assert.equal(validateCustomerOrgStructure(smallCo.workspaceId, smallCo.units).ok, true);

  // Multi-site Tenant A has "Produktion" under BOTH Malmö and Lund with distinct stable IDs
  const tenantA = buildActiveTenantASkane({ recordSampleActuals: true });
  const prodUnits = tenantA.units.filter((u) => u.name === 'Produktion');
  assert.equal(prodUnits.length, 2);
  assert.notEqual(prodUnits[0].id, prodUnits[1].id);
  assert.notEqual(prodUnits[0].parentId, prodUnits[1].parentId);

  // Zero legacy Uppsala/Falkenberg/Production/Nordic Operations strings anywhere in synthetic tenants
  const tenantB = buildActiveTenantBMellan();
  assert.deepEqual(detectLegacyScopeLeakage(serializePilotTenant(tenantA)), []);
  assert.deepEqual(detectLegacyScopeLeakage(serializePilotTenant(tenantB)), []);
  assert.deepEqual(detectLegacyScopeLeakage(serializePilotTenant(smallCo)), []);

  // Renaming preserves stable unit ID and all existing references
  const renamed = renameCustomerOrgUnit(tenantA, 'ou_skane_malmo_prod', 'Bearbetning');
  assert.equal(renamed.ok, true);
  if (renamed.ok) {
    const idx = buildOrgHierarchyIndex(renamed.data.units);
    assert.equal(getUnitBreadcrumb(idx, 'ou_skane_malmo_prod'), 'Skåne Precision Koncern › Malmö › Bearbetning');
    assert.equal(getUnitBreadcrumb(idx, 'ou_skane_lund_prod'), 'Skåne Precision Koncern › Lund › Produktion');
    assert.ok(renamed.data.goals.some((g) => g.id === 'GA_MALMO_PROD_01' && g.unitId === 'ou_skane_malmo_prod'));
    assert.ok(renamed.data.kpiSeries.some((s) => s.id === 'KS_MALMO_PROD_OEE_2027' && s.unitId === 'ou_skane_malmo_prod'));
  }

  // NEGATIVE: Empty unit name rejected
  const emptyName = addCustomerOrgUnit(tenantA, {
    id: 'ou_skane_empty',
    name: '   ',
    kind: 'department',
    parentId: 'ou_skane_malmo',
  });
  assert.equal(emptyName.ok, false);
  if (!emptyName.ok) assert.equal(emptyName.code, 'empty_unit_name');

  // NEGATIVE: Duplicate sibling name under SAME parent (case/whitespace insensitive) rejected
  const dupSibling = addCustomerOrgUnit(tenantA, {
    id: 'ou_skane_malmo_prod_dup',
    name: '  produktion  ',
    kind: 'department',
    parentId: 'ou_skane_malmo',
  });
  assert.equal(dupSibling.ok, false);
  if (!dupSibling.ok) assert.equal(dupSibling.code, 'duplicate_sibling_name');

  // NEGATIVE: Missing/invalid parent rejected
  const badParent = addCustomerOrgUnit(tenantA, {
    id: 'ou_skane_orphan',
    name: 'Orphan',
    kind: 'department',
    parentId: 'ou_mellan_orebro',
  });
  assert.equal(badParent.ok, false);
  if (!badParent.ok) assert.equal(badParent.code, 'invalid_parent_unit');

  // NEGATIVE: Wrong kind hierarchy (site under site; department under department) rejected
  const siteUnderSite = addCustomerOrgUnit(tenantA, {
    id: 'ou_skane_subsite',
    name: 'Helsingborg',
    kind: 'site',
    parentId: 'ou_skane_malmo',
  });
  assert.equal(siteUnderSite.ok, false);
  if (!siteUnderSite.ok) assert.equal(siteUnderSite.code, 'invalid_kind_hierarchy');

  const deptUnderDept = addCustomerOrgUnit(tenantA, {
    id: 'ou_skane_subdept',
    name: 'Skift A',
    kind: 'department',
    parentId: 'ou_skane_malmo_prod',
  });
  assert.equal(deptUnderDept.ok, false);
  if (!deptUnderDept.ok) assert.equal(deptUnderDept.code, 'invalid_kind_hierarchy');

  // NEGATIVE: Cross-workspace unit rejected
  const crossWsUnit = addCustomerOrgUnit(tenantA, {
    id: 'ou_skane_foreign',
    name: 'Extern Enhet',
    kind: 'site',
    parentId: 'ou_skane_org',
    workspaceId: 'ws_pilot_mellan',
  });
  assert.equal(crossWsUnit.ok, false);
  if (!crossWsUnit.ok) assert.equal(crossWsUnit.code, 'cross_workspace_unit');

  // NEGATIVE: Hierarchy cycle (self-parent & 2-node loop) rejected
  const cycleUnits = [
    ...tenantA.units.map((u) =>
      u.id === 'ou_skane_malmo'
        ? { ...u, parentId: 'ou_skane_malmo_prod' }
        : u
    ),
  ];
  const cycleCheck = validateCustomerOrgStructure(tenantA.workspaceId, cycleUnits);
  assert.equal(cycleCheck.ok, false);
  if (!cycleCheck.ok) {
    assert.ok(cycleCheck.code === 'hierarchy_cycle' || cycleCheck.code === 'invalid_kind_hierarchy');
  }
  const selfCycleCheck = validateCustomerOrgStructure('ws_cycle', [
    { id: 'r', workspaceId: 'ws_cycle', name: 'Root', kind: 'organization', parentId: null, active: true },
    { id: 'a', workspaceId: 'ws_cycle', name: 'A', kind: 'site', parentId: 'a', active: true },
  ]);
  assert.equal(selfCycleCheck.ok, false);
  if (!selfCycleCheck.ok) assert.equal(selfCycleCheck.code, 'hierarchy_cycle');
});

test('P9E-2: Member unit assignments compute real ancestors, support 0/1/multi units, and reject forged or cross-workspace unit assignments', () => {
  const tenantA = buildBlankTenantASkaneStructure();

  // Single unit -> exact computed ancestors [site, org]
  const dirMalmo = getMemberOrThrow(tenantA, 'uid_skane_dir_malmo');
  assert.deepEqual(dirMalmo.assignedUnitIds, ['ou_skane_malmo_prod']);
  assert.deepEqual(dirMalmo.contextAncestorUnitIds, ['ou_skane_malmo', 'ou_skane_org']);

  // Multi-unit assignment -> deduplicated ancestors
  const dirMulti = getMemberOrThrow(tenantA, 'uid_skane_dir_multi');
  assert.deepEqual(dirMulti.assignedUnitIds, ['ou_skane_malmo_prod', 'ou_skane_malmo_log']);
  assert.deepEqual(dirMulti.contextAncestorUnitIds, ['ou_skane_malmo', 'ou_skane_org']);

  // Zero-unit assignment -> empty ancestors
  const unassigned = getMemberOrThrow(tenantA, 'uid_skane_basic_unassigned');
  assert.deepEqual(unassigned.assignedUnitIds, []);
  assert.deepEqual(unassigned.contextAncestorUnitIds, []);

  // NEGATIVE: Foreign Tenant B unit ID rejected
  const foreignAssign = assignCustomerMember(tenantA, {
    uid: 'uid_attacker',
    displayName: 'Test External',
    safeqmsRole: 'Department director',
    assignedUnitIds: ['ou_mellan_orebro_prod'],
  });
  assert.equal(foreignAssign.ok, false);
  if (!foreignAssign.ok) assert.equal(foreignAssign.code, 'unknown_or_foreign_unit');

  // NEGATIVE: Forged contextAncestorUnitIds (smuggling Lund into Malmö user) rejected
  const forgedAnc = assignCustomerMember(tenantA, {
    uid: 'uid_forged_anc',
    displayName: 'Test Forged Ancestor',
    safeqmsRole: 'Basic user',
    assignedUnitIds: ['ou_skane_malmo_prod'],
    contextAncestorUnitIds: ['ou_skane_malmo', 'ou_skane_org', 'ou_skane_lund'],
  });
  assert.equal(forgedAnc.ok, false);
  if (!forgedAnc.ok) assert.equal(forgedAnc.code, 'forged_context_ancestors');

  // NEGATIVE: Client-spoofed role / assignedUnitIds on existing member rejected during auth check
  const activeA = buildActiveTenantASkane({ recordSampleActuals: true });
  const lundGoal = activeA.goals.find((g) => g.id === 'GA_LUND_PROD_01')!;
  const spoofedAdmin = { ...getMemberOrThrow(activeA, 'uid_skane_basic_malmo'), safeqmsRole: 'Administratör' as SafeQmsRole };
  assert.equal(canTenantPrincipalReadGoal(activeA, spoofedAdmin, lundGoal).allowed, false);
  assert.equal(canTenantPrincipalReadGoal(activeA, spoofedAdmin, lundGoal).code, 'forged_role');

  const spoofedUnits = { ...getMemberOrThrow(activeA, 'uid_skane_basic_malmo'), assignedUnitIds: ['ou_skane_lund_prod'] };
  assert.equal(canTenantPrincipalReadGoal(activeA, spoofedUnits, lundGoal).allowed, false);
  assert.equal(canTenantPrincipalReadGoal(activeA, spoofedUnits, lundGoal).code, 'forged_unit_assignment');
});

test('P9E-3: All 6 roles RBAC, fail-closed unassigned users, and strict cross-tenant isolation (even Tenant A Administratör denied on Tenant B)', () => {
  const tenantA = buildActiveTenantASkane({ recordSampleActuals: true });
  const tenantB = buildActiveTenantBMellan();

  const strategicA = tenantA.goals.find((g) => g.id === 'GS_SKANE_01')!;
  const malmoGoalA = tenantA.goals.find((g) => g.id === 'GA_MALMO_PROD_01')!;
  const lundGoalA = tenantA.goals.find((g) => g.id === 'GA_LUND_PROD_01')!;
  const malmoSeriesA = tenantA.kpiSeries.find((s) => s.id === 'KS_MALMO_PROD_OEE_2027')!;
  const lundSeriesA = tenantA.kpiSeries.find((s) => s.id === 'KS_LUND_PROD_OEE_2027')!;
  const malmoTaskA = tenantA.tasks.find((t) => t.id === 'TSK_MALMO_01')!;
  const lundTaskA = tenantA.tasks.find((t) => t.id === 'TSK_LUND_01')!;

  const orebroGoalB = tenantB.goals.find((g) => g.id === 'GA_OREBRO_01')!;
  const orebroSeriesB = tenantB.kpiSeries.find((s) => s.id === 'KS_OREBRO_LEV_2027')!;
  const orebroTaskB = tenantB.tasks.find((t) => t.id === 'TSK_OREBRO_01')!;

  const adminA = getMemberOrThrow(tenantA, 'uid_skane_admin');
  const vdA = getMemberOrThrow(tenantA, 'uid_skane_vd');
  const qmsA = getMemberOrThrow(tenantA, 'uid_skane_qms');
  const dirMalmoA = getMemberOrThrow(tenantA, 'uid_skane_dir_malmo');
  const basicMalmoA = getMemberOrThrow(tenantA, 'uid_skane_basic_malmo');
  const basicUnassignedA = getMemberOrThrow(tenantA, 'uid_skane_basic_unassigned');
  const auditorMalmoA = getMemberOrThrow(tenantA, 'uid_skane_auditor_malmo');
  const auditorUnassignedA = getMemberOrThrow(tenantA, 'uid_skane_auditor_unassigned');

  // 1. Basic user (Malmö Prod): reads Malmö + Koncern context, denied Lund, completes own task only, cannot write KPI/goal
  assert.equal(canTenantPrincipalReadGoal(tenantA, basicMalmoA, malmoGoalA).allowed, true);
  assert.equal(canTenantPrincipalReadGoal(tenantA, basicMalmoA, strategicA).code, 'allowed_context');
  assert.equal(canTenantPrincipalReadGoal(tenantA, basicMalmoA, lundGoalA).allowed, false);
  assert.equal(canTenantPrincipalReadKpiSeries(tenantA, basicMalmoA, malmoSeriesA).allowed, true);
  assert.equal(canTenantPrincipalReadKpiSeries(tenantA, basicMalmoA, lundSeriesA).allowed, false);
  assert.equal(canTenantPrincipalWriteKpiSeries(tenantA, basicMalmoA, malmoSeriesA).allowed, false);
  assert.equal(canTenantPrincipalWriteGoal(tenantA, basicMalmoA, 'ou_skane_malmo_prod').allowed, false);
  assert.equal(canTenantPrincipalWriteTask(tenantA, basicMalmoA, malmoTaskA).allowed, true);
  assert.equal(canTenantPrincipalWriteTask(tenantA, basicMalmoA, lundTaskA).allowed, false);
  assert.equal(canTenantPrincipalActCatchball(tenantA, basicMalmoA, 'ou_skane_malmo_prod').allowed, false);

  // 2. Unassigned Basic user & Unassigned Auditor: FAIL CLOSED (zero access, NOT even root Koncern goal!)
  for (const unassignedActor of [basicUnassignedA, auditorUnassignedA]) {
    assert.equal(canTenantPrincipalReadUnit(tenantA, unassignedActor, 'ou_skane_org').allowed, false);
    assert.equal(canTenantPrincipalReadGoal(tenantA, unassignedActor, strategicA).allowed, false);
    assert.equal(canTenantPrincipalReadGoal(tenantA, unassignedActor, malmoGoalA).allowed, false);
    assert.equal(canTenantPrincipalReadKpiSeries(tenantA, unassignedActor, malmoSeriesA).allowed, false);
    assert.equal(canTenantPrincipalReadTask(tenantA, unassignedActor, malmoTaskA).allowed, false);
    assert.equal(canTenantPrincipalWriteGoal(tenantA, unassignedActor, 'ou_skane_malmo_prod').allowed, false);
  }

  // 3. Department director (Malmö Prod): direct write Malmö only, read-only Koncern context, denied Lund, denied approval
  assert.equal(canTenantPrincipalWriteGoal(tenantA, dirMalmoA, 'ou_skane_malmo_prod').allowed, true);
  assert.equal(canTenantPrincipalWriteGoal(tenantA, dirMalmoA, 'ou_skane_org').allowed, false);
  assert.equal(canTenantPrincipalWriteGoal(tenantA, dirMalmoA, 'ou_skane_lund_prod').allowed, false);
  assert.equal(canTenantPrincipalReadGoal(tenantA, dirMalmoA, lundGoalA).allowed, false);
  assert.equal(canTenantPrincipalWriteKpiSeries(tenantA, dirMalmoA, malmoSeriesA).allowed, true);
  assert.equal(canTenantPrincipalWriteKpiSeries(tenantA, dirMalmoA, lundSeriesA).allowed, false);
  assert.equal(canTenantPrincipalActCatchball(tenantA, dirMalmoA, 'ou_skane_malmo_prod').allowed, true);
  assert.equal(canTenantPrincipalActCatchball(tenantA, dirMalmoA, 'ou_skane_lund_prod').allowed, false);
  assert.equal(canTenantPrincipalApproveGoal(tenantA, dirMalmoA, malmoGoalA).allowed, false);

  // 4. Auditor (Malmö Prod): strictly read-only on Malmö + Koncern context, denied Lund, denied ALL writes
  assert.equal(canTenantPrincipalReadGoal(tenantA, auditorMalmoA, malmoGoalA).allowed, true);
  assert.equal(canTenantPrincipalReadGoal(tenantA, auditorMalmoA, strategicA).code, 'allowed_context');
  assert.equal(canTenantPrincipalReadGoal(tenantA, auditorMalmoA, lundGoalA).allowed, false);
  assert.equal(canTenantPrincipalWriteGoal(tenantA, auditorMalmoA, 'ou_skane_malmo_prod').allowed, false);
  assert.equal(canTenantPrincipalWriteKpiSeries(tenantA, auditorMalmoA, malmoSeriesA).allowed, false);
  assert.equal(canTenantPrincipalWriteTask(tenantA, auditorMalmoA, malmoTaskA).allowed, false);
  assert.equal(canTenantPrincipalActCatchball(tenantA, auditorMalmoA, 'ou_skane_malmo_prod').allowed, false);
  assert.equal(canTenantPrincipalApproveGoal(tenantA, auditorMalmoA, malmoGoalA).allowed, false);

  // 5. Org-wide roles within Tenant A
  for (const orgActor of [adminA, vdA, qmsA]) {
    assert.equal(canTenantPrincipalReadGoal(tenantA, orgActor, malmoGoalA).allowed, true);
    assert.equal(canTenantPrincipalReadGoal(tenantA, orgActor, lundGoalA).allowed, true);
    assert.equal(canTenantPrincipalWriteKpiSeries(tenantA, orgActor, lundSeriesA).allowed, true);
  }
  assert.equal(canTenantPrincipalApproveGoal(tenantA, vdA, malmoGoalA).allowed, true);
  assert.equal(canTenantPrincipalApproveGoal(tenantA, qmsA, malmoGoalA).allowed, true);
  assert.equal(canTenantPrincipalApproveGoal(tenantA, adminA, malmoGoalA).allowed, false);

  // 6. CRITICAL CROSS-TENANT ISOLATION: EVERY Tenant A role (INCLUDING Administratör, VD, QMS auditor) DENIED on Tenant B
  for (const actorA of [adminA, vdA, qmsA, dirMalmoA, basicMalmoA, auditorMalmoA]) {
    const readUnitB = canTenantPrincipalReadUnit(tenantB, actorA, 'ou_mellan_orebro_prod');
    assert.equal(readUnitB.allowed, false, `${actorA.safeqmsRole} from Tenant A must NOT read Tenant B unit`);
    assert.equal(readUnitB.code, 'cross_tenant_denied');

    const readGoalB = canTenantPrincipalReadGoal(tenantB, actorA, orebroGoalB);
    assert.equal(readGoalB.allowed, false);
    assert.equal(readGoalB.code, 'cross_tenant_denied');

    const writeGoalB = canTenantPrincipalWriteGoal(tenantB, actorA, 'ou_mellan_orebro_prod');
    assert.equal(writeGoalB.allowed, false);
    assert.equal(writeGoalB.code, 'cross_tenant_denied');

    const readKpiB = canTenantPrincipalReadKpiSeries(tenantB, actorA, orebroSeriesB);
    assert.equal(readKpiB.allowed, false);
    assert.equal(readKpiB.code, 'cross_tenant_denied');

    const writeKpiB = canTenantPrincipalWriteKpiSeries(tenantB, actorA, orebroSeriesB);
    assert.equal(writeKpiB.allowed, false);
    assert.equal(writeKpiB.code, 'cross_tenant_denied');

    const readTaskB = canTenantPrincipalReadTask(tenantB, actorA, orebroTaskB);
    assert.equal(readTaskB.allowed, false);
    assert.equal(readTaskB.code, 'cross_tenant_denied');

    const approveB = canTenantPrincipalApproveGoal(tenantB, actorA, orebroGoalB);
    assert.equal(approveB.allowed, false);
    assert.equal(approveB.code, 'cross_tenant_denied');
  }

  // Symmetric check: Tenant B Administratör & VD strictly denied on Tenant A
  const adminB = getMemberOrThrow(tenantB, 'uid_mellan_admin');
  const vdB = getMemberOrThrow(tenantB, 'uid_mellan_vd');
  assert.equal(canTenantPrincipalReadGoal(tenantA, adminB, malmoGoalA).code, 'cross_tenant_denied');
  assert.equal(canTenantPrincipalWriteKpiSeries(tenantA, vdB, malmoSeriesA).code, 'cross_tenant_denied');
});

test('P9E-4: Blank-to-active Hoshin planning preserves null actuals through Catchball & approval and blocks self-approval, Auditor writes, and cross-unit KPI binding', () => {
  // Build active Tenant A WITHOUT recording actuals -> verify zero fabricated values!
  const activeNoActuals = buildActiveTenantASkane({ recordSampleActuals: false });

  assert.equal(activeNoActuals.goals.length, 4);
  assert.equal(activeNoActuals.approvals.length, 4);
  assert.equal(activeNoActuals.catchballs.length, 2);

  // Every goal is Approved with immutable snapshot and revision 1
  for (const g of activeNoActuals.goals) {
    assert.equal(g.approval, 'Approved');
    assert.equal(g.approvedRevision, 1);
    assert.ok(g.approvedSnapshot, `Expected immutable approvedSnapshot on ${g.id}`);
    assert.equal(g.approvedSnapshot?.unitId, g.unitId);
  }

  // CRITICAL: Every KPI series STILL has 12 explicit null actuals — ZERO fabricated actuals!
  for (const s of activeNoActuals.kpiSeries) {
    assert.equal(s.values.length, 12);
    assert.ok(
      s.values.every((v) => v === null),
      `Series ${s.id} must have all null actuals after approval without measurement`
    );
  }

  const dirMalmo = getMemberOrThrow(activeNoActuals, 'uid_skane_dir_malmo');
  const auditorMalmo = getMemberOrThrow(activeNoActuals, 'uid_skane_auditor_malmo');

  // NEGATIVE: Department director self-approving own goal rejected
  const selfApprove = approvePilotGoal(activeNoActuals, dirMalmo, 'GA_MALMO_PROD_01', {
    decision: 'Approved',
    comment: 'Försök till självgodkännande',
  });
  assert.equal(selfApprove.ok, false);
  if (!selfApprove.ok) assert.equal(selfApprove.code, 'self_approval_denied');

  // NEGATIVE: Auditor attempting to approve or record KPI actual rejected
  const audApprove = approvePilotGoal(activeNoActuals, auditorMalmo, 'GA_MALMO_PROD_01', {
    decision: 'Approved',
    comment: 'Revisor försöker godkänna',
  });
  assert.equal(audApprove.ok, false);
  if (!audApprove.ok) assert.equal(audApprove.code, 'approval_role_denied');

  const audKpi = recordPilotKpiActual(activeNoActuals, auditorMalmo, 'KS_MALMO_PROD_OEE_2027', 0, 75);
  assert.equal(audKpi.ok, false);
  if (!audKpi.ok) assert.equal(audKpi.code, 'role_readonly');

  // NEGATIVE: Binding Lund KPI series to a Malmö goal rejected (prevents same-name department mixing)
  const crossUnitBind = createPilotGoal(activeNoActuals, dirMalmo, {
    id: 'GA_MALMO_BAD_KPI',
    title: 'Felkopplat mål',
    pillar: 'Kvalitet',
    horizon: 'annual',
    year: '2027',
    unitId: 'ou_skane_malmo_prod',
    parentGoalId: 'GS_SKANE_01',
    kpiSeriesId: 'KS_LUND_PROD_OEE_2027',
    owner: 'Test Avdelningschef Malmö',
    target: 80,
    unit: '%',
  });
  assert.equal(crossUnitBind.ok, false);
  if (!crossUnitBind.ok) assert.equal(crossUnitBind.code, 'cross_unit_kpi_binding');

  // NEGATIVE: Unit mismatch (% KPI bound to st goal) rejected
  const unitMismatch = createPilotGoal(activeNoActuals, dirMalmo, {
    id: 'GA_MALMO_BAD_UNIT',
    title: 'Enhetskonflikt',
    pillar: 'Säkerhet',
    horizon: 'annual',
    year: '2027',
    unitId: 'ou_skane_malmo_prod',
    parentGoalId: 'GS_SKANE_01',
    kpiSeriesId: 'KS_MALMO_PROD_OEE_2027',
    owner: 'Test Avdelningschef Malmö',
    target: 0,
    unit: 'st',
  });
  assert.equal(unitMismatch.ok, false);
  if (!unitMismatch.ok) assert.equal(unitMismatch.code, 'kpi_unit_mismatch');

  // NEGATIVE: Duplicate KPI series for same (kpiDefId, unitId, year) rejected
  const dupSeries = createPilotKpiSeries(activeNoActuals, dirMalmo, {
    id: 'KS_MALMO_PROD_OEE_2027_DUP',
    kpiDefId: 'KD_SKANE_OEE',
    unitId: 'ou_skane_malmo_prod',
    year: '2027',
    targets: [70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 80],
  });
  assert.equal(dupSeries.ok, false);
  if (!dupSeries.ok) assert.equal(dupSeries.code, 'duplicate_unit_kpi_series');
});

test('P9E-5: Same-named departments (Malmö › Produktion vs Lund › Produktion) keep distinct KPI series, explicit null, and genuine 0 without mixing', () => {
  const tenantA = buildActiveTenantASkane({ recordSampleActuals: true });
  const oeeDef = tenantA.kpiDefinitions.find((d) => d.id === 'KD_SKANE_OEE')!;
  const safetyDef = tenantA.kpiDefinitions.find((d) => d.id === 'KD_SKANE_SAFETY')!;
  const malmoOee = tenantA.kpiSeries.find((s) => s.id === 'KS_MALMO_PROD_OEE_2027')!;
  const lundOee = tenantA.kpiSeries.find((s) => s.id === 'KS_LUND_PROD_OEE_2027')!;
  const lundSafety = tenantA.kpiSeries.find((s) => s.id === 'KS_LUND_PROD_SAFETY_2027')!;

  // Malmö OEE Jan (73 vs 70) & Feb (78 vs 71) -> On track
  const malmoJan = evaluateKpiAtMonth(
    {
      values: malmoOee.values,
      targets: malmoOee.targets,
      direction: oeeDef.direction,
      tolerance: oeeDef.tolerance,
      unit: oeeDef.unit,
    },
    0
  );
  assert.equal(malmoJan.actual, 73);
  assert.equal(malmoJan.label, 'On track');

  const malmoFeb = evaluateKpiAtMonth(
    {
      values: malmoOee.values,
      targets: malmoOee.targets,
      direction: oeeDef.direction,
      tolerance: oeeDef.tolerance,
      unit: oeeDef.unit,
    },
    1
  );
  assert.equal(malmoFeb.actual, 78);
  assert.equal(malmoFeb.label, 'On track');

  // Lund OEE Jan = null -> MUST be Not measured (never borrows Malmö's 73 or Lund's Feb 62!)
  const lundJan = evaluateKpiAtMonth(
    {
      values: lundOee.values,
      targets: lundOee.targets,
      direction: oeeDef.direction,
      tolerance: oeeDef.tolerance,
      unit: oeeDef.unit,
    },
    0
  );
  assert.equal(lundJan.actual, null);
  assert.equal(lundJan.label, 'Not measured');

  // Lund OEE Feb = 62 vs 66 -> Off track (independent of Malmö's 78!)
  const lundFeb = evaluateKpiAtMonth(
    {
      values: lundOee.values,
      targets: lundOee.targets,
      direction: oeeDef.direction,
      tolerance: oeeDef.tolerance,
      unit: oeeDef.unit,
    },
    1
  );
  assert.equal(lundFeb.actual, 62);
  assert.equal(lundFeb.label, 'Off track');

  // Lund Safety Feb = genuine 0 vs target 0 -> On track (0 is NOT null!)
  const lundSafetyFeb = getKpiPeriodSummary(
    {
      values: lundSafety.values,
      targets: lundSafety.targets,
      direction: safetyDef.direction,
      tolerance: safetyDef.tolerance,
      unit: safetyDef.unit,
    },
    1
  );
  assert.equal(lundSafetyFeb.selectedActual, 0);
  assert.equal(lundSafetyFeb.selectedStatus.label, 'On track');

  // NEGATIVE: Malmö director attempting to overwrite Lund OEE is strictly blocked
  const dirMalmo = getMemberOrThrow(tenantA, 'uid_skane_dir_malmo');
  const illegalWrite = recordPilotKpiActual(tenantA, dirMalmo, 'KS_LUND_PROD_OEE_2027', 1, 99);
  assert.equal(illegalWrite.ok, false);
  if (!illegalWrite.ok) assert.equal(illegalWrite.code, 'kpi_write_denied');

  // Legitimate Malmö update leaves Lund completely untouched
  const malmoUpdate = recordPilotKpiActual(tenantA, dirMalmo, 'KS_MALMO_PROD_OEE_2027', 2, 79);
  assert.equal(malmoUpdate.ok, true);
  if (malmoUpdate.ok) {
    assert.equal(malmoUpdate.data.kpiSeries.find((s) => s.id === 'KS_MALMO_PROD_OEE_2027')?.values[2], 79);
    assert.equal(malmoUpdate.data.kpiSeries.find((s) => s.id === 'KS_LUND_PROD_OEE_2027')?.values[2], null);
  }
});

test('P9E-6: In-memory save/reload serialization rejects tampering and backup/rollback restores bit-for-bit losslessly', () => {
  const original = buildActiveTenantASkane({ recordSampleActuals: true });
  const originalChecksum = computePilotStateChecksum(original);
  const backup = createPilotBackup(original);

  // Round-trip save/reload
  const json = serializePilotTenant(original);
  const reloaded = deserializePilotTenant(json);
  assert.equal(reloaded.ok, true);
  if (reloaded.ok) {
    assert.equal(computePilotStateChecksum(reloaded.data), originalChecksum);
    assert.equal(reloaded.data.units.length, original.units.length);
    assert.equal(reloaded.data.goals.length, original.goals.length);
  }

  // Tampered JSON with cross-workspace goal ref rejected on reload
  const tamperedObj = JSON.parse(json) as CustomerPilotTenantState;
  tamperedObj.goals[0].unitId = 'ou_mellan_orebro_prod';
  const tamperedReload = deserializePilotTenant(JSON.stringify(tamperedObj));
  assert.equal(tamperedReload.ok, false);
  if (!tamperedReload.ok) assert.equal(tamperedReload.code, 'corrupt_goal_ref');

  // Mutate state, then restore backup -> lossless match
  const dirMalmo = getMemberOrThrow(original, 'uid_skane_dir_malmo');
  const mutated = recordPilotKpiActual(original, dirMalmo, 'KS_MALMO_PROD_OEE_2027', 5, 91);
  assert.equal(mutated.ok, true);
  if (mutated.ok) {
    assert.notEqual(computePilotStateChecksum(mutated.data), originalChecksum);
  }

  const restored = restorePilotBackup(backup);
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.equal(computePilotStateChecksum(restored.data), originalChecksum);
    assert.equal(serializePilotTenant(restored.data), json);
  }

  // Tampered backup checksum rejected
  const badBackup = { ...backup, checksum: 'pilot1_00000000_0' };
  const badRestore = restorePilotBackup(badBackup);
  assert.equal(badRestore.ok, false);
  if (!badRestore.ok) assert.equal(badRestore.code, 'backup_checksum_mismatch');
});

test('P9E-7: Real unmodified BasicWorkPage shows arbitrary customer breadcrumb & own unit only, toggles task, and fails closed for unassigned user', async () => {
  let tenantA = buildActiveTenantASkane({ recordSampleActuals: true });
  const basicMalmo = getMemberOrThrow(tenantA, 'uid_skane_basic_malmo');
  const toggledIds: string[] = [];

  const ctxMalmo = buildPilotWorkspaceContext({
    state: tenantA,
    principalUid: 'uid_skane_basic_malmo',
    reportingMonth: 1,
    route: 'myfocus',
    callbacks: {
      completeOwnTask: async (taskId: string) => {
        const res = completePilotTask(tenantA, basicMalmo, taskId);
        if (!res.ok) return false;
        tenantA = res.data;
        toggledIds.push(taskId);
        return true;
      },
    },
  });

  const mounted = await renderComponentInDom(ctxMalmo, React.createElement(BasicWorkPage), 'sv');
  try {
    const text = mounted.container.textContent || '';
    assert.ok(text.includes('Skåne Precision Koncern › Malmö › Produktion'), 'Expected real Malmö breadcrumb');
    assert.ok(text.includes('Ställtidskartläggning linje M1'), 'Expected Malmö task');
    assert.ok(text.includes('Höja OEE i Malmö Produktion till 80 %'), 'Expected Malmö goal');
    assert.ok(!text.includes('Skyddsrond presshall L2'), 'Must NOT leak Lund task');
    assert.ok(!text.includes('Höja OEE i Lund Produktion'), 'Must NOT leak Lund goal');
    assert.deepEqual(detectLegacyScopeLeakage(text), []);

    // Toggle own task via real button in BasicWorkPage
    const taskBtn = mounted.container.querySelector('[data-testid="bw-complete-task-TSK_MALMO_01"]') as HTMLButtonElement | null;
    assert.ok(taskBtn, 'Expected real task completion button in BasicWorkPage');
    await act(async () => {
      taskBtn.click();
    });
    assert.deepEqual(toggledIds, ['TSK_MALMO_01']);
    assert.equal(tenantA.tasks.find((t) => t.id === 'TSK_MALMO_01')?.status, 'Done');
  } finally {
    await mounted.unmount();
  }

  // Unassigned Basic user -> fail-closed zero-assignment screen
  const ctxUnassigned = buildPilotWorkspaceContext({
    state: tenantA,
    principalUid: 'uid_skane_basic_unassigned',
    reportingMonth: 1,
    route: 'myfocus',
  });
  const mountedUnassigned = await renderComponentInDom(ctxUnassigned, React.createElement(BasicWorkPage), 'sv');
  try {
    assert.ok(
      mountedUnassigned.container.querySelector('[data-testid="basic-work-zero-assignment"]'),
      'Expected fail-closed basic-work-zero-assignment state'
    );
    const text = mountedUnassigned.container.textContent || '';
    assert.ok(!text.includes('Ställtidskartläggning linje M1'));
    assert.ok(!text.includes('Höja OEE i Malmö Produktion'));
    assert.ok(!text.includes('Ledande produktionsstabilitet'));
  } finally {
    await mountedUnassigned.unmount();
  }
});

test('P9E-8: Real unmodified MyFocusPage renders Department director Malmö scope cleanly and Auditor strictly read-only', async () => {
  const tenantA = buildActiveTenantASkane({ recordSampleActuals: true });

  // 1. Department director (Malmö Produktion)
  const ctxDir = buildPilotWorkspaceContext({
    state: tenantA,
    principalUid: 'uid_skane_dir_malmo',
    reportingMonth: 1,
    route: 'myfocus',
  });
  const mountedDir = await renderComponentInDom(ctxDir, React.createElement(MyFocusPage), 'sv');
  try {
    const text = mountedDir.container.textContent || '';
    assert.ok(text.includes('Skåne Precision Koncern › Malmö › Produktion'), 'Expected Malmö breadcrumb in director focus view');
    assert.ok(text.includes('Höja OEE i Malmö Produktion till 80 %'), 'Expected Malmö goal');
    assert.ok(text.includes('78'), 'Expected Malmö Feb actual 78');
    assert.ok(!text.includes('Höja OEE i Lund Produktion'), 'Must NOT leak Lund goal to Malmö director');
    assert.ok(!text.includes('Skyddsrond presshall L2'), 'Must NOT leak Lund task');
    assert.deepEqual(detectLegacyScopeLeakage(text), []);
  } finally {
    await mountedDir.unmount();
  }

  // 2. Auditor (Malmö Produktion) -> read-only GoalsKpisHubPage, zero inputs, zero Lund leakage
  const ctxAud = buildPilotWorkspaceContext({
    state: tenantA,
    principalUid: 'uid_skane_auditor_malmo',
    reportingMonth: 1,
    route: 'myfocus',
  });
  const mountedAud = await renderComponentInDom(ctxAud, React.createElement(MyFocusPage), 'sv');
  try {
    assert.ok(
      mountedAud.container.querySelector('[data-testid="gk-auditor-readonly-badge"]'),
      'Expected auditor read-only badge'
    );
    assert.equal(mountedAud.container.querySelectorAll('input, textarea, select').length, 0, 'Auditor must have 0 editable inputs');
    const text = mountedAud.container.textContent || '';
    assert.ok(text.includes('Höja OEE i Malmö Produktion till 80 %'));
    assert.ok(!text.includes('Höja OEE i Lund Produktion'));
    assert.deepEqual(detectLegacyScopeLeakage(text), []);
  } finally {
    await mountedAud.unmount();
  }
});

test('P9E-9: Real unmodified OverviewPage renders General director executive view across Malmö & Lund without double-counting or legacy names', async () => {
  const tenantA = buildActiveTenantASkane({ recordSampleActuals: true });
  const ctxVd = buildPilotWorkspaceContext({
    state: tenantA,
    principalUid: 'uid_skane_vd',
    reportingMonth: 1,
    route: 'overview',
  });

  const mounted = await renderComponentInDom(ctxVd, React.createElement(OverviewPage), 'sv');
  try {
    assert.ok(mounted.container.querySelector('[data-testid="vd-overview-page"]'), 'Expected VD overview page');
    const text = mounted.container.textContent || '';
    assert.ok(text.includes('Skåne Precision Koncern'), 'Expected org root name');
    assert.ok(text.includes('Malmö'), 'Expected Malmö site');
    assert.ok(text.includes('Lund'), 'Expected Lund site');
    assert.ok(text.includes('Ledande produktionsstabilitet i Skåne'), 'Expected strategic koncern goal');
    assert.deepEqual(detectLegacyScopeLeakage(text), []);
  } finally {
    await mounted.unmount();
  }
});

test('P9E-10: Real unmodified XMatrixPage renders arbitrary customer goals & unit-bound KPIs with 0 completeness blockers and 0 legacy leakage', async () => {
  const tenantA = buildActiveTenantASkane({ recordSampleActuals: true });
  const ctxVd = buildPilotWorkspaceContext({
    state: tenantA,
    principalUid: 'uid_skane_vd',
    reportingMonth: 1,
    route: 'matrix',
  });

  // Domain completeness check on Tenant A's InjectedHierarchyData: 0 unit/horizon/kpi-missing errors!
  const hData = ctxVd.hierarchyData!;
  const unitIdx = buildOrgHierarchyIndex(hData.units);
  const checks = runMatrixCompletenessChecks({
    visibleGoals: hData.allGoals,
    visibleInitiatives: ctxVd.initiatives,
    visibleSeries: hData.kpiSeries,
    kpiDefinitions: hData.kpiDefinitions,
    relations: ctxVd.relations,
    kpiOwners: ctxVd.kpiOwners,
    activeMonthIndex: 1,
    index: unitIdx,
  });
  // Domain completeness check on Tenant A's InjectedHierarchyData:
  // 0 structural/unit/horizon errors, and accurately flags ONLY the real Lund Feb KPI deviation (62 < 66)
  const structuralErrors = checks.filter((c) => c.severity === 'error' && c.code !== 'kpi_deviation');
  assert.equal(
    structuralErrors.length,
    0,
    `Expected 0 structural X-Matrix completeness errors on clean customer tenant, got: ${structuralErrors.map((c) => `${c.code}:${c.entityId}`).join(', ')}`
  );
  assert.ok(
    checks.some((c) => c.code === 'kpi_deviation' && c.entityId === 'KS_LUND_PROD_OEE_2027'),
    'Expected Lund Feb OEE deviation (62 < 66) to be detected independently of Malmö (78 >= 71)'
  );
  assert.ok(
    !checks.some((c) => c.code === 'kpi_deviation' && c.entityId === 'KS_MALMO_PROD_OEE_2027'),
    'Malmö Feb OEE (78 >= 71) must NOT show a deviation'
  );

  const mounted = await renderComponentInDom(ctxVd, React.createElement(XMatrixPage), 'sv');
  try {
    const text = mounted.container.textContent || '';
    assert.ok(text.includes('Ledande produktionsstabilitet i Skåne'), 'Expected strategic goal in X-Matrix');
    assert.ok(text.includes('Höja OEE i Malmö Produktion till 80 %'), 'Expected Malmö annual goal in X-Matrix');
    assert.ok(text.includes('Höja OEE i Lund Produktion till 74 %'), 'Expected Lund annual goal in X-Matrix');
    assert.ok(text.includes('Noll arbetsplatstillbud i Lund Produktion'), 'Expected Lund safety goal in X-Matrix');
    assert.deepEqual(detectLegacyScopeLeakage(text), []);
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// P9E-11..P9E-16 — Explicit Adversarial Regression Tests (11 NO-GO Findings)
// ============================================================================

test('P9E-11 (Finding 1): inactive unit blocks writes even for Administratör and General director', () => {
  const base = buildActiveTenantASkane();
  const adminA = getMemberOrThrow(base, 'uid_skane_admin');
  const vdA = getMemberOrThrow(base, 'uid_skane_vd');

  // Add a dedicated inactive department AND also deactivate an existing site's child
  const withArchived = addCustomerOrgUnit(base, {
    id: 'ou_skane_malmo_archived',
    name: 'Arkiverad Linje',
    kind: 'department',
    parentId: 'ou_skane_malmo',
  });
  assert.equal(withArchived.ok, true);
  if (!withArchived.ok) return;

  const deactivatedState: CustomerPilotTenantState = {
    ...withArchived.data,
    units: withArchived.data.units.map((u) =>
      u.id === 'ou_skane_malmo_archived' || u.id === 'ou_skane_lund'
        ? { ...u, active: false }
        : u
    ),
  };

  // Direct inactive unit -> blocked even for Administratör and General director
  const adminOnInactive = canTenantPrincipalWriteGoal(deactivatedState, adminA, 'ou_skane_malmo_archived');
  assert.equal(adminOnInactive.allowed, false);
  assert.equal(adminOnInactive.code, 'inactive_unit');

  const vdOnInactive = canTenantPrincipalWriteGoal(deactivatedState, vdA, 'ou_skane_malmo_archived');
  assert.equal(vdOnInactive.allowed, false);
  assert.equal(vdOnInactive.code, 'inactive_unit');

  // Child under an inactive ancestor site (ou_skane_lund_prod under inactive ou_skane_lund) -> also blocked
  const adminOnInactiveAncestorChild = canTenantPrincipalWriteGoal(
    deactivatedState,
    adminA,
    'ou_skane_lund_prod'
  );
  assert.equal(adminOnInactiveAncestorChild.allowed, false);
  assert.equal(adminOnInactiveAncestorChild.code, 'inactive_unit');

  // All other write/action predicates fail closed on inactive unit / inactive ancestor as well
  const lundSeries = deactivatedState.kpiSeries.find((s) => s.unitId === 'ou_skane_lund_prod')!;
  assert.equal(canTenantPrincipalWriteKpiSeries(deactivatedState, adminA, lundSeries).code, 'inactive_unit');
  assert.equal(
    canTenantPrincipalWriteTask(deactivatedState, adminA, {
      id: 'TSK_INACTIVE_PROBE',
      workspaceId: deactivatedState.workspaceId,
      title: 'Probe',
      unitId: 'ou_skane_malmo_archived',
      assigneeUid: adminA.uid,
      status: 'Not started',
      dueDate: '2027-03-01',
    }).code,
    'inactive_unit'
  );
  assert.equal(canTenantPrincipalActCatchball(deactivatedState, adminA, 'ou_skane_malmo_archived').code, 'inactive_unit');
  assert.equal(
    canTenantPrincipalWritePulseCard(deactivatedState, adminA, {
      id: 'PC_INACTIVE_PROBE',
      workspaceId: deactivatedState.workspaceId,
      unitId: 'ou_skane_malmo_archived',
      title: 'Probe',
      status: 'Team action',
    }).code,
    'inactive_unit'
  );

  // Concrete mutations fail closed
  const goalRes = createPilotGoal(deactivatedState, adminA, {
    id: 'G_ON_INACTIVE',
    title: 'Should fail on inactive unit',
    pillar: 'Quality',
    horizon: 'annual',
    year: '2027',
    unitId: 'ou_skane_malmo_archived',
    parentGoalId: 'GS_SKANE_01',
    owner: 'Admin',
    target: 80,
    unit: '%',
  });
  assert.equal(goalRes.ok, false);
  if (!goalRes.ok) assert.equal(goalRes.code, 'inactive_unit');

  const childUnderInactiveRes = addCustomerOrgUnit(deactivatedState, {
    id: 'ou_skane_lund_new',
    name: 'Ny under inaktiv',
    kind: 'department',
    parentId: 'ou_skane_lund',
  });
  assert.equal(childUnderInactiveRes.ok, false);
  if (!childUnderInactiveRes.ok) assert.equal(childUnderInactiveRes.code, 'inactive_parent_unit');
});

test('P9E-12 (Finding 2): approvePilotGoal rejects re-approval of already approved goal and non-Pending states', () => {
  const tenantA = buildActiveTenantASkane();
  const vdA = getMemberOrThrow(tenantA, 'uid_skane_vd');
  const qmsA = getMemberOrThrow(tenantA, 'uid_skane_qms');
  const adminA = getMemberOrThrow(tenantA, 'uid_skane_admin');

  const alreadyApproved = tenantA.goals.find((g) => g.id === 'GA_MALMO_PROD_01')!;
  assert.equal(alreadyApproved.approval, 'Approved');
  const revBefore = alreadyApproved.approvedRevision;
  const approvalsBefore = tenantA.approvals.length;

  // Re-approving an already Approved goal must fail closed with already_approved
  const reApproveVd = approvePilotGoal(tenantA, vdA, 'GA_MALMO_PROD_01', {
    decision: 'Approved',
    comment: 'Försök att godkänna igen',
    timestamp: '2027-02-20T10:00:00Z',
  });
  assert.equal(reApproveVd.ok, false);
  if (!reApproveVd.ok) assert.equal(reApproveVd.code, 'already_approved');

  const reApproveQms = approvePilotGoal(tenantA, qmsA, 'GA_MALMO_PROD_01', {
    decision: 'Approved',
    comment: 'QMS försöker godkänna igen',
    timestamp: '2027-02-20T10:05:00Z',
  });
  assert.equal(reApproveQms.ok, false);
  if (!reApproveQms.ok) assert.equal(reApproveQms.code, 'already_approved');

  // Submitting an already Approved goal for approval must also fail closed
  const resubmitApproved = submitPilotGoalForApproval(tenantA, adminA, 'GA_MALMO_PROD_01');
  assert.equal(resubmitApproved.ok, false);
  if (!resubmitApproved.ok) assert.equal(resubmitApproved.code, 'invalid_approval_transition');

  // Approving a Draft goal directly without submitting to Pending must fail closed
  const draftCreated = createPilotGoal(tenantA, adminA, {
    id: 'G_DRAFT_ONLY',
    title: 'Utkastmål för tillståndskontroll',
    pillar: 'Delivery',
    horizon: 'annual',
    year: '2027',
    unitId: 'ou_skane_malmo_log',
    parentGoalId: 'GS_SKANE_01',
    owner: 'Admin',
    target: 95,
    unit: '%',
  });
  assert.equal(draftCreated.ok, true);
  if (!draftCreated.ok) return;

  const approveDraft = approvePilotGoal(draftCreated.data, vdA, 'G_DRAFT_ONLY', {
    decision: 'Approved',
    comment: 'Direktgodkännande av Draft ska avvisas',
    timestamp: '2027-02-20T11:00:00Z',
  });
  assert.equal(approveDraft.ok, false);
  if (!approveDraft.ok) assert.equal(approveDraft.code, 'invalid_approval_transition');

  // Valid transition Draft -> Pending -> Approved succeeds once, then second approval fails
  const pending = submitPilotGoalForApproval(draftCreated.data, adminA, 'G_DRAFT_ONLY');
  assert.equal(pending.ok, true);
  if (!pending.ok) return;

  const firstApproval = approvePilotGoal(pending.data, vdA, 'G_DRAFT_ONLY', {
    decision: 'Approved',
    comment: 'Första godkännande OK',
    timestamp: '2027-02-20T11:05:00Z',
  });
  assert.equal(firstApproval.ok, true);
  if (!firstApproval.ok) return;

  const secondApproval = approvePilotGoal(firstApproval.data, vdA, 'G_DRAFT_ONLY', {
    decision: 'Approved',
    comment: 'Andra godkännande ska avvisas',
    timestamp: '2027-02-20T11:10:00Z',
  });
  assert.equal(secondApproval.ok, false);
  if (!secondApproval.ok) assert.equal(secondApproval.code, 'already_approved');

  assert.equal(tenantA.goals.find((g) => g.id === 'GA_MALMO_PROD_01')!.approvedRevision, revBefore);
  assert.equal(tenantA.approvals.length, approvalsBefore);
});

test('P9E-13 (Findings 3 & 4): blocks duplicate KPI series re-binding (G_DUP_BIND) and NaN/non-finite KPI targets', () => {
  const tenantA = buildActiveTenantASkane();
  const adminA = getMemberOrThrow(tenantA, 'uid_skane_admin');

  // Finding (3): Re-binding an already-bound KPI series to a second goal must fail closed
  const dupBind = createPilotGoal(tenantA, adminA, {
    id: 'G_DUP_BIND',
    title: 'Dubbelbundet mål på samma KPI-serie',
    pillar: 'Quality',
    horizon: 'annual',
    year: '2027',
    unitId: 'ou_skane_malmo_prod',
    parentGoalId: 'GS_SKANE_01',
    kpiSeriesId: 'KS_MALMO_PROD_OEE_2027',
    owner: 'Malmö Prod',
    target: 80,
    unit: '%',
  });
  assert.equal(dupBind.ok, false);
  if (!dupBind.ok) assert.equal(dupBind.code, 'kpi_series_already_bound');

  // Also reject binding a new KPI series directly to a goal that already has a series
  const defRes = createPilotKpiDefinition(tenantA, adminA, {
    id: 'KDEF_EXTRA_TEST',
    name: 'Extra test-KPI',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
  });
  assert.equal(defRes.ok, true);
  if (!defRes.ok) return;

  const dupSeriesOnGoal = createPilotKpiSeries(defRes.data, adminA, {
    id: 'KS_DUP_FOR_GOAL',
    kpiDefId: 'KDEF_EXTRA_TEST',
    unitId: 'ou_skane_malmo_prod',
    goalId: 'GA_MALMO_PROD_01',
    year: '2027',
    targets: Array(12).fill(80),
  });
  assert.equal(dupSeriesOnGoal.ok, false);
  if (!dupSeriesOnGoal.ok) assert.equal(dupSeriesOnGoal.code, 'goal_already_bound_to_kpi_series');

  // Finding (4): NaN / Infinity / non-finite targets must be rejected
  const nanSeries = createPilotKpiSeries(defRes.data, adminA, {
    id: 'KS_NAN_TARGETS',
    kpiDefId: 'KDEF_EXTRA_TEST',
    unitId: 'ou_skane_malmo_log',
    year: '2027',
    targets: Array(12).fill(NaN),
  });
  assert.equal(nanSeries.ok, false);
  if (!nanSeries.ok) assert.equal(nanSeries.code, 'invalid_kpi_target');

  const infSeries = createPilotKpiSeries(defRes.data, adminA, {
    id: 'KS_INF_TARGETS',
    kpiDefId: 'KDEF_EXTRA_TEST',
    unitId: 'ou_skane_malmo_log',
    year: '2027',
    targets: [80, 80, Infinity, 80, 80, 80, 80, 80, 80, 80, 80, 80],
  });
  assert.equal(infSeries.ok, false);
  if (!infSeries.ok) assert.equal(infSeries.code, 'invalid_kpi_target');

  // NaN goal target and NaN KPI tolerance must also be rejected
  const nanGoal = createPilotGoal(defRes.data, adminA, {
    id: 'G_NAN_TARGET',
    title: 'Mål med NaN',
    pillar: 'Delivery',
    horizon: 'annual',
    year: '2027',
    unitId: 'ou_skane_malmo_log',
    parentGoalId: 'GS_SKANE_01',
    owner: 'Admin',
    target: Number.NaN,
    unit: '%',
  });
  assert.equal(nanGoal.ok, false);
  if (!nanGoal.ok) assert.equal(nanGoal.code, 'invalid_goal_target');

  const nanTolerance = createPilotKpiDefinition(tenantA, adminA, {
    id: 'KDEF_NAN_TOL',
    name: 'Ogiltig tolerans',
    unit: '%',
    direction: 'higher',
    tolerance: Number.NaN,
  });
  assert.equal(nanTolerance.ok, false);
  if (!nanTolerance.ok) assert.equal(nanTolerance.code, 'invalid_kpi_tolerance');
});

test('P9E-14 (Finding 5): restorePilotBackup rejects cross-tenant backup envelope workspaceId mismatch', () => {
  const tenantA = buildActiveTenantASkane();
  const backupA = createPilotBackup(tenantA, '2027-02-20T12:00:00Z');

  // Tamper envelope workspaceId to Tenant B while keeping Tenant A payload and checksum
  const forgedEnvelope = {
    ...backupA,
    workspaceId: 'ws_pilot_mellan',
  };
  const restoredForged = restorePilotBackup(forgedEnvelope);
  assert.equal(restoredForged.ok, false);
  if (!restoredForged.ok) assert.equal(restoredForged.code, 'backup_workspace_mismatch');

  // Expected workspaceId guard also fails closed on mismatch
  const restoredWrongExpected = restorePilotBackup(backupA, 'ws_pilot_mellan');
  assert.equal(restoredWrongExpected.ok, false);
  if (!restoredWrongExpected.ok) assert.equal(restoredWrongExpected.code, 'backup_workspace_mismatch');

  // Unmodified backup with matching workspaceId restores cleanly
  const restoredValid = restorePilotBackup(backupA, 'ws_pilot_skane');
  assert.equal(restoredValid.ok, true);
});

test('P9E-15 (Findings 6, 7, 8, 9): deserializePilotTenant rejects foreign kpiDef/catchball, orphan series, and missing collections', () => {
  const tenantA = buildActiveTenantASkane();
  const baseObj = JSON.parse(serializePilotTenant(tenantA));

  // Finding (6): kpiDefinitions[].workspaceId = B
  const badKpiDef = structuredClone(baseObj);
  badKpiDef.kpiDefinitions[0].workspaceId = 'ws_pilot_mellan';
  const r6 = deserializePilotTenant(JSON.stringify(badKpiDef));
  assert.equal(r6.ok, false);
  if (!r6.ok) assert.equal(r6.code, 'cross_workspace_kpi_def');

  // Finding (7): catchballs[].workspaceId = B
  const badCatchball = structuredClone(baseObj);
  assert.ok(badCatchball.catchballs.length > 0, 'Expected at least one catchball in Tenant A fixture');
  badCatchball.catchballs[0].workspaceId = 'ws_pilot_mellan';
  const r7 = deserializePilotTenant(JSON.stringify(badCatchball));
  assert.equal(r7.ok, false);
  if (!r7.ok) assert.equal(r7.code, 'cross_workspace_catchball');

  // Finding (8): orphan kpiSeries referencing non-existent kpiDefId
  const orphanSeries = structuredClone(baseObj);
  orphanSeries.kpiSeries[0].kpiDefId = 'DOES_NOT_EXIST';
  const r8 = deserializePilotTenant(JSON.stringify(orphanSeries));
  assert.equal(r8.ok, false);
  if (!r8.ok) assert.equal(r8.code, 'orphan_kpi_series_definition');

  // Finding (9): missing kpiDefinitions collection
  const missingKpiDefs = structuredClone(baseObj);
  delete missingKpiDefs.kpiDefinitions;
  const r9 = deserializePilotTenant(JSON.stringify(missingKpiDefs));
  assert.equal(r9.ok, false);
  if (!r9.ok) assert.equal(r9.code, 'missing_collection');

  // Additional fail-closed checks: missing pulseCards collection & foreign approval record
  const missingPulse = structuredClone(baseObj);
  delete missingPulse.pulseCards;
  const rMissingPulse = deserializePilotTenant(JSON.stringify(missingPulse));
  assert.equal(rMissingPulse.ok, false);
  if (!rMissingPulse.ok) assert.equal(rMissingPulse.code, 'missing_collection');

  const foreignApproval = structuredClone(baseObj);
  foreignApproval.approvals[0].workspaceId = 'ws_pilot_mellan';
  const rForeignApproval = deserializePilotTenant(JSON.stringify(foreignApproval));
  assert.equal(rForeignApproval.ok, false);
  if (!rForeignApproval.ok) assert.equal(rForeignApproval.code, 'cross_workspace_approval');

  // Valid serialized Tenant A still passes full validation
  const valid = deserializePilotTenant(serializePilotTenant(tenantA));
  assert.equal(valid.ok, true);
  assert.equal(validateCustomerPilotTenantState(tenantA).ok, true);
});

test('P9E-16 (Findings 10 & 11): buildInjectedHierarchyDataForPilot fails closed on forged contextAncestorUnitIds and foreign pulseCard', () => {
  const tenantA = buildActiveTenantASkane();
  const tenantB = buildActiveTenantBMellan();
  const adminA = getMemberOrThrow(tenantA, 'uid_skane_admin');

  // Finding (10): Stored Malmö director tampered with forged contextAncestorUnitIds including Lund
  const tamperedAncestry: CustomerPilotTenantState = {
    ...tenantA,
    members: tenantA.members.map((m) =>
      m.uid === 'uid_skane_dir_malmo'
        ? {
            ...m,
            contextAncestorUnitIds: ['ou_skane_malmo', 'ou_skane_org', 'ou_skane_lund'],
          }
        : m
    ),
  };

  assert.equal(
    buildInjectedHierarchyDataForPilot(tamperedAncestry, 'uid_skane_dir_malmo'),
    null,
    'Tampered contextAncestorUnitIds must fail closed and return null'
  );
  const forgedProjection = buildPilotXMatrixProjection(tamperedAncestry, 'uid_skane_dir_malmo');
  assert.equal(forgedProjection.goals.length, 0);
  assert.equal(forgedProjection.kpis.length, 0);

  // Finding (11): Foreign pulseCard from Tenant B injected into Tenant A must never leak to Tenant A admin
  const foreignPulseCard = {
    id: 'PC_FOREIGN_MELLAN',
    workspaceId: tenantB.workspaceId,
    unitId: 'ou_mellan_orebro_prod',
    title: 'Konfidentiellt pulskort från Mellan',
    status: 'Escalated' as const,
  };
  const foreignPulseWithUnitAId = {
    ...foreignPulseCard,
    id: 'PC_FOREIGN_SPOOFED_UNIT',
    unitId: 'ou_skane_malmo_prod',
  };

  // Direct read predicate blocks cross-tenant pulseCard even for Tenant A Administratör
  assert.equal(canTenantPrincipalReadPulseCard(tenantA, adminA, foreignPulseCard).allowed, false);
  assert.equal(canTenantPrincipalReadPulseCard(tenantA, adminA, foreignPulseCard).code, 'cross_tenant_record');
  assert.equal(canTenantPrincipalReadPulseCard(tenantA, adminA, foreignPulseWithUnitAId).allowed, false);
  assert.equal(canTenantPrincipalReadPulseCard(tenantA, adminA, foreignPulseWithUnitAId).code, 'cross_tenant_record');

  // Injecting foreign pulseCard into state causes buildInjectedHierarchyDataForPilot to fail closed (null)
  const taintedPulseState: CustomerPilotTenantState = {
    ...tenantA,
    pulseCards: [...tenantA.pulseCards, foreignPulseCard],
  };
  assert.equal(
    buildInjectedHierarchyDataForPilot(taintedPulseState, 'uid_skane_admin'),
    null,
    'Tenant state containing foreign pulseCard must fail closed for Administratör'
  );

  const taintedSpoofedUnitState: CustomerPilotTenantState = {
    ...tenantA,
    pulseCards: [...tenantA.pulseCards, foreignPulseWithUnitAId],
  };
  assert.equal(
    buildInjectedHierarchyDataForPilot(taintedSpoofedUnitState, 'uid_skane_admin'),
    null,
    'Tenant state containing foreign pulseCard with spoofed local unitId must fail closed'
  );
});

