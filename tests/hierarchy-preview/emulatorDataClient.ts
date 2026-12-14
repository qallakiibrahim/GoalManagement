// Isolated Firestore Emulator Data Client for SafeQMS Hierarchy Integration Preview & Tests.
// NEVER imports src/lib/firebase.ts or firebase-applet-config.json.
// Strictly restricted to offline demo-* emulator projects on loopback.

import type { OrgUnit, UnitScopedGoal, UnitScopedPulseCard, UnitScopedTask } from '../../src/domain/orgHierarchy';
import { isOrgWideRole } from '../../src/domain/orgHierarchy';
import type { SafeQmsRole } from '../../src/types/safeqms';

export const ALLOWED_EMULATOR_PROJECT_ID = 'demo-safeqms-hierarchy';
export const ALLOWED_EMULATOR_HOSTS = new Set(['127.0.0.1', 'localhost']);

export function assertOfflineEmulatorConfig(projectId: string, host: string): void {
  if (!projectId || !projectId.startsWith('demo-')) {
    throw new Error(
      `Blocked non-demo Firebase projectId "${projectId}". Integration preview/tests may ONLY use offline demo-* emulator projects.`
    );
  }
  if (!ALLOWED_EMULATOR_HOSTS.has(host)) {
    throw new Error(
      `Blocked non-loopback emulator host "${host}". Only 127.0.0.1 or localhost is permitted.`
    );
  }
}

export interface EmulatorMemberRecord {
  uid: string;
  workspaceId: string;
  displayName: string;
  safeqmsRole: SafeQmsRole;
  assignedUnitIds: string[];
  contextAncestorUnitIds: string[];
}

export interface EmulatorKpiDefinition {
  id: string;
  workspaceId: string;
  code: string;
  name: string;
  unit: string;
  direction: 'higher' | 'lower' | 'range';
  tolerance: number;
  aggregationRule: string;
}

export interface EmulatorKpiSeries {
  id: string;
  workspaceId: string;
  definitionId: string;
  unitId: string;
  year: string;
  isPrivate?: boolean;
  targets: (number | null)[];
  values: (number | null)[];
}

export interface EmulatorGoalRecord extends UnitScopedGoal {
  workspaceId: string;
  kpiDefinitionId?: string;
}

export interface EmulatorTaskRecord extends UnitScopedTask {
  workspaceId: string;
  due?: string;
  updatedAt?: string;
}

export interface EmulatorPulseCardRecord extends UnitScopedPulseCard {
  workspaceId: string;
  due?: string;
}

export interface EmulatorWorkspaceSnapshot {
  workspaceId: string;
  member: EmulatorMemberRecord;
  orgUnits: OrgUnit[];
  directGoals: EmulatorGoalRecord[];
  parentContextGoals: EmulatorGoalRecord[];
  allGoals: EmulatorGoalRecord[];
  tasks: EmulatorTaskRecord[];
  pulseCards: EmulatorPulseCardRecord[];
  kpiDefinitions: EmulatorKpiDefinition[];
  kpiSeries: EmulatorKpiSeries[];
}

/**
 * Dependency-injected Firestore SDK operations so both the standalone test package
 * (firebase@12 + @firebase/rules-unit-testing) and the Vite preview entry use their
 * own matching Firestore SDK instance without cross-version instance conflicts.
 */
export interface FirestoreSdkOps {
  collection: (...args: any[]) => any;
  doc: (...args: any[]) => any;
  query: (...args: any[]) => any;
  where: (...args: any[]) => any;
  getDoc: (ref: any) => Promise<any>;
  getDocs: (q: any) => Promise<any>;
  updateDoc: (ref: any, data: Record<string, any>) => Promise<void>;
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of items) {
    map.set(item.id, item);
  }
  return [...map.values()];
}

function mapDocs<T>(snap: any): T[] {
  return snap.docs.map((d: any) => d.data() as T);
}

/**
 * Loads the authenticated principal's exact allowed dataset directly from the local
 * Firestore Emulator using queries that comply with firestore.hierarchy.rules.
 */
