// Built-in local synthetic ID-hierarchy example workspace adapter for the ordinary SafeQMS app shell.
// - Pure synthetic data (NEVER clones Nordic Operations or any live workspace).
// - ZERO Firebase imports and ZERO Firestore writes.
// - Reuses the exact ID-based domain authorization and rollup logic from src/domain/orgHierarchy.ts.
// - Session changes stay in browser sessionStorage until reset via "Återställ exempeldata".

import type {
  CatchballThread,
  EnabledModules,
  EscalatedBlocker,
  GoalApproval,
  Initiative,
  KpiMetric,
  PdcaReview,
  ProjectA3,
  ProjectTask,
  PulseCard,
  SafeQmsRole,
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
import { ISO_EXAMPLE_CATALOG } from './seedData';

export const LOCAL_HIERARCHY_WORKSPACE_ID = 'ws_local_id_hierarchy';
export const LOCAL_HIERARCHY_SESSION_KEY = 'safeqms_local_hierarchy_ws_v1';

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

export const LOCAL_HIERARCHY_GOALS: InjectedHierarchyGoal[] = [
  {
    id: 'G_ORG_01',
    unitId: 'org_koncern',
    title: 'Koncernmål OEE 80 %',
    approval: 'Approved',
    isPrivate: false,
    kpiDefinitionId: 'kdef_oee',
  },
  {
    id: 'G_ORG_02',
    unitId: 'org_koncern',
    title: 'Koncernmål Noll arbetsplatsolyckor',
    approval: 'Approved',
    isPrivate: false,
  },
  {
    id: 'G_UPP_SITE',
    unitId: 'site_uppsala',
    parentGoalId: 'G_ORG_01',
    title: 'Uppsala anläggningsmål OEE 75 %',
    approval: 'Approved',
    isPrivate: false,
  },
  {
    id: 'G_UPP_PROD_APP',
    unitId: 'dept_uppsala_prod',
    parentGoalId: 'G_UPP_SITE',
    title: 'Uppsala Produktion · Minska ställtid',
    approval: 'Approved',
    isPrivate: false,
    kpiDefinitionId: 'kdef_oee',
  },
  {
    id: 'G_UPP_PROD_DRAFT',
    unitId: 'dept_uppsala_prod',
    parentGoalId: 'G_UPP_SITE',
    title: 'Uppsala Produktion · Internt utkast',
    approval: 'Draft',
    isPrivate: true,
  },
  {
    id: 'G_UPP_MAINT',
    unitId: 'dept_uppsala_maint',
    parentGoalId: 'G_UPP_SITE',
    title: 'Uppsala Underhåll · Förebyggande tillsyn',
    approval: 'Approved',
    isPrivate: false,
  },
  {
    id: 'G_FAL_SITE',
    unitId: 'site_falkenberg',
    parentGoalId: 'G_ORG_01',
    title: 'Falkenberg anläggningsmål OEE 74 %',
    approval: 'Approved',
    isPrivate: false,
  },
  {
    id: 'G_FAL_PROD_PRIV',
    unitId: 'dept_falkenberg_prod',
    parentGoalId: 'G_FAL_SITE',
    title: 'Falkenberg Produktion · Privat effektiviseringsmål',
    approval: 'Approved',
    isPrivate: true,
    kpiDefinitionId: 'kdef_oee',
  },
  {
    id: 'G_FAL_MAINT',
    unitId: 'dept_falkenberg_maint',
    parentGoalId: 'G_FAL_SITE',
    title: 'Falkenberg Underhåll · Maskintillgänglighet',
    approval: 'Approved',
    isPrivate: false,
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

// Single shared KPI definition; aggregation is explicitly manual_only (never auto-averaged across sites)
export const LOCAL_HIERARCHY_KPI_DEFINITIONS: InjectedHierarchyKpiDefinition[] = [
  {
    id: 'kdef_oee',
    code: 'KPI-OEE',
    name: 'Overall Equipment Effectiveness (OEE)',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
  },
];

const INITIAL_LOCAL_KPI_SERIES: InjectedHierarchyKpiSeries[] = [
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

interface LocalCatchballRecord {
  unitId: string;
  promptLabel: string;
  thread: CatchballThread;
}

interface LocalBlockerRecord {
  unitId: string;
  blocker: EscalatedBlocker;
}

const INITIAL_LOCAL_CATCHBALLS: LocalCatchballRecord[] = [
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
      recipientScope: 'Department: Production',
      recipientRole: 'Department director',
      status: 'Awaiting department',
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
      recipientScope: 'Department: Production',
      recipientRole: 'Department director',
      status: 'Awaiting department',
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

const INITIAL_LOCAL_BLOCKERS: LocalBlockerRecord[] = [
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
    },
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
    },
  },
];

export interface LocalHierarchySessionState {
  tasks: InjectedHierarchyTask[];
  kpiSeries: InjectedHierarchyKpiSeries[];
  catchballs: LocalCatchballRecord[];
  blockers: LocalBlockerRecord[];
  changeCount: number;
}

export function createInitialLocalHierarchyState(): LocalHierarchySessionState {
  return {
    tasks: INITIAL_LOCAL_TASKS.map((t) => ({ ...t })),
    kpiSeries: INITIAL_LOCAL_KPI_SERIES.map((s) => ({
      ...s,
      targets: [...s.targets],
      values: [...s.values],
    })),
    catchballs: INITIAL_LOCAL_CATCHBALLS.map((c) => ({
      unitId: c.unitId,
      promptLabel: c.promptLabel,
      thread: {
        ...c.thread,
        proposal: { ...c.thread.proposal },
        messages: c.thread.messages.map((m) => ({ ...m })),
      },
    })),
    blockers: INITIAL_LOCAL_BLOCKERS.map((b) => ({
      unitId: b.unitId,
      blocker: { ...b.blocker },
    })),
    changeCount: 0,
  };
}

export function loadLocalHierarchySessionState(): LocalHierarchySessionState {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(LOCAL_HIERARCHY_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as LocalHierarchySessionState;
        if (
          Array.isArray(parsed?.tasks) &&
          Array.isArray(parsed?.kpiSeries) &&
          Array.isArray(parsed?.catchballs) &&
          Array.isArray(parsed?.blockers)
        ) {
          return {
            tasks: parsed.tasks,
            kpiSeries: parsed.kpiSeries,
            catchballs: parsed.catchballs,
            blockers: parsed.blockers,
            changeCount: Number(parsed.changeCount || 0),
          };
        }
      }
    }
  } catch {
    // Fallback to clean initial state
  }
  return createInitialLocalHierarchyState();
}

