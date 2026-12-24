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
  WorkspaceActivity,
} from '../types/safeqms';
import {
  type AuditableWorkspaceSnapshot,
  type OrgHierarchyIndex,
  type OrgUnit,
  type WorkspaceMappingAuditReport,
  auditWorkspaceHierarchyMapping,
  buildOrgHierarchyIndex,
  getUnitAncestors,
  getUnitDescendants,
  isOrgWideRole,
} from './orgHierarchy';
import type { MatrixCompletenessCheck, MatrixEditorStep } from './planningModel';

export interface ArchivedSharedKpiSeries {
  sourceKpiId: string;
  name: string;
  unit: string;
  direction: KpiMetric['direction'];
  tolerance: number;
  originalLinkedGoalIds: string[];
  values: Array<number | null>;
  targets: Array<number | null>;
  disposition: 'preserved_shared_unknown_split';
  provenanceNote: string;
  splitIntoSeriesIds: string[];
}

export interface MigratedKpiDefinitionRecord {
  id: string;
  name: string;
  unit: string;
  direction: KpiMetric['direction'];
  tolerance: number;
  sourceLegacyKpiId?: string;
  legacyUnit?: string;
  standardizedNote?: string;
}

export interface MigratedKpiSeriesRecord {
  id: string;
  definitionId: string;
  unitId: string;
  year: string;
  values: Array<number | null>;
  targets: Array<number | null>;
  sourceLegacyKpiId?: string;
  startsEmptyByDesign: boolean;
}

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
      legacyYear?: string;
      legacyKpiId?: string;
      legacyUnit?: string;
    }
  >;
  kpis?: Array<
    KpiMetric & {
      unitId?: string;
      kpiDefinitionId?: string;
      sourceLegacyKpiId?: string;
      legacyUnit?: string;
      year?: string;
      startsEmptyByDesign?: boolean;
    }
  >;
  kpiDefinitions?: MigratedKpiDefinitionRecord[];
  kpiSeries?: MigratedKpiSeriesRecord[];
  archivedSharedKpiSeries?: ArchivedSharedKpiSeries[];
  relations?: Array<MatrixRelation>;
  kpiOwners?: Array<KpiOwnerLink>;
  reviews?: Array<PdcaReview>;
  approvals?: Array<GoalApproval>;
  activities?: Array<WorkspaceActivity>;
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
  | 'kpi_array_overflow'
  | 'incomplete_approval_snapshot'
  | 'ambiguous_unit_mapping'
  | 'unlinked_record'
  | 'dangling_reference'
  | 'duplicate_link'
  | 'invalid_migration_decision';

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
  const archivedKpiIds = new Set((snapshot.archivedSharedKpiSeries || []).map((a) => a.sourceKpiId));
  const validKpiRefIds = new Set([...kpiIds, ...archivedKpiIds]);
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

    // Check incomplete (< 12) vs overflowing (> 12) values/targets arrays — NEVER clip > 12 silently
    if (k.values.length > 12 || k.targets.length > 12) {
      discrepancies.push({
        id: `disc-kpi-overflow-${k.id}`,
        category: 'kpi_array_overflow',
        severity: 'critical',
        collection: 'kpis',
        recordId: k.id,
        relatedIds: linkedGoals.map((g) => g.id),
        summary: `KPI ${k.id} (${k.name}) har fler än 12 periodposter (${k.values.length} utfall, ${k.targets.length} mål) — får aldrig klippas tyst.`,
        requiresManualDecision: true,
      });
    } else if (k.values.length < 12 || k.targets.length < 12) {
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

    const validFrom = goalIds.has(rel.from) || initIds.has(rel.from) || validKpiRefIds.has(rel.from);
    const validTo = goalIds.has(rel.to) || initIds.has(rel.to) || validKpiRefIds.has(rel.to);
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
    if (!validKpiRefIds.has(ko.kpi)) {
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
            ? validKpiRefIds.has(dec.linkedId)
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

export interface KpiSplitDecision {
  newDefinitionId: string;
  newSeriesId: string;
  unit: string;
  name?: string;
  direction?: KpiMetric['direction'];
  tolerance?: number;
  /** Optional explicit monthly targets; omitted or strategic goals default to 12 nulls (never fabricated). */
  monthlyTargets?: Array<number | null>;
  /** Optional primary accountable owner role label for the newly created unit-specific KPI series. */
  primaryOwner?: string;
}

export type SharedKpiHistoricalDisposition =
  | {
      action: 'preserve_shared_archive_unknown_split';
      provenanceNote: string;
    }
  | {
      action: 'retain_series_for_matching_unit_goal';
      retainedGoalId: string;
      provenanceNote: string;
    };

export interface UnitStandardizationDecision {
  standardizedUnit: string;
  /** Explicit confirmation that unit label alignment involves zero guessed numeric conversion. */
  confirmedNoNumericConversion: true;
  provenanceNote: string;
}

export interface TaskAssigneeDecision {
  assigneeUid: string;
  unitId?: string;
}

export interface MemberUnitAssignmentDecision {
  assignedUnitIds: string[];
  contextAncestorUnitIds?: string[];
}

export interface ExplicitMigrationDecisions {
  /** Maps discrepancy.id -> resolution note/value explicitly approved by the workspace owner. */
  acknowledgedDiscrepancyIds?: string[];
  /** Explicit unitId assignments by `${collection}:${recordId}` (e.g. "safetyCross:Department_Production__2027-07": "dept_uppsala_prod"). */
  unitOverrides?: Record<string, string>;
  /** Explicit horizon/year overrides by goalId. */
  goalHorizonOverrides?: Record<string, { horizon: GoalHorizon; year: string; endYear?: string }>;
  /** Explicit per-goal KPI split decisions when KPI is shared or has unit mismatch. */
  kpiSplitDecisions?: Record<string, KpiSplitDecision>;
  /** Explicit historical preservation disposition for shared KPI series (unknown unit split — never guessed). */
  sharedKpiHistoricalDispositions?: Record<string, SharedKpiHistoricalDisposition>;
  /** Explicit unit label standardization (e.g. K-005) without guessing numeric conversion. */
  unitStandardizationDecisions?: Record<string, UnitStandardizationDecision>;
  /** Explicit task assignee UIDs (must exist in workspace members — never guessed from role text). */
  taskAssigneeOverrides?: Record<string, TaskAssigneeDecision>;
  /** Explicit ID-based member unit assignments (non-empty valid orgUnit IDs). */
  memberUnitAssignments?: Record<string, MemberUnitAssignmentDecision>;
}

export interface MigrationOperation {
  action:
    | 'preserve_id_and_enrich_goal'
    | 'pad_kpi_series_null'
    | 'split_kpi_series_empty_start'
    | 'archive_shared_kpi_provenance'
    | 'standardize_kpi_unit_no_conversion'
    | 'assign_safety_cross_unit'
    | 'assign_task_identity'
    | 'assign_member_units'
    | 'keep_legacy_approval_readonly'
    | 'skip_unresolved';
  collection: string;
  recordId: string;
  detail: string;
}

export interface DryRunMigrationPlan {
  version: 'fas9-dryrun-v1';
  dryRun: true;
  idempotencyKey: string;
  sourceChecksum: string;
  unitsChecksum: string;
  decisionsChecksum: string;
  planIntegrityHash: string;
  createdAt: string;
  report: SharedWorkspaceDiscrepancyReport;
  backupSnapshot: LegacyWorkspaceSnapshot;
  unitsSnapshot: OrgUnit[];
  operations: MigrationOperation[];
  unresolvedBlockers: WorkspaceDiscrepancy[];
  canApply: boolean;
  blockReason?:
    | 'already_migrated'
    | 'unresolved_manual_decisions'
    | 'invalid_decisions'
    | 'post_migration_integrity_failed';
  decisionsApplied: ExplicitMigrationDecisions;
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : `__NON_FINITE_${String(value)}__`;
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : canonicalizeValue(item)));
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      if (obj[key] !== undefined) {
        sorted[key] = canonicalizeValue(obj[key]);
      }
    }
    return sorted;
  }
  return String(value);
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

/**
 * Deterministic 128-bit (32-hex) 4-lane mixed digest over full canonical JSON.
 * Browser- and Node-safe with zero external crypto dependencies.
 */
function strongStableHash(input: string): string {
  const seeds = [0x811c9dc5, 0x9e3779b1, 0x85ebca77, 0xc2b2ae3d];
  const primes = [0x01000193, 0x27d4eb2f, 0x165667b1, 0x01000193];
  const lanes = [...seeds];
  const len = input.length;
  for (let i = 0; i < len; i++) {
    const c = input.charCodeAt(i);
    lanes[0] = Math.imul(lanes[0] ^ c, primes[0]);
    lanes[1] = Math.imul(lanes[1] ^ (c + (i & 0xff)), primes[1]);
    lanes[2] = Math.imul(lanes[2] ^ ((c << 3) ^ (i & 0x7fff)), primes[2]);
    lanes[3] = Math.imul(lanes[3] ^ (c ^ ((i * 31) & 0xffff)), primes[3]);
  }
  for (let l = 0; l < 4; l++) {
    let h = lanes[l] ^ len;
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    lanes[l] = h >>> 0;
  }
  return lanes.map((v) => v.toString(16).padStart(8, '0')).join('');
}

/**
 * Computes a complete canonical checksum binding EVERY field of EVERY collection
 * in the snapshot AND the full orgUnits hierarchy.
 */
function computeSnapshotChecksum(snapshot: LegacyWorkspaceSnapshot, units: OrgUnit[] = []): string {
  return strongStableHash(canonicalJson({ snapshot, units }));
}

function computeUnitsChecksum(units: OrgUnit[]): string {
  return strongStableHash(canonicalJson(units));
}

function computeDecisionsChecksum(decisions: ExplicitMigrationDecisions): string {
  return strongStableHash(canonicalJson(decisions));
}

function computePlanIntegrityHash(parts: {
  version: string;
  idempotencyKey: string;
  sourceChecksum: string;
  unitsChecksum: string;
  decisionsChecksum: string;
  canApply: boolean;
  blockReason?: string;
  unresolvedBlockerIds: string[];
  operations: MigrationOperation[];
}): string {
  return strongStableHash(canonicalJson(parts));
}

function isSnapshotAlreadyMigrated(snapshot: LegacyWorkspaceSnapshot): boolean {
  const m = snapshot.migrationMeta;
  return Boolean(m && (m.idempotencyKey || m.appliedAt || m.version));
}

function makeDecisionBlocker(
  id: string,
  collection: string,
  recordId: string,
  summary: string,
  relatedIds: string[] = []
): WorkspaceDiscrepancy {
  return {
    id,
    category: 'invalid_migration_decision',
    severity: 'critical',
    collection,
    recordId,
    relatedIds,
    summary,
    requiresManualDecision: true,
  };
}

function isValidStrictUnitStandardization(
  kpiId: string,
  std: UnitStandardizationDecision | undefined,
  snapshot: LegacyWorkspaceSnapshot
): { valid: boolean; reason?: string } {
  if (!std) return { valid: false, reason: 'Saknar standardiseringsbeslut.' };
  const kpi = (snapshot.kpis || []).find((k) => k.id === kpiId);
  if (!kpi) return { valid: false, reason: `KPI ${kpiId} finns inte i källunderlaget.` };
  if (std.confirmedNoNumericConversion !== true) {
    return { valid: false, reason: `KPI ${kpiId} kräver uttrycklig bekräftelse confirmedNoNumericConversion=true.` };
  }
  if (!std.provenanceNote || !std.provenanceNote.trim()) {
    return { valid: false, reason: `KPI ${kpiId} saknar proveniensnotering för enhetsstandardisering.` };
  }
  const targetToken = normalizeUnitToken(std.standardizedUnit);
  if (!targetToken) {
    return { valid: false, reason: `KPI ${kpiId} saknar standardiserad enhetsetikett.` };
  }
  const linkedGoals = (snapshot.goals || []).filter((g) => g.kpi === kpiId);
  const variantGoals = linkedGoals.filter((g) => isUnitLabelVariance(kpi.unit, g.unit || ''));
  if (variantGoals.length === 0) {
    return {
      valid: false,
      reason: `KPI ${kpiId} (${kpi.unit}) har ingen kompatibel enhetsetikett-avvikelse att standardisera — godtyckligt enhetsbyte blockeras.`,
    };
  }
  const allowedUnitTokens = new Set<string>([
    normalizeUnitToken(kpi.unit),
    ...variantGoals.map((g) => normalizeUnitToken(g.unit || '')),
  ]);
  if (!allowedUnitTokens.has(targetToken)) {
    return {
      valid: false,
      reason: `Standardiserad enhet "${std.standardizedUnit}" för ${kpiId} matchar inte en verifierad kompatibel etikett (${[...allowedUnitTokens].join(' / ')}).`,
    };
  }
  return { valid: true };
}

