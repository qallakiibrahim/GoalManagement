// Organization Navigation Scope Builder
//
// Strictly separates ORGANIZATION NAVIGATION (used by ScopeBar and Tier 2 overviews)
// from KPI WRITE/UNIT-ID PERMISSIONS (`kpiAnnualSeries.allowedScopes` / `canWriteKpi`).
//
// Guarantees:
// - Authorized org-wide leadership/admin always see the full saved organization hierarchy
//   (orgUnits: organization -> site -> department -> team) PLUS any legacy goal/plan scopes
//   without unitIds (e.g. Nordic Operations legacy goals never vanish from navigation).
// - Stable unit IDs (`unit:<id>`) are preserved whenever present; duplicate department names
//   across sites get distinct parent-qualified labels.
// - Revoked/unverified/cross-tenant principals always fail closed (empty options).
// - Limited roles in unit-ID mode stay strictly restricted to their explicitly granted unit IDs
//   (zero name matching, zero privilege escalation).

import {
  ASSIGNED_DEPARTMENT,
  ASSIGNED_SITE,
  type KpiMetric,
  type SafeQmsRole,
  type StrategicGoal,
  type StrategyPlan,
} from '../types/safeqms';
import type { OrgUnit } from './orgHierarchy';
import { KPI_UNIT_SCOPE_PREFIX, isValidFirestoreId, type KpiUnitScopeOption } from './kpiAnnualSeries';
import { isLimitedRole } from './syncEngine';

export type NavigationScopeKind = 'organization' | 'site' | 'department' | 'team' | 'unit';

export interface NavigationScopeOption {
  value: string;
  label: string;
  kind: NavigationScopeKind;
  unitId?: string;
  legacyLevel?: string;
}

export interface BuildNavigationScopeOptionsParams {
  activeRole: SafeQmsRole;
  hierarchyUnits?: ReadonlyArray<OrgUnit>;
  goals?: ReadonlyArray<Pick<StrategicGoal, 'id' | 'level' | 'unitId'>>;
  kpis?: ReadonlyArray<Pick<KpiMetric, 'id' | 'ownerUnitId'>>;
  plans?: ReadonlyArray<Pick<StrategyPlan, 'scope'>>;
  kpiAnnualSeries?: {
    enabled?: boolean;
    allowedScopes?: KpiUnitScopeOption[];
    accessDeniedReason?: string | null;
  };
  tScope?: (scope: string) => string;
}

function inferKindFromLevel(level: string): NavigationScopeKind {
  if (level === 'Organization') return 'organization';
  if (/^Site:/i.test(level)) return 'site';
  if (/^Department:/i.test(level)) return 'department';
  if (/^Team:/i.test(level)) return 'team';
  return 'unit';
}

function kindSortOrder(kind: NavigationScopeKind): number {
  switch (kind) {
    case 'organization':
      return 0;
    case 'site':
      return 1;
    case 'department':
      return 2;
    case 'team':
      return 3;
    case 'unit':
      return 4;
  }
}

function formatOrgUnitLabel(
  unit: OrgUnit,
  byId: Map<string, OrgUnit>,
  duplicateNames: Set<string>
): string {
  const kind = (unit.kind || '').toLowerCase();
  const baseName = unit.name.trim() || unit.id;
  if (kind === 'site') {
    return duplicateNames.has(baseName.toLowerCase()) ? `${baseName} (${unit.id})` : baseName;
  }
  const parent = unit.parentId ? byId.get(unit.parentId) : undefined;
  if (parent && parent.kind !== 'organization') {
    const parentName = parent.name.trim() || parent.id;
    return `${parentName} · ${baseName}`;
  }
  if (duplicateNames.has(baseName.toLowerCase())) {
    return `${baseName} (${unit.id})`;
  }
  return baseName;
}

