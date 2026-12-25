// Built-in local synthetic ID-hierarchy example workspace adapter for the ordinary SafeQMS app shell.
// - Pure synthetic data (NEVER clones Nordic Operations or any live workspace).
// - ZERO Firebase imports and ZERO Firestore writes.
// - Supports two selectable scenarios inside the same example workspace:
//   1. 'default_9' (default): exact 9-goal hierarchy fixture (2 group, 4 Uppsala, 3 Falkenberg).
//   2. 'oee_smed': end-to-end OEE/SMED Hoshin chain (85% -> 75% -> 45->30 min changeover).
// - Session changes stay in browser sessionStorage until reset via "Återställ exempeldata".

import type {
  ApprovedGoalSnapshot,
  CatchballThread,
  EnabledModules,
  EscalatedBlocker,
  GoalApproval,
  GoalProposedSnapshot,
  Initiative,
  KpiMetric,
  KpiOwnerLink,
  LocalExampleScenario,
  MatrixRelation,
  PdcaReview,
  ProjectA3,
  ProjectTask,
  PulseCard,
  StrategicGoal,
  StrategyPlan,
  WorkspaceActivity,
  WorkspaceDoc,
  WorkspaceMember,
} from '../types/safeqms';
import type {
  InjectedHierarchyBlocker,
  InjectedHierarchyCatchball,
  InjectedHierarchyGoal,
  InjectedHierarchyKpiDefinition,
  InjectedHierarchyKpiSeries,
  InjectedHierarchyPulseCard,
  InjectedHierarchyTask,
  LocalHierarchyPersonaOption,
} from '../context/WorkspaceDataContext';
import {
  OrgUnit,
  buildOrgHierarchyIndex,
  canReadUnitGoal,
  canReadUnitPulseCard,
  canReadUnitTask,
  canWriteUnitTask,
  getUnitAncestors,
  getUnitBreadcrumb,
  isOrgWideRole,
  resolvePrincipalUnitAccess,
} from './orgHierarchy';
import {
  DEFAULT_EXAMPLE_PERIOD,
  type KpiCorrectionEntry,
  buildProgressedPeriodTargets,
  clampMonthIndex,
  evaluateKpiAtMonth,
  getKpiPeriodSummary,
  isSteppedTargetPlan,
  isStrategicOrMultiYearGoal,
  isValidMeasurement,
} from './reportingPeriod';
import {
  canRolePlanInUnit,
  upsertKpiOwnerLink,
  upsertMatrixRelation,
  validateExplicitKpiBinding,
  validateGoalParentLink,
  validateStrategicAlignmentLink,
} from './planningModel';
import { ISO_EXAMPLE_CATALOG } from './seedData';

export const LOCAL_HIERARCHY_WORKSPACE_ID = 'ws_local_id_hierarchy';
export const LOCAL_HIERARCHY_SESSION_KEY = 'safeqms_local_hierarchy_ws_v1';
export const LOCAL_HIERARCHY_BUNDLE_KEY = 'safeqms_local_hierarchy_ws_v2';

export function isLocalHierarchyWorkspaceId(workspaceId?: string | null): boolean {
  return workspaceId === LOCAL_HIERARCHY_WORKSPACE_ID;
}

export const LOCAL_HIERARCHY_ENABLED_MODULES: EnabledModules = {
  dailyBoard: true,
  pdca: true,
  xMatrix: true,
  strategyA3: true,
  catchball: true,
  approvals: true,
  iso: true,
};

export const LOCAL_HIERARCHY_WORKSPACE_DOC: WorkspaceDoc = {
  id: LOCAL_HIERARCHY_WORKSPACE_ID,
  name: 'Exempelarbetsyta · Målhierarki (lokal)',
  ownerUid: 'uid_local_admin',
  memberUids: ['uid_local_admin'],
  scope: 'Organization',
  year: '2027',
  packageTier: 'enterprise',
  enabledModules: LOCAL_HIERARCHY_ENABLED_MODULES,
  isoCatalogSource: 'SafeQMS Synthetic ISO Catalog (local)',
  isoStandards: ISO_EXAMPLE_CATALOG,
};

export const LOCAL_ORG_UNITS: OrgUnit[] = [
  { id: 'org_koncern', kind: 'organization', name: 'Koncern', parentId: null, legacyScopeKey: 'Organization' },
  { id: 'site_uppsala', kind: 'site', name: 'Uppsala', parentId: 'org_koncern', legacyScopeKey: 'Site: Uppsala' },
  { id: 'site_falkenberg', kind: 'site', name: 'Falkenberg', parentId: 'org_koncern', legacyScopeKey: 'Site: Falkenberg' },
  { id: 'dept_uppsala_prod', kind: 'department', name: 'Produktion', parentId: 'site_uppsala', legacyScopeKey: 'Department: Production' },
  { id: 'dept_uppsala_maint', kind: 'department', name: 'Underhåll', parentId: 'site_uppsala', legacyScopeKey: 'Department: Maintenance' },
  { id: 'dept_falkenberg_prod', kind: 'department', name: 'Produktion', parentId: 'site_falkenberg', legacyScopeKey: 'Department: Production' },
  { id: 'dept_falkenberg_maint', kind: 'department', name: 'Underhåll', parentId: 'site_falkenberg', legacyScopeKey: 'Department: Maintenance' },
];

export const LOCAL_HIERARCHY_PERSONAS: LocalHierarchyPersonaOption[] = [
  {
    uid: 'uid_upp_basic',
    label: 'Medarbetare · Uppsala Produktion',
    labelEn: 'Employee · Uppsala Production',
    displayName: 'Anna (Medarbetare · Uppsala)',
    safeqmsRole: 'Basic user',
    assignedUnitIds: ['dept_uppsala_prod'],
    defaultRoute: 'myfocus',
    summary: 'Tilldelad Koncern › Uppsala › Produktion. Ser endast sin avdelnings uppgifter, pulskort och mål.',
    summaryEn: 'Assigned to Group › Uppsala › Production. Sees only tasks, pulse cards, and goals for this department.',
  },
  {
    uid: 'uid_fal_basic',
    label: 'Medarbetare · Falkenberg Produktion',
    labelEn: 'Employee · Falkenberg Production',
    displayName: 'Erik (Medarbetare · Falkenberg)',
    safeqmsRole: 'Basic user',
    assignedUnitIds: ['dept_falkenberg_prod'],
    defaultRoute: 'myfocus',
    summary: 'Tilldelad Koncern › Falkenberg › Produktion. Samma avdelningsnamn men helt skild från Uppsala.',
    summaryEn: 'Assigned to Group › Falkenberg › Production. Same department name, strictly separate from Uppsala.',
  },
  {
    uid: 'uid_both_basic',
    label: 'Medarbetare · Uppsala & Falkenberg',
    labelEn: 'Employee · Uppsala & Falkenberg',
    displayName: 'Sara (Medarbetare · Uppsala & Falkenberg)',
    safeqmsRole: 'Basic user',
    assignedUnitIds: ['dept_uppsala_prod', 'dept_falkenberg_prod'],
    defaultRoute: 'myfocus',
    summary: 'Tilldelad två avdelningar (Uppsala Produktion och Falkenberg Produktion) med tydliga sökvägar.',
    summaryEn: 'Assigned to two departments (Uppsala Production and Falkenberg Production) with clear paths.',
  },
  {
    uid: 'uid_none_basic',
    label: 'Medarbetare · Utan tilldelning',
    labelEn: 'Employee · Unassigned',
    displayName: 'Johan (Medarbetare · Utan tilldelning)',
    safeqmsRole: 'Basic user',
    assignedUnitIds: [],
    defaultRoute: 'myfocus',
    summary: 'Ingen tilldelad avdelning — ger noll poster och aldrig automatisk koncernåtkomst.',
    summaryEn: 'No assigned department — shows zero records and never grants automatic group access.',
  },
  {
    uid: 'uid_upp_dir',
    label: 'Avdelningschef · Uppsala Produktion',
    labelEn: 'Department director · Uppsala Production',
    displayName: 'Karin (Avdelningschef · Uppsala)',
    safeqmsRole: 'Department director',
    assignedUnitIds: ['dept_uppsala_prod'],
    defaultRoute: 'myfocus',
    summary: 'Startar i Min avdelning med Rapportera utfall, Svara på förslag och Hantera hinder för Uppsala Produktion.',
    summaryEn: 'Starts in My Department with Report actuals, Respond to proposals, and Handle blockers for Uppsala Production.',
  },
  {
    uid: 'uid_ceo',
    label: 'VD · Koncern',
    labelEn: 'CEO · Group',
    displayName: 'Henrik (VD · Koncern)',
    safeqmsRole: 'General director',
    assignedUnitIds: [],
    defaultRoute: 'overview',
    summary: 'Startar i Koncernöversikt med 9 unika mål utan dubbelräkning och separata OEE-utfall per avdelning.',
    summaryEn: 'Starts in Group Overview with 9 unique goals, no double-counting, and separate OEE actuals per department.',
  },
  {
    uid: 'uid_upp_auditor',
    label: 'Revisor · Uppsala Produktion',
    labelEn: 'Auditor · Uppsala Production',
    displayName: 'Maria (Revisor · Uppsala)',
    safeqmsRole: 'Auditor',
    assignedUnitIds: ['dept_uppsala_prod'],
    defaultRoute: 'goalskpis',
    summary: 'Revisor i strikt läsläge inom Koncern › Uppsala › Produktion — inga skrivknappar eller fält.',
    summaryEn: 'Auditor in strict read-only mode scoped to Group › Uppsala › Production — no write buttons or inputs.',
  },
];

export const DEFAULT_LOCAL_PERSONA_UID = 'uid_upp_basic';

// Exact 9-goal default fixture (2 group, 4 Uppsala, 3 Falkenberg) — NEVER add goals here!
export const LOCAL_HIERARCHY_GOALS: InjectedHierarchyGoal[] = [
  {
    id: 'G_ORG_01',
    unitId: 'org_koncern',
    horizon: 'strategic',
    year: '2027',
    endYear: '2029',
    ownerName: 'Henrik (VD · Koncern)',
    title: 'Koncernmål OEE 80 %',
    approval: 'Approved',
    isPrivate: false,
    kpiDefinitionId: 'kdef_oee',
    kpiSeriesId: 'kser_oee_koncern_2027',
    baseline: 72,
    target: 80,
    unit: '%',
    revision: 1,
  },
  {
    id: 'G_ORG_02',
    unitId: 'org_koncern',
    horizon: 'strategic',
    year: '2027',
    endYear: '2029',
    ownerName: 'Henrik (VD · Koncern)',
    title: 'Koncernmål Noll arbetsplatsolyckor',
    approval: 'Approved',
    isPrivate: false,
    revision: 1,
  },
  {
    id: 'G_UPP_SITE',
    unitId: 'site_uppsala',
    parentGoalId: 'G_ORG_01',
    alignedStrategyGoalId: 'G_ORG_01',
    horizon: 'annual',
    year: '2027',
    ownerName: 'Henrik (VD · Koncern)',
    title: 'Uppsala anläggningsmål OEE 75 %',
    approval: 'Approved',
    isPrivate: false,
    baseline: 68,
    target: 75,
    unit: '%',
    revision: 1,
  },
  {
    id: 'G_UPP_PROD_APP',
    unitId: 'dept_uppsala_prod',
    parentGoalId: 'G_UPP_SITE',
    alignedStrategyGoalId: 'G_ORG_01',
    horizon: 'annual',
    year: '2027',
    ownerName: 'Karin (Avdelningschef · Uppsala)',
    title: 'Uppsala Produktion · Minska ställtid',
    approval: 'Approved',
    isPrivate: false,
    kpiDefinitionId: 'kdef_oee',
    kpiSeriesId: 'kser_oee_uppsala_prod_2027',
    baseline: 69,
    target: 75,
    unit: '%',
    planWhat: 'Korta omställningar med SMED på Linje 1',
    resources: '4 h/vecka SMED-team + verktygsvagn',
    planDue: '2027-06-30',
    evaluation: 'Månadsvis OEE-uppföljning i X-Matrix och PDCA',
    revision: 1,
  },
  {
    id: 'G_UPP_PROD_DRAFT',
    unitId: 'dept_uppsala_prod',
    parentGoalId: 'G_UPP_SITE',
    horizon: 'annual',
    year: '2027',
    ownerName: 'Karin (Avdelningschef · Uppsala)',
    title: 'Uppsala Produktion · Internt utkast',
    approval: 'Draft',
    isPrivate: true,
    revision: 1,
  },
  {
    // Deliberate incomplete chain: no KPI, no initiative, no owner link — useful for completeness checks
    id: 'G_UPP_MAINT',
    unitId: 'dept_uppsala_maint',
    parentGoalId: 'G_UPP_SITE',
    horizon: 'annual',
    year: '2027',
    title: 'Uppsala Underhåll · Förebyggande tillsyn',
    approval: 'Approved',
    isPrivate: false,
    revision: 1,
  },
  {
    id: 'G_FAL_SITE',
    unitId: 'site_falkenberg',
    parentGoalId: 'G_ORG_01',
    alignedStrategyGoalId: 'G_ORG_01',
    horizon: 'annual',
    year: '2027',
    ownerName: 'Henrik (VD · Koncern)',
    title: 'Falkenberg anläggningsmål OEE 74 %',
    approval: 'Approved',
    isPrivate: false,
    baseline: 72,
    target: 74,
    unit: '%',
    revision: 1,
  },
  {
    id: 'G_FAL_PROD_PRIV',
    unitId: 'dept_falkenberg_prod',
    parentGoalId: 'G_FAL_SITE',
    alignedStrategyGoalId: 'G_ORG_01',
    horizon: 'annual',
    year: '2027',
    ownerName: 'Avdelningschef Falkenberg',
    title: 'Falkenberg Produktion · Privat effektiviseringsmål',
    approval: 'Approved',
    isPrivate: true,
    kpiDefinitionId: 'kdef_oee',
    kpiSeriesId: 'kser_oee_falkenberg_prod_2027',
    baseline: 72,
    target: 74,
    unit: '%',
    revision: 1,
  },
  {
    id: 'G_FAL_MAINT',
    unitId: 'dept_falkenberg_maint',
    parentGoalId: 'G_FAL_SITE',
    horizon: 'annual',
    year: '2027',
    title: 'Falkenberg Underhåll · Maskintillgänglighet',
    approval: 'Approved',
    isPrivate: false,
    revision: 1,
  },
];

// Separate selectable OEE/SMED scenario inside the same local example workspace
const OEE_SMED_GOALS: InjectedHierarchyGoal[] = [
  {
    id: 'G_SMED_ORG',
    unitId: 'org_koncern',
    horizon: 'strategic',
    year: '2027',
    endYear: '2029',
    ownerName: 'Henrik (VD · Koncern)',
    title: 'Koncernstrategi · 85 % OEE på 3 år',
    approval: 'Approved',
    isPrivate: false,
    kpiDefinitionId: 'kdef_oee',
    kpiSeriesId: 'kser_smed_oee_koncern_2027',
    baseline: 65,
    target: 85,
    unit: '%',
    planWhat: 'Lyfta koncernens OEE från 65 % till 85 % via standardiserade ställtider och stabil drift.',
    resources: 'Koncerngemensamt SMED-stöd och investeringsram',
    planDue: '2029-12-31',
    evaluation: 'Kvartalsvis ledningsgenomgång av anläggningsserier (ingen auto-snittning)',
    revision: 1,
  },
  {
    id: 'G_SMED_UPP',
    unitId: 'site_uppsala',
    parentGoalId: 'G_SMED_ORG',
    alignedStrategyGoalId: 'G_SMED_ORG',
    horizon: 'annual',
    year: '2027',
    ownerName: 'Henrik (VD · Koncern)',
    title: 'Uppsala · Årsmål OEE 75 % (från 65 %)',
    approval: 'Approved',
    isPrivate: false,
    kpiDefinitionId: 'kdef_oee',
    kpiSeriesId: 'kser_smed_oee_uppsala_2027',
    baseline: 65,
    target: 75,
    unit: '%',
    planWhat: 'Öka OEE i Uppsala från baslinje 65 % till 75 % under 2027.',
    resources: 'SMED-utbildning och underhållsfönster',
    planDue: '2027-12-31',
    evaluation: 'Månadsuppföljning OEE i Bowling Chart',
    revision: 1,
  },
  {
    id: 'G_SMED_PROD',
    unitId: 'dept_uppsala_prod',
    parentGoalId: 'G_SMED_UPP',
    alignedStrategyGoalId: 'G_SMED_ORG',
    horizon: 'annual',
    year: '2027',
    ownerName: 'Karin (Avdelningschef · Uppsala)',
    title: 'Uppsala Produktion · Ställtid 45 → 30 min med SMED',
    approval: 'Approved',
    isPrivate: false,
    kpiDefinitionId: 'kdef_changeover',
    kpiSeriesId: 'kser_smed_changeover_upp_prod_2027',
    baseline: 45,
    target: 30,
    unit: 'min',
    planWhat: 'Korta genomsnittlig ställtid på Linje 1 från 45 till 30 minuter med SMED.',
    resources: 'Verktygsvagn, förberedelsechecklista och 4 h/vecka för teamet',
    planDue: '2027-09-30',
    evaluation: 'Ställtid (drivmått) följs månadsvis; OEE (utfallsmått) följs separat.',
    revision: 1,
  },
  {
    id: 'G_SMED_FAL_PROD',
    unitId: 'dept_falkenberg_prod',
    parentGoalId: 'G_SMED_ORG',
    alignedStrategyGoalId: 'G_SMED_ORG',
    horizon: 'annual',
    year: '2027',
    ownerName: 'Avdelningschef Falkenberg',
    title: 'Falkenberg Produktion · Privat OEE-mål 74 %',
    approval: 'Approved',
    isPrivate: true,
    kpiDefinitionId: 'kdef_oee',
    kpiSeriesId: 'kser_smed_oee_fal_prod_2027',
    baseline: 72,
    target: 74,
    unit: '%',
    revision: 1,
  },
];

