export type SafeQmsRole =
  | 'Administratör'
  | 'General director'
  | 'Department director'
  | 'QMS auditor'
  | 'Auditor'
  | 'Basic user';

export const SAFEQMS_ROLES: SafeQmsRole[] = [
  'Administratör',
  'General director',
  'Department director',
  'QMS auditor',
  'Auditor',
  'Basic user'
];

export function formatRoleLabel(role: SafeQmsRole | string): string {
  if (role === 'Administratör') return 'Administrator';
  return role;
}

export const ALL_SCOPES = [
  'Organization',
  'Site: Uppsala',
  'Site: Falkenberg',
  'Department: Production',
  'Department: Maintenance',
  'Department: Quality'
];

export const ASSIGNED_DEPARTMENT = 'Department: Production';
export const ASSIGNED_SITE = 'Site: Uppsala';

export type RouteGroup =
  | 'overview'
  | 'daily'
  | 'strategy'
  | 'execution'
  | 'performance'
  | 'alignment'
  | 'compliance'
  | 'settings';

export type UiMode = 'focus' | 'full';

export type AppRoute =
  | 'overview'
  | 'sop'
  | 'onboarding'
  | 'daily'
  | 'myfocus'
  | 'goalskpis'
  | 'governance'
  | 'pillars'
  | 'cascade'
  | 'matrix'
  | 'a3'
  | 'goal'
  | 'newgoal'
  | 'projects'
  | 'initiative'
  | 'newinitiative'
  | 'project'
  | 'kpis'
  | 'import'
  | 'catchball'
  | 'catchballnew'
  | 'catchballitem'
  | 'reviews'
  | 'newreview'
  | 'review'
  | 'approvals'
  | 'iso'
  | 'evidence'
  | 'management'
  | 'settings';

