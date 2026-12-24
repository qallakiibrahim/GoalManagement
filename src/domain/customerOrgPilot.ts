// FAS 9E — Isolated Multi-Tenant Customer Org & Planning Pilot Domain Engine.
// Pure, immutable, zero-Firebase domain module strictly isolated from normal live runtime.
// Reuses existing orgHierarchy.ts & reportingPeriod.ts without any hardcoded sites or departments.

import type {
  InjectedHierarchyBlocker,
  InjectedHierarchyCatchball,
  InjectedHierarchyData,
  InjectedHierarchyGoal,
  InjectedHierarchyKpiDefinition,
  InjectedHierarchyKpiSeries,
  InjectedHierarchyPulseCard,
  InjectedHierarchyTask,
} from '../context/WorkspaceDataContext';
import type {
  CatchballThread,
  GoalApproval,
  GoalHorizon,
  Initiative,
  KpiMetric,
  KpiOwnerLink,
  MatrixRelation,
  SafeQmsRole,
  StrategicGoal,
} from '../types/safeqms';
import {
  type OrgUnit,
  type OrgUnitKind,
  type ScopedPrincipal,
  buildOrgHierarchyIndex,
  canReadUnitGoal,
  canReadUnitPulseCard,
  canReadUnitTask,
  canWriteUnitGoal,
  canWriteUnitPulseCard,
  canWriteUnitTask,
  getUnitAncestors,
  getUnitBreadcrumb,
  isOrgWideRole,
  resolvePrincipalUnitAccess,
} from './orgHierarchy';
import { hasStrictUnitMismatch } from './reportingPeriod';

export const VALID_SAFEQMS_ROLES: readonly SafeQmsRole[] = [
  'Administratör',
  'General director',
  'Department director',
  'QMS auditor',
  'Basic user',
  'Auditor',
] as const;

export interface CustomerPilotOrgUnit extends OrgUnit {
  workspaceId: string;
  active?: boolean;
}

export interface CustomerPilotMember {
  uid: string;
  workspaceId: string;
  displayName: string;
  safeqmsRole: SafeQmsRole;
  assignedUnitIds: string[];
  contextAncestorUnitIds: string[];
}

export interface CustomerPilotApprovedSnapshot {
  title: string;
  target: number | null;
  unit: string;
  horizon: GoalHorizon;
  year: string;
  endYear?: string;
  unitId: string;
  parentGoalId?: string;
  kpiSeriesId?: string;
}

export interface CustomerPilotGoal {
  id: string;
  workspaceId: string;
  title: string;
  pillar: string;
  horizon: GoalHorizon;
  year: string;
  endYear?: string;
  unitId: string;
  parentGoalId?: string;
  kpiSeriesId?: string;
  owner: string;
  createdByUid: string;
  target: number | null;
  unit: string;
  approval: 'Draft' | 'Pending' | 'Approved' | 'Rejected';
  approvedRevision: number;
  approvedAt?: string;
  approvedByUid?: string;
  approvedSnapshot?: CustomerPilotApprovedSnapshot;
  isPrivate?: boolean;
  isoRefs?: string[];
  description?: string;
}

export interface CustomerPilotKpiDefinition {
  id: string;
  workspaceId: string;
  name: string;
  unit: string;
  direction: KpiMetric['direction'];
  tolerance: number;
  frequency: 'monthly' | 'quarterly' | 'weekly';
}

export interface CustomerPilotKpiSeries {
  id: string;
  workspaceId: string;
  kpiDefId: string;
  unitId: string;
  goalId?: string;
  year: string;
  targets: Array<number | null>;
  values: Array<number | null>;
  owner?: string;
}

export interface CustomerPilotTask {
  id: string;
  workspaceId: string;
  title: string;
  unitId: string;
  goalId?: string;
  assigneeUid: string;
  status: 'Not started' | 'In progress' | 'Done';
  dueDate: string;
}

export interface CustomerPilotPulseCard {
  id: string;
  workspaceId: string;
  title: string;
  unitId: string;
  status: 'Team action' | 'Escalated' | 'Done';
}

export interface CustomerPilotCatchballMessage {
  id: string;
  authorUid: string;
  authorRole: SafeQmsRole;
  message: string;
  proposedTarget?: number | null;
  createdAt: string;
}

export interface CustomerPilotCatchball {
  id: string;
  workspaceId: string;
  goalId: string;
  unitId: string;
  originRole: SafeQmsRole;
  status: 'Open' | 'Countered' | 'Aligned';
  messages: CustomerPilotCatchballMessage[];
  updatedAt: string;
}

export interface CustomerPilotApproval {
  id: string;
  workspaceId: string;
  goalId: string;
  unitId: string;
  revision: number;
  status: 'Approved' | 'Rejected';
  decidedByUid: string;
  decidedByRole: SafeQmsRole;
  comment: string;
  decidedAt: string;
  approvedSnapshot: CustomerPilotApprovedSnapshot;
}

export interface CustomerPilotInitiative {
  id: string;
  workspaceId: string;
  title: string;
  goalId: string;
  unitId: string;
  kpiSeriesId?: string;
  owner: string;
  status: string;
  progress: number;
}

export interface CustomerPilotTenantState {
  schemaVersion: 'pilot-v1';
  workspaceId: string;
  workspaceName: string;
  planningYear: string;
  createdAt: string;
  units: CustomerPilotOrgUnit[];
  members: CustomerPilotMember[];
  goals: CustomerPilotGoal[];
  kpiDefinitions: CustomerPilotKpiDefinition[];
  kpiSeries: CustomerPilotKpiSeries[];
  initiatives: CustomerPilotInitiative[];
  tasks: CustomerPilotTask[];
  pulseCards: CustomerPilotPulseCard[];
  catchballs: CustomerPilotCatchball[];
  approvals: CustomerPilotApproval[];
  blockers: Array<InjectedHierarchyBlocker & { workspaceId: string }>;
}

export interface CustomerPilotBackup {
  workspaceId: string;
  checksum: string;
  capturedAt: string;
  serializedState: string;
}

export type PilotResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

export interface AuthDecision {
  allowed: boolean;
  code: string;
  reason: string;
}

const VALID_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function isValidId(id: string): boolean {
  return VALID_ID_RE.test(id.trim());
}