function resolveExpectedGoalUnitId(
  goalId: string,
  decisions: ExplicitMigrationDecisions,
  auditByGoal: Map<string, { resolvedUnitId: string | null }>,
  snapshot: LegacyWorkspaceSnapshot
): string | null {
  const ov = decisions.unitOverrides?.[`goals:${goalId}`];
  if (ov !== undefined) return ov;
  const g = (snapshot.goals || []).find((x) => x.id === goalId);
  if (g?.unitId) return g.unitId;
  return auditByGoal.get(goalId)?.resolvedUnitId ?? null;
}

function resolveExpectedTaskUnitId(
  taskId: string,
  snapshot: LegacyWorkspaceSnapshot,
  decisions: ExplicitMigrationDecisions,
  auditByGoal: Map<string, { resolvedUnitId: string | null }>,
  auditByTask: Map<string, { resolvedUnitId: string | null }>
): string | null {
  const task = (snapshot.tasks || []).find((t) => t.id === taskId);
  if (!task) return null;
  const proj = (snapshot.projects || []).find((p) => p.id === task.project);
  const init = proj ? (snapshot.initiatives || []).find((i) => i.id === proj.initiative) : undefined;
  if (init?.goal) {
    const goalUnit = resolveExpectedGoalUnitId(init.goal, decisions, auditByGoal, snapshot);
    if (goalUnit) return goalUnit;
  }
  if (task.unitId) return task.unitId;
  return auditByTask.get(taskId)?.resolvedUnitId ?? null;
}

function getEffectiveMemberAssignedUnits(
  uid: string,
  snapshot: LegacyWorkspaceSnapshot,
  decisions: ExplicitMigrationDecisions
): string[] {
  const md = decisions.memberUnitAssignments?.[uid];
  if (md) return Array.isArray(md.assignedUnitIds) ? md.assignedUnitIds : [];
  const member = (snapshot.members || []).find((m) => m.uid === uid);
  return Array.isArray(member?.assignedUnitIds) ? member.assignedUnitIds : [];
}

function memberCoversUnit(
  role: NonNullable<LegacyWorkspaceSnapshot['members']>[number]['safeqmsRole'],
  assignedUnitIds: string[],
  targetUnitId: string,
  orgIndex: OrgHierarchyIndex
): boolean {
  if (assignedUnitIds.length === 0) return false;
  if (!assignedUnitIds.every((u) => orgIndex.byId.has(u))) return false;
  if (!orgIndex.byId.has(targetUnitId)) return false;
  if (isOrgWideRole(role)) return true;
  if (assignedUnitIds.includes(targetUnitId)) return true;
  return assignedUnitIds.some((au) => getUnitDescendants(orgIndex, au).some((d) => d.id === targetUnitId));
}

function resolveAuthorizedKpiAccess(
  snapshot: LegacyWorkspaceSnapshot,
  decisions: ExplicitMigrationDecisions,
  orgIndex: OrgHierarchyIndex,
  unitId: string | undefined,
  preferredOwnerUid?: string
): { ownerUid: string; memberUids: string[] } {
  if (!unitId || !orgIndex.byId.has(unitId)) {
    return { ownerUid: '', memberUids: [] };
  }
  const members = snapshot.members || [];
  if (members.length === 0) {
    return { ownerUid: '', memberUids: [] };
  }
  const authorizedMemberUids: string[] = [];
  const authorizedOwnerUids: string[] = [];
  for (const m of members) {
    const assigned = getEffectiveMemberAssignedUnits(m.uid, snapshot, decisions);
    if (memberCoversUnit(m.safeqmsRole, assigned, unitId, orgIndex)) {
      authorizedMemberUids.push(m.uid);
      if (m.safeqmsRole !== 'Auditor' && m.safeqmsRole !== 'Basic user') {
        authorizedOwnerUids.push(m.uid);
      }
    }
  }
  const uniqueMembers = [...new Set(authorizedMemberUids)].sort();
  const ownerUid =
    preferredOwnerUid && authorizedOwnerUids.includes(preferredOwnerUid)
      ? preferredOwnerUid
      : authorizedOwnerUids[0] || '';
  return { ownerUid, memberUids: uniqueMembers };
}

/**
 * Exhaustive fail-closed validation of EVERY explicit decision entry — including decisions targeting
 * normally unambiguous records, global ID uniqueness, shared definition compatibility, monthlyTargets,
 * split units, K-005 standardization semantics, real ancestors, and task assignee unit/role boundaries.
 */