const INITIAL_LOCAL_TASKS: InjectedHierarchyTask[] = [
  {
    id: 'T_UPP_OWN',
    unitId: 'dept_uppsala_prod',
    assigneeUid: 'uid_upp_basic',
    title: 'Kalibrera verktygsvagn Linje 1 (Uppsala)',
    status: 'Open',
    due: '2027-02-12',
    updatedAt: '2027-02-01',
  },
  {
    id: 'T_UPP_OTHER',
    unitId: 'dept_uppsala_prod',
    assigneeUid: 'uid_colleague_upp',
    title: 'Kollegas uppgift i Uppsala Produktion',
    status: 'Open',
    due: '2027-02-15',
    updatedAt: '2027-02-01',
  },
  {
    id: 'T_FAL_OWN',
    unitId: 'dept_falkenberg_prod',
    assigneeUid: 'uid_fal_basic',
    title: 'Kontrollera tryckmätare Linje 2 (Falkenberg)',
    status: 'Open',
    due: '2027-02-13',
    updatedAt: '2027-02-01',
  },
  {
    id: 'T_FAL_BOTH',
    unitId: 'dept_falkenberg_prod',
    assigneeUid: 'uid_both_basic',
    title: 'Kontrollera ställchecklista (Falkenberg)',
    status: 'In progress',
    due: '2027-02-14',
    updatedAt: '2027-02-01',
  },
  {
    id: 'T_FAL_PRIV',
    unitId: 'dept_falkenberg_prod',
    assigneeUid: 'uid_fal_other',
    title: 'Intern åtgärd Falkenberg Produktion',
    status: 'Open',
    due: '2027-02-18',
    updatedAt: '2027-02-01',
  },
];

export const LOCAL_HIERARCHY_PULSE_CARDS: InjectedHierarchyPulseCard[] = [
  {
    id: 'PC_UPP_01',
    unitId: 'dept_uppsala_prod',
    title: 'Mikrostopp etikettering Uppsala',
    status: 'Team action',
    due: '2027-02-10',
  },
  {
    id: 'PC_FAL_01',
    unitId: 'dept_falkenberg_prod',
    title: 'Värmerelä stopp Falkenberg',
    status: 'Team action',
    due: '2027-02-11',
  },
];

export const LOCAL_HIERARCHY_KPI_DEFINITIONS: InjectedHierarchyKpiDefinition[] = [
  {
    id: 'kdef_oee',
    code: 'KPI-OEE',
    name: 'Overall Equipment Effectiveness (OEE)',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
  },
  {
    id: 'kdef_changeover',
    code: 'KPI-SMED',
    name: 'Ställtid / Changeover time',
    unit: 'min',
    direction: 'lower',
    tolerance: 2,
  },
];

const INITIAL_DEFAULT_KPI_SERIES: InjectedHierarchyKpiSeries[] = [
  {
    id: 'kser_oee_koncern_2027',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    definitionId: 'kdef_oee',
    unitId: 'org_koncern',
    year: '2027',
    isPrivate: false,
    targets: [76, 77, 78, 79, 80, 80, 80, 80, 80, 80, 80, 80],
    values: [74, 75, null, null, null, null, null, null, null, null, null, null],
  },
  {
    id: 'kser_oee_uppsala_prod_2027',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    definitionId: 'kdef_oee',
    unitId: 'dept_uppsala_prod',
    year: '2027',
    isPrivate: false,
    targets: [70, 71, 72, 73, 74, 75, 75, 75, 75, 75, 75, 75],
    values: [69, 71, null, null, null, null, null, null, null, null, null, null],
  },
  {
    id: 'kser_oee_falkenberg_prod_2027',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    definitionId: 'kdef_oee',
    unitId: 'dept_falkenberg_prod',
    year: '2027',
    isPrivate: true,
    targets: [72, 72, 73, 73, 74, 74, 74, 74, 74, 74, 74, 74],
    values: [75, 76, null, null, null, null, null, null, null, null, null, null],
  },
];

