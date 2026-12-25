// Pure React Context boundary for Workspace data & mutations.
// Intentionally has ZERO imports of src/lib/firebase.ts or firebase-applet-config.json so that
// real pages (BasicWorkPage, GoalsKpisHubPage, etc.) can be mounted with an injected offline
// emulator data adapter in dev/test mode without ever initializing live Firebase.

import React, { createContext, useContext } from 'react';
import type { User } from 'firebase/auth';
import type {
  AppRoute,
  ApprovedGoalSnapshot,
  CatchballThread,
  EnabledModules,
  EscalatedBlocker,
  EscalationTier,
  FiveWhyStep,
  GoalApproval,
  GoalHorizon,
  IndustryTemplateId,
  Initiative,
  IsoStandard,
  KpiMetric,
  KpiOwnerLink,
  LocalExampleScenario,
  MatrixRelation,
  PackageTier,
  PdcaReview,
  PendingGoalRevision,
  ProjectA3,
  ProjectTask,
  PulseCard,
  RouteGroup,
  SafeQmsRole,
  SafetyCrossMonth,
  SafetyDayState,
  StrategicGoal,
  StrategyPlan,
  UiMode,
  UserProfile,
  WorkspaceActivity,
  WorkspaceDoc,
  WorkspaceMember,
  WorkspaceModuleKey,
} from '../types/safeqms';
import type { DomainSnapshot, ParsedCsvRecord } from '../domain/syncEngine';
import type { OrgUnit } from '../domain/orgHierarchy';
import type { KpiCorrectionEntry } from '../domain/reportingPeriod';
import type {
  KpiAnnualSeriesDoc,
  KpiLegacyCopyPreview,
  KpiSeriesResult,
  KpiUnitScopeOption,
} from '../domain/kpiAnnualSeries';

export interface KpiAnnualSeriesCapability {
  enabled: boolean;
  /** Storage backend discriminator (`monthly` for standard Firestore storage, `sandbox` for isolated tests). */
  storageMode?: 'sandbox' | 'monthly';
  /** False during read-only rollback / pre-cutover: saved monthly values remain visible, writes blocked. */
  writesEnabled?: boolean;
  /** Optional status label shown in the KPI banner. */
  isolatedSandboxLabel: string | null;
  /** Optional grant-bounded dynamic unit-ID scope options (eliminates hardcoded site labels in sandbox/unit-ID mode). */
  allowedScopes?: KpiUnitScopeOption[];
  /** Explicit access denial reason when the principal is revoked/unverified/cross-tenant. */
  accessDeniedReason?: string | null;
  /** Authoritative write check using real membership/role/scope/shared-KPI guards (never UI preview escalation). */
  canWriteKpi: (kpiId: string) => {
    allowed: boolean;
    reason?: string;
    isSharedAcrossScopes?: boolean;
  };
  /** Read-only preview of optional human-verified copy from untouched legacy KPI into targetYear. */
  previewLegacyCopyToYear: (kpiId: string, targetYear: string) => KpiSeriesResult<KpiLegacyCopyPreview>;
  /** Explicit human-confirmed copy from untouched legacy KPI into a NEW targetYear series (never overwrites). */
  confirmCopyLegacyToYear: (kpiId: string, targetYear: string) => Promise<KpiSeriesResult<KpiAnnualSeriesDoc>>;
}

export interface ModalConfig {
  isOpen: boolean;
  type: 'alert' | 'confirm' | 'prompt' | 'counter' | 'escalate' | 'pdcaDecision' | 'kpiMonth';
  title: string;
  message: string;
  items?: string[];
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  isNumber?: boolean;
  counterTarget?: number;
  counterResources?: string;
  itemLabel?: string;
  defaultCategory?: string;
  defaultSeverity?: string;
  reviewsList?: { id: string; label: string }[];
  defaultReviewId?: string;
  defaultOwner?: string;
  defaultDue?: string;
  kpiMonth?: {
    kpiId: string;
    monthIndex: number;
    monthLabel: string;
    unit: string;
    actual: number | null;
    target: number | null;
  };
  resolve?: (value: any) => void;
}

export interface ToastMessage {
  id: number;
  text: string;
  tone?: 'info' | 'success' | 'error';
}

