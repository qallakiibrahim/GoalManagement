// Isolated Synthetic Sandbox Adapter for Option A KPI Annual Series.
// ZERO imports of src/lib/firebase.ts, firebase-applet-config.json, or any Firebase SDK.
//
// IMPORTANT HONESTY NOTE:
// This adapter backs the isolated dev-only preview and unit/DOM tests via browser `localStorage`
// or in-memory storage (`IsolatedKpiAnnualSeriesStore`). It is NOT a live Firebase/Firestore backend
// and NEVER writes to live Firebase or Nordic Operations.

import type {
  AppRoute,
  GoalApproval,
  KpiMetric,
  SafeQmsRole,
  StrategicGoal,
  StrategyPlan,
  WorkspaceActivity,
  WorkspaceDoc,
  WorkspaceMember,
} from '../types/safeqms';
import type {
  KpiAnnualSeriesCapability,
  ToastMessage,
  WorkspaceContextValue,
} from '../context/WorkspaceDataContext';
import {
  authorizeKpiSeriesAccess,
  authorizeWorkspaceRead,
  buildAllowedUnitScopeOptions,
  canPrincipalReadGoal,
  canPrincipalReadKpi,
  findNextUnmeasuredMonthIndex,
  ISOLATED_KPI_SERIES_WORKSPACE_PREFIX,
  IsolatedKpiAnnualSeriesStore,
  projectKpisForSelectedYear,
  type KpiAnnualSeriesAuthContext,
  type KpiSeriesStorageBackend,
} from './kpiAnnualSeries';
import { PACKAGE_PRESETS } from './moduleConfig';
import { computeKpiStatus, type ParsedCsvRecord } from './syncEngine';

export const SYNTH_KPI_SERIES_WORKSPACE_ID = `${ISOLATED_KPI_SERIES_WORKSPACE_PREFIX}sandbox-01`;
export const SYNTH_KPI_SERIES_SANDBOX_LABEL =
  'ISOLATED DEV TEST SANDBOX · Local Test Adapter (NOT Firestore Backend · No Live Firebase)';

export interface SyntheticSandboxFixture {
  workspace: WorkspaceDoc;
  members: WorkspaceMember[];
  plans: StrategyPlan[];
  goals: StrategicGoal[];
  legacyKpis: KpiMetric[];
  approvals: GoalApproval[];
}

/**
 * Creates a clearly marked synthetic isolated workspace (NOT Nordic Operations) with:
 * - Two sites with IDENTICAL department display labels ("Department: Production") but distinct stable unitIds:
 *   - Site Alpha Production (`unit-site-alpha-prod`) -> `K-SYN-PROD`
 *   - Site Beta Production (`unit-site-beta-prod`) -> `K-SYN-BETA-PROD`
 * - Site Alpha Maintenance (`unit-site-alpha-maint`) -> `K-SYN-MAINT`
 * - Shared multi-scope KPI (`K-SYN-SHARED`, `isSharedAcrossScopes: true`) linked to both Production and Maintenance
 * - Revoked member (`uid-synth-revoked`, `revoked: true`) for negative access testing
 * - Preserved goal approval history & revision metadata
 */
