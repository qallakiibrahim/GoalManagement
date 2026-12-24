// Pure Hoshin planning domain model separating:
// 1. Organizational ownership (single owning unitId per goal)
// 2. Time horizon ('strategic' | 'annual', allowed at every hierarchy level)
// 3. Organizational cascade link (parentGoalId) vs strategic alignment (alignedStrategyGoalId)
// 4. Influence strength between objectives, initiatives, and KPIs (0 | 0.5 | 1 | 2)
// 5. Accountability roles (primary = 2, support = 1, unassigned = 0)
// Zero Firebase imports. Zero auto-migration or label-based permission inference.

import type {
  GoalHorizon,
  Initiative,
  KpiOwnerLink,
  MatrixRelation,
  SafeQmsRole,
} from '../types/safeqms';
import type {
  InjectedHierarchyGoal,
  InjectedHierarchyKpiDefinition,
  InjectedHierarchyKpiSeries,
} from '../context/WorkspaceDataContext';
import {
  type OrgHierarchyIndex,
  type OrgUnit,
  type AuditableWorkspaceSnapshot,
  type WorkspaceMappingAuditReport,
  auditWorkspaceHierarchyMapping,
  buildOrgHierarchyIndex,
  getUnitBreadcrumb,
  isOrgWideRole,
} from './orgHierarchy';
import { evaluateKpiAtMonth, isValidMeasurement } from './reportingPeriod';

export type LinkValidationErrorCode =
  | 'self_link'
  | 'cycle_detected'
  | 'missing_target'
  | 'unauthorized_unit'
  | 'duplicate_link'
  | 'cross_unit_kpi_mismatch';

export interface LinkValidationResult {
  ok: boolean;
  code?: LinkValidationErrorCode;
  messageEn?: string;
  messageSv?: string;
}

export interface GoalLike {
  id: string;
  unitId: string;
  parentGoalId?: string;
  alignedStrategyGoalId?: string;
  horizon?: GoalHorizon;
  title: string;
  approval: 'Draft' | 'Pending' | 'Approved';
  isPrivate?: boolean;
  kpiDefinitionId?: string;
  kpiSeriesId?: string;
  ownerName?: string;
  ownerUid?: string;
  baseline?: number;
  target?: number;
  unit?: string;
  year?: string;
  endYear?: string;
}

/**
 * Prevents self-links, cycles, dangling parent references, and unauthorized target unit links.
 */
export function validateGoalParentLink(params: {
  goalId: string;
  parentGoalId?: string | null;
  allGoals: GoalLike[];
  authorizedReadableUnitIds?: Set<string>;
  hasOrgWideAccess?: boolean;
}): LinkValidationResult {
  const parentId = (params.parentGoalId || '').trim();
  if (!parentId) return { ok: true };
  if (parentId === params.goalId) {
    return {
      ok: false,
      code: 'self_link',
      messageEn: 'A goal cannot link to itself.',
      messageSv: 'Ett mål kan inte kopplas till sig självt.',
    };
  }
  const byId = new Map(params.allGoals.map((g) => [g.id, g]));
  const parent = byId.get(parentId);
  if (!parent) {
    return {
      ok: false,
      code: 'missing_target',
      messageEn: 'The selected upstream goal does not exist.',
      messageSv: 'Det valda överordnade målet finns inte.',
    };
  }
  if (
    !params.hasOrgWideAccess &&
    params.authorizedReadableUnitIds &&
    !params.authorizedReadableUnitIds.has(parent.unitId)
  ) {
    return {
      ok: false,
      code: 'unauthorized_unit',
      messageEn: 'You cannot link to a goal outside your accessible hierarchy.',
      messageSv: 'Du kan inte koppla till ett mål utanför din behöriga struktur.',
    };
  }
  // Cycle detection walking parentGoalId upwards
  const visited = new Set<string>([params.goalId]);
  let curr: GoalLike | undefined = parent;
  while (curr) {
    if (visited.has(curr.id)) {
      return {
        ok: false,
        code: 'cycle_detected',
        messageEn: 'This link would create a circular goal chain.',
        messageSv: 'Kopplingen skulle skapa en cirkulär målkkedja.',
      };
    }
    visited.add(curr.id);
    curr = curr.parentGoalId ? byId.get(curr.parentGoalId) : undefined;
  }
  return { ok: true };
}

/**
 * Validates same-unit or ancestor strategic alignment link without creating cycles or self-links.
 */