export interface InjectedHierarchyGoal {
  id: string;
  unitId: string;
  parentGoalId?: string;
  alignedStrategyGoalId?: string;
  horizon?: GoalHorizon;
  year?: string;
  endYear?: string;
  ownerName?: string;
  ownerUid?: string;
  baseline?: number;
  target?: number;
  unit?: string;
  title: string;
  approval: 'Draft' | 'Pending' | 'Approved';
  isPrivate?: boolean;
  kpiDefinitionId?: string;
  kpiSeriesId?: string;
  planWhat?: string;
  resources?: string;
  planDue?: string;
  evaluation?: string;
  revision?: number;
  approvedSnapshot?: ApprovedGoalSnapshot;
  approvedHistory?: ApprovedGoalSnapshot[];
  pendingRevision?: PendingGoalRevision;
}

export interface InjectedHierarchyTask {
  id: string;
  unitId: string;
  assigneeUid: string;
  title: string;
  status: 'Open' | 'In progress' | 'Done';
  due?: string;
  updatedAt?: string;
}

export interface InjectedHierarchyPulseCard {
  id: string;
  unitId: string;
  title: string;
  status: 'Team action' | 'Escalated' | 'Done';
  due?: string;
}

export interface InjectedHierarchyKpiDefinition {
  id: string;
  code: string;
  name: string;
  unit: string;
  direction: 'higher' | 'lower' | 'range';
  tolerance: number;
}

export interface InjectedHierarchyKpiSeries {
  id: string;
  workspaceId: string;
  definitionId: string;
  unitId: string;
  year: string;
  isPrivate?: boolean;
  targets: (number | null)[];
  values: (number | null)[];
}

export interface InjectedHierarchyCatchball {
  id: string;
  unitId: string;
  goalId: string;
  goalTitle: string;
  promptLabel: string;
  target: number;
  unit: string;
  status: CatchballThread['status'];
  due: string;
}

export interface InjectedHierarchyBlocker {
  id: string;
  unitId: string;
  summary: string;
  category: EscalatedBlocker['category'];
  severity: EscalatedBlocker['severity'];
  status: EscalatedBlocker['status'];
  owner: string;
}

export interface LocalHierarchyPersonaOption {
  uid: string;
  label: string;
  labelEn?: string;
  displayName: string;
  safeqmsRole: SafeQmsRole;
  assignedUnitIds: string[];
  defaultRoute: AppRoute;
  summary: string;
  summaryEn?: string;
}

/**
 * Shared ID-hierarchy data interface for real SafeQMS pages (BasicWorkPage, MyFocusPage,
 * GoalsKpisHubPage, OverviewPage).
 * - Undefined on legacy workspaces (e.g. Nordic Operations without orgUnits).
 * - Populated by workspaces whose model supports unit-ID hierarchy (source: 'workspace-id-model')
 *   or by isolated emulator test bridges (source: 'emulator').
 */
export interface InjectedHierarchyData {
  enabled: true;
  source?: 'emulator' | 'workspace-id-model';
  projectId: string;
  workspaceId: string;
  memberUid: string;
  memberDisplayName: string;
  assignedUnitIds: string[];
  contextAncestorUnitIds: string[];
  units: OrgUnit[];
  directGoals: InjectedHierarchyGoal[];
  parentContextGoals: InjectedHierarchyGoal[];
  allGoals: InjectedHierarchyGoal[];
  tasks: InjectedHierarchyTask[];
  pulseCards: InjectedHierarchyPulseCard[];
  kpiDefinitions: InjectedHierarchyKpiDefinition[];
  kpiSeries: InjectedHierarchyKpiSeries[];
  catchballs?: InjectedHierarchyCatchball[];
  blockers?: InjectedHierarchyBlocker[];
  completeOwnTask: (taskId: string) => Promise<boolean>;
  saveUnitKpiActual: (seriesId: string, nextValues: (number | null)[]) => Promise<boolean>;
  reload: () => Promise<void>;
}

export interface WorkspaceContextValue {
  // Active ID-hierarchy data interface (undefined on legacy workspaces without unit-ID model)
  hierarchyData?: InjectedHierarchyData;
  /** Optional isolated Option A KPI annual series capability (OFF/undefined by default against live Firebase). */
  kpiAnnualSeries?: KpiAnnualSeriesCapability;

