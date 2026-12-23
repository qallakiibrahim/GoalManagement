// Pure backward-compatible bridge & dry-run migration planner for legacy shared workspaces
// (e.g. SafeQMS · Nordic Operations). Zero Firebase imports, zero writes on load, zero guessing.

import type {
  GoalApproval,
  GoalHorizon,
  Initiative,
  KpiMetric,
  KpiOwnerLink,
  MatrixRelation,
  PdcaReview,
  StrategicGoal,
} from '../types/safeqms';
import {
  type AuditableWorkspaceSnapshot,
  type OrgUnit,
  type WorkspaceMappingAuditReport,
  auditWorkspaceHierarchyMapping,
} from './orgHierarchy';
import type { MatrixCompletenessCheck, MatrixEditorStep } from './planningModel';

export interface LegacyWorkspaceSnapshot extends AuditableWorkspaceSnapshot {
  workspaceId?: string;
  workspaceName?: string;
  goals?: Array<
    StrategicGoal & {
      unitId?: string;
      parentGoalId?: string;
      kpiDefinitionId?: string;
      kpiSeriesId?: string;
      isPrivate?: boolean;
    }
  >;
  kpis?: Array<KpiMetric>;
  relations?: Array<MatrixRelation>;
  kpiOwners?: Array<KpiOwnerLink>;
  reviews?: Array<PdcaReview>;
  approvals?: Array<GoalApproval>;
  migrationMeta?: {
    version: string;
    idempotencyKey: string;
    appliedAt: string;
  };
}

export interface ParsedHorizonResult {
  horizon: GoalHorizon;
  year: string;
  endYear?: string;
  horizonSource: 'explicit' | 'parsed_range' | 'default_annual';
  rawYear: string;
}

/**
 * Pure read-only parser separating multi-year string ranges like "2027–2029" or "2027-2029"
 * into explicit strategic horizon fields without mutating the source record.
 */
export function parseLegacyGoalHorizon(
  yearValue: string | undefined,
  explicitHorizon?: GoalHorizon,
  explicitEndYear?: string
): ParsedHorizonResult {
  const raw = (yearValue || '').trim();
  const rangeMatch = raw.match(/^(\d{4})\s*[–\-]\s*(\d{4})$/);

  if (explicitHorizon) {
    if (rangeMatch) {
      return {
        horizon: explicitHorizon,
        year: rangeMatch[1],
        endYear: explicitEndYear || rangeMatch[2],
        horizonSource: 'explicit',
        rawYear: raw,
      };
    }
    return {
      horizon: explicitHorizon,
      year: raw,
      endYear: explicitEndYear,
      horizonSource: 'explicit',
      rawYear: raw,
    };
  }

  if (rangeMatch && Number(rangeMatch[2]) > Number(rangeMatch[1])) {
    return {
      horizon: 'strategic',
      year: rangeMatch[1],
      endYear: rangeMatch[2],
      horizonSource: 'parsed_range',
      rawYear: raw,
    };
  }

  return {
    horizon: 'annual',
    year: raw,
    endYear: explicitEndYear,
    horizonSource: 'default_annual',
    rawYear: raw,
  };
}

export interface NormalizedLegacyGoalRead {
  id: string;
  title: string;
  horizon: GoalHorizon;
  year: string;
  endYear?: string;
  horizonSource: 'explicit' | 'parsed_range' | 'default_annual';
  legacyYear: string;
  legacyLevel: string;
  unitId: string | null;
  parentGoalId: string;
  approvedTarget: number | null;
  approvedUnit: string;
  hasCompleteApprovedSnapshot: boolean;
}

/**
 * Backward-compatible read adapter: preserves original IDs, values, and units without mutating
 * stored data or fabricating missing historical approval metadata.
 */
export function normalizeLegacyGoalForRead(
  goal: StrategicGoal & { unitId?: string; parentGoalId?: string },
  resolvedUnitId: string | null = null
): NormalizedLegacyGoalRead {
  const parsed = parseLegacyGoalHorizon(goal.year, goal.horizon, goal.endYear);
  const snap = goal.approvedSnapshot;
  const hasCompleteApprovedSnapshot = Boolean(
    snap &&
      typeof snap.title === 'string' &&
      snap.title.length > 0 &&
      typeof snap.revision === 'number' &&
      (snap.provenance === 'verified_approval' || Boolean(snap.approvedBy && snap.approvedAt))
  );
  return {
    id: goal.id,
    title: goal.title,
    horizon: parsed.horizon,
    year: parsed.year,
    endYear: parsed.endYear,
    horizonSource: parsed.horizonSource,
    legacyYear: parsed.rawYear,
    legacyLevel: goal.level,
    unitId: goal.unitId ?? resolvedUnitId,
    parentGoalId: goal.parentGoalId ?? goal.parent ?? '',
    approvedTarget:
      goal.approval === 'Approved' && typeof goal.target === 'number' && Number.isFinite(goal.target)
        ? goal.target
        : null,
    approvedUnit: goal.unit || '',
    hasCompleteApprovedSnapshot,
  };
}

export type DiscrepancySeverity = 'critical' | 'warning' | 'info';

