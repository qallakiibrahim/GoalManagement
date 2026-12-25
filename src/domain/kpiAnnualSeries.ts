// Isolated Additive KPI Annual Series Service (Option A: workspaces/{workspaceId}/kpis/{kpiId}/series/{year})
//
// SECURITY & ISOLATION GUARANTEES:
// - Feature flag is OFF by default against live/published Firebase and hard-disabled in production builds.
// - Fail-closed: never activates on live workspaces (including Nordic Operations) or without explicit
//   isolated dev/staging/test capability + synthetic workspace prefix.
// - Zero live Firebase writes. Legacy parent KPI documents are NEVER mutated or overwritten.
// - Real RBAC, active non-revoked membership, tenant match, scope isolation, and shared-KPI fail-closed
//   guards are enforced on every read/write/copy operation (UI role preview never escalates privileges).
// - Rollback via disabling the flag immediately restores untouched bit-for-bit legacy reads while
//   preserving any already-recorded annual series documents intact for future re-activation.

import type {
  KpiAnnualSeriesSourceType,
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
export const VALID_KPI_DIRECTIONS = ['higher', 'lower', 'range'] as const;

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
  sourceType: KpiAnnualSeriesSourceType;
  sourceLabel: string;
  sourceUpdated: string;
  /** Required when sourceType === 'human_confirmed_legacy_copy'; real authenticated UID. */
  confirmedByUid?: string;
  /** Required when sourceType === 'human_confirmed_legacy_copy'; ISO timestamp. */
  confirmedAt?: string;
  /** Required when sourceType === 'human_confirmed_legacy_copy'; must equal kpiId. */
  copiedFromLegacyKpiId?: string;
  /** Optimistic concurrency version (>= 1), incremented atomically on every update. */
  version: number;
  /** Per-month revision counters (exact length 12) for safe concurrent write conflict detection. */
  monthRevisions: number[];
  /** Explicit scope metadata snapshot (never mislabels a shared KPI as unit-specific). */
  isSharedAcrossScopes: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByUid: string;
}

export interface KpiAnnualSeriesAuthContext {
  /** Real authenticated principal UID (never client-spoofed or preview-derived). */
  uid: string | null;
  emailVerified: boolean;
  /** Real workspace member record (authoritative role & assigned scope, never UI previewRole). */
  member: (WorkspaceMember & { revoked?: boolean }) | null;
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
  isSharedAcrossScopes: boolean;
  linkedGoalIds: string[];
  linkedScopes: string[];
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
  | 'conflict_year_exists'
  | 'conflict_concurrent_write'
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