  // Built-in local synthetic ID-hierarchy example workspace controls (inside ordinary AppShell)
  isLocalExampleWorkspace?: boolean;
  localExampleScenario?: LocalExampleScenario;
  switchLocalExampleScenario?: (scenario: LocalExampleScenario) => void;
  localExampleChangeCount?: number;
  localExamplePersonas?: LocalHierarchyPersonaOption[];
  activeLocalPersonaUid?: string;
  openLocalExampleWorkspace?: (personaUid?: string) => void;
  exitLocalExampleWorkspace?: () => void;
  resetLocalExampleWorkspace?: () => void;
  selectLocalExamplePersona?: (uid: string) => void;
  /** Shared explicit reporting month index (0 = Jan ... 11 = Dec) across all KPI views. */
  reportingMonth?: number;
  setReportingMonth?: (monthIndex: number) => void;
  /** Whether new X-Matrix planning mutations (create/link/edit) are enabled in the current workspace. */
  matrixPlanningWriteEnabled?: boolean;
  /** Local KPI correction audit entries (populated in local example workspace). */
  kpiCorrectionHistory?: KpiCorrectionEntry[];
  /** Local notification intents (logged locally without sending external messages). */
  localNotificationIntents?: Array<{ id: string; at: string; channel: string; recipient: string; summary: string }>;
  /** Links a goal directly to a unit-bound KPI series (local example / hierarchy mode). */
  bindLocalGoalKpi?: (goalId: string, seriesId: string) => Promise<boolean>;
  /** Creates a new KPI definition + unit-bound series inside the local example workspace. */
  createLocalUnitKpi?: (input: {
    goalId?: string;
    unitId: string;
    code?: string;
    name: string;
    unit: string;
    direction: 'higher' | 'lower' | 'range';
    tolerance: number;
    monthlyTarget: number;
    baseline?: number | null;
    initialActual?: number | null;
    year?: string;
  }) => Promise<string | null>;
  /** Explicitly aligns unmeasured future KPI monthly targets to an approved annual goal target (never overwrites history or other goals). */
  alignLocalKpiFutureTargets?: (input: {
    goalId: string;
    seriesId: string;
    fromMonthIndex: number;
    newTarget?: number;
    targetMonthIndices?: number[];
    periodTargets?: Record<number, number>;
    mode?: 'preserve_progression' | 'flat';
    allowSharedSeries?: boolean;
    note?: string;
  }) => Promise<{
    ok: boolean;
    updatedMonthIndices?: number[];
    skippedHistoricalMonthIndices?: number[];
    error?: string;
  }>;
  /** Save local hierarchy goal with full Hoshin fields & validation (returns saved goal ID or null). */
  saveLocalHierarchyGoal?: (input: {
    id?: string;
    unitId: string;
    title: string;
    horizon: GoalHorizon;
    year?: string;
    endYear?: string;
    parentGoalId?: string;
    alignedStrategyGoalId?: string;
    baseline?: number;
    target?: number;
    unit?: string;
    ownerName?: string;
    kpiSeriesId?: string;
    planWhat?: string;
    resources?: string;
    planDue?: string;
    evaluation?: string;
    isPrivate?: boolean;
  }) => Promise<{ ok: boolean; id?: string; error?: string; pendingApproval?: boolean; pendingRevision?: number }>;
  /** Save/update local initiative linked to a goal ID with optional strength. */
  saveLocalInitiative?: (input: {
    id?: string;
    title: string;
    goalId: string;
    unitId: string;
    owner: string;
    status?: Initiative['status'];
    progress?: number;
    description?: string;
    strength?: 0 | 0.5 | 1 | 2;
  }) => Promise<{ ok: boolean; id?: string; error?: string }>;
  /** Create/update Catchball thread with explicit revision check. */
  counterCatchballWithValues?: (
    id: string,
    input: { target: number; resources: string; reason: string; expectedRevision?: number }
  ) => Promise<{ ok: boolean; error?: string }>;
  /** Decide formal approval with stale-revision guard (never silently overwrites approved goal target). */
  decideApprovalWithRevision?: (
    approvalId: string,
    decision: 'Approved' | 'Changes requested',
    expectedRevision?: number,
    comment?: string
  ) => Promise<{ ok: boolean; error?: string }>;

  // Auth & Boot
  authReady: boolean;
  user: User | null;
  userProfile: UserProfile | null;
  loadingWorkspace: boolean;
  firestoreError: string | null;
  clearFirestoreError: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;