export function createSyntheticKpiSeriesFixture(): SyntheticSandboxFixture {
  const wsId = SYNTH_KPI_SERIES_WORKSPACE_ID;
  const ownerUid = 'uid-synth-admin';
  const memberUids = [
    'uid-synth-admin',
    'uid-synth-prod-dir',
    'uid-synth-beta-prod-dir',
    'uid-synth-maint-dir',
    'uid-synth-auditor',
    'uid-synth-basic',
    'uid-synth-revoked',
  ];

  const base = { workspaceId: wsId, ownerUid, memberUids };

  const workspace: WorkspaceDoc = {
    id: wsId,
    name: 'Synthetic KPI Series Test Workspace (Isolated)',
    ownerUid,
    memberUids,
    scope: 'Organization',
    year: '2027',
    isoCatalogSource: 'Synthetic ISO Fixture',
    isoStandards: [],
    packageTier: 'enterprise',
    enabledModules: PACKAGE_PRESETS.enterprise,
  };

  const members: WorkspaceMember[] = [
    {
      ...base,
      uid: 'uid-synth-admin',
      displayName: 'Test Admin',
      safeqmsRole: 'Administratör',
      assignedSite: 'Site: Alpha',
      assignedDepartment: 'Department: Production',
      assignedUnitIds: ['unit-site-alpha-prod', 'unit-site-beta-prod', 'unit-site-alpha-maint'],
      revoked: false,
    },
    {
      ...base,
      uid: 'uid-synth-prod-dir',
      displayName: 'Site Alpha Prod Director',
      safeqmsRole: 'Department director',
      assignedSite: 'Site: Alpha',
      assignedDepartment: 'Department: Production',
      assignedUnitIds: ['unit-site-alpha-prod'],
      revoked: false,
    },
    {
      ...base,
      uid: 'uid-synth-beta-prod-dir',
      displayName: 'Site Beta Prod Director',
      safeqmsRole: 'Department director',
      assignedSite: 'Site: Beta',
      assignedDepartment: 'Department: Production',
      assignedUnitIds: ['unit-site-beta-prod'],
      revoked: false,
    },
    {
      ...base,
      uid: 'uid-synth-maint-dir',
      displayName: 'Site Alpha Maint Director',
      safeqmsRole: 'Department director',
      assignedSite: 'Site: Alpha',
      assignedDepartment: 'Department: Maintenance',
      assignedUnitIds: ['unit-site-alpha-maint'],
      revoked: false,
    },
    {
      ...base,
      uid: 'uid-synth-auditor',
      displayName: 'Test Auditor',
      safeqmsRole: 'Auditor',
      assignedSite: 'Site: Alpha',
      assignedDepartment: 'Department: Production',
      assignedUnitIds: ['unit-site-alpha-prod'],
      revoked: false,
    },
    {
      ...base,
      uid: 'uid-synth-basic',
      displayName: 'Test Basic User',
      safeqmsRole: 'Basic user',
      assignedSite: 'Site: Alpha',
      assignedDepartment: 'Department: Production',
      assignedUnitIds: ['unit-site-alpha-prod'],
      revoked: false,
    },
    {
      ...base,
      uid: 'uid-synth-revoked',
      displayName: 'Revoked Admin (Denied)',
      safeqmsRole: 'Administratör',
      assignedSite: 'Site: Alpha',
      assignedDepartment: 'Department: Production',
      assignedUnitIds: ['unit-site-alpha-prod'],
      revoked: true,
    },
  ];

  const plans: StrategyPlan[] = [
    {
      ...base,
      id: 'PL-SYN-2027',
      scope: 'Organization',
      period: '2027',
      name: 'Synthetic Strategy Plan 2027',
      status: 'Approved',
      revision: 1,
      owner: 'Test Admin',
    },
  ];

  const goals: StrategicGoal[] = [
    {
      ...base,
      id: 'G-SYN-PROD',
      title: 'Reduce production defects — Site Alpha (Isolated Test)',
      level: 'Department: Production',
      unitId: 'unit-site-alpha-prod',
      parent: '',
      owner: 'Site Alpha Prod Director',
      year: '2027',
      kpi: 'K-SYN-PROD',
      baseline: 18,
      target: 10,
      unit: 'st',
      status: 'Active',
      approval: 'Approved',
      performance: 'Not measured',
      revision: 2,
      approvedSnapshot: {
        revision: 2,
        approvedAt: '2027-01-15T10:00:00.000Z',
        approvedBy: 'Test Admin',
        title: 'Reduce production defects — Site Alpha (Isolated Test)',
        target: 10,
        unit: 'st',
        ownerName: 'Site Alpha Prod Director',
      },
      approvedHistory: [
        {
          revision: 1,
          approvedAt: '2027-01-05T10:00:00.000Z',
          approvedBy: 'Test Admin',
          title: 'Reduce production defects — Site Alpha (Isolated Test)',
          target: 12,
          unit: 'st',
          ownerName: 'Site Alpha Prod Director',
        },
      ],
    },
    {
      ...base,
      id: 'G-SYN-BETA-PROD',
      title: 'Reduce production defects — Site Beta (Same Dept Name, Different Unit ID)',
      level: 'Department: Production',
      unitId: 'unit-site-beta-prod',
      parent: '',
      owner: 'Site Beta Prod Director',
      year: '2027',
      kpi: 'K-SYN-BETA-PROD',
      baseline: 25,
      target: 15,
      unit: 'st',
      status: 'Active',
      approval: 'Approved',
      performance: 'Not measured',
      revision: 1,
    },
    {
      ...base,
      id: 'G-SYN-MAINT',
      title: 'Maintain equipment availability — Site Alpha (Isolated Test)',
      level: 'Department: Maintenance',
      unitId: 'unit-site-alpha-maint',
      parent: '',
      owner: 'Site Alpha Maint Director',
      year: '2027',
      kpi: 'K-SYN-MAINT',
      baseline: 90,
      target: 96,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      performance: 'Not measured',
      revision: 1,
    },
    {
      ...base,
      id: 'G-SYN-SHARED-P',
      title: 'Plant energy intensity — Production share',
      level: 'Department: Production',
      unitId: 'unit-site-alpha-prod',
      parent: '',
      owner: 'Site Alpha Prod Director',
      year: '2027',
      kpi: 'K-SYN-SHARED',
      baseline: 100,
      target: 85,
      unit: 'kWh',
      status: 'Active',
      approval: 'Approved',
      performance: 'Not measured',
      revision: 1,
    },
    {
      ...base,
      id: 'G-SYN-SHARED-M',
      title: 'Plant energy intensity — Maintenance share',
      level: 'Department: Maintenance',
      unitId: 'unit-site-alpha-maint',
      parent: '',
      owner: 'Site Alpha Maint Director',
      year: '2027',
      kpi: 'K-SYN-SHARED',
      baseline: 100,
      target: 85,
      unit: 'kWh',
      status: 'Active',
      approval: 'Approved',
      performance: 'Not measured',
      revision: 1,
    },
  ];

  // Legacy undated KPIs (no `year` field!) — MUST remain bit-for-bit untouched across all operations.
  const legacyKpis: KpiMetric[] = [
    {
      ...base,
      id: 'K-SYN-PROD',
      name: 'Production Defect Count (Site Alpha)',
      unit: 'st',
      direction: 'lower',
      tolerance: 2,
      values: [14, 13, 12, null, null, null, null, null, null, null, null, null],
      targets: Array(12).fill(10),
      source: 'Legacy undated baseline',
      sourceUpdated: '',
      ownerUnitId: 'unit-site-alpha-prod',
      isSharedAcrossScopes: false,
    },
    {
      ...base,
      id: 'K-SYN-BETA-PROD',
      name: 'Production Defect Count (Site Beta)',
      unit: 'st',
      direction: 'lower',
      tolerance: 2,
      values: [22, 20, null, null, null, null, null, null, null, null, null, null],
      targets: Array(12).fill(15),
      source: 'Legacy undated baseline (Site Beta)',
      sourceUpdated: '',
      ownerUnitId: 'unit-site-beta-prod',
      isSharedAcrossScopes: false,
    },
    {
      ...base,
      id: 'K-SYN-MAINT',
      name: 'Equipment Availability (Site Alpha)',
      unit: '%',
      direction: 'higher',
      tolerance: 1,
      values: [94, 95, null, null, null, null, null, null, null, null, null, null],
      targets: Array(12).fill(96),
      source: 'Legacy undated baseline',
      sourceUpdated: '',
      ownerUnitId: 'unit-site-alpha-maint',
      isSharedAcrossScopes: false,
    },
    {
      ...base,
      id: 'K-SYN-SHARED',
      name: 'Plant Shared Energy Index',
      unit: 'kWh',
      direction: 'lower',
      tolerance: 5,
      values: [92, 91, null, null, null, null, null, null, null, null, null, null],
      targets: Array(12).fill(85),
      source: 'Legacy undated shared meter',
      sourceUpdated: '',
      isSharedAcrossScopes: true,
    },
  ];

  const approvals: GoalApproval[] = [
    {
      ...base,
      id: 'APP-SYN-001',
      goal: 'G-SYN-PROD',
      requester: 'Site Alpha Prod Director',
      approver: 'Test Admin',
      approvedBy: 'Test Admin',
      status: 'Approved',
      date: '2027-01-15',
      revision: 2,
    },
  ];

  return { workspace, members, plans, goals, legacyKpis, approvals };
}