  // Explicit synthetic sandbox capability (used in isolated tests and clearly marked sandbox workspaces)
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

export function normalizeTwelveSlotArray(raw: ReadonlyArray<number | null | undefined> | undefined): Array<number | null> {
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

export function validateSeriesDirection(direction: unknown): direction is KpiMetric['direction'] {
  return typeof direction === 'string' && (VALID_KPI_DIRECTIONS as readonly string[]).includes(direction);
}

export function hasAnyNumericMeasurement(values: ReadonlyArray<number | null | undefined> | undefined): boolean {
  if (!Array.isArray(values)) return false;
  return values.some((v) => v !== null && v !== undefined && typeof v === 'number' && Number.isFinite(v));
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

export function analyzeKpiScopeSharing(
  kpi: Pick<KpiMetric, 'id'>,
  goals: ReadonlyArray<Pick<StrategicGoal, 'id' | 'kpi' | 'level'>>
): KpiSharedScopeInfo {
  const linked = goals.filter((g) => g.kpi === kpi.id);
  const linkedGoalIds = linked.map((g) => g.id);
  const linkedScopes = Array.from(
    new Set(linked.map((g) => (g.level || '').trim()).filter(Boolean))
  );
  const isSharedAcrossScopes = linkedScopes.length > 1 || linked.length > 1;
  const primaryScope =
    linkedScopes.find((s) => s !== 'Organization') || linkedScopes[0] || 'Organization';
  return {
    isSharedAcrossScopes,
    linkedGoalIds,
    linkedScopes,
    primaryScope,
  };
}

/**
 * Authoritative RBAC, tenant, membership, scope, and shared-KPI authorization guard.
 * Always evaluates the REAL authenticated principal & workspace membership — UI role preview can NEVER escalate rights.
 */
export function authorizeKpiSeriesAccess(params: {
  action: 'read' | 'write' | 'copy_legacy' | 'delete';
  auth: KpiAnnualSeriesAuthContext;
  workspace: Pick<WorkspaceDoc, 'id' | 'ownerUid' | 'memberUids'> | null;
  kpi: Pick<KpiMetric, 'id' | 'workspaceId' | 'ownerUid' | 'memberUids' | 'direction'> | null;
  goals: ReadonlyArray<Pick<StrategicGoal, 'id' | 'kpi' | 'level'>>;
  requestedWorkspaceId?: string;
}): { ok: true; effectiveRole: SafeQmsRole; scopeInfo: KpiSharedScopeInfo } | { ok: false; errorCode: KpiSeriesErrorCode; message: string } {
  const { action, auth, workspace, kpi, goals, requestedWorkspaceId } = params;

  if (action === 'delete') {
    return {
      ok: false,
      errorCode: 'delete_denied',
      message: 'Deleting KPI annual series documents is prohibited to preserve audit history.',
    };
  }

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
  if (!kpi || !isValidFirestoreId(kpi.id)) {
    return { ok: false, errorCode: 'kpi_not_found', message: 'Target KPI not found.' };
  }
  if (kpi.workspaceId !== workspace.id) {
    return { ok: false, errorCode: 'tenant_mismatch', message: 'KPI does not belong to the active workspace.' };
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
    // Fail closed if non-owner has no active member document
    return { ok: false, errorCode: 'membership_revoked', message: 'No active workspace membership record found.' };
  }

  // Real persisted role (NEVER elevated by UI preview!)
  const realRole: SafeQmsRole =
    auth.member?.safeqmsRole || (workspace.ownerUid === auth.uid ? 'Administratör' : 'Basic user');

  const scopeInfo = analyzeKpiScopeSharing(kpi, goals);

  if (action === 'read') {
    return { ok: true, effectiveRole: realRole, scopeInfo };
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
    // Fail closed on shared multi-scope KPIs: a department director may never overwrite a shared KPI series.
    if (scopeInfo.isSharedAcrossScopes) {
      return {
        ok: false,
        errorCode: 'shared_kpi_restricted',
        message: 'Shared multi-scope KPI series cannot be edited by a single-department role (fail-closed).',
      };
    }

    const assignedDept = (auth.member?.assignedDepartment || '').trim();
    const assignedSite = (auth.member?.assignedSite || '').trim();
    if (!assignedDept && !assignedSite) {
      return {
        ok: false,
        errorCode: 'forbidden_scope',
        message: 'Department director has no assigned scope.',
      };
    }

    // Must have an explicit linked goal strictly within the director's assigned department/site
    const allowedScopes = new Set([assignedDept, assignedSite].filter(Boolean));
    const matchesOwnScope =
      scopeInfo.linkedScopes.length === 1 && allowedScopes.has(scopeInfo.linkedScopes[0]);
    if (!matchesOwnScope) {
      return {
        ok: false,
        errorCode: 'forbidden_scope',
        message: `KPI scope (${scopeInfo.primaryScope}) is outside assigned unit (${assignedDept || assignedSite}).`,
      };
    }

    return { ok: true, effectiveRole: realRole, scopeInfo };
  }

  return { ok: false, errorCode: 'forbidden_role', message: 'Role is not authorized to modify KPI series.' };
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
  goals: ReadonlyArray<Pick<StrategicGoal, 'id' | 'kpi' | 'level'>>;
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
      annualSeriesVersion: matching.version,
      availableSeriesYears,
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
    annualSeriesVersion: 0,
    availableSeriesYears,
    legacyReference,
    isSharedAcrossScopes: scopeInfo.isSharedAcrossScopes,
    sharedScopeNames: scopeInfo.linkedScopes,
  };
}

export function projectKpisForSelectedYear(params: {
  legacyKpis: ReadonlyArray<KpiMetric>;
  selectedYear: string;
  goals: ReadonlyArray<Pick<StrategicGoal, 'id' | 'kpi' | 'level'>>;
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
 * In-memory storage backend (for Node/Vitest/tsx isolated tests without touching global browser storage).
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
  };
}

/**
 * Isolated transactional store & write service for Option A (`workspaces/{wsId}/kpis/{kpiId}/series/{year}`).
 * - Persists ONLY to isolated local/in-memory storage keyed by `synth-kpi-series-*` workspace ID.
 * - Never writes to live Firebase or mutates legacy parent KPI documents.
 * - Enforces all security, RBAC, validation, shared-KPI, and transactional concurrency invariants.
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
    const isMember =
      workspace.ownerUid === auth.uid ||
      (Array.isArray(workspace.memberUids) && workspace.memberUids.includes(auth.uid));
    if (!isMember || auth.member?.revoked === true) return [];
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
   * Atomic transactional upsert for a single month (actual and/or target) in `series/{year}`.
   * - Creates `series/{year}` starting empty (12x null) if it does not exist yet — never guesses from legacy/other years.
   * - Strictly preserves `0` as numeric `0` (0 !== null).
   * - Detects concurrent write conflicts using `expectedVersion` and/or `expectedMonthRevision`.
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
  }): KpiSeriesResult<KpiAnnualSeriesDoc> {
    if (!this.isEnabled()) {
      return { ok: false, errorCode: 'feature_disabled', message: 'Isolated KPI annual series flag is OFF.' };
    }
    if (!isValidSeriesYear(params.year)) {
      return { ok: false, errorCode: 'invalid_year', message: 'Year must be a 4-digit string (e.g. 2029).' };
    }
    if (!Number.isInteger(params.monthIndex) || params.monthIndex < 0 || params.monthIndex > 11) {
      return { ok: false, errorCode: 'invalid_month', message: 'Month index must be an integer 0..11.' };
    }
    const authz = authorizeKpiSeriesAccess({
      action: 'write',
      auth: params.auth,
      workspace: params.workspace,
      kpi: params.kpi,
      goals: params.goals,
      requestedWorkspaceId: this.workspaceId,
    });
    if (!authz.ok) return { ok: false, errorCode: authz.errorCode, message: authz.message };

    const kpi = params.kpi!;
    if (!validateSeriesDirection(kpi.direction)) {
      return { ok: false, errorCode: 'invalid_direction', message: 'KPI direction must be higher, lower, or range.' };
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

    // Begin atomic read-modify-write transaction
    const map = this.loadRawMap();
    const key = seriesDocKey(kpi.id, params.year);
    const prev = map[key] ? cloneSeriesDoc(map[key]) : null;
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
    nextMonthRevs[params.monthIndex] = prevMonthRev + 1;

    const valCheck = validateTwelveSlotArray(nextValues, 'value');
    if (!valCheck.ok) return { ok: false, errorCode: valCheck.errorCode, message: valCheck.message };
    const tgtCheck = validateTwelveSlotArray(nextTargets, 'target');
    if (!tgtCheck.ok) return { ok: false, errorCode: tgtCheck.errorCode, message: tgtCheck.message };

    const now = this.nowIso();
    const today = now.slice(0, 10);
    const nextDoc: KpiAnnualSeriesDoc = {
      id: params.year,
      year: params.year,
      workspaceId: params.workspace!.id,
      kpiId: kpi.id,
      ownerUid: kpi.ownerUid,
      memberUids: [...kpi.memberUids],
      direction: kpi.direction,
      values: valCheck.normalized,
      targets: tgtCheck.normalized,
      sourceType: prev ? prev.sourceType : 'direct_entry',
      sourceLabel: (params.sourceLabel || `Manual entry (${authz.effectiveRole})`).slice(0, 200),
      sourceUpdated: today,
      ...(prev?.confirmedByUid ? { confirmedByUid: prev.confirmedByUid } : {}),
      ...(prev?.confirmedAt ? { confirmedAt: prev.confirmedAt } : {}),
      ...(prev?.copiedFromLegacyKpiId ? { copiedFromLegacyKpiId: prev.copiedFromLegacyKpiId } : {}),
      version: currentVersion + 1,
      monthRevisions: nextMonthRevs,
      isSharedAcrossScopes: authz.scopeInfo.isSharedAcrossScopes,
      createdAt: prev ? prev.createdAt : now,
      updatedAt: now,
      updatedByUid: params.auth.uid!,
    };

    map[key] = nextDoc;
    this.saveRawMap(map);
    return { ok: true, data: cloneSeriesDoc(nextDoc) };
  }

  /**
   * All-or-nothing transactional CSV import into explicit `series/{year}` documents.
   * Rejects the entire batch if ANY row fails auth, RBAC, scope, shared-KPI, year, or numeric validation.
   */
  commitCsvBatch(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    kpis: ReadonlyArray<KpiMetric>;
    goals: ReadonlyArray<StrategicGoal>;
    year: string;
    records: ReadonlyArray<ParsedCsvRecord>;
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

    // Phase 2: Atomic commit across all targeted KPIs
    const map = this.loadRawMap();
    const now = this.nowIso();
    const today = now.slice(0, 10);
    const staged = new Map<string, KpiAnnualSeriesDoc>();

    for (const r of params.records) {
      const kpi = kpiByKey.get(r.key)!;
      const authz = authCache.get(kpi.id)!;
      if (!authz.ok) continue;
      const key = seriesDocKey(kpi.id, params.year);
      const base = staged.get(key) || (map[key] ? cloneSeriesDoc(map[key]) : null);
      const nextValues = base ? [...base.values] : createEmptyTwelveSlots();
      const nextTargets = base ? [...base.targets] : createEmptyTwelveSlots();
      const nextMonthRevs = base ? [...base.monthRevisions] : createZeroMonthRevisions();

      nextValues[r.index] = r.actual;
      if (r.target !== null && r.target !== undefined) {
        nextTargets[r.index] = r.target;
      }
      nextMonthRevs[r.index] = (nextMonthRevs[r.index] ?? 0) + 1;

      const docObj: KpiAnnualSeriesDoc = {
        id: params.year,
        year: params.year,
        workspaceId: params.workspace!.id,
        kpiId: kpi.id,
        ownerUid: kpi.ownerUid,
        memberUids: [...kpi.memberUids],
        direction: kpi.direction,
        values: nextValues,
        targets: nextTargets,
        sourceType: 'csv_import',
        sourceLabel: `CSV import (${params.year})`,
        sourceUpdated: today,
        ...(base?.confirmedByUid ? { confirmedByUid: base.confirmedByUid } : {}),
        ...(base?.confirmedAt ? { confirmedAt: base.confirmedAt } : {}),
        ...(base?.copiedFromLegacyKpiId ? { copiedFromLegacyKpiId: base.copiedFromLegacyKpiId } : {}),
        version: (base ? base.version : 0) + 1,
        monthRevisions: nextMonthRevs,
        isSharedAcrossScopes: authz.scopeInfo.isSharedAcrossScopes,
        createdAt: base ? base.createdAt : now,
        updatedAt: now,
        updatedByUid: params.auth.uid!,
      };
      staged.set(key, docObj);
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
   * - Records `confirmedByUid` (real auth UID), `confirmedAt`, and `copiedFromLegacyKpiId`.
   * - Legacy parent KPI document remains 100% untouched and read-only.
   */
  confirmCopyLegacyToYear(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    legacyKpi: KpiMetric | null;
    goals: ReadonlyArray<StrategicGoal>;
    targetYear: string;
    confirmed: boolean;
  }): KpiSeriesResult<KpiAnnualSeriesDoc> {
    if (!this.isEnabled()) {
      return { ok: false, errorCode: 'feature_disabled', message: 'Isolated KPI annual series flag is OFF.' };
    }
    if (params.confirmed !== true) {
      return {
        ok: false,
        errorCode: 'confirmation_required',
        message: 'Explicit human confirmation is required before copying legacy values to a target year.',
      };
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
    if (!validateSeriesDirection(kpi.direction)) {
      return { ok: false, errorCode: 'invalid_direction', message: 'Invalid KPI direction.' };
    }

    const values = normalizeTwelveSlotArray(kpi.values);
    const targets = normalizeTwelveSlotArray(kpi.targets);
    if (!hasAnyNumericMeasurement(values) && !hasAnyNumericMeasurement(targets)) {
      return {
        ok: false,
        errorCode: 'no_legacy_values',
        message: `Legacy KPI ${kpi.id} has no recorded values or targets to copy.`,
      };
    }

    const map = this.loadRawMap();
    const key = seriesDocKey(kpi.id, params.targetYear);
    if (map[key]) {
      return {
        ok: false,
        errorCode: 'conflict_year_exists',
        message: `Series ${kpi.id}/${params.targetYear} already exists. Overwriting an existing annual series is blocked.`,
        currentVersion: map[key].version,
      };
    }

    const now = this.nowIso();
    const today = now.slice(0, 10);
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
      sourceType: 'human_confirmed_legacy_copy',
      sourceLabel: `Verified legacy copy (${kpi.id} -> ${params.targetYear})`,
      sourceUpdated: today,
      confirmedByUid: params.auth.uid!,
      confirmedAt: now,
      copiedFromLegacyKpiId: kpi.id,
      version: 1,
      monthRevisions: values.map((v, idx) => (v !== null || targets[idx] !== null ? 1 : 0)),
      isSharedAcrossScopes: authz.scopeInfo.isSharedAcrossScopes,
      createdAt: now,
      updatedAt: now,
      updatedByUid: params.auth.uid!,
    };

    map[key] = nextDoc;
    this.saveRawMap(map);
    return { ok: true, data: cloneSeriesDoc(nextDoc) };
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