const INITIAL_SMED_KPI_SERIES: InjectedHierarchyKpiSeries[] = [
  {
    id: 'kser_smed_oee_koncern_2027',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    definitionId: 'kdef_oee',
    unitId: 'org_koncern',
    year: '2027',
    isPrivate: false,
    targets: [67, 69, 71, 73, 75, 76, 77, 78, 79, 80, 81, 82],
    values: [68, 71, null, null, null, null, null, null, null, null, null, null],
  },
  {
    id: 'kser_smed_oee_uppsala_2027',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    definitionId: 'kdef_oee',
    unitId: 'site_uppsala',
    year: '2027',
    isPrivate: false,
    targets: [67, 69, 70, 71, 72, 73, 74, 75, 75, 75, 75, 75],
    values: [68, 71, null, null, null, null, null, null, null, null, null, null],
  },
  {
    id: 'kser_smed_oee_upp_prod_2027',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    definitionId: 'kdef_oee',
    unitId: 'dept_uppsala_prod',
    year: '2027',
    isPrivate: false,
    targets: [68, 70, 71, 72, 73, 74, 75, 75, 75, 75, 75, 75],
    values: [68, 71, null, null, null, null, null, null, null, null, null, null],
  },
  {
    id: 'kser_smed_changeover_upp_prod_2027',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    definitionId: 'kdef_changeover',
    unitId: 'dept_uppsala_prod',
    year: '2027',
    isPrivate: false,
    targets: [40, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    values: [38, 35, null, null, null, null, null, null, null, null, null, null],
  },
  {
    id: 'kser_smed_oee_fal_prod_2027',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    definitionId: 'kdef_oee',
    unitId: 'dept_falkenberg_prod',
    year: '2027',
    isPrivate: true,
    targets: [72, 72, 73, 73, 74, 74, 74, 74, 74, 74, 74, 74],
    values: [75, 76, null, null, null, null, null, null, null, null, null, null],
  },
];

export interface LocalInitiativeRecord {
  unitId: string;
  initiative: Initiative;
}

export interface LocalProjectRecord {
  unitId: string;
  project: ProjectA3;
}

export interface LocalCatchballRecord {
  unitId: string;
  promptLabel: string;
  thread: CatchballThread;
}

export interface LocalBlockerRecord {
  unitId: string;
  blocker: EscalatedBlocker;
}

export interface LocalApprovalRecord {
  unitId: string;
  approval: GoalApproval;
}

export interface LocalNotificationIntent {
  id: string;
  at: string;
  channel: string;
  recipient: string;
  summary: string;
}

export interface LocalGoalRevision {
  id: string;
  goalId: string;
  revision: number;
  at: string;
  by: string;
  summary: string;
}

const INITIAL_DEFAULT_INITIATIVES: LocalInitiativeRecord[] = [
  {
    unitId: 'dept_uppsala_prod',
    initiative: {
      id: 'INIT_UPP_SMED',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_upp_dir',
      memberUids: ['uid_ceo', 'uid_upp_dir'],
      title: 'SMED-arbete Linje 1 (Uppsala Produktion)',
      owner: 'Karin (Avdelningschef · Uppsala)',
      goal: 'G_UPP_PROD_APP',
      status: 'On track',
      progress: 40,
      description: 'Minska omställningstid och mikrostopp på Linje 1 för att lyfta OEE.',
      sqdc: { S: 0, Q: 1, D: 2, C: 1 },
      valueStream: 'Linje 1',
      isBottleneck: true,
    },
  },
  {
    unitId: 'dept_falkenberg_prod',
    initiative: {
      id: 'INIT_FAL_CAL',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_ceo',
      memberUids: ['uid_ceo'],
      title: 'Kalibreringsstöd Linje 2 (Falkenberg Produktion)',
      owner: 'Avdelningschef Falkenberg',
      goal: 'G_FAL_PROD_PRIV',
      status: 'Planned',
      progress: 15,
      description: 'Stabiliserar tryck och temperatur i Falkenberg Produktion.',
      sqdc: { S: 0, Q: 2, D: 1, C: 0 },
      valueStream: 'Linje 2',
      isBottleneck: false,
    },
  },
];

const INITIAL_SMED_INITIATIVES: LocalInitiativeRecord[] = [
  {
    unitId: 'dept_uppsala_prod',
    initiative: {
      id: 'INIT_SMED_01',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_upp_dir',
      memberUids: ['uid_ceo', 'uid_upp_dir'],
      title: 'SMED · Sänk ställtid 45 → 30 min',
      owner: 'Karin (Avdelningschef · Uppsala)',
      goal: 'G_SMED_PROD',
      status: 'At risk',
      progress: 45,
      description: 'Separera internt och externt ställarbete samt införa standardiserad verktygsvagn.',
      sqdc: { S: 1, Q: 1, D: 2, C: 2 },
      valueStream: 'Uppsala Linje 1',
      isBottleneck: true,
    },
  },
];

const INITIAL_DEFAULT_PROJECTS: LocalProjectRecord[] = [
  {
    unitId: 'dept_uppsala_prod',
    project: {
      id: 'PRJ_LOCAL_01',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_upp_dir',
      memberUids: ['uid_ceo', 'uid_upp_dir'],
      title: 'A3 · Minska mikrostopp & ställtid Linje 1',
      initiative: 'INIT_UPP_SMED',
      owner: 'Karin (Avdelningschef · Uppsala)',
      status: 'On track',
      progress: 40,
      escalationTier: '5-Why',
      problem: 'Mikrostopp vid etikettering och långa verktygsbyten sänker OEE under årsmålet.',
      current: 'OEE jan 69 %, feb 71 % (mål feb 71 %)',
      target: 'OEE 75 % Q2–Q4 2027',
      root: 'Verktyg förbereds inne i maskinen under stopptid i stället för externt.',
      fiveWhys: [
        { level: 1, question: 'Varför sjunker OEE?', answer: 'Långa ställtider och mikrostopp.' },
        { level: 2, question: 'Varför tar ställtid lång tid?', answer: 'Operatörer hämtar verktyg under stopp.' },
        { level: 3, question: 'Varför saknas verktyg vid linjen?', answer: 'Ingen standardiserad ställvagn finns.' },
      ],
      counter: 'Inför färdigpackad verktygsvagn och extern förberedelsechecklista.',
      learning: 'Följ utfall i mars 2027 innan standardisering till Linje 2.',
    },
  },
];

const INITIAL_SMED_PROJECTS: LocalProjectRecord[] = [
  {
    unitId: 'dept_uppsala_prod',
    project: {
      id: 'PRJ_SMED_A3',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_upp_dir',
      memberUids: ['uid_ceo', 'uid_upp_dir'],
      title: 'A3 · SMED Linje 1 (45 → 30 min)',
      initiative: 'INIT_SMED_01',
      owner: 'Karin (Avdelningschef · Uppsala)',
      status: 'At risk',
      progress: 45,
      escalationTier: 'Full A3',
      problem: 'Ställtid i februari 2027 ligger på 35 min mot maxmål 30 min.',
      current: 'Baslinje 45 min → Jan 38 min → Feb 35 min (Avvikelse)',
      target: '≤ 30 min ställtid och 75 % OEE för Uppsala 2027',
      root: 'Interna justeringar görs fortfarande manuellt utan snabbfästen.',
      fiveWhys: [
        { level: 1, question: 'Varför är ställtiden 35 min?', answer: 'Skruvjustering av etiketteringshuvud tar 9 min.' },
        { level: 2, question: 'Varför görs det under stopp?', answer: 'Fasta distanser saknas.' },
        { level: 3, question: 'Varför saknas fasta distanser?', answer: 'Aldrig uppdaterat vid produktbyte.' },
      ],
      counter: 'Montera snabbfästen och färgkodade distanser samt verifiera effekt i mars 2027.',
      learning: 'Verifiera om ställtiden faller under 30 min (t.ex. 28 min = I fas).',
    },
  },
];

const INITIAL_DEFAULT_RELATIONS: MatrixRelation[] = [
  {
    id: 'REL_UPP_G_INIT',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_upp_dir',
    memberUids: ['uid_ceo', 'uid_upp_dir'],
    from: 'G_UPP_PROD_APP',
    to: 'INIT_UPP_SMED',
    strength: 2,
    note: 'Primärt initiativ för ställtid och OEE i Uppsala Produktion.',
  },
  {
    id: 'REL_UPP_INIT_KPI',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_upp_dir',
    memberUids: ['uid_ceo', 'uid_upp_dir'],
    from: 'INIT_UPP_SMED',
    to: 'kser_oee_uppsala_prod_2027',
    strength: 2,
    note: 'SMED-åtgärder driver OEE-ökning på Linje 1.',
  },
  {
    id: 'REL_FAL_G_INIT',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_ceo',
    memberUids: ['uid_ceo'],
    from: 'G_FAL_PROD_PRIV',
    to: 'INIT_FAL_CAL',
    strength: 2,
    note: 'Stödjer Falkenberg Produktions interna mål.',
  },
  {
    id: 'REL_FAL_INIT_KPI',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_ceo',
    memberUids: ['uid_ceo'],
    from: 'INIT_FAL_CAL',
    to: 'kser_oee_falkenberg_prod_2027',
    strength: 1,
    note: 'Indirekt bidrag till OEE Falkenberg.',
  },
];

const INITIAL_SMED_RELATIONS: MatrixRelation[] = [
  {
    id: 'REL_SMED_G_INIT',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_upp_dir',
    memberUids: ['uid_ceo', 'uid_upp_dir'],
    from: 'G_SMED_PROD',
    to: 'INIT_SMED_01',
    strength: 2,
    note: 'SMED är huvudinitiativ för att nå 30 min ställtid.',
  },
  {
    id: 'REL_SMED_INIT_CHGV',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_upp_dir',
    memberUids: ['uid_ceo', 'uid_upp_dir'],
    from: 'INIT_SMED_01',
    to: 'kser_smed_changeover_upp_prod_2027',
    strength: 2,
    note: 'Drivmått: direkt effekt på ställtid.',
  },
  {
    id: 'REL_SMED_INIT_OEE',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_upp_dir',
    memberUids: ['uid_ceo', 'uid_upp_dir'],
    from: 'INIT_SMED_01',
    to: 'kser_smed_oee_upp_prod_2027',
    strength: 1,
    note: 'Utfallsmått: kortare ställtid höjer OEE över tid.',
  },
];

const INITIAL_DEFAULT_KPI_OWNERS: KpiOwnerLink[] = [
  {
    id: 'KO_ORG_OEE',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_ceo',
    memberUids: ['uid_ceo'],
    kpi: 'kser_oee_koncern_2027',
    owner: 'Henrik (VD · Koncern)',
    strength: 2,
    note: 'Ansvarig för koncernmålet OEE.',
  },
  {
    id: 'KO_UPP_OEE_PRIM',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_upp_dir',
    memberUids: ['uid_ceo', 'uid_upp_dir'],
    kpi: 'kser_oee_uppsala_prod_2027',
    owner: 'Karin (Avdelningschef · Uppsala)',
    strength: 2,
    note: 'Primär ansvarig för Uppsala Produktion OEE.',
  },
  {
    id: 'KO_UPP_OEE_SUP',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_upp_dir',
    memberUids: ['uid_ceo', 'uid_upp_dir'],
    kpi: 'kser_oee_uppsala_prod_2027',
    owner: 'Maintenance Manager',
    strength: 1,
    note: 'Stödjande roll för tillgänglighet och reservdelar.',
  },
  {
    id: 'KO_FAL_OEE_PRIM',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_ceo',
    memberUids: ['uid_ceo'],
    kpi: 'kser_oee_falkenberg_prod_2027',
    owner: 'Avdelningschef Falkenberg',
    strength: 2,
    note: 'Primär ansvarig för Falkenberg Produktion OEE.',
  },
];

const INITIAL_SMED_KPI_OWNERS: KpiOwnerLink[] = [
  {
    id: 'KO_SMED_ORG',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_ceo',
    memberUids: ['uid_ceo'],
    kpi: 'kser_smed_oee_koncern_2027',
    owner: 'Henrik (VD · Koncern)',
    strength: 2,
  },
  {
    id: 'KO_SMED_UPP_CHGV',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_upp_dir',
    memberUids: ['uid_ceo', 'uid_upp_dir'],
    kpi: 'kser_smed_changeover_upp_prod_2027',
    owner: 'Karin (Avdelningschef · Uppsala)',
    strength: 2,
    note: 'Primär ägare av ställtid.',
  },
  {
    id: 'KO_SMED_UPP_CHGV_SUP',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_upp_dir',
    memberUids: ['uid_ceo', 'uid_upp_dir'],
    kpi: 'kser_smed_changeover_upp_prod_2027',
    owner: 'Maintenance Manager',
    strength: 1,
    note: 'Stöd för snabbfästen och verktygsstandard.',
  },
  {
    id: 'KO_SMED_UPP_OEE',
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_upp_dir',
    memberUids: ['uid_ceo', 'uid_upp_dir'],
    kpi: 'kser_smed_oee_upp_prod_2027',
    owner: 'Karin (Avdelningschef · Uppsala)',
    strength: 2,
  },
];

const INITIAL_DEFAULT_CATCHBALLS: LocalCatchballRecord[] = [
  {
    unitId: 'dept_uppsala_prod',
    promptLabel: 'Svara på förslaget om OEE 75 % (Uppsala Produktion)',
    thread: {
      id: 'CB_UPP_OEE',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_ceo',
      memberUids: ['uid_ceo', 'uid_upp_dir'],
      goal: 'G_UPP_PROD_APP',
      origin: 'General director',
      originUnitId: 'org_koncern',
      recipientUnitId: 'dept_uppsala_prod',
      recipientScope: 'Department: Production',
      recipientRole: 'Department director',
      status: 'Awaiting department',
      revision: 1,
      turn: 'Department director',
      proposal: {
        target: 75,
        resources: 'Ställtidsverktyg Linje 1 + 4 h/vecka för SMED-arbete',
        due: '2027-06-30',
        reason: 'Säkerställa att Uppsala Produktion når årsmålet OEE 75 % som stöd till koncernmålet 80 %.',
      },
      messages: [
        {
          id: 'MSG_UPP_1',
          by: 'General director',
          at: '2027-02-01',
          kind: 'Proposal',
          target: 75,
          resources: 'Ställtidsverktyg Linje 1 + 4 h/vecka för SMED-arbete',
          text: 'Förslag på målvärde OEE 75 % för Uppsala Produktion 2027.',
        },
      ],
    },
  },
  {
    unitId: 'dept_falkenberg_prod',
    promptLabel: 'Svara på förslaget om OEE 74 % (Falkenberg Produktion)',
    thread: {
      id: 'CB_FAL_OEE',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_ceo',
      memberUids: ['uid_ceo'],
      goal: 'G_FAL_PROD_PRIV',
      origin: 'General director',
      originUnitId: 'org_koncern',
      recipientUnitId: 'dept_falkenberg_prod',
      recipientScope: 'Department: Production',
      recipientRole: 'Department director',
      status: 'Awaiting department',
      revision: 1,
      turn: 'Department director',
      proposal: {
        target: 74,
        resources: 'Kalibreringsstöd Linje 2',
        due: '2027-06-30',
        reason: 'Förslag för Falkenberg Produktion (skilt från Uppsala).',
      },
      messages: [
        {
          id: 'MSG_FAL_1',
          by: 'General director',
          at: '2027-02-01',
          kind: 'Proposal',
          target: 74,
          resources: 'Kalibreringsstöd Linje 2',
          text: 'Förslag på målvärde OEE 74 % för Falkenberg Produktion 2027.',
        },
      ],
    },
  },
];

const INITIAL_SMED_CATCHBALLS: LocalCatchballRecord[] = [
  {
    unitId: 'dept_uppsala_prod',
    promptLabel: 'Förhandla SMED-mål: 30 min ställtid / OEE 75 % (Uppsala)',
    thread: {
      id: 'CB_SMED_OEE',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_ceo',
      memberUids: ['uid_ceo', 'uid_upp_dir'],
      goal: 'G_SMED_PROD',
      origin: 'General director',
      originUnitId: 'org_koncern',
      recipientUnitId: 'dept_uppsala_prod',
      recipientScope: 'Department: Production',
      recipientRole: 'Department director',
      status: 'Awaiting department',
      revision: 1,
      turn: 'Department director',
      proposal: {
        target: 30,
        resources: 'Snabbfästen + 4 h/vecka SMED-workshop',
        due: '2027-09-30',
        reason: 'Nås 30 min ställtid ger det förutsättningar för Uppsala årsmål 75 % OEE.',
      },
      messages: [
        {
          id: 'MSG_SMED_1',
          by: 'General director',
          at: '2027-02-01',
          kind: 'Proposal',
          target: 30,
          resources: 'Snabbfästen + 4 h/vecka SMED-workshop',
          text: 'Förslag: sänk ställtid från 45 till 30 min senast september 2027.',
        },
      ],
    },
  },
];

const INITIAL_DEFAULT_BLOCKERS: LocalBlockerRecord[] = [
  {
    unitId: 'dept_uppsala_prod',
    blocker: {
      id: 'BLK_UPP_01',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_upp_dir',
      memberUids: ['uid_ceo', 'uid_upp_dir'],
      targetType: 'goal',
      targetId: 'G_UPP_PROD_APP',
      scope: 'Department: Production',
      category: 'Technical',
      severity: 'High',
      status: 'Open',
      owner: 'Karin (Avdelningschef · Uppsala)',
      summary: 'Återkommande mikrostopp vid etikettering Linje 1 (Uppsala Produktion)',
      neededAction: 'Justera sensorkalibrering och verifiera reservdelsbyte tillsammans med underhåll',
      createdAt: '2027-02-02',
    } as EscalatedBlocker,
  },
  {
    unitId: 'dept_falkenberg_prod',
    blocker: {
      id: 'BLK_FAL_01',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_ceo',
      memberUids: ['uid_ceo'],
      targetType: 'goal',
      targetId: 'G_FAL_PROD_PRIV',
      scope: 'Department: Production',
      category: 'Supplier',
      severity: 'Medium',
      status: 'Open',
      owner: 'Avdelningschef Falkenberg',
      summary: 'Reservdelsleverans försenad till värmerelä (Falkenberg Produktion)',
      neededAction: 'Bekräfta ersättningsleverans från reservdelsleverantör för Linje 2',
      createdAt: '2027-02-02',
    } as EscalatedBlocker,
  },
];

const INITIAL_SMED_BLOCKERS: LocalBlockerRecord[] = [
  {
    unitId: 'dept_uppsala_prod',
    blocker: {
      id: 'BLK_SMED_01',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_upp_dir',
      memberUids: ['uid_ceo', 'uid_upp_dir'],
      targetType: 'kpi',
      targetId: 'kser_smed_changeover_upp_prod_2027',
      scope: 'Department: Production',
      category: 'Off-track KPI',
      severity: 'Critical',
      status: 'Open',
      owner: 'Karin (Avdelningschef · Uppsala)',
      summary: 'Ställtid februari 35 min mot maxmål 30 min (avvikelse +5 min)',
      neededAction: 'Montera snabbfästen på etiketteringshuvud och verifiera effekt i mars 2027',
      createdAt: '2027-02-20',
    } as EscalatedBlocker,
  },
];

export interface LocalHierarchySessionState {
  scenario: LocalExampleScenario;
  goals: InjectedHierarchyGoal[];
  kpiDefinitions: InjectedHierarchyKpiDefinition[];
  tasks: InjectedHierarchyTask[];
  kpiSeries: InjectedHierarchyKpiSeries[];
  initiatives: LocalInitiativeRecord[];
  projects: LocalProjectRecord[];
  relations: MatrixRelation[];
  kpiOwners: KpiOwnerLink[];
  catchballs: LocalCatchballRecord[];
  approvals: LocalApprovalRecord[];
  blockers: LocalBlockerRecord[];
  reviews: PdcaReview[];
  kpiCorrectionHistory: KpiCorrectionEntry[];
  notificationIntents: LocalNotificationIntent[];
  goalRevisions: LocalGoalRevision[];
  reportingYear: string;
  reportingMonth: number;
  changeCount: number;
}

function cloneGoals(goals: InjectedHierarchyGoal[]): InjectedHierarchyGoal[] {
  return goals.map((g) => ({ ...g }));
}

function cloneSeries(series: InjectedHierarchyKpiSeries[]): InjectedHierarchyKpiSeries[] {
  return series.map((s) => ({
    ...s,
    targets: [...s.targets],
    values: [...s.values],
  }));
}

function cloneCatchballs(cbs: LocalCatchballRecord[]): LocalCatchballRecord[] {
  return cbs.map((c) => ({
    unitId: c.unitId,
    promptLabel: c.promptLabel,
    thread: {
      ...c.thread,
      proposal: { ...c.thread.proposal },
      messages: c.thread.messages.map((m) => ({ ...m })),
    },
  }));
}

function cloneBlockers(bs: LocalBlockerRecord[]): LocalBlockerRecord[] {
  return bs.map((b) => ({ unitId: b.unitId, blocker: { ...b.blocker } }));
}

function cloneInitiatives(inits: LocalInitiativeRecord[]): LocalInitiativeRecord[] {
  return inits.map((x) => ({
    unitId: x.unitId,
    initiative: { ...x.initiative, sqdc: { ...x.initiative.sqdc } },
  }));
}

function cloneProjects(projs: LocalProjectRecord[]): LocalProjectRecord[] {
  return projs.map((x) => ({
    unitId: x.unitId,
    project: {
      ...x.project,
      fiveWhys: (x.project.fiveWhys || []).map((w) => ({ ...w })),
    },
  }));
}

export function createInitialLocalHierarchyState(
  scenario: LocalExampleScenario = 'default_9'
): LocalHierarchySessionState {
  if (scenario === 'oee_smed') {
    return {
      scenario: 'oee_smed',
      goals: cloneGoals(OEE_SMED_GOALS),
      kpiDefinitions: LOCAL_HIERARCHY_KPI_DEFINITIONS.map((d) => ({ ...d })),
      tasks: INITIAL_LOCAL_TASKS.map((t) => ({ ...t })),
      kpiSeries: cloneSeries(INITIAL_SMED_KPI_SERIES),
      initiatives: cloneInitiatives(INITIAL_SMED_INITIATIVES),
      projects: cloneProjects(INITIAL_SMED_PROJECTS),
      relations: INITIAL_SMED_RELATIONS.map((r) => ({ ...r })),
      kpiOwners: INITIAL_SMED_KPI_OWNERS.map((o) => ({ ...o })),
      catchballs: cloneCatchballs(INITIAL_SMED_CATCHBALLS),
      approvals: [],
      blockers: cloneBlockers(INITIAL_SMED_BLOCKERS),
      reviews: [
        {
          id: 'REV_SMED_2027_02',
          workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
          ownerUid: 'uid_upp_dir',
          memberUids: ['uid_ceo', 'uid_upp_dir'],
          title: 'PDCA-genomgång SMED & OEE · Feb 2027',
          date: '2027-02-20',
          scope: 'Department: Production',
          notes: 'Ställtid ligger på 35 min (mål ≤ 30 min). Beslutad åtgärd följs upp i mars.',
          decisions: [
            {
              text: 'Montera snabbfästen och mät ny ställtid i mars 2027',
              owner: 'Karin (Avdelningschef · Uppsala)',
              due: '2027-03-15',
              status: 'Open',
              linkedType: 'kpi',
              linkedId: 'kser_smed_changeover_upp_prod_2027',
            },
          ],
        },
      ],
      kpiCorrectionHistory: [],
      notificationIntents: [],
      goalRevisions: [],
      reportingYear: DEFAULT_EXAMPLE_PERIOD.year,
      reportingMonth: DEFAULT_EXAMPLE_PERIOD.monthIndex,
      changeCount: 0,
    };
  }

  return {
    scenario: 'default_9',
    goals: cloneGoals(LOCAL_HIERARCHY_GOALS),
    kpiDefinitions: LOCAL_HIERARCHY_KPI_DEFINITIONS.map((d) => ({ ...d })),
    tasks: INITIAL_LOCAL_TASKS.map((t) => ({ ...t })),
    kpiSeries: cloneSeries(INITIAL_DEFAULT_KPI_SERIES),
    initiatives: cloneInitiatives(INITIAL_DEFAULT_INITIATIVES),
    projects: cloneProjects(INITIAL_DEFAULT_PROJECTS),
    relations: INITIAL_DEFAULT_RELATIONS.map((r) => ({ ...r })),
    kpiOwners: INITIAL_DEFAULT_KPI_OWNERS.map((o) => ({ ...o })),
    catchballs: cloneCatchballs(INITIAL_DEFAULT_CATCHBALLS),
    approvals: [],
    blockers: cloneBlockers(INITIAL_DEFAULT_BLOCKERS),
    reviews: [
      {
        id: 'REV_UPP_2027_02',
        workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
        ownerUid: 'uid_local_admin',
        memberUids: ['uid_ceo', 'uid_upp_dir'],
        title: 'Månadsgenomgång PDCA · Produktion',
        date: '2027-02-15',
        scope: 'Department: Production',
        notes: 'Uppföljning av OEE-utfall, ställtidsmål och aktiva avdelningshinder.',
        decisions: [
          {
            text: 'Följ upp mikrostopp etikettering Linje 1 med underhåll',
            owner: 'Karin (Avdelningschef · Uppsala)',
            due: '2027-02-20',
            status: 'Open',
          },
        ],
      },
    ],
    kpiCorrectionHistory: [],
    notificationIntents: [],
    goalRevisions: [],
    reportingYear: DEFAULT_EXAMPLE_PERIOD.year,
    reportingMonth: DEFAULT_EXAMPLE_PERIOD.monthIndex,
    changeCount: 0,
  };
}

function normalizeLoadedSessionState(
  parsed: Partial<LocalHierarchySessionState>,
  scenarioOverride?: LocalExampleScenario
): LocalHierarchySessionState {
  const scenario: LocalExampleScenario =
    scenarioOverride ?? (parsed?.scenario === 'oee_smed' ? 'oee_smed' : 'default_9');
  const fallback = createInitialLocalHierarchyState(scenario);
  if (
    Array.isArray(parsed?.tasks) &&
    Array.isArray(parsed?.kpiSeries) &&
    Array.isArray(parsed?.catchballs) &&
    Array.isArray(parsed?.blockers)
  ) {
    return {
      scenario,
      goals: Array.isArray(parsed.goals) && parsed.goals.length > 0 ? parsed.goals : fallback.goals,
      kpiDefinitions:
        Array.isArray(parsed.kpiDefinitions) && parsed.kpiDefinitions.length > 0
          ? parsed.kpiDefinitions
          : fallback.kpiDefinitions,
      tasks: parsed.tasks,
      kpiSeries: parsed.kpiSeries,
      initiatives: Array.isArray(parsed.initiatives) ? parsed.initiatives : fallback.initiatives,
      projects: Array.isArray(parsed.projects) ? parsed.projects : fallback.projects,
      relations: Array.isArray(parsed.relations) ? parsed.relations : fallback.relations,
      kpiOwners: Array.isArray(parsed.kpiOwners) ? parsed.kpiOwners : fallback.kpiOwners,
      catchballs: parsed.catchballs,
      approvals: Array.isArray(parsed.approvals) ? parsed.approvals : fallback.approvals,
      blockers: parsed.blockers,
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : fallback.reviews,
      kpiCorrectionHistory: Array.isArray(parsed.kpiCorrectionHistory)
        ? parsed.kpiCorrectionHistory
        : [],
      notificationIntents: Array.isArray(parsed.notificationIntents)
        ? parsed.notificationIntents
        : [],
      goalRevisions: Array.isArray(parsed.goalRevisions) ? parsed.goalRevisions : [],
      reportingYear:
        typeof parsed.reportingYear === 'string' && /^\d{4}$/.test(parsed.reportingYear)
          ? parsed.reportingYear
          : fallback.reportingYear,
      reportingMonth:
        typeof parsed.reportingMonth === 'number' &&
        parsed.reportingMonth >= 0 &&
        parsed.reportingMonth <= 11
          ? parsed.reportingMonth
          : fallback.reportingMonth,
      changeCount: Number(parsed.changeCount || 0),
    };
  }
  return fallback;
}

export interface LocalHierarchyScenarioBundle {
  activeScenario: LocalExampleScenario;
  scenarios: Record<LocalExampleScenario, LocalHierarchySessionState>;
}

export function createInitialLocalHierarchyBundle(
  activeScenario: LocalExampleScenario = 'default_9'
): LocalHierarchyScenarioBundle {
  return {
    activeScenario,
    scenarios: {
      default_9: createInitialLocalHierarchyState('default_9'),
      oee_smed: createInitialLocalHierarchyState('oee_smed'),
    },
  };
}

/**
 * Loads independent persisted state for BOTH local scenarios ('default_9' and 'oee_smed')
 * so switching between scenarios never overwrites saved edits.
 * Migrates gracefully from legacy v1 single-scenario storage.
 */
export function loadLocalHierarchyBundle(): LocalHierarchyScenarioBundle {
  const defaults = createInitialLocalHierarchyBundle('default_9');
  try {
    if (typeof sessionStorage !== 'undefined') {
      const rawV2 = sessionStorage.getItem(LOCAL_HIERARCHY_BUNDLE_KEY);
      if (rawV2) {
        const parsed = JSON.parse(rawV2) as Partial<LocalHierarchyScenarioBundle>;
        const activeScenario: LocalExampleScenario =
          parsed?.activeScenario === 'oee_smed' ? 'oee_smed' : 'default_9';
        return {
          activeScenario,
          scenarios: {
            default_9: parsed?.scenarios?.default_9
              ? normalizeLoadedSessionState(parsed.scenarios.default_9, 'default_9')
              : defaults.scenarios.default_9,
            oee_smed: parsed?.scenarios?.oee_smed
              ? normalizeLoadedSessionState(parsed.scenarios.oee_smed, 'oee_smed')
              : defaults.scenarios.oee_smed,
          },
        };
      }
      // Backwards-compatible migration from legacy single-scenario key
      const rawV1 = sessionStorage.getItem(LOCAL_HIERARCHY_SESSION_KEY);
      if (rawV1) {
        const parsed = JSON.parse(rawV1) as Partial<LocalHierarchySessionState>;
        const migrated = normalizeLoadedSessionState(parsed);
        return {
          activeScenario: migrated.scenario,
          scenarios: {
            ...defaults.scenarios,
            [migrated.scenario]: migrated,
          },
        };
      }
    }
  } catch {
    // Fallback to clean initial bundle
  }
  return defaults;
}

export function saveLocalHierarchyBundle(bundle: LocalHierarchyScenarioBundle): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(LOCAL_HIERARCHY_BUNDLE_KEY, JSON.stringify(bundle));
      // Keep v1 updated with active scenario for any legacy readers
      const active = bundle.scenarios[bundle.activeScenario];
      if (active) {
        sessionStorage.setItem(LOCAL_HIERARCHY_SESSION_KEY, JSON.stringify(active));
      }
    }
  } catch {
    // Ignore storage unavailability
  }
}

