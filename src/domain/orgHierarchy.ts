import {
  CatchballThread,
  EscalatedBlocker,
  GoalApproval,
  Initiative,
  KpiMetric,
  PdcaReview,
  ProjectA3,
  ProjectTask,
  PulseCard,
  SafeQmsRole,
  SafetyCrossMonth,
  StrategicGoal,
  StrategyPlan,
  WorkspaceMember,
} from '../types/safeqms';

export type OrgUnitKind = 'organization' | 'site' | 'department';

export interface OrgUnit {
  id: string;
  kind: OrgUnitKind;
  name: string;
  parentId: string | null;
  /** Optional legacy flat string (e.g. "Site: Uppsala" or "Department: Production") for read-only audit mapping. */
  legacyScopeKey?: string;
}

export interface OrgHierarchyIndex {
  byId: Map<string, OrgUnit>;
  childrenByParent: Map<string | null, OrgUnit[]>;
  byLegacyScope: Map<string, OrgUnit[]>;
  rootId: string | null;
}

export function buildOrgHierarchyIndex(units: OrgUnit[]): OrgHierarchyIndex {
  const byId = new Map<string, OrgUnit>();
  const childrenByParent = new Map<string | null, OrgUnit[]>();
  const byLegacyScope = new Map<string, OrgUnit[]>();
  let rootId: string | null = null;

  for (const unit of units) {
    byId.set(unit.id, unit);
    if (unit.kind === 'organization' && unit.parentId === null && !rootId) {
      rootId = unit.id;
    }
    const siblings = childrenByParent.get(unit.parentId) || [];
    siblings.push(unit);
    childrenByParent.set(unit.parentId, siblings);

    if (unit.legacyScopeKey) {
      const list = byLegacyScope.get(unit.legacyScopeKey) || [];
      list.push(unit);
      byLegacyScope.set(unit.legacyScopeKey, list);
    }
  }

  return { byId, childrenByParent, byLegacyScope, rootId };
}

/**
 * Default prototype org units mirroring current workspace strings plus optional duplicate-name sites
 * for read-only mapping diagnostics. Does NOT write to Firestore.
 */
export function buildDefaultPrototypeUnits(includeDuplicateFalkenbergDepts = true): OrgUnit[] {
  const units: OrgUnit[] = [
    { id: 'org-root', kind: 'organization', name: 'Koncern', parentId: null, legacyScopeKey: 'Organization' },
    { id: 'site-uppsala', kind: 'site', name: 'Uppsala', parentId: 'org-root', legacyScopeKey: 'Site: Uppsala' },
    { id: 'site-falkenberg', kind: 'site', name: 'Falkenberg', parentId: 'org-root', legacyScopeKey: 'Site: Falkenberg' },
    { id: 'dept-uppsala-prod', kind: 'department', name: 'Produktion', parentId: 'site-uppsala', legacyScopeKey: 'Department: Production' },
    { id: 'dept-uppsala-maint', kind: 'department', name: 'Underhåll', parentId: 'site-uppsala', legacyScopeKey: 'Department: Maintenance' },
    { id: 'dept-uppsala-qual', kind: 'department', name: 'Kvalitet', parentId: 'site-uppsala', legacyScopeKey: 'Department: Quality' },
  ];

  if (includeDuplicateFalkenbergDepts) {
    units.push(
      { id: 'dept-falkenberg-prod', kind: 'department', name: 'Produktion', parentId: 'site-falkenberg', legacyScopeKey: 'Department: Production' },
      { id: 'dept-falkenberg-maint', kind: 'department', name: 'Underhåll', parentId: 'site-falkenberg', legacyScopeKey: 'Department: Maintenance' },
      { id: 'dept-falkenberg-qual', kind: 'department', name: 'Kvalitet', parentId: 'site-falkenberg', legacyScopeKey: 'Department: Quality' }
    );
  }

  return units;
}

export function getUnitAncestors(index: OrgHierarchyIndex, unitId: string): OrgUnit[] {
  const chain: OrgUnit[] = [];
  const seen = new Set<string>();
  let curr = index.byId.get(unitId);
  while (curr && curr.parentId && !seen.has(curr.parentId)) {
    seen.add(curr.parentId);
    const parent = index.byId.get(curr.parentId);
    if (!parent) break;
    chain.push(parent);
    curr = parent;
  }
  return chain;
}

export function getUnitDescendants(index: OrgHierarchyIndex, unitId: string): OrgUnit[] {
  const result: OrgUnit[] = [];
  const queue = [...(index.childrenByParent.get(unitId) || [])];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (seen.has(next.id)) continue;
    seen.add(next.id);
    result.push(next);
    const kids = index.childrenByParent.get(next.id) || [];
    for (const k of kids) queue.push(k);
  }
  return result;
}

export function getUnitBreadcrumb(index: OrgHierarchyIndex, unitId: string): string {
  const unit = index.byId.get(unitId);
  if (!unit) return '';
  const ancestors = getUnitAncestors(index, unitId).reverse();
  return [...ancestors.map((a) => a.name), unit.name].join(' › ');
}

// -----------------------------------------------------------------------------
// Read-Only Mapping Auditor (Classifies Existing Records Without Mutating Data)
// -----------------------------------------------------------------------------

export type MappingStatus = 'unambiguous' | 'ambiguous' | 'unlinked';

export interface RecordMappingResult {
  collection: string;
  recordId: string;
  label: string;
  legacyValue: string;
  status: MappingStatus;
  resolvedUnitId: string | null;
  candidateUnitIds: string[];
  reason: string;
}

export interface SharedKpiLinkedGoalInfo {
  goalId: string;
  goalTitle: string;
  level: string;
  resolvedUnitLabel: string;
  goalTarget: number | null;
  goalUnit: string;
}

export interface SharedKpiBreakdown {
  kpiId: string;
  name: string;
  unit: string;
  direction: KpiMetric['direction'];
  tolerance: number;
  isSharedAcrossUnits: boolean;
  distinctUnitLabels: string[];
  linkedGoals: SharedKpiLinkedGoalInfo[];
  sharedTargetMonthsCount: number;
  sharedTargetLastValue: number | null;
  goalTargetsDiffer: boolean;
  sharedActualMonthsCount: number;
  sharedActualLatestValue: number | null;
  actualsSeparatedPerUnit: boolean;
  decisionNeeded: string;
}

export interface WorkspaceMappingAuditReport {
  totalRecords: number;
  unambiguousCount: number;
  ambiguousCount: number;
  unlinkedCount: number;
  byCollection: Record<string, { unambiguous: number; ambiguous: number; unlinked: number }>;
  sharedKpiAnalysis: SharedKpiBreakdown[];
  results: RecordMappingResult[];
}