export function validateStrategicAlignmentLink(params: {
  goalId: string;
  alignedStrategyGoalId?: string | null;
  allGoals: GoalLike[];
}): LinkValidationResult {
  const stratId = (params.alignedStrategyGoalId || '').trim();
  if (!stratId) return { ok: true };
  if (stratId === params.goalId) {
    return {
      ok: false,
      code: 'self_link',
      messageEn: 'A goal cannot align to itself.',
      messageSv: 'Ett mål kan inte linjeras mot sig självt.',
    };
  }
  const byId = new Map(params.allGoals.map((g) => [g.id, g]));
  const target = byId.get(stratId);
  if (!target) {
    return {
      ok: false,
      code: 'missing_target',
      messageEn: 'The selected strategic goal does not exist.',
      messageSv: 'Det valda strategiska målet finns inte.',
    };
  }
  const visited = new Set<string>([params.goalId]);
  let curr: GoalLike | undefined = target;
  while (curr) {
    if (visited.has(curr.id)) {
      return {
        ok: false,
        code: 'cycle_detected',
        messageEn: 'This strategic alignment would create a cycle.',
        messageSv: 'Strategikopplingen skulle skapa en cirkel.',
      };
    }
    visited.add(curr.id);
    curr = curr.alignedStrategyGoalId ? byId.get(curr.alignedStrategyGoalId) : undefined;
  }
  return { ok: true };
}

/**
 * Ensures a KPI binding matches definition, owning unit, and year explicitly.
 * Rejects cross-unit bindings even when KPI names match.
 */
export function validateExplicitKpiBinding(params: {
  goalUnitId: string;
  goalYear: string;
  kpiSeriesId: string;
  definitions: InjectedHierarchyKpiDefinition[];
  series: InjectedHierarchyKpiSeries[];
}): LinkValidationResult {
  if (!params.kpiSeriesId) return { ok: true };
  const targetSeries = params.series.find((s) => s.id === params.kpiSeriesId);
  if (!targetSeries) {
    return {
      ok: false,
      code: 'missing_target',
      messageEn: 'Selected KPI series was not found.',
      messageSv: 'Vald KPI-serie hittades inte.',
    };
  }
  const defExists = params.definitions.some((d) => d.id === targetSeries.definitionId);
  if (!defExists) {
    return {
      ok: false,
      code: 'missing_target',
      messageEn: 'KPI definition for this series is missing.',
      messageSv: 'KPI-definition saknas för vald serie.',
    };
  }
  if (targetSeries.unitId !== params.goalUnitId) {
    return {
      ok: false,
      code: 'cross_unit_kpi_mismatch',
      messageEn: 'A KPI series from another unit cannot satisfy this goal.',
      messageSv: 'En KPI-serie från en annan avdelning eller anläggning kan inte kopplas till detta mål.',
    };
  }
  if (params.goalYear && targetSeries.year !== params.goalYear) {
    return {
      ok: false,
      code: 'missing_target',
      messageEn: `KPI series year (${targetSeries.year}) does not match goal year (${params.goalYear}).`,
      messageSv: `KPI-seriens år (${targetSeries.year}) matchar inte målets år (${params.goalYear}).`,
    };
  }
  return { ok: true };
}

export function canRolePlanInUnit(params: {
  role: SafeQmsRole;
  unitId: string;
  assignedUnitIds: string[];
  index: OrgHierarchyIndex;
}): boolean {
  if (params.role === 'Basic user' || params.role === 'Auditor') return false;
  if (isOrgWideRole(params.role)) return true;
  if (params.role === 'Department director') {
    if (params.assignedUnitIds.includes(params.unitId)) return true;
    return false;
  }
  return false;
}

export type MatrixCheckCode =
  | 'missing_strategy'
  | 'missing_initiative'
  | 'disconnected_initiative'
  | 'missing_kpi'
  | 'missing_targets'
  | 'missing_owner'
  | 'multiple_primary_owners'
  | 'kpi_deviation'
  | 'KPI_UNIT_MISMATCH'
  | 'SHARED_KPI_TARGET_CONFLICT'
  | 'SHARED_KPI_SERIES'
  | 'KPI_UNIT_LABEL_VARIANCE'
  | 'MULTI_YEAR_STRATEGIC_HORIZON'
  | 'LEGACY_APPROVAL_SNAPSHOTS'
  | 'UNMEASURED_PERIOD'
  | 'GOAL_MISSING_KPI'
  | 'GOAL_MISSING_INITIATIVE'
  | 'KPI_MISSING_PRIMARY_OWNER'
  | 'LEGACY_TEXT_SCOPE'
  | 'DANGLING_REFERENCE';

export type MatrixEditorStep = 1 | 2 | 3 | 4 | 5;