export function clearLocalHierarchySessionState(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(LOCAL_HIERARCHY_BUNDLE_KEY);
      sessionStorage.removeItem(LOCAL_HIERARCHY_SESSION_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
}

const LEGACY_LOCAL_DEMO_KEYS = [
  LOCAL_HIERARCHY_BUNDLE_KEY,
  LOCAL_HIERARCHY_SESSION_KEY,
  'safeqms_local_hierarchy_active_v1',
  'safeqms_local_hierarchy_persona_v1',
];

function purgeStorageKeys(store: Storage | undefined): void {
  if (!store) return;
  for (const key of LEGACY_LOCAL_DEMO_KEYS) {
    store.removeItem(key);
  }
  const prefixedToRemove: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (
      k &&
      (k.startsWith(`safeqms_xmatrix_ui_${LOCAL_HIERARCHY_WORKSPACE_ID}`) ||
        k.startsWith(`safeqms_kpi_draft_${LOCAL_HIERARCHY_WORKSPACE_ID}`))
    ) {
      prefixedToRemove.push(k);
    }
  }
  for (const k of prefixedToRemove) {
    store.removeItem(k);
  }
}

/**
 * Purges any previously saved local example/demo session keys from sessionStorage and localStorage
 * so returning users cleanly land on sign-in or their authorized real workspace.
 */
export function purgeLegacyLocalDemoSession(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      purgeStorageKeys(sessionStorage);
    }
  } catch {
    // Ignore storage unavailability
  }
  try {
    if (typeof localStorage !== 'undefined') {
      purgeStorageKeys(localStorage);
    }
  } catch {
    // Ignore storage unavailability
  }
}

/**
 * Resolves a safe authorized real workspace ID, strictly excluding the removed local example workspace ID.
 */
export function resolveAuthorizedRealWorkspaceId(
  workspaces: Array<{ id: string }>,
  preferredId?: string | null
): string {
  const realWorkspaces = workspaces.filter((w) => !isLocalHierarchyWorkspaceId(w.id));
  if (preferredId && !isLocalHierarchyWorkspaceId(preferredId)) {
    const match = realWorkspaces.find((w) => w.id === preferredId);
    if (match) return match.id;
  }
  return realWorkspaces[0]?.id || '';
}

/**
 * Safely loads persisted session state, migrating older sessions that lack newer fields
 * without throwing or losing user progress.
 */
export function loadLocalHierarchySessionState(): LocalHierarchySessionState {
  const bundle = loadLocalHierarchyBundle();
  return bundle.scenarios[bundle.activeScenario];
}

export function saveLocalHierarchySessionState(state: LocalHierarchySessionState): void {
  const bundle = loadLocalHierarchyBundle();
  saveLocalHierarchyBundle({
    activeScenario: state.scenario,
    scenarios: {
      ...bundle.scenarios,
      [state.scenario]: state,
    },
  });
}

export function getLocalPersonaByUid(uid: string): LocalHierarchyPersonaOption {
  return LOCAL_HIERARCHY_PERSONAS.find((p) => p.uid === uid) || LOCAL_HIERARCHY_PERSONAS[0];
}

function unitToLegacyLevel(unit: OrgUnit | undefined): StrategicGoal['level'] {
  if (!unit) return 'Organization';
  if (unit.legacyScopeKey) return unit.legacyScopeKey;
  if (unit.kind === 'organization') return 'Organization';
  if (unit.kind === 'site') return `Site: ${unit.name}`;
  return `Department: ${unit.name}`;
}

function nowIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

let localIdSeq = 1;
function nextLocalId(prefix: string): string {
  localIdSeq += 1;
  return `${prefix}_${Date.now().toString(36).toUpperCase()}_${localIdSeq.toString(36).toUpperCase()}`;
}

// -----------------------------------------------------------------------------
// Pure local state mutation helpers (action-boundary ID permission checks)
// -----------------------------------------------------------------------------

export interface LocalApprovalConflict {
  kind: 'pending_draft' | 'pending_catchball_approval';
  conflictingFields: string[];
  existingApprovalId?: string;
  existingRevision?: number;
  existingTarget?: number;
  existingResources?: string;
  proposedTarget?: number;
  proposedResources?: string;
}

const CONTROLLED_GOAL_FIELDS: ReadonlyArray<keyof GoalProposedSnapshot> = [
  'title',
  'horizon',
  'year',
  'endYear',
  'parentGoalId',
  'alignedStrategyGoalId',
  'baseline',
  'target',
  'unit',
  'ownerName',
  'kpiSeriesId',
  'kpiDefinitionId',
  'planWhat',
  'resources',
  'planDue',
  'evaluation',
  'isPrivate',
];

function snapshotFromGoal(goal: InjectedHierarchyGoal): GoalProposedSnapshot {
  return {
    title: goal.title,
    horizon: goal.horizon || 'annual',
    year: goal.year,
    endYear: goal.endYear,
    parentGoalId: goal.parentGoalId || undefined,
    alignedStrategyGoalId: goal.alignedStrategyGoalId || undefined,
    baseline: goal.baseline,
    target: goal.target,
    unit: goal.unit,
    ownerName: goal.ownerName,
    kpiSeriesId: goal.kpiSeriesId || undefined,
    kpiDefinitionId: goal.kpiDefinitionId || undefined,
    planWhat: goal.planWhat,
    resources: goal.resources,
    planDue: goal.planDue,
    evaluation: goal.evaluation,
    isPrivate: Boolean(goal.isPrivate),
  };
}

function approvedSnapshotFromGoal(
  goal: InjectedHierarchyGoal,
  revision: number,
  approvedBy?: string,
  approvedAt?: string,
  provenance: ApprovedGoalSnapshot['provenance'] = 'reconstructed_historical'
): ApprovedGoalSnapshot {
  const snap = snapshotFromGoal(goal);
  return {
    revision,
    ...snap,
    approvedBy,
    approvedAt,
    provenance,
  };
}

function cloneProposedSnapshot(snap: GoalProposedSnapshot): GoalProposedSnapshot {
  return {
    title: snap.title,
    horizon: snap.horizon,
    year: snap.year,
    endYear: snap.endYear,
    parentGoalId: snap.parentGoalId || undefined,
    alignedStrategyGoalId: snap.alignedStrategyGoalId || undefined,
    baseline: snap.baseline,
    target: snap.target,
    unit: snap.unit,
    ownerName: snap.ownerName,
    kpiSeriesId: snap.kpiSeriesId || undefined,
    kpiDefinitionId: snap.kpiDefinitionId || undefined,
    planWhat: snap.planWhat,
    resources: snap.resources,
    planDue: snap.planDue,
    evaluation: snap.evaluation,
    isPrivate: snap.isPrivate !== undefined ? Boolean(snap.isPrivate) : undefined,
  };
}

function normalizeControlledValue(val: unknown): unknown {
  if (val === '' || val === null || val === undefined) return undefined;
  return val;
}

function diffControlledFields(a: Partial<GoalProposedSnapshot>, b: Partial<GoalProposedSnapshot>): string[] {
  const changed: string[] = [];
  for (const field of CONTROLLED_GOAL_FIELDS) {
    if (normalizeControlledValue(a[field]) !== normalizeControlledValue(b[field])) {
      changed.push(field);
    }
  }
  return changed;
}

function approvalToProposedSnapshot(goal: InjectedHierarchyGoal, approval: GoalApproval): GoalProposedSnapshot {
  if (approval.proposedSnapshot) {
    return cloneProposedSnapshot(approval.proposedSnapshot);
  }
  // Legacy fallback: overlay ONLY explicit approval fields onto the active goal (NEVER pendingRevision.changes)
  const base = snapshotFromGoal(goal);
  return {
    ...base,
    ...(approval.proposedTarget !== undefined ? { target: approval.proposedTarget } : {}),
    ...(approval.proposedResources !== undefined ? { resources: approval.proposedResources } : {}),
  };
}