export function buildNavigationScopeOptions(
  params: BuildNavigationScopeOptionsParams
): NavigationScopeOption[] {
  const {
    activeRole,
    hierarchyUnits = [],
    goals = [],
    kpis = [],
    plans = [],
    kpiAnnualSeries,
    tScope = (s) => s,
  } = params;

  // Fail closed when principal is revoked / unverified / cross-tenant.
  if (kpiAnnualSeries?.accessDeniedReason) {
    return [];
  }

  // Limited roles (Department director, Auditor, Basic user):
  // - Under unit-ID mode (monthly/sandbox bridge): strictly keep granted unit-ID options ONLY.
  // - Under legacy mode (no unit-ID bridge): preserve existing assigned scope navigation.
  if (isLimitedRole(activeRole)) {
    if (kpiAnnualSeries?.enabled && Array.isArray(kpiAnnualSeries.allowedScopes)) {
      return kpiAnnualSeries.allowedScopes.map((opt) => ({
        value: opt.value,
        label: opt.value === 'Organization' ? tScope('Organization') : opt.label,
        kind: opt.value === 'Organization' ? 'organization' : 'unit',
        unitId: opt.unitId,
      }));
    }
    return ['Organization', ASSIGNED_SITE, ASSIGNED_DEPARTMENT].map((s) => ({
      value: s,
      label: tScope(s),
      kind: inferKindFromLevel(s),
      legacyLevel: s === 'Organization' ? undefined : s,
    }));
  }

  // Org-wide leadership & admin (`Administratör`, `General director`, `QMS auditor`):
  // Build FULL organization navigation from saved orgUnits + existing goals/plans/kpis,
  // completely independent of KPI ownerUnitId or assignedUnitIds.
  const options: NavigationScopeOption[] = [
    { value: 'Organization', label: tScope('Organization'), kind: 'organization' },
  ];
  const seenValues = new Set<string>(['Organization']);
  const seenUnitIds = new Set<string>();

  // 1. Saved orgUnits hierarchy (stable IDs in tree order: site -> department -> team/child)
  const validUnits = hierarchyUnits.filter((u) => u && isValidFirestoreId(u.id));
  if (validUnits.length > 0) {
    const byId = new Map<string, OrgUnit>();
    const childrenByParent = new Map<string | null, OrgUnit[]>();
    const nameCounts = new Map<string, number>();

    for (const u of validUnits) {
      byId.set(u.id, u);
      const list = childrenByParent.get(u.parentId ?? null) || [];
      list.push(u);
      childrenByParent.set(u.parentId ?? null, list);
      const normName = (u.name || '').trim().toLowerCase();
      if (normName) nameCounts.set(normName, (nameCounts.get(normName) || 0) + 1);
    }

    const duplicateNames = new Set<string>(
      Array.from(nameCounts.entries())
        .filter(([, count]) => count > 1)
        .map(([n]) => n)
    );

    const visited = new Set<string>();
    const visit = (parentId: string | null) => {
      const children = [...(childrenByParent.get(parentId) || [])].sort((a, b) =>
        (a.name || a.id).localeCompare(b.name || b.id)
      );
      for (const u of children) {
        if (visited.has(u.id)) continue;
        visited.add(u.id);
        const rawKind = (u.kind || '').toLowerCase();
        if (rawKind !== 'organization') {
          const val = `${KPI_UNIT_SCOPE_PREFIX}${u.id}`;
          if (!seenValues.has(val)) {
            seenValues.add(val);
            seenUnitIds.add(u.id);
            const navKind: NavigationScopeKind =
              rawKind === 'site' || rawKind === 'department' || rawKind === 'team' ? rawKind : 'unit';
            options.push({
              value: val,
              label: formatOrgUnitLabel(u, byId, duplicateNames),
              kind: navKind,
              unitId: u.id,
              legacyLevel: u.legacyScopeKey,
            });
          }
        }
        visit(u.id);
      }
    };

    visit(null);
    // Include any orphaned orgUnits whose parentId wasn't found in validUnits
    for (const u of validUnits) {
      if (visited.has(u.id)) continue;
      visited.add(u.id);
      const rawKind = (u.kind || '').toLowerCase();
      if (rawKind !== 'organization') {
        const val = `${KPI_UNIT_SCOPE_PREFIX}${u.id}`;
        if (!seenValues.has(val)) {
          seenValues.add(val);
          seenUnitIds.add(u.id);
          const navKind: NavigationScopeKind =
            rawKind === 'site' || rawKind === 'department' || rawKind === 'team' ? rawKind : 'unit';
          options.push({
            value: val,
            label: formatOrgUnitLabel(u, byId, duplicateNames),
            kind: navKind,
            unitId: u.id,
            legacyLevel: u.legacyScopeKey,
          });
        }
      }
    }
  }

  // 2. Unit IDs already exposed by the KPI capability bridge (e.g. from member grants or KPIs)
  const kpiLabelByUnitId = new Map<string, string>();
  if (Array.isArray(kpiAnnualSeries?.allowedScopes)) {
    for (const opt of kpiAnnualSeries.allowedScopes) {
      if (opt.unitId && isValidFirestoreId(opt.unitId)) {
        kpiLabelByUnitId.set(opt.unitId, opt.label);
      }
    }
  }

  const extraOptions: NavigationScopeOption[] = [];

  // 3. Existing goals (ensures legacy goals WITHOUT unitIds, e.g. Nordic Operations, never vanish!)
  for (const g of goals) {
    const uid = (g.unitId || '').trim();
    const lvl = (g.level || '').trim();

    if (uid && isValidFirestoreId(uid)) {
      const val = `${KPI_UNIT_SCOPE_PREFIX}${uid}`;
      if (!seenValues.has(val)) {
        seenValues.add(val);
        seenUnitIds.add(uid);
        const deptLabel = lvl ? lvl.replace(/^(Site|Department|Team):\s*/i, '').trim() : '';
        const lbl = kpiLabelByUnitId.get(uid) || (deptLabel ? `${deptLabel} (${uid})` : uid);
        extraOptions.push({
          value: val,
          label: lbl,
          kind: lvl ? inferKindFromLevel(lvl) : 'unit',
          unitId: uid,
          legacyLevel: lvl && lvl !== 'Organization' ? lvl : undefined,
        });
      }
      continue;
    }

    // Legacy goal without unitId: always keep its exact level string navigable for leadership
    // even when an orgUnit shares the same legacyScopeKey (otherwise unmapped legacy goals vanish).
    if (lvl && lvl !== 'Organization' && !seenValues.has(lvl)) {
      seenValues.add(lvl);
      extraOptions.push({
        value: lvl,
        label: tScope(lvl),
        kind: inferKindFromLevel(lvl),
        legacyLevel: lvl,
      });
    }
  }

  // 4. Existing KPI ownerUnitIds not yet represented
  for (const k of kpis) {
    const uid = (k.ownerUnitId || '').trim();
    if (uid && isValidFirestoreId(uid) && !seenUnitIds.has(uid)) {
      const val = `${KPI_UNIT_SCOPE_PREFIX}${uid}`;
      if (!seenValues.has(val)) {
        seenValues.add(val);
        seenUnitIds.add(uid);
        extraOptions.push({
          value: val,
          label: kpiLabelByUnitId.get(uid) || uid,
          kind: 'unit',
          unitId: uid,
        });
      }
    }
  }

  // 5. Existing strategy plans with non-Organization scopes
  // Preserve legacy scope strings without unit IDs even when an orgUnit has a matching legacyScopeKey.
  for (const p of plans) {
    const sc = (p.scope || '').trim();
    if (sc && sc !== 'Organization' && !seenValues.has(sc)) {
      seenValues.add(sc);
      extraOptions.push({
        value: sc,
        label: tScope(sc),
        kind: inferKindFromLevel(sc),
        legacyLevel: sc.startsWith(KPI_UNIT_SCOPE_PREFIX) ? undefined : sc,
      });
    }
  }

  // 6. Any remaining unit-ID options from KPI capability bridge (e.g. member-assigned units with no goals/kpis yet)
  if (Array.isArray(kpiAnnualSeries?.allowedScopes)) {
    for (const opt of kpiAnnualSeries.allowedScopes) {
      if (opt.value !== 'Organization' && !seenValues.has(opt.value)) {
        seenValues.add(opt.value);
        extraOptions.push({
          value: opt.value,
          label: opt.label,
          kind: 'unit',
          unitId: opt.unitId,
        });
      }
    }
  }

  extraOptions.sort((a, b) => {
    const orderDiff = kindSortOrder(a.kind) - kindSortOrder(b.kind);
    if (orderDiff !== 0) return orderDiff;
    return a.label.localeCompare(b.label);
  });

  // Do not fall back to ALL_SCOPES in empty organizations; show only actually saved units/scopes.
  return [...options, ...extraOptions];
}

