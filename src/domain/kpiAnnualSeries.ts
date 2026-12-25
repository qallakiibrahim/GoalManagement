// Isolated Additive KPI Annual Series Service (Option A: workspaces/{workspaceId}/kpis/{kpiId}/series/{year})
//
// SECURITY & ISOLATION GUARANTEES:
// - Feature flag is OFF by default against live/published Firebase and hard-disabled in production builds.
// - Fail-closed: never activates on live workspaces (including Nordic Operations) or without explicit
//   isolated dev/staging/test capability + synthetic workspace prefix.
// - Zero live Firebase writes. Legacy parent KPI documents are NEVER mutated or overwritten.
// - Real RBAC, active non-revoked membership, tenant match, stable unit-ID authorization (NEVER display-name
//   label matching), and fail-closed shared-KPI classification are enforced on every operation.
//   UI role preview can NEVER escalate privileges.
// - Immutable legacy copy provenance (`legacyCopyProvenance` + `createdOrigin`) is separated from latest
//   `sourceType`, verified bit-for-bit against all 12 legacy values/targets on create, and preserved untouched
//   when another authorized user logs later months.
// - Real read-validate-write transaction checks both document `version` and exact per-month `monthRevisions[0..11]`
//   so stale writes can never overwrite newer values on the same or other months.
// - Rollback via disabling the flag immediately restores untouched bit-for-bit legacy reads while
//   preserving any already-recorded annual series documents intact for future re-activation.

import type {
  KpiAnnualSeriesSourceType,
  KpiLegacyCopyProvenance,
  KpiLegacyReference,
  KpiMetric,
  SafeQmsRole,
  StrategicGoal,
  WorkspaceDoc,
  WorkspaceMember,
} from '../types/safeqms';
import { parseExplicitFourDigitYear } from './reportingPeriod';
import type { ParsedCsvRecord } from './syncEngine';

export const ISOLATED_KPI_SERIES_WORKSPACE_PREFIX = 'synth-kpi-series-';
export const ISOLATED_KPI_SERIES_STORAGE_PREFIX = 'safeqms_isolated_kpi_series_v1:';
export const KPI_UNIT_SCOPE_PREFIX = 'unit:';
export const VALID_KPI_DIRECTIONS = ['higher', 'lower', 'range'] as const;

export interface KpiUnitScopeOption {
  value: string;
  label: string;
  unitId?: string;
}

export interface KpiAnnualSeriesDoc {
  /** Must equal `year` and Firestore doc ID `seriesYear` (4-digit string, e.g. '2029'). */
  id: string;
  year: string;
  workspaceId: string;
  kpiId: string;
  ownerUid: string;
  memberUids: string[];
  direction: KpiMetric['direction'];
  /** Exact 12 monthly actual slots (Jan=0..Dec=11). Strictly distinguishes numeric 0 from null. */
  values: Array<number | null>;
  /** Exact 12 monthly target slots (Jan=0..Dec=11). Strictly distinguishes numeric 0 from null. */
  targets: Array<number | null>;
  /** Immutable creation origin (`direct_entry` | `csv_import` | `human_confirmed_legacy_copy`). */
  createdOrigin: KpiAnnualSeriesSourceType;
  /** Most recent write source (`direct_entry` | `csv_import`; `human_confirmed_legacy_copy` only on create). */
  sourceType: KpiAnnualSeriesSourceType;
  sourceLabel: string;
  sourceUpdated: string;
  /**
   * Strictly immutable legacy-copy provenance, present ONLY when `createdOrigin === 'human_confirmed_legacy_copy'`.
   * Preserved untouched across subsequent edits by other authorized users.
   */
  legacyCopyProvenance?: KpiLegacyCopyProvenance;
  /** Optimistic concurrency version (>= 1), incremented atomically on every update. */
  version: number;
  /** Per-month revision counters (exact length 12) enforcing per-month concurrency & stale-write protection. */
  monthRevisions: number[];
  /** Explicit server-authoritative scope metadata snapshot (never client-spoofed). */
  isSharedAcrossScopes: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByUid: string;
}

export interface KpiAnnualSeriesAuthContext {
  /** Real authenticated principal UID (never client-spoofed or preview-derived). */
  uid: string | null;
  emailVerified: boolean;
  /** Real workspace member record (authoritative role & assignedUnitIds, never UI previewRole). */
  member: WorkspaceMember | null;
  /** Optional UI preview role — can ONLY restrict UI/writes when previewing a lower role, NEVER escalate. */
  uiPreviewRole?: SafeQmsRole | null;
}

export interface KpiAnnualSeriesFlagOptions {
  /** Explicit synthetic sandbox capability (only honored for synth-kpi-series-* workspaces). */
  isolatedSyntheticSandbox?: boolean;
  sandboxFlagEnabled?: boolean;
  workspaceId?: string | null;
}

export interface KpiSharedScopeInfo {
  /** Authoritative fail-closed shared flag (true if shared OR missing/ambivalent metadata). */
  isSharedAcrossScopes: boolean;
  /** True ONLY when parent KPI explicitly declares `isSharedAcrossScopes === false` and linked goals do not span multiple units/scopes. */
  explicitlyVerifiedNonShared: boolean;
  ownerUnitId: string | null;
  linkedGoalIds: string[];
  linkedScopes: string[];
  linkedUnitIds: string[];
  primaryScope: string;
}

export type KpiSeriesErrorCode =
  | 'feature_disabled'
  | 'unauthenticated'
  | 'email_not_verified'
  | 'tenant_mismatch'
  | 'not_workspace_member'
  | 'membership_revoked'
  | 'forbidden_role'
  | 'forbidden_scope'
  | 'shared_kpi_restricted'
  | 'ambiguous_scope_metadata'
  | 'invalid_shared_flag'
  | 'invalid_id'
  | 'invalid_year'
  | 'invalid_month'
  | 'invalid_value'
  | 'invalid_target'
  | 'invalid_direction'
  | 'invalid_array_length'
  | 'kpi_not_found'
  | 'confirmation_required'
  | 'no_legacy_values'
  | 'forged_legacy_copy'
  | 'immutable_provenance_violation'
  | 'invalid_month_revisions'
  | 'conflict_year_exists'
  | 'conflict_concurrent_write'
  | 'classification_conflict'
  | 'delete_denied';

export interface KpiSeriesResult<T = KpiAnnualSeriesDoc> {
  ok: boolean;
  data?: T;
  errorCode?: KpiSeriesErrorCode;
  message?: string;
  conflictedMonths?: number[];
  currentVersion?: number;
}

export interface KpiLegacyCopyPreview {
  kpiId: string;
  kpiName: string;
  unit: string;
  direction: KpiMetric['direction'];
  targetYear: string;
  values: Array<number | null>;
  targets: Array<number | null>;
  measuredMonthCount: number;
  targetMonthCount: number;
  alreadyExistsForYear: boolean;
  hasLegacyValues: boolean;
  isSharedAcrossScopes: boolean;
  sharedScopeNames: string[];
  legacyDocRemainsReadOnly: true;
  canConfirm: boolean;
  blockedReason?: string;
}

export interface KpiSeriesStorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Fail-closed feature flag for isolated KPI annual series (Option A).
 * - ALWAYS returns false in Vite production builds (`import.meta.env.PROD === true`) and when `NODE_ENV === 'production'`.
 * - ALWAYS returns false by default against live/published Firebase workspaces (including Nordic Operations).
 * - Only returns true when explicitly enabled for an isolated synthetic workspace or dev/test opt-in.
 */
export function isKpiAnnualSeriesIsolatedEnabled(options: KpiAnnualSeriesFlagOptions = {}): boolean {
  const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env;

  // Hard production fail-closed guard
  if (metaEnv?.PROD === true) {
    return false;
  }
  if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'production') {
    return false;
  }

  const wsId = (options.workspaceId || '').trim();
  const isSyntheticWorkspace = wsId.startsWith(ISOLATED_KPI_SERIES_WORKSPACE_PREFIX);

  // Explicit synthetic sandbox capability (used in isolated tests and clearly marked dev sandbox workspaces)
  if (options.isolatedSyntheticSandbox === true) {
    if (options.sandboxFlagEnabled !== true) return false;
    return isSyntheticWorkspace;
  }

  // Browser Vite dev opt-in: requires BOTH dev mode, explicit env flag, AND synthetic workspace ID
  if (metaEnv?.DEV === true) {
    return metaEnv.VITE_ENABLE_KPI_ANNUAL_SERIES_ISOLATED === 'true' && isSyntheticWorkspace;
  }

  // Node/tsx isolated test runner opt-in
  if (typeof process !== 'undefined' && process.env) {
    return process.env.SAFEQMS_KPI_ANNUAL_SERIES_ISOLATED === '1' && isSyntheticWorkspace;
  }

  return false;
}