  // Workspaces & Modular Configuration
  workspaces: WorkspaceDoc[];
  activeWorkspace: WorkspaceDoc | null;
  enabledModules: EnabledModules;
  packageTier: PackageTier;
  isModuleEnabled: (key: WorkspaceModuleKey) => boolean;
  updateWorkspaceModules: (next: EnabledModules, explicitTier?: PackageTier) => Promise<void>;
  applyPackageTier: (tier: Exclude<PackageTier, 'custom'>) => Promise<void>;
  switchWorkspace: (workspaceId: string) => Promise<void>;
  createWorkspace: (name: string) => Promise<void>;
  createBlankWorkspace: (name: string) => Promise<string | null>;
  createWorkspaceFromWizard: (input: {
    name: string;
    year: string;
    packageTier: Exclude<PackageTier, 'custom'>;
    enabledModules: EnabledModules;
    templateId: IndustryTemplateId;
    lang: 'sv' | 'en';
  }) => Promise<string | null>;
  seedOrResetWorkspace: () => Promise<void>;
  retryWorkspaceSetup: () => Promise<void>;

  // Theme, UI Mode & Navigation
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  uiMode: UiMode;
  setUiMode: (mode: UiMode) => void;
  quickCreateOpen: boolean;
  openQuickCreate: () => void;
  closeQuickCreate: () => void;
  route: AppRoute;
  routeId: string;
  routeGroup: RouteGroup;
  navigate: (route: AppRoute, id?: string) => void;

  // Scope, Year, Role
  scope: string;
  year: string;
  setScope: (scope: string) => Promise<void>;
  setYear: (year: string) => Promise<void>;
  actualRole: SafeQmsRole;
  activeRole: SafeQmsRole;
  isActualAdmin: boolean;
  setPreviewRole: (role: SafeQmsRole) => void;
  myFocusOwner: string;
  setMyFocusOwner: (owner: string) => void;

  // Domain Collections
  members: WorkspaceMember[];
  plans: StrategyPlan[];
  goals: StrategicGoal[];
  kpis: KpiMetric[];
  initiatives: Initiative[];
  projects: ProjectA3[];
  tasks: ProjectTask[];
  relations: MatrixRelation[];
  kpiOwners: KpiOwnerLink[];
  pulseCards: PulseCard[];
  safetyCross: SafetyCrossMonth[];
  blockers: EscalatedBlocker[];
  reviews: PdcaReview[];
  catchballs: CatchballThread[];
  approvals: GoalApproval[];
  activities: WorkspaceActivity[];
  isoStandards: IsoStandard[];
  isoCatalogSource: string;
  domainSnapshot: DomainSnapshot;

  // Daily UI selection helpers
  dailyTier: 'tier1' | 'tier2' | 'tier3';
  setDailyTier: (t: 'tier1' | 'tier2' | 'tier3') => void;
  safetyMonth: string;
  setSafetyMonth: (m: string) => void;

  // Toast & Modal
  toasts: ToastMessage[];
  toast: (text: string, tone?: 'info' | 'success' | 'error') => void;
  modal: ModalConfig;
  showModal: (cfg: Omit<ModalConfig, 'isOpen' | 'resolve'>) => Promise<any>;
  closeModal: (result: any) => void;