export function applyLocalSaveGoal(
  state: LocalHierarchySessionState,
  persona: LocalHierarchyPersonaOption,
  input: {
    id?: string;
    unitId: string;
    title: string;
    horizon: 'strategic' | 'annual';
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
  },
  options?: { reconcile?: 'supersede_catchball_approval' }
): {
  ok: true;
  next: LocalHierarchySessionState;
  id: string;
  pendingApproval?: boolean;
  pendingRevision?: number;
} | {
  ok: false;
  error: string;
  conflict?: LocalApprovalConflict;
} {
  const index = buildOrgHierarchyIndex(LOCAL_ORG_UNITS);
  if (!canRolePlanInUnit({ role: persona.safeqmsRole, unitId: input.unitId, assignedUnitIds: persona.assignedUnitIds, index })) {
    return { ok: false, error: 'Saknar behörighet att planera i vald enhet.' };
  }
  const cleanTitle = input.title.trim();
  if (!cleanTitle) {
    return { ok: false, error: 'Ange en tydlig måltitel.' };
  }
  const existing = input.id ? state.goals.find((g) => g.id === input.id) : undefined;
  if (existing && !canRolePlanInUnit({ role: persona.safeqmsRole, unitId: existing.unitId, assignedUnitIds: persona.assignedUnitIds, index })) {
    return { ok: false, error: 'Saknar behörighet att ändra detta mål.' };
  }
  const goalId = existing ? existing.id : nextLocalId('G_LOC');

  const access = resolvePrincipalUnitAccess(index, {
    uid: persona.uid,
    role: persona.safeqmsRole,
    assignedUnitIds: persona.assignedUnitIds,
  });
  const allowedReadable = new Set<string>([
    ...access.directReadableUnitIds,
    ...persona.assignedUnitIds.flatMap((uid) => getUnitAncestors(index, uid).map((a) => a.id)),
  ]);

  const parentCheck = validateGoalParentLink({
    goalId,
    parentGoalId: input.parentGoalId,
    allGoals: state.goals,
    authorizedReadableUnitIds: allowedReadable,
    hasOrgWideAccess: access.hasOrgWideAccess,
  });
  if (!parentCheck.ok) return { ok: false, error: parentCheck.messageSv || parentCheck.messageEn || 'Ogiltig överordnad länk.' };

  const stratCheck = validateStrategicAlignmentLink({
    goalId,
    alignedStrategyGoalId: input.alignedStrategyGoalId,
    allGoals: state.goals,
  });
  if (!stratCheck.ok) return { ok: false, error: stratCheck.messageSv || stratCheck.messageEn || 'Ogiltig strategikoppling.' };

  const year = input.year || state.reportingYear;
  if (input.kpiSeriesId) {
    const kpiCheck = validateExplicitKpiBinding({
      goalUnitId: input.unitId,
      goalYear: year,
      kpiSeriesId: input.kpiSeriesId,
      definitions: state.kpiDefinitions,
      series: state.kpiSeries,
    });
    if (!kpiCheck.ok) return { ok: false, error: kpiCheck.messageSv || kpiCheck.messageEn || 'Ogiltig KPI-koppling.' };
  }

  const linkedSer = input.kpiSeriesId ? state.kpiSeries.find((s) => s.id === input.kpiSeriesId) : undefined;
  const resolvedEndYear = input.endYear || (input.horizon === 'strategic' ? String(Number(year) + 2) : year);
  const resolvedOwner = input.ownerName?.trim() || existing?.ownerName || persona.displayName;
  const resolvedPlanWhat = input.planWhat ?? existing?.planWhat;
  const resolvedResources = input.resources ?? existing?.resources;
  const resolvedPlanDue = input.planDue ?? existing?.planDue;
  const resolvedEvaluation = input.evaluation ?? existing?.evaluation;
  const resolvedPrivate = input.isPrivate ?? existing?.isPrivate ?? false;

  // Protect already-approved goals: keep approved revision active and save requested change as a pending revision draft
  if (existing && existing.approval === 'Approved') {
    const activeBaseSnap = snapshotFromGoal(existing);
    const proposedDraftSnap: GoalProposedSnapshot = {
      title: cleanTitle,
      horizon: input.horizon,
      year,
      endYear: resolvedEndYear,
      parentGoalId: input.parentGoalId || undefined,
      alignedStrategyGoalId: input.alignedStrategyGoalId || undefined,
      baseline: input.baseline,
      target: input.target,
      unit: input.unit ?? existing.unit,
      ownerName: resolvedOwner,
      kpiSeriesId: input.kpiSeriesId || undefined,
      kpiDefinitionId: linkedSer?.definitionId || existing.kpiDefinitionId,
      planWhat: resolvedPlanWhat,
      resources: resolvedResources,
      planDue: resolvedPlanDue,
      evaluation: resolvedEvaluation,
      isPrivate: resolvedPrivate,
    };

    if (diffControlledFields(activeBaseSnap, proposedDraftSnap).length === 0) {
      return { ok: true, id: goalId, next: state };
    }

    // Check for competing Pending Catchball approval so we never silently override negotiated values
    const pendingCbApproval = state.approvals.find(
      (a) => a.approval.goal === goalId && a.approval.status === 'Pending' && (a.approval.source === 'catchball' || Boolean(a.approval.catchballId))
    );
    if (pendingCbApproval) {
      const cbSnap = approvalToProposedSnapshot(existing, pendingCbApproval.approval);
      const conflictFields = diffControlledFields(cbSnap, proposedDraftSnap);
      if (conflictFields.length > 0 && options?.reconcile !== 'supersede_catchball_approval') {
        return {
          ok: false,
          error: `Det finns ett väntande Catchball-godkännande med avvikande värden (${conflictFields.join(', ')}). Åtgärda konflikten uttryckligen innan nytt ändringsutkast sparas.`,
          conflict: {
            kind: 'pending_catchball_approval',
            conflictingFields: conflictFields,
            existingApprovalId: pendingCbApproval.approval.id,
            existingRevision: pendingCbApproval.approval.revision,
            existingTarget: cbSnap.target,
            existingResources: cbSnap.resources,
            proposedTarget: proposedDraftSnap.target,
            proposedResources: proposedDraftSnap.resources,
          },
        };
      }
    }

    const activeRev = existing.revision || 1;
    const maxPendingAprRev = state.approvals
      .filter((a) => a.approval.goal === goalId && a.approval.status === 'Pending')
      .reduce((m, a) => Math.max(m, a.approval.revision || 0), 0);
    const baseNextRev = Math.max(activeRev, existing.pendingRevision?.revision || 0, maxPendingAprRev) + 1;
    const today = nowIsoDate();
    // Never fabricate historical approver identity or approval date from ownerName or current date
    const preservedSnapshot =
      existing.approvedSnapshot ||
      approvedSnapshotFromGoal(existing, activeRev, undefined, undefined, 'reconstructed_historical');
    const pendingGoal: InjectedHierarchyGoal = {
      ...existing,
      approvedSnapshot: preservedSnapshot,
      pendingRevision: {
        revision: baseNextRev,
        status: 'Pending',
        requestedBy: persona.displayName,
        requestedAt: today,
        changes: cloneProposedSnapshot(proposedDraftSnap),
      },
    };

    const approvalId = `${nextLocalId('APR_REV')}_${baseNextRev}`;
    const supersededRows = state.approvals.filter((a) => a.approval.goal === goalId && a.approval.status === 'Pending');
    const lastSupersededId = supersededRows[supersededRows.length - 1]?.approval.id;
    const supersededApprovals = state.approvals.map((a) =>
      a.approval.goal === goalId && a.approval.status === 'Pending'
        ? {
            ...a,
            approval: {
              ...a.approval,
              status: 'Superseded' as const,
              resolvedAt: today,
              supersededReason: `Ersatt av nytt ändringsutkast rev ${baseNextRev} (${proposedDraftSnap.target ?? '—'} ${proposedDraftSnap.unit ?? ''})`,
            },
          }
        : a
    );
    const newApproval: GoalApproval = {
      id: approvalId,
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: persona.uid,
      memberUids: ['uid_ceo', persona.uid],
      goal: goalId,
      source: 'draft',
      baseApprovedRevision: activeRev,
      requester: persona.displayName,
      approver: 'General director',
      status: 'Pending',
      date: today,
      proposedTarget: proposedDraftSnap.target,
      proposedResources: proposedDraftSnap.resources,
      currentSnapshot: cloneProposedSnapshot(activeBaseSnap),
      proposedSnapshot: cloneProposedSnapshot(proposedDraftSnap),
      supersedesApprovalId: lastSupersededId,
      revision: baseNextRev,
      comment: `Begärd ändring från ${existing.target ?? '—'} till ${proposedDraftSnap.target ?? '—'} ${proposedDraftSnap.unit ?? ''} (rev ${activeRev} gäller tills godkänt).`,
    };

    const extraRevisions = pendingCbApproval
      ? [
          {
            id: nextLocalId('GREV'),
            goalId,
            revision: baseNextRev,
            at: today,
            by: persona.displayName,
            summary: `Uttrycklig avstämning: Catchball-godkännande rev ${pendingCbApproval.approval.revision ?? '—'} (${pendingCbApproval.approval.proposedTarget ?? '—'} ${existing.unit ?? ''}) ersattes av ändringsutkast rev ${baseNextRev} (${proposedDraftSnap.target ?? '—'} ${proposedDraftSnap.unit ?? ''}).`,
          },
        ]
      : [];

    return {
      ok: true,
      id: goalId,
      pendingApproval: true,
      pendingRevision: baseNextRev,
      next: {
        ...state,
        goals: state.goals.map((g) => (g.id === goalId ? pendingGoal : g)),
        approvals: [...supersededApprovals, { unitId: existing.unitId, approval: newApproval }],
        goalRevisions: [
          ...state.goalRevisions,
          ...extraRevisions,
          {
            id: nextLocalId('GREV'),
            goalId,
            revision: baseNextRev,
            at: today,
            by: persona.displayName,
            summary: `Begärde ändring (utkast rev ${baseNextRev}): "${cleanTitle}" (${proposedDraftSnap.target ?? '—'} ${proposedDraftSnap.unit ?? ''}). Tidigare godkänt mål rev ${activeRev} (${existing.target ?? '—'} ${existing.unit ?? ''}) fortsätter gälla.`,
          },
        ],
        notificationIntents: [
          {
            id: nextLocalId('NTF'),
            at: new Date().toISOString(),
            channel: 'local-only',
            recipient: 'General director',
            summary: `Nytt ändringsutkast rev ${baseNextRev} för godkänt mål "${cleanTitle}" inväntar godkännande.`,
          },
          ...state.notificationIntents,
        ],
        changeCount: state.changeCount + 1,
      },
    };
  }

  const nextRevision = (existing?.revision || 0) + 1;
  const nextGoal: InjectedHierarchyGoal = {
    id: goalId,
    unitId: input.unitId,
    title: cleanTitle,
    horizon: input.horizon,
    year,
    endYear: resolvedEndYear,
    parentGoalId: input.parentGoalId || undefined,
    alignedStrategyGoalId: input.alignedStrategyGoalId || undefined,
    baseline: input.baseline,
    target: input.target,
    unit: input.unit,
    ownerName: resolvedOwner,
    kpiSeriesId: input.kpiSeriesId || undefined,
    kpiDefinitionId: linkedSer?.definitionId || existing?.kpiDefinitionId,
    planWhat: resolvedPlanWhat,
    resources: resolvedResources,
    planDue: resolvedPlanDue,
    evaluation: resolvedEvaluation,
    isPrivate: resolvedPrivate,
    approval: existing?.approval || 'Draft',
    revision: nextRevision,
  };

  const goals = existing
    ? state.goals.map((g) => (g.id === goalId ? nextGoal : g))
    : [...state.goals, nextGoal];

  // Supersede any stale pending approvals for this draft goal so an older approval cannot apply
  const updatedApprovals = existing
    ? state.approvals.map((a) =>
        a.approval.goal === goalId && a.approval.status === 'Pending'
          ? { ...a, approval: { ...a.approval, status: 'Superseded' as const, resolvedAt: nowIsoDate() } }
          : a
      )
    : state.approvals;

  return {
    ok: true,
    id: goalId,
    next: {
      ...state,
      goals,
      approvals: updatedApprovals,
      goalRevisions: [
        ...state.goalRevisions,
        {
          id: nextLocalId('GREV'),
          goalId,
          revision: nextRevision,
          at: nowIsoDate(),
          by: persona.displayName,
          summary: existing ? `Uppdaterade utkast "${cleanTitle}" (rev ${nextRevision})` : `Skapade mål "${cleanTitle}" (rev ${nextRevision})`,
        },
      ],
      changeCount: state.changeCount + 1,
    },
  };
}

export function applyLocalSaveInitiative(
  state: LocalHierarchySessionState,
  persona: LocalHierarchyPersonaOption,
  input: {
    id?: string;
    title: string;
    goalId: string;
    unitId: string;
    owner: string;
    status?: Initiative['status'];
    progress?: number;
    description?: string;
    strength?: 0 | 0.5 | 1 | 2;
  }
): { ok: true; next: LocalHierarchySessionState; id: string } | { ok: false; error: string } {
  const index = buildOrgHierarchyIndex(LOCAL_ORG_UNITS);
  if (!canRolePlanInUnit({ role: persona.safeqmsRole, unitId: input.unitId, assignedUnitIds: persona.assignedUnitIds, index })) {
    return { ok: false, error: 'Saknar behörighet att ändra initiativ i vald enhet.' };
  }
  const cleanTitle = input.title.trim();
  if (!cleanTitle) return { ok: false, error: 'Ange titel för initiativet.' };
  const goal = state.goals.find((g) => g.id === input.goalId);
  if (!goal) return { ok: false, error: 'Kopplat mål finns inte.' };

  const existing = input.id ? state.initiatives.find((x) => x.initiative.id === input.id) : undefined;
  const initId = existing ? existing.initiative.id : nextLocalId('INIT_LOC');
  const rec: LocalInitiativeRecord = {
    unitId: input.unitId,
    initiative: {
      id: initId,
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: existing?.initiative.ownerUid || persona.uid,
      memberUids: [persona.uid],
      title: cleanTitle,
      goal: input.goalId,
      owner: input.owner.trim() || persona.displayName,
      status: input.status || existing?.initiative.status || 'Planned',
      progress: Math.max(0, Math.min(100, input.progress ?? existing?.initiative.progress ?? 0)),
      description: input.description ?? existing?.initiative.description ?? '',
      sqdc: existing?.initiative.sqdc || { S: 0, Q: 1, D: 1, C: 0 },
      isBottleneck: existing?.initiative.isBottleneck || false,
    },
  };
  const initiatives = existing
    ? state.initiatives.map((x) => (x.initiative.id === initId ? rec : x))
    : [...state.initiatives, rec];
  const strength = input.strength ?? 2;
  const relations = upsertMatrixRelation(state.relations, {
    id: `REL_${input.goalId}_${initId}`,
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: persona.uid,
    memberUids: [persona.uid],
    from: input.goalId,
    to: initId,
    strength,
    note: 'Kopplad via X-Matrix',
  });
  return {
    ok: true,
    id: initId,
    next: { ...state, initiatives, relations, changeCount: state.changeCount + 1 },
  };
}

export function applyLocalCreateUnitKpi(
  state: LocalHierarchySessionState,
  persona: LocalHierarchyPersonaOption,
  input: {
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
  }
): { ok: true; next: LocalHierarchySessionState; seriesId: string } | { ok: false; error: string } {
  const index = buildOrgHierarchyIndex(LOCAL_ORG_UNITS);
  if (!canRolePlanInUnit({ role: persona.safeqmsRole, unitId: input.unitId, assignedUnitIds: persona.assignedUnitIds, index })) {
    return { ok: false, error: 'Saknar behörighet att skapa KPI i vald enhet.' };
  }
  const name = input.name.trim();
  if (!name) return { ok: false, error: 'Ange namn på KPI:n.' };
  const year = input.year || state.reportingYear;
  const defId = nextLocalId('kdef').toLowerCase();
  const seriesId = nextLocalId(`kser_${input.unitId}_${year}`).toLowerCase();
  const newDef: InjectedHierarchyKpiDefinition = {
    id: defId,
    code: input.code?.trim() || `KPI-${state.kpiDefinitions.length + 1}`,
    name,
    unit: input.unit.trim() || '%',
    direction: input.direction,
    tolerance: Math.max(0, Number(input.tolerance) || 0),
  };
  const targets = Array(12).fill(Number(input.monthlyTarget));
  const values: Array<number | null> = Array(12).fill(null);
  if (input.initialActual !== null && input.initialActual !== undefined && Number.isFinite(Number(input.initialActual))) {
    values[state.reportingMonth] = Number(input.initialActual);
  }
  const newSeries: InjectedHierarchyKpiSeries = {
    id: seriesId,
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    definitionId: defId,
    unitId: input.unitId,
    year,
    isPrivate: false,
    targets,
    values,
  };
  const goals = input.goalId
    ? state.goals.map((g) =>
        g.id === input.goalId && g.unitId === input.unitId
          ? {
              ...g,
              kpiDefinitionId: defId,
              kpiSeriesId: seriesId,
              baseline: input.baseline ?? g.baseline,
              target: Number(input.monthlyTarget),
              unit: newDef.unit,
              revision: (g.revision || 1) + 1,
            }
          : g
      )
    : state.goals;

  return {
    ok: true,
    seriesId,
    next: {
      ...state,
      goals,
      kpiDefinitions: [...state.kpiDefinitions, newDef],
      kpiSeries: [...state.kpiSeries, newSeries],
      changeCount: state.changeCount + 1,
    },
  };
}

export function applyLocalUpdateKpiMonth(
  state: LocalHierarchySessionState,
  persona: LocalHierarchyPersonaOption,
  seriesId: string,
  monthIndex: number,
  actual: number | null,
  target: number | null,
  note?: string
): { ok: true; next: LocalHierarchySessionState } | { ok: false; error: string } {
  if (persona.safeqmsRole === 'Basic user' || persona.safeqmsRole === 'Auditor') {
    return { ok: false, error: 'Din roll har läsläge för KPI-utfall.' };
  }
  const index = buildOrgHierarchyIndex(LOCAL_ORG_UNITS);
  const access = resolvePrincipalUnitAccess(index, {
    uid: persona.uid,
    role: persona.safeqmsRole,
    assignedUnitIds: persona.assignedUnitIds,
  });
  const ser = state.kpiSeries.find((s) => s.id === seriesId);
  if (!ser) return { ok: false, error: 'KPI-serien hittades inte.' };
  if (!isOrgWideRole(persona.safeqmsRole) && !access.directReadableUnitIds.has(ser.unitId)) {
    return { ok: false, error: 'Saknar behörighet att rapportera för denna enhet.' };
  }
  const idx = Math.max(0, Math.min(11, Math.trunc(monthIndex)));
  const prevActual = ser.values[idx] ?? null;
  const prevTarget = ser.targets[idx] ?? null;
  const nextValues = [...ser.values];
  const nextTargets = [...ser.targets];
  nextValues[idx] = actual;
  if (target !== null && target !== undefined) nextTargets[idx] = target;

  const entry: KpiCorrectionEntry = {
    id: nextLocalId('KCOR'),
    seriesId,
    unitId: ser.unitId,
    year: ser.year,
    monthIndex: idx,
    previousActual: prevActual,
    newActual: actual,
    previousTarget: prevTarget,
    newTarget: target !== null && target !== undefined ? target : prevTarget,
    changedByUid: persona.uid,
    changedByName: persona.displayName,
    changedAt: new Date().toISOString(),
    note,
  };

  return {
    ok: true,
    next: {
      ...state,
      kpiSeries: state.kpiSeries.map((s) =>
        s.id === seriesId ? { ...s, values: nextValues, targets: nextTargets } : s
      ),
      kpiCorrectionHistory: [entry, ...state.kpiCorrectionHistory],
      changeCount: state.changeCount + 1,
    },
  };
}

/**
 * Explicitly aligns unmeasured future monthly targets in a KPI series to a formally approved annual goal.
 * - Rejects strategic/multi-year goals, year mismatches, unapproved/rejected/draft goals, unauthorized roles/units, and unit mismatches.
 * - Hoshin rule: an annual goal is the year-end target, NOT a requirement that every month be equal.
 *   Blocks erroneous mass updates when the year-end target already reaches the approved annual goal.
 * - Preserves stepped progression by default when an annual goal changes, or applies explicit selected
 *   future period targets (`targetMonthIndices` / `periodTargets`) whose final target matches the approved annual goal.
 * - Never overwrites passed months (< reportingMonth), historical targets, measured actuals, or other goals sharing the KPI series.
 */