export interface BaseWorkspaceDoc {
  workspaceId: string;
  ownerUid: string;
  memberUids: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  defaultWorkspaceId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface IsoRequirement {
  id: string;
  number: string;
  title: string;
}

export interface IsoStandard {
  id: string;
  code: string;
  edition: string;
  requirements: IsoRequirement[];
}

export type PackageTier = 'base' | 'hoshin' | 'enterprise' | 'custom';

export type OptionalModuleKey =
  | 'dailyBoard'
  | 'pdca'
  | 'xMatrix'
  | 'strategyA3'
  | 'catchball'
  | 'approvals'
  | 'iso';

export type WorkspaceModuleKey = 'core' | OptionalModuleKey;

export interface EnabledModules {
  dailyBoard: boolean;
  pdca: boolean;
  xMatrix: boolean;
  strategyA3: boolean;
  catchball: boolean;
  approvals: boolean;
  iso: boolean;
}

export type IndustryTemplateId = 'manufacturing' | 'service' | 'quality_iso' | 'blank';

export interface WorkspaceDoc {
  id: string;
  name: string;
  ownerUid: string;
  memberUids: string[];
  scope: string;
  year: string;
  isoCatalogSource?: string;
  isoStandards?: IsoStandard[];
  packageTier?: PackageTier;
  enabledModules?: EnabledModules;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WorkspaceMember extends BaseWorkspaceDoc {
  uid: string;
  displayName: string;
  safeqmsRole: SafeQmsRole;
  assignedSite?: string;
  assignedDepartment?: string;
  /** Stable organizational unit IDs for fail-closed unit-scoped RBAC (never display-label matching). */
  assignedUnitIds?: string[];
  revoked?: boolean;
}

export interface StrategyPlan extends BaseWorkspaceDoc {
  id: string;
  scope: string;
  period: string;
  name: string;
  status: 'Draft' | 'Pending' | 'Approved';
  revision: number;
  owner: string;
}

export type GoalHorizon = 'strategic' | 'annual';

export type LocalExampleScenario = 'default_9' | 'oee_smed';

export interface PendingGoalRevision {
  revision: number;
  status: 'Pending' | 'Rejected';
  requestedBy: string;
  requestedAt: string;
  reason?: string;
  changes: GoalProposedSnapshot;
}

export interface GoalProposedSnapshot {
  title: string;
  horizon?: GoalHorizon;
  year?: string;
  endYear?: string;
  parentGoalId?: string;
  alignedStrategyGoalId?: string;
  baseline?: number;
  target?: number;
  unit?: string;
  ownerName?: string;
  kpiSeriesId?: string;
  kpiDefinitionId?: string;
  planWhat?: string;
  resources?: string;
  planDue?: string;
  evaluation?: string;
  isPrivate?: boolean;
}

export interface ApprovedGoalSnapshot {
  revision: number;
  title: string;
  horizon?: GoalHorizon;
  year?: string;
  endYear?: string;
  parentGoalId?: string;
  alignedStrategyGoalId?: string;
  baseline?: number;
  target?: number;
  unit?: string;
  ownerName?: string;
  kpiSeriesId?: string;
  kpiDefinitionId?: string;
  planWhat?: string;
  resources?: string;
  planDue?: string;
  evaluation?: string;
  isPrivate?: boolean;
  approvedBy?: string;
  approvedAt?: string;
  provenance?: 'verified_approval' | 'reconstructed_historical' | 'imported';
}

export interface StrategicGoal extends BaseWorkspaceDoc {
  id: string;
  title: string;
  level: string;
  /** Optional stable organizational unit ID (disambiguates identical department names across sites). */
  unitId?: string;
  parent?: string;
  horizon?: GoalHorizon;
  alignedStrategyGoalId?: string;
  endYear?: string;
  owner: string;
  year: string;
  kpi?: string;
  baseline?: number;
  target?: number;
  unit?: string;
  status: 'Planned' | 'Active' | 'Completed' | 'Cancelled';
  approval: 'Draft' | 'Pending' | 'Approved';
  performance: 'On track' | 'At risk' | 'Off track' | 'Not measured';
  iso?: string;
  description?: string;
  planWhat?: string;
  resources?: string;
  planDue?: string;
  evaluation?: string;
  isoRefs?: string[];
  riskRefs?: string;
  processRefs?: string;
  evidenceRefs?: string;
  revision: number;
  approvedSnapshot?: ApprovedGoalSnapshot;
  approvedHistory?: ApprovedGoalSnapshot[];
  pendingRevision?: PendingGoalRevision;
}

export type KpiAnnualSeriesSourceType =
  | 'direct_entry'
  | 'csv_import'
  | 'human_confirmed_legacy_copy';

export type KpiAnnualSeriesMode =
  | 'legacy_only'
  | 'existing_year_series'
  | 'empty_new_year';

export interface KpiLegacyReference {
  values: Array<number | null>;
  targets: Array<number | null>;
  source?: string;
  sourceUpdated?: string;
}

export interface KpiLegacyCopyProvenance {
  copiedFromLegacyKpiId: string;
  confirmedByUid: string;
  confirmedAt: string;
}

export interface KpiMetric extends BaseWorkspaceDoc {
  id: string;
  name: string;
  unit: string;
  direction: 'higher' | 'lower' | 'range';
  tolerance: number;
  values: Array<number | null>;
  targets: Array<number | null>;
  /**
   * Optional explicit 4-digit reporting year (e.g. '2027') when authentically stored on a per-year KPI series.
   * Absent on legacy workspaces/{workspaceId}/kpis/{kpiId} Firestore documents (which only store 12 month slots).
   * Never populated by guessing from the UI-selected Strategy Year.
   */
  year?: string;
  source?: string;
  sourceUpdated?: string;
  /** Optional stable owning unit ID for fail-closed single-unit RBAC (never matched via display labels). */
  ownerUnitId?: string;
  /** Optional read-only projection state when isolated per-year series (Option A) is active. */
  annualSeriesMode?: KpiAnnualSeriesMode;
  annualSeriesSourceType?: KpiAnnualSeriesSourceType;
  annualSeriesCreatedOrigin?: KpiAnnualSeriesSourceType;
  annualSeriesVersion?: number;
  availableSeriesYears?: string[];
  /** Immutable provenance if the projected year series originated from a human-verified legacy copy. */
  legacyCopyProvenance?: KpiLegacyCopyProvenance | null;
  /** Untouched read-only snapshot of legacy parent KPI values/targets when projecting an explicit year series. */
  legacyReference?: KpiLegacyReference | null;
  /**
   * Explicit non-shared/shared classification.
   * Fail-closed: only explicit `false` permits single-unit Department director writes;
   * `true` or missing/undefined blocks single-unit writes.
   */
  isSharedAcrossScopes?: boolean;
  sharedScopeNames?: string[];
}

export interface SqdcMatrix {
  S: number;
  Q: number;
  D: number;
  C: number;
}

export interface Initiative extends BaseWorkspaceDoc {
  id: string;
  title: string;
  owner: string;
  goal: string;
  status: 'Planned' | 'On track' | 'At risk' | 'Completed';
  progress: number;
  budget?: string;
  description?: string;
  sqdc: SqdcMatrix;
  valueStream?: string;
  isBottleneck: boolean;
}

export interface FiveWhyStep {
  level: number;
  question: string;
  answer: string;
}

export type EscalationTier = 'Direct Fix' | '5-Why' | 'Full A3';

export interface ProjectA3 extends BaseWorkspaceDoc {
  id: string;
  title: string;
  initiative: string;
  owner: string;
  status: 'Planned' | 'On track' | 'At risk' | 'Completed';
  progress: number;
  escalationTier?: EscalationTier;
  problem?: string;
  current?: string;
  target?: string;
  root?: string;
  fiveWhys?: FiveWhyStep[];
  counter?: string;
  learning?: string;
}

export interface ProjectTask extends BaseWorkspaceDoc {
  id: string;
  project: string;
  title: string;
  owner: string;
  due?: string;
  status: 'Open' | 'In progress' | 'Done';
}

export interface MatrixRelation extends BaseWorkspaceDoc {
  id: string;
  from: string;
  to: string;
  strength: number;
  note?: string;
}

export interface KpiOwnerLink extends BaseWorkspaceDoc {
  id: string;
  kpi: string;
  owner: string;
  strength: number;
  note?: string;
}

export interface PulseComment {
  by: string;
  at: string;
  text: string;
}

export interface PulseCard extends BaseWorkspaceDoc {
  id: string;
  title: string;
  details?: string;
  due?: string;
  scope: string;
  routeType: 'Direct fix' | 'A3' | 'Escalate';
  owner: string;
  kpi?: string;
  initiative?: string;
  project?: string;
  blockerId?: string;
  status: 'Team action' | 'Escalated' | 'Done';
  delegatedBy?: string;
  delegatedAt?: string;
  delegationNote?: string;
  createdDate?: string;
  comments: PulseComment[];
}

export type SafetyDayState = 'green' | 'amber' | 'red';

export interface SafetyCrossMonth extends BaseWorkspaceDoc {
  id: string;
  scope: string;
  month: string; // YYYY-MM
  days: Record<string, SafetyDayState>;
}

export interface EscalatedBlocker extends BaseWorkspaceDoc {
  id: string;
  targetType: 'initiative' | 'project' | 'kpi' | 'goal';
  targetId: string;
  scope: string;
  category: string;
  severity: 'Critical' | 'High' | 'Medium';
  summary: string;
  neededAction: string;
  owner: string;
  raisedBy?: string;
  raisedAt?: string;
  status: 'Open' | 'In review' | 'Resolved';
  source?: string;
  reviewId?: string;
  decisionIndex?: number;
  resolvedAt?: string;
  resolutionNote?: string;
  isAuto?: boolean;
  hasManualBlocker?: boolean;
  /** Verified measured period (e.g. "Jul 2027") on client-derived verified-year AUTO-KPI signals. */
  sourcePeriod?: string;
  /** Authentic persisted 4-digit source year on client-derived AUTO-KPI signals, or null. */
  sourceYear?: string | null;
  /** Provenance classification for client-derived signals (never persisted to Firestore). */
  signalProvenance?: 'verified_current' | 'historical_other_year' | 'undated_legacy';
}

export interface PdcaDecision {
  text: string;
  owner: string;
  due: string;
  status: 'Open' | 'Done';
  blockerId?: string;
  linkedType?: string;
  linkedId?: string;
}

export interface PdcaReview extends BaseWorkspaceDoc {
  id: string;
  title: string;
  date: string;
  scope: string;
  notes?: string;
  decisions: PdcaDecision[];
  source?: string;
}

export interface CatchballMessage {
  id: string;
  at: string;
  by: string;
  kind: string;
  text: string;
  target?: number | null;
  resources?: string;
}

export interface CatchballProposal {
  target: number;
  resources: string;
  due?: string;
  reason?: string;
}

export interface CatchballThread extends BaseWorkspaceDoc {
  id: string;
  goal: string;
  status:
    | 'Draft'
    | 'Awaiting director'
    | 'Awaiting department'
    | 'Changes requested'
    | 'Aligned'
    | 'Pending approval'
    | 'Approved'
    | 'Rejected'
    | 'Cancelled';
  recipientScope?: string;
  recipientRole?: string;
  origin: string;
  originUnitId?: string;
  recipientUnitId?: string;
  revision?: number;
  turn?: string;
  proposal: CatchballProposal;
  messages: CatchballMessage[];
  createdDate?: string;
  updatedDate?: string;
}

export interface GoalApproval extends BaseWorkspaceDoc {
  id: string;
  goal: string;
  catchballId?: string;
  source?: 'draft' | 'catchball' | 'direct';
  baseApprovedRevision?: number;
  requester: string;
  approver: string;
  approvedBy?: string;
  status: 'Pending' | 'Approved' | 'Changes requested' | 'Superseded';
  comment?: string;
  date?: string;
  resolvedAt?: string;
  proposedTarget?: number;
  proposedResources?: string;
  currentSnapshot?: GoalProposedSnapshot;
  proposedSnapshot?: GoalProposedSnapshot;
  supersedesApprovalId?: string;
  supersededReason?: string;
  revision?: number;
  approvedSnapshot?: {
    revision?: number;
    title: string;
    horizon?: GoalHorizon;
    year?: string;
    endYear?: string;
    parentGoalId?: string;
    alignedStrategyGoalId?: string;
    target?: number;
    baseline?: number;
    unit?: string;
    ownerName?: string;
    kpiSeriesId?: string;
    kpiDefinitionId?: string;
    planWhat?: string;
    resources?: string;
    planDue?: string;
    evaluation?: string;
    isPrivate?: boolean;
    approvedBy?: string;
    approvedAt?: string;
    provenance?: 'verified_approval' | 'reconstructed_historical' | 'imported';
  };
}

export type ActivityKind =
  | 'history'
  | 'cbNotification'
  | 'directorDecision'
  | 'directorNotification'
  | 'goalRevision'
  | 'csvImport';

export interface WorkspaceActivity extends BaseWorkspaceDoc {
  id: string;
  kind: ActivityKind;
  payload: Record<string, any>;
  read?: boolean;
}