function isValidRole(role: string): role is SafeQmsRole {
  return (VALID_SAFEQMS_ROLES as readonly string[]).includes(role);
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`).join(',')}}`;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function computePilotStateChecksum(state: CustomerPilotTenantState): string {
  const canonical = canonicalStringify(state);
  return `pilot1_${fnv1aHex(canonical)}_${canonical.length}`;
}

function isFiniteNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Returns true ONLY if the unit exists in the given workspace, is active (`active !== false`),
 * and every ancestor up to the root is also active in the same workspace.
 */
export function isUnitActiveInHierarchy(
  workspaceId: string,
  units: CustomerPilotOrgUnit[],
  unitId: string
): boolean {
  const byId = new Map<string, CustomerPilotOrgUnit>();
  for (const u of units) {
    if (u && u.workspaceId === workspaceId) {
      byId.set(u.id, u);
    }
  }
  const visited = new Set<string>();
  let cursor: string | null = unitId;
  while (cursor !== null) {
    if (visited.has(cursor)) return false;
    visited.add(cursor);
    const unit = byId.get(cursor);
    if (!unit || unit.workspaceId !== workspaceId || unit.active === false) {
      return false;
    }
    cursor = unit.parentId;
  }
  return visited.size > 0;
}

export function validateCustomerOrgStructure(
  workspaceId: string,
  units: CustomerPilotOrgUnit[]
): PilotResult<{ rootId: string; unitCount: number }> {
  const cleanWs = workspaceId.trim();
  if (!cleanWs || !isValidId(cleanWs)) {
    return { ok: false, code: 'invalid_workspace_id', message: 'Ogiltigt workspaceId.' };
  }
  if (!Array.isArray(units) || units.length === 0) {
    return { ok: false, code: 'empty_org_structure', message: 'Organisationsstrukturen måste innehålla en rotnod.' };
  }

  const byId = new Map<string, CustomerPilotOrgUnit>();
  const roots: CustomerPilotOrgUnit[] = [];

  for (const u of units) {
    if (!u || typeof u !== 'object') {
      return { ok: false, code: 'invalid_unit', message: 'Ogiltig enhetspost.' };
    }
    if (u.workspaceId !== cleanWs) {
      return {
        ok: false,
        code: 'cross_workspace_unit',
        message: `Enhet "${u.id}" tillhör arbetsyta "${u.workspaceId}" i stället för "${cleanWs}".`,
      };
    }
    const cleanId = (u.id || '').trim();
    const cleanName = (u.name || '').trim();
    if (!cleanId || !isValidId(cleanId)) {
      return { ok: false, code: 'invalid_unit_id', message: `Ogiltigt enhets-ID "${u.id}".` };
    }
    if (!cleanName) {
      return { ok: false, code: 'empty_unit_name', message: `Enhet "${cleanId}" saknar namn.` };
    }
    if (u.kind !== 'organization' && u.kind !== 'site' && u.kind !== 'department') {
      return { ok: false, code: 'invalid_unit_kind', message: `Okänd enhetstyp "${String(u.kind)}".` };
    }
    if (byId.has(cleanId)) {
      return { ok: false, code: 'duplicate_unit_id', message: `Duplicerat enhets-ID "${cleanId}".` };
    }
    byId.set(cleanId, u);
    if (u.kind === 'organization') {
      roots.push(u);
    }
  }

  if (roots.length !== 1) {
    return {
      ok: false,
      code: roots.length === 0 ? 'missing_root_unit' : 'multiple_root_units',
      message: `Exakt en organisationsrot (kind: "organization") krävs, hittade ${roots.length}.`,
    };
  }
  if (roots[0].parentId !== null) {
    return {
      ok: false,
      code: 'root_has_parent',
      message: 'Organisationsroten får inte ha parentId.',
    };
  }

  // Validate parent references, kind hierarchy, cycles, and sibling uniqueness
  const siblingNamesByParent = new Map<string, Set<string>>();

  for (const u of units) {
    if (u.kind !== 'organization') {
      if (!u.parentId || !byId.has(u.parentId)) {
        return {
          ok: false,
          code: 'invalid_parent_unit',
          message: `Enhet "${u.id}" pekar på saknad eller extern förälder "${String(u.parentId)}".`,
        };
      }
      if (u.parentId === u.id) {
        return {
          ok: false,
          code: 'hierarchy_cycle',
          message: `Enhet "${u.id}" kan inte vara sin egen förälder.`,
        };
      }
      const parent = byId.get(u.parentId)!;
      if (u.kind === 'site' && parent.kind !== 'organization') {
        return {
          ok: false,
          code: 'invalid_kind_hierarchy',
          message: `Anläggning "${u.name}" måste ligga direkt under organisationen, inte under "${parent.kind}".`,
        };
      }
      if (u.kind === 'department' && parent.kind !== 'site' && parent.kind !== 'organization') {
        return {
          ok: false,
          code: 'invalid_kind_hierarchy',
          message: `Avdelning "${u.name}" kan bara ligga under en anläggning eller direkt under organisationen, inte under "${parent.kind}".`,
        };
      }
    }

    // Cycle detection by walking parent pointers
    const visited = new Set<string>([u.id]);
    let cursor: string | null = u.parentId;
    while (cursor !== null) {
      if (visited.has(cursor)) {
        return {
          ok: false,
          code: 'hierarchy_cycle',
          message: `Cykel upptäckt i organisationshierarkin vid enhet "${u.id}".`,
        };
      }
      visited.add(cursor);
      const next = byId.get(cursor);
      if (!next) {
        return {
          ok: false,
          code: 'invalid_parent_unit',
          message: `Bruten föräldralänk "${cursor}" i hierarkin.`,
        };
      }
      cursor = next.parentId;
    }

    // Sibling name uniqueness within the SAME parentId (identical names under DIFFERENT parents are allowed!)
    const parentKey = u.parentId ?? '__ROOT__';
    let siblingSet = siblingNamesByParent.get(parentKey);
    if (!siblingSet) {
      siblingSet = new Set<string>();
      siblingNamesByParent.set(parentKey, siblingSet);
    }
    const norm = normalizeName(u.name);
    if (siblingSet.has(norm)) {
      return {
        ok: false,
        code: 'duplicate_sibling_name',
        message: `Duplicerat enhetsnamn "${u.name.trim()}" under samma överordnade enhet (${parentKey}).`,
      };
    }
    siblingSet.add(norm);
  }

  return { ok: true, data: { rootId: roots[0].id, unitCount: units.length } };
}

export function createBlankCustomerTenant(params: {
  workspaceId: string;
  workspaceName: string;
  rootUnitId: string;
  rootName: string;
  planningYear?: string;
  createdAt?: string;
}): PilotResult<CustomerPilotTenantState> {
  const workspaceId = (params.workspaceId || '').trim();
  const workspaceName = (params.workspaceName || '').trim();
  const rootUnitId = (params.rootUnitId || '').trim();
  const rootName = (params.rootName || '').trim();
  const planningYear = (params.planningYear || '2027').trim();

  if (!workspaceId || !isValidId(workspaceId)) {
    return { ok: false, code: 'invalid_workspace_id', message: 'Ogiltigt workspaceId.' };
  }
  if (!workspaceName) {
    return { ok: false, code: 'empty_workspace_name', message: 'Arbetsytans namn får inte vara tomt.' };
  }
  if (!rootUnitId || !isValidId(rootUnitId)) {
    return { ok: false, code: 'invalid_unit_id', message: 'Ogiltigt rootUnitId.' };
  }
  if (!rootName) {
    return { ok: false, code: 'empty_unit_name', message: 'Organisationsnamn får inte vara tomt.' };
  }
  if (!/^\d{4}$/.test(planningYear)) {
    return { ok: false, code: 'invalid_planning_year', message: 'Planår måste anges som fyra siffror (YYYY).' };
  }

  const rootUnit: CustomerPilotOrgUnit = {
    id: rootUnitId,
    workspaceId,
    name: rootName,
    kind: 'organization',
    parentId: null,
    active: true,
  };

  const validation = validateCustomerOrgStructure(workspaceId, [rootUnit]);
  if (!validation.ok) return validation;

  return {
    ok: true,
    data: {
      schemaVersion: 'pilot-v1',
      workspaceId,
      workspaceName,
      planningYear,
      createdAt: params.createdAt || '2027-01-01T08:00:00.000Z',
      units: [rootUnit],
      members: [],
      goals: [],
      kpiDefinitions: [],
      kpiSeries: [],
      initiatives: [],
      tasks: [],
      pulseCards: [],
      catchballs: [],
      approvals: [],
      blockers: [],
    },
  };
}

export function addCustomerOrgUnit(
  state: CustomerPilotTenantState,
  input: {
    id: string;
    name: string;
    kind: Exclude<OrgUnitKind, 'organization'> | OrgUnitKind;
    parentId: string | null;
    workspaceId?: string;
    active?: boolean;
  }
): PilotResult<CustomerPilotTenantState> {
  const unitWorkspaceId = input.workspaceId ?? state.workspaceId;
  const candidate: CustomerPilotOrgUnit = {
    id: (input.id || '').trim(),
    workspaceId: unitWorkspaceId,
    name: (input.name || '').trim(),
    kind: input.kind,
    parentId: input.parentId,
    active: input.active ?? true,
  };

  if (candidate.parentId !== null && !isUnitActiveInHierarchy(state.workspaceId, state.units, candidate.parentId)) {
    const parentExists = state.units.some((u) => u.id === candidate.parentId && u.workspaceId === state.workspaceId);
    if (parentExists) {
      return {
        ok: false,
        code: 'inactive_parent_unit',
        message: `Kan inte lägga till underenhet under inaktiv enhet "${candidate.parentId}".`,
      };
    }
  }

  const nextUnits = [...state.units, candidate];
  const validation = validateCustomerOrgStructure(state.workspaceId, nextUnits);
  if (!validation.ok) return validation;

  return {
    ok: true,
    data: {
      ...state,
      units: nextUnits,
    },
  };
}

export function renameCustomerOrgUnit(
  state: CustomerPilotTenantState,
  unitId: string,
  newName: string
): PilotResult<CustomerPilotTenantState> {
  const existing = state.units.find((u) => u.id === unitId);
  if (!existing) {
    return { ok: false, code: 'unit_not_found', message: `Enhet "${unitId}" finns inte i arbetsytan.` };
  }
  const cleanName = (newName || '').trim();
  if (!cleanName) {
    return { ok: false, code: 'empty_unit_name', message: 'Nytt enhetsnamn får inte vara tomt.' };
  }
  const nextUnits = state.units.map((u) => (u.id === unitId ? { ...u, name: cleanName } : u));
  const validation = validateCustomerOrgStructure(state.workspaceId, nextUnits);
  if (!validation.ok) return validation;

  return {
    ok: true,
    data: {
      ...state,
      units: nextUnits,
    },
  };
}

export function computeContextAncestorUnitIds(
  units: CustomerPilotOrgUnit[],
  assignedUnitIds: string[]
): string[] {
  const index = buildOrgHierarchyIndex(units);
  const assignedSet = new Set(assignedUnitIds);
  const ancestors = new Set<string>();
  for (const unitId of assignedUnitIds) {
    for (const anc of getUnitAncestors(index, unitId)) {
      if (!assignedSet.has(anc.id)) {
        ancestors.add(anc.id);
      }
    }
  }
  return Array.from(ancestors).sort();
}

export function validateCustomerMemberAssignment(
  state: CustomerPilotTenantState,
  member: CustomerPilotMember
): PilotResult<CustomerPilotMember> {
  if (!member || typeof member !== 'object') {
    return { ok: false, code: 'invalid_member', message: 'Ogiltig medlemspost.' };
  }
  if (member.workspaceId !== state.workspaceId) {
    return {
      ok: false,
      code: 'cross_workspace_member',
      message: `Medlem "${member.uid}" tillhör arbetsyta "${member.workspaceId}", inte "${state.workspaceId}".`,
    };
  }
  if (!member.uid?.trim() || !isValidId(member.uid)) {
    return { ok: false, code: 'invalid_uid', message: 'Ogiltigt användar-ID.' };
  }
  if (!member.displayName?.trim()) {
    return { ok: false, code: 'empty_display_name', message: 'Medlemsnamn får inte vara tomt.' };
  }
  if (!isValidRole(member.safeqmsRole)) {
    return { ok: false, code: 'invalid_role', message: `Ogiltig roll "${String(member.safeqmsRole)}".` };
  }
  if (!Array.isArray(member.assignedUnitIds)) {
    return { ok: false, code: 'invalid_assigned_units', message: 'assignedUnitIds måste vara en lista.' };
  }

  const unitMap = new Map(state.units.map((u) => [u.id, u]));
  const dedupAssigned: string[] = [];
  const seen = new Set<string>();

  for (const unitId of member.assignedUnitIds) {
    const unit = unitMap.get(unitId);
    if (!unit || unit.workspaceId !== state.workspaceId) {
      return {
        ok: false,
        code: 'unknown_or_foreign_unit',
        message: `Tilldelat enhets-ID "${unitId}" saknas i arbetsyta "${state.workspaceId}".`,
      };
    }
    if (!isUnitActiveInHierarchy(state.workspaceId, state.units, unitId)) {
      return {
        ok: false,
        code: 'inactive_unit_assignment',
        message: `Enhet "${unitId}" (eller dess överordnade enhet) är inaktiv och kan inte tilldelas.`,
      };
    }
    if (!seen.has(unitId)) {
      seen.add(unitId);
      dedupAssigned.push(unitId);
    }
  }

  const expectedAncestors = computeContextAncestorUnitIds(state.units, dedupAssigned);
  const providedAncestors = Array.isArray(member.contextAncestorUnitIds)
    ? Array.from(new Set(member.contextAncestorUnitIds)).sort()
    : [];

  if (
    providedAncestors.length !== expectedAncestors.length ||
    providedAncestors.some((id, idx) => id !== expectedAncestors[idx])
  ) {
    return {
      ok: false,
      code: 'forged_context_ancestors',
      message: `Ogiltiga eller manipulerade contextAncestorUnitIds för "${member.uid}".`,
    };
  }

  return {
    ok: true,
    data: {
      uid: member.uid.trim(),
      workspaceId: state.workspaceId,
      displayName: member.displayName.trim(),
      safeqmsRole: member.safeqmsRole,
      assignedUnitIds: dedupAssigned,
      contextAncestorUnitIds: expectedAncestors,
    },
  };
}

export function assignCustomerMember(
  state: CustomerPilotTenantState,
  input: {
    uid: string;
    displayName: string;
    safeqmsRole: SafeQmsRole;
    assignedUnitIds: string[];
    workspaceId?: string;
    /** Optional explicit ancestors; if passed, MUST match computed real ancestors or be rejected as forged. */
    contextAncestorUnitIds?: string[];
  }
): PilotResult<CustomerPilotTenantState> {
  const memberWorkspaceId = input.workspaceId ?? state.workspaceId;
  if (memberWorkspaceId !== state.workspaceId) {
    return {
      ok: false,
      code: 'cross_workspace_member',
      message: `Kan inte lägga till medlem från arbetsyta "${memberWorkspaceId}" i "${state.workspaceId}".`,
    };
  }

  const unitMap = new Map(state.units.map((u) => [u.id, u]));
  for (const unitId of input.assignedUnitIds || []) {
    const unit = unitMap.get(unitId);
    if (!unit || unit.workspaceId !== state.workspaceId) {
      return {
        ok: false,
        code: 'unknown_or_foreign_unit',
        message: `Enhets-ID "${unitId}" tillhör inte arbetsyta "${state.workspaceId}".`,
      };
    }
  }

  const dedupAssigned = Array.from(new Set(input.assignedUnitIds || []));
  const computedAncestors = computeContextAncestorUnitIds(state.units, dedupAssigned);
  const candidate: CustomerPilotMember = {
    uid: (input.uid || '').trim(),
    workspaceId: memberWorkspaceId,
    displayName: (input.displayName || '').trim(),
    safeqmsRole: input.safeqmsRole,
    assignedUnitIds: dedupAssigned,
    contextAncestorUnitIds: input.contextAncestorUnitIds ?? computedAncestors,
  };

  const validated = validateCustomerMemberAssignment(state, candidate);
  if (!validated.ok) return validated;

  const existingIdx = state.members.findIndex((m) => m.uid === validated.data.uid);
  const nextMembers =
    existingIdx >= 0
      ? state.members.map((m, i) => (i === existingIdx ? validated.data : m))
      : [...state.members, validated.data];

  return {
    ok: true,
    data: {
      ...state,
      members: nextMembers,
    },
  };
}

function toScopedPrincipal(member: CustomerPilotMember): ScopedPrincipal {
  return {
    uid: member.uid,
    role: member.safeqmsRole,
    assignedUnitIds: member.assignedUnitIds,
  };
}

/**
 * Strict tenant + membership boundary check.
 * Rejects ANY cross-tenant principal (including Tenant A's Administratör/VD/QMS auditor on Tenant B),
 * unregistered principals, role spoofing, or forged unit assignments.
 */
function verifyRegisteredTenantActor(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember
): PilotResult<CustomerPilotMember> {
  if (!actor || typeof actor !== 'object') {
    return { ok: false, code: 'missing_actor', message: 'Behörig användare saknas.' };
  }
  if (actor.workspaceId !== state.workspaceId) {
    return {
      ok: false,
      code: 'cross_tenant_denied',
      message: `Åtkomst nekad: användare i arbetsyta "${actor.workspaceId}" får aldrig läsa eller ändra "${state.workspaceId}".`,
    };
  }
  const registered = state.members.find((m) => m.uid === actor.uid && m.workspaceId === state.workspaceId);
  if (!registered) {
    return {
      ok: false,
      code: 'unregistered_member',
      message: `Användare "${actor.uid}" är inte medlem i arbetsyta "${state.workspaceId}".`,
    };
  }
  if (registered.safeqmsRole !== actor.safeqmsRole) {
    return {
      ok: false,
      code: 'forged_role',
      message: 'Rollanspråk matchar inte registrerat medlemskap.',
    };
  }
  const actorUnits = [...actor.assignedUnitIds].sort().join(',');
  const regUnits = [...registered.assignedUnitIds].sort().join(',');
  const actorAnc = [...actor.contextAncestorUnitIds].sort().join(',');
  const regAnc = [...registered.contextAncestorUnitIds].sort().join(',');
  if (actorUnits !== regUnits || actorAnc !== regAnc) {
    return {
      ok: false,
      code: 'forged_unit_assignment',
      message: 'Enhetstilldelning matchar inte registrerat medlemskap.',
    };
  }
  const validated = validateCustomerMemberAssignment(state, registered);
  if (!validated.ok) return validated;
  return { ok: true, data: validated.data };
}

export function canTenantPrincipalReadUnit(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  unitId: string
): AuthDecision {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return { allowed: false, code: verified.code, reason: verified.message };

  const unit = state.units.find((u) => u.id === unitId && u.workspaceId === state.workspaceId);
  if (!unit) {
    return { allowed: false, code: 'unit_not_in_tenant', reason: 'Enheten tillhör inte arbetsytan.' };
  }
  const index = buildOrgHierarchyIndex(state.units);
  const access = resolvePrincipalUnitAccess(index, toScopedPrincipal(verified.data));
  if (access.hasOrgWideAccess || access.directReadableUnitIds.has(unitId)) {
    return { allowed: true, code: 'allowed', reason: 'Direkt läsbehörighet.' };
  }
  if (access.parentContextUnitIds.has(unitId)) {
    return { allowed: true, code: 'allowed_context', reason: 'Överordnad läskontext.' };
  }
  return { allowed: false, code: 'unit_scope_denied', reason: 'Saknar behörighet till enheten.' };
}

export function canTenantPrincipalReadGoal(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  goal: CustomerPilotGoal
): AuthDecision {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return { allowed: false, code: verified.code, reason: verified.message };
  if (goal.workspaceId !== state.workspaceId) {
    return { allowed: false, code: 'cross_tenant_record', reason: 'Målet tillhör en annan arbetsyta.' };
  }
  const index = buildOrgHierarchyIndex(state.units);
  const perm = canReadUnitGoal(index, toScopedPrincipal(verified.data), {
    id: goal.id,
    title: goal.title,
    unitId: goal.unitId,
    approval: goal.approval === 'Rejected' ? 'Draft' : goal.approval,
    isPrivate: goal.isPrivate,
  });
  if (!perm.allowed) {
    return { allowed: false, code: 'goal_read_denied', reason: 'Ingen läsbehörighet till målet.' };
  }
  return { allowed: true, code: perm.relation === 'parent_context' ? 'allowed_context' : 'allowed', reason: 'Läsbehörighet beviljad.' };
}

export function canTenantPrincipalWriteGoal(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  targetUnitId: string
): AuthDecision {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return { allowed: false, code: verified.code, reason: verified.message };
  const unit = state.units.find((u) => u.id === targetUnitId && u.workspaceId === state.workspaceId);
  if (!unit) {
    return { allowed: false, code: 'unit_not_in_tenant', reason: 'Målenhet saknas i arbetsytan.' };
  }
  if (!isUnitActiveInHierarchy(state.workspaceId, state.units, targetUnitId)) {
    return { allowed: false, code: 'inactive_unit', reason: 'Skrivning till inaktiv enhet blockeras även för administratör.' };
  }
  const index = buildOrgHierarchyIndex(state.units);
  const allowed = canWriteUnitGoal(index, toScopedPrincipal(verified.data), {
    id: '__probe__',
    title: '__probe__',
    unitId: targetUnitId,
    approval: 'Draft',
  });
  return allowed
    ? { allowed: true, code: 'allowed', reason: 'Skrivbehörighet till mål beviljad.' }
    : { allowed: false, code: 'goal_write_denied', reason: 'Rollen eller tilldelningen medger inte ändring av mål för denna enhet.' };
}

export function canTenantPrincipalReadKpiSeries(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  series: CustomerPilotKpiSeries
): AuthDecision {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return { allowed: false, code: verified.code, reason: verified.message };
  if (series.workspaceId !== state.workspaceId) {
    return { allowed: false, code: 'cross_tenant_record', reason: 'KPI-serien tillhör en annan arbetsyta.' };
  }
  const index = buildOrgHierarchyIndex(state.units);
  const access = resolvePrincipalUnitAccess(index, toScopedPrincipal(verified.data));
  if (access.hasOrgWideAccess) {
    return { allowed: true, code: 'allowed', reason: 'Koncernövergripande läsbehörighet.' };
  }
  if (access.directReadableUnitIds.has(series.unitId)) {
    return { allowed: true, code: 'allowed', reason: 'Direkt avdelnings-/enhetsbehörighet.' };
  }
  return { allowed: false, code: 'kpi_read_denied', reason: 'Saknar läsbehörighet till KPI-serien.' };
}

export function canTenantPrincipalWriteKpiSeries(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  series: CustomerPilotKpiSeries
): AuthDecision {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return { allowed: false, code: verified.code, reason: verified.message };
  if (series.workspaceId !== state.workspaceId) {
    return { allowed: false, code: 'cross_tenant_record', reason: 'KPI-serien tillhör en annan arbetsyta.' };
  }
  if (!isUnitActiveInHierarchy(state.workspaceId, state.units, series.unitId)) {
    return { allowed: false, code: 'inactive_unit', reason: 'KPI-serie tillhör en inaktiv enhet och kan inte uppdateras.' };
  }
  if (verified.data.safeqmsRole === 'Auditor' || verified.data.safeqmsRole === 'Basic user') {
    return { allowed: false, code: 'role_readonly', reason: 'Rollen får inte ändra KPI-värden.' };
  }
  const index = buildOrgHierarchyIndex(state.units);
  const access = resolvePrincipalUnitAccess(index, toScopedPrincipal(verified.data));
  if (access.hasOrgWideAccess || access.directReadableUnitIds.has(series.unitId)) {
    return { allowed: true, code: 'allowed', reason: 'Skrivbehörighet till KPI-serie beviljad.' };
  }
  return { allowed: false, code: 'kpi_write_denied', reason: 'Ingen skrivbehörighet till enhetens KPI-serie.' };
}

export function canTenantPrincipalReadTask(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  task: CustomerPilotTask
): AuthDecision {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return { allowed: false, code: verified.code, reason: verified.message };
  if (task.workspaceId !== state.workspaceId) {
    return { allowed: false, code: 'cross_tenant_record', reason: 'Uppgiften tillhör en annan arbetsyta.' };
  }
  const index = buildOrgHierarchyIndex(state.units);
  const allowed = canReadUnitTask(index, toScopedPrincipal(verified.data), {
    id: task.id,
    title: task.title,
    unitId: task.unitId,
    assigneeUid: task.assigneeUid,
    status: task.status === 'Not started' ? 'Open' : task.status,
  });
  return allowed
    ? { allowed: true, code: 'allowed', reason: 'Läsbehörighet till uppgift beviljad.' }
    : { allowed: false, code: 'task_read_denied', reason: 'Ingen läsbehörighet till uppgiften.' };
}

export function canTenantPrincipalWriteTask(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  task: CustomerPilotTask
): AuthDecision {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return { allowed: false, code: verified.code, reason: verified.message };
  if (task.workspaceId !== state.workspaceId) {
    return { allowed: false, code: 'cross_tenant_record', reason: 'Uppgiften tillhör en annan arbetsyta.' };
  }
  if (!isUnitActiveInHierarchy(state.workspaceId, state.units, task.unitId)) {
    return { allowed: false, code: 'inactive_unit', reason: 'Uppgift tillhör en inaktiv enhet.' };
  }
  const index = buildOrgHierarchyIndex(state.units);
  const allowed = canWriteUnitTask(index, toScopedPrincipal(verified.data), {
    id: task.id,
    title: task.title,
    unitId: task.unitId,
    assigneeUid: task.assigneeUid,
    status: task.status === 'Not started' ? 'Open' : task.status,
  });
  return allowed
    ? { allowed: true, code: 'allowed', reason: 'Skrivbehörighet till uppgift beviljad.' }
    : { allowed: false, code: 'task_write_denied', reason: 'Ingen skrivbehörighet till uppgiften.' };
}

export function canTenantPrincipalReadPulseCard(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  card: CustomerPilotPulseCard
): AuthDecision {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return { allowed: false, code: verified.code, reason: verified.message };
  if (card.workspaceId !== state.workspaceId) {
    return { allowed: false, code: 'cross_tenant_record', reason: 'Pulskortet tillhör en annan arbetsyta.' };
  }
  const index = buildOrgHierarchyIndex(state.units);
  const allowed = canReadUnitPulseCard(index, toScopedPrincipal(verified.data), card);
  return allowed
    ? { allowed: true, code: 'allowed', reason: 'Läsbehörighet till pulskort beviljad.' }
    : { allowed: false, code: 'pulse_read_denied', reason: 'Ingen läsbehörighet till pulskortet.' };
}

export function canTenantPrincipalWritePulseCard(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  card: CustomerPilotPulseCard
): AuthDecision {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return { allowed: false, code: verified.code, reason: verified.message };
  if (card.workspaceId !== state.workspaceId) {
    return { allowed: false, code: 'cross_tenant_record', reason: 'Pulskortet tillhör en annan arbetsyta.' };
  }
  if (!isUnitActiveInHierarchy(state.workspaceId, state.units, card.unitId)) {
    return { allowed: false, code: 'inactive_unit', reason: 'Pulskort tillhör en inaktiv enhet.' };
  }
  const index = buildOrgHierarchyIndex(state.units);
  const allowed = canWriteUnitPulseCard(index, toScopedPrincipal(verified.data), card);
  return allowed
    ? { allowed: true, code: 'allowed', reason: 'Skrivbehörighet till pulskort beviljad.' }
    : { allowed: false, code: 'pulse_write_denied', reason: 'Ingen skrivbehörighet till pulskortet.' };
}

export function canTenantPrincipalActCatchball(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  unitId: string
): AuthDecision {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return { allowed: false, code: verified.code, reason: verified.message };
  if (!isUnitActiveInHierarchy(state.workspaceId, state.units, unitId)) {
    return { allowed: false, code: 'inactive_unit', reason: 'Catchball blockeras för inaktiv enhet.' };
  }
  if (verified.data.safeqmsRole === 'Auditor' || verified.data.safeqmsRole === 'Basic user') {
    return { allowed: false, code: 'catchball_role_denied', reason: 'Rollen får inte driva Catchball-dialog.' };
  }
  const index = buildOrgHierarchyIndex(state.units);
  const access = resolvePrincipalUnitAccess(index, toScopedPrincipal(verified.data));
  if (access.hasOrgWideAccess || access.directReadableUnitIds.has(unitId)) {
    return { allowed: true, code: 'allowed', reason: 'Catchball-behörighet beviljad.' };
  }
  return { allowed: false, code: 'catchball_scope_denied', reason: 'Saknar Catchball-behörighet för enheten.' };
}

export function canTenantPrincipalApproveGoal(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  goal: CustomerPilotGoal
): AuthDecision {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return { allowed: false, code: verified.code, reason: verified.message };
  if (goal.workspaceId !== state.workspaceId) {
    return { allowed: false, code: 'cross_tenant_record', reason: 'Målet tillhör en annan arbetsyta.' };
  }
  if (!isUnitActiveInHierarchy(state.workspaceId, state.units, goal.unitId)) {
    return { allowed: false, code: 'inactive_unit', reason: 'Mål på inaktiv enhet får inte godkännas.' };
  }
  if (verified.data.safeqmsRole !== 'General director' && verified.data.safeqmsRole !== 'QMS auditor') {
    return {
      allowed: false,
      code:
        verified.data.safeqmsRole === 'Department director' && goal.createdByUid === verified.data.uid
          ? 'self_approval_denied'
          : 'approval_role_denied',
      reason: 'Endast VD (General director) eller QMS auditor inom samma arbetsyta får formellt godkänna mål.',
    };
  }
  if (goal.createdByUid === verified.data.uid && goal.unitId !== state.units.find((u) => u.kind === 'organization')?.id) {
    return {
      allowed: false,
      code: 'self_approval_denied',
      reason: 'Självgodkännande av eget enhetsmål blockeras.',
    };
  }
  return { allowed: true, code: 'allowed', reason: 'Godkännandebehörighet beviljad.' };
}

export function createPilotKpiDefinition(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  input: {
    id: string;
    name: string;
    unit: string;
    direction: KpiMetric['direction'];
    tolerance: number;
    frequency?: 'monthly' | 'quarterly' | 'weekly';
  }
): PilotResult<CustomerPilotTenantState> {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return verified;

  if (verified.data.safeqmsRole === 'Auditor' || verified.data.safeqmsRole === 'Basic user') {
    return { ok: false, code: 'role_readonly', message: 'Rollen får inte skapa KPI-definitioner.' };
  }
  if (!isOrgWideRole(verified.data.safeqmsRole) && verified.data.assignedUnitIds.length === 0) {
    return { ok: false, code: 'no_unit_assignment', message: 'Saknar enhetstilldelning.' };
  }

  const cleanId = (input.id || '').trim();
  const cleanName = (input.name || '').trim();
  const cleanUnit = (input.unit || '').trim();
  if (!cleanId || !isValidId(cleanId)) {
    return { ok: false, code: 'invalid_kpi_def_id', message: 'Ogiltigt KPI-definitions-ID.' };
  }
  if (!cleanName) {
    return { ok: false, code: 'empty_kpi_name', message: 'KPI-namn får inte vara tomt.' };
  }
  if (!cleanUnit) {
    return { ok: false, code: 'empty_kpi_unit', message: 'KPI-enhet får inte vara tom.' };
  }
  if (state.kpiDefinitions.some((d) => d.id === cleanId)) {
    return { ok: false, code: 'duplicate_kpi_def_id', message: `KPI-definition "${cleanId}" finns redan.` };
  }

  if (!isFiniteNumber(input.tolerance) || input.tolerance < 0) {
    return { ok: false, code: 'invalid_kpi_tolerance', message: 'Tolerans måste vara ett ändligt tal >= 0.' };
  }

  const nextDef: CustomerPilotKpiDefinition = {
    id: cleanId,
    workspaceId: state.workspaceId,
    name: cleanName,
    unit: cleanUnit,
    direction: input.direction,
    tolerance: input.tolerance,
    frequency: input.frequency || 'monthly',
  };

  return {
    ok: true,
    data: {
      ...state,
      kpiDefinitions: [...state.kpiDefinitions, nextDef],
    },
  };
}

export function createPilotKpiSeries(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  input: {
    id: string;
    kpiDefId: string;
    unitId: string;
    year: string;
    targets: Array<number | null>;
    goalId?: string;
    owner?: string;
  }
): PilotResult<CustomerPilotTenantState> {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return verified;

  const cleanId = (input.id || '').trim();
  if (!cleanId || !isValidId(cleanId)) {
    return { ok: false, code: 'invalid_kpi_series_id', message: 'Ogiltigt KPI-serie-ID.' };
  }
  if (state.kpiSeries.some((s) => s.id === cleanId)) {
    return { ok: false, code: 'duplicate_kpi_series_id', message: `KPI-serie "${cleanId}" finns redan.` };
  }
  const def = state.kpiDefinitions.find((d) => d.id === input.kpiDefId && d.workspaceId === state.workspaceId);
  if (!def) {
    return { ok: false, code: 'kpi_def_not_found', message: `KPI-definition "${input.kpiDefId}" saknas i arbetsytan.` };
  }
  const unit = state.units.find((u) => u.id === input.unitId && u.workspaceId === state.workspaceId);
  if (!unit) {
    return { ok: false, code: 'unit_not_in_tenant', message: `Enhet "${input.unitId}" saknas i arbetsytan.` };
  }
  const auth = canTenantPrincipalWriteGoal(state, verified.data, input.unitId);
  if (!auth.allowed) {
    return { ok: false, code: auth.code, message: auth.reason };
  }
  const cleanYear = (input.year || '').trim();
  if (!/^\d{4}$/.test(cleanYear)) {
    return { ok: false, code: 'invalid_year', message: 'År måste anges som YYYY.' };
  }
  if (!Array.isArray(input.targets) || input.targets.length !== 12) {
    return { ok: false, code: 'invalid_target_curve', message: 'Månadsplanen måste innehålla exakt 12 månader.' };
  }
  for (let i = 0; i < 12; i++) {
    if (!isFiniteNullableNumber(input.targets[i])) {
      return {
        ok: false,
        code: 'invalid_kpi_target',
        message: `Ogiltigt månads-målvärde vid index ${i}: måste vara ett ändligt tal eller null (ej NaN/Infinity).`,
      };
    }
  }
  if (
    state.kpiSeries.some(
      (s) => s.kpiDefId === input.kpiDefId && s.unitId === input.unitId && s.year === cleanYear
    )
  ) {
    return {
      ok: false,
      code: 'duplicate_unit_kpi_series',
      message: `En KPI-serie för ${input.kpiDefId} finns redan på enhet ${input.unitId} för ${cleanYear}.`,
    };
  }
  if (input.goalId !== undefined) {
    const goal = state.goals.find((g) => g.id === input.goalId && g.workspaceId === state.workspaceId);
    if (!goal) {
      return { ok: false, code: 'goal_not_found', message: `Mål "${input.goalId}" saknas i arbetsytan.` };
    }
    if (goal.unitId !== unit.id) {
      return { ok: false, code: 'cross_unit_kpi_binding', message: 'KPI-serie och mål måste tillhöra samma enhet.' };
    }
    if (goal.kpiSeriesId && goal.kpiSeriesId !== cleanId) {
      return {
        ok: false,
        code: 'goal_already_bound_to_kpi_series',
        message: `Mål "${goal.id}" är redan bundet till KPI-serie "${goal.kpiSeriesId}".`,
      };
    }
  }

  // Strictly null initial actuals — NEVER fabricate actuals on creation!
  const emptyActuals: Array<number | null> = Array.from({ length: 12 }, () => null);
  const series: CustomerPilotKpiSeries = {
    id: cleanId,
    workspaceId: state.workspaceId,
    kpiDefId: def.id,
    unitId: unit.id,
    goalId: input.goalId,
    year: cleanYear,
    targets: input.targets.map((v) => (v === null ? null : v)),
    values: emptyActuals,
    owner: input.owner,
  };

  return {
    ok: true,
    data: {
      ...state,
      kpiSeries: [...state.kpiSeries, series],
    },
  };
}

export function createPilotGoal(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  input: {
    id: string;
    title: string;
    pillar: string;
    horizon: GoalHorizon;
    year: string;
    endYear?: string;
    unitId: string;
    parentGoalId?: string;
    kpiSeriesId?: string;
    owner: string;
    target: number | null;
    unit: string;
    isPrivate?: boolean;
    isoRefs?: string[];
    description?: string;
  }
): PilotResult<CustomerPilotTenantState> {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return verified;

  const auth = canTenantPrincipalWriteGoal(state, verified.data, input.unitId);
  if (!auth.allowed) {
    return { ok: false, code: auth.code, message: auth.reason };
  }

  const cleanId = (input.id || '').trim();
  const cleanTitle = (input.title || '').trim();
  if (!cleanId || !isValidId(cleanId)) {
    return { ok: false, code: 'invalid_goal_id', message: 'Ogiltigt mål-ID.' };
  }
  if (!cleanTitle) {
    return { ok: false, code: 'empty_goal_title', message: 'Måltitel får inte vara tom.' };
  }
  if (state.goals.some((g) => g.id === cleanId)) {
    return { ok: false, code: 'duplicate_goal_id', message: `Mål "${cleanId}" finns redan.` };
  }
  if (!isFiniteNullableNumber(input.target)) {
    return { ok: false, code: 'invalid_goal_target', message: 'Målvärdet måste vara ett ändligt tal eller null.' };
  }
  if (!/^\d{4}$/.test((input.year || '').trim())) {
    return { ok: false, code: 'invalid_goal_year', message: 'Startår måste anges som YYYY.' };
  }
  if (input.horizon === 'strategic') {
    if (!input.endYear || !/^\d{4}$/.test(input.endYear) || Number(input.endYear) <= Number(input.year)) {
      return {
        ok: false,
        code: 'invalid_strategic_horizon',
        message: 'Strategiskt flerårsmål måste ha giltigt slutår (endYear > year).',
      };
    }
  }

  const index = buildOrgHierarchyIndex(state.units);
  if (input.parentGoalId) {
    const parentGoal = state.goals.find((g) => g.id === input.parentGoalId && g.workspaceId === state.workspaceId);
    if (!parentGoal) {
      return { ok: false, code: 'parent_goal_not_found', message: `Överordnat mål "${input.parentGoalId}" saknas.` };
    }
    const ancestorIds = new Set(getUnitAncestors(index, input.unitId).map((a) => a.id));
    if (parentGoal.unitId !== input.unitId && !ancestorIds.has(parentGoal.unitId)) {
      return {
        ok: false,
        code: 'invalid_parent_goal_hierarchy',
        message: 'Överordnat mål måste tillhöra samma eller överordnad enhet i organisationsstrukturen.',
      };
    }
  }

  let nextSeries = state.kpiSeries;
  if (input.kpiSeriesId) {
    const series = state.kpiSeries.find((s) => s.id === input.kpiSeriesId && s.workspaceId === state.workspaceId);
    if (!series) {
      return { ok: false, code: 'kpi_series_not_found', message: `KPI-serie "${input.kpiSeriesId}" saknas.` };
    }
    if (series.unitId !== input.unitId) {
      return {
        ok: false,
        code: 'cross_unit_kpi_binding',
        message: `KPI-serie "${series.id}" tillhör enhet "${series.unitId}", inte målets enhet "${input.unitId}".`,
      };
    }
    const def = state.kpiDefinitions.find((d) => d.id === series.kpiDefId && d.workspaceId === state.workspaceId);
    if (!def) {
      return { ok: false, code: 'kpi_def_not_found', message: `KPI-definition "${series.kpiDefId}" saknas.` };
    }
    if (hasStrictUnitMismatch(input.unit, def.unit)) {
      return {
        ok: false,
        code: 'kpi_unit_mismatch',
        message: `Målets enhet "${input.unit}" matchar inte KPI-enheten "${def.unit}".`,
      };
    }
    // Enforce unique 1-to-1 binding: an already-bound KPI series may NEVER be silently re-bound to a second goal
    const existingBoundGoal = state.goals.find((g) => g.kpiSeriesId === series.id);
    if ((series.goalId && series.goalId !== cleanId) || (existingBoundGoal && existingBoundGoal.id !== cleanId)) {
      return {
        ok: false,
        code: 'kpi_series_already_bound',
        message: `KPI-serie "${series.id}" är redan bunden till mål "${series.goalId || existingBoundGoal?.id}".`,
      };
    }
    if (input.horizon === 'annual' && series.year !== input.year.trim()) {
      return {
        ok: false,
        code: 'kpi_year_mismatch',
        message: `KPI-serien gäller år ${series.year}, inte målets planår ${input.year}.`,
      };
    }
    nextSeries = state.kpiSeries.map((s) => (s.id === series.id ? { ...s, goalId: cleanId } : s));
  }

  const goal: CustomerPilotGoal = {
    id: cleanId,
    workspaceId: state.workspaceId,
    title: cleanTitle,
    pillar: input.pillar.trim() || 'Kvalitet',
    horizon: input.horizon,
    year: input.year.trim(),
    endYear: input.horizon === 'strategic' ? input.endYear : undefined,
    unitId: input.unitId,
    parentGoalId: input.parentGoalId,
    kpiSeriesId: input.kpiSeriesId,
    owner: input.owner.trim() || verified.data.displayName,
    createdByUid: verified.data.uid,
    target: input.target,
    unit: input.unit.trim(),
    approval: 'Draft',
    approvedRevision: 0,
    isPrivate: input.isPrivate,
    isoRefs: input.isoRefs || [],
    description: input.description,
  };

  return {
    ok: true,
    data: {
      ...state,
      goals: [...state.goals, goal],
      kpiSeries: nextSeries,
    },
  };
}

export function proposePilotCatchball(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  input: {
    id: string;
    goalId: string;
    message: string;
    proposedTarget?: number | null;
    timestamp?: string;
  }
): PilotResult<CustomerPilotTenantState> {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return verified;

  const goal = state.goals.find((g) => g.id === input.goalId && g.workspaceId === state.workspaceId);
  if (!goal) {
    return { ok: false, code: 'goal_not_found', message: `Mål "${input.goalId}" finns inte i arbetsytan.` };
  }
  const auth = canTenantPrincipalActCatchball(state, verified.data, goal.unitId);
  if (!auth.allowed) {
    return { ok: false, code: auth.code, message: auth.reason };
  }
  const cleanId = (input.id || '').trim();
  const cleanMsg = (input.message || '').trim();
  if (!cleanId || !isValidId(cleanId)) {
    return { ok: false, code: 'invalid_catchball_id', message: 'Ogiltigt Catchball-ID.' };
  }
  if (!cleanMsg) {
    return { ok: false, code: 'empty_message', message: 'Catchball-meddelande får inte vara tomt.' };
  }
  if (state.catchballs.some((c) => c.id === cleanId)) {
    return { ok: false, code: 'duplicate_catchball_id', message: `Catchball "${cleanId}" finns redan.` };
  }
  if (input.proposedTarget !== undefined && !isFiniteNullableNumber(input.proposedTarget)) {
    return { ok: false, code: 'invalid_proposed_target', message: 'Föreslaget målvärde måste vara ett ändligt tal eller null.' };
  }

  const now = input.timestamp || '2027-01-10T09:00:00.000Z';
  const thread: CustomerPilotCatchball = {
    id: cleanId,
    workspaceId: state.workspaceId,
    goalId: goal.id,
    unitId: goal.unitId,
    originRole: verified.data.safeqmsRole,
    status: 'Open',
    updatedAt: now,
    messages: [
      {
        id: `${cleanId}_m1`,
        authorUid: verified.data.uid,
        authorRole: verified.data.safeqmsRole,
        message: cleanMsg,
        proposedTarget: input.proposedTarget,
        createdAt: now,
      },
    ],
  };

  return {
    ok: true,
    data: {
      ...state,
      catchballs: [...state.catchballs, thread],
    },
  };
}

export function respondPilotCatchball(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  threadId: string,
  input: {
    status: 'Countered' | 'Aligned';
    message: string;
    proposedTarget?: number | null;
    timestamp?: string;
  }
): PilotResult<CustomerPilotTenantState> {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return verified;

  const thread = state.catchballs.find((c) => c.id === threadId && c.workspaceId === state.workspaceId);
  if (!thread) {
    return { ok: false, code: 'catchball_not_found', message: `Catchball "${threadId}" finns inte i arbetsytan.` };
  }
  const auth = canTenantPrincipalActCatchball(state, verified.data, thread.unitId);
  if (!auth.allowed) {
    return { ok: false, code: auth.code, message: auth.reason };
  }
  const cleanMsg = (input.message || '').trim();
  if (!cleanMsg) {
    return { ok: false, code: 'empty_message', message: 'Svarstext får inte vara tom.' };
  }

  if (input.proposedTarget !== undefined && !isFiniteNullableNumber(input.proposedTarget)) {
    return { ok: false, code: 'invalid_proposed_target', message: 'Föreslaget målvärde måste vara ett ändligt tal eller null.' };
  }

  const now = input.timestamp || '2027-01-12T10:00:00.000Z';
  const nextThread: CustomerPilotCatchball = {
    ...thread,
    status: input.status,
    updatedAt: now,
    messages: [
      ...thread.messages,
      {
        id: `${thread.id}_m${thread.messages.length + 1}`,
        authorUid: verified.data.uid,
        authorRole: verified.data.safeqmsRole,
        message: cleanMsg,
        proposedTarget: input.proposedTarget,
        createdAt: now,
      },
    ],
  };

  return {
    ok: true,
    data: {
      ...state,
      catchballs: state.catchballs.map((c) => (c.id === thread.id ? nextThread : c)),
    },
  };
}

export function submitPilotGoalForApproval(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  goalId: string
): PilotResult<CustomerPilotTenantState> {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return verified;

  const goal = state.goals.find((g) => g.id === goalId && g.workspaceId === state.workspaceId);
  if (!goal) {
    return { ok: false, code: 'goal_not_found', message: `Mål "${goalId}" finns inte i arbetsytan.` };
  }
  const auth = canTenantPrincipalWriteGoal(state, verified.data, goal.unitId);
  if (!auth.allowed) {
    return { ok: false, code: auth.code, message: auth.reason };
  }
  if (goal.approval !== 'Draft' && goal.approval !== 'Rejected') {
    return {
      ok: false,
      code: 'invalid_approval_transition',
      message: `Mål "${goal.id}" med status "${goal.approval}" kan inte skickas in för godkännande igen.`,
    };
  }

  return {
    ok: true,
    data: {
      ...state,
      goals: state.goals.map((g) => (g.id === goal.id ? { ...g, approval: 'Pending' } : g)),
    },
  };
}

export function approvePilotGoal(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  goalId: string,
  input: {
    decision: 'Approved' | 'Rejected';
    comment: string;
    timestamp?: string;
  }
): PilotResult<CustomerPilotTenantState> {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return verified;

  const goal = state.goals.find((g) => g.id === goalId && g.workspaceId === state.workspaceId);
  if (!goal) {
    return { ok: false, code: 'goal_not_found', message: `Mål "${goalId}" finns inte i arbetsytan.` };
  }
  const auth = canTenantPrincipalApproveGoal(state, verified.data, goal);
  if (!auth.allowed) {
    return { ok: false, code: auth.code, message: auth.reason };
  }
  if (goal.approval === 'Approved') {
    return {
      ok: false,
      code: 'already_approved',
      message: `Mål "${goal.id}" är redan godkänt (rev ${goal.approvedRevision}) och får inte dubbelgodkännas.`,
    };
  }
  if (goal.approval !== 'Pending') {
    return {
      ok: false,
      code: 'invalid_approval_transition',
      message: `Mål "${goal.id}" måste ha status "Pending" före godkännande/avslag (nuvarande status: "${goal.approval}").`,
    };
  }

  const now = input.timestamp || '2027-01-15T14:00:00.000Z';
  const nextRevision = input.decision === 'Approved' ? goal.approvedRevision + 1 : goal.approvedRevision;
  const snapshot: CustomerPilotApprovedSnapshot = {
    title: goal.title,
    target: goal.target,
    unit: goal.unit,
    horizon: goal.horizon,
    year: goal.year,
    endYear: goal.endYear,
    unitId: goal.unitId,
    parentGoalId: goal.parentGoalId,
    kpiSeriesId: goal.kpiSeriesId,
  };

  const approvalRecord: CustomerPilotApproval = {
    id: `AP_${goal.id}_R${nextRevision}_${state.approvals.length + 1}`,
    workspaceId: state.workspaceId,
    goalId: goal.id,
    unitId: goal.unitId,
    revision: nextRevision,
    status: input.decision,
    decidedByUid: verified.data.uid,
    decidedByRole: verified.data.safeqmsRole,
    comment: input.comment.trim(),
    decidedAt: now,
    approvedSnapshot: snapshot,
  };

  const nextGoal: CustomerPilotGoal = {
    ...goal,
    approval: input.decision,
    approvedRevision: nextRevision,
    approvedAt: input.decision === 'Approved' ? now : goal.approvedAt,
    approvedByUid: input.decision === 'Approved' ? verified.data.uid : goal.approvedByUid,
    approvedSnapshot: input.decision === 'Approved' ? snapshot : goal.approvedSnapshot,
  };

  // NOTE: Approving a goal NEVER fabricates KPI actuals — kpiSeries stays strictly untouched.
  return {
    ok: true,
    data: {
      ...state,
      goals: state.goals.map((g) => (g.id === goal.id ? nextGoal : g)),
      approvals: [...state.approvals, approvalRecord],
    },
  };
}

export function recordPilotKpiActual(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  seriesId: string,
  monthIndex: number,
  value: number | null
): PilotResult<CustomerPilotTenantState> {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return verified;

  const series = state.kpiSeries.find((s) => s.id === seriesId && s.workspaceId === state.workspaceId);
  if (!series) {
    return { ok: false, code: 'kpi_series_not_found', message: `KPI-serie "${seriesId}" saknas i arbetsytan.` };
  }
  const auth = canTenantPrincipalWriteKpiSeries(state, verified.data, series);
  if (!auth.allowed) {
    return { ok: false, code: auth.code, message: auth.reason };
  }
  if (!Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    return { ok: false, code: 'invalid_month_index', message: 'Månadsindex måste vara 0..11.' };
  }
  if (value !== null && (typeof value !== 'number' || !Number.isFinite(value))) {
    return { ok: false, code: 'invalid_kpi_value', message: 'KPI-utfall måste vara ett giltigt tal eller null.' };
  }

  const nextValues = [...series.values];
  while (nextValues.length < 12) nextValues.push(null);
  nextValues[monthIndex] = value;

  return {
    ok: true,
    data: {
      ...state,
      kpiSeries: state.kpiSeries.map((s) => (s.id === series.id ? { ...s, values: nextValues } : s)),
    },
  };
}

export function createPilotTask(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  input: {
    id: string;
    title: string;
    unitId: string;
    assigneeUid: string;
    dueDate: string;
    goalId?: string;
  }
): PilotResult<CustomerPilotTenantState> {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return verified;

  const auth = canTenantPrincipalWriteGoal(state, verified.data, input.unitId);
  if (!auth.allowed) {
    return { ok: false, code: auth.code, message: auth.reason };
  }
  const assignee = state.members.find(
    (m) => m.uid === input.assigneeUid && m.workspaceId === state.workspaceId
  );
  if (!assignee) {
    return { ok: false, code: 'assignee_not_in_tenant', message: `Tilldelad person "${input.assigneeUid}" saknas i arbetsytan.` };
  }
  if (!isValidId(input.id)) {
    return { ok: false, code: 'invalid_task_id', message: 'Ogiltigt uppgifts-ID.' };
  }
  if (!input.title || !input.title.trim()) {
    return { ok: false, code: 'empty_task_title', message: 'Uppgiftstitel får inte vara tom.' };
  }
  if (state.tasks.some((t) => t.id === input.id)) {
    return { ok: false, code: 'duplicate_task_id', message: `Uppgift "${input.id}" finns redan.` };
  }
  if (input.goalId && !state.goals.some((g) => g.id === input.goalId && g.workspaceId === state.workspaceId)) {
    return { ok: false, code: 'goal_not_found', message: `Mål "${input.goalId}" saknas i arbetsytan.` };
  }

  const task: CustomerPilotTask = {
    id: input.id.trim(),
    workspaceId: state.workspaceId,
    title: input.title.trim(),
    unitId: input.unitId,
    goalId: input.goalId,
    assigneeUid: assignee.uid,
    status: 'Not started',
    dueDate: input.dueDate,
  };

  return {
    ok: true,
    data: {
      ...state,
      tasks: [...state.tasks, task],
    },
  };
}

export function completePilotTask(
  state: CustomerPilotTenantState,
  actor: CustomerPilotMember,
  taskId: string
): PilotResult<CustomerPilotTenantState> {
  const verified = verifyRegisteredTenantActor(state, actor);
  if (!verified.ok) return verified;

  const task = state.tasks.find((t) => t.id === taskId && t.workspaceId === state.workspaceId);
  if (!task) {
    return { ok: false, code: 'task_not_found', message: `Uppgift "${taskId}" finns inte i arbetsytan.` };
  }
  const auth = canTenantPrincipalWriteTask(state, verified.data, task);
  if (!auth.allowed) {
    return { ok: false, code: auth.code, message: auth.reason };
  }

  return {
    ok: true,
    data: {
      ...state,
      tasks: state.tasks.map((t) =>
        t.id === task.id ? { ...t, status: t.status === 'Done' ? 'In progress' : 'Done' } : t
      ),
    },
  };
}

/**
 * Comprehensive fail-closed tenant schema and referential-integrity validator.
 * Checks ALL required collections, workspace boundaries on EVERY record, stable unique IDs,
 * valid org structure, member active-unit & exact-ancestor invariants, KPI definition/series
 * linkage, unique 1-to-1 goal-KPI bindings, finite numbers, and catchball/approval/pulse/blocker integrity.
 */
export function validateCustomerPilotTenantState(
  state: CustomerPilotTenantState
): PilotResult<CustomerPilotTenantState> {
  if (!state || typeof state !== 'object') {
    return { ok: false, code: 'invalid_tenant_state', message: 'Ogiltigt kundtillstånd.' };
  }
  if (state.schemaVersion !== 'pilot-v1') {
    return { ok: false, code: 'invalid_schema_version', message: 'Ogiltig schemaversion för pilotdata.' };
  }
  const wsId = typeof state.workspaceId === 'string' ? state.workspaceId.trim() : '';
  if (!wsId || !isValidId(wsId) || wsId !== state.workspaceId) {
    return { ok: false, code: 'invalid_workspace_id', message: 'Ogiltigt workspaceId.' };
  }
  if (typeof state.workspaceName !== 'string' || !state.workspaceName.trim()) {
    return { ok: false, code: 'empty_workspace_name', message: 'Arbetsytans namn saknas.' };
  }
  if (typeof state.planningYear !== 'string' || !/^\d{4}$/.test(state.planningYear)) {
    return { ok: false, code: 'invalid_planning_year', message: 'Ogiltigt planår.' };
  }
  if (typeof state.createdAt !== 'string' || !state.createdAt.trim()) {
    return { ok: false, code: 'invalid_created_at', message: 'createdAt saknas.' };
  }

  // Every required collection MUST be present as an Array (fail-closed on missing collections!)
  const requiredCollections: Array<keyof CustomerPilotTenantState> = [
    'units',
    'members',
    'goals',
    'kpiDefinitions',
    'kpiSeries',
    'initiatives',
    'tasks',
    'pulseCards',
    'catchballs',
    'approvals',
    'blockers',
  ];
  for (const key of requiredCollections) {
    if (!Array.isArray(state[key])) {
      return {
        ok: false,
        code: 'missing_collection',
        message: `Obligatorisk samling "${String(key)}" saknas eller är inte en lista.`,
      };
    }
  }

  // 1. Org units
  const orgCheck = validateCustomerOrgStructure(wsId, state.units);
  if (!orgCheck.ok) return orgCheck;
  const unitMap = new Map(state.units.map((u) => [u.id, u]));
  const unitIndex = buildOrgHierarchyIndex(state.units);

  // 2. Members
  const memberIds = new Set<string>();
  for (const m of state.members) {
    const mCheck = validateCustomerMemberAssignment(state, m);
    if (!mCheck.ok) return mCheck;
    if (memberIds.has(m.uid)) {
      return { ok: false, code: 'duplicate_member_uid', message: `Duplicerat medlems-ID "${m.uid}".` };
    }
    memberIds.add(m.uid);
  }

  // 3. KPI Definitions
  const kpiDefMap = new Map<string, CustomerPilotKpiDefinition>();
  for (const d of state.kpiDefinitions) {
    if (!d || typeof d !== 'object') {
      return { ok: false, code: 'invalid_kpi_def', message: 'Ogiltig KPI-definition.' };
    }
    if (d.workspaceId !== wsId) {
      return {
        ok: false,
        code: 'cross_workspace_kpi_def',
        message: `KPI-definition "${d.id}" tillhör arbetsyta "${d.workspaceId}", inte "${wsId}".`,
      };
    }
    if (typeof d.id !== 'string' || !isValidId(d.id) || kpiDefMap.has(d.id)) {
      return { ok: false, code: 'invalid_or_duplicate_kpi_def_id', message: `Ogiltigt eller duplicerat KPI-definitions-ID "${String(d.id)}".` };
    }
    if (typeof d.name !== 'string' || !d.name.trim() || typeof d.unit !== 'string' || !d.unit.trim()) {
      return { ok: false, code: 'invalid_kpi_def_fields', message: `KPI-definition "${d.id}" saknar namn eller enhet.` };
    }
    if (d.direction !== 'higher' && d.direction !== 'lower' && d.direction !== 'range') {
      return { ok: false, code: 'invalid_kpi_direction', message: `Ogiltig riktning på KPI-definition "${d.id}".` };
    }
    if (!isFiniteNumber(d.tolerance) || d.tolerance < 0) {
      return { ok: false, code: 'invalid_kpi_tolerance', message: `Ogiltig tolerans på KPI-definition "${d.id}".` };
    }
    if (d.frequency !== 'monthly' && d.frequency !== 'quarterly' && d.frequency !== 'weekly') {
      return { ok: false, code: 'invalid_kpi_frequency', message: `Ogiltig frekvens på KPI-definition "${d.id}".` };
    }
    kpiDefMap.set(d.id, d);
  }

  // 4. KPI Series
  const seriesMap = new Map<string, CustomerPilotKpiSeries>();
  const seriesNaturalKeys = new Set<string>();
  for (const s of state.kpiSeries) {
    if (!s || typeof s !== 'object') {
      return { ok: false, code: 'invalid_kpi_series', message: 'Ogiltig KPI-serie.' };
    }
    if (s.workspaceId !== wsId) {
      return {
        ok: false,
        code: 'cross_workspace_kpi_series',
        message: `KPI-serie "${s.id}" tillhör arbetsyta "${s.workspaceId}", inte "${wsId}".`,
      };
    }
    if (typeof s.id !== 'string' || !isValidId(s.id) || seriesMap.has(s.id)) {
      return { ok: false, code: 'invalid_or_duplicate_kpi_series_id', message: `Ogiltigt eller duplicerat KPI-serie-ID "${String(s.id)}".` };
    }
    if (!unitMap.has(s.unitId)) {
      return { ok: false, code: 'corrupt_kpi_ref', message: `KPI-serie "${s.id}" pekar på okänd enhet "${s.unitId}".` };
    }
    if (!kpiDefMap.has(s.kpiDefId)) {
      return {
        ok: false,
        code: 'orphan_kpi_series_definition',
        message: `KPI-serie "${s.id}" pekar på saknad KPI-definition "${s.kpiDefId}".`,
      };
    }
    if (typeof s.year !== 'string' || !/^\d{4}$/.test(s.year)) {
      return { ok: false, code: 'invalid_year', message: `KPI-serie "${s.id}" har ogiltigt år "${String(s.year)}".` };
    }
    const naturalKey = `${s.kpiDefId}::${s.unitId}::${s.year}`;
    if (seriesNaturalKeys.has(naturalKey)) {
      return { ok: false, code: 'duplicate_unit_kpi_series', message: `Duplicerad KPI-serie för ${naturalKey}.` };
    }
    seriesNaturalKeys.add(naturalKey);
    if (!Array.isArray(s.targets) || s.targets.length !== 12 || !s.targets.every(isFiniteNullableNumber)) {
      return { ok: false, code: 'invalid_kpi_target', message: `KPI-serie "${s.id}" har ogiltig 12-månaders målplan.` };
    }
    if (!Array.isArray(s.values) || s.values.length !== 12 || !s.values.every(isFiniteNullableNumber)) {
      return { ok: false, code: 'invalid_kpi_value', message: `KPI-serie "${s.id}" har ogiltig 12-månaders utfallsserie.` };
    }
    seriesMap.set(s.id, s);
  }

  // 5. Goals
  const goalMap = new Map<string, CustomerPilotGoal>();
  for (const g of state.goals) {
    if (!g || typeof g !== 'object') {
      return { ok: false, code: 'invalid_goal', message: 'Ogiltigt mål.' };
    }
    if (g.workspaceId !== wsId) {
      return { ok: false, code: 'corrupt_goal_ref', message: `Mål "${g.id}" tillhör arbetsyta "${g.workspaceId}", inte "${wsId}".` };
    }
    if (typeof g.id !== 'string' || !isValidId(g.id) || goalMap.has(g.id)) {
      return { ok: false, code: 'invalid_or_duplicate_goal_id', message: `Ogiltigt eller duplicerat mål-ID "${String(g.id)}".` };
    }
    if (typeof g.title !== 'string' || !g.title.trim()) {
      return { ok: false, code: 'empty_goal_title', message: `Mål "${g.id}" saknar titel.` };
    }
    if (!unitMap.has(g.unitId)) {
      return { ok: false, code: 'corrupt_goal_ref', message: `Mål "${g.id}" pekar på okänd enhet "${g.unitId}".` };
    }
    if (g.horizon !== 'strategic' && g.horizon !== 'annual') {
      return { ok: false, code: 'invalid_goal_horizon', message: `Ogiltig tidshorisont på mål "${g.id}".` };
    }
    if (typeof g.year !== 'string' || !/^\d{4}$/.test(g.year)) {
      return { ok: false, code: 'invalid_goal_year', message: `Ogiltigt år på mål "${g.id}".` };
    }
    if (g.horizon === 'strategic' && (!g.endYear || !/^\d{4}$/.test(g.endYear) || Number(g.endYear) <= Number(g.year))) {
      return { ok: false, code: 'invalid_strategic_horizon', message: `Ogiltig flerårshorisont på mål "${g.id}".` };
    }
    if (!isFiniteNullableNumber(g.target)) {
      return { ok: false, code: 'invalid_goal_target', message: `Ogiltigt målvärde på mål "${g.id}".` };
    }
    if (g.approval !== 'Draft' && g.approval !== 'Pending' && g.approval !== 'Approved' && g.approval !== 'Rejected') {
      return { ok: false, code: 'invalid_goal_approval', message: `Ogiltig godkännandestatus på mål "${g.id}".` };
    }
    if (!Number.isInteger(g.approvedRevision) || g.approvedRevision < 0) {
      return { ok: false, code: 'invalid_goal_revision', message: `Ogiltig revision på mål "${g.id}".` };
    }
    if (g.approvedSnapshot && (!unitMap.has(g.approvedSnapshot.unitId) || !isFiniteNullableNumber(g.approvedSnapshot.target))) {
      return { ok: false, code: 'corrupt_approved_snapshot', message: `Ogiltig godkänd snapshot på mål "${g.id}".` };
    }
    goalMap.set(g.id, g);
  }

  // Validate goal parent hierarchy, no goal cycles, and unique 1-to-1 goal <-> KPI series binding
  const boundSeriesToGoal = new Map<string, string>();
  for (const g of state.goals) {
    if (g.parentGoalId) {
      const parentGoal = goalMap.get(g.parentGoalId);
      if (!parentGoal) {
        return { ok: false, code: 'parent_goal_not_found', message: `Mål "${g.id}" pekar på saknat föräldramål "${g.parentGoalId}".` };
      }
      const ancestorUnitIds = new Set(getUnitAncestors(unitIndex, g.unitId).map((a) => a.id));
      if (parentGoal.unitId !== g.unitId && !ancestorUnitIds.has(parentGoal.unitId)) {
        return { ok: false, code: 'invalid_parent_goal_hierarchy', message: `Ogiltig målhiearki mellan "${g.id}" och "${g.parentGoalId}".` };
      }
      const visitedGoals = new Set<string>([g.id]);
      let gCursor: string | undefined = g.parentGoalId;
      while (gCursor) {
        if (visitedGoals.has(gCursor)) {
          return { ok: false, code: 'goal_hierarchy_cycle', message: `Cykel i målhierarkin vid "${g.id}".` };
        }
        visitedGoals.add(gCursor);
        gCursor = goalMap.get(gCursor)?.parentGoalId;
      }
    }
    if (g.kpiSeriesId) {
      const series = seriesMap.get(g.kpiSeriesId);
      if (!series) {
        return { ok: false, code: 'kpi_series_not_found', message: `Mål "${g.id}" pekar på saknad KPI-serie "${g.kpiSeriesId}".` };
      }
      if (series.unitId !== g.unitId) {
        return { ok: false, code: 'cross_unit_kpi_binding', message: `Mål "${g.id}" och KPI-serie "${series.id}" har olika enheter.` };
      }
      if (boundSeriesToGoal.has(series.id)) {
        return {
          ok: false,
          code: 'kpi_series_already_bound',
          message: `KPI-serie "${series.id}" är bunden till flera mål ("${boundSeriesToGoal.get(series.id)}" och "${g.id}").`,
        };
      }
      boundSeriesToGoal.set(series.id, g.id);
      if (series.goalId && series.goalId !== g.id) {
        return {
          ok: false,
          code: 'kpi_series_already_bound',
          message: `KPI-serie "${series.id}" pekar på mål "${series.goalId}", inte "${g.id}".`,
        };
      }
      const def = kpiDefMap.get(series.kpiDefId)!;
      if (hasStrictUnitMismatch(g.unit, def.unit)) {
        return { ok: false, code: 'kpi_unit_mismatch', message: `Enhetskonflikt mellan mål "${g.id}" och KPI "${def.id}".` };
      }
      if (g.horizon === 'annual' && series.year !== g.year) {
        return { ok: false, code: 'kpi_year_mismatch', message: `Årskonflikt mellan mål "${g.id}" och KPI-serie "${series.id}".` };
      }
    }
  }
  for (const s of state.kpiSeries) {
    if (s.goalId) {
      const g = goalMap.get(s.goalId);
      if (!g || g.unitId !== s.unitId) {
        return { ok: false, code: 'corrupt_kpi_ref', message: `KPI-serie "${s.id}" pekar på ogiltigt mål "${s.goalId}".` };
      }
      if (g.kpiSeriesId && g.kpiSeriesId !== s.id) {
        return { ok: false, code: 'kpi_series_already_bound', message: `KPI-serie "${s.id}" kolliderar med mål "${g.id}".` };
      }
    }
  }

  // 6. Initiatives
  const initiativeIds = new Set<string>();
  for (const i of state.initiatives) {
    if (!i || typeof i !== 'object' || i.workspaceId !== wsId) {
      return { ok: false, code: 'cross_workspace_initiative', message: `Initiativ "${i?.id}" tillhör fel arbetsyta.` };
    }
    if (typeof i.id !== 'string' || !isValidId(i.id) || initiativeIds.has(i.id)) {
      return { ok: false, code: 'invalid_or_duplicate_initiative_id', message: `Ogiltigt initiativ-ID "${String(i.id)}".` };
    }
    if (!unitMap.has(i.unitId) || !goalMap.has(i.goalId)) {
      return { ok: false, code: 'corrupt_initiative_ref', message: `Initiativ "${i.id}" pekar på okänd enhet eller okänt mål.` };
    }
    if (i.kpiSeriesId) {
      const s = seriesMap.get(i.kpiSeriesId);
      if (!s || s.unitId !== i.unitId) {
        return { ok: false, code: 'corrupt_initiative_ref', message: `Initiativ "${i.id}" pekar på ogiltig KPI-serie.` };
      }
    }
    initiativeIds.add(i.id);
  }

  // 7. Tasks
  const taskIds = new Set<string>();
  for (const t of state.tasks) {
    if (!t || typeof t !== 'object' || t.workspaceId !== wsId || !unitMap.has(t.unitId)) {
      return { ok: false, code: 'corrupt_task_ref', message: `Uppgift "${t?.id}" har ogiltig arbetsyta eller enhet.` };
    }
    if (typeof t.id !== 'string' || !isValidId(t.id) || taskIds.has(t.id)) {
      return { ok: false, code: 'invalid_or_duplicate_task_id', message: `Ogiltigt eller duplicerat uppgifts-ID "${String(t.id)}".` };
    }
    if (!memberIds.has(t.assigneeUid)) {
      return { ok: false, code: 'assignee_not_in_tenant', message: `Uppgift "${t.id}" har okänd tilldelad användare "${t.assigneeUid}".` };
    }
    if (t.goalId && !goalMap.has(t.goalId)) {
      return { ok: false, code: 'corrupt_task_ref', message: `Uppgift "${t.id}" pekar på okänt mål "${t.goalId}".` };
    }
    if (t.status !== 'Not started' && t.status !== 'In progress' && t.status !== 'Done') {
      return { ok: false, code: 'invalid_task_status', message: `Ogiltig status på uppgift "${t.id}".` };
    }
    taskIds.add(t.id);
  }

  // 8. Pulse cards
  const pulseIds = new Set<string>();
  for (const c of state.pulseCards) {
    if (!c || typeof c !== 'object' || c.workspaceId !== wsId) {
      return { ok: false, code: 'cross_workspace_pulse_card', message: `Pulskort "${c?.id}" tillhör fel arbetsyta.` };
    }
    if (typeof c.id !== 'string' || !isValidId(c.id) || pulseIds.has(c.id)) {
      return { ok: false, code: 'invalid_or_duplicate_pulse_id', message: `Ogiltigt eller duplicerat pulskorts-ID "${String(c.id)}".` };
    }
    if (!unitMap.has(c.unitId)) {
      return { ok: false, code: 'corrupt_pulse_ref', message: `Pulskort "${c.id}" pekar på okänd enhet "${c.unitId}".` };
    }
    if (c.status !== 'Team action' && c.status !== 'Escalated' && c.status !== 'Done') {
      return { ok: false, code: 'invalid_pulse_status', message: `Ogiltig status på pulskort "${c.id}".` };
    }
    pulseIds.add(c.id);
  }

  // 9. Catchballs
  const catchballIds = new Set<string>();
  for (const cb of state.catchballs) {
    if (!cb || typeof cb !== 'object' || cb.workspaceId !== wsId) {
      return { ok: false, code: 'cross_workspace_catchball', message: `Catchball "${cb?.id}" tillhör fel arbetsyta.` };
    }
    if (typeof cb.id !== 'string' || !isValidId(cb.id) || catchballIds.has(cb.id)) {
      return { ok: false, code: 'invalid_or_duplicate_catchball_id', message: `Ogiltigt eller duplicerat Catchball-ID "${String(cb.id)}".` };
    }
    const g = goalMap.get(cb.goalId);
    if (!g || !unitMap.has(cb.unitId) || g.unitId !== cb.unitId) {
      return { ok: false, code: 'corrupt_catchball_ref', message: `Catchball "${cb.id}" pekar på ogiltigt mål eller fel enhet.` };
    }
    if (cb.status !== 'Open' && cb.status !== 'Countered' && cb.status !== 'Aligned') {
      return { ok: false, code: 'invalid_catchball_status', message: `Ogiltig status på Catchball "${cb.id}".` };
    }
    if (!isValidRole(cb.originRole) || !Array.isArray(cb.messages) || cb.messages.length === 0) {
      return { ok: false, code: 'invalid_catchball_messages', message: `Catchball "${cb.id}" har ogiltig roll eller saknar meddelanden.` };
    }
    for (const msg of cb.messages) {
      if (msg.proposedTarget !== undefined && !isFiniteNullableNumber(msg.proposedTarget)) {
        return { ok: false, code: 'invalid_proposed_target', message: `Ogiltigt proposedTarget i Catchball "${cb.id}".` };
      }
    }
    catchballIds.add(cb.id);
  }

  // 10. Approvals
  const approvalIds = new Set<string>();
  for (const ap of state.approvals) {
    if (!ap || typeof ap !== 'object' || ap.workspaceId !== wsId) {
      return { ok: false, code: 'cross_workspace_approval', message: `Godkännande "${ap?.id}" tillhör fel arbetsyta.` };
    }
    if (typeof ap.id !== 'string' || !isValidId(ap.id) || approvalIds.has(ap.id)) {
      return { ok: false, code: 'invalid_or_duplicate_approval_id', message: `Ogiltigt eller duplicerat godkännande-ID "${String(ap.id)}".` };
    }
    if (!goalMap.has(ap.goalId) || !unitMap.has(ap.unitId)) {
      return { ok: false, code: 'corrupt_approval_ref', message: `Godkännande "${ap.id}" pekar på okänt mål eller okänd enhet.` };
    }
    if (ap.status !== 'Approved' && ap.status !== 'Rejected') {
      return { ok: false, code: 'invalid_approval_status', message: `Ogiltig status på godkännande "${ap.id}".` };
    }
    if (!isValidRole(ap.decidedByRole) || !Number.isInteger(ap.revision) || ap.revision < 0) {
      return { ok: false, code: 'invalid_approval_metadata', message: `Ogiltiga godkännandedata på "${ap.id}".` };
    }
    if (!ap.approvedSnapshot || !unitMap.has(ap.approvedSnapshot.unitId) || !isFiniteNullableNumber(ap.approvedSnapshot.target)) {
      return { ok: false, code: 'corrupt_approved_snapshot', message: `Ogiltig snapshot på godkännande "${ap.id}".` };
    }
    approvalIds.add(ap.id);
  }

  // 11. Blockers
  const blockerIds = new Set<string>();
  for (const b of state.blockers) {
    if (!b || typeof b !== 'object' || b.workspaceId !== wsId) {
      return { ok: false, code: 'cross_workspace_blocker', message: `Hinder "${b?.id}" tillhör fel arbetsyta.` };
    }
    if (typeof b.id !== 'string' || !isValidId(b.id) || blockerIds.has(b.id)) {
      return { ok: false, code: 'invalid_or_duplicate_blocker_id', message: `Ogiltigt eller duplicerat hinder-ID "${String(b.id)}".` };
    }
    if (!unitMap.has(b.unitId)) {
      return { ok: false, code: 'corrupt_blocker_ref', message: `Hinder "${b.id}" pekar på okänd enhet "${b.unitId}".` };
    }
    blockerIds.add(b.id);
  }

  return { ok: true, data: state };
}

export function serializePilotTenant(state: CustomerPilotTenantState): string {
  return JSON.stringify(state);
}

export function deserializePilotTenant(json: string): PilotResult<CustomerPilotTenantState> {
  if (typeof json !== 'string' || !json.trim()) {
    return { ok: false, code: 'invalid_json', message: 'Kunde inte tolka sparad kunddata.' };
  }
  let parsed: CustomerPilotTenantState;
  try {
    parsed = JSON.parse(json) as CustomerPilotTenantState;
  } catch {
    return { ok: false, code: 'invalid_json', message: 'Kunde inte tolka sparad kunddata.' };
  }
  return validateCustomerPilotTenantState(parsed);
}

export function createPilotBackup(
  state: CustomerPilotTenantState,
  capturedAt = '2027-01-20T12:00:00.000Z'
): CustomerPilotBackup {
  return {
    workspaceId: state.workspaceId,
    checksum: computePilotStateChecksum(state),
    capturedAt,
    serializedState: serializePilotTenant(state),
  };
}

export function restorePilotBackup(
  backup: CustomerPilotBackup,
  expectedWorkspaceId?: string
): PilotResult<CustomerPilotTenantState> {
  if (
    !backup ||
    typeof backup !== 'object' ||
    typeof backup.workspaceId !== 'string' ||
    !backup.workspaceId.trim() ||
    typeof backup.checksum !== 'string' ||
    !backup.checksum.trim() ||
    typeof backup.capturedAt !== 'string' ||
    !backup.capturedAt.trim() ||
    typeof backup.serializedState !== 'string'
  ) {
    return { ok: false, code: 'invalid_backup_envelope', message: 'Ogiltigt backup-kuvert.' };
  }

  const restored = deserializePilotTenant(backup.serializedState);
  if (!restored.ok) return restored;

  // Bind backup envelope workspaceId strictly to the deserialized payload (and optional expectedWorkspaceId)
  if (backup.workspaceId !== restored.data.workspaceId) {
    return {
      ok: false,
      code: 'backup_workspace_mismatch',
      message: `Backup-kuvertets workspaceId ("${backup.workspaceId}") matchar inte innehållets workspaceId ("${restored.data.workspaceId}").`,
    };
  }
  if (expectedWorkspaceId !== undefined && restored.data.workspaceId !== expectedWorkspaceId) {
    return {
      ok: false,
      code: 'backup_workspace_mismatch',
      message: `Backup tillhör "${restored.data.workspaceId}", inte förväntad arbetsyta "${expectedWorkspaceId}".`,
    };
  }

  const actualChecksum = computePilotStateChecksum(restored.data);
  if (actualChecksum !== backup.checksum) {
    return { ok: false, code: 'backup_checksum_mismatch', message: 'Backupens kontrollsumma matchar inte.' };
  }
  return restored;
}

/**
 * Projects a tenant's state into the unmodified `InjectedHierarchyData` contract consumed by
 * real SafeQMS pages (`BasicWorkPage`, `MyFocusPage`, `OverviewPage`, `GoalsKpisHubPage`, `XMatrixPage`),
 * enforcing full tenant integrity + member assignment validation + strict tenant/role filtering BEFORE any record reaches the UI.
 * Fails closed (returns null) if tenant state or member assignment (including stored contextAncestorUnitIds) is invalid.
 */
export function buildInjectedHierarchyDataForPilot(
  state: CustomerPilotTenantState,
  principalUid: string,
  callbacks?: {
    completeOwnTask?: (taskId: string) => Promise<boolean>;
    saveUnitKpiActual?: (seriesId: string, nextValues: (number | null)[]) => Promise<boolean>;
    reload?: () => Promise<void>;
  }
): InjectedHierarchyData | null {
  const stateCheck = validateCustomerPilotTenantState(state);
  if (!stateCheck.ok) return null;

  const rawMember = state.members.find((m) => m.uid === principalUid && m.workspaceId === state.workspaceId);
  if (!rawMember) return null;
  const memberCheck = validateCustomerMemberAssignment(state, rawMember);
  if (!memberCheck.ok) return null;
  const member = memberCheck.data;

  const index = buildOrgHierarchyIndex(state.units);
  const principal = toScopedPrincipal(member);
  const access = resolvePrincipalUnitAccess(index, principal);
  const seriesById = new Map(state.kpiSeries.map((s) => [s.id, s]));
  const goalById = new Map(state.goals.map((g) => [g.id, g]));

  const mapGoal = (g: CustomerPilotGoal): InjectedHierarchyGoal => {
    const linkedSeries = g.kpiSeriesId ? seriesById.get(g.kpiSeriesId) : undefined;
    return {
      id: g.id,
      title: g.title,
      unitId: g.unitId,
      parentGoalId: g.parentGoalId,
      kpiDefinitionId: linkedSeries?.kpiDefId,
      kpiSeriesId: g.kpiSeriesId,
      horizon: g.horizon,
      year: g.year,
      endYear: g.endYear,
      approval: g.approval === 'Rejected' ? 'Draft' : g.approval,
      isPrivate: g.isPrivate,
      target: g.target ?? undefined,
      unit: g.unit,
      ownerName: g.owner,
      revision: g.approvedRevision,
      approvedSnapshot: g.approvedSnapshot
        ? {
            revision: g.approvedRevision,
            title: g.approvedSnapshot.title,
            horizon: g.approvedSnapshot.horizon,
            year: g.approvedSnapshot.year,
            endYear: g.approvedSnapshot.endYear,
            parentGoalId: g.approvedSnapshot.parentGoalId,
            target: g.approvedSnapshot.target ?? undefined,
            unit: g.approvedSnapshot.unit,
            kpiSeriesId: g.approvedSnapshot.kpiSeriesId,
            approvedBy: g.approvedByUid,
            approvedAt: g.approvedAt,
            provenance: 'verified_approval',
          }
        : undefined,
    };
  };

  const directGoals: InjectedHierarchyGoal[] = [];
  const parentContextGoals: InjectedHierarchyGoal[] = [];

  for (const g of state.goals) {
    const perm = canTenantPrincipalReadGoal(state, member, g);
    if (!perm.allowed) continue;
    if (perm.code === 'allowed_context') {
      parentContextGoals.push(mapGoal(g));
    } else {
      directGoals.push(mapGoal(g));
    }
  }

  const allGoals = [...directGoals, ...parentContextGoals];

  const kpiSeries: InjectedHierarchyKpiSeries[] = state.kpiSeries
    .filter((s) => canTenantPrincipalReadKpiSeries(state, member, s).allowed)
    .map((s) => ({
      id: s.id,
      workspaceId: state.workspaceId,
      definitionId: s.kpiDefId,
      unitId: s.unitId,
      year: s.year,
      targets: [...s.targets],
      values: [...s.values],
    }));

  const visibleDefIds = new Set(kpiSeries.map((s) => s.definitionId));
  const kpiDefinitions: InjectedHierarchyKpiDefinition[] = state.kpiDefinitions
    .filter((d) => access.hasOrgWideAccess || visibleDefIds.has(d.id))
    .map((d) => ({
      id: d.id,
      code: d.id,
      name: d.name,
      unit: d.unit,
      direction: d.direction,
      tolerance: d.tolerance,
    }));

  const tasks: InjectedHierarchyTask[] = state.tasks
    .filter((t) => canTenantPrincipalReadTask(state, member, t).allowed)
    .map((t) => ({
      id: t.id,
      title: t.title,
      unitId: t.unitId,
      assigneeUid: t.assigneeUid,
      status: t.status === 'Not started' ? 'Open' : t.status,
      due: t.dueDate,
    }));

  const pulseCards: InjectedHierarchyPulseCard[] = state.pulseCards
    .filter((c) => c.workspaceId === state.workspaceId && canTenantPrincipalReadPulseCard(state, member, c).allowed)
    .map((c) => ({
      id: c.id,
      title: c.title,
      unitId: c.unitId,
      status: c.status,
    }));

  const catchballs: InjectedHierarchyCatchball[] = state.catchballs
    .filter(
      (cb) =>
        cb.workspaceId === state.workspaceId &&
        (access.hasOrgWideAccess || access.directReadableUnitIds.has(cb.unitId))
    )
    .map((cb) => {
      const g = goalById.get(cb.goalId);
      const statusMap: Record<CustomerPilotCatchball['status'], CatchballThread['status']> = {
        Open: 'Awaiting department',
        Countered: 'Changes requested',
        Aligned: 'Aligned',
      };
      return {
        id: cb.id,
        goalId: cb.goalId,
        unitId: cb.unitId,
        goalTitle: g?.title || cb.goalId,
        promptLabel: cb.messages[cb.messages.length - 1]?.message || '',
        target: g?.target ?? 0,
        unit: g?.unit || '',
        status: statusMap[cb.status],
        due: cb.updatedAt.slice(0, 10),
      };
    });

  const blockers: InjectedHierarchyBlocker[] = state.blockers
    .filter(
      (b) =>
        b.workspaceId === state.workspaceId &&
        (access.hasOrgWideAccess || access.directReadableUnitIds.has(b.unitId))
    )
    .map((b) => ({
      id: b.id,
      summary: b.summary,
      unitId: b.unitId,
      category: b.category,
      severity: b.severity,
      status: b.status,
      owner: b.owner,
    }));

  return {
    enabled: true,
    source: 'workspace-id-model',
    projectId: state.workspaceId,
    workspaceId: state.workspaceId,
    memberUid: member.uid,
    memberDisplayName: member.displayName,
    assignedUnitIds: [...member.assignedUnitIds],
    contextAncestorUnitIds: [...member.contextAncestorUnitIds],
    units: state.units.map(({ workspaceId: _ws, active: _act, ...u }) => u),
    allGoals,
    directGoals,
    parentContextGoals,
    tasks,
    pulseCards,
    kpiDefinitions,
    kpiSeries,
    catchballs,
    blockers,
    completeOwnTask: callbacks?.completeOwnTask || (async () => false),
    saveUnitKpiActual: callbacks?.saveUnitKpiActual || (async () => false),
    reload: callbacks?.reload || (async () => {}),
  };
}

/**
 * Projects a tenant's visible records into the companion WorkspaceContext fields needed by
 * XMatrixPage (zero hardcoded Uppsala/Falkenberg/Production strings).
 * Fails closed (returns empty collections) if tenant state or member assignment is invalid.
 */
export function buildPilotXMatrixProjection(
  state: CustomerPilotTenantState,
  principalUid: string
): {
  goals: StrategicGoal[];
  kpis: KpiMetric[];
  initiatives: Initiative[];
  relations: MatrixRelation[];
  kpiOwners: KpiOwnerLink[];
  catchballs: CatchballThread[];
  approvals: GoalApproval[];
} {
  const empty = { goals: [], kpis: [], initiatives: [], relations: [], kpiOwners: [], catchballs: [], approvals: [] };
  const stateCheck = validateCustomerPilotTenantState(state);
  if (!stateCheck.ok) return empty;

  const rawMember = state.members.find((m) => m.uid === principalUid && m.workspaceId === state.workspaceId);
  if (!rawMember) return empty;
  const memberCheck = validateCustomerMemberAssignment(state, rawMember);
  if (!memberCheck.ok) return empty;
  const member = memberCheck.data;

  const index = buildOrgHierarchyIndex(state.units);
  const defById = new Map(state.kpiDefinitions.map((d) => [d.id, d]));
  const ownerUid = state.members.find((m) => m.safeqmsRole === 'Administratör')?.uid || member.uid;
  const memberUids = state.members.map((m) => m.uid);
  const baseDoc = { workspaceId: state.workspaceId, ownerUid, memberUids };

  const visibleGoals = state.goals.filter((g) => canTenantPrincipalReadGoal(state, member, g).allowed);
  const visibleGoalIds = new Set(visibleGoals.map((g) => g.id));

  const goals: StrategicGoal[] = visibleGoals.map((g) => {
    const unit = index.byId.get(g.unitId);
    const breadcrumb = getUnitBreadcrumb(index, g.unitId);
    const level = unit?.kind === 'organization' ? 'Organization' : breadcrumb;
    return {
      ...baseDoc,
      id: g.id,
      title: g.title,
      year: g.horizon === 'strategic' && g.endYear ? `${g.year}–${g.endYear}` : g.year,
      endYear: g.endYear,
      horizon: g.horizon,
      level,
      parent: g.parentGoalId || '',
      owner: g.owner,
      target: g.target ?? undefined,
      unit: g.unit,
      kpi: g.kpiSeriesId || '',
      status: g.approval === 'Approved' ? 'Active' : 'Planned',
      approval: g.approval === 'Rejected' ? 'Draft' : g.approval,
      performance: 'Not measured',
      revision: g.approvedRevision,
      isoRefs: g.isoRefs || [],
      description: g.description || '',
    };
  });

  const visibleSeries = state.kpiSeries.filter((s) => canTenantPrincipalReadKpiSeries(state, member, s).allowed);
  const kpis: KpiMetric[] = visibleSeries.map((s) => {
    const def = defById.get(s.kpiDefId);
    const breadcrumb = getUnitBreadcrumb(index, s.unitId);
    return {
      ...baseDoc,
      id: s.id,
      name: `${def?.name || s.kpiDefId} · ${breadcrumb}`,
      unit: def?.unit || '',
      direction: def?.direction || 'higher',
      tolerance: def?.tolerance ?? 0,
      values: [...s.values],
      targets: [...s.targets],
    };
  });

  const initiatives: Initiative[] = state.initiatives
    .filter((i) => visibleGoalIds.has(i.goalId))
    .map((i) => ({
      ...baseDoc,
      id: i.id,
      title: i.title,
      goal: i.goalId,
      owner: i.owner,
      status:
        i.status === 'Planned' || i.status === 'At risk' || i.status === 'Completed'
          ? i.status
          : 'On track',
      progress: i.progress,
      sqdc: { S: 0, Q: 2, D: 1, C: 0 },
      isBottleneck: false,
    }));

  const relations: MatrixRelation[] = [];
  for (const i of initiatives) {
    relations.push({ ...baseDoc, id: `REL_${i.goal}_${i.id}`, from: i.goal, to: i.id, strength: 2 });
    const rawInit = state.initiatives.find((x) => x.id === i.id);
    if (rawInit?.kpiSeriesId) {
      relations.push({
        ...baseDoc,
        id: `REL_${i.id}_${rawInit.kpiSeriesId}`,
        from: i.id,
        to: rawInit.kpiSeriesId,
        strength: 2,
      });
    }
  }

  const kpiOwners: KpiOwnerLink[] = visibleSeries
    .filter((s) => Boolean(s.owner))
    .map((s) => ({ ...baseDoc, id: `KO_${s.id}`, kpi: s.id, owner: s.owner!, strength: 2 }));

  const catchballs: CatchballThread[] = state.catchballs
    .filter((c) => visibleGoalIds.has(c.goalId))
    .map((c) => {
      const g = state.goals.find((x) => x.id === c.goalId);
      return {
        ...baseDoc,
        id: c.id,
        goal: c.goalId,
        origin: c.originRole,
        recipientScope: getUnitBreadcrumb(index, c.unitId),
        recipientUnitId: c.unitId,
        status: c.status === 'Aligned' ? 'Aligned' : c.status === 'Countered' ? 'Changes requested' : 'Awaiting department',
        proposal: {
          target: g?.target ?? 0,
          resources: '',
          reason: c.messages[0]?.message || '',
        },
        messages: c.messages.map((m) => ({
          id: m.id,
          at: m.createdAt,
          by: m.authorUid,
          kind: 'comment',
          text: m.message,
          target: m.proposedTarget,
        })),
        updatedDate: c.updatedAt,
      };
    });

  const approvals: GoalApproval[] = state.approvals
    .filter((a) => visibleGoalIds.has(a.goalId))
    .map((a) => ({
      ...baseDoc,
      id: a.id,
      goal: a.goalId,
      requester: state.goals.find((x) => x.id === a.goalId)?.owner || '',
      approver: a.decidedByRole,
      approvedBy: a.decidedByUid,
      status: a.status === 'Approved' ? 'Approved' : 'Changes requested',
      date: a.decidedAt,
      comment: a.comment,
      revision: a.revision,
    }));

  return { goals, kpis, initiatives, relations, kpiOwners, catchballs, approvals };
}

/**
 * Helper to check whether a tenant's data contains any forbidden hardcoded legacy demo strings.
 */
export function detectLegacyScopeLeakage(serializedOrText: string): string[] {
  const forbidden = ['Uppsala', 'Falkenberg', 'Site: Uppsala', 'Department: Production', 'Department: Maintenance', 'Department: Quality', 'Nordic Operations'];
  return forbidden.filter((token) => serializedOrText.includes(token));
}