export interface BuildSandboxContextParams {
  fixture: SyntheticSandboxFixture;
  store: IsolatedKpiAnnualSeriesStore;
  auth: KpiAnnualSeriesAuthContext;
  year: string;
  scope?: string;
  route?: AppRoute;
  routeId?: string;
  reportingMonth?: number;
  dailyTier?: 'tier1' | 'tier2' | 'tier3';
  safetyMonth?: string;
  modal?: WorkspaceContextValue['modal'];
  toasts?: ToastMessage[];
  onYearChange?: (nextYear: string) => void;
  onScopeChange?: (nextScope: string) => void;
  onNavigate?: (route: AppRoute, id?: string) => void;
  onReportingMonthChange?: (monthIndex: number) => void;
  onDailyTierChange?: (tier: 'tier1' | 'tier2' | 'tier3') => void;
  onSafetyMonthChange?: (ym: string) => void;
  onMutated?: () => void;
  onToast?: (text: string, tone?: 'info' | 'success' | 'error') => void;
  onWorkspaceWriteAttempt?: (op: string) => void;
  showModalImpl?: WorkspaceContextValue['showModal'];
  closeModalImpl?: WorkspaceContextValue['closeModal'];
}

/**
 * Builds a complete, live-Firebase-free WorkspaceContextValue backed by IsolatedKpiAnnualSeriesStore.
 * - `setYear` ONLY changes local view year and NEVER writes to workspace or legacy KPI documents.
 * - All KPI mutations (`recordKpiActual`, `updateKpiMonth`, `commitCsvImport`, `confirmCopyLegacyToYear`)
 *   write ONLY to `IsolatedKpiAnnualSeriesStore` (`series/{year}`) and NEVER mutate `fixture.legacyKpis`.
 */