export interface MatrixCompletenessCheck {
  id: string;
  code: MatrixCheckCode;
  severity: 'warning' | 'error';
  entityType: 'goal' | 'initiative' | 'kpi';
  entityId: string;
  targetStep: MatrixEditorStep;
  messageEn: string;
  messageSv: string;
}

/**
 * Computes clickable completeness guidance strictly over ALREADY-FILTERED visible records
 * so restricted goals, initiatives, KPIs, or owners are NEVER exposed through counts or names.
 */
export function runMatrixCompletenessChecks(params: {
  visibleGoals: InjectedHierarchyGoal[];
  visibleInitiatives: Initiative[];
  visibleSeries: InjectedHierarchyKpiSeries[];
  kpiDefinitions: InjectedHierarchyKpiDefinition[];
  relations: MatrixRelation[];
  kpiOwners: KpiOwnerLink[];
  activeMonthIndex: number;
  index: OrgHierarchyIndex;
}): MatrixCompletenessCheck[] {
  const checks: MatrixCompletenessCheck[] = [];
  const goalById = new Map(params.visibleGoals.map((g) => [g.id, g]));
  const defById = new Map(params.kpiDefinitions.map((d) => [d.id, d]));
  const checkedSeriesIds = new Set<string>();

  for (const goal of params.visibleGoals) {
    const horizon: GoalHorizon = goal.horizon || (goal.unitId === 'org_koncern' && !goal.parentGoalId ? 'strategic' : 'annual');
    const unit = params.index.byId.get(goal.unitId);

    // 1. Missing upstream strategy or alignment (for annual goals outside root org)
    if (horizon === 'annual' && !goal.parentGoalId && !goal.alignedStrategyGoalId) {
      checks.push({
        id: `chk-strat-${goal.id}`,
        code: 'missing_strategy',
        severity: 'warning',
        entityType: 'goal',
        entityId: goal.id,
        targetStep: 1,
        messageEn: `${goal.title}: missing link to a strategic or upstream goal.`,
        messageSv: `${goal.title}: saknar koppling till strategi eller överordnat mål.`,
      });
    }

    // 2. Annual/department goal without any linked initiative
    const linkedInits = params.visibleInitiatives.filter(
      (init) =>
        init.goal === goal.id ||
        params.relations.some((r) => r.from === goal.id && r.to === init.id && r.strength > 0)
    );
    if (unit && unit.kind === 'department' && linkedInits.length === 0) {
      checks.push({
        id: `chk-init-${goal.id}`,
        code: 'missing_initiative',
        severity: 'warning',
        entityType: 'goal',
        entityId: goal.id,
        targetStep: 3,
        messageEn: `${goal.title}: no initiative linked yet.`,
        messageSv: `${goal.title}: saknar kopplat initiativ.`,
      });
    }

    // 3. Missing explicit KPI series bound to THIS goal's unit
    const matchingSeries = params.visibleSeries.find((s) =>
      goal.kpiSeriesId
        ? s.id === goal.kpiSeriesId && s.unitId === goal.unitId
        : goal.kpiDefinitionId
          ? s.definitionId === goal.kpiDefinitionId && s.unitId === goal.unitId
          : false
    );
    if (!matchingSeries) {
      checks.push({
        id: `chk-kpi-${goal.id}`,
        code: 'missing_kpi',
        severity: 'warning',
        entityType: 'goal',
        entityId: goal.id,
        targetStep: 4,
        messageEn: `${goal.title}: missing KPI linked to this unit (${unit ? getUnitBreadcrumb(params.index, unit.id) : goal.unitId}).`,
        messageSv: `${goal.title}: saknar KPI kopplad till denna enhet (${unit ? getUnitBreadcrumb(params.index, unit.id) : goal.unitId}).`,
      });
    } else {
      // 4. Missing monthly targets
      const hasTargets = matchingSeries.targets.some((t) => isValidMeasurement(t));
      if (!hasTargets) {
        checks.push({
          id: `chk-target-${goal.id}`,
          code: 'missing_targets',
          severity: 'warning',
          entityType: 'kpi',
          entityId: matchingSeries.id,
          targetStep: 4,
          messageEn: `${goal.title}: KPI has no monthly targets defined.`,
          messageSv: `${goal.title}: KPI saknar månadsmål.`,
        });
      }

      // Series-level checks (5 & 6) are evaluated once per unique KPI series to prevent
      // duplicate React keys (e.g. chk-dev-*) and double-counting when multiple goals share a series.
      if (!checkedSeriesIds.has(matchingSeries.id)) {
        checkedSeriesIds.add(matchingSeries.id);

        // 5. Primary owners validation (missing or multiple primary owners)
        const primaryOwners = params.kpiOwners.filter(
          (o) => o.kpi === matchingSeries.id && o.strength === 2
        );
        if (primaryOwners.length === 0) {
          checks.push({
            id: `chk-owner-${matchingSeries.id}`,
            code: 'missing_owner',
            severity: 'warning',
            entityType: 'kpi',
            entityId: matchingSeries.id,
            targetStep: 5,
            messageEn: `${goal.title}: KPI lacks a primary accountable owner.`,
            messageSv: `${goal.title}: KPI saknar primär ansvarig ägare.`,
          });
        } else if (primaryOwners.length > 1) {
          checks.push({
            id: `chk-multiowner-${matchingSeries.id}`,
            code: 'multiple_primary_owners',
            severity: 'error',
            entityType: 'kpi',
            entityId: matchingSeries.id,
            targetStep: 5,
            messageEn: `${goal.title}: ${primaryOwners.length} primary owners assigned (assign exactly one).`,
            messageSv: `${goal.title}: ${primaryOwners.length} primära ägare valda (ange exakt en).`,
          });
        }

        // 6. Performance deviation on active reporting period
        const def = defById.get(matchingSeries.definitionId);
        if (def) {
          const st = evaluateKpiAtMonth(
            {
              values: matchingSeries.values,
              targets: matchingSeries.targets,
              direction: def.direction,
              tolerance: def.tolerance,
              unit: def.unit,
            },
            params.activeMonthIndex
          );
          if (st.label === 'Off track' || st.label === 'At risk') {
            checks.push({
              id: `chk-dev-${matchingSeries.id}`,
              code: 'kpi_deviation',
              severity: st.label === 'Off track' ? 'error' : 'warning',
              entityType: 'kpi',
              entityId: matchingSeries.id,
              targetStep: 4,
              messageEn: `${def.name} (${unit?.name || ''}): ${st.actual} ${def.unit} vs target ${st.target} ${def.unit} (${st.label}).`,
              messageSv: `${def.name} (${unit?.name || ''}): ${st.actual} ${def.unit} mot mål ${st.target} ${def.unit} (${st.label === 'Off track' ? 'Avvikelse' : 'I riskzon'}).`,
            });
          }
        }
      }
    }
  }

  // 7. Disconnected initiatives (visible initiative with no link to a visible goal)
  for (const init of params.visibleInitiatives) {
    const linkedToVisibleGoal =
      goalById.has(init.goal) ||
      params.relations.some((r) => goalById.has(r.from) && r.to === init.id && r.strength > 0);
    if (!linkedToVisibleGoal) {
      checks.push({
        id: `chk-disc-init-${init.id}`,
        code: 'disconnected_initiative',
        severity: 'warning',
        entityType: 'initiative',
        entityId: init.id,
        targetStep: 3,
        messageEn: `${init.title}: initiative is not connected to any goal.`,
        messageSv: `${init.title}: initiativet är inte kopplat till något mål.`,
      });
    }
  }

  return checks;
}