export function isValidFirestoreId(id: unknown): id is string {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export function isValidSeriesYear(year: unknown): year is string {
  return typeof year === 'string' && /^\d{4}$/.test(year.trim()) && year.trim() === year;
}

export function createEmptyTwelveSlots(): Array<number | null> {
  return Array.from({ length: 12 }, () => null);
}

export function createZeroMonthRevisions(): number[] {
  return Array.from({ length: 12 }, () => 0);
}

export function normalizeTwelveSlotArray(
  raw: ReadonlyArray<number | null | undefined> | undefined
): Array<number | null> {
  return Array.from({ length: 12 }, (_, idx) => {
    const val = raw?.[idx];
    if (val === null || val === undefined) return null;
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    return null;
  });
}

export function validateTwelveSlotArray(
  arr: unknown,
  fieldKind: 'value' | 'target'
): { ok: true; normalized: Array<number | null> } | { ok: false; errorCode: KpiSeriesErrorCode; message: string } {
  if (!Array.isArray(arr) || arr.length !== 12) {
    return {
      ok: false,
      errorCode: 'invalid_array_length',
      message: `${fieldKind === 'value' ? 'values' : 'targets'} must contain exactly 12 monthly slots`,
    };
  }
  const normalized: Array<number | null> = [];
  for (let i = 0; i < 12; i++) {
    const entry = arr[i];
    if (entry === null) {
      normalized.push(null);
      continue;
    }
    if (typeof entry !== 'number' || !Number.isFinite(entry)) {
      return {
        ok: false,
        errorCode: fieldKind === 'value' ? 'invalid_value' : 'invalid_target',
        message: `Month ${i + 1} ${fieldKind} must be a finite number or null`,
      };
    }
    normalized.push(entry);
  }
  return { ok: true, normalized };
}

export function validateTwelveMonthRevisionsArray(
  arr: unknown
): { ok: true; normalized: number[] } | { ok: false; errorCode: KpiSeriesErrorCode; message: string } {
  if (!Array.isArray(arr) || arr.length !== 12) {
    return {
      ok: false,
      errorCode: 'invalid_month_revisions',
      message: 'monthRevisions must contain exactly 12 non-negative integers.',
    };
  }
  const normalized: number[] = [];
  for (let i = 0; i < 12; i++) {
    const entry = arr[i];
    if (typeof entry !== 'number' || !Number.isInteger(entry) || entry < 0) {
      return {
        ok: false,
        errorCode: 'invalid_month_revisions',
        message: `monthRevisions[${i}] must be a non-negative integer.`,
      };
    }
    normalized.push(entry);
  }
  return { ok: true, normalized };
}

export function validateSeriesDirection(direction: unknown): direction is KpiMetric['direction'] {
  return typeof direction === 'string' && (VALID_KPI_DIRECTIONS as readonly string[]).includes(direction);
}

export function hasAnyNumericMeasurement(values: ReadonlyArray<number | null | undefined> | undefined): boolean {
  if (!Array.isArray(values)) return false;
  return values.some((v) => v !== null && v !== undefined && typeof v === 'number' && Number.isFinite(v));
}

export function slotsEqualTwelve(
  a: ReadonlyArray<number | null>,
  b: ReadonlyArray<number | null>
): boolean {
  if (a.length !== 12 || b.length !== 12) return false;
  for (let i = 0; i < 12; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Returns the first unmeasured month index (0..11), treating numeric 0 as measured.
 * Returns -1 when all 12 monthly slots already contain numeric measurements.
 */
export function findNextUnmeasuredMonthIndex(values: ReadonlyArray<number | null | undefined> | undefined): number {
  for (let i = 0; i < 12; i++) {
    const v = values?.[i];
    if (v === null || v === undefined || typeof v !== 'number' || !Number.isFinite(v)) {
      return i;
    }
  }
  return -1;
}

/**
 * Analyzes KPI scope/unit sharing fail-closed:
 * - Only when parent KPI explicitly sets `isSharedAcrossScopes === false` AND linked goals do not span
 *   multiple goals, multiple display scopes, or multiple stable unitIds is `explicitlyVerifiedNonShared` true.
 * - Missing `isSharedAcrossScopes` defaults FAIL-CLOSED to `isSharedAcrossScopes: true` (matching draft Firestore rules).
 */
export function analyzeKpiScopeSharing(
  kpi: Pick<KpiMetric, 'id' | 'isSharedAcrossScopes' | 'ownerUnitId'>,
  goals: ReadonlyArray<Pick<StrategicGoal, 'id' | 'kpi' | 'level' | 'unitId'>>
): KpiSharedScopeInfo {
  const linked = goals.filter((g) => g.kpi === kpi.id);
  const linkedGoalIds = linked.map((g) => g.id);
  const linkedScopes = Array.from(
    new Set(linked.map((g) => (g.level || '').trim()).filter(Boolean))
  );
  const linkedUnitIds = Array.from(
    new Set(linked.map((g) => (g.unitId || '').trim()).filter(Boolean))
  );

  const multiGoalOrScope = linked.length > 1 || linkedScopes.length > 1 || linkedUnitIds.length > 1;
  const ownerUnitId = isValidFirestoreId(kpi.ownerUnitId) ? kpi.ownerUnitId : null;

  // Fail-closed: parent KPI MUST explicitly declare boolean `false` (missing/undefined/true -> treated as shared/restricted).
  const parentExplicitlyFalse = kpi.isSharedAcrossScopes === false;
  const explicitlyVerifiedNonShared = parentExplicitlyFalse && !multiGoalOrScope;
  const isSharedAcrossScopes = !explicitlyVerifiedNonShared;

  const primaryScope =
    linkedScopes.find((s) => s !== 'Organization') || linkedScopes[0] || 'Organization';

  return {
    isSharedAcrossScopes,
    explicitlyVerifiedNonShared,
    ownerUnitId,
    linkedGoalIds,
    linkedScopes,
    linkedUnitIds,
    primaryScope,
  };
}

/**
 * Authoritative RBAC, tenant, membership, stable unit-ID, and shared-KPI authorization guard.
 * Strictly consistent with `tests/hierarchy-emulator/firestore.kpi-series.draft.rules`:
 * - Evaluates the REAL authenticated principal & workspace membership (UI preview can NEVER escalate rights).
 * - Revoked members are ALWAYS denied (even if workspace ownerUid matches).
 * - Department director requires:
 *   1. Explicit verified non-shared parent KPI (`isSharedAcrossScopes === false` and single goal/unit).
 *   2. Valid stable `kpi.ownerUnitId` (NEVER display-name matching on assignedDepartment/primaryScope).
 *   3. Non-empty `member.assignedUnitIds` containing `kpi.ownerUnitId`.
 *   4. No conflicting goal `unitId` mismatch.
 * - Rejects any client-spoofed `claimedIsSharedAcrossScopes` contradicting authoritative classification.
 */
export function authorizeWorkspaceRead(params: {
  auth: KpiAnnualSeriesAuthContext;
  workspace: Pick<WorkspaceDoc, 'id' | 'ownerUid' | 'memberUids'> | null;
  requestedWorkspaceId?: string;
}):
  | { ok: true; effectiveRole: SafeQmsRole; isOrgWideReader: boolean; assignedUnitIds: string[] }
  | { ok: false; errorCode: KpiSeriesErrorCode; message: string } {
  const { auth, workspace, requestedWorkspaceId } = params;

  if (!auth.uid || !isValidFirestoreId(auth.uid)) {
    return { ok: false, errorCode: 'unauthenticated', message: 'Authentication is required.' };
  }
  if (!auth.emailVerified) {
    return { ok: false, errorCode: 'email_not_verified', message: 'Verified email is required.' };
  }
  if (!workspace || !isValidFirestoreId(workspace.id)) {
    return { ok: false, errorCode: 'tenant_mismatch', message: 'Invalid workspace context.' };
  }
  if (requestedWorkspaceId && requestedWorkspaceId !== workspace.id) {
    return { ok: false, errorCode: 'tenant_mismatch', message: 'Cross-tenant workspace access is blocked.' };
  }

  const isListedMember =
    workspace.ownerUid === auth.uid ||
    (Array.isArray(workspace.memberUids) && workspace.memberUids.includes(auth.uid));

  if (!isListedMember) {
    return { ok: false, errorCode: 'not_workspace_member', message: 'User is not a member of this workspace.' };
  }

  if (auth.member) {
    if (auth.member.workspaceId !== workspace.id || auth.member.uid !== auth.uid) {
      return { ok: false, errorCode: 'tenant_mismatch', message: 'Member record does not match workspace/user.' };
    }
    if (auth.member.revoked === true) {
      return { ok: false, errorCode: 'membership_revoked', message: 'Workspace membership has been revoked.' };
    }
  } else if (workspace.ownerUid !== auth.uid) {
    return { ok: false, errorCode: 'membership_revoked', message: 'No active workspace membership record found.' };
  }

  const realRole: SafeQmsRole =
    auth.member?.safeqmsRole || (workspace.ownerUid === auth.uid ? 'Administratör' : 'Basic user');

  const assignedUnitIds = Array.isArray(auth.member?.assignedUnitIds)
    ? auth.member.assignedUnitIds.filter((id) => isValidFirestoreId(id))
    : [];

  const isOrgWideReader =
    realRole === 'Administratör' || realRole === 'General director' || realRole === 'QMS auditor';

  return { ok: true, effectiveRole: realRole, isOrgWideReader, assignedUnitIds };
}

export function canPrincipalReadGoal(params: {
  auth: KpiAnnualSeriesAuthContext;
  workspace: Pick<WorkspaceDoc, 'id' | 'ownerUid' | 'memberUids'> | null;
  goal: Pick<StrategicGoal, 'id' | 'workspaceId' | 'level' | 'unitId' | 'approval'>;
}): boolean {
  const { auth, workspace, goal } = params;
  const wsAuth = authorizeWorkspaceRead({ auth, workspace });
  if (!wsAuth.ok) return false;
  if (goal.workspaceId && workspace && goal.workspaceId !== workspace.id) return false;
  if (wsAuth.isOrgWideReader) return true;
  if (wsAuth.effectiveRole === 'Basic user' && goal.approval !== 'Approved') return false;
  if (goal.unitId && isValidFirestoreId(goal.unitId)) {
    return wsAuth.assignedUnitIds.includes(goal.unitId);
  }
  return false;
}

export function canPrincipalReadKpi(params: {
  auth: KpiAnnualSeriesAuthContext;
  workspace: Pick<WorkspaceDoc, 'id' | 'ownerUid' | 'memberUids'> | null;
  kpi: Pick<KpiMetric, 'id' | 'workspaceId' | 'isSharedAcrossScopes' | 'ownerUnitId'>;
  goals: ReadonlyArray<Pick<StrategicGoal, 'id' | 'kpi' | 'level' | 'unitId'>>;
}): boolean {
  const { auth, workspace, kpi, goals } = params;
  const wsAuth = authorizeWorkspaceRead({ auth, workspace });
  if (!wsAuth.ok) return false;
  if (workspace && kpi.workspaceId !== workspace.id) return false;
  if (wsAuth.isOrgWideReader) return true;
  if (wsAuth.assignedUnitIds.length === 0) return false;

  const scopeInfo = analyzeKpiScopeSharing(kpi, goals);
  if (scopeInfo.ownerUnitId && wsAuth.assignedUnitIds.includes(scopeInfo.ownerUnitId)) {
    return true;
  }
  if (scopeInfo.isSharedAcrossScopes) {
    return scopeInfo.linkedUnitIds.some((uId) => wsAuth.assignedUnitIds.includes(uId));
  }
  return false;
}

export function matchesUnitOrLegacyScope(params: {
  activeScope: string;
  level?: string;
  unitId?: string;
  ownerUnitId?: string;
  linkedUnitIds?: ReadonlyArray<string>;
}): boolean {
  const { activeScope, level, unitId, ownerUnitId, linkedUnitIds } = params;
  if (activeScope === 'Organization') return true;
  if (activeScope.startsWith(KPI_UNIT_SCOPE_PREFIX)) {
    const targetUnitId = activeScope.slice(KPI_UNIT_SCOPE_PREFIX.length);
    if (!targetUnitId) return false;
    if (unitId && unitId === targetUnitId) return true;
    if (ownerUnitId && ownerUnitId === targetUnitId) return true;
    if (linkedUnitIds && linkedUnitIds.includes(targetUnitId)) return true;
    return false;
  }
  return Boolean(level && level === activeScope);
}

export function buildAllowedUnitScopeOptions(params: {
  auth: KpiAnnualSeriesAuthContext;
  workspace: Pick<WorkspaceDoc, 'id' | 'ownerUid' | 'memberUids'> | null;
  members: ReadonlyArray<WorkspaceMember>;
  goals: ReadonlyArray<Pick<StrategicGoal, 'id' | 'level' | 'unitId'>>;
  kpis: ReadonlyArray<Pick<KpiMetric, 'id' | 'ownerUnitId'>>;
  unitLabels?: Readonly<Record<string, string>>;
}): { deniedReason: string | null; options: KpiUnitScopeOption[] } {
  const { auth, workspace, members, goals, kpis, unitLabels = {} } = params;
  const wsAuth = authorizeWorkspaceRead({ auth, workspace });
  if (!wsAuth.ok) {
    return { deniedReason: wsAuth.message, options: [] };
  }

  const labelByUnitId = new Map<string, string>();
  for (const [uId, lbl] of Object.entries(unitLabels)) {
    if (isValidFirestoreId(uId) && lbl.trim()) labelByUnitId.set(uId, lbl.trim());
  }
  for (const m of members) {
    if (m.revoked) continue;
    const ids = Array.isArray(m.assignedUnitIds) ? m.assignedUnitIds : [];
    if (ids.length === 1 && isValidFirestoreId(ids[0]) && !labelByUnitId.has(ids[0])) {
      const site = (m.assignedSite || '').trim();
      const dept = (m.assignedDepartment || '').replace(/^Department:\s*/i, '').trim();
      const composed = [site, dept].filter(Boolean).join(' · ');
      if (composed) labelByUnitId.set(ids[0], `${composed} (${ids[0]})`);
    }
  }
  for (const g of goals) {
    if (g.unitId && isValidFirestoreId(g.unitId) && !labelByUnitId.has(g.unitId)) {
      const dept = (g.level || '').replace(/^Department:\s*/i, '').trim();
      labelByUnitId.set(g.unitId, dept ? `${dept} (${g.unitId})` : g.unitId);
    }
  }
  for (const k of kpis) {
    if (k.ownerUnitId && isValidFirestoreId(k.ownerUnitId) && !labelByUnitId.has(k.ownerUnitId)) {
      labelByUnitId.set(k.ownerUnitId, k.ownerUnitId);
    }
  }

  const allUnitIds = Array.from(labelByUnitId.keys()).sort();

  if (wsAuth.isOrgWideReader) {
    const opts: KpiUnitScopeOption[] = [
      { value: 'Organization', label: 'Organization (alla enheter)' },
      ...allUnitIds.map((uId) => ({
        value: `${KPI_UNIT_SCOPE_PREFIX}${uId}`,
        label: labelByUnitId.get(uId) || uId,
        unitId: uId,
      })),
    ];
    return { deniedReason: null, options: opts };
  }

  const grantedUnitIds = wsAuth.assignedUnitIds.filter((uId) => isValidFirestoreId(uId));
  const opts: KpiUnitScopeOption[] = grantedUnitIds.map((uId) => ({
    value: `${KPI_UNIT_SCOPE_PREFIX}${uId}`,
    label: labelByUnitId.get(uId) || uId,
    unitId: uId,
  }));
  return { deniedReason: null, options: opts };
}

export function authorizeKpiSeriesAccess(params: {
  action: 'read' | 'write' | 'copy_legacy' | 'delete';
  auth: KpiAnnualSeriesAuthContext;
  workspace: Pick<WorkspaceDoc, 'id' | 'ownerUid' | 'memberUids'> | null;
  kpi: Pick<
    KpiMetric,
    'id' | 'workspaceId' | 'ownerUid' | 'memberUids' | 'direction' | 'isSharedAcrossScopes' | 'ownerUnitId'
  > | null;
  goals: ReadonlyArray<Pick<StrategicGoal, 'id' | 'kpi' | 'level' | 'unitId'>>;
  requestedWorkspaceId?: string;
  claimedIsSharedAcrossScopes?: boolean;
}): { ok: true; effectiveRole: SafeQmsRole; scopeInfo: KpiSharedScopeInfo } | { ok: false; errorCode: KpiSeriesErrorCode; message: string } {
  const { action, auth, workspace, kpi, goals, requestedWorkspaceId, claimedIsSharedAcrossScopes } = params;

  if (action === 'delete') {
    return {
      ok: false,
      errorCode: 'delete_denied',
      message: 'Deleting KPI annual series documents is prohibited to preserve audit history.',
    };
  }

  const wsAuth = authorizeWorkspaceRead({ auth, workspace, requestedWorkspaceId });
  if (!wsAuth.ok) return wsAuth;

  if (!kpi || !isValidFirestoreId(kpi.id)) {
    return { ok: false, errorCode: 'kpi_not_found', message: 'Target KPI not found.' };
  }
  if (kpi.workspaceId !== workspace!.id) {
    return { ok: false, errorCode: 'tenant_mismatch', message: 'KPI does not belong to the active workspace.' };
  }

  const realRole = wsAuth.effectiveRole;
  const scopeInfo = analyzeKpiScopeSharing(kpi, goals);

  if (action === 'read') {
    if (!wsAuth.isOrgWideReader) {
      const canRead = canPrincipalReadKpi({ auth, workspace, kpi, goals });
      if (!canRead) {
        return {
          ok: false,
          errorCode: 'forbidden_scope',
          message: `KPI ${kpi.id} is outside principal's authorized unit grants (${wsAuth.assignedUnitIds.join(', ') || 'none'}).`,
        };
      }
    }
    return { ok: true, effectiveRole: realRole, scopeInfo };
  }

  // Reject any forged client-side shared flag contradicting authoritative parent/scope metadata
  if (
    claimedIsSharedAcrossScopes !== undefined &&
    claimedIsSharedAcrossScopes !== scopeInfo.isSharedAcrossScopes
  ) {
    return {
      ok: false,
      errorCode: 'invalid_shared_flag',
      message: `Client-supplied isSharedAcrossScopes (${String(claimedIsSharedAcrossScopes)}) does not match authoritative KPI classification (${String(scopeInfo.isSharedAcrossScopes)}).`,
    };
  }

  // Defense-in-depth: if an admin is actively previewing a read-only role (Auditor / Basic user) in UI,
  // block writes during preview too — AND never let preview escalate a non-admin!
  if (auth.uiPreviewRole === 'Auditor' || auth.uiPreviewRole === 'Basic user') {
    return {
      ok: false,
      errorCode: 'forbidden_role',
      message: `Write blocked while previewing read-only role (${auth.uiPreviewRole}).`,
    };
  }

  if (realRole === 'Auditor' || realRole === 'Basic user') {
    return {
      ok: false,
      errorCode: 'forbidden_role',
      message: `Role "${realRole}" has read-only KPI access.`,
    };
  }

  const isLeadershipOrAdmin =
    realRole === 'Administratör' || realRole === 'General director' || realRole === 'QMS auditor';

  if (isLeadershipOrAdmin) {
    return { ok: true, effectiveRole: realRole, scopeInfo };
  }

  if (realRole === 'Department director') {
    // 1. Fail-closed on missing/ambivalent shared flag
    if (typeof kpi.isSharedAcrossScopes !== 'boolean') {
      return {
        ok: false,
        errorCode: 'ambiguous_scope_metadata',
        message:
          'Parent KPI is missing explicit isSharedAcrossScopes classification; single-unit write denied (fail-closed).',
      };
    }

    // 2. Fail-closed on shared multi-scope KPIs
    if (!scopeInfo.explicitlyVerifiedNonShared) {
      return {
        ok: false,
        errorCode: 'shared_kpi_restricted',
        message: 'Shared multi-scope KPI series cannot be edited by a single-department role (fail-closed).',
      };
    }

    // 3. Fail-closed stable unit-ID requirement (NEVER falls back to assignedDepartment/assignedSite labels!)
    if (!scopeInfo.ownerUnitId) {
      return {
        ok: false,
        errorCode: 'ambiguous_scope_metadata',
        message:
          'Parent KPI lacks a verified stable ownerUnitId; display-label matching is prohibited (fail-closed).',
      };
    }

    const assignedUnitIds = Array.isArray(auth.member?.assignedUnitIds)
      ? auth.member.assignedUnitIds.filter((id) => isValidFirestoreId(id))
      : [];

    if (assignedUnitIds.length === 0) {
      return {
        ok: false,
        errorCode: 'forbidden_scope',
        message: 'Department director has no explicit stable assignedUnitIds grant.',
      };
    }

    if (!assignedUnitIds.includes(scopeInfo.ownerUnitId)) {
      return {
        ok: false,
        errorCode: 'forbidden_scope',
        message: `KPI ownerUnitId (${scopeInfo.ownerUnitId}) is outside director's assigned unit grants (${assignedUnitIds.join(', ')}).`,
      };
    }

    // 4. Fail-closed consistency check if linked goal carries a conflicting unitId
    if (
      scopeInfo.linkedUnitIds.length > 0 &&
      (scopeInfo.linkedUnitIds.length !== 1 || scopeInfo.linkedUnitIds[0] !== scopeInfo.ownerUnitId)
    ) {
      return {
        ok: false,
        errorCode: 'ambiguous_scope_metadata',
        message: `Linked goal unitId (${scopeInfo.linkedUnitIds.join(', ')}) conflicts with KPI ownerUnitId (${scopeInfo.ownerUnitId}).`,
      };
    }

    return { ok: true, effectiveRole: realRole, scopeInfo };
  }

  return { ok: false, errorCode: 'forbidden_role', message: 'Role is not authorized to modify KPI series.' };
}

/**
 * Validates a series document state transition (`prev -> next`) with 1:1 parity against
 * `tests/hierarchy-emulator/firestore.kpi-series.draft.rules`:
 * - Exact 12-slot numeric/null arrays and valid direction matching parent KPI.
 * - Authoritative `isSharedAcrossScopes` match (no client spoofing).
 * - Immutable `createdOrigin`, `createdAt`, `id`, `year`, `workspaceId`, `kpiId`, `ownerUid`.
 * - Immutable `legacyCopyProvenance`:
 *   - On `human_confirmed_legacy_copy` create: exact 12-slot match against parent legacy KPI values & targets,
 *     at least one non-null legacy entry, `confirmedByUid === actorUid`, `copiedFromLegacyKpiId === kpi.id`.
 *   - On `direct_entry`/`csv_import` create: `legacyCopyProvenance` MUST NOT exist.
 *   - On `update`: `sourceType` MUST be `'direct_entry'` or `'csv_import'`, and `legacyCopyProvenance`
 *     cannot be added, modified, or removed.
 * - Real per-month concurrency protection:
 *   - On `create`: `version === 1`; each month `i` has `monthRevisions[i] === (val==null && tgt==null ? 0 : 1)`.
 *   - On `update`: `version === prev.version + 1`; at least one month value or target changed;
 *     every changed month `i` has `next.monthRevisions[i] === prev.monthRevisions[i] + 1`;
 *     every unchanged month `i` has `next.monthRevisions[i] === prev.monthRevisions[i]`.
 */
export function validateSeriesTransition(params: {
  prev: KpiAnnualSeriesDoc | null;
  next: KpiAnnualSeriesDoc;
  legacyKpi: Pick<
    KpiMetric,
    'id' | 'workspaceId' | 'ownerUid' | 'direction' | 'values' | 'targets' | 'isSharedAcrossScopes' | 'ownerUnitId'
  >;
  goals: ReadonlyArray<Pick<StrategicGoal, 'id' | 'kpi' | 'level' | 'unitId'>>;
  actorUid: string;
}): { ok: true } | { ok: false; errorCode: KpiSeriesErrorCode; message: string; conflictedMonths?: number[] } {
  const { prev, next, legacyKpi, goals, actorUid } = params;

  if (!isValidSeriesYear(next.year) || next.id !== next.year) {
    return { ok: false, errorCode: 'invalid_year', message: 'Series id and year must be an identical 4-digit year.' };
  }
  if (next.workspaceId !== legacyKpi.workspaceId || next.kpiId !== legacyKpi.id) {
    return { ok: false, errorCode: 'tenant_mismatch', message: 'Series workspaceId/kpiId must match parent KPI.' };
  }
  if (!validateSeriesDirection(next.direction) || next.direction !== legacyKpi.direction) {
    return { ok: false, errorCode: 'invalid_direction', message: 'Series direction must match parent KPI direction.' };
  }
  if (next.updatedByUid !== actorUid) {
    return { ok: false, errorCode: 'unauthenticated', message: 'updatedByUid must match authenticated actor.' };
  }

  const valCheck = validateTwelveSlotArray(next.values, 'value');
  if (!valCheck.ok) return valCheck;
  const tgtCheck = validateTwelveSlotArray(next.targets, 'target');
  if (!tgtCheck.ok) return tgtCheck;
  const revCheck = validateTwelveMonthRevisionsArray(next.monthRevisions);
  if (!revCheck.ok) return revCheck;

  const scopeInfo = analyzeKpiScopeSharing(legacyKpi, goals);
  if (next.isSharedAcrossScopes !== scopeInfo.isSharedAcrossScopes) {
    return {
      ok: false,
      errorCode: 'invalid_shared_flag',
      message: 'Series isSharedAcrossScopes must match authoritative parent KPI classification.',
    };
  }

  if (!prev) {
    // CREATE invariants
    if (next.version !== 1) {
      return { ok: false, errorCode: 'conflict_concurrent_write', message: 'New annual series must start at version 1.' };
    }
    if (next.ownerUid !== legacyKpi.ownerUid) {
      return { ok: false, errorCode: 'tenant_mismatch', message: 'Series ownerUid must match parent KPI ownerUid.' };
    }
    if (next.createdOrigin !== next.sourceType) {
      return {
        ok: false,
        errorCode: 'immutable_provenance_violation',
        message: 'createdOrigin must equal sourceType on initial creation.',
      };
    }

    // Per-month initial revision invariants
    for (let i = 0; i < 12; i++) {
      const expectedRev = next.values[i] === null && next.targets[i] === null ? 0 : 1;
      if (next.monthRevisions[i] !== expectedRev) {
        return {
          ok: false,
          errorCode: 'invalid_month_revisions',
          message: `Initial monthRevisions[${i}] must be ${expectedRev}, got ${next.monthRevisions[i]}.`,
          conflictedMonths: [i],
        };
      }
    }

    if (next.sourceType === 'human_confirmed_legacy_copy') {
      const prov = next.legacyCopyProvenance;
      if (
        !prov ||
        prov.copiedFromLegacyKpiId !== legacyKpi.id ||
        prov.confirmedByUid !== actorUid ||
        typeof prov.confirmedAt !== 'string' ||
        prov.confirmedAt.length < 10
      ) {
        return {
          ok: false,
          errorCode: 'forged_legacy_copy',
          message: 'human_confirmed_legacy_copy requires valid immutable legacyCopyProvenance stamped by actor.',
        };
      }
      const expectedLegacyValues = normalizeTwelveSlotArray(legacyKpi.values);
      const expectedLegacyTargets = normalizeTwelveSlotArray(legacyKpi.targets);
      if (
        !slotsEqualTwelve(next.values, expectedLegacyValues) ||
        !slotsEqualTwelve(next.targets, expectedLegacyTargets)
      ) {
        return {
          ok: false,
          errorCode: 'forged_legacy_copy',
          message: 'Legacy copy values and targets must match all 12 slots of the parent legacy KPI bit-for-bit.',
        };
      }
      if (!hasAnyNumericMeasurement(next.values) && !hasAnyNumericMeasurement(next.targets)) {
        return {
          ok: false,
          errorCode: 'no_legacy_values',
          message: 'Cannot create a legacy copy when parent legacy KPI has no numeric values or targets.',
        };
      }
    } else if (next.legacyCopyProvenance !== undefined) {
      return {
        ok: false,
        errorCode: 'forged_legacy_copy',
        message: 'legacyCopyProvenance is forbidden on non-legacy-copy creation.',
      };
    }

    return { ok: true };
  }

  // UPDATE invariants
  if (
    next.id !== prev.id ||
    next.year !== prev.year ||
    next.workspaceId !== prev.workspaceId ||
    next.kpiId !== prev.kpiId ||
    next.ownerUid !== prev.ownerUid ||
    next.createdAt !== prev.createdAt ||
    next.createdOrigin !== prev.createdOrigin ||
    next.isSharedAcrossScopes !== prev.isSharedAcrossScopes
  ) {
    return {
      ok: false,
      errorCode: 'immutable_provenance_violation',
      message: 'Immutable identity or creation provenance fields cannot be modified on update.',
    };
  }

  if (next.sourceType === 'human_confirmed_legacy_copy') {
    return {
      ok: false,
      errorCode: 'conflict_year_exists',
      message: 'Existing annual series cannot be updated with sourceType human_confirmed_legacy_copy.',
    };
  }

  // Strictly immutable legacyCopyProvenance
  const prevProvJson = prev.legacyCopyProvenance ? JSON.stringify(prev.legacyCopyProvenance) : null;
  const nextProvJson = next.legacyCopyProvenance ? JSON.stringify(next.legacyCopyProvenance) : null;
  if (prevProvJson !== nextProvJson) {
    return {
      ok: false,
      errorCode: 'immutable_provenance_violation',
      message: 'legacyCopyProvenance is strictly immutable and cannot be added, changed, or removed on update.',
    };
  }

  if (next.version !== prev.version + 1) {
    return {
      ok: false,
      errorCode: 'conflict_concurrent_write',
      message: `Expected version ${prev.version + 1}, received ${next.version}.`,
    };
  }

  const conflictedMonths: number[] = [];
  let changedSlots = 0;
  for (let i = 0; i < 12; i++) {
    const slotChanged = next.values[i] !== prev.values[i] || next.targets[i] !== prev.targets[i];
    if (slotChanged) {
      changedSlots++;
      if (next.monthRevisions[i] !== prev.monthRevisions[i] + 1) {
        conflictedMonths.push(i);
      }
    } else if (next.monthRevisions[i] !== prev.monthRevisions[i]) {
      conflictedMonths.push(i);
    }
  }

  if (conflictedMonths.length > 0) {
    return {
      ok: false,
      errorCode: 'conflict_concurrent_write',
      message: `Per-month revision mismatch on month(s): ${conflictedMonths.map((m) => m + 1).join(', ')}.`,
      conflictedMonths,
    };
  }

  if (changedSlots === 0) {
    return {
      ok: false,
      errorCode: 'invalid_month_revisions',
      message: 'Update must modify at least one monthly value or target.',
    };
  }

  return { ok: true };
}

/**
 * Shared read projection used by all KPI views, Daily Board, Overview, MyFocus, Bowling Chart,
 * CSV Import, AUTO-KPI, and Guided Board Meeting.
 *
 * - When `enabled === false` (default / live / rollback): returns the untouched legacy `KpiMetric` unchanged.
 * - When `enabled === true`:
 *   - If `series/{selectedYear}` exists: projects its explicit `year`, `values[0..11]`, `targets[0..11]`,
 *     keeping `legacyReference` read-only and separate.
 *   - If `series/{selectedYear}` does NOT exist: projects an EMPTY 12-slot series for `selectedYear`
 *     (`annualSeriesMode: 'empty_new_year'`), NEVER copying or guessing values from another year or legacy doc.
 */
export function projectKpiForSelectedYear(params: {
  legacyKpi: KpiMetric;
  selectedYear: string;
  goals: ReadonlyArray<Pick<StrategicGoal, 'id' | 'kpi' | 'level' | 'unitId'>>;
  enabled: boolean;
  seriesForKpi?: ReadonlyArray<KpiAnnualSeriesDoc>;
}): KpiMetric {
  const { legacyKpi, selectedYear, goals, enabled, seriesForKpi = [] } = params;
  const scopeInfo = analyzeKpiScopeSharing(legacyKpi, goals);

  if (!enabled) {
    // Rollback / live mode: return untouched legacy KPI without fabricating year or changing values.
    return {
      ...legacyKpi,
      isSharedAcrossScopes: scopeInfo.isSharedAcrossScopes,
      sharedScopeNames: scopeInfo.linkedScopes,
    };
  }

  const normalizedYear = parseExplicitFourDigitYear(selectedYear);
  if (!normalizedYear) {
    return {
      ...legacyKpi,
      annualSeriesMode: 'legacy_only',
      isSharedAcrossScopes: scopeInfo.isSharedAcrossScopes,
      sharedScopeNames: scopeInfo.linkedScopes,
    };
  }

  const availableSeriesYears = Array.from(
    new Set(seriesForKpi.map((s) => s.year).filter((y) => isValidSeriesYear(y)))
  ).sort();

  const legacyHasValues = hasAnyNumericMeasurement(legacyKpi.values);
  const legacyReference: KpiLegacyReference | null = legacyHasValues
    ? {
        values: normalizeTwelveSlotArray(legacyKpi.values),
        targets: normalizeTwelveSlotArray(legacyKpi.targets),
        source: legacyKpi.source,
        sourceUpdated: legacyKpi.sourceUpdated,
      }
    : null;

  const matching = seriesForKpi.find(
    (s) => s.workspaceId === legacyKpi.workspaceId && s.kpiId === legacyKpi.id && s.year === normalizedYear
  );

  if (matching) {
    return {
      ...legacyKpi,
      year: matching.year,
      values: normalizeTwelveSlotArray(matching.values),
      targets: normalizeTwelveSlotArray(matching.targets),
      source: matching.sourceLabel,
      sourceUpdated: matching.sourceUpdated,
      annualSeriesMode: 'existing_year_series',
      annualSeriesSourceType: matching.sourceType,
      annualSeriesCreatedOrigin: matching.createdOrigin,
      annualSeriesVersion: matching.version,
      availableSeriesYears,
      legacyCopyProvenance: matching.legacyCopyProvenance ? { ...matching.legacyCopyProvenance } : null,
      legacyReference,
      isSharedAcrossScopes: scopeInfo.isSharedAcrossScopes,
      sharedScopeNames: scopeInfo.linkedScopes,
    };
  }

  // New year starts EMPTY without fallback or guessing from legacy or other years!
  return {
    ...legacyKpi,
    year: normalizedYear,
    values: createEmptyTwelveSlots(),
    targets: createEmptyTwelveSlots(),
    source: '',
    sourceUpdated: '',
    annualSeriesMode: 'empty_new_year',
    annualSeriesSourceType: undefined,
    annualSeriesCreatedOrigin: undefined,
    annualSeriesVersion: 0,
    availableSeriesYears,
    legacyCopyProvenance: null,
    legacyReference,
    isSharedAcrossScopes: scopeInfo.isSharedAcrossScopes,
    sharedScopeNames: scopeInfo.linkedScopes,
  };
}

export function projectKpisForSelectedYear(params: {
  legacyKpis: ReadonlyArray<KpiMetric>;
  selectedYear: string;
  goals: ReadonlyArray<Pick<StrategicGoal, 'id' | 'kpi' | 'level' | 'unitId'>>;
  enabled: boolean;
  allSeries?: ReadonlyArray<KpiAnnualSeriesDoc>;
}): KpiMetric[] {
  const { legacyKpis, selectedYear, goals, enabled, allSeries = [] } = params;
  return legacyKpis.map((legacyKpi) =>
    projectKpiForSelectedYear({
      legacyKpi,
      selectedYear,
      goals,
      enabled,
      seriesForKpi: allSeries.filter((s) => s.kpiId === legacyKpi.id && s.workspaceId === legacyKpi.workspaceId),
    })
  );
}

/**
 * In-memory storage backend (for Node/tsx isolated tests without touching global browser storage).
 */
export function createMemorySeriesStorage(): KpiSeriesStorageBackend {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function defaultBrowserStorage(): KpiSeriesStorageBackend {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return createMemorySeriesStorage();
}

function seriesDocKey(kpiId: string, year: string): string {
  return `${kpiId}::${year}`;
}

function cloneSeriesDoc(doc: KpiAnnualSeriesDoc): KpiAnnualSeriesDoc {
  return {
    ...doc,
    memberUids: [...doc.memberUids],
    values: [...doc.values],
    targets: [...doc.targets],
    monthRevisions: [...doc.monthRevisions],
    ...(doc.legacyCopyProvenance ? { legacyCopyProvenance: { ...doc.legacyCopyProvenance } } : {}),
  };
}

/**
 * Isolated transactional store & write service for Option A (`workspaces/{wsId}/kpis/{kpiId}/series/{year}`).
 *
 * IMPORTANT: This is a local/in-memory test adapter — NOT a live Firebase/Firestore backend.
 * - Persists ONLY to isolated local/in-memory storage keyed by `synth-kpi-series-*` workspace ID.
 * - Never writes to live Firebase or mutates legacy parent KPI documents.
 * - Runs a real read-validate-write transaction (`runSeriesTransaction`) enforcing 1:1 parity with
 *   `tests/hierarchy-emulator/firestore.kpi-series.draft.rules` (RBAC, unit IDs, immutable legacy
 *   provenance, and exact per-month revision transitions).
 */
export class IsolatedKpiAnnualSeriesStore {
  private readonly workspaceId: string;
  private readonly storage: KpiSeriesStorageBackend;
  private readonly nowIso: () => string;
  private flagEnabled: boolean;
  private readonly listeners = new Set<() => void>();

  constructor(params: {
    workspaceId: string;
    flagEnabled?: boolean;
    storage?: KpiSeriesStorageBackend;
    nowIso?: () => string;
  }) {
    this.workspaceId = params.workspaceId;
    this.flagEnabled = Boolean(params.flagEnabled);
    this.storage = params.storage ?? defaultBrowserStorage();
    this.nowIso = params.nowIso ?? (() => new Date().toISOString());
  }

  private get storageKey(): string {
    return `${ISOLATED_KPI_SERIES_STORAGE_PREFIX}${this.workspaceId}`;
  }

  isEnabled(): boolean {
    return isKpiAnnualSeriesIsolatedEnabled({
      isolatedSyntheticSandbox: true,
      sandboxFlagEnabled: this.flagEnabled,
      workspaceId: this.workspaceId,
    });
  }

  /**
   * Toggle feature flag for clean rollback / re-activation testing.
   * Rollback NEVER deletes stored `series/{year}` documents — it makes them temporarily invisible
   * and falls back to untouched legacy parent KPIs until re-enabled.
   */
  setFlagEnabled(next: boolean): void {
    this.flagEnabled = Boolean(next);
    this.notify();
  }

  /** Clears ONLY this isolated synthetic sandbox's storage key (never touches anything else). */
  resetSandboxStorage(): void {
    this.storage.removeItem(this.storageKey);
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  private loadRawMap(): Record<string, KpiAnnualSeriesDoc> {
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, KpiAnnualSeriesDoc>;
      if (!parsed || typeof parsed !== 'object') return {};
      return parsed;
    } catch {
      return {};
    }
  }

  private saveRawMap(map: Record<string, KpiAnnualSeriesDoc>): void {
    this.storage.setItem(this.storageKey, JSON.stringify(map));
    this.notify();
  }

  /**
   * Returns all stored series documents for the active workspace when the flag is enabled,
   * or [] when rolled back / disabled (underlying stored documents remain intact).
   */
  listAllVisibleSeries(
    auth: KpiAnnualSeriesAuthContext,
    workspace: WorkspaceDoc | null
  ): KpiAnnualSeriesDoc[] {
    if (!this.isEnabled()) return [];
    if (!auth.uid || !auth.emailVerified || !workspace || workspace.id !== this.workspaceId) return [];
    if (auth.member) {
      if (auth.member.workspaceId !== workspace.id || auth.member.uid !== auth.uid) return [];
      if (auth.member.revoked === true) return [];
    } else if (workspace.ownerUid !== auth.uid) {
      return [];
    }
    const isMember =
      workspace.ownerUid === auth.uid ||
      (Array.isArray(workspace.memberUids) && workspace.memberUids.includes(auth.uid));
    if (!isMember) return [];
    const raw = this.loadRawMap();
    return Object.values(raw)
      .filter((d) => d.workspaceId === this.workspaceId)
      .map(cloneSeriesDoc);
  }

  /** Diagnostic/test inspection of persisted count independent of flag state (proves rollback retains data). */
  getPersistedSeriesCountRaw(): number {
    return Object.keys(this.loadRawMap()).length;
  }

  readSeries(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    kpi: KpiMetric | null;
    goals: ReadonlyArray<StrategicGoal>;
    year: string;
  }): KpiSeriesResult<KpiAnnualSeriesDoc | null> {
    if (!this.isEnabled()) {
      return { ok: false, errorCode: 'feature_disabled', message: 'Isolated KPI annual series flag is OFF.' };
    }
    if (!isValidSeriesYear(params.year)) {
      return { ok: false, errorCode: 'invalid_year', message: 'Year must be a 4-digit string (e.g. 2029).' };
    }
    const authz = authorizeKpiSeriesAccess({
      action: 'read',
      auth: params.auth,
      workspace: params.workspace,
      kpi: params.kpi,
      goals: params.goals,
      requestedWorkspaceId: this.workspaceId,
    });
    if (!authz.ok) return { ok: false, errorCode: authz.errorCode, message: authz.message };

    const map = this.loadRawMap();
    const existing = map[seriesDocKey(params.kpi!.id, params.year)];
    return { ok: true, data: existing ? cloneSeriesDoc(existing) : null };
  }

  /**
   * Real read-validate-write transaction primitive mirroring Firestore `runTransaction` + rules validation.
   * 1. READ: loads latest persisted snapshot for `(kpiId, year)` from storage.
   * 2. COMPUTE: runs caller's pure transition builder against the latest snapshot.
   * 3. VALIDATE: runs `authorizeKpiSeriesAccess` + `validateSeriesTransition` (exact 1:1 rule parity).
   * 4. CAS WRITE: verifies underlying raw snapshot was not modified between read and write, then commits atomically.
   */
  runSeriesTransaction(params: {
    action: 'write' | 'copy_legacy';
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    kpi: KpiMetric | null;
    goals: ReadonlyArray<StrategicGoal>;
    year: string;
    claimedIsSharedAcrossScopes?: boolean;
    computeNext: (
      prev: KpiAnnualSeriesDoc | null,
      ctx: { effectiveRole: SafeQmsRole; scopeInfo: KpiSharedScopeInfo; now: string; today: string }
    ) =>
      | { ok: true; nextDoc: KpiAnnualSeriesDoc; noOp?: false }
      | { ok: true; noOp: true; data: KpiAnnualSeriesDoc }
      | {
          ok: false;
          errorCode: KpiSeriesErrorCode;
          message: string;
          conflictedMonths?: number[];
          currentVersion?: number;
        };
  }): KpiSeriesResult<KpiAnnualSeriesDoc> {
    if (!this.isEnabled()) {
      return { ok: false, errorCode: 'feature_disabled', message: 'Isolated KPI annual series flag is OFF.' };
    }
    if (!isValidSeriesYear(params.year)) {
      return { ok: false, errorCode: 'invalid_year', message: 'Year must be a 4-digit string (e.g. 2029).' };
    }
    const authz = authorizeKpiSeriesAccess({
      action: params.action,
      auth: params.auth,
      workspace: params.workspace,
      kpi: params.kpi,
      goals: params.goals,
      requestedWorkspaceId: this.workspaceId,
      claimedIsSharedAcrossScopes: params.claimedIsSharedAcrossScopes,
    });
    if (!authz.ok) return { ok: false, errorCode: authz.errorCode, message: authz.message };

    const kpi = params.kpi!;
    if (!validateSeriesDirection(kpi.direction)) {
      return { ok: false, errorCode: 'invalid_direction', message: 'KPI direction must be higher, lower, or range.' };
    }

    // 1. READ
    const key = seriesDocKey(kpi.id, params.year);
    const mapBefore = this.loadRawMap();
    const prev = mapBefore[key] ? cloneSeriesDoc(mapBefore[key]) : null;
    const prevSerialized = prev ? JSON.stringify(prev) : null;

    // 2. COMPUTE
    const now = this.nowIso();
    const today = now.slice(0, 10);
    const computed = params.computeNext(prev, {
      effectiveRole: authz.effectiveRole,
      scopeInfo: authz.scopeInfo,
      now,
      today,
    });
    if (!computed.ok) {
      return {
        ok: false,
        errorCode: computed.errorCode,
        message: computed.message,
        conflictedMonths: computed.conflictedMonths,
        currentVersion: computed.currentVersion,
      };
    }
    if (computed.noOp) {
      return { ok: true, data: cloneSeriesDoc(computed.data) };
    }

    // 3. VALIDATE against full rules parity contract
    const transitionCheck = validateSeriesTransition({
      prev,
      next: computed.nextDoc,
      legacyKpi: kpi,
      goals: params.goals,
      actorUid: params.auth.uid!,
    });
    if (!transitionCheck.ok) {
      return {
        ok: false,
        errorCode: transitionCheck.errorCode,
        message: transitionCheck.message,
        conflictedMonths: transitionCheck.conflictedMonths,
        currentVersion: prev ? prev.version : 0,
      };
    }

    // 4. CAS CHECK + ATOMIC WRITE
    const mapAtCommit = this.loadRawMap();
    const latestAtCommit = mapAtCommit[key] ? JSON.stringify(mapAtCommit[key]) : null;
    if (latestAtCommit !== prevSerialized) {
      return {
        ok: false,
        errorCode: 'conflict_concurrent_write',
        message: `Concurrent modification detected during transaction commit for ${kpi.id} (${params.year}).`,
        currentVersion: mapAtCommit[key]?.version ?? 0,
      };
    }

    mapAtCommit[key] = cloneSeriesDoc(computed.nextDoc);
    this.saveRawMap(mapAtCommit);
    return { ok: true, data: cloneSeriesDoc(computed.nextDoc) };
  }

  /**
   * Direct raw-document submission through the exact rules-parity validation gate.
   * Used by negative security & concurrency tests to verify that forged payloads
   * (tampered legacy copy, mutated legacyCopyProvenance, spoofed isSharedAcrossScopes,
   * stale monthRevisions overwriting another writer's month) are rejected identically
   * to `firestore.kpi-series.draft.rules`.
   */
  submitRawSeriesWrite(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    kpi: KpiMetric | null;
    goals: ReadonlyArray<StrategicGoal>;
    year: string;
    doc: KpiAnnualSeriesDoc;
  }): KpiSeriesResult<KpiAnnualSeriesDoc> {
    return this.runSeriesTransaction({
      action: params.doc.sourceType === 'human_confirmed_legacy_copy' ? 'copy_legacy' : 'write',
      auth: params.auth,
      workspace: params.workspace,
      kpi: params.kpi,
      goals: params.goals,
      year: params.year,
      claimedIsSharedAcrossScopes: params.doc.isSharedAcrossScopes,
      computeNext: () => ({ ok: true, nextDoc: cloneSeriesDoc(params.doc) }),
    });
  }

  /**
   * Atomic read-validate-write transactional upsert for a single month (actual and/or target) in `series/{year}`.
   * - Creates `series/{year}` starting empty (12x null) if it does not exist yet — never guesses from legacy/other years.
   * - Strictly preserves `0` as numeric `0` (0 !== null).
   * - Detects concurrent write conflicts using `expectedVersion` and/or `expectedMonthRevision`.
   * - Preserves `createdOrigin` and immutable `legacyCopyProvenance` when another authorized user edits a copied series.
   */
  upsertMonth(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    kpi: KpiMetric | null;
    goals: ReadonlyArray<StrategicGoal>;
    year: string;
    monthIndex: number;
    actual?: number | null;
    target?: number | null;
    updateActual?: boolean;
    updateTarget?: boolean;
    sourceLabel?: string;
    expectedVersion?: number;
    expectedMonthRevision?: number;
    claimedIsSharedAcrossScopes?: boolean;
  }): KpiSeriesResult<KpiAnnualSeriesDoc> {
    if (!Number.isInteger(params.monthIndex) || params.monthIndex < 0 || params.monthIndex > 11) {
      return { ok: false, errorCode: 'invalid_month', message: 'Month index must be an integer 0..11.' };
    }

    const shouldUpdateActual = params.updateActual !== false;
    const shouldUpdateTarget = params.updateTarget !== false;

    if (shouldUpdateActual && params.actual !== null && params.actual !== undefined) {
      if (typeof params.actual !== 'number' || !Number.isFinite(params.actual)) {
        return { ok: false, errorCode: 'invalid_value', message: 'Actual must be a finite number or null.' };
      }
    }
    if (shouldUpdateTarget && params.target !== null && params.target !== undefined) {
      if (typeof params.target !== 'number' || !Number.isFinite(params.target)) {
        return { ok: false, errorCode: 'invalid_target', message: 'Target must be a finite number or null.' };
      }
    }

    return this.runSeriesTransaction({
      action: 'write',
      auth: params.auth,
      workspace: params.workspace,
      kpi: params.kpi,
      goals: params.goals,
      year: params.year,
      claimedIsSharedAcrossScopes: params.claimedIsSharedAcrossScopes,
      computeNext: (prev, { effectiveRole, scopeInfo, now, today }) => {
        const kpi = params.kpi!;
        const currentVersion = prev ? prev.version : 0;

        if (params.expectedVersion !== undefined && params.expectedVersion !== currentVersion) {
          return {
            ok: false,
            errorCode: 'conflict_concurrent_write',
            message: `Concurrent write conflict on ${kpi.id} (${params.year}): expected version ${params.expectedVersion}, found ${currentVersion}.`,
            currentVersion,
            conflictedMonths: [params.monthIndex],
          };
        }

        const prevMonthRev = prev ? prev.monthRevisions[params.monthIndex] ?? 0 : 0;
        if (params.expectedMonthRevision !== undefined && params.expectedMonthRevision !== prevMonthRev) {
          return {
            ok: false,
            errorCode: 'conflict_concurrent_write',
            message: `Concurrent month conflict on ${kpi.id} (${params.year}, month ${params.monthIndex + 1}). Reload latest values before saving.`,
            currentVersion,
            conflictedMonths: [params.monthIndex],
          };
        }

        const nextValues = prev ? [...prev.values] : createEmptyTwelveSlots();
        const nextTargets = prev ? [...prev.targets] : createEmptyTwelveSlots();
        const nextMonthRevs = prev ? [...prev.monthRevisions] : createZeroMonthRevisions();

        if (shouldUpdateActual) {
          nextValues[params.monthIndex] = params.actual === undefined ? null : params.actual;
        }
        if (shouldUpdateTarget) {
          nextTargets[params.monthIndex] = params.target === undefined ? null : params.target;
        }

        const slotChanged = prev
          ? nextValues[params.monthIndex] !== prev.values[params.monthIndex] ||
            nextTargets[params.monthIndex] !== prev.targets[params.monthIndex]
          : nextValues[params.monthIndex] !== null || nextTargets[params.monthIndex] !== null;

        // Clean idempotent no-op when saving identical values on an existing doc
        if (prev && !slotChanged) {
          return { ok: true, noOp: true, data: prev };
        }

        if (slotChanged) {
          nextMonthRevs[params.monthIndex] = prevMonthRev + 1;
        }

        const nextDoc: KpiAnnualSeriesDoc = {
          id: params.year,
          year: params.year,
          workspaceId: params.workspace!.id,
          kpiId: kpi.id,
          ownerUid: kpi.ownerUid,
          memberUids: [...kpi.memberUids],
          direction: kpi.direction,
          values: nextValues,
          targets: nextTargets,
          createdOrigin: prev ? prev.createdOrigin : 'direct_entry',
          sourceType: 'direct_entry',
          sourceLabel: (params.sourceLabel || `Manual entry (${effectiveRole})`).slice(0, 200),
          sourceUpdated: today,
          ...(prev?.legacyCopyProvenance ? { legacyCopyProvenance: { ...prev.legacyCopyProvenance } } : {}),
          version: currentVersion + 1,
          monthRevisions: nextMonthRevs,
          isSharedAcrossScopes: scopeInfo.isSharedAcrossScopes,
          createdAt: prev ? prev.createdAt : now,
          updatedAt: now,
          updatedByUid: params.auth.uid!,
        };

        return { ok: true, nextDoc };
      },
    });
  }

  /**
   * All-or-nothing transactional CSV import into explicit `series/{year}` documents.
   * Rejects the entire batch if ANY row fails auth, RBAC, unit-ID scope, shared-KPI,
   * per-month concurrency, year, or numeric validation.
   */
  commitCsvBatch(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    kpis: ReadonlyArray<KpiMetric>;
    goals: ReadonlyArray<StrategicGoal>;
    year: string;
    records: ReadonlyArray<ParsedCsvRecord>;
    expectedMonthRevisionsByKpi?: Record<string, Record<number, number>>;
  }): KpiSeriesResult<KpiAnnualSeriesDoc[]> {
    if (!this.isEnabled()) {
      return { ok: false, errorCode: 'feature_disabled', message: 'Isolated KPI annual series flag is OFF.' };
    }
    if (!isValidSeriesYear(params.year)) {
      return { ok: false, errorCode: 'invalid_year', message: 'CSV import requires an explicit 4-digit year.' };
    }
    if (!params.records.length) {
      return { ok: false, errorCode: 'invalid_value', message: 'No CSV records provided.' };
    }

    // Phase 1: Validate every row & authorize every target KPI before touching storage
    const kpiByKey = new Map(params.kpis.map((k) => [k.id, k]));
    const authCache = new Map<string, ReturnType<typeof authorizeKpiSeriesAccess>>();

    for (const r of params.records) {
      const kpi = kpiByKey.get(r.key) || null;
      if (!kpi) {
        return { ok: false, errorCode: 'kpi_not_found', message: `Unknown KPI ID in CSV: ${r.key}` };
      }
      if (!validateSeriesDirection(kpi.direction)) {
        return { ok: false, errorCode: 'invalid_direction', message: `Invalid direction on KPI ${kpi.id}` };
      }
      if (!Number.isInteger(r.index) || r.index < 0 || r.index > 11) {
        return { ok: false, errorCode: 'invalid_month', message: `Invalid month index in CSV for ${r.key}` };
      }
      if (typeof r.actual !== 'number' || !Number.isFinite(r.actual)) {
        return { ok: false, errorCode: 'invalid_value', message: `Invalid numeric actual in CSV for ${r.key}` };
      }
      if (r.target !== null && r.target !== undefined && (typeof r.target !== 'number' || !Number.isFinite(r.target))) {
        return { ok: false, errorCode: 'invalid_target', message: `Invalid numeric target in CSV for ${r.key}` };
      }

      if (!authCache.has(kpi.id)) {
        authCache.set(
          kpi.id,
          authorizeKpiSeriesAccess({
            action: 'write',
            auth: params.auth,
            workspace: params.workspace,
            kpi,
            goals: params.goals,
            requestedWorkspaceId: this.workspaceId,
          })
        );
      }
      const authz = authCache.get(kpi.id)!;
      if (!authz.ok) {
        return { ok: false, errorCode: authz.errorCode, message: `${kpi.id}: ${authz.message}` };
      }
    }

    // Phase 2: Read-validate-stage across all targeted KPIs atomically
    const map = this.loadRawMap();
    const now = this.nowIso();
    const today = now.slice(0, 10);

    // Group rows per KPI so each KPI gets exactly one atomic version increment and +1 per changed month
    const rowsByKpi = new Map<string, ParsedCsvRecord[]>();
    for (const r of params.records) {
      const list = rowsByKpi.get(r.key) || [];
      list.push(r);
      rowsByKpi.set(r.key, list);
    }

    const staged = new Map<string, KpiAnnualSeriesDoc>();

    for (const [kpiId, kpiRows] of rowsByKpi.entries()) {
      const kpi = kpiByKey.get(kpiId)!;
      const authz = authCache.get(kpiId)!;
      if (!authz.ok) continue;
      const key = seriesDocKey(kpiId, params.year);
      const prev = map[key] ? cloneSeriesDoc(map[key]) : null;
      const nextValues = prev ? [...prev.values] : createEmptyTwelveSlots();
      const nextTargets = prev ? [...prev.targets] : createEmptyTwelveSlots();
      const nextMonthRevs = prev ? [...prev.monthRevisions] : createZeroMonthRevisions();

      const expectedRevs = params.expectedMonthRevisionsByKpi?.[kpiId];
      for (const r of kpiRows) {
        if (expectedRevs && expectedRevs[r.index] !== undefined) {
          const actualRev = prev ? prev.monthRevisions[r.index] ?? 0 : 0;
          if (expectedRevs[r.index] !== actualRev) {
            return {
              ok: false,
              errorCode: 'conflict_concurrent_write',
              message: `Concurrent month conflict in CSV for ${kpiId} month ${r.index + 1}.`,
              conflictedMonths: [r.index],
              currentVersion: prev?.version ?? 0,
            };
          }
        }
        nextValues[r.index] = r.actual;
        if (r.target !== null && r.target !== undefined) {
          nextTargets[r.index] = r.target;
        }
      }

      let anyChanged = false;
      for (let i = 0; i < 12; i++) {
        const prevVal = prev ? prev.values[i] : null;
        const prevTgt = prev ? prev.targets[i] : null;
        if (nextValues[i] !== prevVal || nextTargets[i] !== prevTgt) {
          nextMonthRevs[i] = (prev ? prev.monthRevisions[i] : 0) + 1;
          anyChanged = true;
        }
      }

      if (prev && !anyChanged) {
        staged.set(key, prev);
        continue;
      }

      const candidate: KpiAnnualSeriesDoc = {
        id: params.year,
        year: params.year,
        workspaceId: params.workspace!.id,
        kpiId: kpi.id,
        ownerUid: kpi.ownerUid,
        memberUids: [...kpi.memberUids],
        direction: kpi.direction,
        values: nextValues,
        targets: nextTargets,
        createdOrigin: prev ? prev.createdOrigin : 'csv_import',
        sourceType: 'csv_import',
        sourceLabel: `CSV import (${params.year})`,
        sourceUpdated: today,
        ...(prev?.legacyCopyProvenance ? { legacyCopyProvenance: { ...prev.legacyCopyProvenance } } : {}),
        version: (prev ? prev.version : 0) + 1,
        monthRevisions: nextMonthRevs,
        isSharedAcrossScopes: authz.scopeInfo.isSharedAcrossScopes,
        createdAt: prev ? prev.createdAt : now,
        updatedAt: now,
        updatedByUid: params.auth.uid!,
      };

      const check = validateSeriesTransition({
        prev,
        next: candidate,
        legacyKpi: kpi,
        goals: params.goals,
        actorUid: params.auth.uid!,
      });
      if (!check.ok) {
        return {
          ok: false,
          errorCode: check.errorCode,
          message: `${kpi.id}: ${check.message}`,
          conflictedMonths: check.conflictedMonths,
        };
      }
      staged.set(key, candidate);
    }

    const updatedDocs: KpiAnnualSeriesDoc[] = [];
    for (const [key, docObj] of staged.entries()) {
      map[key] = docObj;
      updatedDocs.push(cloneSeriesDoc(docObj));
    }
    this.saveRawMap(map);
    return { ok: true, data: updatedDocs };
  }

  /**
   * Read-only preview for optional human-verified copy from an untouched legacy KPI into `series/{targetYear}`.
   * Never writes or migrates automatically.
   */
  previewLegacyCopyToYear(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    legacyKpi: KpiMetric | null;
    goals: ReadonlyArray<StrategicGoal>;
    targetYear: string;
  }): KpiSeriesResult<KpiLegacyCopyPreview> {
    if (!this.isEnabled()) {
      return { ok: false, errorCode: 'feature_disabled', message: 'Isolated KPI annual series flag is OFF.' };
    }
    if (!isValidSeriesYear(params.targetYear)) {
      return { ok: false, errorCode: 'invalid_year', message: 'Target year must be a 4-digit string.' };
    }
    const authz = authorizeKpiSeriesAccess({
      action: 'copy_legacy',
      auth: params.auth,
      workspace: params.workspace,
      kpi: params.legacyKpi,
      goals: params.goals,
      requestedWorkspaceId: this.workspaceId,
    });
    if (!authz.ok) return { ok: false, errorCode: authz.errorCode, message: authz.message };

    const kpi = params.legacyKpi!;
    const values = normalizeTwelveSlotArray(kpi.values);
    const targets = normalizeTwelveSlotArray(kpi.targets);
    const measuredMonthCount = values.filter((v) => v !== null).length;
    const targetMonthCount = targets.filter((v) => v !== null).length;
    const hasLegacyValues = measuredMonthCount > 0 || targetMonthCount > 0;

    const map = this.loadRawMap();
    const alreadyExistsForYear = Boolean(map[seriesDocKey(kpi.id, params.targetYear)]);

    let blockedReason: string | undefined;
    if (alreadyExistsForYear) {
      blockedReason = `An annual series for ${kpi.id} (${params.targetYear}) already exists. Existing series are never overwritten.`;
    } else if (!hasLegacyValues) {
      blockedReason = `Legacy KPI ${kpi.id} has no recorded values or targets to copy.`;
    }

    return {
      ok: true,
      data: {
        kpiId: kpi.id,
        kpiName: kpi.name,
        unit: kpi.unit,
        direction: kpi.direction,
        targetYear: params.targetYear,
        values,
        targets,
        measuredMonthCount,
        targetMonthCount,
        alreadyExistsForYear,
        hasLegacyValues,
        isSharedAcrossScopes: authz.scopeInfo.isSharedAcrossScopes,
        sharedScopeNames: authz.scopeInfo.linkedScopes,
        legacyDocRemainsReadOnly: true,
        canConfirm: !alreadyExistsForYear && hasLegacyValues,
        blockedReason,
      },
    };
  }

  /**
   * Explicit human-verified copy from an untouched legacy KPI into a NEW `series/{targetYear}` document.
   * - Requires `confirmed === true`.
   * - Aborts with `conflict_year_exists` if `series/{targetYear}` already exists (NEVER overwrites).
   * - Verifies all 12 values and targets match the legacy parent KPI bit-for-bit.
   * - Records immutable `legacyCopyProvenance: { confirmedByUid, confirmedAt, copiedFromLegacyKpiId }`.
   * - Subsequent authorized edits by ANY authorized user preserve `legacyCopyProvenance` untouched.
   * - Legacy parent KPI document remains 100% untouched and read-only.
   */
  confirmCopyLegacyToYear(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    legacyKpi: KpiMetric | null;
    goals: ReadonlyArray<StrategicGoal>;
    targetYear: string;
    confirmed: boolean;
    /** Optional explicit payload override (for negative testing forged copy rejection). */
    overrideValues?: Array<number | null>;
    overrideTargets?: Array<number | null>;
  }): KpiSeriesResult<KpiAnnualSeriesDoc> {
    if (params.confirmed !== true) {
      return {
        ok: false,
        errorCode: 'confirmation_required',
        message: 'Explicit human confirmation is required before copying legacy values to a target year.',
      };
    }

    return this.runSeriesTransaction({
      action: 'copy_legacy',
      auth: params.auth,
      workspace: params.workspace,
      kpi: params.legacyKpi,
      goals: params.goals,
      year: params.targetYear,
      computeNext: (prev, { scopeInfo, now, today }) => {
        const kpi = params.legacyKpi!;
        if (prev) {
          return {
            ok: false,
            errorCode: 'conflict_year_exists',
            message: `Series ${kpi.id}/${params.targetYear} already exists. Overwriting an existing annual series is blocked.`,
            currentVersion: prev.version,
          };
        }

        const values = params.overrideValues
          ? [...params.overrideValues]
          : normalizeTwelveSlotArray(kpi.values);
        const targets = params.overrideTargets
          ? [...params.overrideTargets]
          : normalizeTwelveSlotArray(kpi.targets);

        if (!hasAnyNumericMeasurement(values) && !hasAnyNumericMeasurement(targets)) {
          return {
            ok: false,
            errorCode: 'no_legacy_values',
            message: `Legacy KPI ${kpi.id} has no recorded values or targets to copy.`,
          };
        }

        const nextDoc: KpiAnnualSeriesDoc = {
          id: params.targetYear,
          year: params.targetYear,
          workspaceId: params.workspace!.id,
          kpiId: kpi.id,
          ownerUid: kpi.ownerUid,
          memberUids: [...kpi.memberUids],
          direction: kpi.direction,
          values,
          targets,
          createdOrigin: 'human_confirmed_legacy_copy',
          sourceType: 'human_confirmed_legacy_copy',
          sourceLabel: `Verified legacy copy (${kpi.id} -> ${params.targetYear})`,
          sourceUpdated: today,
          legacyCopyProvenance: {
            copiedFromLegacyKpiId: kpi.id,
            confirmedByUid: params.auth.uid!,
            confirmedAt: now,
          },
          version: 1,
          monthRevisions: values.map((v, idx) => (v !== null || targets[idx] !== null ? 1 : 0)),
          isSharedAcrossScopes: scopeInfo.isSharedAcrossScopes,
          createdAt: now,
          updatedAt: now,
          updatedByUid: params.auth.uid!,
        };

        return { ok: true, nextDoc };
      },
    });
  }

  /**
   * Deleting annual series documents is always denied (mirrors `allow delete: if false;`).
   */
  deleteSeries(): KpiSeriesResult<never> {
    return {
      ok: false,
      errorCode: 'delete_denied',
      message: 'Deleting KPI annual series documents is prohibited.',
    };
  }
}