  // Domain Mutations
  saveGoal: (id: string | undefined, data: Partial<StrategicGoal>) => Promise<string | null>;
  submitGoal: (id: string) => Promise<void>;
  decideApproval: (approvalId: string, status: 'Approved' | 'Changes requested') => Promise<void>;
  revisePlan: (planId: string) => Promise<void>;
  recordKpiActual: (kpiId: string) => Promise<void>;
  updateKpiMonth: (kpiId: string, monthIndex: number, actual: number | null, target: number | null) => Promise<void>;
  createKpi: (input: {
    name: string;
    unit: string;
    direction: 'higher' | 'lower' | 'range';
    tolerance: number;
    monthlyTarget: number;
    initialActual?: number | null;
    source?: string;
  }) => Promise<string | null>;
  commitCsvImport: (records: ParsedCsvRecord[]) => Promise<boolean>;
  cycleMatrixRelation: (from: string, to: string) => Promise<void>;
  setMatrixRelationStrength: (from: string, to: string, strength: 0 | 0.5 | 1 | 2, note?: string) => Promise<void>;
  editMatrixNote: (from: string, to: string) => Promise<void>;
  cycleKpiOwner: (kpiId: string, ownerName: string) => Promise<void>;
  setKpiOwnerStrength: (kpiId: string, ownerName: string, strength: 0 | 1 | 2, note?: string) => Promise<void>;
  editKpiOwnerNote: (kpiId: string, ownerName: string) => Promise<void>;
  createInitiative: (
    data: Omit<Initiative, 'id' | 'workspaceId' | 'ownerUid' | 'memberUids' | 'createdAt' | 'updatedAt'>
  ) => Promise<string | null>;
  updateInitiativeFocus: (
    id: string,
    patch: Pick<Initiative, 'progress' | 'status' | 'valueStream' | 'isBottleneck' | 'sqdc'>
  ) => Promise<void>;
  createProjectA3: (input: {
    title: string;
    initiative: string;
    owner: string;
    escalationTier?: EscalationTier;
    problem?: string;
    current?: string;
    target?: string;
    root?: string;
    fiveWhys?: FiveWhyStep[];
    counter?: string;
    learning?: string;
  }) => Promise<string | null>;
  saveProjectA3: (
    id: string,
    patch: {
      escalationTier: EscalationTier;
      problem: string;
      current: string;
      target: string;
      root: string;
      fiveWhys: FiveWhyStep[];
      counter: string;
      learning: string;
    }
  ) => Promise<void>;
  addProjectTask: (projectId: string, title?: string, owner?: string, due?: string) => Promise<void>;
  toggleTaskStatus: (taskId: string, explicitStatus?: ProjectTask['status']) => Promise<boolean>;
  createPulseCard: (input: {
    title: string;
    routeType: PulseCard['routeType'];
    kpi: string;
    owner: string;
    details?: string;
    due?: string;
  }) => Promise<void>;
  savePulseCardDetails: (
    cardId: string,
    patch: { title: string; details: string; due: string; routeType: PulseCard['routeType']; kpi: string }
  ) => Promise<void>;
  movePulseCardStatus: (cardId: string, nextStatus: PulseCard['status']) => Promise<void>;
  togglePulseCardDone: (cardId: string) => Promise<void>;
  escalatePulseCard: (cardId: string) => Promise<void>;
  delegatePulseCard: (cardId: string, scope: string, owner: string, note: string) => Promise<void>;
  addPulseCardComment: (cardId: string, text: string) => Promise<void>;
  toggleSafetyDay: (scopeKey: string, month: string, day: number) => Promise<void>;
  escalateBlocker: (targetType: EscalatedBlocker['targetType'], targetId: string) => Promise<void>;
  resolveBlocker: (blockerId: string) => Promise<void>;
  reopenBlocker: (blockerId: string) => Promise<void>;
  convertToPdcaDecision: (
    blockerId: string,
    targetType: string,
    targetId: string,
    fixedReviewId?: string
  ) => Promise<string | null>;
  createReview: (input: { title: string; date: string; scope: string; notes: string }) => Promise<string | null>;
  toggleDecision: (reviewId: string, idx: number) => Promise<void>;
  addDecision: (reviewId: string, decision: { text: string; owner: string; due: string }) => Promise<void>;
  prepareManagementReview: () => Promise<string | null>;
  createCatchball: (input: {
    goalId: string;
    target: number;
    resources: string;
    due: string;
    reason: string;
    recipientScope: string;
  }) => Promise<string | null>;
  commentCatchball: (id: string, message: string) => Promise<void>;
  sendCatchball: (id: string) => Promise<void>;
  counterCatchball: (id: string) => Promise<void>;
  alignCatchball: (id: string) => Promise<void>;
  requestChangesCatchball: (id: string) => Promise<void>;
  submitCatchballForApproval: (id: string) => Promise<void>;
  decideCatchballApproval: (approvalId: string, decision: 'Approved' | 'Changes requested') => Promise<void>;
  markActivityRead: (activityId: string) => Promise<void>;
  importIsoCatalog: (standards: IsoStandard[], sourceLabel: string) => Promise<void>;
  restoreDemoIso: () => Promise<void>;
  addTeamMember: (
    uid: string,
    displayName: string,
    safeqmsRole: SafeQmsRole,
    assignedSite: string,
    assignedDepartment: string
  ) => Promise<void>;
  updateTeamMember: (
    uid: string,
    patch: { displayName: string; safeqmsRole: SafeQmsRole; assignedSite: string; assignedDepartment: string }
  ) => Promise<void>;
  removeTeamMember: (uid: string) => Promise<void>;
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export const WorkspaceDataProvider: React.FC<{
  value: WorkspaceContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
);

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