export function saveLocalHierarchySessionState(state: LocalHierarchySessionState): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(LOCAL_HIERARCHY_SESSION_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage unavailability
  }
}

export function clearLocalHierarchySessionState(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(LOCAL_HIERARCHY_SESSION_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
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

export interface ScopedLocalWorkspaceProjection {
  contextAncestorUnitIds: string[];
  directGoals: InjectedHierarchyGoal[];
  parentContextGoals: InjectedHierarchyGoal[];
  allGoals: InjectedHierarchyGoal[];
  tasks: InjectedHierarchyTask[];
  pulseCards: InjectedHierarchyPulseCard[];
  kpiSeries: InjectedHierarchyKpiSeries[];
  hierarchyCatchballs: InjectedHierarchyCatchball[];
  hierarchyBlockers: InjectedHierarchyBlocker[];
  // Legacy-shaped projections strictly filtered by the active principal's ID-based access
  legacyMembers: WorkspaceMember[];
  legacyPlans: StrategyPlan[];
  legacyGoals: StrategicGoal[];
  legacyKpis: KpiMetric[];
  legacyInitiatives: Initiative[];
  legacyProjects: ProjectA3[];
  legacyTasks: ProjectTask[];
  legacyPulseCards: PulseCard[];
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

  for (const g of LOCAL_HIERARCHY_GOALS) {
    const perm = canReadUnitGoal(index, principal, g);
    if (!perm.allowed) continue;
    allGoals.push(g);
    if (perm.relation === 'direct') directGoals.push(g);
    else if (perm.relation === 'parent_context') parentContextGoals.push(g);
  }

  const tasks = state.tasks.filter((tk) => canReadUnitTask(index, principal, tk));
  const pulseCards = LOCAL_HIERARCHY_PULSE_CARDS.filter((pc) =>
    canReadUnitPulseCard(index, principal, pc)
  );
  const kpiSeries = state.kpiSeries.filter((ser) => {
    if (access.hasOrgWideAccess) return true;
    return access.directReadableUnitIds.has(ser.unitId);
  });

  const readableCatchballs = state.catchballs.filter((c) => {
    if (persona.safeqmsRole === 'Basic user') return false;
    if (access.hasOrgWideAccess) return true;
    return access.directReadableUnitIds.has(c.unitId);
  });

  const readableBlockers = state.blockers.filter((b) => {
    if (access.hasOrgWideAccess) return true;
    return access.directReadableUnitIds.has(b.unitId);
  });

  const goalMap = new Map(LOCAL_HIERARCHY_GOALS.map((g) => [g.id, g]));

  const hierarchyCatchballs: InjectedHierarchyCatchball[] = readableCatchballs.map((c) => {
    const g = goalMap.get(c.thread.goal);
    return {
      id: c.thread.id,
      unitId: c.unitId,
      goalId: c.thread.goal,
      goalTitle: g?.title || c.thread.goal,
      promptLabel: c.promptLabel,
      target: c.thread.proposal.target,
      unit: '%',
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

  // Legacy-shaped projections strictly derived from the already-filtered ID-scoped collections
  // so shared views (CatchballDetailPage, ReviewsPage, DailyBoardPage, etc.) never leak cross-site data.
  const legacyGoals: StrategicGoal[] = allGoals.map((g) => {
    const unit = index.byId.get(g.unitId);
    const matchingSeries = kpiSeries.find((s) => s.unitId === g.unitId);
    const targetVal = matchingSeries
      ? Number(matchingSeries.targets[matchingSeries.targets.length - 1] ?? 75)
      : 100;
    return {
      id: g.id,
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_local_admin',
      memberUids: [persona.uid],
      title: g.title,
      level: unitToLegacyLevel(unit),
      parent: g.parentGoalId || '',
      owner: getUnitBreadcrumb(index, g.unitId),
      kpi: matchingSeries?.id || '',
      target: targetVal,
      unit: matchingSeries ? '%' : '',
      performance: 'On track',
      status: 'Active',
      approval: g.approval,
      year: '2027',
      revision: 1,
    };
  });

  const defMap = new Map(LOCAL_HIERARCHY_KPI_DEFINITIONS.map((d) => [d.id, d]));
  const legacyKpis: KpiMetric[] = kpiSeries.map((ser) => {
    const def = defMap.get(ser.definitionId)!;
    return {
      id: ser.id,
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_local_admin',
      memberUids: [persona.uid],
      name: `${def.name} · ${getUnitBreadcrumb(index, ser.unitId)}`,
      unit: def.unit,
      direction: def.direction,
      tolerance: def.tolerance,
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
    project: 'PRJ_LOCAL_01',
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

  const legacyReviews: PdcaReview[] =
    readableBlockers.length > 0
      ? [
          {
            id: 'REV_UPP_2027_02',
            workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
            ownerUid: 'uid_local_admin',
            memberUids: [persona.uid],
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
        ]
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
      id: 'PLAN_2027',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      ownerUid: 'uid_local_admin',
      memberUids: [persona.uid],
      name: 'Strategiplan 2027 (ID-hierarki)',
      period: '2027',
      scope: 'Organization',
      status: 'Approved',
      revision: 1,
      owner: 'Koncernledning',
    },
  ];

  return {
    contextAncestorUnitIds: [...contextAncestorSet],
    directGoals,
    parentContextGoals,
    allGoals,
    tasks,
    pulseCards,
    kpiSeries,
    hierarchyCatchballs,
    hierarchyBlockers,
    legacyMembers,
    legacyPlans,
    legacyGoals,
    legacyKpis,
    legacyInitiatives: [],
    legacyProjects: [],
    legacyTasks,
    legacyPulseCards,
    legacyCatchballs: readableCatchballs.map((c) => c.thread),
    legacyBlockers: readableBlockers.map((b) => b.blocker),
    legacyReviews,
    legacyApprovals: [],
    legacyActivities: [],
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