export function applyLocalAlignKpiFutureTargets(
  state: LocalHierarchySessionState,
  persona: LocalHierarchyPersonaOption,
  input: {
    goalId: string;
    seriesId: string;
    fromMonthIndex: number;
    newTarget?: number;
    targetMonthIndices?: number[];
    periodTargets?: Record<number, number>;
    mode?: 'preserve_progression' | 'flat';
    allowSharedSeries?: boolean;
    note?: string;
  }
):
  | {
      ok: true;
      next: LocalHierarchySessionState;
      updatedMonthIndices: number[];
      skippedHistoricalMonthIndices: number[];
    }
  | {
      ok: false;
      error: string;
      code?:
        | 'forbidden'
        | 'goal_not_found'
        | 'goal_not_approved'
        | 'horizon_mismatch'
        | 'year_mismatch'
        | 'already_aligned'
        | 'series_not_found'
        | 'series_not_linked'
        | 'unit_mismatch'
        | 'invalid_target'
        | 'target_mismatch'
        | 'shared_series_requires_confirmation';
    } {
  if (persona.safeqmsRole === 'Basic user' || persona.safeqmsRole === 'Auditor') {
    return {
      ok: false,
      code: 'forbidden',
      error: 'Din roll har läsläge och kan inte uppdatera KPI-planen.',
    };
  }
  const goal = state.goals.find((g) => g.id === input.goalId);
  if (!goal) {
    return { ok: false, code: 'goal_not_found', error: 'Målet hittades inte.' };
  }
  if (goal.approval !== 'Approved') {
    return {
      ok: false,
      code: 'goal_not_approved',
      error: 'Endast formellt godkända årsmål får användas som underlag för att uppdatera KPI-planen.',
    };
  }
  const ser = state.kpiSeries.find((s) => s.id === input.seriesId);
  if (!ser) {
    return { ok: false, code: 'series_not_found', error: 'KPI-serien hittades inte.' };
  }
  if (isStrategicOrMultiYearGoal(goal)) {
    const span =
      goal.year && goal.endYear && goal.endYear !== goal.year
        ? `${goal.year}–${goal.endYear}`
        : goal.year || goal.endYear || '';
    return {
      ok: false,
      code: 'horizon_mismatch',
      error: `Målet "${goal.title}" är ett strategiskt flerårsmål (${span}) och får inte jämföras direkt med eller massuppdatera ${ser.year} års KPI-plan. Använd kopplat årsmål för ${ser.year}.`,
    };
  }
  if (goal.year?.trim() && ser.year?.trim() && goal.year.trim() !== ser.year.trim()) {
    return {
      ok: false,
      code: 'year_mismatch',
      error: `Målets år (${goal.year}) matchar inte KPI-seriens år (${ser.year}).`,
    };
  }
  const index = buildOrgHierarchyIndex(LOCAL_ORG_UNITS);
  const access = resolvePrincipalUnitAccess(index, {
    uid: persona.uid,
    role: persona.safeqmsRole,
    assignedUnitIds: persona.assignedUnitIds,
  });
  if (!isOrgWideRole(persona.safeqmsRole) && !access.directReadableUnitIds.has(ser.unitId)) {
    return {
      ok: false,
      code: 'forbidden',
      error: 'Saknar behörighet att uppdatera KPI-planen för denna enhet.',
    };
  }
  if (goal.kpiSeriesId !== ser.id || goal.unitId !== ser.unitId) {
    return {
      ok: false,
      code: 'series_not_linked',
      error: 'KPI-serien är inte kopplad till valt mål i samma enhet.',
    };
  }
  const def = state.kpiDefinitions.find((d) => d.id === ser.definitionId);
  if (goal.unit?.trim() && def?.unit?.trim() && goal.unit.trim() !== def.unit.trim()) {
    return {
      ok: false,
      code: 'unit_mismatch',
      error: `Enheten skiljer sig mellan godkänt mål (${goal.unit}) och KPI-serien (${def.unit}). Uppdatera eller koppla rätt KPI-serie innan planen justeras.`,
    };
  }

  if (!isValidMeasurement(goal.target)) {
    return {
      ok: false,
      code: 'invalid_target',
      error: 'Godkänt årsmål saknar ett giltigt numeriskt värde.',
    };
  }
  const approvedGoalTarget = Number(goal.target);
  if (input.newTarget !== undefined) {
    if (!isValidMeasurement(input.newTarget)) {
      return {
        ok: false,
        code: 'invalid_target',
        error: 'Ogiltigt målvärde angavs för KPI-planen.',
      };
    }
    if (Number(input.newTarget) !== approvedGoalTarget) {
      return {
        ok: false,
        code: 'target_mismatch',
        error: `Angivet värde (${input.newTarget}) avviker från det formellt godkända årsmålet (${approvedGoalTarget} ${def?.unit || goal.unit || ''}). KPI-planen får bara justeras mot det godkända årsmålet.`,
      };
    }
  }
  const desiredTarget = approvedGoalTarget;

  const sharingGoals = state.goals.filter((g) => g.kpiSeriesId === ser.id);
  if (sharingGoals.length > 1 && !input.allowSharedSeries) {
    const others = sharingGoals
      .filter((g) => g.id !== goal.id)
      .map((g) => g.title)
      .join(', ');
    return {
      ok: false,
      code: 'shared_series_requires_confirmation',
      error: `KPI-serien delas med andra mål (${others}). Bekräfta uttryckligen innan framtida periodmål uppdateras — andra måls egna årsmål ändras aldrig.`,
    };
  }

  // Strictly protect all passed months (< state.reportingMonth), even without recorded actuals,
  // as well as any month before requested fromMonthIndex or with a measured actual.
  const passedFloor = clampMonthIndex(state.reportingMonth);
  const startIdx = Math.max(passedFloor, clampMonthIndex(input.fromMonthIndex));
  const currentSummary = getKpiPeriodSummary(
    {
      values: ser.values,
      targets: ser.targets,
      direction: def?.direction || 'higher',
      tolerance: def?.tolerance || 0,
      unit: def?.unit || '',
    },
    passedFloor
  );
  const hasExplicitPeriodTargets =
    Boolean(input.periodTargets) && Object.keys(input.periodTargets!).length > 0;

  // Block erroneous mass updates when the year-end plan already reaches the approved annual target.
  if (
    !hasExplicitPeriodTargets &&
    !input.targetMonthIndices &&
    currentSummary.annualTarget !== null &&
    currentSummary.annualTarget === approvedGoalTarget
  ) {
    return {
      ok: false,
      code: 'already_aligned',
      error: `KPI-planens årsslutsmål (${currentSummary.annualTarget} ${def?.unit || goal.unit || ''}) når redan det godkända årsmålet. En stegvis månadsplan får inte massuppdateras till ett platt värde.`,
    };
  }

  // Validate explicit per-period targets when supplied.
  if (hasExplicitPeriodTargets) {
    for (const [key, val] of Object.entries(input.periodTargets!)) {
      const mIdx = Number(key);
      if (!Number.isInteger(mIdx) || mIdx < 0 || mIdx > 11 || !isValidMeasurement(val)) {
        return {
          ok: false,
          code: 'invalid_target',
          error: `Ogiltigt periodmål angavs för månadindex ${key}.`,
        };
      }
    }
  }

  const allowedMonthSet = input.targetMonthIndices
    ? new Set(
        input.targetMonthIndices.filter(
          (idx) => Number.isInteger(idx) && idx >= 0 && idx < 12
        )
      )
    : hasExplicitPeriodTargets
      ? new Set(Object.keys(input.periodTargets!).map(Number))
      : null;

  const editableSelectedIndices: number[] = [];
  const skippedHistoricalMonthIndices: number[] = [];
  for (let i = 0; i < 12; i++) {
    const hasActual = isValidMeasurement(ser.values[i]);
    const isPassed = i < passedFloor;
    const isBeforeStart = !allowedMonthSet && i < startIdx;
    if (isPassed || isBeforeStart || hasActual) {
      skippedHistoricalMonthIndices.push(i);
      continue;
    }
    if (allowedMonthSet && !allowedMonthSet.has(i)) continue;
    editableSelectedIndices.push(i);
  }

  // If caller edits explicit periodTargets that include the final editable month (Dec),
  // seal the domain rule that the year-end target must match the formally approved annual goal.
  if (hasExplicitPeriodTargets && editableSelectedIndices.length > 0) {
    const decIdx = 11;
    if (editableSelectedIndices.includes(decIdx)) {
      const proposedDec = Number(input.periodTargets![decIdx]);
      if (proposedDec !== approvedGoalTarget) {
        return {
          ok: false,
          code: 'target_mismatch',
          error: `Årsslutsmålet i december (${proposedDec} ${def?.unit || goal.unit || ''}) måste motsvara det formellt godkända årsmålet (${approvedGoalTarget} ${def?.unit || goal.unit || ''}).`,
        };
      }
    }
  }

  const futureIsStepped = isSteppedTargetPlan(ser.targets || [], startIdx);
  const preserveProgression =
    input.mode === 'preserve_progression' ||
    (input.mode !== 'flat' && !hasExplicitPeriodTargets && futureIsStepped);

  const computedPlan = hasExplicitPeriodTargets
    ? input.periodTargets!
    : buildProgressedPeriodTargets({
        currentTargets: ser.targets || [],
        anchorMonthIndex: startIdx,
        endTarget: desiredTarget,
        selectedMonthIndices: editableSelectedIndices,
        preserveProgression,
      });

  const nextTargets = [...ser.targets];
  const updatedMonthIndices: number[] = [];
  const newHistoryEntries: KpiCorrectionEntry[] = [];
  const changedAt = new Date().toISOString();
  const baseNote =
    input.note?.trim() ||
    `Justerad framtida KPI-plan mot godkänt årsmål "${goal.title}" (rev ${goal.revision || 1}: ${desiredTarget} ${def?.unit || goal.unit || ''}${preserveProgression ? ', progression bevarad' : ''})`;

  for (const i of editableSelectedIndices) {
    const nextVal = computedPlan[i];
    if (!isValidMeasurement(nextVal)) continue;
    const prevTarget = isValidMeasurement(ser.targets[i]) ? Number(ser.targets[i]) : null;
    if (prevTarget === Number(nextVal)) continue;
    nextTargets[i] = Number(nextVal);
    updatedMonthIndices.push(i);
    newHistoryEntries.push({
      id: nextLocalId('KCOR'),
      seriesId: ser.id,
      unitId: ser.unitId,
      year: ser.year,
      monthIndex: i,
      previousActual: null,
      newActual: null,
      previousTarget: prevTarget,
      newTarget: Number(nextVal),
      changedByUid: persona.uid,
      changedByName: persona.displayName,
      changedAt,
      note: baseNote,
    });
  }

  if (updatedMonthIndices.length === 0) {
    return {
      ok: true,
      next: state,
      updatedMonthIndices: [],
      skippedHistoricalMonthIndices,
    };
  }

  const revisionSummary =
    `KPI-plan uppdaterad för ${updatedMonthIndices.length} framtida period(er) mot årsmål ${desiredTarget} ${def?.unit || goal.unit || ''} ` +
    `${preserveProgression ? '(progression bevarad; ' : '('}utfall och ${skippedHistoricalMonthIndices.length} historiska/mätta perioder bevarades oförändrade).` +
    (sharingGoals.length > 1 ? ` Delad KPI-serie: ${sharingGoals.length - 1} övriga mål förblev oförändrade.` : '');

  return {
    ok: true,
    updatedMonthIndices,
    skippedHistoricalMonthIndices,
    next: {
      ...state,
      kpiSeries: state.kpiSeries.map((s) =>
        s.id === ser.id ? { ...s, targets: nextTargets } : s
      ),
      kpiCorrectionHistory: [...newHistoryEntries, ...state.kpiCorrectionHistory],
      goalRevisions: [
        ...state.goalRevisions,
        {
          id: nextLocalId('GREV'),
          goalId: goal.id,
          revision: goal.revision || 1,
          at: nowIsoDate(),
          by: persona.displayName,
          summary: revisionSummary,
        },
      ],
      changeCount: state.changeCount + 1,
    },
  };
}

export function applyLocalCatchballUpdate(
  state: LocalHierarchySessionState,
  persona: LocalHierarchyPersonaOption,
  catchballId: string,
  input: {
    status: CatchballThread['status'];
    kind: string;
    text: string;
    target?: number;
    resources?: string;
    expectedRevision?: number;
  }
): { ok: true; next: LocalHierarchySessionState } | { ok: false; error: string } {
  if (persona.safeqmsRole === 'Basic user' || persona.safeqmsRole === 'Auditor') {
    return { ok: false, error: 'Saknar behörighet att ändra Catchball-tråd.' };
  }
  const index = buildOrgHierarchyIndex(LOCAL_ORG_UNITS);
  const access = resolvePrincipalUnitAccess(index, {
    uid: persona.uid,
    role: persona.safeqmsRole,
    assignedUnitIds: persona.assignedUnitIds,
  });
  const current = state.catchballs.find((c) => c.thread.id === catchballId);
  if (!current) return { ok: false, error: 'Catchball-tråden hittades inte.' };
  if (!isOrgWideRole(persona.safeqmsRole) && !access.directReadableUnitIds.has(current.unitId)) {
    return { ok: false, error: 'Saknar behörighet för denna enhets förhandling.' };
  }
  const currRev = current.thread.revision || 1;
  if (input.expectedRevision !== undefined && input.expectedRevision !== currRev) {
    return {
      ok: false,
      error: `Förhandlingen har uppdaterats (revision ${currRev}). Ladda om innan du svarar.`,
    };
  }
  const nextTurn =
    input.status === 'Awaiting director'
      ? 'General director'
      : input.status === 'Awaiting department'
        ? 'Department director'
        : input.status === 'Changes requested'
          ? 'Department director'
          : undefined;
  const nextRev = input.kind === 'Comment' ? currRev : currRev + 1;
  const nextThread: CatchballThread = {
    ...current.thread,
    status: input.status,
    turn: nextTurn,
    revision: nextRev,
    updatedDate: nowIsoDate(),
    proposal: {
      ...current.thread.proposal,
      target: input.target !== undefined && Number.isFinite(input.target) ? input.target : current.thread.proposal.target,
      resources: input.resources !== undefined ? input.resources : current.thread.proposal.resources,
    },
    messages: [
      ...current.thread.messages,
      {
        id: nextLocalId('MSG'),
        by: persona.safeqmsRole,
        at: nowIsoDate(),
        kind: input.kind,
        text: input.text,
        target: input.target ?? null,
        resources: input.resources,
      },
    ],
  };

  const intent: LocalNotificationIntent = {
    id: nextLocalId('NTF'),
    at: new Date().toISOString(),
    channel: 'local-only',
    recipient: nextTurn || 'All participants',
    summary: `Catchball ${catchballId} → ${input.status} (rev ${nextRev})`,
  };

  return {
    ok: true,
    next: {
      ...state,
      catchballs: state.catchballs.map((c) =>
        c.thread.id === catchballId ? { ...c, thread: nextThread } : c
      ),
      notificationIntents: [intent, ...state.notificationIntents],
      changeCount: state.changeCount + 1,
    },
  };
}