function validateExplicitMigrationDecisions(
  snapshot: LegacyWorkspaceSnapshot,
  units: OrgUnit[],
  decisions: ExplicitMigrationDecisions,
  report: SharedWorkspaceDiscrepancyReport
): WorkspaceDiscrepancy[] {
  const errors: WorkspaceDiscrepancy[] = [];
  const orgIndex = buildOrgHierarchyIndex(units);
  const validUnitIds = new Set(units.map((u) => u.id));
  const membersByUid = new Map((snapshot.members || []).map((m) => [m.uid, m]));
  const goalsById = new Map((snapshot.goals || []).map((g) => [g.id, g]));
  const kpisById = new Map((snapshot.kpis || []).map((k) => [k.id, k]));
  const tasksById = new Map((snapshot.tasks || []).map((t) => [t.id, t]));
  const auditByGoal = new Map(
    report.mappingAudit.results.filter((r) => r.collection === 'goals').map((r) => [r.recordId, r])
  );
  const auditByTask = new Map(
    report.mappingAudit.results.filter((r) => r.collection === 'tasks').map((r) => [r.recordId, r])
  );

  // 0. Validate orgUnits tree integrity (unique IDs, valid parentIds, acyclic)
  const seenUnitIds = new Set<string>();
  for (const u of units) {
    if (!u.id || !u.id.trim()) {
      errors.push(makeDecisionBlocker('inv-unit-empty', 'orgUnits', u.id || 'empty', 'Ogiltig orgUnit utan ID.'));
      continue;
    }
    if (seenUnitIds.has(u.id)) {
      errors.push(makeDecisionBlocker(`inv-unit-dup-${u.id}`, 'orgUnits', u.id, `Dubblett av orgUnit-ID "${u.id}".`));
    }
    seenUnitIds.add(u.id);
    if (u.parentId !== null && !validUnitIds.has(u.parentId)) {
      errors.push(
        makeDecisionBlocker(
          `inv-unit-parent-${u.id}`,
          'orgUnits',
          u.id,
          `OrgUnit "${u.id}" pekar på okänd förälder "${u.parentId}".`
        )
      );
    } else if (u.parentId !== null) {
      // Cycle guard in orgUnits hierarchy
      const visited = new Set<string>([u.id]);
      let curr: string | null = u.parentId;
      while (curr) {
        if (visited.has(curr)) {
          errors.push(
            makeDecisionBlocker(`inv-unit-cycle-${u.id}`, 'orgUnits', u.id, `Cykel upptäckt i orgUnits för "${u.id}".`)
          );
          break;
        }
        visited.add(curr);
        curr = orgIndex.byId.get(curr)?.parentId ?? null;
      }
    }
  }

  // 1. Validate unitStandardizationDecisions (only valid compatible label variants, never arbitrary unit changes)
  const validStandardizations = new Map<string, UnitStandardizationDecision>();
  for (const [kpiId, std] of Object.entries(decisions.unitStandardizationDecisions || {})) {
    const check = isValidStrictUnitStandardization(kpiId, std, snapshot);
    if (!check.valid) {
      errors.push(
        makeDecisionBlocker(
          `inv-unit-std-${kpiId}`,
          'kpis',
          kpiId,
          check.reason || `Ogiltig enhetsstandardisering för ${kpiId}.`
        )
      );
    } else {
      validStandardizations.set(kpiId, std);
    }
  }

  // 2. Validate unitOverrides (valid collection + existing record + valid unit + structural branch/kind match)
  const collectionRecordMaps: Record<string, Set<string>> = {
    plans: new Set((snapshot.plans || []).map((x) => x.id)),
    goals: new Set((snapshot.goals || []).map((x) => x.id)),
    kpis: new Set((snapshot.kpis || []).map((x) => x.id)),
    initiatives: new Set((snapshot.initiatives || []).map((x) => x.id)),
    projects: new Set((snapshot.projects || []).map((x) => x.id)),
    tasks: new Set((snapshot.tasks || []).map((x) => x.id)),
    pulseCards: new Set((snapshot.pulseCards || []).map((x) => x.id)),
    safetyCross: new Set((snapshot.safetyCross || []).map((x) => x.id)),
    blockers: new Set((snapshot.blockers || []).map((x) => x.id)),
    reviews: new Set((snapshot.reviews || []).map((x) => x.id)),
    catchballs: new Set((snapshot.catchballs || []).map((x) => x.id)),
  };

  for (const [key, unitId] of Object.entries(decisions.unitOverrides || {})) {
    const sepIdx = key.indexOf(':');
    const col = sepIdx > 0 ? key.slice(0, sepIdx) : '';
    const recId = sepIdx > 0 ? key.slice(sepIdx + 1) : '';
    if (!col || !recId || !collectionRecordMaps[col]) {
      errors.push(
        makeDecisionBlocker(`inv-unitov-key-${key}`, 'unitOverrides', key, `Ogiltig unitOverride-nyckel "${key}".`)
      );
      continue;
    }
    if (!collectionRecordMaps[col].has(recId)) {
      errors.push(
        makeDecisionBlocker(
          `inv-unitov-missing-${col}-${recId}`,
          col,
          recId,
          `unitOverride refererar till icke-existerande post ${col}:${recId}.`
        )
      );
      continue;
    }
    const targetUnit = orgIndex.byId.get(unitId);
    if (!targetUnit) {
      errors.push(
        makeDecisionBlocker(
          `inv-unitov-unit-${col}-${recId}`,
          col,
          recId,
          `unitOverride för ${col}:${recId} anger ogiltigt unitId "${unitId}".`
        )
      );
      continue;
    }

    if (col === 'goals') {
      const g = goalsById.get(recId)!;
      const expectedKind =
        g.level === 'Organization'
          ? 'organization'
          : g.level.startsWith('Site:')
            ? 'site'
            : g.level.startsWith('Department:')
              ? 'department'
              : null;
      if (expectedKind && targetUnit.kind !== expectedKind) {
        errors.push(
          makeDecisionBlocker(
            `inv-unitov-goalkind-${recId}`,
            'goals',
            recId,
            `Mål ${recId} ("${g.level}") kan inte tilldelas enhet ${unitId} av typ "${targetUnit.kind}".`
          )
        );
      }
      if (targetUnit.legacyScopeKey && targetUnit.legacyScopeKey !== g.level) {
        errors.push(
          makeDecisionBlocker(
            `inv-unitov-goalscope-${recId}`,
            'goals',
            recId,
            `Mål ${recId} ("${g.level}") matchar inte enhetens scope "${targetUnit.legacyScopeKey}" (${unitId}).`
          )
        );
      }
      if (g.parent) {
        const parentUnitId = resolveExpectedGoalUnitId(g.parent, decisions, auditByGoal, snapshot);
        if (parentUnitId && orgIndex.byId.has(parentUnitId)) {
          const parentDescendants = new Set(getUnitDescendants(orgIndex, parentUnitId).map((d) => d.id));
          if (!parentDescendants.has(unitId) && unitId !== parentUnitId) {
            errors.push(
              makeDecisionBlocker(
                `inv-unitov-goalbranch-${recId}`,
                'goals',
                recId,
                `Mål ${recId} (förälder ${g.parent} i ${parentUnitId}) kan inte tilldelas enhet ${unitId} i annan gren/anläggning.`
              )
            );
          }
        }
      }
    }

    if (col === 'initiatives') {
      const init = (snapshot.initiatives || []).find((x) => x.id === recId);
      const goalUnit = init?.goal ? resolveExpectedGoalUnitId(init.goal, decisions, auditByGoal, snapshot) : null;
      if (goalUnit && unitId !== goalUnit) {
        errors.push(
          makeDecisionBlocker(
            `inv-unitov-initbranch-${recId}`,
            'initiatives',
            recId,
            `Initiativ ${recId} (mål ${init?.goal} i ${goalUnit}) kan inte flyttas till enhet ${unitId}.`
          )
        );
      }
    }

    if (col === 'projects') {
      const proj = (snapshot.projects || []).find((x) => x.id === recId);
      const init = proj ? (snapshot.initiatives || []).find((x) => x.id === proj.initiative) : undefined;
      const goalUnit = init?.goal ? resolveExpectedGoalUnitId(init.goal, decisions, auditByGoal, snapshot) : null;
      if (goalUnit && unitId !== goalUnit) {
        errors.push(
          makeDecisionBlocker(
            `inv-unitov-projbranch-${recId}`,
            'projects',
            recId,
            `Projekt ${recId} (enhet ${goalUnit}) kan inte flyttas till enhet ${unitId}.`
          )
        );
      }
    }

    if (col === 'tasks') {
      const expectedTaskUnit = resolveExpectedTaskUnitId(recId, snapshot, decisions, auditByGoal, auditByTask);
      if (expectedTaskUnit && unitId !== expectedTaskUnit) {
        errors.push(
          makeDecisionBlocker(
            `inv-unitov-taskbranch-${recId}`,
            'tasks',
            recId,
            `Uppgift ${recId} (enhet ${expectedTaskUnit}) kan inte flyttas till enhet ${unitId}.`
          )
        );
      }
    }

    if (col === 'safetyCross') {
      const sc = (snapshot.safetyCross || []).find((x) => x.id === recId)!;
      const expectedKind =
        sc.scope === 'Organization'
          ? 'organization'
          : sc.scope.startsWith('Site:')
            ? 'site'
            : sc.scope.startsWith('Department:')
              ? 'department'
              : null;
      if (expectedKind && targetUnit.kind !== expectedKind) {
        errors.push(
          makeDecisionBlocker(
            `inv-unitov-sckind-${recId}`,
            'safetyCross',
            recId,
            `Safety Cross ${recId} ("${sc.scope}") kan inte tilldelas enhet ${unitId} av typ "${targetUnit.kind}".`
          )
        );
      }
      if (targetUnit.legacyScopeKey && targetUnit.legacyScopeKey !== sc.scope) {
        errors.push(
          makeDecisionBlocker(
            `inv-unitov-scscope-${recId}`,
            'safetyCross',
            recId,
            `Safety Cross ${recId} ("${sc.scope}") matchar inte avdelningsscope "${targetUnit.legacyScopeKey}" (${unitId}).`
          )
        );
      }
    }
  }

  // 3. Validate goalHorizonOverrides (existing goal, valid 4-digit years, no silent strategic downgrade)
  for (const [goalId, ov] of Object.entries(decisions.goalHorizonOverrides || {})) {
    const g = goalsById.get(goalId);
    if (!g) {
      errors.push(
        makeDecisionBlocker(
          `inv-horizon-missing-${goalId}`,
          'goals',
          goalId,
          `goalHorizonOverride anger okänt mål-ID "${goalId}".`
        )
      );
      continue;
    }
    if (ov.horizon !== 'strategic' && ov.horizon !== 'annual') {
      errors.push(
        makeDecisionBlocker(
          `inv-horizon-kind-${goalId}`,
          'goals',
          goalId,
          `Ogiltig horisont "${String(ov.horizon)}" för mål ${goalId}.`
        )
      );
      continue;
    }
    if (!/^\d{4}$/.test(ov.year || '')) {
      errors.push(
        makeDecisionBlocker(
          `inv-horizon-year-${goalId}`,
          'goals',
          goalId,
          `Ogiltigt startår "${ov.year}" för mål ${goalId}.`
        )
      );
      continue;
    }
    const rawParsed = parseLegacyGoalHorizon(g.year);
    if (rawParsed.horizonSource === 'parsed_range') {
      if (ov.horizon !== 'strategic' || ov.year !== rawParsed.year || ov.endYear !== rawParsed.endYear) {
        errors.push(
          makeDecisionBlocker(
            `inv-horizon-range-${goalId}`,
            'goals',
            goalId,
            `Flerårigt mål ${goalId} ("${g.year}") måste behålla strategic ${rawParsed.year}–${rawParsed.endYear} (får inte nedgraderas eller ändras).`
          )
        );
      }
    } else if (ov.horizon === 'strategic') {
      if (!ov.endYear || !/^\d{4}$/.test(ov.endYear) || Number(ov.endYear) <= Number(ov.year)) {
        errors.push(
          makeDecisionBlocker(
            `inv-horizon-endyear-${goalId}`,
            'goals',
            goalId,
            `Strategiskt mål ${goalId} kräver giltigt endYear > year.`
          )
        );
      }
    } else {
      if (ov.endYear) {
        errors.push(
          makeDecisionBlocker(
            `inv-horizon-annual-end-${goalId}`,
            'goals',
            goalId,
            `Årsmål ${goalId} får inte ha endYear (${ov.endYear}).`
          )
        );
      }
      if (rawParsed.year && ov.year !== rawParsed.year) {
        errors.push(
          makeDecisionBlocker(
            `inv-horizon-annual-year-${goalId}`,
            'goals',
            goalId,
            `Årsmål ${goalId} får inte tyst byta planår från ${rawParsed.year} till ${ov.year}.`
          )
        );
      }
    }
  }

  // 4. Validate sharedKpiHistoricalDispositions
  const retainedGoalByKpi = new Map<string, string>();
  const archivedKpiIds = new Set<string>();
  for (const [kpiId, histDisp] of Object.entries(decisions.sharedKpiHistoricalDispositions || {})) {
    const kpi = kpisById.get(kpiId);
    if (!kpi) {
      errors.push(
        makeDecisionBlocker(
          `inv-hist-missing-${kpiId}`,
          'kpis',
          kpiId,
          `sharedKpiHistoricalDisposition anger okänt KPI-ID "${kpiId}".`
        )
      );
      continue;
    }
    const linkedGoals = (snapshot.goals || []).filter((g) => g.kpi === kpiId);
    if (linkedGoals.length < 2) {
      errors.push(
        makeDecisionBlocker(
          `inv-hist-notshared-${kpiId}`,
          'kpis',
          kpiId,
          `KPI ${kpiId} delas inte av flera mål — historisk delningsdisposition är ogiltig.`
        )
      );
      continue;
    }
    if (!histDisp || !histDisp.provenanceNote || !histDisp.provenanceNote.trim()) {
      errors.push(
        makeDecisionBlocker(
          `inv-hist-note-${kpiId}`,
          'kpis',
          kpiId,
          `Historisk disposition för delad KPI ${kpiId} saknar proveniensnotering.`
        )
      );
      continue;
    }
    if (histDisp.action === 'retain_series_for_matching_unit_goal') {
      const retainedGoal = linkedGoals.find((g) => g.id === histDisp.retainedGoalId);
      if (!retainedGoal) {
        errors.push(
          makeDecisionBlocker(
            `inv-hist-retain-goal-${kpiId}`,
            'kpis',
            kpiId,
            `retainedGoalId "${histDisp.retainedGoalId}" är inte kopplat till KPI ${kpiId}.`
          )
        );
        continue;
      }
      if (isStrictUnitMismatch(kpi.unit, retainedGoal.unit || '')) {
        errors.push(
          makeDecisionBlocker(
            `inv-hist-retain-unit-${kpiId}`,
            'kpis',
            kpiId,
            `Mål ${retainedGoal.id} (${retainedGoal.unit}) har oförenlig enhet med ${kpiId} (${kpi.unit}) och kan inte behålla serien.`
          )
        );
        continue;
      }
      if (decisions.kpiSplitDecisions?.[retainedGoal.id]) {
        errors.push(
          makeDecisionBlocker(
            `inv-hist-retain-conflict-${kpiId}-${retainedGoal.id}`,
            'kpis',
            kpiId,
            `Motstridigt beslut: mål ${retainedGoal.id} både behåller ${kpiId} och har kpiSplitDecision.`
          )
        );
      }
      retainedGoalByKpi.set(kpiId, retainedGoal.id);
    } else if (histDisp.action === 'preserve_shared_archive_unknown_split') {
      archivedKpiIds.add(kpiId);
    } else {
      errors.push(
        makeDecisionBlocker(
          `inv-hist-action-${kpiId}`,
          'kpis',
          kpiId,
          `Ogiltig historisk disposition för KPI ${kpiId}.`
        )
      );
    }
  }

  // 5. Validate EVERY kpiSplitDecisions entry (global uniqueness, legacy collisions, shared definition compatibility, unit, direction, tolerance, monthlyTargets, same-unit conflicts)
  const allLegacyKpiIds = new Set<string>([
    ...(snapshot.kpis || []).map((k) => k.id),
    ...(snapshot.archivedSharedKpiSeries || []).map((a) => a.sourceKpiId),
  ]);
  const survivingLegacyDefIds = new Set<string>(
    (snapshot.kpis || [])
      .filter((k) => !archivedKpiIds.has(k.id))
      .map((k) => k.kpiDefinitionId || `kdef_${k.id.toLowerCase().replace(/[^a-z0-9]/g, '_')}`)
  );

  const usedSeriesIds = new Map<string, string>(); // seriesId -> goalId
  const defSpecs = new Map<
    string,
    {
      goalId: string;
      sourceKpiId: string;
      unitToken: string;
      direction: KpiMetric['direction'];
      tolerance: number;
    }
  >();
  const sourceUnitPeriodClaims = new Map<string, string>(); // `${sourceKpiId}::${unitId}::${periodLabel}` -> goalId

  for (const [goalId, split] of Object.entries(decisions.kpiSplitDecisions || {})) {
    const g = goalsById.get(goalId);
    if (!g) {
      errors.push(
        makeDecisionBlocker(
          `inv-split-missing-goal-${goalId}`,
          'goals',
          goalId,
          `kpiSplitDecision anger okänt mål-ID "${goalId}".`
        )
      );
      continue;
    }
    const sourceKpi = g.kpi ? kpisById.get(g.kpi) : undefined;
    if (!sourceKpi) {
      errors.push(
        makeDecisionBlocker(
          `inv-split-missing-kpi-${goalId}`,
          'goals',
          goalId,
          `Mål ${goalId} saknar giltig käll-KPI för uppdelning.`
        )
      );
      continue;
    }

    const linkedGoals = (snapshot.goals || []).filter((x) => x.kpi === sourceKpi.id);
    const strictMismatch = isStrictUnitMismatch(sourceKpi.unit, g.unit || '');
    const isSharedKpi = linkedGoals.length > 1;
    if (!isSharedKpi && !strictMismatch) {
      errors.push(
        makeDecisionBlocker(
          `inv-split-unnecessary-${goalId}`,
          'kpis',
          sourceKpi.id,
          `KPI ${sourceKpi.id} för mål ${goalId} är redan entydig (ej delad och ingen enhetskonflikt) — ogiltig uppdelning blockeras.`,
          [goalId]
        )
      );
    }

    const newSeriesId = (split.newSeriesId || '').trim();
    const newDefinitionId = (split.newDefinitionId || '').trim();
    if (!newSeriesId || !newDefinitionId || newSeriesId !== split.newSeriesId || newDefinitionId !== split.newDefinitionId) {
      errors.push(
        makeDecisionBlocker(
          `inv-split-ids-${goalId}`,
          'kpis',
          sourceKpi.id,
          `kpiSplitDecision för ${goalId} saknar giltiga trimmade newSeriesId/newDefinitionId.`,
          [goalId]
        )
      );
      continue;
    }
    if (newSeriesId === newDefinitionId) {
      errors.push(
        makeDecisionBlocker(
          `inv-split-same-def-ser-${goalId}`,
          'kpis',
          newSeriesId,
          `newSeriesId och newDefinitionId får inte vara identiska ("${newSeriesId}") för ${goalId}.`,
          [goalId]
        )
      );
    }

    // Global uniqueness & legacy KPI ID collision guard (both surviving AND archived)
    if (allLegacyKpiIds.has(newSeriesId)) {
      errors.push(
        makeDecisionBlocker(
          `inv-split-legacy-collide-${goalId}-${newSeriesId}`,
          'kpis',
          newSeriesId,
          `newSeriesId "${newSeriesId}" för ${goalId} kolliderar med befintligt/arkiverat legacy KPI-ID.`,
          [goalId]
        )
      );
    }
    if (usedSeriesIds.has(newSeriesId)) {
      errors.push(
        makeDecisionBlocker(
          `inv-split-dup-series-${goalId}-${newSeriesId}`,
          'kpis',
          newSeriesId,
          `Dubblett av newSeriesId "${newSeriesId}" mellan mål ${usedSeriesIds.get(newSeriesId)} och ${goalId}.`,
          [usedSeriesIds.get(newSeriesId)!, goalId]
        )
      );
    } else {
      usedSeriesIds.set(newSeriesId, goalId);
    }

    if (allLegacyKpiIds.has(newDefinitionId) || survivingLegacyDefIds.has(newDefinitionId)) {
      errors.push(
        makeDecisionBlocker(
          `inv-split-def-collide-${goalId}-${newDefinitionId}`,
          'kpis',
          newDefinitionId,
          `newDefinitionId "${newDefinitionId}" för ${goalId} kolliderar med befintlig/kvarvarande KPI-definition.`,
          [goalId]
        )
      );
    }

    // Resolved goal unitId & horizon
    const goalUnitId = resolveExpectedGoalUnitId(goalId, decisions, auditByGoal, snapshot);
    if (!goalUnitId || !orgIndex.byId.has(goalUnitId)) {
      errors.push(
        makeDecisionBlocker(
          `inv-split-unitid-${goalId}`,
          'goals',
          goalId,
          `Mål ${goalId} saknar giltigt enhets-ID för KPI-uppdelning.`
        )
      );
    }

    const hOv = decisions.goalHorizonOverrides?.[goalId];
    const parsed = parseLegacyGoalHorizon(g.year, hOv?.horizon ?? g.horizon, hOv?.endYear ?? g.endYear);
    const periodLabel =
      parsed.horizon === 'strategic' && parsed.endYear
        ? `${hOv?.year ?? parsed.year}–${parsed.endYear}`
        : hOv?.year ?? parsed.year;

    // Same-unit, same-period duplicate split guard on the same source KPI
    if (goalUnitId && !strictMismatch) {
      const claimKey = `${sourceKpi.id}::${goalUnitId}::${periodLabel}`;
      if (sourceUnitPeriodClaims.has(claimKey)) {
        errors.push(
          makeDecisionBlocker(
            `inv-split-sameunit-${goalId}`,
            'kpis',
            sourceKpi.id,
            `Samma enhet (${goalUnitId}) och period (${periodLabel}) kan inte få flera separata splits från samma KPI ${sourceKpi.id} (${sourceUnitPeriodClaims.get(claimKey)} och ${goalId}).`,
            [sourceUnitPeriodClaims.get(claimKey)!, goalId]
          )
        );
      } else {
        sourceUnitPeriodClaims.set(claimKey, goalId);
      }
      const retainedGid = retainedGoalByKpi.get(sourceKpi.id);
      if (retainedGid && retainedGid !== goalId) {
        const retainedUnitId = resolveExpectedGoalUnitId(retainedGid, decisions, auditByGoal, snapshot);
        const retainedGoal = goalsById.get(retainedGid);
        const retainedHOv = decisions.goalHorizonOverrides?.[retainedGid];
        const retainedParsed = retainedGoal
          ? parseLegacyGoalHorizon(retainedGoal.year, retainedHOv?.horizon ?? retainedGoal.horizon, retainedHOv?.endYear ?? retainedGoal.endYear)
          : null;
        const retainedPeriod = retainedParsed
          ? retainedParsed.horizon === 'strategic' && retainedParsed.endYear
            ? `${retainedHOv?.year ?? retainedParsed.year}–${retainedParsed.endYear}`
            : retainedHOv?.year ?? retainedParsed.year
          : '';
        if (retainedUnitId === goalUnitId && retainedPeriod === periodLabel) {
          errors.push(
            makeDecisionBlocker(
              `inv-split-sameunit-retained-${goalId}`,
              'kpis',
              sourceKpi.id,
              `Mål ${goalId} delar samma enhet (${goalUnitId}) och period (${periodLabel}) som behållet mål ${retainedGid} på ${sourceKpi.id}.`,
              [retainedGid, goalId]
            )
          );
        }
      }
    }

    // Strict unit validation on EVERY split decision
    const splitUnitToken = normalizeUnitToken(split.unit);
    const goalUnitToken = normalizeUnitToken(g.unit || '');
    const kpiUnitToken = normalizeUnitToken(sourceKpi.unit);
    const validStd = validStandardizations.get(sourceKpi.id);

    if (!splitUnitToken) {
      errors.push(
        makeDecisionBlocker(
          `inv-split-unit-empty-${goalId}`,
          'kpis',
          newSeriesId,
          `kpiSplitDecision för ${goalId} saknar enhet.`,
          [goalId]
        )
      );
    } else if (validStd) {
      if (splitUnitToken !== normalizeUnitToken(validStd.standardizedUnit)) {
        errors.push(
          makeDecisionBlocker(
            `inv-split-unit-std-${goalId}`,
            'kpis',
            newSeriesId,
            `Enhet "${split.unit}" för ${goalId} matchar inte bekräftad standardiserad enhet "${validStd.standardizedUnit}" för ${sourceKpi.id}.`,
            [goalId]
          )
        );
      }
    } else if (strictMismatch) {
      if (splitUnitToken !== goalUnitToken) {
        errors.push(
          makeDecisionBlocker(
            `inv-split-unit-mismatch-${goalId}`,
            'kpis',
            newSeriesId,
            `Utbruten KPI för ${goalId} måste använda målets godkända enhet "${g.unit}", inte "${split.unit}".`,
            [goalId]
          )
        );
      }
    } else {
      if (splitUnitToken !== goalUnitToken || splitUnitToken !== kpiUnitToken) {
        errors.push(
          makeDecisionBlocker(
            `inv-split-unit-drift-${goalId}`,
            'kpis',
            newSeriesId,
            `Enhet "${split.unit}" för ${goalId} avviker från källmålets/KPI:ns godkända enhet "${g.unit || sourceKpi.unit}".`,
            [goalId]
          )
        );
      }
    }

    // Direction & tolerance preservation
    const resolvedDir = split.direction ?? sourceKpi.direction;
    const resolvedTol = split.tolerance ?? sourceKpi.tolerance;
    if (resolvedDir !== 'higher' && resolvedDir !== 'lower' && resolvedDir !== 'range') {
      errors.push(
        makeDecisionBlocker(
          `inv-split-dir-${goalId}`,
          'kpis',
          newSeriesId,
          `Ogiltig riktning "${String(resolvedDir)}" för ${goalId}.`,
          [goalId]
        )
      );
    }
    if (typeof resolvedTol !== 'number' || !Number.isFinite(resolvedTol) || resolvedTol < 0) {
      errors.push(
        makeDecisionBlocker(
          `inv-split-tol-${goalId}`,
          'kpis',
          newSeriesId,
          `Ogiltig tolerans för ${goalId}.`,
          [goalId]
        )
      );
    }
    if (!strictMismatch) {
      if (resolvedDir !== sourceKpi.direction) {
        errors.push(
          makeDecisionBlocker(
            `inv-split-dir-mutated-${goalId}`,
            'kpis',
            newSeriesId,
            `Riktning för ${goalId} (${resolvedDir}) får inte ändras från käll-KPI ${sourceKpi.id} (${sourceKpi.direction}).`,
            [goalId]
          )
        );
      }
      if (resolvedTol !== sourceKpi.tolerance) {
        errors.push(
          makeDecisionBlocker(
            `inv-split-tol-mutated-${goalId}`,
            'kpis',
            newSeriesId,
            `Tolerans för ${goalId} (${resolvedTol}) får inte ändras från käll-KPI ${sourceKpi.id} (${sourceKpi.tolerance}).`,
            [goalId]
          )
        );
      }
    }

    // Shared definition compatibility across goals
    const existingDef = defSpecs.get(newDefinitionId);
    if (existingDef) {
      if (
        existingDef.sourceKpiId !== sourceKpi.id ||
        existingDef.unitToken !== splitUnitToken ||
        existingDef.direction !== resolvedDir ||
        existingDef.tolerance !== resolvedTol
      ) {
        errors.push(
          makeDecisionBlocker(
            `inv-split-def-incompat-${goalId}-${newDefinitionId}`,
            'kpis',
            newDefinitionId,
            `Delad definition "${newDefinitionId}" är oförenlig mellan ${existingDef.goalId} (${existingDef.sourceKpiId}/${existingDef.unitToken}/${existingDef.direction}) och ${goalId} (${sourceKpi.id}/${splitUnitToken}/${resolvedDir}).`,
            [existingDef.goalId, goalId]
          )
        );
      }
    } else {
      defSpecs.set(newDefinitionId, {
        goalId,
        sourceKpiId: sourceKpi.id,
        unitToken: splitUnitToken,
        direction: resolvedDir,
        tolerance: resolvedTol,
      });
    }

    // Strict monthlyTargets validation (length 12, number|null only, strategic forbids numeric plan, annual Dec === approved goal target)
    if (split.monthlyTargets !== undefined) {
      const mt = split.monthlyTargets;
      if (!Array.isArray(mt) || mt.length !== 12) {
        errors.push(
          makeDecisionBlocker(
            `inv-split-mt-len-${goalId}`,
            'kpis',
            newSeriesId,
            `monthlyTargets för ${goalId} måste ha exakt 12 månader (fick ${Array.isArray(mt) ? mt.length : 'ej array'}).`,
            [goalId]
          )
        );
      } else {
        const allValidEntries = mt.every((v) => v === null || (typeof v === 'number' && Number.isFinite(v)));
        if (!allValidEntries) {
          errors.push(
            makeDecisionBlocker(
              `inv-split-mt-val-${goalId}`,
              'kpis',
              newSeriesId,
              `monthlyTargets för ${goalId} får endast innehålla ändliga tal eller null.`,
              [goalId]
            )
          );
        } else {
          const hasNumeric = mt.some((v) => typeof v === 'number');
          if (parsed.horizon === 'strategic' && hasNumeric) {
            errors.push(
              makeDecisionBlocker(
                `inv-split-mt-strategic-${goalId}`,
                'kpis',
                newSeriesId,
                `Strategiskt flerårsmål ${goalId} (${periodLabel}) får inte tilldelas en 12-månaders årsplan i monthlyTargets.`,
                [goalId]
              )
            );
          } else if (parsed.horizon === 'annual' && hasNumeric) {
            if (typeof g.target !== 'number' || !Number.isFinite(g.target)) {
              errors.push(
                makeDecisionBlocker(
                  `inv-split-mt-notarget-${goalId}`,
                  'kpis',
                  newSeriesId,
                  `Årsmål ${goalId} saknar numeriskt årsmål — explicit monthlyTargets kan inte verifieras.`,
                  [goalId]
                )
              );
            } else if (mt[11] !== g.target) {
              errors.push(
                makeDecisionBlocker(
                  `inv-split-mt-dec-${goalId}`,
                  'kpis',
                  newSeriesId,
                  `Årsplan för ${goalId} måste sluta på målets årsmål ${g.target} i december (fick ${String(mt[11])}).`,
                  [goalId]
                )
              );
            }
          }
        }
      }
    }
  }

  // Ensure no definition ID collides with any newly allocated series ID
  for (const [defId, spec] of defSpecs.entries()) {
    if (usedSeriesIds.has(defId)) {
      errors.push(
        makeDecisionBlocker(
          `inv-def-series-cross-${defId}`,
          'kpis',
          defId,
          `Definition-ID "${defId}" kolliderar med serie-ID för mål ${usedSeriesIds.get(defId)}.`,
          [spec.goalId, usedSeriesIds.get(defId)!]
        )
      );
    }
  }

  // 6. Validate memberUnitAssignments (existing member, non-empty valid unique assignedUnitIds, GENUINE strict ancestors only)
  const validateMemberUnits = (uid: string, assigned: string[] | undefined, ancestors: string[] | undefined) => {
    if (!Array.isArray(assigned) || assigned.length === 0) {
      errors.push(
        makeDecisionBlocker(
          `inv-mem-empty-${uid}`,
          'members',
          uid,
          `Medlem ${uid} saknar giltiga assignedUnitIds (tom lista blockeras).`
        )
      );
      return;
    }
    const assignedSet = new Set<string>();
    for (const u of assigned) {
      if (!validUnitIds.has(u)) {
        errors.push(
          makeDecisionBlocker(
            `inv-mem-unit-${uid}-${u}`,
            'members',
            uid,
            `Medlem ${uid} har ogiltigt enhets-ID "${u}".`
          )
        );
      }
      if (assignedSet.has(u)) {
        errors.push(
          makeDecisionBlocker(
            `inv-mem-dup-unit-${uid}-${u}`,
            'members',
            uid,
            `Medlem ${uid} har dubblett av assignedUnitId "${u}".`
          )
        );
      }
      assignedSet.add(u);
    }

    const trueStrictAncestors = new Set<string>();
    for (const u of assigned) {
      for (const anc of getUnitAncestors(orgIndex, u)) {
        if (!assignedSet.has(anc.id)) trueStrictAncestors.add(anc.id);
      }
    }
    const seenAnc = new Set<string>();
    for (const anc of ancestors || []) {
      if (!validUnitIds.has(anc) || !trueStrictAncestors.has(anc)) {
        errors.push(
          makeDecisionBlocker(
            `inv-mem-ancestor-${uid}-${anc}`,
            'members',
            uid,
            `contextAncestorUnitIds för medlem ${uid} innehåller "${anc}" som inte är en äkta överordnad förfader till [${assigned.join(', ')}] (tvär-anläggning/själv/syskon blockeras).`
          )
        );
      }
      if (seenAnc.has(anc)) {
        errors.push(
          makeDecisionBlocker(
            `inv-mem-dup-anc-${uid}-${anc}`,
            'members',
            uid,
            `Medlem ${uid} har dubblett i contextAncestorUnitIds ("${anc}").`
          )
        );
      }
      seenAnc.add(anc);
    }
  };

  for (const [uid, md] of Object.entries(decisions.memberUnitAssignments || {})) {
    if (!membersByUid.has(uid)) {
      errors.push(
        makeDecisionBlocker(
          `inv-mem-missing-${uid}`,
          'members',
          uid,
          `memberUnitAssignments refererar till okänd medlem "${uid}".`
        )
      );
      continue;
    }
    validateMemberUnits(uid, md.assignedUnitIds, md.contextAncestorUnitIds);
  }
  for (const m of snapshot.members || []) {
    if (!decisions.memberUnitAssignments?.[m.uid] && (m.assignedUnitIds || m.contextAncestorUnitIds)) {
      validateMemberUnits(m.uid, m.assignedUnitIds, m.contextAncestorUnitIds);
    }
  }

  // 7. Validate taskAssigneeOverrides (existing task, existing member, non-Auditor role, unit matches task branch & member scope)
  for (const [taskId, td] of Object.entries(decisions.taskAssigneeOverrides || {})) {
    const task = tasksById.get(taskId);
    if (!task) {
      errors.push(
        makeDecisionBlocker(
          `inv-task-missing-${taskId}`,
          'tasks',
          taskId,
          `taskAssigneeOverrides refererar till okänd uppgift "${taskId}".`
        )
      );
      continue;
    }
    const member = td.assigneeUid ? membersByUid.get(td.assigneeUid) : undefined;
    if (!member) {
      errors.push(
        makeDecisionBlocker(
          `inv-task-uid-${taskId}`,
          'tasks',
          taskId,
          `Uppgift ${taskId} refererar till okänd medlem "${td.assigneeUid}".`
        )
      );
      continue;
    }
    if (member.safeqmsRole === 'Auditor') {
      errors.push(
        makeDecisionBlocker(
          `inv-task-auditor-${taskId}`,
          'tasks',
          taskId,
          `Skrivskyddad roll Auditor (${member.uid}) kan inte tilldelas som ansvarig för uppgift ${taskId}.`
        )
      );
    }
    const expectedUnitId = resolveExpectedTaskUnitId(taskId, snapshot, decisions, auditByGoal, auditByTask);
    if (td.unitId && !validUnitIds.has(td.unitId)) {
      errors.push(
        makeDecisionBlocker(
          `inv-task-unit-invalid-${taskId}`,
          'tasks',
          taskId,
          `Uppgift ${taskId} har ogiltigt unitId "${td.unitId}".`
        )
      );
      continue;
    }
    if (td.unitId && expectedUnitId && td.unitId !== expectedUnitId) {
      errors.push(
        makeDecisionBlocker(
          `inv-task-unit-mismatch-${taskId}`,
          'tasks',
          taskId,
          `Uppgift ${taskId} hör till enhet ${expectedUnitId} och kan inte flyttas till ${td.unitId}.`
        )
      );
      continue;
    }
    const effectiveTaskUnitId = td.unitId || expectedUnitId;
    if (!effectiveTaskUnitId || !validUnitIds.has(effectiveTaskUnitId)) {
      errors.push(
        makeDecisionBlocker(
          `inv-task-unit-missing-${taskId}`,
          'tasks',
          taskId,
          `Uppgift ${taskId} saknar verifierad enhetstillhörighet.`
        )
      );
      continue;
    }
    const assigneeUnits = getEffectiveMemberAssignedUnits(member.uid, snapshot, decisions);
    if (!memberCoversUnit(member.safeqmsRole, assigneeUnits, effectiveTaskUnitId, orgIndex)) {
      errors.push(
        makeDecisionBlocker(
          `inv-task-rbac-${taskId}`,
          'tasks',
          taskId,
          `Tilldelad medlem ${member.uid} (${member.safeqmsRole}, enheter [${assigneeUnits.join(', ')}]) saknar behörighet för uppgift ${taskId} i enhet ${effectiveTaskUnitId}.`
        )
      );
    }
  }

  return errors;
}

