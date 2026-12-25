// Isolated Synthetic Sandbox Adapter for Option A KPI Annual Series.
// Zero imports of src/lib/firebase.ts or firebase-applet-config.json.
// Used exclusively for clearly marked isolated synthetic workspaces (`synth-kpi-series-*`)
// and browser-flow / reload verification without ever writing to live Firebase or Nordic Operations.

import type { User } from 'firebase/auth';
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
  WorkspaceContextValue,
} from '../context/WorkspaceDataContext';
import {
  authorizeKpiSeriesAccess,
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
export const SYNTH_KPI_SERIES_SANDBOX_LABEL = 'ISOLATED TEST SANDBOX · Option A Annual Series (No Live Firebase)';

export interface SyntheticSandboxFixture {
  workspace: WorkspaceDoc;
  members: Array<WorkspaceMember & { revoked?: boolean }>;
  plans: StrategyPlan[];
  goals: StrategicGoal[];
  legacyKpis: KpiMetric[];
  approvals: GoalApproval[];
}

/**
 * Creates a clearly marked synthetic isolated workspace (NOT Nordic Operations) with:
 * - Single-scope Production KPI (`K-SYN-PROD`) with untouched undated legacy values
 * - Single-scope Maintenance KPI (`K-SYN-MAINT`) with untouched undated legacy values
 * - Shared multi-scope KPI (`K-SYN-SHARED`) linked to both Production and Maintenance goals
 * - Preserved goal approval history & revision metadata
 */
export function createSyntheticKpiSeriesFixture(): SyntheticSandboxFixture {
  const wsId = SYNTH_KPI_SERIES_WORKSPACE_ID;
  const ownerUid = 'uid-synth-admin';
  const memberUids = [
    'uid-synth-admin',
    'uid-synth-prod-dir',
    'uid-synth-maint-dir',
    'uid-synth-auditor',
    'uid-synth-basic',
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

  const members: Array<WorkspaceMember & { revoked?: boolean }> = [
    {
      ...base,
      uid: 'uid-synth-admin',
      displayName: 'Test Admin',
      safeqmsRole: 'Administratör',
      assignedSite: 'Site: Alpha',
      assignedDepartment: 'Department: Production',
    },
    {
      ...base,
      uid: 'uid-synth-prod-dir',
      displayName: 'Test Prod Director',
      safeqmsRole: 'Department director',
      assignedSite: 'Site: Alpha',
      assignedDepartment: 'Department: Production',
    },
    {
      ...base,
      uid: 'uid-synth-maint-dir',
      displayName: 'Test Maint Director',
      safeqmsRole: 'Department director',
      assignedSite: 'Site: Alpha',
      assignedDepartment: 'Department: Maintenance',
    },
    {
      ...base,
      uid: 'uid-synth-auditor',
      displayName: 'Test Auditor',
      safeqmsRole: 'Auditor',
      assignedSite: 'Site: Alpha',
      assignedDepartment: 'Department: Production',
    },
    {
      ...base,
      uid: 'uid-synth-basic',
      displayName: 'Test Basic User',
      safeqmsRole: 'Basic user',
      assignedSite: 'Site: Alpha',
      assignedDepartment: 'Department: Production',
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
      title: 'Reduce production defects (Isolated Test)',
      level: 'Department: Production',
      parent: '',
      owner: 'Test Prod Director',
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
        title: 'Reduce production defects (Isolated Test)',
        target: 10,
        unit: 'st',
        ownerName: 'Test Prod Director',
      },
      approvedHistory: [
        {
          revision: 1,
          approvedAt: '2027-01-05T10:00:00.000Z',
          approvedBy: 'Test Admin',
          title: 'Reduce production defects (Isolated Test)',
          target: 12,
          unit: 'st',
          ownerName: 'Test Prod Director',
        },
      ],
    },
    {
      ...base,
      id: 'G-SYN-MAINT',
      title: 'Maintain equipment availability (Isolated Test)',
      level: 'Department: Maintenance',
      parent: '',
      owner: 'Test Maint Director',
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
      parent: '',
      owner: 'Test Prod Director',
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
      parent: '',
      owner: 'Test Maint Director',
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
      name: 'Production Defect Count',
      unit: 'st',
      direction: 'lower',
      tolerance: 2,
      values: [14, 13, 12, null, null, null, null, null, null, null, null, null],
      targets: Array(12).fill(10),
      source: 'Legacy undated baseline',
      sourceUpdated: '',
    },
    {
      ...base,
      id: 'K-SYN-MAINT',
      name: 'Equipment Availability',
      unit: '%',
      direction: 'higher',
      tolerance: 1,
      values: [94, 95, null, null, null, null, null, null, null, null, null, null],
      targets: Array(12).fill(96),
      source: 'Legacy undated baseline',
      sourceUpdated: '',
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
    },
  ];

  const approvals: GoalApproval[] = [
    {
      ...base,
      id: 'APP-SYN-001',
      goal: 'G-SYN-PROD',
      requester: 'Test Prod Director',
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
  onYearChange?: (nextYear: string) => void;
  onScopeChange?: (nextScope: string) => void;
  onNavigate?: (route: AppRoute, id?: string) => void;
  onMutated?: () => void;
  onToast?: (text: string, tone?: 'info' | 'success' | 'error') => void;
  onWorkspaceWriteAttempt?: (op: string) => void;
  showModalImpl?: WorkspaceContextValue['showModal'];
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
    onYearChange,
    onScopeChange,
    onNavigate,
    onMutated,
    onToast,
    showModalImpl,
  } = params;

  const flagOn = store.isEnabled();
  const visibleSeries = store.listAllVisibleSeries(auth, fixture.workspace);
  const projectedKpis = projectKpisForSelectedYear({
    legacyKpis: fixture.legacyKpis,
    selectedYear: year,
    goals: fixture.goals,
    enabled: flagOn,
    allSeries: visibleSeries,
  });

  const realRole: SafeQmsRole = auth.member?.safeqmsRole || 'Basic user';
  const effectiveUiRole: SafeQmsRole = auth.uiPreviewRole || realRole;

  const toast = (text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    onToast?.(text, tone);
  };

  const activities: WorkspaceActivity[] = [];

  const capability: KpiAnnualSeriesCapability = {
    enabled: flagOn,
    isolatedSandboxLabel: flagOn ? SYNTH_KPI_SERIES_SANDBOX_LABEL : null,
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
          isSharedAcrossScopes: res.errorCode === 'shared_kpi_restricted',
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
      } as unknown as User)
    : null;

  return {
    kpiAnnualSeries: capability,
    reportingMonth,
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
    scope,
    year,
    setScope: async (nextScope) => {
      onScopeChange?.(nextScope);
    },
    setYear: async (nextYear) => {
      // View selection ONLY — zero workspace writes!
      onYearChange?.(nextYear);
    },
    actualRole: realRole,
    activeRole: effectiveUiRole,
    isActualAdmin: realRole === 'Administratör',
    setPreviewRole: noop,
    myFocusOwner: '',
    setMyFocusOwner: noop,
    members: fixture.members,
    plans: fixture.plans,
    goals: fixture.goals.map((g) => {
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
    approvals: fixture.approvals,
    activities,
    isoStandards: [],
    isoCatalogSource: fixture.workspace.isoCatalogSource || '',
    domainSnapshot: {
      scope,
      year,
      activeRole: effectiveUiRole,
      goals: fixture.goals,
      kpis: projectedKpis,
      initiatives: [],
      projects: [],
      tasks: [],
      relations: [],
      kpiOwners: [],
      blockers: [],
      reviews: [],
      catchballs: [],
      approvals: fixture.approvals,
      isoStandards: [],
      isoCatalogSource: fixture.workspace.isoCatalogSource || '',
      activities,
    },
    dailyTier: 'tier1',
    setDailyTier: noop,
    safetyMonth: `${year}-01`,
    setSafetyMonth: noop,
    toasts: [],
    toast,
    modal: { isOpen: false, type: 'alert', title: '', message: '' },
    showModal: showModalImpl ?? (async () => null),
    closeModal: noop,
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