export function applyLocalSubmitApproval(
  state: LocalHierarchySessionState,
  persona: LocalHierarchyPersonaOption,
  goalId: string,
  catchballId?: string,
  options?: { reconcile?: 'supersede_pending_draft' | 'use_pending_draft' }
): {
  ok: true;
  next: LocalHierarchySessionState;
  approvalId: string;
} | {
  ok: false;
  error: string;
  conflict?: LocalApprovalConflict;
} {
  if (persona.safeqmsRole === 'Basic user' || persona.safeqmsRole === 'Auditor') {
    return { ok: false, error: 'Saknar behörighet att skicka till godkännande.' };
  }
  const goal = state.goals.find((g) => g.id === goalId);
  if (!goal) return { ok: false, error: 'Målet hittades inte.' };
  const cb = catchballId ? state.catchballs.find((c) => c.thread.id === catchballId) : undefined;
  if (catchballId && !cb) return { ok: false, error: 'Catchball-tråden hittades inte.' };

  const today = nowIsoDate();
  const activeRev = goal.revision || 1;
  const activeBaseSnap = snapshotFromGoal(goal);
  const pendingDraft = goal.pendingRevision?.status === 'Pending' ? goal.pendingRevision : undefined;
  const pendingDraftApproval = state.approvals.find(
    (a) => a.approval.goal === goalId && a.approval.status === 'Pending' && a.approval.source === 'draft'
  );

  // Build proposed snapshot strictly from the requested source — NEVER silently combine Catchball with a competing draft
  let source: 'draft' | 'catchball' | 'direct' = cb ? 'catchball' : pendingDraft ? 'draft' : 'direct';
  let proposedSnapshot: GoalProposedSnapshot;

  if (cb) {
    const catchballSnap: GoalProposedSnapshot = {
      ...activeBaseSnap,
      target: cb.thread.proposal.target,
      resources: cb.thread.proposal.resources,
      planDue: cb.thread.proposal.due ?? activeBaseSnap.planDue,
    };

    const draftSnap = pendingDraft
      ? { ...activeBaseSnap, ...cloneProposedSnapshot(pendingDraft.changes) }
      : pendingDraftApproval?.approval.proposedSnapshot
        ? cloneProposedSnapshot(pendingDraftApproval.approval.proposedSnapshot)
        : undefined;

    if (draftSnap) {
      const conflictFields = diffControlledFields(draftSnap, catchballSnap);
      if (conflictFields.length > 0 && !options?.reconcile) {
        return {
          ok: false,
          error: `Det finns ett konkurrerande ändringsutkast (rev ${pendingDraft?.revision ?? pendingDraftApproval?.approval.revision ?? '—'}, mål ${draftSnap.target ?? '—'} ${goal.unit ?? ''}) som skiljer sig från Catchball-förslaget (${catchballSnap.target ?? '—'} ${goal.unit ?? ''}) i: ${conflictFields.join(', ')}. Välj uttryckligen vilket förslag som ska gälla.`,
          conflict: {
            kind: 'pending_draft',
            conflictingFields: conflictFields,
            existingApprovalId: pendingDraftApproval?.approval.id,
            existingRevision: pendingDraft?.revision ?? pendingDraftApproval?.approval.revision,
            existingTarget: draftSnap.target,
            existingResources: draftSnap.resources,
            proposedTarget: catchballSnap.target,
            proposedResources: catchballSnap.resources,
          },
        };
      }
      if (options?.reconcile === 'use_pending_draft') {
        source = 'draft';
        proposedSnapshot = cloneProposedSnapshot(draftSnap);
      } else {
        proposedSnapshot = catchballSnap;
      }
    } else {
      proposedSnapshot = catchballSnap;
    }
  } else if (pendingDraft) {
    proposedSnapshot = { ...activeBaseSnap, ...cloneProposedSnapshot(pendingDraft.changes) };
  } else {
    proposedSnapshot = cloneProposedSnapshot(activeBaseSnap);
  }

  const maxPendingAprRev = state.approvals
    .filter((a) => a.approval.goal === goalId && a.approval.status === 'Pending')
    .reduce((m, a) => Math.max(m, a.approval.revision || 0), 0);

  let targetRevision: number;
  if (goal.approval === 'Approved') {
    if (source === 'draft' && pendingDraft) {
      targetRevision = Math.max(activeRev + 1, pendingDraft.revision);
    } else if (pendingDraft && options?.reconcile === 'supersede_pending_draft') {
      // Strictly advance beyond the superseded draft revision for clear audit order
      targetRevision = Math.max(activeRev, pendingDraft.revision, maxPendingAprRev) + 1;
    } else {
      targetRevision = Math.max(activeRev, maxPendingAprRev) + 1;
    }
  } else {
    targetRevision = activeRev;
  }

  const approvalId = nextLocalId('APR_LOC');
  const supersededRows = state.approvals.filter((a) => a.approval.goal === goalId && a.approval.status === 'Pending');
  const lastSupersededId = supersededRows[supersededRows.length - 1]?.approval.id;
  const supersededReasonText =
    cb && pendingDraft && options?.reconcile === 'supersede_pending_draft'
      ? `Ersatt av Catchball-förslag rev ${targetRevision} (${proposedSnapshot.target ?? '—'} ${proposedSnapshot.unit ?? ''})`
      : `Ersatt av ny godkännandebegäran rev ${targetRevision}`;

  // Supersede older pending approvals for the same goal so they can never overwrite newer revisions
  const existingApprovals = state.approvals.map((a) =>
    a.approval.goal === goalId && a.approval.status === 'Pending'
      ? {
          ...a,
          approval: {
            ...a.approval,
            status: 'Superseded' as const,
            resolvedAt: today,
            supersededReason: supersededReasonText,
          },
        }
      : a
  );

  const approval: GoalApproval = {
    id: approvalId,
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: persona.uid,
    memberUids: ['uid_ceo', persona.uid],
    goal: goal.id,
    catchballId: source === 'catchball' ? cb?.thread.id : undefined,
    source,
    baseApprovedRevision: goal.approval === 'Approved' ? activeRev : undefined,
    requester: persona.displayName,
    approver: 'General director',
    status: 'Pending',
    date: today,
    proposedTarget: proposedSnapshot.target,
    proposedResources: proposedSnapshot.resources,
    currentSnapshot: cloneProposedSnapshot(activeBaseSnap),
    proposedSnapshot: cloneProposedSnapshot(proposedSnapshot),
    supersedesApprovalId: lastSupersededId,
    revision: targetRevision,
    comment:
      source === 'catchball'
        ? `Catchball-förslag (rev ${targetRevision}): ${proposedSnapshot.target ?? '—'} ${proposedSnapshot.unit ?? ''}${proposedSnapshot.resources ? ` · Resurser: ${proposedSnapshot.resources}` : ''}.`
        : undefined,
  };

  const extraRevisions =
    cb && pendingDraft && options?.reconcile === 'supersede_pending_draft'
      ? [
          {
            id: nextLocalId('GREV'),
            goalId: goal.id,
            revision: targetRevision,
            at: today,
            by: persona.displayName,
            summary: `Uttrycklig avstämning: utkast rev ${pendingDraft.revision} (${pendingDraft.changes.target ?? '—'} ${pendingDraft.changes.unit ?? goal.unit ?? ''}) ersattes av Catchball-förslag rev ${targetRevision} (${proposedSnapshot.target ?? '—'} ${proposedSnapshot.unit ?? ''}). Tidigare godkänt mål rev ${activeRev} (${goal.target ?? '—'} ${goal.unit ?? ''}) gäller tills godkänt.`,
          },
        ]
      : [];

  const nextGoals = state.goals.map((g) => {
    if (g.id !== goal.id) return g;
    if (g.approval === 'Approved') {
      if (cb && options?.reconcile === 'supersede_pending_draft') {
        return { ...g, pendingRevision: undefined };
      }
      return g;
    }
    return { ...g, approval: 'Pending' as const };
  });

  return {
    ok: true,
    approvalId,
    next: {
      ...state,
      approvals: [...existingApprovals, { unitId: goal.unitId, approval }],
      goals: nextGoals,
      catchballs: cb
        ? state.catchballs.map((c) =>
            c.thread.id === cb.thread.id
              ? { ...c, thread: { ...c.thread, status: 'Pending approval', updatedDate: today } }
              : c
          )
        : state.catchballs,
      goalRevisions: [...state.goalRevisions, ...extraRevisions],
      notificationIntents: [
        {
          id: nextLocalId('NTF'),
          at: new Date().toISOString(),
          channel: 'local-only',
          recipient: 'General director',
          summary: `Godkännandebegäran för "${proposedSnapshot.title}" (rev ${targetRevision}, mål ${proposedSnapshot.target ?? '—'} ${proposedSnapshot.unit ?? ''})`,
        },
        ...state.notificationIntents,
      ],
      changeCount: state.changeCount + 1,
    },
  };
}

export function applyLocalDecideApproval(
  state: LocalHierarchySessionState,
  persona: LocalHierarchyPersonaOption,
  approvalId: string,
  decision: 'Approved' | 'Changes requested',
  expectedRevision?: number,
  comment?: string
): { ok: true; next: LocalHierarchySessionState } | { ok: false; error: string } {
  if (persona.safeqmsRole !== 'General director' && persona.safeqmsRole !== 'QMS auditor' && persona.safeqmsRole !== 'Administratör') {
    return { ok: false, error: 'Endast ledning/kvalitetschef kan fatta formellt godkännandebeslut.' };
  }
  const rec = state.approvals.find((a) => a.approval.id === approvalId);
  if (!rec) return { ok: false, error: 'Godkännandeposten hittades inte.' };
  if (rec.approval.status !== 'Pending') {
    return { ok: false, error: 'Godkännandet är inte längre aktivt och kan inte användas för att ändra målet.' };
  }
  const approvalRev = rec.approval.revision || 1;
  if (expectedRevision !== undefined && expectedRevision !== approvalRev) {
    return { ok: false, error: 'Godkännandet är baserat på en äldre revision. Ladda om.' };
  }
  const goal = state.goals.find((g) => g.id === rec.approval.goal);
  if (!goal) return { ok: false, error: 'Kopplat mål hittades inte.' };

  const activeRev = goal.revision || 1;
  // Stale base revision guard: approval built against an earlier approved revision cannot overwrite a newer approved goal
  if (
    goal.approval === 'Approved' &&
    rec.approval.baseApprovedRevision !== undefined &&
    rec.approval.baseApprovedRevision !== activeRev
  ) {
    return {
      ok: false,
      error: `Godkännandet byggde på revision ${rec.approval.baseApprovedRevision}, men målet har nu revision ${activeRev}. Beslut nekat.`,
    };
  }

  // Conflict guard: never silently combine a Catchball approval with a competing pending draft
  const isCatchballApproval = rec.approval.source === 'catchball' || Boolean(rec.approval.catchballId);
  if (isCatchballApproval && goal.pendingRevision?.status === 'Pending') {
    return {
      ok: false,
      error: 'Det finns ett konkurrerande ändringsutkast för målet. Åtgärda konflikten uttryckligen innan godkännande.',
    };
  }

  // Stale draft revision guard
  if (!isCatchballApproval && goal.pendingRevision?.status === 'Pending' && approvalRev !== goal.pendingRevision.revision) {
    return {
      ok: false,
      error: `Godkännandet avser revision ${approvalRev}, men målet har nyare utkast revision ${goal.pendingRevision.revision}. Beslut nekat för att skydda revisionshistoriken.`,
    };
  }

  if (goal.approval !== 'Approved' && approvalRev < activeRev) {
    return {
      ok: false,
      error: `Godkännandet avser äldre revision ${approvalRev} (nuvarande ${activeRev}). Beslut nekat.`,
    };
  }

  const resolvedAt = nowIsoDate();
  const baseSnap = snapshotFromGoal(goal);
  // CRITICAL QMS invariant: apply strictly the approval's own immutable proposedSnapshot (NEVER read goal.pendingRevision.changes!)
  const promotedSnap = approvalToProposedSnapshot(goal, rec.approval);
  const hasMaterialChange = diffControlledFields(baseSnap, promotedSnap).length > 0;
  const newApprovedRev =
    decision === 'Approved'
      ? goal.approval === 'Approved' && hasMaterialChange
        ? Math.max(activeRev + 1, approvalRev)
        : Math.max(activeRev, approvalRev)
      : activeRev;

  const finalApprovedSnapshot: ApprovedGoalSnapshot | undefined =
    decision === 'Approved'
      ? {
          revision: newApprovedRev,
          ...cloneProposedSnapshot(promotedSnap),
          approvedBy: persona.displayName,
          approvedAt: resolvedAt,
          provenance: 'verified_approval',
        }
      : undefined;

  const nextApproval: GoalApproval = {
    ...rec.approval,
    status: decision,
    approvedBy: persona.displayName,
    resolvedAt,
    comment: comment || rec.approval.comment,
    approvedSnapshot: finalApprovedSnapshot
      ? {
          ...finalApprovedSnapshot,
          approvedAt: resolvedAt,
        }
      : undefined,
  };

  const nextGoals = state.goals.map((g) => {
    if (g.id !== goal.id) return g;
    if (decision === 'Approved' && finalApprovedSnapshot) {
      const priorHistory = g.approvedHistory ? [...g.approvedHistory] : [];
      if (g.approval === 'Approved') {
        // Never fabricate historical approver identity or approval date from ownerName or planDue
        const previousSnapshot =
          g.approvedSnapshot ||
          approvedSnapshotFromGoal(g, activeRev, undefined, undefined, 'reconstructed_historical');
        if (!priorHistory.some((h) => h.revision === previousSnapshot.revision)) {
          priorHistory.push(previousSnapshot);
        }
      }
      return {
        ...g,
        ...cloneProposedSnapshot(promotedSnap),
        approval: 'Approved' as const,
        revision: newApprovedRev,
        pendingRevision: undefined,
        approvedSnapshot: finalApprovedSnapshot,
        approvedHistory: priorHistory,
      };
    }
    // Rejected / Changes requested: keep previous approved goal values and snapshots 100% untouched
    const shouldClearPending =
      !isCatchballApproval && (!g.pendingRevision || g.pendingRevision.revision === approvalRev);
    return {
      ...g,
      approval: g.approval === 'Approved' ? ('Approved' as const) : ('Draft' as const),
      pendingRevision: shouldClearPending ? undefined : g.pendingRevision,
    };
  });

  const revisionSummary =
    decision === 'Approved'
      ? `Formellt godkänd rev ${newApprovedRev}: "${promotedSnap.title}" (mål ${promotedSnap.target ?? '—'} ${promotedSnap.unit ?? ''})` +
        (goal.target !== undefined && promotedSnap.target !== goal.target
          ? ` [tidigare rev ${activeRev}: ${goal.target} ${goal.unit ?? ''}]`
          : '')
      : `Avslog/begärde ändring för rev ${approvalRev} (${promotedSnap.target ?? '—'} ${promotedSnap.unit ?? ''}). Tidigare mål "${goal.title}" (${goal.target ?? '—'} ${goal.unit ?? ''}, rev ${activeRev}) kvarstår.`;

  return {
    ok: true,
    next: {
      ...state,
      approvals: state.approvals.map((a) =>
        a.approval.id === approvalId ? { ...a, approval: nextApproval } : a
      ),
      goals: nextGoals,
      catchballs: rec.approval.catchballId
        ? state.catchballs.map((c) =>
            c.thread.id === rec.approval.catchballId
              ? {
                  ...c,
                  thread: {
                    ...c.thread,
                    status: decision === 'Approved' ? 'Approved' : 'Changes requested',
                    turn: decision === 'Approved' ? undefined : 'Department director',
                    updatedDate: resolvedAt,
                  },
                }
              : c
          )
        : state.catchballs,
      goalRevisions: [
        ...state.goalRevisions,
        {
          id: nextLocalId('GREV'),
          goalId: goal.id,
          revision: decision === 'Approved' ? newApprovedRev : approvalRev,
          at: resolvedAt,
          by: persona.displayName,
          summary: revisionSummary,
        },
      ],
      changeCount: state.changeCount + 1,
    },
  };
}

// -----------------------------------------------------------------------------
// Pure local PDCA & Management Review mutation helpers (P2)
// -----------------------------------------------------------------------------

export function applyLocalCreateReview(
  state: LocalHierarchySessionState,
  persona: LocalHierarchyPersonaOption,
  input: { title: string; date: string; scope: string; notes: string; source?: string }
): { ok: true; next: LocalHierarchySessionState; id: string } | { ok: false; error: string } {
  if (persona.safeqmsRole === 'Basic user' || persona.safeqmsRole === 'Auditor') {
    return { ok: false, error: 'Saknar behörighet att skapa PDCA-genomgång.' };
  }
  const cleanTitle = input.title.trim();
  if (!cleanTitle) {
    return { ok: false, error: 'Ange titel för genomgången.' };
  }
  const id = nextLocalId('REV_LOC');
  const review: PdcaReview = {
    id,
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: persona.uid,
    memberUids: [persona.uid, 'uid_ceo', 'uid_upp_dir'],
    title: cleanTitle.slice(0, 200),
    date: (input.date || nowIsoDate()).slice(0, 40),
    scope: (input.scope || 'Organization').slice(0, 120),
    notes: (input.notes || '').slice(0, 4000),
    decisions: [],
    ...(input.source ? { source: input.source } : {}),
  };
  return {
    ok: true,
    id,
    next: {
      ...state,
      reviews: [...state.reviews, review],
      changeCount: state.changeCount + 1,
    },
  };
}

export function applyLocalConvertToPdcaDecision(
  state: LocalHierarchySessionState,
  persona: LocalHierarchyPersonaOption,
  input: {
    blockerId?: string;
    targetType: string;
    targetId: string;
    reviewId?: string;
    text: string;
    owner: string;
    due: string;
  }
): { ok: true; next: LocalHierarchySessionState; reviewId: string } | { ok: false; error: string } {
  if (persona.safeqmsRole === 'Basic user' || persona.safeqmsRole === 'Auditor') {
    return { ok: false, error: 'Endast ledning eller avdelningschef kan skapa PDCA-beslut.' };
  }
  const bRec = input.blockerId ? state.blockers.find((x) => x.blocker.id === input.blockerId) : undefined;
  const text = input.text.trim();
  if (!text) return { ok: false, error: 'Ange en tydlig beslutstext.' };
  const today = nowIsoDate();
  const newDecision = {
    text: text.slice(0, 500),
    owner: (input.owner || persona.displayName).trim().slice(0, 120),
    due: (input.due || today).slice(0, 40),
    status: 'Open' as const,
    ...(input.blockerId ? { blockerId: input.blockerId } : {}),
    linkedType: input.targetType,
    linkedId: input.targetId,
  };

  let targetReviewId = input.reviewId && input.reviewId !== '__new__' ? input.reviewId : '';
  const existingRev = targetReviewId ? state.reviews.find((r) => r.id === targetReviewId) : undefined;
  let nextReviews: PdcaReview[];
  let decisionIndex = 0;

  if (existingRev) {
    decisionIndex = existingRev.decisions.length;
    nextReviews = state.reviews.map((r) =>
      r.id === existingRev.id ? { ...r, decisions: [...r.decisions, newDecision] } : r
    );
    targetReviewId = existingRev.id;
  } else {
    targetReviewId = nextLocalId('REV_LOC');
    decisionIndex = 0;
    nextReviews = [
      ...state.reviews,
      {
        id: targetReviewId,
        workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
        ownerUid: persona.uid,
        memberUids: [persona.uid, 'uid_ceo', 'uid_upp_dir'],
        title: `PDCA-genomgång · ${today}`,
        date: today,
        scope: bRec?.blocker.scope || 'Department: Production',
        notes: 'Skapad från eskalerat hinder eller avvikelse.',
        decisions: [newDecision],
      },
    ];
  }

  const nextBlockers = bRec
    ? state.blockers.map((item) =>
        item.blocker.id === bRec.blocker.id
          ? {
              ...item,
              blocker: {
                ...item.blocker,
                status: 'In review' as const,
                reviewId: targetReviewId,
                decisionIndex,
              },
            }
          : item
      )
    : state.blockers;

  return {
    ok: true,
    reviewId: targetReviewId,
    next: {
      ...state,
      reviews: nextReviews,
      blockers: nextBlockers,
      notificationIntents: [
        {
          id: nextLocalId('NTF'),
          at: new Date().toISOString(),
          channel: 'local-only',
          recipient: newDecision.owner,
          summary: `Nytt PDCA-beslut registrerat: "${text.slice(0, 80)}"`,
        },
        ...state.notificationIntents,
      ],
      changeCount: state.changeCount + 1,
    },
  };
}