export async function loadScopedWorkspaceFromEmulator(params: {
  db: any;
  ops: FirestoreSdkOps;
  projectId: string;
  host: string;
  workspaceId: string;
  uid: string;
}): Promise<EmulatorWorkspaceSnapshot> {
  const { db, ops, projectId, host, workspaceId, uid } = params;
  assertOfflineEmulatorConfig(projectId, host);

  const memberSnap = await ops.getDoc(ops.doc(db, 'workspaces', workspaceId, 'members', uid));
  if (!memberSnap.exists()) {
    throw new Error(`Synthetic member "${uid}" not found in workspace "${workspaceId}".`);
  }
  const member = memberSnap.data() as EmulatorMemberRecord;
  const assignedUnitIds = Array.isArray(member.assignedUnitIds) ? member.assignedUnitIds : [];
  const contextAncestorUnitIds = Array.isArray(member.contextAncestorUnitIds)
    ? member.contextAncestorUnitIds
    : [];

  const col = (name: string) => ops.collection(db, 'workspaces', workspaceId, name);

  // 1. Org-wide roles (Administratör, General director, QMS auditor)
  if (isOrgWideRole(member.safeqmsRole)) {
    const [unitsSnap, goalsSnap, tasksSnap, pulseSnap, defsSnap, seriesSnap] = await Promise.all([
      ops.getDocs(col('orgUnits')),
      ops.getDocs(col('goals')),
      ops.getDocs(col('tasks')),
      ops.getDocs(col('pulseCards')),
      ops.getDocs(col('kpiDefinitions')),
      ops.getDocs(col('kpiSeries')),
    ]);
    const allGoals = mapDocs<EmulatorGoalRecord>(goalsSnap);
    return {
      workspaceId,
      member,
      orgUnits: mapDocs<OrgUnit>(unitsSnap),
      directGoals: allGoals,
      parentContextGoals: [],
      allGoals,
      tasks: mapDocs<EmulatorTaskRecord>(tasksSnap),
      pulseCards: mapDocs<EmulatorPulseCardRecord>(pulseSnap),
      kpiDefinitions: mapDocs<EmulatorKpiDefinition>(defsSnap),
      kpiSeries: mapDocs<EmulatorKpiSeries>(seriesSnap),
    };
  }

  // 2. Scoped roles with ZERO assignments -> strictly ZERO access (never fall back to Organization)
  if (assignedUnitIds.length === 0) {
    return {
      workspaceId,
      member,
      orgUnits: [],
      directGoals: [],
      parentContextGoals: [],
      allGoals: [],
      tasks: [],
      pulseCards: [],
      kpiDefinitions: [],
      kpiSeries: [],
    };
  }

  // 3. Scoped roles with explicit assignedUnitIds (+ strict non-private ancestor context)
  const isBasic = member.safeqmsRole === 'Basic user';

  const directUnitsPromise = ops.getDocs(ops.query(col('orgUnits'), ops.where('id', 'in', assignedUnitIds)));
  const ancestorUnitsPromise =
    contextAncestorUnitIds.length > 0
      ? ops.getDocs(ops.query(col('orgUnits'), ops.where('id', 'in', contextAncestorUnitIds)))
      : Promise.resolve({ docs: [] });

  const directGoalsQuery = isBasic
    ? ops.query(
        col('goals'),
        ops.where('unitId', 'in', assignedUnitIds),
        ops.where('approval', '==', 'Approved')
      )
    : ops.query(col('goals'), ops.where('unitId', 'in', assignedUnitIds));

  const parentGoalsPromise =
    contextAncestorUnitIds.length > 0
      ? ops.getDocs(
          isBasic
            ? ops.query(
                col('goals'),
                ops.where('unitId', 'in', contextAncestorUnitIds),
                ops.where('isPrivate', '==', false),
                ops.where('approval', '==', 'Approved')
              )
            : ops.query(
                col('goals'),
                ops.where('unitId', 'in', contextAncestorUnitIds),
                ops.where('isPrivate', '==', false)
              )
        )
      : Promise.resolve({ docs: [] });

  const tasksPromise = ops.getDocs(ops.query(col('tasks'), ops.where('unitId', 'in', assignedUnitIds)));
  const pulsePromise = ops.getDocs(ops.query(col('pulseCards'), ops.where('unitId', 'in', assignedUnitIds)));
  const defsPromise = ops.getDocs(col('kpiDefinitions'));
  const directSeriesPromise = ops.getDocs(ops.query(col('kpiSeries'), ops.where('unitId', 'in', assignedUnitIds)));
  const parentSeriesPromise =
    contextAncestorUnitIds.length > 0
      ? ops.getDocs(
          ops.query(
            col('kpiSeries'),
            ops.where('unitId', 'in', contextAncestorUnitIds),
            ops.where('isPrivate', '==', false)
          )
        )
      : Promise.resolve({ docs: [] });

  const [
    directUnitsSnap,
    ancestorUnitsSnap,
    directGoalsSnap,
    parentGoalsSnap,
    tasksSnap,
    pulseSnap,
    defsSnap,
    directSeriesSnap,
    parentSeriesSnap,
  ] = await Promise.all([
    directUnitsPromise,
    ancestorUnitsPromise,
    ops.getDocs(directGoalsQuery),
    parentGoalsPromise,
    tasksPromise,
    pulsePromise,
    defsPromise,
    directSeriesPromise,
    parentSeriesPromise,
  ]);

  const orgUnits = dedupeById<OrgUnit>([
    ...mapDocs<OrgUnit>(ancestorUnitsSnap),
    ...mapDocs<OrgUnit>(directUnitsSnap),
  ]);
  const directGoals = mapDocs<EmulatorGoalRecord>(directGoalsSnap);
  const parentContextGoals = mapDocs<EmulatorGoalRecord>(parentGoalsSnap);
  const allGoals = dedupeById<EmulatorGoalRecord>([...directGoals, ...parentContextGoals]);
  const kpiSeries = dedupeById<EmulatorKpiSeries>([
    ...mapDocs<EmulatorKpiSeries>(directSeriesSnap),
    ...mapDocs<EmulatorKpiSeries>(parentSeriesSnap),
  ]);

  return {
    workspaceId,
    member,
    orgUnits,
    directGoals,
    parentContextGoals,
    allGoals,
    tasks: mapDocs<EmulatorTaskRecord>(tasksSnap),
    pulseCards: mapDocs<EmulatorPulseCardRecord>(pulseSnap),
    kpiDefinitions: mapDocs<EmulatorKpiDefinition>(defsSnap),
    kpiSeries,
  };
}