/**
 * Checks whether a discrepancy from the read-only report has been resolved by EXPLICIT,
 * VALIDATED domain decisions. Acknowledgement IDs NEVER bypass structural blockers.
 */
function isDiscrepancyResolved(
  d: WorkspaceDiscrepancy,
  decisions: ExplicitMigrationDecisions,
  snapshot: LegacyWorkspaceSnapshot,
  orgIndex: OrgHierarchyIndex,
  validMemberUids: Set<string>,
  auditByGoal: Map<string, { resolvedUnitId: string | null }>,
  auditByTask: Map<string, { resolvedUnitId: string | null }>
): boolean {
  const validUnitIds = new Set(orgIndex.byId.keys());

  if (d.category === 'kpi_array_overflow') {
    // Only resolved if the overflowing shared KPI is archived intact (never clipped) and all linked goals are split cleanly
    const histDisp = decisions.sharedKpiHistoricalDispositions?.[d.recordId];
    if (histDisp?.action === 'preserve_shared_archive_unknown_split' && d.relatedIds.length > 1) {
      return d.relatedIds.every((gid) => Boolean(decisions.kpiSplitDecisions?.[gid]?.newSeriesId));
    }
    return false;
  }

  if (d.category === 'multi_year_string_horizon') {
    const g = (snapshot.goals || []).find((x) => x.id === d.recordId);
    const ov = decisions.goalHorizonOverrides?.[d.recordId];
    if (!g || !ov) return false;
    const raw = parseLegacyGoalHorizon(g.year);
    return ov.horizon === 'strategic' && ov.year === raw.year && ov.endYear === raw.endYear;
  }

  if (d.category === 'kpi_unit_mismatch') {
    const goalId = d.relatedIds[0];
    const goal = (snapshot.goals || []).find((g) => g.id === goalId);
    const split = goalId ? decisions.kpiSplitDecisions?.[goalId] : undefined;
    if (!split || !goal) return false;
    return Boolean(
      split.newDefinitionId &&
        split.newSeriesId &&
        split.newSeriesId !== d.recordId &&
        normalizeUnitToken(split.unit) === normalizeUnitToken(goal.unit)
    );
  }

  if (d.category === 'kpi_unit_label_variance') {
    const std = decisions.unitStandardizationDecisions?.[d.recordId];
    return isValidStrictUnitStandardization(d.recordId, std, snapshot).valid;
  }

  if (d.category === 'shared_kpi_target_conflict' || d.category === 'shared_kpi_across_units') {
    if (d.relatedIds.length === 0) return false;
    const histDisp = decisions.sharedKpiHistoricalDispositions?.[d.recordId];
    if (!histDisp || !histDisp.provenanceNote.trim()) {
      return false;
    }
    const kpi = (snapshot.kpis || []).find((k) => k.id === d.recordId);
    if (!kpi) return false;
    const validStd = isValidStrictUnitStandardization(
      kpi.id,
      decisions.unitStandardizationDecisions?.[kpi.id],
      snapshot
    ).valid
      ? decisions.unitStandardizationDecisions?.[kpi.id]
      : undefined;

    const splitMatchesGoalUnit = (gid: string, split: KpiSplitDecision): boolean => {
      const g = (snapshot.goals || []).find((x) => x.id === gid);
      if (!g || !split.unit) return false;
      const splitTok = normalizeUnitToken(split.unit);
      if (validStd) return splitTok === normalizeUnitToken(validStd.standardizedUnit);
      if (isStrictUnitMismatch(kpi.unit, g.unit || '')) {
        return splitTok === normalizeUnitToken(g.unit || '');
      }
      return splitTok === normalizeUnitToken(g.unit || '') && splitTok === normalizeUnitToken(kpi.unit);
    };

    if (histDisp.action === 'retain_series_for_matching_unit_goal') {
      const retainedGoal = (snapshot.goals || []).find((g) => g.id === histDisp.retainedGoalId);
      if (!retainedGoal || !d.relatedIds.includes(retainedGoal.id)) return false;
      if (isStrictUnitMismatch(kpi.unit, retainedGoal.unit || '')) return false;
      if (decisions.kpiSplitDecisions?.[retainedGoal.id]) return false;
      const otherGoals = d.relatedIds.filter((gid) => gid !== retainedGoal.id);
      if (otherGoals.length === 0) return false;
      const assignedSeriesIds = new Set<string>([d.recordId]);
      for (const gid of otherGoals) {
        const split = decisions.kpiSplitDecisions?.[gid];
        if (!split || !split.newDefinitionId || !split.newSeriesId) return false;
        if (assignedSeriesIds.has(split.newSeriesId)) return false;
        if (!splitMatchesGoalUnit(gid, split)) return false;
        assignedSeriesIds.add(split.newSeriesId);
      }
      return true;
    }
    if (histDisp.action !== 'preserve_shared_archive_unknown_split') return false;
    const assignedSeriesIds = new Set<string>([d.recordId]);
    for (const gid of d.relatedIds) {
      const split = decisions.kpiSplitDecisions?.[gid];
      if (!split || !split.newDefinitionId || !split.newSeriesId) return false;
      if (assignedSeriesIds.has(split.newSeriesId)) return false;
      if (!splitMatchesGoalUnit(gid, split)) return false;
      assignedSeriesIds.add(split.newSeriesId);
    }
    return true;
  }

  if (d.category === 'ambiguous_unit_mapping' || d.category === 'unlinked_record') {
    if (d.collection === 'tasks') {
      const taskDec = decisions.taskAssigneeOverrides?.[d.recordId];
      if (!taskDec || !taskDec.assigneeUid || !validMemberUids.has(taskDec.assigneeUid)) return false;
      const member = (snapshot.members || []).find((m) => m.uid === taskDec.assigneeUid);
      if (!member || member.safeqmsRole === 'Auditor') return false;
      const expectedUnit = resolveExpectedTaskUnitId(d.recordId, snapshot, decisions, auditByGoal, auditByTask);
      const effectiveUnit = taskDec.unitId || expectedUnit;
      if (!effectiveUnit || !validUnitIds.has(effectiveUnit)) return false;
      if (taskDec.unitId && expectedUnit && taskDec.unitId !== expectedUnit) return false;
      const assigneeUnits = getEffectiveMemberAssignedUnits(member.uid, snapshot, decisions);
      return memberCoversUnit(member.safeqmsRole, assigneeUnits, effectiveUnit, orgIndex);
    }
    if (d.collection === 'members') {
      const memDec = decisions.memberUnitAssignments?.[d.recordId];
      if (!memDec || !Array.isArray(memDec.assignedUnitIds) || memDec.assignedUnitIds.length === 0) return false;
      const allAssignedValid = memDec.assignedUnitIds.every((u) => validUnitIds.has(u));
      if (!allAssignedValid) return false;
      const assignedSet = new Set(memDec.assignedUnitIds);
      const trueAncestors = new Set<string>();
      for (const u of memDec.assignedUnitIds) {
        for (const anc of getUnitAncestors(orgIndex, u)) {
          if (!assignedSet.has(anc.id)) trueAncestors.add(anc.id);
        }
      }
      return (memDec.contextAncestorUnitIds || []).every((anc) => trueAncestors.has(anc));
    }
    const unitOv = decisions.unitOverrides?.[`${d.collection}:${d.recordId}`];
    if (unitOv && validUnitIds.has(unitOv)) return true;
    return false;
  }

  return false;
}