export interface GoalUnitOption {
  id: string;
  label: string;
}

export interface GoalUnitMemberLike {
  uid?: string;
  safeqmsRole?: SafeQmsRole;
  assignedUnitIds?: string[];
  revoked?: boolean;
}

/**
 * Returns valid Firestore unit IDs explicitly assigned to an active Department director.
 * Strictly fail-closed: revoked members, missing/empty assignments, and invalid IDs return [].
 */
export function getVerifiedDirectorUnitIds(
  member: GoalUnitMemberLike | null | undefined,
  activeRole: SafeQmsRole
): string[] {
  if (activeRole !== 'Department director') return [];
  if (!member || member.revoked === true) return [];
  if (!Array.isArray(member.assignedUnitIds) || member.assignedUnitIds.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of member.assignedUnitIds) {
    const id = typeof raw === 'string' ? raw.trim() : '';
    if (id && isValidFirestoreId(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/**
 * Builds selectable unitId options for the goal form.
 * - Department director: strictly limited to their verified assignedUnitIds (zero name matching).
 * - Leadership/Admin: all saved non-organization orgUnits + any valid KPI-bridge unit IDs.
 */
export function resolveGoalUnitOptions(params: {
  activeRole: SafeQmsRole;
  member: GoalUnitMemberLike | null | undefined;
  hierarchyUnits?: ReadonlyArray<OrgUnit>;
  allowedScopes?: ReadonlyArray<KpiUnitScopeOption>;
}): GoalUnitOption[] {
  const { activeRole, member, hierarchyUnits = [], allowedScopes = [] } = params;
  const labelById = new Map<string, string>();
  const validUnits = hierarchyUnits.filter((u) => u && isValidFirestoreId(u.id));
  if (validUnits.length > 0) {
    const byId = new Map<string, OrgUnit>();
    const nameCounts = new Map<string, number>();
    for (const u of validUnits) {
      byId.set(u.id, u);
      const normName = (u.name || '').trim().toLowerCase();
      if (normName) nameCounts.set(normName, (nameCounts.get(normName) || 0) + 1);
    }
    const duplicateNames = new Set<string>(
      Array.from(nameCounts.entries())
        .filter(([, count]) => count > 1)
        .map(([n]) => n)
    );
    for (const u of validUnits) {
      if ((u.kind || '').toLowerCase() === 'organization') continue;
      labelById.set(u.id, formatOrgUnitLabel(u, byId, duplicateNames));
    }
  }
  for (const opt of allowedScopes) {
    if (opt.unitId && isValidFirestoreId(opt.unitId) && !labelById.has(opt.unitId)) {
      labelById.set(opt.unitId, opt.label || opt.unitId);
    }
  }

  if (activeRole === 'Department director') {
    return getVerifiedDirectorUnitIds(member, activeRole).map((id) => ({
      id,
      label: labelById.get(id) || id,
    }));
  }

  if (isLimitedRole(activeRole)) return [];

  return Array.from(labelById.entries())
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export interface GoalUnitAccessResult {
  allowed: boolean;
  verifiedUnitIds: string[];
  reason?: string;
}

/**
 * Fail-closed unit-ID permission check mirroring `goalScopeWriteRole` in firestore.rules.
 * - Leadership (Administratör, General director, QMS auditor): allowed on all goals (incl. Organization & legacy).
 * - Department director:
 *   - Never Organization goals.
 *   - Never ambiguous legacy goals lacking a valid unitId.
 *   - Never goals outside verified assignedUnitIds (zero name matching).
 * - Auditor / Basic user: denied.
 */
export function canActorWriteGoalByUnit(params: {
  activeRole: SafeQmsRole;
  member: GoalUnitMemberLike | null | undefined;
  mode: 'create' | 'edit';
  level?: string;
  unitId?: string;
  existingGoal?: Pick<StrategicGoal, 'level' | 'unitId'> | null;
}): GoalUnitAccessResult {
  const { activeRole, member, mode, level, unitId, existingGoal } = params;
  if (activeRole === 'Administratör' || activeRole === 'General director' || activeRole === 'QMS auditor') {
    return { allowed: true, verifiedUnitIds: [] };
  }
  if (activeRole !== 'Department director') {
    return { allowed: false, verifiedUnitIds: [], reason: 'role_read_only' };
  }
  const verifiedUnitIds = getVerifiedDirectorUnitIds(member, activeRole);
  if (verifiedUnitIds.length === 0) {
    return { allowed: false, verifiedUnitIds, reason: 'no_assigned_unit' };
  }
  if (mode === 'edit') {
    if (!existingGoal || existingGoal.level === 'Organization') {
      return { allowed: false, verifiedUnitIds, reason: 'org_goal_forbidden' };
    }
    const existingUnitId = (existingGoal.unitId || '').trim();
    if (!existingUnitId || !isValidFirestoreId(existingUnitId)) {
      return { allowed: false, verifiedUnitIds, reason: 'missing_unit_id' };
    }
    if (!verifiedUnitIds.includes(existingUnitId)) {
      return { allowed: false, verifiedUnitIds, reason: 'foreign_unit' };
    }
    return { allowed: true, verifiedUnitIds };
  }
  // mode === 'create'
  if (level === 'Organization') {
    return { allowed: false, verifiedUnitIds, reason: 'org_goal_forbidden' };
  }
  const candidateUnitId = (unitId || '').trim();
  if (!candidateUnitId || !isValidFirestoreId(candidateUnitId)) {
    return { allowed: false, verifiedUnitIds, reason: 'missing_unit_id' };
  }
  if (!verifiedUnitIds.includes(candidateUnitId)) {
    return { allowed: false, verifiedUnitIds, reason: 'foreign_unit' };
  }
  return { allowed: true, verifiedUnitIds };
}