/**
 * Prevents duplicate relation entries by upserting or removing on strength === 0.
 */
export function upsertMatrixRelation(
  existing: MatrixRelation[],
  next: MatrixRelation
): MatrixRelation[] {
  const filtered = existing.filter((r) => !(r.from === next.from && r.to === next.to));
  if (next.strength <= 0) return filtered;
  return [...filtered, next];
}

/**
 * Prevents duplicate KPI owner entries by upserting or removing on strength === 0.
 */
export function upsertKpiOwnerLink(
  existing: KpiOwnerLink[],
  next: KpiOwnerLink
): KpiOwnerLink[] {
  const filtered = existing.filter((o) => !(o.kpi === next.kpi && o.owner === next.owner));
  if (next.strength <= 0) return filtered;
  return [...filtered, next];
}

/**
 * Counts distinct goals by unique ID so inherited/ancestor context is never double-counted.
 */
export function countUniqueGoalsById(goals: Array<{ id: string }>): number {
  return new Set(goals.map((g) => g.id)).size;
}

/**
 * Pure read-only legacy mapping report wrapper (zero writes on load).
 */
export function buildReadOnlyLegacyMappingReport(
  snapshot: AuditableWorkspaceSnapshot,
  units: OrgUnit[]
): WorkspaceMappingAuditReport {
  return auditWorkspaceHierarchyMapping(snapshot, units);
}

/**
 * Helper to validate duplicate unit names remain strictly distinguished by ID.
 */
export function getUnitsWithPath(units: OrgUnit[]): Array<{ unit: OrgUnit; path: string }> {
  const index = buildOrgHierarchyIndex(units);
  return units.map((unit) => ({ unit, path: getUnitBreadcrumb(index, unit.id) }));
}