export interface AuditableWorkspaceSnapshot {
  plans?: Array<Pick<StrategyPlan, 'id' | 'name' | 'scope'> & { unitId?: string }>;
  goals?: Array<Pick<StrategicGoal, 'id' | 'title' | 'level' | 'parent' | 'kpi' | 'target' | 'unit'> & { unitId?: string }>;
  kpis?: Array<Pick<KpiMetric, 'id' | 'name' | 'unit' | 'direction' | 'tolerance' | 'values' | 'targets'> & { unitId?: string }>;
  initiatives?: Array<Pick<Initiative, 'id' | 'title' | 'goal'> & { unitId?: string }>;
  projects?: Array<Pick<ProjectA3, 'id' | 'title' | 'initiative'> & { unitId?: string }>;
  tasks?: Array<Pick<ProjectTask, 'id' | 'title' | 'project' | 'owner'> & { unitId?: string; assigneeUid?: string }>;
  pulseCards?: Array<Pick<PulseCard, 'id' | 'title' | 'scope' | 'project' | 'initiative' | 'kpi'> & { unitId?: string }>;
  safetyCross?: Array<Pick<SafetyCrossMonth, 'id' | 'scope' | 'month'> & { unitId?: string }>;
  blockers?: Array<Pick<EscalatedBlocker, 'id' | 'summary' | 'scope' | 'targetType' | 'targetId'> & { unitId?: string }>;
  reviews?: Array<Pick<PdcaReview, 'id' | 'title' | 'scope'> & { unitId?: string }>;
  catchballs?: Array<Pick<CatchballThread, 'id' | 'goal' | 'recipientScope'> & { originUnitId?: string; recipientUnitId?: string }>;
  approvals?: Array<Pick<GoalApproval, 'id' | 'goal'> & { unitId?: string }>;
  members?: Array<
    Pick<WorkspaceMember, 'uid' | 'displayName' | 'safeqmsRole' | 'assignedSite' | 'assignedDepartment'> & {
      assignedUnitIds?: string[];
      contextAncestorUnitIds?: string[];
    }
  >;
}

function resolveLegacyScopeWithSiteHint(
  index: OrgHierarchyIndex,
  legacyScope: string | undefined,
  siteUnitIdHint?: string | null
): { status: MappingStatus; unitId: string | null; candidates: string[]; reason: string } {
  const clean = (legacyScope || '').trim();
  if (!clean) {
    return { status: 'unlinked', unitId: null, candidates: [], reason: 'Saknar nivå/område-fält' };
  }
  const matches = index.byLegacyScope.get(clean) || [];
  if (matches.length === 0) {
    return { status: 'unlinked', unitId: null, candidates: [], reason: `Okänt område "${clean}"` };
  }
  if (matches.length === 1) {
    return {
      status: 'unambiguous',
      unitId: matches[0].id,
      candidates: [matches[0].id],
      reason: `Entydig matchning mot ${getUnitBreadcrumb(index, matches[0].id)}`,
    };
  }
  if (siteUnitIdHint) {
    const underSite = matches.filter((m) => m.parentId === siteUnitIdHint);
    if (underSite.length === 1) {
      return {
        status: 'unambiguous',
        unitId: underSite[0].id,
        candidates: [underSite[0].id],
        reason: `Härledd via överordnad anläggning (${getUnitBreadcrumb(index, underSite[0].id)})`,
      };
    }
  }
  return {
    status: 'ambiguous',
    unitId: null,
    candidates: matches.map((m) => m.id),
    reason: `Tvetydigt namn "${clean}" matchar ${matches.length} enheter (${matches.map((m) => getUnitBreadcrumb(index, m.id)).join(', ')})`,
  };
}

function findAncestorSiteId(index: OrgHierarchyIndex, unitId: string | null): string | null {
  if (!unitId) return null;
  const u = index.byId.get(unitId);
  if (!u) return null;
  if (u.kind === 'site') return u.id;
  const site = getUnitAncestors(index, unitId).find((a) => a.kind === 'site');
  return site ? site.id : null;
}

/**
 * Pure read-only mapping audit: analyzes existing records and classifies each into
 * unambiguous, ambiguous, or unlinked without writing or mutating any data.
 */