export type DiscrepancyCategory =
  | 'kpi_unit_mismatch'
  | 'kpi_unit_label_variance'
  | 'shared_kpi_target_conflict'
  | 'shared_kpi_across_units'
  | 'multi_year_string_horizon'
  | 'incomplete_kpi_actuals'
  | 'incomplete_approval_snapshot'
  | 'ambiguous_unit_mapping'
  | 'unlinked_record'
  | 'dangling_reference'
  | 'duplicate_link';

export interface WorkspaceDiscrepancy {
  id: string;
  category: DiscrepancyCategory;
  severity: DiscrepancySeverity;
  collection: string;
  recordId: string;
  relatedIds: string[];
  summary: string;
  requiresManualDecision: boolean;
}

export interface SharedWorkspaceDiscrepancyReport {
  workspaceId: string;
  workspaceName: string;
  readOnly: true;
  mappingAudit: WorkspaceMappingAuditReport;
  discrepancies: WorkspaceDiscrepancy[];
  manualDecisionsRequired: WorkspaceDiscrepancy[];
  summary: {
    criticalCount: number;
    warningCount: number;
    infoCount: number;
    manualDecisionCount: number;
  };
}

function normalizeUnitToken(u: string | undefined): string {
  return (u || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function isStrictUnitMismatch(kpiUnit: string, goalUnit: string): boolean {
  const a = normalizeUnitToken(kpiUnit);
  const b = normalizeUnitToken(goalUnit);
  if (!a || !b || a === b) return false;
  // Detect label variance (one contains the other, e.g. "index" vs "kWh/unit index") separately
  if (a.includes(b) || b.includes(a)) return false;
  return true;
}

function isUnitLabelVariance(kpiUnit: string, goalUnit: string): boolean {
  const a = normalizeUnitToken(kpiUnit);
  const b = normalizeUnitToken(goalUnit);
  if (!a || !b || a === b) return false;
  return a.includes(b) || b.includes(a);
}

/**
 * Pure read-only discrepancy analyzer extending auditWorkspaceHierarchyMapping.
 * Never mutates the input snapshot and never guesses ambiguous mappings.
 */
export function buildSharedWorkspaceDiscrepancyReport(
  snapshot: LegacyWorkspaceSnapshot,
  units: OrgUnit[]
): SharedWorkspaceDiscrepancyReport {
  const mappingAudit = auditWorkspaceHierarchyMapping(snapshot, units);
  const discrepancies: WorkspaceDiscrepancy[] = [];

  const goals = snapshot.goals || [];
  const kpis = snapshot.kpis || [];
  const initiatives = snapshot.initiatives || [];
  const projects = snapshot.projects || [];
  const approvals = snapshot.approvals || [];
  const relations = snapshot.relations || [];
  const kpiOwners = snapshot.kpiOwners || [];
  const reviews = snapshot.reviews || [];

  const goalIds = new Set(goals.map((g) => g.id));
  const kpiIds = new Set(kpis.map((k) => k.id));
  const initIds = new Set(initiatives.map((i) => i.id));
  const projIds = new Set(projects.map((p) => p.id));

  // 1. Multi-year string horizons encoded inside year field (e.g. "2027–2029")
  for (const g of goals) {
    const parsed = parseLegacyGoalHorizon(g.year, g.horizon, g.endYear);
    if (parsed.horizonSource === 'parsed_range') {
      discrepancies.push({
        id: `disc-horizon-${g.id}`,
        category: 'multi_year_string_horizon',
        severity: 'warning',
        collection: 'goals',
        recordId: g.id,
        relatedIds: [],
        summary: `Mål ${g.id} ("${g.title}") lagrar flerårig horisont som textsträng "${g.year}" utan explicit horizon/endYear.`,
        requiresManualDecision: true,
      });
    }
  }

  // 2. KPI unit mismatches, label variances, shared KPIs, and incomplete arrays
  for (const k of kpis) {
    const linkedGoals = goals.filter((g) => g.kpi === k.id);

    // Check incomplete values/targets arrays (< 12 months)
    if (k.values.length !== 12 || k.targets.length !== 12) {
      discrepancies.push({
        id: `disc-kpi-len-${k.id}`,
        category: 'incomplete_kpi_actuals',
        severity: 'info',
        collection: 'kpis',
        recordId: k.id,
        relatedIds: linkedGoals.map((g) => g.id),
        summary: `KPI ${k.id} (${k.name}) har ${k.values.length} utfallsvärden och ${k.targets.length} målvärden (bör paddas med null till 12 månader, aldrig 0).`,
        requiresManualDecision: false,
      });
    }

    for (const g of linkedGoals) {
      if (isStrictUnitMismatch(k.unit, g.unit || '')) {
        discrepancies.push({
          id: `disc-unit-mismatch-${k.id}-${g.id}`,
          category: 'kpi_unit_mismatch',
          severity: 'critical',
          collection: 'kpis',
          recordId: k.id,
          relatedIds: [g.id],
          summary: `Kritisk enhetskonflikt: KPI ${k.id} har enhet "${k.unit}", men kopplat mål ${g.id} ("${g.title}") har enhet "${g.unit}".`,
          requiresManualDecision: true,
        });
      } else if (isUnitLabelVariance(k.unit, g.unit || '')) {
        discrepancies.push({
          id: `disc-unit-label-${k.id}-${g.id}`,
          category: 'kpi_unit_label_variance',
          severity: 'warning',
          collection: 'kpis',
          recordId: k.id,
          relatedIds: [g.id],
          summary: `Enhetsetikett skiljer sig: KPI ${k.id} anger "${k.unit}", mål ${g.id} anger "${g.unit}".`,
          requiresManualDecision: true,
        });
      }
    }

    const analysis = mappingAudit.sharedKpiAnalysis.find((s) => s.kpiId === k.id);
    if (analysis && analysis.isSharedAcrossUnits) {
      discrepancies.push({
        id: `disc-shared-kpi-${k.id}`,
        category: analysis.goalTargetsDiffer ? 'shared_kpi_target_conflict' : 'shared_kpi_across_units',
        severity: analysis.goalTargetsDiffer ? 'critical' : 'warning',
        collection: 'kpis',
        recordId: k.id,
        relatedIds: linkedGoals.map((g) => g.id),
        summary: analysis.goalTargetsDiffer
          ? `Delad KPI ${k.id} (${k.name}) har olika målvärden över ${linkedGoals.length} mål (${analysis.linkedGoals.map((x) => `${x.goalId}: ${x.goalTarget} ${x.goalUnit}`).join(', ')}) men bara en gemensam målkurva/utfallsserie.`
          : `Delad KPI ${k.id} (${k.name}) används av ${linkedGoals.length} mål (${linkedGoals.map((g) => g.id).join(', ')}) med endast en delad utfallsserie.`,
        requiresManualDecision: true,
      });
    }
  }

  // 3. Historical approvals without complete immutable snapshots
  for (const ap of approvals) {
    const hasCompleteProposed = Boolean(ap.proposedSnapshot && ap.proposedSnapshot.title);
    const hasCompleteApproved = Boolean(
      ap.status !== 'Approved' ||
        (ap.approvedSnapshot && ap.approvedSnapshot.title && ap.approvedSnapshot.provenance === 'verified_approval')
    );
    if (!hasCompleteProposed || !hasCompleteApproved) {
      discrepancies.push({
        id: `disc-approval-snap-${ap.id}`,
        category: 'incomplete_approval_snapshot',
        severity: 'warning',
        collection: 'approvals',
        recordId: ap.id,
        relatedIds: [ap.goal],
        summary: `Godkännande ${ap.id} (mål ${ap.goal}, status ${ap.status}) saknar fullständiga oföränderliga snapshots — historik får inte gissas.`,
        requiresManualDecision: false,
      });
    }
  }

  // 4. Ambiguous / unlinked records from orgHierarchy mapping audit
  for (const r of mappingAudit.results) {
    if (r.collection === 'kpis' && r.status === 'ambiguous') {
      // Already captured with richer detail in section 2
      continue;
    }
    if (r.status === 'ambiguous') {
      discrepancies.push({
        id: `disc-amb-${r.collection}-${r.recordId}`,
        category: 'ambiguous_unit_mapping',
        severity: r.collection === 'safetyCross' || r.collection === 'members' ? 'critical' : 'warning',
        collection: r.collection,
        recordId: r.recordId,
        relatedIds: [],
        summary: r.reason,
        requiresManualDecision: true,
      });
    } else if (r.status === 'unlinked') {
      discrepancies.push({
        id: `disc-unlink-${r.collection}-${r.recordId}`,
        category: 'unlinked_record',
        severity: 'warning',
        collection: r.collection,
        recordId: r.recordId,
        relatedIds: [],
        summary: r.reason,
        requiresManualDecision: true,
      });
    }
  }

  // 5. Dangling & duplicate references in relations, kpiOwners, and review decisions
  const seenRelations = new Set<string>();
  for (const rel of relations) {
    const key = `${rel.from}__${rel.to}`;
    if (seenRelations.has(key)) {
      discrepancies.push({
        id: `disc-dup-rel-${rel.id}`,
        category: 'duplicate_link',
        severity: 'warning',
        collection: 'relations',
        recordId: rel.id,
        relatedIds: [rel.from, rel.to],
        summary: `Dubblettrelation mellan ${rel.from} och ${rel.to}.`,
        requiresManualDecision: false,
      });
    }
    seenRelations.add(key);

    const validFrom = goalIds.has(rel.from) || initIds.has(rel.from) || kpiIds.has(rel.from);
    const validTo = goalIds.has(rel.to) || initIds.has(rel.to) || kpiIds.has(rel.to);
    if (!validFrom || !validTo) {
      discrepancies.push({
        id: `disc-dang-rel-${rel.id}`,
        category: 'dangling_reference',
        severity: 'warning',
        collection: 'relations',
        recordId: rel.id,
        relatedIds: [rel.from, rel.to],
        summary: `Relation ${rel.id} pekar på saknat objekt (${rel.from} → ${rel.to}).`,
        requiresManualDecision: true,
      });
    }
  }

  const seenOwners = new Set<string>();
  for (const ko of kpiOwners) {
    const key = `${ko.kpi}__${ko.owner}`;
    if (seenOwners.has(key)) {
      discrepancies.push({
        id: `disc-dup-owner-${ko.id}`,
        category: 'duplicate_link',
        severity: 'warning',
        collection: 'kpiOwners',
        recordId: ko.id,
        relatedIds: [ko.kpi],
        summary: `Dubblettkoppling för KPI-ägare (${ko.kpi} / ${ko.owner}).`,
        requiresManualDecision: false,
      });
    }
    seenOwners.add(key);
    if (!kpiIds.has(ko.kpi)) {
      discrepancies.push({
        id: `disc-dang-owner-${ko.id}`,
        category: 'dangling_reference',
        severity: 'warning',
        collection: 'kpiOwners',
        recordId: ko.id,
        relatedIds: [ko.kpi],
        summary: `KPI-ägarkoppling ${ko.id} refererar till saknad KPI (${ko.kpi}).`,
        requiresManualDecision: true,
      });
    }
  }

  for (const rev of reviews) {
    rev.decisions.forEach((dec, idx) => {
      if (!dec.linkedType || !dec.linkedId) return;
      const ok =
        dec.linkedType === 'initiative'
          ? initIds.has(dec.linkedId)
          : dec.linkedType === 'kpi'
            ? kpiIds.has(dec.linkedId)
            : dec.linkedType === 'goal'
              ? goalIds.has(dec.linkedId)
              : dec.linkedType === 'project'
                ? projIds.has(dec.linkedId)
                : true;
      if (!ok) {
        discrepancies.push({
          id: `disc-dang-rev-${rev.id}-${idx}`,
          category: 'dangling_reference',
          severity: 'warning',
          collection: 'reviews',
          recordId: rev.id,
          relatedIds: [dec.linkedId],
          summary: `PDCA-beslut i ${rev.id} refererar till saknat ${dec.linkedType}-ID (${dec.linkedId}).`,
          requiresManualDecision: true,
        });
      }
    });
  }

  const manualDecisionsRequired = discrepancies.filter((d) => d.requiresManualDecision);
  const criticalCount = discrepancies.filter((d) => d.severity === 'critical').length;
  const warningCount = discrepancies.filter((d) => d.severity === 'warning').length;
  const infoCount = discrepancies.filter((d) => d.severity === 'info').length;

  return {
    workspaceId: snapshot.workspaceId || 'unknown',
    workspaceName: snapshot.workspaceName || 'Unnamed workspace',
    readOnly: true,
    mappingAudit,
    discrepancies,
    manualDecisionsRequired,
    summary: {
      criticalCount,
      warningCount,
      infoCount,
      manualDecisionCount: manualDecisionsRequired.length,
    },
  };
}

// -----------------------------------------------------------------------------
// Dry-Run Migration Plan (Backup, Checksum, Idempotency & Manual-Decision Guard)
// -----------------------------------------------------------------------------

export interface ExplicitMigrationDecisions {
  /** Maps discrepancy.id -> resolution note/value explicitly approved by the workspace owner. */
  acknowledgedDiscrepancyIds?: string[];
  /** Explicit unitId assignments by `${collection}:${recordId}` (e.g. "safetyCross:Department_Production__2027-07": "dept_uppsala_prod"). */
  unitOverrides?: Record<string, string>;
  /** Explicit horizon/year overrides by goalId. */
  goalHorizonOverrides?: Record<string, { horizon: GoalHorizon; year: string; endYear?: string }>;
  /** Explicit per-goal KPI split decisions when KPI is shared or has unit mismatch. */
  kpiSplitDecisions?: Record<string, { newDefinitionId: string; newSeriesId: string; unit: string }>;
}

export interface MigrationOperation {
  action: 'preserve_id_and_enrich_goal' | 'pad_kpi_series_null' | 'keep_legacy_approval_readonly' | 'skip_unresolved';
  collection: string;
  recordId: string;
  detail: string;
}

export interface DryRunMigrationPlan {
  version: 'fas9-dryrun-v1';
  dryRun: true;
  idempotencyKey: string;
  sourceChecksum: string;
  createdAt: string;
  report: SharedWorkspaceDiscrepancyReport;
  backupSnapshot: LegacyWorkspaceSnapshot;
  operations: MigrationOperation[];
  unresolvedBlockers: WorkspaceDiscrepancy[];
  canApply: boolean;
  blockReason?: 'already_migrated' | 'unresolved_manual_decisions';
  decisionsApplied: ExplicitMigrationDecisions;
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function stableHash(input: string): string {
  // Deterministic FNV-1a 32-bit hex digest (no Node crypto dependency so safe in browser & Node)
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function computeSnapshotChecksum(snapshot: LegacyWorkspaceSnapshot): string {
  const payload = {
    workspaceId: snapshot.workspaceId || '',
    goals: (snapshot.goals || []).map((g) => [g.id, g.level, g.parent, g.year, g.target, g.unit, g.kpi, g.revision]),
    kpis: (snapshot.kpis || []).map((k) => [k.id, k.unit, k.values, k.targets]),
    initiatives: (snapshot.initiatives || []).map((i) => [i.id, i.goal]),
    approvals: (snapshot.approvals || []).map((a) => [a.id, a.goal, a.status]),
    safetyCross: (snapshot.safetyCross || []).map((s) => [s.id, s.scope, s.month]),
  };
  return stableHash(JSON.stringify(payload));
}

function isDiscrepancyResolved(d: WorkspaceDiscrepancy, decisions: ExplicitMigrationDecisions): boolean {
  const ack = new Set(decisions.acknowledgedDiscrepancyIds || []);
  if (ack.has(d.id)) return true;

  if (d.category === 'multi_year_string_horizon' && decisions.goalHorizonOverrides?.[d.recordId]) {
    return true;
  }
  if (d.category === 'ambiguous_unit_mapping' || d.category === 'unlinked_record') {
    if (decisions.unitOverrides?.[`${d.collection}:${d.recordId}`]) return true;
  }
  if (d.category === 'kpi_unit_mismatch' || d.category === 'kpi_unit_label_variance') {
    const goalId = d.relatedIds[0];
    if (goalId && decisions.kpiSplitDecisions?.[goalId]) return true;
  }
  if (d.category === 'shared_kpi_target_conflict' || d.category === 'shared_kpi_across_units') {
    if (d.relatedIds.length > 0 && d.relatedIds.every((gid) => Boolean(decisions.kpiSplitDecisions?.[gid]))) {
      return true;
    }
  }
  return false;
}

/**
 * Generates a pure dry-run migration plan with deterministic checksum, deep backup snapshot,
 * explicit unresolved blocker detection, and zero mutation of the input snapshot.
 */
export function createDryRunMigrationPlan(
  snapshot: LegacyWorkspaceSnapshot,
  units: OrgUnit[],
  decisions: ExplicitMigrationDecisions = {}
): DryRunMigrationPlan {
  const backupSnapshot = deepClone(snapshot);
  const report = buildSharedWorkspaceDiscrepancyReport(backupSnapshot, units);
  const sourceChecksum = computeSnapshotChecksum(backupSnapshot);
  const idempotencyKey = `mig_${backupSnapshot.workspaceId || 'ws'}_${sourceChecksum}_v1`;

  const alreadyMigrated = Boolean(backupSnapshot.migrationMeta?.idempotencyKey === idempotencyKey);
  const unresolvedBlockers = report.manualDecisionsRequired.filter(
    (d) => !isDiscrepancyResolved(d, decisions)
  );

  const operations: MigrationOperation[] = [];
  const auditByGoal = new Map(
    report.mappingAudit.results.filter((r) => r.collection === 'goals').map((r) => [r.recordId, r])
  );

  for (const g of backupSnapshot.goals || []) {
    const override = decisions.goalHorizonOverrides?.[g.id];
    const parsed = parseLegacyGoalHorizon(g.year, override?.horizon ?? g.horizon, override?.endYear ?? g.endYear);
    const resolvedUnit = decisions.unitOverrides?.[`goals:${g.id}`] ?? auditByGoal.get(g.id)?.resolvedUnitId ?? null;
    if (!resolvedUnit) {
      operations.push({
        action: 'skip_unresolved',
        collection: 'goals',
        recordId: g.id,
        detail: `Bevaras orörd — saknar entydig unitId.`,
      });
    } else {
      operations.push({
        action: 'preserve_id_and_enrich_goal',
        collection: 'goals',
        recordId: g.id,
        detail: `Bevara ID ${g.id}, sätt unitId=${resolvedUnit}, horizon=${parsed.horizon}, year=${parsed.year}${parsed.endYear ? `, endYear=${parsed.endYear}` : ''}.`,
      });
    }
  }

  for (const k of backupSnapshot.kpis || []) {
    if (k.values.length < 12 || k.targets.length < 12) {
      operations.push({
        action: 'pad_kpi_series_null',
        collection: 'kpis',
        recordId: k.id,
        detail: `Bevara befintliga värden för ${k.id} och padda saknade månader med null till 12 element.`,
      });
    }
  }

  for (const ap of backupSnapshot.approvals || []) {
    if (!ap.approvedSnapshot || !ap.proposedSnapshot) {
      operations.push({
        action: 'keep_legacy_approval_readonly',
        collection: 'approvals',
        recordId: ap.id,
        detail: `Behåll äldre godkännandepost ${ap.id} utan att fabricera historiska fält.`,
      });
    }
  }

  const canApply = !alreadyMigrated && unresolvedBlockers.length === 0;
  return {
    version: 'fas9-dryrun-v1',
    dryRun: true,
    idempotencyKey,
    sourceChecksum,
    createdAt: new Date().toISOString(),
    report,
    backupSnapshot,
    operations,
    unresolvedBlockers,
    canApply,
    blockReason: alreadyMigrated
      ? 'already_migrated'
      : unresolvedBlockers.length > 0
        ? 'unresolved_manual_decisions'
        : undefined,
    decisionsApplied: deepClone(decisions),
  };
}

export type ApplyMigrationResult =
  | {
      ok: true;
      migratedSnapshot: LegacyWorkspaceSnapshot;
      appliedOperationsCount: number;
      idempotencyKey: string;
    }
  | {
      ok: false;
      code: 'already_migrated' | 'unresolved_manual_decisions' | 'checksum_mismatch';
      messageSv: string;
      unresolvedCount?: number;
    };

/**
 * Pure in-memory migration executor for isolated tests/staging verification ONLY.
 * Enforces checksum integrity, explicit resolution of ambiguous blockers, and idempotency.
 */
export function applyMigrationPlanInMemory(
  snapshot: LegacyWorkspaceSnapshot,
  plan: DryRunMigrationPlan
): ApplyMigrationResult {
  if (snapshot.migrationMeta?.idempotencyKey === plan.idempotencyKey) {
    return {
      ok: false,
      code: 'already_migrated',
      messageSv: 'Migreringsplanen har redan körts på denna arbetsyta (idempotensskydd).',
    };
  }
  const currentChecksum = computeSnapshotChecksum(snapshot);
  if (currentChecksum !== plan.sourceChecksum) {
    return {
      ok: false,
      code: 'checksum_mismatch',
      messageSv: 'Underlaget har ändrats sedan torrköra-planen skapades — generera en ny plan.',
    };
  }
  if (!plan.canApply || plan.unresolvedBlockers.length > 0) {
    return {
      ok: false,
      code: 'unresolved_manual_decisions',
      messageSv: `Migreringen stoppades: ${plan.unresolvedBlockers.length} olösta manuella beslut kvarstår.`,
      unresolvedCount: plan.unresolvedBlockers.length,
    };
  }

  const next = deepClone(snapshot);
  const auditByGoal = new Map(
    plan.report.mappingAudit.results.filter((r) => r.collection === 'goals').map((r) => [r.recordId, r])
  );

  let appliedOperationsCount = 0;

  if (next.goals) {
    next.goals = next.goals.map((g) => {
      const override = plan.decisionsApplied.goalHorizonOverrides?.[g.id];
      const parsed = parseLegacyGoalHorizon(g.year, override?.horizon ?? g.horizon, override?.endYear ?? g.endYear);
      const unitId = plan.decisionsApplied.unitOverrides?.[`goals:${g.id}`] ?? auditByGoal.get(g.id)?.resolvedUnitId ?? undefined;
      const split = plan.decisionsApplied.kpiSplitDecisions?.[g.id];
      appliedOperationsCount++;
      return {
        ...g,
        unitId,
        parentGoalId: g.parentGoalId ?? g.parent ?? '',
        horizon: parsed.horizon,
        year: override?.year ?? parsed.year,
        ...(parsed.endYear ? { endYear: parsed.endYear } : {}),
        ...(split ? { kpiDefinitionId: split.newDefinitionId, kpiSeriesId: split.newSeriesId } : {}),
      };
    });
  }

  if (next.kpis) {
    next.kpis = next.kpis.map((k) => {
      const values = Array.from({ length: 12 }, (_, idx) => (idx < k.values.length ? k.values[idx] : null));
      const targets = Array.from({ length: 12 }, (_, idx) => (idx < k.targets.length ? k.targets[idx] : null));
      if (k.values.length < 12 || k.targets.length < 12) appliedOperationsCount++;
      return { ...k, values, targets };
    });
  }

  next.migrationMeta = {
    version: plan.version,
    idempotencyKey: plan.idempotencyKey,
    appliedAt: new Date().toISOString(),
  };

  return {
    ok: true,
    migratedSnapshot: next,
    appliedOperationsCount,
    idempotencyKey: plan.idempotencyKey,
  };
}

/**
 * Lossless rollback helper restoring a deep clone of the pre-migration backup snapshot.
 */
export function rollbackMigrationInMemory(backupSnapshot: LegacyWorkspaceSnapshot): LegacyWorkspaceSnapshot {
  return deepClone(backupSnapshot);
}

// -----------------------------------------------------------------------------
// FAS 9B Read-Only UI Bridge Helpers (Zero writes, strictly role-filtered input)
// -----------------------------------------------------------------------------

export interface ReadOnlyMatrixChecksInput {
  workspaceId?: string;
  workspaceName?: string;
  visibleGoals: StrategicGoal[];
  visibleInitiatives: Initiative[];
  visibleKpis: KpiMetric[];
  visibleRelations: MatrixRelation[];
  visibleKpiOwners: KpiOwnerLink[];
  visibleApprovals: GoalApproval[];
  visibleReviews?: PdcaReview[];
  activeMonthIndex: number;
  units?: OrgUnit[];
}

export interface ReadOnlyBridgeCheckResult {
  checks: MatrixCompletenessCheck[];
  report: SharedWorkspaceDiscrepancyReport;
  unitMismatchGoalIds: Set<string>;
  sharedKpiIds: Set<string>;
  multiYearGoalIds: Set<string>;
}

/**
 * Projects role- and scope-filtered legacy workspace records into bilingual X-Matrix completeness
 * and discrepancy checks by reusing buildSharedWorkspaceDiscrepancyReport.
 * Never mutates inputs, never fabricates missing unit IDs, actuals, or approvals.
 */
export function buildReadOnlyMatrixChecks(input: ReadOnlyMatrixChecksInput): ReadOnlyBridgeCheckResult {
  const {
    workspaceId = 'shared',
    workspaceName = 'Workspace',
    visibleGoals,
    visibleInitiatives,
    visibleKpis,
    visibleRelations,
    visibleKpiOwners,
    visibleApprovals,
    visibleReviews = [],
    activeMonthIndex,
    units = [],
  } = input;

  const report = buildSharedWorkspaceDiscrepancyReport(
    {
      workspaceId,
      workspaceName,
      goals: visibleGoals,
      initiatives: visibleInitiatives,
      kpis: visibleKpis,
      relations: visibleRelations,
      kpiOwners: visibleKpiOwners,
      approvals: visibleApprovals,
      reviews: visibleReviews,
    },
    units
  );

  const checks: MatrixCompletenessCheck[] = [];
  const unitMismatchGoalIds = new Set<string>();
  const sharedKpiIds = new Set<string>();
  const multiYearGoalIds = new Set<string>();

  const goalById = new Map(visibleGoals.map((g) => [g.id, g]));
  const kpiById = new Map(visibleKpis.map((k) => [k.id, k]));

  // 1. Critical KPI unit mismatches (e.g. K-003 "h" vs G-012 "stops/wk") — NEVER compared
  for (const d of report.discrepancies) {
    if (d.category === 'kpi_unit_mismatch') {
      const k = kpiById.get(d.recordId);
      const gid = d.relatedIds[0];
      const g = gid ? goalById.get(gid) : undefined;
      if (gid) unitMismatchGoalIds.add(gid);
      checks.push({
        id: d.id,
        severity: 'error',
        code: 'KPI_UNIT_MISMATCH',
        entityType: gid ? 'goal' : 'kpi',
        entityId: gid || d.recordId,
        targetStep: 4,
        messageEn: `Unit mismatch (not compared): KPI "${k?.name || d.recordId}" (${k?.unit || '?'}) conflicts with goal "${g?.title || gid}" (${g?.unit || '?'}) — owner decision required.`,
        messageSv: `Enhetskonflikt (jämförs ej): KPI "${k?.name || d.recordId}" (${k?.unit || '?'}) matchar inte mål "${g?.title || gid}" (${g?.unit || '?'}) — kräver ägarbeslut.`,
      });
    }
  }

  // 2. Shared KPIs with conflicting targets or shared actuals across multiple goals
  for (const d of report.discrepancies) {
    if (d.category === 'shared_kpi_target_conflict' || d.category === 'shared_kpi_across_units') {
      sharedKpiIds.add(d.recordId);
      const k = kpiById.get(d.recordId);
      const linked = d.relatedIds
        .map((gid) => goalById.get(gid))
        .filter((g): g is StrategicGoal => Boolean(g));
      const targetsText = linked
        .map((g) => `${g.id}: ${g.target ?? '—'} ${g.unit || k?.unit || ''}`)
        .join(', ');
      const isConflict = d.category === 'shared_kpi_target_conflict';
      checks.push({
        id: d.id,
        severity: isConflict ? 'error' : 'warning',
        code: isConflict ? 'SHARED_KPI_TARGET_CONFLICT' : 'SHARED_KPI_SERIES',
        entityType: 'kpi',
        entityId: d.recordId,
        targetStep: 4,
        messageEn: isConflict
          ? `Shared KPI "${k?.name || d.recordId}" has conflicting targets (${targetsText}) on one shared actuals series — never picks first goal.`
          : `Shared KPI "${k?.name || d.recordId}" is linked to ${linked.length} goals (${targetsText}) — historical actuals are shared, not split per unit.`,
        messageSv: isConflict
          ? `Delad KPI "${k?.name || d.recordId}" har olika mål (${targetsText}) men bara en gemensam utfallsserie — väljer aldrig första målet godtyckligt.`
          : `Delad KPI "${k?.name || d.recordId}" används av ${linked.length} mål (${targetsText}) — historiska utfall är gemensamma, inte uppdelade per enhet.`,
      });
    }
  }

  // 3. KPI unit label variances (e.g. K-005 "index" vs G-006 "kWh/unit index")
  for (const d of report.discrepancies) {
    if (d.category === 'kpi_unit_label_variance') {
      const k = kpiById.get(d.recordId);
      const gid = d.relatedIds[0];
      const g = gid ? goalById.get(gid) : undefined;
      checks.push({
        id: d.id,
        severity: 'warning',
        code: 'KPI_UNIT_LABEL_VARIANCE',
        entityType: gid ? 'goal' : 'kpi',
        entityId: gid || d.recordId,
        targetStep: 4,
        messageEn: `Unit label differs: KPI "${k?.name || d.recordId}" uses "${k?.unit || ''}", goal "${g?.title || gid}" uses "${g?.unit || ''}".`,
        messageSv: `Enhetsetikett skiljer sig: KPI "${k?.name || d.recordId}" anger "${k?.unit || ''}", mål "${g?.title || gid}" anger "${g?.unit || ''}".`,
      });
    }
  }

  // 4. Multi-year strategic goals stored as text ranges ("2027–2029")
  const multiYearDiscs = report.discrepancies.filter((d) => d.category === 'multi_year_string_horizon');
  for (const d of multiYearDiscs) {
    multiYearGoalIds.add(d.recordId);
  }
  if (multiYearDiscs.length > 0) {
    const idsList = multiYearDiscs.map((d) => d.recordId).join(', ');
    checks.push({
      id: 'chk-bridge-multiyear-summary',
      severity: 'warning',
      code: 'MULTI_YEAR_STRATEGIC_HORIZON',
      entityType: 'goal',
      entityId: multiYearDiscs[0].recordId,
      targetStep: 1,
      messageEn: `${multiYearDiscs.length} multi-year strategic goal(s) (${idsList}) are kept separate from annual goals and stepped KPI plans.`,
      messageSv: `${multiYearDiscs.length} fleråriga strategiska mål (${idsList}) lagras som textintervall och hålls åtskilda från årsmål och stegvis KPI-plan.`,
    });
  }

  // 5. Legacy approvals lacking immutable snapshots (grouped cleanly so strip stays scannable)
  const incompleteApprovals = report.discrepancies.filter((d) => d.category === 'incomplete_approval_snapshot');
  if (incompleteApprovals.length > 0) {
    const firstGoalId = incompleteApprovals[0].relatedIds[0] || visibleGoals[0]?.id || '';
    checks.push({
      id: 'chk-bridge-legacy-approvals',
      severity: 'warning',
      code: 'LEGACY_APPROVAL_SNAPSHOTS',
      entityType: 'goal',
      entityId: firstGoalId,
      targetStep: 5,
      messageEn: `${incompleteApprovals.length} historical approval record(s) lack complete snapshots — missing metadata is shown as "Not recorded".`,
      messageSv: `${incompleteApprovals.length} äldre godkännandeposter saknar fullständiga snapshots — saknade fält visas som "Ej dokumenterat" (gissas aldrig).`,
    });
  }

  // 6. Incomplete KPI actuals / missing selected-month measurement
  const unmeasuredKpis = visibleKpis.filter((k) => {
    const val = k.values?.[activeMonthIndex];
    return val === null || val === undefined;
  });
  if (unmeasuredKpis.length > 0) {
    checks.push({
      id: `chk-bridge-unmeasured-m${activeMonthIndex}`,
      severity: 'warning',
      code: 'UNMEASURED_PERIOD',
      entityType: 'kpi',
      entityId: unmeasuredKpis[0].id,
      targetStep: 4,
      messageEn: `${unmeasuredKpis.length} KPI(s) have no recorded actual for the selected reporting month (shown as "—", never 0).`,
      messageSv: `${unmeasuredKpis.length} KPI:er saknar registrerat utfall för vald rapportmånad (visas som "—", aldrig 0).`,
    });
  }

  // 7. Standard structural completeness checks on visible records (missing KPI, missing initiative, missing primary owner)
  for (const g of visibleGoals) {
    const parsed = parseLegacyGoalHorizon(g.year, g.horizon, g.endYear);
    if (parsed.horizon !== 'strategic' && !g.kpi) {
      checks.push({
        id: `chk-legacy-no-kpi-${g.id}`,
        severity: 'warning',
        code: 'GOAL_MISSING_KPI',
        entityType: 'goal',
        entityId: g.id,
        targetStep: 4,
        messageEn: `Goal "${g.title}" has no linked KPI.`,
        messageSv: `Målet "${g.title}" saknar kopplad KPI.`,
      });
    }
    const hasInit =
      visibleInitiatives.some((i) => i.goal === g.id) ||
      visibleRelations.some((r) => r.from === g.id && r.strength > 0 && visibleInitiatives.some((i) => i.id === r.to));
    const hasChildGoal = visibleGoals.some((other) => other.parent === g.id || other.alignedStrategyGoalId === g.id);
    if (!hasInit && !hasChildGoal) {
      checks.push({
        id: `chk-legacy-no-init-${g.id}`,
        severity: 'warning',
        code: 'GOAL_MISSING_INITIATIVE',
        entityType: 'goal',
        entityId: g.id,
        targetStep: 3,
        messageEn: `Goal "${g.title}" has no linked initiative.`,
        messageSv: `Målet "${g.title}" saknar kopplat initiativ.`,
      });
    }
  }

  for (const k of visibleKpis) {
    const hasPrimary = visibleKpiOwners.some((o) => o.kpi === k.id && o.strength === 2);
    if (!hasPrimary) {
      checks.push({
        id: `chk-legacy-no-owner-${k.id}`,
        severity: 'warning',
        code: 'KPI_MISSING_PRIMARY_OWNER',
        entityType: 'kpi',
        entityId: k.id,
        targetStep: 5,
        messageEn: `KPI "${k.name}" has no primary accountable owner (●).`,
        messageSv: `KPI "${k.name}" saknar primär ansvarig ägare (●).`,
      });
    }
  }

  // 8. Explicit transparent notice when legacy workspace lacks ID-based orgUnits (no fabricated units)
  if (units.length === 0 && visibleGoals.some((g) => !(g as StrategicGoal & { unitId?: string }).unitId)) {
    const targetGoalId = visibleGoals[0]?.id || '';
    checks.push({
      id: 'chk-bridge-legacy-scope-notice',
      severity: 'warning',
      code: 'LEGACY_TEXT_SCOPE',
      entityType: 'goal',
      entityId: targetGoalId,
      targetStep: 1,
      messageEn: 'Workspace uses legacy text scopes without explicit unit IDs — read-only inspection active while owner decisions remain open.',
      messageSv: 'Arbetsytan använder äldre text-scope utan enhets-ID — läsläge aktivt medan integrationsrapportens ägarbeslut är öppna.',
    });
  }

  // 9. Dangling references
  for (const d of report.discrepancies) {
    if (d.category === 'dangling_reference') {
      const targetStep: MatrixEditorStep = d.collection === 'kpiOwners' ? 5 : 3;
      checks.push({
        id: d.id,
        severity: 'warning',
        code: 'DANGLING_REFERENCE',
        entityType: d.collection === 'kpiOwners' ? 'kpi' : 'goal',
        entityId: d.relatedIds[0] || d.recordId,
        targetStep,
        messageEn: `Unresolved link in ${d.collection} (${d.recordId}): ${d.relatedIds.join(' → ')}.`,
        messageSv: d.summary,
      });
    }
  }

  return {
    checks,
    report,
    unitMismatchGoalIds,
    sharedKpiIds,
    multiYearGoalIds,
  };
}