export function buildIsolatedKpiSeriesContext(params: BuildSandboxContextParams): WorkspaceContextValue {
  const {
    fixture,
    store,
    auth,
    year,
    scope = 'Organization',
    route = 'kpis',
    routeId = '',
    reportingMonth = 0,
    dailyTier = 'tier1',
    safetyMonth = `${year}-01`,
    modal = { isOpen: false, type: 'alert', title: '', message: '' },
    toasts = [],
    onYearChange,
    onScopeChange,
    onNavigate,
    onReportingMonthChange,
    onDailyTierChange,
    onSafetyMonthChange,
    onMutated,
    onToast,
    showModalImpl,
    closeModalImpl,
  } = params;

  const flagOn = store.isEnabled();
  const wsReadAuth = authorizeWorkspaceRead({ auth, workspace: fixture.workspace });
  const accessDeniedReason = wsReadAuth.ok ? null : wsReadAuth.message;

  const scopeBuild = buildAllowedUnitScopeOptions({
    auth,
    workspace: fixture.workspace,
    members: fixture.members,
    goals: fixture.goals,
    kpis: fixture.legacyKpis,
  });
  const allowedScopes = scopeBuild.options;
  const effectiveScope =
    allowedScopes.length === 0
      ? ''
      : allowedScopes.some((s) => s.value === scope)
        ? scope
        : allowedScopes[0].value;

  const readableGoals = wsReadAuth.ok
    ? fixture.goals.filter((g) => canPrincipalReadGoal({ auth, workspace: fixture.workspace, goal: g }))
    : [];
  const readableLegacyKpis = wsReadAuth.ok
    ? fixture.legacyKpis.filter((k) =>
        canPrincipalReadKpi({ auth, workspace: fixture.workspace, kpi: k, goals: fixture.goals })
      )
    : [];
  const readableApprovals = wsReadAuth.ok ? fixture.approvals : [];
  const readablePlans = wsReadAuth.ok ? fixture.plans : [];

  const visibleSeries = wsReadAuth.ok ? store.listAllVisibleSeries(auth, fixture.workspace) : [];
  const projectedKpis = wsReadAuth.ok
    ? projectKpisForSelectedYear({
        legacyKpis: readableLegacyKpis,
        selectedYear: year,
        goals: fixture.goals,
        enabled: flagOn,
        allSeries: visibleSeries,
      })
    : [];

  const isRevoked = auth.member?.revoked === true || !wsReadAuth.ok;
  const realRole: SafeQmsRole = isRevoked ? 'Basic user' : auth.member?.safeqmsRole || 'Basic user';
  const effectiveUiRole: SafeQmsRole = isRevoked ? 'Basic user' : auth.uiPreviewRole || realRole;

  const toast = (text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    onToast?.(text, tone);
  };

  const activities: WorkspaceActivity[] = [];

  const capability: KpiAnnualSeriesCapability = {
    enabled: flagOn,
    isolatedSandboxLabel: flagOn ? SYNTH_KPI_SERIES_SANDBOX_LABEL : null,
    allowedScopes,
    accessDeniedReason,
    canWriteKpi: (kpiId: string) => {
      const legacyKpi = fixture.legacyKpis.find((k) => k.id === kpiId) || null;
      const res = authorizeKpiSeriesAccess({
        action: 'write',
        auth,
        workspace: fixture.workspace,
        kpi: legacyKpi,
        goals: fixture.goals,
        requestedWorkspaceId: fixture.workspace.id,
      });
      if (!res.ok) {
        return {
          allowed: false,
          reason: res.message,
          isSharedAcrossScopes:
            res.errorCode === 'shared_kpi_restricted' || res.errorCode === 'ambiguous_scope_metadata',
        };
      }
      return {
        allowed: true,
        isSharedAcrossScopes: res.scopeInfo.isSharedAcrossScopes,
      };
    },
    previewLegacyCopyToYear: (kpiId: string, targetYear: string) => {
      const legacyKpi = fixture.legacyKpis.find((k) => k.id === kpiId) || null;
      return store.previewLegacyCopyToYear({
        auth,
        workspace: fixture.workspace,
        legacyKpi,
        goals: fixture.goals,
        targetYear,
      });
    },
    confirmCopyLegacyToYear: async (kpiId: string, targetYear: string) => {
      const legacyKpi = fixture.legacyKpis.find((k) => k.id === kpiId) || null;
      const res = store.confirmCopyLegacyToYear({
        auth,
        workspace: fixture.workspace,
        legacyKpi,
        goals: fixture.goals,
        targetYear,
        confirmed: true,
      });
      if (res.ok) {
        toast(`Verified copy created for ${kpiId} (${targetYear})`, 'success');
        onMutated?.();
      } else {
        toast(res.message || 'Copy denied', 'error');
      }
      return res;
    },
  };

  const noop = () => {};
  const noopAsync = async () => {};
  const noopNullAsync = async () => null;
  const noopFalseAsync = async () => false;

  const updateKpiMonth: WorkspaceContextValue['updateKpiMonth'] = async (
    kpiId,
    monthIndex,
    actual,
    target
  ) => {
    const legacyKpi = fixture.legacyKpis.find((k) => k.id === kpiId) || null;
    if (!legacyKpi) return;
    const res = store.upsertMonth({
      auth,
      workspace: fixture.workspace,
      kpi: legacyKpi,
      goals: fixture.goals,
      year,
      monthIndex,
      actual,
      target,
      updateActual: true,
      updateTarget: true,
    });
    if (!res.ok) {
      toast(res.message || 'Could not save KPI month', 'error');
      return;
    }
    toast(`${kpiId} (${year}) updated`, 'success');
    onMutated?.();
  };

  const recordKpiActual: WorkspaceContextValue['recordKpiActual'] = async (kpiId) => {
    const projected = projectedKpis.find((k) => k.id === kpiId);
    const legacyKpi = fixture.legacyKpis.find((k) => k.id === kpiId) || null;
    if (!projected || !legacyKpi) return;
    const nextIdx = findNextUnmeasuredMonthIndex(projected.values);
    if (nextIdx < 0) {
      toast('All 12 months have been entered', 'info');
      return;
    }
    const val = showModalImpl
      ? await showModalImpl({
          type: 'prompt',
          title: 'Record KPI Actual',
          message: `Enter month ${nextIdx + 1} (${year}) actual (${projected.unit}):`,
          defaultValue: '',
          required: true,
          isNumber: true,
        })
      : null;
    if (val === null || val === undefined) return;
    const parsedVal = Number(String(val).trim().replace(',', '.'));
    if (String(val).trim() === '' || !Number.isFinite(parsedVal)) {
      toast('Enter a valid number', 'error');
      return;
    }
    const res = store.upsertMonth({
      auth,
      workspace: fixture.workspace,
      kpi: legacyKpi,
      goals: fixture.goals,
      year,
      monthIndex: nextIdx,
      actual: parsedVal,
      updateActual: true,
      updateTarget: false,
    });
    if (!res.ok) {
      toast(res.message || 'Could not save KPI actual', 'error');
      return;
    }
    toast(`${kpiId} (${year}) saved`, 'success');
    onMutated?.();
  };

  const commitCsvImport: WorkspaceContextValue['commitCsvImport'] = async (
    records: ParsedCsvRecord[]
  ) => {
    const res = store.commitCsvBatch({
      auth,
      workspace: fixture.workspace,
      kpis: fixture.legacyKpis,
      goals: fixture.goals,
      year,
      records,
    });
    if (!res.ok) {
      toast(res.message || 'CSV import blocked', 'error');
      return false;
    }
    toast(`Imported ${records.length} rows into ${year}`, 'success');
    onMutated?.();
    return true;
  };

  const mockUser = auth.uid
    ? ({
        uid: auth.uid,
        email: `${auth.uid}@sandbox.local`,
        emailVerified: auth.emailVerified,
        displayName: auth.member?.displayName || auth.uid,
      } as unknown as WorkspaceContextValue['user'])
    : null;

  return {
    kpiAnnualSeries: capability,
    reportingMonth,
    setReportingMonth: onReportingMonthChange,
    authReady: true,
    user: mockUser,
    userProfile: auth.uid
      ? {
          uid: auth.uid,
          email: `${auth.uid}@sandbox.local`,
          displayName: auth.member?.displayName || auth.uid,
          defaultWorkspaceId: fixture.workspace.id,
        }
      : null,
    loadingWorkspace: false,
    firestoreError: null,
    clearFirestoreError: noop,
    signInWithGoogle: noopAsync,
    signOutUser: noopAsync,
    workspaces: [fixture.workspace],
    activeWorkspace: fixture.workspace,
    enabledModules: PACKAGE_PRESETS.enterprise,
    packageTier: 'enterprise',
    isModuleEnabled: () => true,
    updateWorkspaceModules: noopAsync,
    applyPackageTier: noopAsync,
    switchWorkspace: noopAsync,
    createWorkspace: noopAsync,
    createBlankWorkspace: noopNullAsync,
    createWorkspaceFromWizard: noopNullAsync,
    seedOrResetWorkspace: noopAsync,
    retryWorkspaceSetup: noopAsync,
    theme: 'light',
    toggleTheme: noop,
    uiMode: 'full',
    setUiMode: noop,
    quickCreateOpen: false,
    openQuickCreate: noop,
    closeQuickCreate: noop,
    route,
    routeId,
    routeGroup: 'performance',
    navigate: (nextRoute, nextId) => onNavigate?.(nextRoute, nextId),
    scope: effectiveScope,
    year,
    setScope: async (nextScope) => {
      if (allowedScopes.some((opt) => opt.value === nextScope)) {
        onScopeChange?.(nextScope);
      }
    },
    setYear: async (nextYear) => {
      // View selection ONLY — zero workspace writes!
      onYearChange?.(nextYear);
    },
    actualRole: realRole,
    activeRole: effectiveUiRole,
    isActualAdmin: !isRevoked && realRole === 'Administratör',
    setPreviewRole: noop,
    myFocusOwner: '',
    setMyFocusOwner: noop,
    members: wsReadAuth.ok ? fixture.members : [],
    plans: readablePlans,
    goals: readableGoals.map((g) => {
      const k = projectedKpis.find((x) => x.id === g.kpi);
      if (!k || k.annualSeriesMode === 'empty_new_year' || !flagOn) return g;
      return { ...g, performance: computeKpiStatus(k).label };
    }),
    kpis: projectedKpis,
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
    approvals: readableApprovals,
    activities,
    isoStandards: [],
    isoCatalogSource: fixture.workspace.isoCatalogSource || '',
    domainSnapshot: {
      scope: effectiveScope,
      year,
      activeRole: effectiveUiRole,
      goals: readableGoals,
      kpis: projectedKpis,
      initiatives: [],
      projects: [],
      tasks: [],
      relations: [],
      kpiOwners: [],
      blockers: [],
      reviews: [],
      catchballs: [],
      approvals: readableApprovals,
      isoStandards: [],
      isoCatalogSource: fixture.workspace.isoCatalogSource || '',
      activities,
    },
    dailyTier,
    setDailyTier: (nextTier) => onDailyTierChange?.(nextTier),
    safetyMonth,
    setSafetyMonth: (ym) => onSafetyMonthChange?.(ym),
    toasts,
    toast,
    modal,
    showModal: showModalImpl ?? (async () => null),
    closeModal: closeModalImpl ?? noop,
    saveGoal: noopNullAsync,
    submitGoal: noopAsync,
    decideApproval: noopAsync,
    revisePlan: noopAsync,
    recordKpiActual,
    updateKpiMonth,
    createKpi: noopNullAsync,
    commitCsvImport,
    cycleMatrixRelation: noopAsync,
    setMatrixRelationStrength: noopAsync,
    editMatrixNote: noopAsync,
    cycleKpiOwner: noopAsync,
    setKpiOwnerStrength: noopAsync,
    editKpiOwnerNote: noopAsync,
    createInitiative: noopNullAsync,
    updateInitiativeFocus: noopAsync,
    createProjectA3: noopNullAsync,
    saveProjectA3: noopAsync,
    addProjectTask: noopAsync,
    toggleTaskStatus: noopFalseAsync,
    createPulseCard: noopAsync,
    savePulseCardDetails: noopAsync,
    movePulseCardStatus: noopAsync,
    togglePulseCardDone: noopAsync,
    escalatePulseCard: noopAsync,
    delegatePulseCard: noopAsync,
    addPulseCardComment: noopAsync,
    toggleSafetyDay: noopAsync,
    escalateBlocker: noopAsync,
    resolveBlocker: noopAsync,
    reopenBlocker: noopAsync,
    convertToPdcaDecision: noopNullAsync,
    createReview: noopNullAsync,
    toggleDecision: noopAsync,
    addDecision: noopAsync,
    prepareManagementReview: noopNullAsync,
    createCatchball: noopNullAsync,
    commentCatchball: noopAsync,
    sendCatchball: noopAsync,
    counterCatchball: noopAsync,
    alignCatchball: noopAsync,
    requestChangesCatchball: noopAsync,
    submitCatchballForApproval: noopAsync,
    decideCatchballApproval: noopAsync,
    markActivityRead: noopAsync,
    importIsoCatalog: noopAsync,
    restoreDemoIso: noopAsync,
    addTeamMember: noopAsync,
    updateTeamMember: noopAsync,
    removeTeamMember: noopAsync,
  };
}

export function createIsolatedSandboxStore(storage?: KpiSeriesStorageBackend, flagEnabled = true) {
  return new IsolatedKpiAnnualSeriesStore({
    workspaceId: SYNTH_KPI_SERIES_WORKSPACE_ID,
    flagEnabled,
    storage,
  });
}