export function auditWorkspaceHierarchyMapping(
  snapshot: AuditableWorkspaceSnapshot,
  units: OrgUnit[]
): WorkspaceMappingAuditReport {
  const index = buildOrgHierarchyIndex(units);
  const results: RecordMappingResult[] = [];

  const goalByIdMap = new Map<string, Pick<StrategicGoal, 'id' | 'title' | 'level' | 'parent' | 'kpi' | 'target' | 'unit'>>();
  for (const g of snapshot.goals || []) goalByIdMap.set(g.id, g);
  const memberUidSet = new Set((snapshot.members || []).map((m) => m.uid));

  const resolvedGoalUnit = new Map<string, string | null>();
  const resolveGoalSiteHint = (g: Pick<StrategicGoal, 'id' | 'parent'>, visited = new Set<string>()): string | null => {
    if (!g.parent || visited.has(g.id)) return null;
    visited.add(g.id);
    const parentGoal = goalByIdMap.get(g.parent);
    if (!parentGoal) return null;
    const parentDirect = resolveLegacyScopeWithSiteHint(index, parentGoal.level);
    if (parentDirect.unitId) {
      const siteId = findAncestorSiteId(index, parentDirect.unitId);
      if (siteId) return siteId;
    }
    return resolveGoalSiteHint(parentGoal, visited);
  };

  // 1. Plans
  for (const p of snapshot.plans || []) {
    const r = resolveLegacyScopeWithSiteHint(index, p.scope);
    results.push({
      collection: 'plans',
      recordId: p.id,
      label: p.name,
      legacyValue: p.scope,
      status: r.status,
      resolvedUnitId: r.unitId,
      candidateUnitIds: r.candidates,
      reason: r.reason,
    });
  }

  // 2. Goals
  for (const g of snapshot.goals || []) {
    if (g.unitId) {
      const valid = index.byId.has(g.unitId);
      resolvedGoalUnit.set(g.id, valid ? g.unitId : null);
      results.push({
        collection: 'goals',
        recordId: g.id,
        label: g.title,
        legacyValue: g.level,
        status: valid ? 'unambiguous' : 'unlinked',
        resolvedUnitId: valid ? g.unitId : null,
        candidateUnitIds: valid ? [g.unitId] : [],
        reason: valid
          ? `Uttryckligt enhets-ID (${getUnitBreadcrumb(index, g.unitId)})`
          : `Ogiltigt enhets-ID "${g.unitId}" — saknas i orgUnits`,
      });
      continue;
    }
    const siteHint = resolveGoalSiteHint(g);
    const r = resolveLegacyScopeWithSiteHint(index, g.level, siteHint);
    resolvedGoalUnit.set(g.id, r.unitId);
    results.push({
      collection: 'goals',
      recordId: g.id,
      label: g.title,
      legacyValue: g.level,
      status: r.status,
      resolvedUnitId: r.unitId,
      candidateUnitIds: r.candidates,
      reason: r.reason,
    });
  }

  // 3. Initiatives (inherit from goal)
  const resolvedInitUnit = new Map<string, string | null>();
  for (const i of snapshot.initiatives || []) {
    const goalExists = goalByIdMap.has(i.goal);
    const gUnit = resolvedGoalUnit.get(i.goal) || null;
    resolvedInitUnit.set(i.id, gUnit);
    if (!goalExists) {
      results.push({
        collection: 'initiatives',
        recordId: i.id,
        label: i.title,
        legacyValue: i.goal || '',
        status: 'unlinked',
        resolvedUnitId: null,
        candidateUnitIds: [],
        reason: `Saknar giltigt målkopplings-ID (${i.goal || 'tomt'})`,
      });
    } else if (gUnit) {
      results.push({
        collection: 'initiatives',
        recordId: i.id,
        label: i.title,
        legacyValue: `goal:${i.goal}`,
        status: 'unambiguous',
        resolvedUnitId: gUnit,
        candidateUnitIds: [gUnit],
        reason: `Ärvs entydigt via mål ${i.goal} (${getUnitBreadcrumb(index, gUnit)})`,
      });
    } else {
      results.push({
        collection: 'initiatives',
        recordId: i.id,
        label: i.title,
        legacyValue: `goal:${i.goal}`,
        status: 'ambiguous',
        resolvedUnitId: null,
        candidateUnitIds: [],
        reason: `Kopplat mål ${i.goal} är tvetydigt`,
      });
    }
  }

  // 4. Projects (inherit from initiative -> goal)
  const resolvedProjUnit = new Map<string, string | null>();
  for (const p of snapshot.projects || []) {
    const iUnit = resolvedInitUnit.get(p.initiative) ?? null;
    const initExists = (snapshot.initiatives || []).some((x) => x.id === p.initiative);
    resolvedProjUnit.set(p.id, iUnit);
    results.push({
      collection: 'projects',
      recordId: p.id,
      label: p.title,
      legacyValue: `initiative:${p.initiative}`,
      status: !initExists ? 'unlinked' : iUnit ? 'unambiguous' : 'ambiguous',
      resolvedUnitId: iUnit,
      candidateUnitIds: iUnit ? [iUnit] : [],
      reason: !initExists
        ? `Saknar giltigt initiativ-ID (${p.initiative || 'tomt'})`
        : iUnit
          ? `Ärvs entydigt via initiativ ${p.initiative} (${getUnitBreadcrumb(index, iUnit)})`
          : `Kopplat initiativ ${p.initiative} saknar entydig enhet`,
    });
  }

  // 5. Tasks (unit inherited from project -> initiative -> goal; NEVER guess user owner from a role string)
  for (const t of snapshot.tasks || []) {
    const explicitUnitValid = Boolean(t.unitId && index.byId.has(t.unitId));
    const pUnit = explicitUnitValid ? t.unitId! : resolvedProjUnit.get(t.project) ?? null;
    const projExists = (snapshot.projects || []).some((x) => x.id === t.project);
    const explicitUid = (t.assigneeUid || '').trim();
    const rawOwner = (t.owner || '').trim();
    const effectiveUid = explicitUid || rawOwner;
    const ownerIsExactUid = Boolean(effectiveUid) && memberUidSet.has(effectiveUid);

    if (!projExists) {
      results.push({
        collection: 'tasks',
        recordId: t.id,
        label: t.title,
        legacyValue: `project:${t.project} (owner:${effectiveUid || 'tom'})`,
        status: 'unlinked',
        resolvedUnitId: null,
        candidateUnitIds: [],
        reason: `Saknar giltigt projekt-ID (${t.project || 'tomt'})`,
      });
    } else if (t.unitId && !explicitUnitValid) {
      results.push({
        collection: 'tasks',
        recordId: t.id,
        label: t.title,
        legacyValue: `project:${t.project} (unitId:${t.unitId})`,
        status: 'unlinked',
        resolvedUnitId: null,
        candidateUnitIds: [],
        reason: `Uppgiften har ogiltigt enhets-ID "${t.unitId}" — saknas i orgUnits`,
      });
    } else if (!effectiveUid) {
      results.push({
        collection: 'tasks',
        recordId: t.id,
        label: t.title,
        legacyValue: `project:${t.project} (owner:tom)`,
        status: 'unlinked',
        resolvedUnitId: pUnit,
        candidateUnitIds: pUnit ? [pUnit] : [],
        reason: pUnit
          ? `Enhet ärvd via projekt ${t.project} (${getUnitBreadcrumb(index, pUnit)}), men uppgiften saknar ägare`
          : `Saknar både entydig enhet och ägare`,
      });
    } else if (!pUnit) {
      results.push({
        collection: 'tasks',
        recordId: t.id,
        label: t.title,
        legacyValue: `project:${t.project} (owner:${effectiveUid})`,
        status: 'ambiguous',
        resolvedUnitId: null,
        candidateUnitIds: [],
        reason: ownerIsExactUid
          ? `Kopplat projekt ${t.project} saknar entydig enhet`
          : `Kopplat projekt ${t.project} saknar entydig enhet, och ägare "${effectiveUid}" är roll-/namntext (ej användar-ID) — gissas ej`,
      });
    } else if (!ownerIsExactUid) {
      // STRICT RULE: Never guess a task owner account from a role text or unknown UID
      results.push({
        collection: 'tasks',
        recordId: t.id,
        label: t.title,
        legacyValue: `project:${t.project} (owner:${effectiveUid})`,
        status: 'ambiguous',
        resolvedUnitId: pUnit,
        candidateUnitIds: [pUnit],
        reason: explicitUid
          ? `Uttryckligt assigneeUid "${explicitUid}" matchar ingen verifierad medlem — åtkomst blockeras`
          : `Enhet entydig via ${t.project} (${getUnitBreadcrumb(index, pUnit)}), men ägare "${rawOwner}" är rolltext och inte ett användar-ID — ägare gissas aldrig, kräver manuellt beslut`,
      });
    } else {
      results.push({
        collection: 'tasks',
        recordId: t.id,
        label: t.title,
        legacyValue: `project:${t.project} (uid:${effectiveUid})`,
        status: 'unambiguous',
        resolvedUnitId: pUnit,
        candidateUnitIds: [pUnit],
        reason: `Entydig enhet via projekt ${t.project} (${getUnitBreadcrumb(index, pUnit)}) och verifierat användar-ID`,
      });
    }
  }

  // 6. Pulse Cards (check linked project/initiative first, fallback to scope)
  for (const c of snapshot.pulseCards || []) {
    const linkedUnit =
      (c.project ? resolvedProjUnit.get(c.project) : null) ||
      (c.initiative ? resolvedInitUnit.get(c.initiative) : null) ||
      null;
    const siteHint = findAncestorSiteId(index, linkedUnit);
    const r = resolveLegacyScopeWithSiteHint(index, c.scope, siteHint);
    results.push({
      collection: 'pulseCards',
      recordId: c.id,
      label: c.title,
      legacyValue: c.scope,
      status: r.status,
      resolvedUnitId: r.unitId,
      candidateUnitIds: r.candidates,
      reason:
        r.status === 'unambiguous' && siteHint
          ? `${r.reason} (via kopplat projekt/initiativ)`
          : r.reason,
    });
  }

  // 7. Safety Cross (STRICT RULE: Never guess site for department-level Safety Cross records!)
  for (const s of snapshot.safetyCross || []) {
    if (s.unitId) {
      const valid = index.byId.has(s.unitId);
      results.push({
        collection: 'safetyCross',
        recordId: s.id,
        label: `${s.scope} (${s.month})`,
        legacyValue: s.scope,
        status: valid ? 'unambiguous' : 'unlinked',
        resolvedUnitId: valid ? s.unitId : null,
        candidateUnitIds: valid ? [s.unitId] : [],
        reason: valid
          ? `Uttryckligt enhets-ID (${getUnitBreadcrumb(index, s.unitId)})`
          : `Ogiltigt enhets-ID "${s.unitId}" för Safety Cross — saknas i orgUnits`,
      });
      continue;
    }
    const cleanScope = (s.scope || '').trim();
    if (!cleanScope) {
      results.push({
        collection: 'safetyCross',
        recordId: s.id,
        label: `(saknar område) (${s.month})`,
        legacyValue: '',
        status: 'unlinked',
        resolvedUnitId: null,
        candidateUnitIds: [],
        reason: 'Saknar nivå/område-fält',
      });
    } else if (cleanScope.startsWith('Department:')) {
      const candidates = (index.byLegacyScope.get(cleanScope) || []).map((u) => u.id);
      results.push({
        collection: 'safetyCross',
        recordId: s.id,
        label: `${s.scope} (${s.month})`,
        legacyValue: s.scope,
        status: 'ambiguous',
        resolvedUnitId: null,
        candidateUnitIds: candidates,
        reason: `Safety Cross lagrar enbart avdelningsnamn "${cleanScope}" utan anläggningskoppling — anläggning gissas aldrig, kräver manuellt beslut`,
      });
    } else {
      const r = resolveLegacyScopeWithSiteHint(index, s.scope);
      results.push({
        collection: 'safetyCross',
        recordId: s.id,
        label: `${s.scope} (${s.month})`,
        legacyValue: s.scope,
        status: r.status,
        resolvedUnitId: r.unitId,
        candidateUnitIds: r.candidates,
        reason: r.reason,
      });
    }
  }

  // 8. Blockers (can inherit site hint from target initiative/project/goal)
  for (const b of snapshot.blockers || []) {
    const linkedUnit =
      b.targetType === 'project'
        ? resolvedProjUnit.get(b.targetId) || null
        : b.targetType === 'initiative'
          ? resolvedInitUnit.get(b.targetId) || null
          : b.targetType === 'goal'
            ? resolvedGoalUnit.get(b.targetId) || null
            : null;
    const siteHint = findAncestorSiteId(index, linkedUnit);
    const r = resolveLegacyScopeWithSiteHint(index, b.scope, siteHint);
    results.push({
      collection: 'blockers',
      recordId: b.id,
      label: b.summary.slice(0, 80),
      legacyValue: b.scope,
      status: r.status,
      resolvedUnitId: r.unitId,
      candidateUnitIds: r.candidates,
      reason: r.reason,
    });
  }

  // 9. Reviews
  for (const rev of snapshot.reviews || []) {
    const r = resolveLegacyScopeWithSiteHint(index, rev.scope);
    results.push({
      collection: 'reviews',
      recordId: rev.id,
      label: rev.title,
      legacyValue: rev.scope,
      status: r.status,
      resolvedUnitId: r.unitId,
      candidateUnitIds: r.candidates,
      reason: r.reason,
    });
  }

  // 10. Catchballs (can inherit site hint from goal)
  for (const cb of snapshot.catchballs || []) {
    const gUnit = resolvedGoalUnit.get(cb.goal) || null;
    const siteHint = findAncestorSiteId(index, gUnit);
    const r = resolveLegacyScopeWithSiteHint(index, cb.recipientScope, siteHint);
    results.push({
      collection: 'catchballs',
      recordId: cb.id,
      label: `Catchball för ${cb.goal}`,
      legacyValue: cb.recipientScope || '',
      status: r.status,
      resolvedUnitId: r.unitId,
      candidateUnitIds: r.candidates,
      reason: r.reason,
    });
  }

  // 11. Approvals (inherit from goal)
  for (const ap of snapshot.approvals || []) {
    const gUnit = resolvedGoalUnit.get(ap.goal) || null;
    const goalExists = goalByIdMap.has(ap.goal);
    results.push({
      collection: 'approvals',
      recordId: ap.id,
      label: `Godkännande för ${ap.goal}`,
      legacyValue: `goal:${ap.goal}`,
      status: !goalExists ? 'unlinked' : gUnit ? 'unambiguous' : 'ambiguous',
      resolvedUnitId: gUnit,
      candidateUnitIds: gUnit ? [gUnit] : [],
      reason: !goalExists
        ? `Saknar giltigt mål-ID (${ap.goal})`
        : gUnit
          ? `Ärvs entydigt via mål ${ap.goal} (${getUnitBreadcrumb(index, gUnit)})`
          : `Kopplat mål ${ap.goal} är tvetydigt`,
    });
  }

  // 12. KPIs (shared metrics across goals; explicitly separate definition, target, and actuals per unit)
  const sharedKpiAnalysis: SharedKpiBreakdown[] = [];
  for (const k of snapshot.kpis || []) {
    const linkedGoals = (snapshot.goals || []).filter((g) => g.kpi === k.id);
    const distinctUnits = [
      ...new Set(
        linkedGoals
          .map((g) => resolvedGoalUnit.get(g.id))
          .filter((u): u is string => Boolean(u))
      ),
    ];
    const distinctUnitLabels = distinctUnits.map((id) => getUnitBreadcrumb(index, id));

    const nonNullTargets = (k.targets || []).filter((v): v is number => v !== null && v !== undefined && Number.isFinite(Number(v)));
    const nonNullActuals = (k.values || []).filter((v): v is number => v !== null && v !== undefined && Number.isFinite(Number(v)));
    const linkedGoalInfos: SharedKpiLinkedGoalInfo[] = linkedGoals.map((g) => {
      const uId = resolvedGoalUnit.get(g.id);
      return {
        goalId: g.id,
        goalTitle: g.title,
        level: g.level,
        resolvedUnitLabel: uId ? getUnitBreadcrumb(index, uId) : `Tvetydig (${g.level})`,
        goalTarget: g.target !== undefined && g.target !== null ? Number(g.target) : null,
        goalUnit: g.unit || k.unit || '',
      };
    });
    const distinctGoalTargets = [
      ...new Set(linkedGoalInfos.map((x) => x.goalTarget).filter((v): v is number => v !== null)),
    ];
    const goalTargetsDiffer = distinctGoalTargets.length > 1;
    const isSharedAcrossUnits = distinctUnits.length > 1 || linkedGoals.length > 1;

    const decisionNeeded =
      linkedGoals.length === 0
        ? 'KPI:n saknar kopplat mål — avgör om den ska kopplas till en enhet eller tas bort.'
        : distinctUnits.length === 0
          ? 'Kopplade mål saknar entydig enhet — lös målens enhetskoppling först.'
          : distinctUnits.length === 1
            ? 'Används bara inom en enhet i dag; målvärde och utfall hör till den enheten men KPI-dokumentet saknar eget unitId-fält.'
            : goalTargetsDiffer
              ? 'Delad KPI-definition men OLIKA målvärden på målen samtidigt som kpi.targets[] och kpi.values[] bara har EN delad serie — kräver beslut om separata mätserier per enhet (delad definition, separata mål/utfall) eller aggregering.'
              : 'Delad över flera enheter med bara EN gemensam utfallsserie (kpi.values[]) — kräver beslut om separata utfall per enhet eller gemensam koncernmätning.';

    sharedKpiAnalysis.push({
      kpiId: k.id,
      name: k.name,
      unit: k.unit || '',
      direction: k.direction || 'higher',
      tolerance: Number(k.tolerance || 0),
      isSharedAcrossUnits,
      distinctUnitLabels,
      linkedGoals: linkedGoalInfos,
      sharedTargetMonthsCount: nonNullTargets.length,
      sharedTargetLastValue: nonNullTargets.length ? nonNullTargets[nonNullTargets.length - 1] : null,
      goalTargetsDiffer,
      sharedActualMonthsCount: nonNullActuals.length,
      sharedActualLatestValue: nonNullActuals.length ? nonNullActuals[nonNullActuals.length - 1] : null,
      actualsSeparatedPerUnit: Boolean(k.unitId && index.byId.has(k.unitId) && !isSharedAcrossUnits),
      decisionNeeded,
    });

    if (k.unitId && index.byId.has(k.unitId) && !isSharedAcrossUnits) {
      results.push({
        collection: 'kpis',
        recordId: k.id,
        label: k.name,
        legacyValue: `unitId:${k.unitId}`,
        status: 'unambiguous',
        resolvedUnitId: k.unitId,
        candidateUnitIds: [k.unitId],
        reason: `Enhetsspecifik KPI-serie bunden till ${getUnitBreadcrumb(index, k.unitId)}`,
      });
    } else if (distinctUnits.length === 0) {
      results.push({
        collection: 'kpis',
        recordId: k.id,
        label: k.name,
        legacyValue: '(inget enhetsfält)',
        status: 'unlinked',
        resolvedUnitId: null,
        candidateUnitIds: [],
        reason: 'KPI saknar eget enhets-ID och är inte kopplad till ett entydigt mål',
      });
    } else if (distinctUnits.length === 1) {
      results.push({
        collection: 'kpis',
        recordId: k.id,
        label: k.name,
        legacyValue: `via ${linkedGoals.map((g) => g.id).join(', ')}`,
        status: 'unambiguous',
        resolvedUnitId: distinctUnits[0],
        candidateUnitIds: distinctUnits,
        reason: `Refereras endast av mål inom ${getUnitBreadcrumb(index, distinctUnits[0])}`,
      });
    } else {
      results.push({
        collection: 'kpis',
        recordId: k.id,
        label: k.name,
        legacyValue: `delad över ${linkedGoals.map((g) => g.id).join(', ')}`,
        status: 'ambiguous',
        resolvedUnitId: null,
        candidateUnitIds: distinctUnits,
        reason: `Delad KPI över ${distinctUnits.length} enheter (${distinctUnitLabels.join(', ')}) — en gemensam definition, ${goalTargetsDiffer ? 'olika målvärden på målen men delad målkurva' : 'delad målkurva'}, och endast EN delad utfallsserie`,
      });
    }
  }

  // 13. Members
  for (const m of snapshot.members || []) {
    if (Array.isArray(m.assignedUnitIds)) {
      const assigned = m.assignedUnitIds;
      const ancestors = m.contextAncestorUnitIds || [];
      const allValid = assigned.length > 0 && assigned.every((u) => index.byId.has(u)) && ancestors.every((u) => index.byId.has(u));
      if (assigned.length === 0) {
        results.push({
          collection: 'members',
          recordId: m.uid,
          label: `${m.displayName} (${m.safeqmsRole})`,
          legacyValue: '(tom assignedUnitIds)',
          status: 'unlinked',
          resolvedUnitId: null,
          candidateUnitIds: [],
          reason: 'Medlem har tom assignedUnitIds — ingen åtkomst tillåts',
        });
      } else if (!allValid) {
        results.push({
          collection: 'members',
          recordId: m.uid,
          label: `${m.displayName} (${m.safeqmsRole})`,
          legacyValue: assigned.join(', '),
          status: 'ambiguous',
          resolvedUnitId: null,
          candidateUnitIds: assigned.filter((u) => index.byId.has(u)),
          reason: 'Medlem har okänt eller ogiltigt enhets-ID i assignedUnitIds/contextAncestorUnitIds — blockeras',
        });
      } else {
        results.push({
          collection: 'members',
          recordId: m.uid,
          label: `${m.displayName} (${m.safeqmsRole})`,
          legacyValue: assigned.join(', '),
          status: 'unambiguous',
          resolvedUnitId: assigned[0],
          candidateUnitIds: assigned,
          reason: `Uttrycklig enhetstilldelning (${assigned.map((u) => getUnitBreadcrumb(index, u)).join(', ')})`,
        });
      }
      continue;
    }

    const hasSite = Boolean((m.assignedSite || '').trim());
    const hasDept = Boolean((m.assignedDepartment || '').trim());
    if (!hasSite && !hasDept) {
      results.push({
        collection: 'members',
        recordId: m.uid,
        label: `${m.displayName} (${m.safeqmsRole})`,
        legacyValue: '(ingen tilldelning)',
        status: 'unlinked',
        resolvedUnitId: null,
        candidateUnitIds: [],
        reason: 'Medlem saknar både anläggning och avdelning',
      });
    } else if (hasDept) {
      const siteMatch = hasSite ? resolveLegacyScopeWithSiteHint(index, m.assignedSite) : null;
      const r = resolveLegacyScopeWithSiteHint(index, m.assignedDepartment, siteMatch?.unitId);
      results.push({
        collection: 'members',
        recordId: m.uid,
        label: `${m.displayName} (${m.safeqmsRole})`,
        legacyValue: `${m.assignedSite || '(ingen site)'} / ${m.assignedDepartment}`,
        status: r.status,
        resolvedUnitId: r.unitId,
        candidateUnitIds: r.candidates,
        reason: r.reason,
      });
    } else {
      const r = resolveLegacyScopeWithSiteHint(index, m.assignedSite);
      results.push({
        collection: 'members',
        recordId: m.uid,
        label: `${m.displayName} (${m.safeqmsRole})`,
        legacyValue: m.assignedSite || '',
        status: r.status,
        resolvedUnitId: r.unitId,
        candidateUnitIds: r.candidates,
        reason: r.reason,
      });
    }
  }

  const byCollection: Record<string, { unambiguous: number; ambiguous: number; unlinked: number }> = {};
  let unambiguousCount = 0;
  let ambiguousCount = 0;
  let unlinkedCount = 0;

  for (const item of results) {
    if (!byCollection[item.collection]) {
      byCollection[item.collection] = { unambiguous: 0, ambiguous: 0, unlinked: 0 };
    }
    byCollection[item.collection][item.status]++;
    if (item.status === 'unambiguous') unambiguousCount++;
    else if (item.status === 'ambiguous') ambiguousCount++;
    else unlinkedCount++;
  }

  return {
    totalRecords: results.length,
    unambiguousCount,
    ambiguousCount,
    unlinkedCount,
    byCollection,
    sharedKpiAnalysis,
    results,
  };
}