export function applyLocalPrepareManagementReview(
  state: LocalHierarchySessionState,
  persona: LocalHierarchyPersonaOption,
  summaryInput: {
    scope: string;
    onTrackCount: number;
    atRiskCount: number;
    offTrackCount: number;
    notMeasuredCount: number;
    openBlockers: EscalatedBlocker[];
    incompleteGoalTitles: string[];
    openDecisionCount: number;
  }
): { ok: true; next: LocalHierarchySessionState; id: string } | { ok: false; error: string } {
  if (persona.safeqmsRole !== 'General director' && persona.safeqmsRole !== 'QMS auditor' && persona.safeqmsRole !== 'Administratör') {
    return { ok: false, error: 'Endast ledning/kvalitetschef kan förbereda ledningens genomgång.' };
  }
  const today = nowIsoDate();
  const blockerLines = summaryInput.openBlockers
    .map((b) => `- [${b.severity}/${b.category}]: ${b.summary} (Åtgärd: ${b.neededAction})`)
    .join('\n');
  const notes = [
    `Underlag för ledningens genomgång (${today})`,
    `Mål i fas: ${summaryInput.onTrackCount} · I riskzon: ${summaryInput.atRiskCount} · Avvikelse: ${summaryInput.offTrackCount} · Ej mätta: ${summaryInput.notMeasuredCount}`,
    `Aktiva hinder (${summaryInput.openBlockers.length}):`,
    blockerLines || 'Inga öppna hinder',
    `Mål med ofullständig planering: ${summaryInput.incompleteGoalTitles.join(', ') || 'Inga'}`,
    `Öppna PDCA-beslut: ${summaryInput.openDecisionCount}`,
  ].join('\n');

  return applyLocalCreateReview(state, persona, {
    title: `Ledningens genomgång — Utkast ${today}`,
    date: today,
    scope: summaryInput.scope || 'Organization',
    notes,
    source: 'Management Review Inputs',
  });
}

// -----------------------------------------------------------------------------
// Projection builder (strictly ID-scoped per active persona)
// -----------------------------------------------------------------------------

export interface ScopedLocalWorkspaceProjection {
  contextAncestorUnitIds: string[];
  directGoals: InjectedHierarchyGoal[];
  parentContextGoals: InjectedHierarchyGoal[];
  allGoals: InjectedHierarchyGoal[];
  tasks: InjectedHierarchyTask[];
  pulseCards: InjectedHierarchyPulseCard[];
  kpiDefinitions: InjectedHierarchyKpiDefinition[];
  kpiSeries: InjectedHierarchyKpiSeries[];
  hierarchyCatchballs: InjectedHierarchyCatchball[];
  hierarchyBlockers: InjectedHierarchyBlocker[];
  legacyMembers: WorkspaceMember[];
  legacyPlans: StrategyPlan[];
  legacyGoals: StrategicGoal[];
  legacyKpis: KpiMetric[];
  legacyInitiatives: Initiative[];
  legacyProjects: ProjectA3[];
  legacyTasks: ProjectTask[];
  legacyPulseCards: PulseCard[];
  legacyRelations: MatrixRelation[];
  legacyKpiOwners: KpiOwnerLink[];
  legacyCatchballs: CatchballThread[];
  legacyBlockers: EscalatedBlocker[];
  legacyReviews: PdcaReview[];
  legacyApprovals: GoalApproval[];
  legacyActivities: WorkspaceActivity[];
  canCompleteTask: (taskId: string) => boolean;
  canWriteKpiSeries: (seriesId: string) => boolean;
  canActOnCatchball: (catchballId: string) => boolean;
  canResolveBlocker: (blockerId: string) => boolean;
}

export function buildScopedLocalWorkspaceProjection(
  persona: LocalHierarchyPersonaOption,
  state: LocalHierarchySessionState
): ScopedLocalWorkspaceProjection {
  const index = buildOrgHierarchyIndex(LOCAL_ORG_UNITS);
  const principal = {
    uid: persona.uid,
    role: persona.safeqmsRole,
    assignedUnitIds: persona.assignedUnitIds,
  };
  const access = resolvePrincipalUnitAccess(index, principal);

  const contextAncestorSet = new Set<string>();
  for (const unitId of persona.assignedUnitIds) {
    for (const anc of getUnitAncestors(index, unitId)) {
      contextAncestorSet.add(anc.id);
    }
  }
  for (const directId of access.directReadableUnitIds) {
    contextAncestorSet.delete(directId);
  }

  const directGoals: InjectedHierarchyGoal[] = [];
  const parentContextGoals: InjectedHierarchyGoal[] = [];
  const allGoals: InjectedHierarchyGoal[] = [];

  for (const g of state.goals) {
    const perm = canReadUnitGoal(index, principal, g);
    if (!perm.allowed) continue;
    allGoals.push(g);
    if (perm.relation === 'direct') directGoals.push(g);
    else if (perm.relation === 'parent_context') parentContextGoals.push(g);
  }

  const visibleGoalIds = new Set(allGoals.map((g) => g.id));

  const tasks = state.tasks.filter((tk) => canReadUnitTask(index, principal, tk));
  const pulseCards = LOCAL_HIERARCHY_PULSE_CARDS.filter((pc) =>
    canReadUnitPulseCard(index, principal, pc)
  );
  const kpiSeries = state.kpiSeries.filter((ser) => {
    if (access.hasOrgWideAccess) return true;
    return access.directReadableUnitIds.has(ser.unitId);
  });
  const visibleSeriesIds = new Set(kpiSeries.map((s) => s.id));

  const readableInitiatives = state.initiatives.filter((item) => {
    if (access.hasOrgWideAccess) return true;
    return access.directReadableUnitIds.has(item.unitId) || visibleGoalIds.has(item.initiative.goal);
  });
  const visibleInitIds = new Set(readableInitiatives.map((i) => i.initiative.id));

  const readableProjects = state.projects.filter((item) => {
    if (access.hasOrgWideAccess) return true;
    return access.directReadableUnitIds.has(item.unitId) || visibleInitIds.has(item.project.initiative);
  });

  const readableRelations = state.relations.filter((r) => {
    const fromVisible = visibleGoalIds.has(r.from) || visibleInitIds.has(r.from);
    const toVisible = visibleInitIds.has(r.to) || visibleSeriesIds.has(r.to);
    return fromVisible && toVisible;
  });

  const readableKpiOwners = state.kpiOwners.filter((o) => visibleSeriesIds.has(o.kpi));

  const readableCatchballs = state.catchballs.filter((c) => {
    if (persona.safeqmsRole === 'Basic user') return false;
    if (access.hasOrgWideAccess) return true;
    return access.directReadableUnitIds.has(c.unitId);
  });

  const readableApprovals = state.approvals.filter((a) => {
    if (persona.safeqmsRole === 'Basic user') return false;
    if (access.hasOrgWideAccess) return true;
    return access.directReadableUnitIds.has(a.unitId);
  });

  const readableBlockers = state.blockers.filter((b) => {
    if (access.hasOrgWideAccess) return true;
    return access.directReadableUnitIds.has(b.unitId);
  });

  const goalMap = new Map(state.goals.map((g) => [g.id, g]));
  const defMap = new Map(state.kpiDefinitions.map((d) => [d.id, d]));

  const hierarchyCatchballs: InjectedHierarchyCatchball[] = readableCatchballs.map((c) => {
    const g = goalMap.get(c.thread.goal);
    const ser = g?.kpiSeriesId ? state.kpiSeries.find((s) => s.id === g.kpiSeriesId) : undefined;
    const def = ser ? defMap.get(ser.definitionId) : undefined;
    return {
      id: c.thread.id,
      unitId: c.unitId,
      goalId: c.thread.goal,
      goalTitle: g?.title || c.thread.goal,
      promptLabel: c.promptLabel,
      target: c.thread.proposal.target,
      unit: g?.unit || def?.unit || '%',
      status: c.thread.status,
      due: c.thread.proposal.due || '2027-06-30',
    };
  });

  const hierarchyBlockers: InjectedHierarchyBlocker[] = readableBlockers.map((b) => ({
    id: b.blocker.id,
    unitId: b.unitId,
    summary: b.blocker.summary,
    category: b.blocker.category,
    severity: b.blocker.severity,
    status: b.blocker.status,
    owner: b.blocker.owner,
  }));

  const legacyGoals: StrategicGoal[] = allGoals.map((g) => {
    const unit = index.byId.get(g.unitId);
    const matchingSeries = kpiSeries.find((s) =>
      g.kpiSeriesId ? s.id === g.kpiSeriesId && s.unitId === g.unitId : s.definitionId === g.kpiDefinitionId && s.unitId === g.unitId
    );
    const def = matchingSeries ? defMap.get(matchingSeries.definitionId) : undefined;
    const periodSummary = matchingSeries && def
      ? getKpiPeriodSummary(
          {
            values: matchingSeries.values,
            targets: matchingSeries.targets,
            direction: def.direction,
            tolerance: def.tolerance,
            unit: def.unit,
          },
          state.reportingMonth
        )
      : undefined;
    const perfStatus = periodSummary
      ? periodSummary.selectedStatus.label
      : 'Not measured';
    const targetVal = g.target ?? periodSummary?.annualTarget ?? undefined;
    return {
      id: g.id,
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_local_admin',
      memberUids: [persona.uid],
      title: g.title,
      level: unitToLegacyLevel(unit),
      parent: g.parentGoalId || '',
      horizon: g.horizon || (unit?.kind === 'organization' && !g.parentGoalId ? 'strategic' : 'annual'),
      alignedStrategyGoalId: g.alignedStrategyGoalId,
      endYear: g.endYear,
      owner: g.ownerName || getUnitBreadcrumb(index, g.unitId),
      kpi: matchingSeries?.id || '',
      baseline: g.baseline,
      target: targetVal,
      unit: g.unit || def?.unit || '',
      performance: perfStatus,
      status: 'Active',
      approval: g.approval,
      year: g.year || state.reportingYear,
      planWhat: g.planWhat,
      resources: g.resources,
      planDue: g.planDue,
      evaluation: g.evaluation,
      revision: g.revision || 1,
      approvedSnapshot: g.approvedSnapshot,
      approvedHistory: g.approvedHistory,
      pendingRevision: g.pendingRevision,
    };
  });

  const legacyKpis: KpiMetric[] = kpiSeries.map((ser) => {
    const def = defMap.get(ser.definitionId) || {
      id: ser.definitionId,
      code: ser.definitionId,
      name: ser.definitionId,
      unit: '%',
      direction: 'higher' as const,
      tolerance: 0,
    };
    const evalSt = evaluateKpiAtMonth(
      { values: ser.values, targets: ser.targets, direction: def.direction, tolerance: def.tolerance, unit: def.unit },
      state.reportingMonth
    );
    void evalSt;
    return {
      id: ser.id,
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_local_admin',
      memberUids: [persona.uid],
      name: `${def.name} · ${getUnitBreadcrumb(index, ser.unitId)}`,
      unit: def.unit,
      direction: def.direction,
      tolerance: def.tolerance,
      year: ser.year,
      targets: ser.targets,
      values: ser.values,
      source: 'Manuell enhetsserie (ingen automatisk aggregering)',
    };
  });

  const legacyTasks: ProjectTask[] = tasks.map((tk) => ({
    id: tk.id,
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_local_admin',
    memberUids: [persona.uid],
    project: state.projects[0]?.project.id || 'PRJ_LOCAL_01',
    title: tk.title,
    owner: tk.assigneeUid,
    due: tk.due || '2027-02-15',
    status: tk.status,
  }));

  const legacyPulseCards: PulseCard[] = pulseCards.map((pc) => {
    const unit = index.byId.get(pc.unitId);
    return {
      id: pc.id,
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_local_admin',
      memberUids: [persona.uid],
      title: pc.title,
      scope: unitToLegacyLevel(unit),
      status: pc.status,
      routeType: 'Direct fix',
      kpi: 'KPI-OEE',
      owner: getUnitBreadcrumb(index, pc.unitId),
      due: pc.due || '2027-02-10',
      details: `Enhet: ${getUnitBreadcrumb(index, pc.unitId)}`,
      comments: [],
    };
  });

  const legacyReviews: PdcaReview[] = access.hasOrgWideAccess || persona.safeqmsRole !== 'Basic user'
    ? state.reviews
    : [];

  const legacyMembers: WorkspaceMember[] = LOCAL_HIERARCHY_PERSONAS.map((p) => {
    const primaryUnit = p.assignedUnitIds[0] ? index.byId.get(p.assignedUnitIds[0]) : undefined;
    const siteAncestor = primaryUnit
      ? getUnitAncestors(index, primaryUnit.id).find((a) => a.kind === 'site')
      : undefined;
    return {
      uid: p.uid,
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_local_admin',
      memberUids: [persona.uid],
      displayName: p.displayName,
      safeqmsRole: p.safeqmsRole,
      assignedSite: siteAncestor ? `Site: ${siteAncestor.name}` : '',
      assignedDepartment: primaryUnit?.kind === 'department' ? `Department: ${primaryUnit.name}` : '',
    };
  });

  const legacyPlans: StrategyPlan[] = [
    {
      id: state.scenario === 'oee_smed' ? 'PLAN_SMED_2027' : 'PLAN_2027',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_local_admin',
      memberUids: [persona.uid],
      name:
        state.scenario === 'oee_smed'
          ? 'Hoshin-plan · OEE 85 % & SMED (2027–2029)'
          : 'Strategiplan 2027 (ID-hierarki)',
      period: state.reportingYear,
      scope: 'Organization',
      status: 'Approved',
      revision: 1,
      owner: 'Koncernledning',
    },
  ];

  const legacyActivities: WorkspaceActivity[] = state.goalRevisions.map((rev) => ({
    id: rev.id,
    workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
    ownerUid: 'uid_local_admin',
    memberUids: [persona.uid],
    kind: 'goalRevision',
    payload: { goalId: rev.goalId, revision: rev.revision, at: rev.at, by: rev.by, summary: rev.summary },
    read: true,
  }));

  return {
    contextAncestorUnitIds: [...contextAncestorSet],
    directGoals,
    parentContextGoals,
    allGoals,
    tasks,
    pulseCards,
    kpiDefinitions: state.kpiDefinitions,
    kpiSeries,
    hierarchyCatchballs,
    hierarchyBlockers,
    legacyMembers,
    legacyPlans,
    legacyGoals,
    legacyKpis,
    legacyInitiatives: readableInitiatives.map((i) => i.initiative),
    legacyProjects: readableProjects.map((p) => p.project),
    legacyTasks,
    legacyPulseCards,
    legacyRelations: readableRelations,
    legacyKpiOwners: readableKpiOwners,
    legacyCatchballs: readableCatchballs.map((c) => c.thread),
    legacyBlockers: readableBlockers.map((b) => b.blocker),
    legacyReviews,
    legacyApprovals: readableApprovals.map((a) => a.approval),
    legacyActivities,
    canCompleteTask: (taskId: string) => {
      const target = state.tasks.find((tk) => tk.id === taskId);
      if (!target) return false;
      return canWriteUnitTask(index, principal, target);
    },
    canWriteKpiSeries: (seriesId: string) => {
      if (persona.safeqmsRole === 'Auditor' || persona.safeqmsRole === 'Basic user') {
        return false;
      }
      const target = state.kpiSeries.find((s) => s.id === seriesId);
      if (!target) return false;
      if (isOrgWideRole(persona.safeqmsRole)) return true;
      return access.directReadableUnitIds.has(target.unitId);
    },
    canActOnCatchball: (catchballId: string) => {
      if (persona.safeqmsRole === 'Auditor' || persona.safeqmsRole === 'Basic user') {
        return false;
      }
      const target = state.catchballs.find((c) => c.thread.id === catchballId);
      if (!target) return false;
      if (isOrgWideRole(persona.safeqmsRole)) return true;
      return access.directReadableUnitIds.has(target.unitId);
    },
    canResolveBlocker: (blockerId: string) => {
      if (persona.safeqmsRole === 'Auditor' || persona.safeqmsRole === 'Basic user') {
        return false;
      }
      const target = state.blockers.find((b) => b.blocker.id === blockerId);
      if (!target) return false;
      if (isOrgWideRole(persona.safeqmsRole)) return true;
      return access.directReadableUnitIds.has(target.unitId);
    },
  };
}