function pad12NullNoClip(arr: Array<number | null> | undefined): Array<number | null> {
  const src = arr || [];
  if (src.length > 12) {
    return src.map((v) => v ?? null);
  }
  return Array.from({ length: 12 }, (_, idx) => (idx < src.length ? (src[idx] ?? null) : null));
}

function cloneExactNullableArray(arr: Array<number | null> | undefined): Array<number | null> {
  return (arr || []).map((v) => v ?? null);
}

/**
 * Pure deterministic transformation engine used both during dry-run post-check and in-memory apply.
 */
function executeMigrationTransform(
  snapshot: LegacyWorkspaceSnapshot,
  units: OrgUnit[],
  decisions: ExplicitMigrationDecisions,
  report: SharedWorkspaceDiscrepancyReport,
  meta: { version: string; idempotencyKey: string; appliedAt: string }
): { migratedSnapshot: LegacyWorkspaceSnapshot; appliedOperationsCount: number } {
  const next = deepClone(snapshot);
  const orgIndex = buildOrgHierarchyIndex(units);
  const auditByGoal = new Map(
    report.mappingAudit.results.filter((r) => r.collection === 'goals').map((r) => [r.recordId, r])
  );
  const auditByTask = new Map(
    report.mappingAudit.results.filter((r) => r.collection === 'tasks').map((r) => [r.recordId, r])
  );
  const originalKpiById = new Map((snapshot.kpis || []).map((k) => [k.id, k]));

  let appliedOperationsCount = 0;

  // 1. Archive shared historical KPIs preserving EXACT source values/targets (NEVER clipped, NEVER fabricated)
  const archivedSharedKpiIds = new Set<string>();
  const archivedSharedKpiSeries: ArchivedSharedKpiSeries[] = [...(next.archivedSharedKpiSeries || [])];
  for (const k of snapshot.kpis || []) {
    const histDisp = decisions.sharedKpiHistoricalDispositions?.[k.id];
    const linkedGoals = (snapshot.goals || []).filter((g) => g.kpi === k.id);
    if (
      histDisp &&
      histDisp.action === 'preserve_shared_archive_unknown_split' &&
      linkedGoals.length > 1 &&
      linkedGoals.every((g) => Boolean(decisions.kpiSplitDecisions?.[g.id]))
    ) {
      archivedSharedKpiIds.add(k.id);
      archivedSharedKpiSeries.push({
        sourceKpiId: k.id,
        name: k.name,
        unit: k.unit,
        direction: k.direction,
        tolerance: k.tolerance,
        originalLinkedGoalIds: linkedGoals.map((g) => g.id),
        values: cloneExactNullableArray(k.values),
        targets: cloneExactNullableArray(k.targets),
        disposition: 'preserved_shared_unknown_split',
        provenanceNote: histDisp.provenanceNote,
        splitIntoSeriesIds: linkedGoals.map((g) => decisions.kpiSplitDecisions![g.id].newSeriesId),
      });
      appliedOperationsCount++;
    }
  }
  if (archivedSharedKpiSeries.length > 0) {
    next.archivedSharedKpiSeries = archivedSharedKpiSeries;
  }

  // 2. Enrich goals & create unit-specific split KPI series with clean unit-scoped access UIDs
  const newSplitKpis: NonNullable<LegacyWorkspaceSnapshot['kpis']> = [];
  const kpiDefinitionsMap = new Map<string, MigratedKpiDefinitionRecord>();
  const kpiSeriesList: MigratedKpiSeriesRecord[] = [];
  const newKpiOwnerLinks: KpiOwnerLink[] = [];

  if (next.goals) {
    next.goals = next.goals.map((g) => {
      const override = decisions.goalHorizonOverrides?.[g.id];
      const parsed = parseLegacyGoalHorizon(g.year, override?.horizon ?? g.horizon, override?.endYear ?? g.endYear);
      const unitId = decisions.unitOverrides?.[`goals:${g.id}`] ?? auditByGoal.get(g.id)?.resolvedUnitId ?? undefined;

      const originalKpiId = g.kpi;
      const originalKpi = originalKpiId ? originalKpiById.get(originalKpiId) : undefined;
      const std = originalKpiId ? decisions.unitStandardizationDecisions?.[originalKpiId] : undefined;
      const split = decisions.kpiSplitDecisions?.[g.id];

      const effectiveUnit = split?.unit || std?.standardizedUnit || g.unit || '';
      const legacyUnit =
        effectiveUnit && g.unit && normalizeUnitToken(effectiveUnit) !== normalizeUnitToken(g.unit)
          ? g.unit
          : g.legacyUnit;

      const shouldRebindKpi = Boolean(split && split.newSeriesId && split.newSeriesId !== originalKpiId);
      const nextKpiId = shouldRebindKpi ? split!.newSeriesId : g.kpi;

      if (shouldRebindKpi && split) {
        const isStrategic = parsed.horizon === 'strategic';
        const periodLabel =
          isStrategic && parsed.endYear
            ? `${override?.year ?? parsed.year}–${parsed.endYear}`
            : override?.year ?? parsed.year;
        const seriesTargets = isStrategic
          ? Array<number | null>(12).fill(null)
          : split.monthlyTargets
            ? cloneExactNullableArray(split.monthlyTargets)
            : Array<number | null>(12).fill(null);

        const defName = split.name || originalKpi?.name || g.title;
        const defDirection = split.direction || originalKpi?.direction || 'higher';
        const defTolerance = split.tolerance ?? originalKpi?.tolerance ?? 2;

        if (!kpiDefinitionsMap.has(split.newDefinitionId)) {
          kpiDefinitionsMap.set(split.newDefinitionId, {
            id: split.newDefinitionId,
            name: defName,
            unit: effectiveUnit,
            direction: defDirection,
            tolerance: defTolerance,
            sourceLegacyKpiId: originalKpiId,
            ...(std ? { legacyUnit: originalKpi?.unit, standardizedNote: std.provenanceNote } : {}),
          });
        }

        const access = resolveAuthorizedKpiAccess(snapshot, decisions, orgIndex, unitId, originalKpi?.ownerUid);

        kpiSeriesList.push({
          id: split.newSeriesId,
          definitionId: split.newDefinitionId,
          unitId: unitId || '',
          year: periodLabel,
          values: Array<number | null>(12).fill(null), // STRICT: never copy shared or mismatched actuals
          targets: seriesTargets,
          sourceLegacyKpiId: originalKpiId,
          startsEmptyByDesign: true,
        });

        newSplitKpis.push({
          workspaceId: originalKpi?.workspaceId || next.workspaceId || '',
          ownerUid: access.ownerUid,
          memberUids: access.memberUids,
          id: split.newSeriesId,
          name: defName,
          unit: effectiveUnit,
          direction: defDirection,
          tolerance: defTolerance,
          values: Array<number | null>(12).fill(null),
          targets: seriesTargets,
          source: `Migrated unit-specific series (${unitId || g.level}) — starts empty (null)`,
          sourceUpdated: '',
          unitId,
          kpiDefinitionId: split.newDefinitionId,
          sourceLegacyKpiId: originalKpiId,
          ...(std && originalKpi ? { legacyUnit: originalKpi.unit } : {}),
          year: periodLabel,
          startsEmptyByDesign: true,
        });

        if (split.primaryOwner) {
          newKpiOwnerLinks.push({
            workspaceId: originalKpi?.workspaceId || next.workspaceId || '',
            ownerUid: access.ownerUid,
            memberUids: access.memberUids,
            id: `${split.newSeriesId}__${split.primaryOwner.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
            kpi: split.newSeriesId,
            owner: split.primaryOwner,
            strength: 2,
            note: `Explicitly assigned primary owner for unit-specific series (${unitId || g.level})`,
          });
        }
        appliedOperationsCount++;
      }

      const nextYear = override?.year ?? parsed.year;
      const preserveLegacyYear = Boolean(g.year && g.year !== nextYear);
      appliedOperationsCount++;
      return {
        ...g,
        unitId,
        parentGoalId: g.parentGoalId ?? g.parent ?? '',
        horizon: parsed.horizon,
        year: nextYear,
        ...(parsed.endYear ? { endYear: parsed.endYear } : {}),
        ...(preserveLegacyYear ? { legacyYear: g.year } : {}),
        unit: effectiveUnit || g.unit,
        ...(legacyUnit ? { legacyUnit } : {}),
        kpi: nextKpiId,
        ...(shouldRebindKpi && originalKpiId ? { legacyKpiId: originalKpiId } : {}),
        ...(split ? { kpiDefinitionId: split.newDefinitionId, kpiSeriesId: split.newSeriesId } : {}),
      };
    });
  }

  // 3. Pad surviving legacy KPIs with null (never 0, never clip), apply unit standardization, and append split series
  if (next.kpis) {
    const survivingKpis = next.kpis
      .filter((k) => !archivedSharedKpiIds.has(k.id))
      .map((k) => {
        const values = pad12NullNoClip(k.values);
        const targets = pad12NullNoClip(k.targets);
        if (k.values.length < 12 || k.targets.length < 12) appliedOperationsCount++;
        const std = decisions.unitStandardizationDecisions?.[k.id];
        const linkedGoal = (next.goals || []).find((g) => g.kpi === k.id);
        const unitId = linkedGoal?.unitId || k.unitId;
        const unit = std ? std.standardizedUnit : k.unit;
        const defId = k.kpiDefinitionId || `kdef_${k.id.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
        if (!kpiDefinitionsMap.has(defId)) {
          kpiDefinitionsMap.set(defId, {
            id: defId,
            name: k.name,
            unit,
            direction: k.direction,
            tolerance: k.tolerance,
            sourceLegacyKpiId: k.id,
            ...(std ? { legacyUnit: k.unit, standardizedNote: std.provenanceNote } : {}),
          });
        }
        kpiSeriesList.push({
          id: k.id,
          definitionId: defId,
          unitId: unitId || '',
          year: linkedGoal?.endYear ? `${linkedGoal.year}–${linkedGoal.endYear}` : linkedGoal?.year || '2027',
          values,
          targets,
          sourceLegacyKpiId: k.id,
          startsEmptyByDesign: false,
        });
        return {
          ...k,
          unit,
          ...(std ? { legacyUnit: k.unit } : {}),
          ...(unitId ? { unitId } : {}),
          kpiDefinitionId: defId,
          values,
          targets,
        };
      });
    next.kpis = [...survivingKpis, ...newSplitKpis];
  }

  if (kpiDefinitionsMap.size > 0) {
    next.kpiDefinitions = [...kpiDefinitionsMap.values()];
  }
  if (kpiSeriesList.length > 0) {
    next.kpiSeries = kpiSeriesList;
  }
  if (newKpiOwnerLinks.length > 0) {
    const existingKeys = new Set((next.kpiOwners || []).map((ko) => `${ko.kpi}__${ko.owner}`));
    const dedupedNew = newKpiOwnerLinks.filter((ko) => !existingKeys.has(`${ko.kpi}__${ko.owner}`));
    next.kpiOwners = [...(next.kpiOwners || []), ...dedupedNew];
  }

  // 4. Safety Cross explicit unitId overrides (never guessed)
  if (next.safetyCross) {
    next.safetyCross = next.safetyCross.map((sc) => {
      const ov = decisions.unitOverrides?.[`safetyCross:${sc.id}`];
      if (!ov) return sc;
      appliedOperationsCount++;
      return { ...sc, unitId: ov };
    });
  }

  // 5. Task explicit assigneeUid overrides (preserving original legacy role text)
  if (next.tasks) {
    next.tasks = next.tasks.map((t) => {
      const td = decisions.taskAssigneeOverrides?.[t.id];
      if (!td) return t;
      appliedOperationsCount++;
      const inheritedUnit = td.unitId || resolveExpectedTaskUnitId(t.id, snapshot, decisions, auditByGoal, auditByTask) || undefined;
      return {
        ...t,
        assigneeUid: td.assigneeUid,
        ...(inheritedUnit ? { unitId: inheritedUnit } : {}),
        legacyOwnerRole: t.owner,
      };
    });
  }

  // 6. Member explicit ID-based unit assignments
  if (next.members) {
    next.members = next.members.map((m) => {
      const md = decisions.memberUnitAssignments?.[m.uid];
      if (!md) return m;
      appliedOperationsCount++;
      return {
        ...m,
        assignedUnitIds: [...md.assignedUnitIds],
        contextAncestorUnitIds: [...(md.contextAncestorUnitIds || [])],
      };
    });
  }

  next.migrationMeta = {
    version: meta.version,
    idempotencyKey: meta.idempotencyKey,
    appliedAt: meta.appliedAt,
  };

  return { migratedSnapshot: next, appliedOperationsCount };
}

/**
 * Full post-dry-run / post-apply integrity verifier: checks the ENTIRE migrated snapshot
 * (ID uniqueness, exact source preservation, exact unclipped archive preservation, post-audit cleanliness,
 * unit/target/access invariants) BEFORE GO or apply completion.
 */
function verifyMigratedSnapshotIntegrity(
  source: LegacyWorkspaceSnapshot,
  migrated: LegacyWorkspaceSnapshot,
  units: OrgUnit[]
): WorkspaceDiscrepancy[] {
  const failures: WorkspaceDiscrepancy[] = [];
  const orgIndex = buildOrgHierarchyIndex(units);

  // 1. Unique IDs across goals, kpis, kpiSeries, kpiDefinitions, archivedSharedKpiSeries
  const assertUniqueIds = (collection: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (!id || seen.has(id)) {
        failures.push(
          makeDecisionBlocker(
            `post-dup-${collection}-${id || 'empty'}`,
            collection,
            id || 'empty',
            `Integritetsfel efter migrering: dubblett- eller tomt ID "${id}" i ${collection}.`
          )
        );
      }
      seen.add(id);
    }
  };

  assertUniqueIds('goals', (migrated.goals || []).map((g) => g.id));
  assertUniqueIds('kpis', (migrated.kpis || []).map((k) => k.id));
  assertUniqueIds('kpiSeries', (migrated.kpiSeries || []).map((ks) => ks.id));
  assertUniqueIds('kpiDefinitions', (migrated.kpiDefinitions || []).map((kd) => kd.id));
  assertUniqueIds('archivedSharedKpiSeries', (migrated.archivedSharedKpiSeries || []).map((a) => a.sourceKpiId));

  // 2. Exact source goal preservation (count, IDs, targets, baselines, titles, revisions, approvals)
  const srcGoals = source.goals || [];
  const migGoals = migrated.goals || [];
  if (srcGoals.length !== migGoals.length) {
    failures.push(
      makeDecisionBlocker(
        'post-goal-count',
        'goals',
        'all',
        `Antal mål ändrades (${srcGoals.length} → ${migGoals.length}).`
      )
    );
  }
  const migGoalById = new Map(migGoals.map((g) => [g.id, g]));
  for (const sg of srcGoals) {
    const mg = migGoalById.get(sg.id);
    if (!mg) {
      failures.push(makeDecisionBlocker(`post-goal-lost-${sg.id}`, 'goals', sg.id, `Källmål ${sg.id} saknas efter migrering.`));
      continue;
    }
    if (
      mg.title !== sg.title ||
      mg.target !== sg.target ||
      mg.baseline !== sg.baseline ||
      mg.revision !== sg.revision ||
      mg.status !== sg.status ||
      mg.approval !== sg.approval
    ) {
      failures.push(
        makeDecisionBlocker(
          `post-goal-mutated-${sg.id}`,
          'goals',
          sg.id,
          `Källfält på mål ${sg.id} ändrades oväntat under migrering.`
        )
      );
    }
  }

  // 3. Exact archive preservation (exact source values & targets, never clipped or fabricated)
  const srcKpiById = new Map((source.kpis || []).map((k) => [k.id, k]));
  const activeKpiById = new Map((migrated.kpis || []).map((k) => [k.id, k]));
  for (const arch of migrated.archivedSharedKpiSeries || []) {
    const src = srcKpiById.get(arch.sourceKpiId);
    if (src) {
      const exactVals = canonicalJson(arch.values) === canonicalJson(cloneExactNullableArray(src.values));
      const exactTgts = canonicalJson(arch.targets) === canonicalJson(cloneExactNullableArray(src.targets));
      if (!exactVals || !exactTgts || arch.unit !== src.unit || arch.direction !== src.direction) {
        failures.push(
          makeDecisionBlocker(
            `post-archive-drift-${arch.sourceKpiId}`,
            'archivedSharedKpiSeries',
            arch.sourceKpiId,
            `Arkiverad källserie ${arch.sourceKpiId} avviker från exakt källdata.`
          )
        );
      }
    }
    if (activeKpiById.has(arch.sourceKpiId)) {
      failures.push(
        makeDecisionBlocker(
          `post-archive-still-active-${arch.sourceKpiId}`,
          'kpis',
          arch.sourceKpiId,
          `Arkiverad delad KPI ${arch.sourceKpiId} ligger fortfarande kvar i aktiva kpis.`
        )
      );
    }
  }

  // 4. Every active split KPI series obeys empty-start, target, unit, and clean unit-scoped memberUids invariants
  const migMembersByUid = new Map((migrated.members || []).map((m) => [m.uid, m]));
  for (const k of migrated.kpis || []) {
    if (k.values.length !== 12 || k.targets.length !== 12) {
      failures.push(
        makeDecisionBlocker(
          `post-kpi-len-${k.id}`,
          'kpis',
          k.id,
          `Aktiv KPI ${k.id} har ogiltig längd (${k.values.length}/${k.targets.length}).`
        )
      );
    }
    if (k.startsEmptyByDesign) {
      if (!k.values.every((v) => v === null)) {
        failures.push(
          makeDecisionBlocker(
            `post-kpi-nonnull-${k.id}`,
            'kpis',
            k.id,
            `Ny delad KPI-serie ${k.id} måste starta med 12 null-utfall.`
          )
        );
      }
      if (migMembersByUid.size > 0) {
        for (const uid of k.memberUids || []) {
          const mem = migMembersByUid.get(uid);
          if (!mem || !k.unitId || !memberCoversUnit(mem.safeqmsRole, mem.assignedUnitIds || [], k.unitId, orgIndex)) {
            failures.push(
              makeDecisionBlocker(
                `post-kpi-access-leak-${k.id}-${uid}`,
                'kpis',
                k.id,
                `Ny KPI-serie ${k.id} innehåller obehörig/okänd användare ${uid} i memberUids.`
              )
            );
          }
        }
        if (k.ownerUid) {
          const own = migMembersByUid.get(k.ownerUid);
          if (!own || !k.unitId || !memberCoversUnit(own.safeqmsRole, own.assignedUnitIds || [], k.unitId, orgIndex)) {
            failures.push(
              makeDecisionBlocker(
                `post-kpi-owner-leak-${k.id}`,
                'kpis',
                k.id,
                `Ny KPI-serie ${k.id} har obehörig/okänd ownerUid "${k.ownerUid}".`
              )
            );
          }
        }
      }
    }
  }

  // 5. Post-migration discrepancy report must have ZERO critical issues and ZERO remaining manual decisions
  const postReport = buildSharedWorkspaceDiscrepancyReport(migrated, units);
  if (postReport.summary.criticalCount > 0 || postReport.summary.manualDecisionCount > 0) {
    for (const d of postReport.discrepancies) {
      if (d.severity === 'critical' || d.requiresManualDecision) {
        failures.push(
          makeDecisionBlocker(
            `post-audit-${d.id}`,
            d.collection,
            d.recordId,
            `Kvarvarande integritetsavvikelse efter torrköra: ${d.summary}`,
            d.relatedIds
          )
        );
      }
    }
  }

  return failures;
}

/**
 * Generates a pure dry-run migration plan with full canonical checksum, deep backup snapshot,
 * exhaustive explicit-decision validation, post-dry-run integrity verification, and zero mutation.
 */
export function createDryRunMigrationPlan(
  snapshot: LegacyWorkspaceSnapshot,
  units: OrgUnit[],
  decisions: ExplicitMigrationDecisions = {},
  nowIso?: string
): DryRunMigrationPlan {
  const backupSnapshot = deepClone(snapshot);
  const unitsSnapshot = deepClone(units);
  const decisionsApplied = deepClone(decisions);
  const report = buildSharedWorkspaceDiscrepancyReport(backupSnapshot, unitsSnapshot);
  const sourceChecksum = computeSnapshotChecksum(backupSnapshot, unitsSnapshot);
  const unitsChecksum = computeUnitsChecksum(unitsSnapshot);
  const decisionsChecksum = computeDecisionsChecksum(decisionsApplied);
  const idempotencyKey = `mig_${backupSnapshot.workspaceId || 'ws'}_${sourceChecksum.slice(0, 16)}_v1`;
  const orgIndex = buildOrgHierarchyIndex(unitsSnapshot);
  const validUnitIds = new Set(unitsSnapshot.map((u) => u.id));
  const validMemberUids = new Set((backupSnapshot.members || []).map((m) => m.uid));
  const auditByGoal = new Map(
    report.mappingAudit.results.filter((r) => r.collection === 'goals').map((r) => [r.recordId, r])
  );
  const auditByTask = new Map(
    report.mappingAudit.results.filter((r) => r.collection === 'tasks').map((r) => [r.recordId, r])
  );

  const alreadyMigrated = isSnapshotAlreadyMigrated(backupSnapshot);

  const decisionErrors = validateExplicitMigrationDecisions(backupSnapshot, unitsSnapshot, decisionsApplied, report);
  const unresolvedReportBlockers = report.manualDecisionsRequired.filter(
    (d) => !isDiscrepancyResolved(d, decisionsApplied, backupSnapshot, orgIndex, validMemberUids, auditByGoal, auditByTask)
  );
  const unresolvedBlockers: WorkspaceDiscrepancy[] = [...unresolvedReportBlockers, ...decisionErrors];

  const operations: MigrationOperation[] = [];

  for (const g of backupSnapshot.goals || []) {
    const override = decisionsApplied.goalHorizonOverrides?.[g.id];
    const parsed = parseLegacyGoalHorizon(g.year, override?.horizon ?? g.horizon, override?.endYear ?? g.endYear);
    const resolvedUnit = decisionsApplied.unitOverrides?.[`goals:${g.id}`] ?? auditByGoal.get(g.id)?.resolvedUnitId ?? null;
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
    const split = decisionsApplied.kpiSplitDecisions?.[g.id];
    if (split && split.newSeriesId !== g.kpi) {
      operations.push({
        action: 'split_kpi_series_empty_start',
        collection: 'kpis',
        recordId: split.newSeriesId,
        detail: `Skapa enhetsspecifik KPI-serie ${split.newSeriesId} (${split.unit}) för mål ${g.id} med 12 null-utfall (kopierar aldrig delade eller oförenliga utfall från ${g.kpi}).`,
      });
    }
  }

  for (const k of backupSnapshot.kpis || []) {
    const std = decisionsApplied.unitStandardizationDecisions?.[k.id];
    if (std) {
      operations.push({
        action: 'standardize_kpi_unit_no_conversion',
        collection: 'kpis',
        recordId: k.id,
        detail: `Standardisera enhetsetikett för ${k.id} till "${std.standardizedUnit}" utan numerisk omräkning (bevarar källvärden och legacyUnit).`,
      });
    }
    const histDisp = decisionsApplied.sharedKpiHistoricalDispositions?.[k.id];
    if (histDisp && histDisp.action === 'preserve_shared_archive_unknown_split') {
      operations.push({
        action: 'archive_shared_kpi_provenance',
        collection: 'archivedSharedKpiSeries',
        recordId: k.id,
        detail: `Arkivera delad historisk serie ${k.id} separat med exakt källdata och proveniens (okänd enhetsfördelning).`,
      });
    }
    if (k.values.length < 12 || k.targets.length < 12) {
      operations.push({
        action: 'pad_kpi_series_null',
        collection: 'kpis',
        recordId: k.id,
        detail: `Bevara befintliga värden för ${k.id} och padda saknade månader med null till 12 element.`,
      });
    }
  }

  for (const sc of backupSnapshot.safetyCross || []) {
    const ov = decisionsApplied.unitOverrides?.[`safetyCross:${sc.id}`];
    if (ov && validUnitIds.has(ov)) {
      operations.push({
        action: 'assign_safety_cross_unit',
        collection: 'safetyCross',
        recordId: sc.id,
        detail: `Tilldela Safety Cross ${sc.id} uttryckligt unitId=${ov}.`,
      });
    }
  }

  for (const t of backupSnapshot.tasks || []) {
    const td = decisionsApplied.taskAssigneeOverrides?.[t.id];
    if (td && validMemberUids.has(td.assigneeUid)) {
      operations.push({
        action: 'assign_task_identity',
        collection: 'tasks',
        recordId: t.id,
        detail: `Koppla uppgift ${t.id} till verifierat assigneeUid=${td.assigneeUid} (bevarar rolltext "${t.owner}").`,
      });
    }
  }

  for (const m of backupSnapshot.members || []) {
    const md = decisionsApplied.memberUnitAssignments?.[m.uid];
    if (md && md.assignedUnitIds.length > 0) {
      operations.push({
        action: 'assign_member_units',
        collection: 'members',
        recordId: m.uid,
        detail: `Tilldela medlem ${m.uid} uttryckliga enhets-ID:n [${md.assignedUnitIds.join(', ')}].`,
      });
    }
  }

  for (const ap of backupSnapshot.approvals || []) {
    if (!ap.approvedSnapshot || !ap.proposedSnapshot) {
      operations.push({
        action: 'keep_legacy_approval_readonly',
        collection: 'approvals',
        recordId: ap.id,
        detail: `Behåll äldre godkännandepost ${ap.id} utan att fabricera historiska fält (visas som Ej dokumenterat).`,
      });
    }
  }

  // Post-dry-run full result integrity check BEFORE allowing GO
  const createdAt = nowIso || new Date().toISOString();
  let postIntegrityFailures: WorkspaceDiscrepancy[] = [];
  if (!alreadyMigrated && unresolvedBlockers.length === 0) {
    const simulated = executeMigrationTransform(backupSnapshot, unitsSnapshot, decisionsApplied, report, {
      version: 'fas9-dryrun-v1',
      idempotencyKey,
      appliedAt: createdAt,
    });
    postIntegrityFailures = verifyMigratedSnapshotIntegrity(backupSnapshot, simulated.migratedSnapshot, unitsSnapshot);
    if (postIntegrityFailures.length > 0) {
      unresolvedBlockers.push(...postIntegrityFailures);
    }
  }

  const canApply = !alreadyMigrated && unresolvedBlockers.length === 0;
  const blockReason: DryRunMigrationPlan['blockReason'] = alreadyMigrated
    ? 'already_migrated'
    : postIntegrityFailures.length > 0
      ? 'post_migration_integrity_failed'
      : unresolvedReportBlockers.length > 0
        ? 'unresolved_manual_decisions'
        : decisionErrors.length > 0
          ? 'invalid_decisions'
          : undefined;

  const planIntegrityHash = computePlanIntegrityHash({
    version: 'fas9-dryrun-v1',
    idempotencyKey,
    sourceChecksum,
    unitsChecksum,
    decisionsChecksum,
    canApply,
    blockReason,
    unresolvedBlockerIds: unresolvedBlockers.map((b) => b.id),
    operations,
  });

  return {
    version: 'fas9-dryrun-v1',
    dryRun: true,
    idempotencyKey,
    sourceChecksum,
    unitsChecksum,
    decisionsChecksum,
    planIntegrityHash,
    createdAt,
    report,
    backupSnapshot,
    unitsSnapshot,
    operations,
    unresolvedBlockers,
    canApply,
    blockReason,
    decisionsApplied,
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
      code:
        | 'already_migrated'
        | 'unresolved_manual_decisions'
        | 'checksum_mismatch'
        | 'plan_integrity_failed'
        | 'post_migration_integrity_failed';
      messageSv: string;
      unresolvedCount?: number;
    };

/**
 * Pure in-memory migration executor for isolated tests/staging verification ONLY.
 * Re-verifies full canonical snapshot checksum, plan/backup/decision integrity, idempotency,
 * fresh decision validation, and full post-migration result integrity before returning ok=true.
 */
export function applyMigrationPlanInMemory(
  snapshot: LegacyWorkspaceSnapshot,
  plan: DryRunMigrationPlan,
  nowIso?: string
): ApplyMigrationResult {
  if (isSnapshotAlreadyMigrated(snapshot)) {
    return {
      ok: false,
      code: 'already_migrated',
      messageSv: 'Arbetsytan är redan migrerad (idempotensskydd — ny körning blockeras).',
    };
  }

  // 1. Verify plan & backup integrity (prevents tampered canApply, tampered backup, tampered decisions, or tampered units)
  if (!plan || !Array.isArray(plan.unitsSnapshot) || !plan.backupSnapshot || !plan.decisionsApplied) {
    return {
      ok: false,
      code: 'plan_integrity_failed',
      messageSv: 'Migreringsplanen är ofullständig eller manipulerad.',
    };
  }
  const actualUnitsChecksum = computeUnitsChecksum(plan.unitsSnapshot);
  const actualDecisionsChecksum = computeDecisionsChecksum(plan.decisionsApplied);
  const actualBackupChecksum = computeSnapshotChecksum(plan.backupSnapshot, plan.unitsSnapshot);
  const expectedIntegrity = computePlanIntegrityHash({
    version: plan.version,
    idempotencyKey: plan.idempotencyKey,
    sourceChecksum: plan.sourceChecksum,
    unitsChecksum: plan.unitsChecksum,
    decisionsChecksum: plan.decisionsChecksum,
    canApply: plan.canApply,
    blockReason: plan.blockReason,
    unresolvedBlockerIds: (plan.unresolvedBlockers || []).map((b) => b.id),
    operations: plan.operations || [],
  });
  if (
    actualUnitsChecksum !== plan.unitsChecksum ||
    actualDecisionsChecksum !== plan.decisionsChecksum ||
    actualBackupChecksum !== plan.sourceChecksum ||
    expectedIntegrity !== plan.planIntegrityHash
  ) {
    return {
      ok: false,
      code: 'plan_integrity_failed',
      messageSv: 'Migreringsplanen, backupen eller beslutsunderlaget har manipulerats sedan torrköra-planen genererades.',
    };
  }

  // 2. Verify full canonical checksum against live input snapshot + units
  const currentChecksum = computeSnapshotChecksum(snapshot, plan.unitsSnapshot);
  if (currentChecksum !== plan.sourceChecksum) {
    return {
      ok: false,
      code: 'checksum_mismatch',
      messageSv: 'Underlaget har ändrats sedan torrköra-planen skapades — generera en ny plan.',
    };
  }

  // 3. Reject non-GO plan
  if (!plan.canApply || plan.unresolvedBlockers.length > 0) {
    return {
      ok: false,
      code: 'unresolved_manual_decisions',
      messageSv: `Migreringen stoppades: ${plan.unresolvedBlockers.length} olösta eller ogiltiga beslut kvarstår.`,
      unresolvedCount: plan.unresolvedBlockers.length,
    };
  }

  // 4. Independent full re-validation from scratch (zero trust in precomputed plan flags)
  const revalidatedPlan = createDryRunMigrationPlan(snapshot, plan.unitsSnapshot, plan.decisionsApplied, plan.createdAt);
  if (!revalidatedPlan.canApply || revalidatedPlan.sourceChecksum !== plan.sourceChecksum) {
    return {
      ok: false,
      code: revalidatedPlan.blockReason === 'already_migrated' ? 'already_migrated' : 'plan_integrity_failed',
      messageSv: 'Oberoende omvalidering av migreringsplanen misslyckades — körningen avbröts.',
      unresolvedCount: revalidatedPlan.unresolvedBlockers.length,
    };
  }

  // 5. Execute transform & run full post-migration integrity check before returning ok=true
  const { migratedSnapshot, appliedOperationsCount } = executeMigrationTransform(
    snapshot,
    plan.unitsSnapshot,
    plan.decisionsApplied,
    revalidatedPlan.report,
    {
      version: plan.version,
      idempotencyKey: plan.idempotencyKey,
      appliedAt: nowIso || new Date().toISOString(),
    }
  );
  const postFailures = verifyMigratedSnapshotIntegrity(snapshot, migratedSnapshot, plan.unitsSnapshot);
  if (postFailures.length > 0) {
    return {
      ok: false,
      code: 'post_migration_integrity_failed',
      messageSv: `Efterkontroll stoppade migreringen: ${postFailures.length} integritetsfel upptäcktes.`,
      unresolvedCount: postFailures.length,
    };
  }

  return {
    ok: true,
    migratedSnapshot,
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
  archivedSharedKpiSeries?: ArchivedSharedKpiSeries[];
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
    archivedSharedKpiSeries,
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
      archivedSharedKpiSeries,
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