/**
 * Persists a task completion directly to the local Firestore Emulator.
 * Governed strictly by firestore.hierarchy.rules (Basic user: own task in assigned unit, status+updatedAt only).
 */
export async function completeOwnTaskInEmulator(params: {
  db: any;
  ops: FirestoreSdkOps;
  projectId: string;
  host: string;
  workspaceId: string;
  taskId: string;
  updatedAt?: string;
}): Promise<void> {
  const { db, ops, projectId, host, workspaceId, taskId, updatedAt = '2027-02-05' } = params;
  assertOfflineEmulatorConfig(projectId, host);
  await ops.updateDoc(ops.doc(db, 'workspaces', workspaceId, 'tasks', taskId), {
    status: 'Done',
    updatedAt,
  });
}

/**
 * Persists a per-unit KPI series update directly to the local Firestore Emulator.
 * Governed strictly by firestore.hierarchy.rules (Director/Org-wide only, scoped to assigned unitId).
 */
export async function saveUnitKpiActualInEmulator(params: {
  db: any;
  ops: FirestoreSdkOps;
  projectId: string;
  host: string;
  workspaceId: string;
  seriesId: string;
  values: (number | null)[];
}): Promise<void> {
  const { db, ops, projectId, host, workspaceId, seriesId, values } = params;
  assertOfflineEmulatorConfig(projectId, host);
  await ops.updateDoc(ops.doc(db, 'workspaces', workspaceId, 'kpiSeries', seriesId), {
    values,
  });
}