const COLLECTION_LABEL_SV: Record<string, string> = {
  plans: 'Strategplaner',
  goals: 'Mål',
  kpis: 'KPI:er',
  initiatives: 'Initiativ',
  projects: 'Projekt / A3',
  tasks: 'Uppgifter',
  pulseCards: 'Pulskort',
  safetyCross: 'Safety Cross',
  blockers: 'Hinder',
  reviews: 'PDCA-genomgångar',
  catchballs: 'Catchball-ärenden',
  approvals: 'Godkännanden',
  members: 'Medlemmar',
};

/**
 * Formats a complete Swedish read-only one-time hierarchy mapping report in Markdown.
 * Strictly read-only: never guesses site for Safety Cross and never guesses task owners from role strings.
 */
export function formatWorkspaceHierarchyAuditMarkdown(params: {
  workspaceName: string;
  workspaceId: string;
  generatedBy: string;
  report: WorkspaceMappingAuditReport;
}): string {
  const { workspaceName, workspaceId, generatedBy, report } = params;
  const dateStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const lines: string[] = [];

  lines.push(`# Skrivskyddad engångsrapport · Hierarkikartläggning`);
  lines.push('');
  lines.push(`- **Arbetsyta:** ${workspaceName} (\`${workspaceId}\`)`);
  lines.push(`- **Framtagen av (Administratör):** ${generatedBy}`);
  lines.push(`- **Tidpunkt (UTC):** ${dateStr}`);
  lines.push(`- **Status:** Strikt skrivskyddad granskning — inga poster, Firestore-regler, behörigheter eller vyer har ändrats.`);
  lines.push(`- **Principer:** Anläggning gissas aldrig för Safety Cross. Uppgiftsägare gissas aldrig från en rolltext.`);
  lines.push('');
  lines.push(`## 1. Översikt per posttyp`);
  lines.push('');
  lines.push(`Totalt granskade poster: **${report.totalRecords}** — Entydiga: **${report.unambiguousCount}** · Kräver manuellt beslut: **${report.ambiguousCount}** · Saknar koppling: **${report.unlinkedCount}**`);
  lines.push('');
  lines.push(`| Posttyp | Totalt | Entydig | Kräver manuellt beslut | Saknar koppling |`);
  lines.push(`|---|---:|---:|---:|---:|`);

  for (const [col, counts] of Object.entries(report.byCollection)) {
    const label = COLLECTION_LABEL_SV[col] || col;
    const total = counts.unambiguous + counts.ambiguous + counts.unlinked;
    lines.push(`| ${label} | ${total} | ${counts.unambiguous} | ${counts.ambiguous} | ${counts.unlinked} |`);
  }

  lines.push('');
  lines.push(`## 2. Delade KPI:er — definition, målvärde och utfall per enhet`);
  lines.push('');
  const sharedKpis = report.sharedKpiAnalysis.filter((k) => k.isSharedAcrossUnits);
  const singleKpis = report.sharedKpiAnalysis.filter((k) => !k.isSharedAcrossUnits);

  if (report.sharedKpiAnalysis.length === 0) {
    lines.push('Inga KPI:er finns i arbetsytan.');
  } else {
    lines.push(
      `I nuvarande datamodell lagras **definition**, **månatlig målkurva** (\`kpi.targets[]\`) och **månatligt utfall** (\`kpi.values[]\`) på ett och samma KPI-dokument. Utfall är alltså **inte** separerat per enhet i dag.`
    );
    lines.push('');
    if (sharedKpis.length === 0) {
      lines.push('Inga KPI:er delas över flera enheter i denna arbetsyta.');
    } else {
      for (const k of sharedKpis) {
        lines.push(`### ${k.kpiId} · ${k.name}`);
        lines.push(`- **Definition (gemensam):** Enhet \`${k.unit || '-'}\`, riktning \`${k.direction}\`, tolerans \`${k.tolerance}\`.`);
        lines.push(
          `- **Målvärde per enhet:** Delad målkurva på KPI-dokumentet (${k.sharedTargetMonthsCount} månader, slutmål ${k.sharedTargetLastValue ?? '-'} ${k.unit}). Kopplade mål: ${
            k.linkedGoals
              .map((g) => `${g.goalId} (${g.resolvedUnitLabel}: målvärde ${g.goalTarget ?? '-'} ${g.goalUnit})`)
              .join('; ')
          }.${k.goalTargetsDiffer ? ' **OBS: Målvärdena skiljer sig mellan enheterna trots en enda delad målkurva.**' : ''}`
        );
        lines.push(
          `- **Utfall per enhet:** Endast **1 delad utfallsserie** (${k.sharedActualMonthsCount} registrerade månader, senaste värde ${k.sharedActualLatestValue ?? '-'} ${k.unit}) — kan i dag inte skilja på utfall per site/avdelning.`
        );
        lines.push(`- **Beslut som behövs:** ${k.decisionNeeded}`);
        lines.push('');
      }
    }

    if (singleKpis.length > 0) {
      lines.push(`**Övriga KPI:er (ej delade över flera enheter, ${singleKpis.length} st):**`);
      for (const k of singleKpis) {
        const unitLabel = k.distinctUnitLabels[0] || 'Saknar entydig enhet';
        lines.push(
          `- \`${k.kpiId}\` (${k.name}): ${unitLabel} · ${k.sharedActualMonthsCount} månaders utfall (senaste: ${k.sharedActualLatestValue ?? '-'} ${k.unit}), slutmål ${k.sharedTargetLastValue ?? '-'} ${k.unit}.`
        );
      }
    }
  }

  lines.push('');
  lines.push(`## 3. Poster som kräver manuellt beslut (${report.ambiguousCount})`);
  lines.push('');
  const manualItems = report.results.filter((r) => r.status === 'ambiguous');
  if (manualItems.length === 0) {
    lines.push('Inga poster kräver manuellt beslut.');
  } else {
    for (const item of manualItems) {
      const colLabel = COLLECTION_LABEL_SV[item.collection] || item.collection;
      lines.push(`- **[${colLabel}] \`${item.recordId}\`** — ${item.label}`);
      lines.push(`  - Nuvarande fält: \`${item.legacyValue}\``);
      lines.push(`  - Varför beslut krävs: ${item.reason}`);
    }
  }

  lines.push('');
  lines.push(`## 4. Poster som saknar koppling (${report.unlinkedCount})`);
  lines.push('');
  const unlinkedItems = report.results.filter((r) => r.status === 'unlinked');
  if (unlinkedItems.length === 0) {
    lines.push('Inga poster saknar koppling.');
  } else {
    for (const item of unlinkedItems) {
      const colLabel = COLLECTION_LABEL_SV[item.collection] || item.collection;
      lines.push(`- **[${colLabel}] \`${item.recordId}\`** — ${item.label}: ${item.reason}`);
    }
  }

  lines.push('');
  lines.push(`## 5. Entydigt mappbara poster (${report.unambiguousCount})`);
  lines.push('');
  const unambiguousByCol = new Map<string, RecordMappingResult[]>();
  for (const item of report.results.filter((r) => r.status === 'unambiguous')) {
    const arr = unambiguousByCol.get(item.collection) || [];
    arr.push(item);
    unambiguousByCol.set(item.collection, arr);
  }
  for (const [col, list] of unambiguousByCol.entries()) {
    const colLabel = COLLECTION_LABEL_SV[col] || col;
    lines.push(`- **${colLabel} (${list.length} st):** ${list.map((x) => `\`${x.recordId}\` → \`${x.resolvedUnitId}\``).join(', ')}`);
  }

  lines.push('');
  lines.push(`---`);
  lines.push(`*Stopp för granskning: Inga ändringar har utförts. Nästa steg (B) påbörjas först efter godkännande av denna rapport.*`);

  return lines.join('\n');
}

// -----------------------------------------------------------------------------
// ID-Based Hierarchy Visibility, Parent/Direct Separation & Read/Write AuthZ
// (Tested on Isolated Data Before Any Live Rollout)
// -----------------------------------------------------------------------------

export interface ScopedPrincipal {
  uid: string;
  role: SafeQmsRole;
  /** Explicit OrgUnit IDs assigned to this user (never matched by department name). */
  assignedUnitIds: string[];
}

export interface UnitScopedGoal {
  id: string;
  title: string;
  unitId: string;
  parentGoalId?: string;
  approval: 'Draft' | 'Pending' | 'Approved';
  isPrivate?: boolean;
}

export interface UnitScopedTask {
  id: string;
  title: string;
  unitId: string;
  assigneeUid: string;
  status: 'Open' | 'In progress' | 'Done';
}

export interface UnitScopedPulseCard {
  id: string;
  title: string;
  unitId: string;
  status: 'Team action' | 'Escalated' | 'Done';
}

export function isOrgWideRole(role: SafeQmsRole): boolean {
  return role === 'Administratör' || role === 'General director' || role === 'QMS auditor';
}

/**
 * Resolves the exact sets of unit IDs a principal may access:
 * - directReadableUnitIds: assigned units + their descendants (e.g. a site director sees the site's departments).
 * - parentContextUnitIds: strict ancestors of assigned units (ONLY for read-only non-private context goals).
 * CRITICAL: Empty assignedUnitIds for non-org-wide roles yields ZERO readable units (never falls back to org access).
 */
export function resolvePrincipalUnitAccess(
  index: OrgHierarchyIndex,
  principal: ScopedPrincipal
): {
  hasOrgWideAccess: boolean;
  directReadableUnitIds: Set<string>;
  parentContextUnitIds: Set<string>;
} {
  if (isOrgWideRole(principal.role)) {
    return {
      hasOrgWideAccess: true,
      directReadableUnitIds: new Set(index.byId.keys()),
      parentContextUnitIds: new Set<string>(),
    };
  }

  const directReadableUnitIds = new Set<string>();
  const parentContextUnitIds = new Set<string>();

  for (const rawId of principal.assignedUnitIds) {
    const unit = index.byId.get(rawId);
    if (!unit) continue;
    directReadableUnitIds.add(unit.id);
    for (const desc of getUnitDescendants(index, unit.id)) {
      directReadableUnitIds.add(desc.id);
    }
    for (const anc of getUnitAncestors(index, unit.id)) {
      parentContextUnitIds.add(anc.id);
    }
  }

  // Ancestors already directly assigned should not also sit in parentContextUnitIds
  for (const id of directReadableUnitIds) {
    parentContextUnitIds.delete(id);
  }

  return {
    hasOrgWideAccess: false,
    directReadableUnitIds,
    parentContextUnitIds,
  };
}

export function canReadUnitGoal(
  index: OrgHierarchyIndex,
  principal: ScopedPrincipal,
  goal: UnitScopedGoal
): { allowed: boolean; relation: 'direct' | 'parent_context' | 'denied' } {
  if (!index.byId.has(goal.unitId)) {
    return { allowed: false, relation: 'denied' };
  }
  const access = resolvePrincipalUnitAccess(index, principal);

  if (access.hasOrgWideAccess) {
    return { allowed: true, relation: 'direct' };
  }

  // No valid assignment => zero access, never falls back to Organization!
  if (access.directReadableUnitIds.size === 0) {
    return { allowed: false, relation: 'denied' };
  }

  // Basic user can only see Approved goals
  if (principal.role === 'Basic user' && goal.approval !== 'Approved') {
    return { allowed: false, relation: 'denied' };
  }

  if (access.directReadableUnitIds.has(goal.unitId)) {
    return { allowed: true, relation: 'direct' };
  }

  if (access.parentContextUnitIds.has(goal.unitId) && !goal.isPrivate) {
    return { allowed: true, relation: 'parent_context' };
  }

  return { allowed: false, relation: 'denied' };
}

export function canWriteUnitGoal(
  index: OrgHierarchyIndex,
  principal: ScopedPrincipal,
  goal: UnitScopedGoal
): boolean {
  if (principal.role === 'Auditor' || principal.role === 'Basic user') return false;
  if (!index.byId.has(goal.unitId)) return false;
  const access = resolvePrincipalUnitAccess(index, principal);
  if (access.hasOrgWideAccess) return true;
  if (principal.role === 'Department director') {
    return access.directReadableUnitIds.has(goal.unitId);
  }
  return false;
}

export function canReadUnitTask(
  index: OrgHierarchyIndex,
  principal: ScopedPrincipal,
  task: UnitScopedTask
): boolean {
  if (!index.byId.has(task.unitId)) return false;
  const access = resolvePrincipalUnitAccess(index, principal);
  if (access.hasOrgWideAccess) return true;
  return access.directReadableUnitIds.has(task.unitId);
}

export function canWriteUnitTask(
  index: OrgHierarchyIndex,
  principal: ScopedPrincipal,
  task: UnitScopedTask
): boolean {
  if (principal.role === 'Auditor') return false;
  if (!index.byId.has(task.unitId)) return false;
  const access = resolvePrincipalUnitAccess(index, principal);
  if (access.hasOrgWideAccess) return true;
  if (!access.directReadableUnitIds.has(task.unitId)) return false;
  if (principal.role === 'Basic user') {
    return task.assigneeUid === principal.uid;
  }
  return principal.role === 'Department director';
}

export function canReadUnitPulseCard(
  index: OrgHierarchyIndex,
  principal: ScopedPrincipal,
  card: UnitScopedPulseCard
): boolean {
  if (!index.byId.has(card.unitId)) return false;
  const access = resolvePrincipalUnitAccess(index, principal);
  if (access.hasOrgWideAccess) return true;
  return access.directReadableUnitIds.has(card.unitId);
}

export function canWriteUnitPulseCard(
  index: OrgHierarchyIndex,
  principal: ScopedPrincipal,
  card: UnitScopedPulseCard
): boolean {
  if (principal.role === 'Auditor') return false;
  if (!index.byId.has(card.unitId)) return false;
  const access = resolvePrincipalUnitAccess(index, principal);
  if (access.hasOrgWideAccess) return true;
  return access.directReadableUnitIds.has(card.unitId);
}

export interface SeparatedUnitGoalsView {
  unitId: string;
  breadcrumb: string;
  /** Goals belonging directly to this exact unitId. */
  directGoals: UnitScopedGoal[];
  /** Goals belonging to strict ancestors (e.g. Koncern / Site), kept strictly separate as context. */
  parentContextGoals: UnitScopedGoal[];
  /** Goals belonging to child units below selectedUnitId (only when viewing Org or Site), deduplicated by ID. */
  descendantGoals: UnitScopedGoal[];
}

export function selectSeparatedUnitGoals(params: {
  index: OrgHierarchyIndex;
  principal: ScopedPrincipal;
  selectedUnitId: string;
  goals: UnitScopedGoal[];
}): SeparatedUnitGoalsView {
  const { index, principal, selectedUnitId, goals } = params;
  const empty: SeparatedUnitGoalsView = {
    unitId: selectedUnitId,
    breadcrumb: getUnitBreadcrumb(index, selectedUnitId),
    directGoals: [],
    parentContextGoals: [],
    descendantGoals: [],
  };

  if (!index.byId.has(selectedUnitId)) return empty;
  const access = resolvePrincipalUnitAccess(index, principal);

  // User must actually have direct read permission to open selectedUnitId
  if (!access.hasOrgWideAccess && !access.directReadableUnitIds.has(selectedUnitId)) {
    return empty;
  }

  const ancestorIds = new Set(getUnitAncestors(index, selectedUnitId).map((a) => a.id));
  const descendantIds = new Set(getUnitDescendants(index, selectedUnitId).map((d) => d.id));

  const directGoals: UnitScopedGoal[] = [];
  const parentContextGoals: UnitScopedGoal[] = [];
  const descendantGoals: UnitScopedGoal[] = [];
  const seenIds = new Set<string>();

  for (const g of goals) {
    if (seenIds.has(g.id)) continue;
    const perm = canReadUnitGoal(index, principal, g);
    if (!perm.allowed) continue;

    if (g.unitId === selectedUnitId) {
      seenIds.add(g.id);
      directGoals.push(g);
    } else if (ancestorIds.has(g.unitId)) {
      seenIds.add(g.id);
      parentContextGoals.push(g);
    } else if (descendantIds.has(g.unitId)) {
      seenIds.add(g.id);
      descendantGoals.push(g);
    }
  }

  return {
    unitId: selectedUnitId,
    breadcrumb: getUnitBreadcrumb(index, selectedUnitId),
    directGoals,
    parentContextGoals,
    descendantGoals,
  };
}

export interface SiteSummaryRow {
  siteId: string;
  breadcrumb: string;
  siteDirectGoalCount: number;
  departmentDirectGoalCount: number;
  /** Unique goals owned by this site + its departments (EXCLUDES shared org goals to prevent double-counting). */
  siteOwnTotalCount: number;
  /** Shared org-level parent goals shown as context, NEVER added into siteOwnTotalCount or org total. */
  sharedOrgContextCount: number;
}

export interface ExecutiveOrgSummary {
  orgUnitId: string;
  breadcrumb: string;
  orgDirectGoalCount: number;
  sites: SiteSummaryRow[];
  /** Exact sum of unique goals across org + all sites + all departments — each goal counted ONCE. */
  totalUniqueGoals: number;
}

export function buildExecutiveOrgSummary(params: {
  index: OrgHierarchyIndex;
  principal: ScopedPrincipal;
  goals: UnitScopedGoal[];
}): ExecutiveOrgSummary | null {
  const { index, principal, goals } = params;
  if (!index.rootId || !isOrgWideRole(principal.role)) return null;

  const uniqueReadableGoals = new Map<string, UnitScopedGoal>();
  for (const g of goals) {
    if (canReadUnitGoal(index, principal, g).allowed) {
      uniqueReadableGoals.set(g.id, g);
    }
  }

  const allGoals = [...uniqueReadableGoals.values()];
  const orgDirectGoals = allGoals.filter((g) => g.unitId === index.rootId);
  const sharedOrgContextCount = orgDirectGoals.filter((g) => !g.isPrivate).length;

  const siteUnits = (index.childrenByParent.get(index.rootId) || []).filter((u) => u.kind === 'site');
  const sites: SiteSummaryRow[] = siteUnits.map((site) => {
    const deptIds = new Set(
      getUnitDescendants(index, site.id)
        .filter((u) => u.kind === 'department')
        .map((u) => u.id)
    );
    const siteDirectGoalCount = allGoals.filter((g) => g.unitId === site.id).length;
    const departmentDirectGoalCount = allGoals.filter((g) => deptIds.has(g.unitId)).length;
    return {
      siteId: site.id,
      breadcrumb: getUnitBreadcrumb(index, site.id),
      siteDirectGoalCount,
      departmentDirectGoalCount,
      siteOwnTotalCount: siteDirectGoalCount + departmentDirectGoalCount,
      sharedOrgContextCount,
    };
  });

  return {
    orgUnitId: index.rootId,
    breadcrumb: getUnitBreadcrumb(index, index.rootId),
    orgDirectGoalCount: orgDirectGoals.length,
    sites,
    totalUniqueGoals: allGoals.length,
  };
}
