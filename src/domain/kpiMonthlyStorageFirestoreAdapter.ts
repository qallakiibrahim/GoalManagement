// Standard Shared KPI Monthly Storage Adapter (all organizations, same Firebase & DB)
//   workspaces/{workspaceId}/kpis/{kpiId}/series/{year}/months/{01..12}
//
// Guarantees:
// - Write activation flag is OFF by default until final verification is approved.
// - Read-only rollback: when writes are disabled, `listSeriesForYear` / `readYearAsSeries`
//   STILL load already-recorded monthly values read-only while ALL writes fail closed with
//   `feature_disabled` (never falls back to writable legacy `kpis/{kpiId}`).
// - Eliminates Firestore's 1,000-expression ceiling by validating ONE month document per rule evaluation.
// - ZERO imports of src/lib/firebase.ts or firebase-applet-config.json (db injected).
// - Legacy parent KPI docs (`kpis/{kpiId}`) and annual docs (`series/{year}`) are NEVER mutated.
// - Classification protection: once `ownerUnitId` / `isSharedAcrossScopes` is established on a KPI,
//   conflicting changes are rejected with a clear `classification_conflict` error.
// - Matches combined `/firestore.rules` 1:1.

import {
  collection,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';
import type {
  KpiAnnualSeriesSourceType,
  KpiLegacyCopyProvenance,
  KpiMetric,
  StrategicGoal,
  WorkspaceDoc,
  WorkspaceMember,
} from '../types/safeqms';
import type { ParsedCsvRecord } from './syncEngine';
import {
  authorizeKpiSeriesAccess,
  authorizeWorkspaceRead,
  canPrincipalReadKpi,
  createEmptyTwelveSlots,
  createZeroMonthRevisions,
  isValidSeriesYear,
  normalizeTwelveSlotArray,
  validateSeriesDirection,
  type KpiAnnualSeriesAuthContext,
  type KpiAnnualSeriesDoc,
  type KpiSeriesErrorCode,
  type KpiSeriesResult,
} from './kpiAnnualSeries';

export interface KpiMonthlyStorageGateConfig {
  flagEnabled: boolean;
  workspaceId: string | null | undefined;
  /** Optional legacy arguments kept for compatibility with existing callers. */
  projectId?: string | null | undefined;
  emulatorConnected?: boolean;
  isProductionBuild?: boolean;
}

export interface KpiMonthlySlotDoc {
  id: string; // '01'..'12'
  year: string;
  monthIndex: number; // 0..11
  monthKey: string; // '01'..'12'
  workspaceId: string;
  kpiId: string;
  ownerUid: string;
  memberUids: string[];
  direction: 'higher' | 'lower' | 'range';
  actual: number | null;
  target: number | null;
  createdOrigin: KpiAnnualSeriesSourceType;
  sourceType: KpiAnnualSeriesSourceType;
  sourceLabel: string;
  sourceUpdated: string;
  legacyCopyProvenance?: KpiLegacyCopyProvenance;
  monthRevision: number;
  isSharedAcrossScopes: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByUid: string;
}

const VALID_UNIT_ID_RE = /^[a-zA-Z0-9_\-]{1,128}$/;
export const MAX_FIRESTORE_IN_VALUES = 30;
const LEAD_KPI_ROLES = new Set(['Administratör', 'General director', 'QMS auditor']);

export type KpiListQuerySpec =
  | { kind: 'lead'; memberUid: string }
  | { kind: 'shared'; memberUid: string; isSharedAcrossScopes: true }
  | { kind: 'unit'; memberUid: string; ownerUnitIds: string[] };

/**
 * Builds the exact Firestore `kpis` collection list query specs permitted by
 * `/firestore.rules` (`kpiListPrincipal` / `canListKpiByUnit`):
 * - Lead (bootstrapped admin, workspace owner, Administratör, General director, QMS auditor):
 *   single `memberUids array-contains uid` query.
 * - Scoped (`Department director`, `Auditor`, `Basic user`) with non-empty `assignedUnitIds`:
 *   1 shared query (`isSharedAcrossScopes == true`) + chunked-30 unit queries (`ownerUnitId in [...]`).
 * - Revoked, unauthenticated, or scoped without `assignedUnitIds`: `[]` (fail-closed, zero queries).
 */
export function buildKpiListQuerySpecs(params: {
  workspaceId: string | null | undefined;
  uid: string | null | undefined;
  workspace: Pick<WorkspaceDoc, 'id' | 'ownerUid' | 'memberUids'> | null | undefined;
  member: Pick<WorkspaceMember, 'workspaceId' | 'uid' | 'safeqmsRole' | 'assignedUnitIds' | 'revoked'> | null | undefined;
  isBootstrappedAdmin?: boolean;
}): KpiListQuerySpec[] {
  const wsId = (params.workspaceId || '').trim();
  const uid = (params.uid || '').trim();
  if (!wsId || !uid) return [];

  const mem = params.member || null;
  if (mem && mem.revoked === true) return [];

  const ws = params.workspace || null;
  const isOwner = Boolean(ws && ws.id === wsId && ws.ownerUid === uid);
  const isActiveMem = Boolean(
    ws &&
      ws.id === wsId &&
      Array.isArray(ws.memberUids) &&
      ws.memberUids.includes(uid) &&
      mem &&
      mem.workspaceId === wsId &&
      mem.uid === uid
  );
  const isBoot = Boolean(params.isBootstrappedAdmin);
  const isLead = isBoot || isOwner || (isActiveMem && LEAD_KPI_ROLES.has(mem!.safeqmsRole));

  if (isLead) {
    return [{ kind: 'lead', memberUid: uid }];
  }

  if (!isActiveMem || !mem) return [];

  const unitIds = Array.from(
    new Set(
      (Array.isArray(mem.assignedUnitIds) ? mem.assignedUnitIds : []).filter(
        (u): u is string => typeof u === 'string' && VALID_UNIT_ID_RE.test(u)
      )
    )
  );
  if (unitIds.length === 0) return [];

  const specs: KpiListQuerySpec[] = [
    { kind: 'shared', memberUid: uid, isSharedAcrossScopes: true },
  ];
  for (let i = 0; i < unitIds.length; i += MAX_FIRESTORE_IN_VALUES) {
    specs.push({
      kind: 'unit',
      memberUid: uid,
      ownerUnitIds: unitIds.slice(i, i + MAX_FIRESTORE_IN_VALUES),
    });
  }
  return specs;
}

export function monthIndexToKey(index: number): string {
  return String(index + 1).padStart(2, '0');
}

/**
 * Checks whether monthly KPI writes are enabled for the given workspace.
 * Works for all organizations in the same app, Firebase project, and database once flipped ON.
 * ALWAYS returns false when `flagEnabled` is false (default / read-only rollback).
 */
export function isKpiMonthlyStorageWritesEnabled(
  config: KpiMonthlyStorageGateConfig
): boolean {
  if (config.flagEnabled !== true) return false;
  const workspaceId = (config.workspaceId || '').trim();
  return workspaceId.length > 0;
}

/**
 * Alias retained for existing tests/callers. Returns true only when the write flag is explicitly ON
 * for a valid workspace ID. Reads remain available even when writes are OFF (read-only rollback).
 */
export function isKpiMonthlyStorageAdapterAllowed(
  config: KpiMonthlyStorageGateConfig
): boolean {
  return isKpiMonthlyStorageWritesEnabled(config);
}

export function resolveEnvKpiMonthlyStorageAllowed(params: {
  workspaceId: string | null | undefined;
  projectId?: string | null | undefined;
  emulatorConnected?: boolean;
}): boolean {
  const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env;
  const browserOptIn = metaEnv?.VITE_ENABLE_KPI_MONTHLY_STORAGE === 'true';
  const nodeOptIn =
    typeof process !== 'undefined' && process.env?.SAFEQMS_ENABLE_KPI_MONTHLY_STORAGE === '1';

  return isKpiMonthlyStorageWritesEnabled({
    flagEnabled: Boolean(browserOptIn || nodeOptIn),
    workspaceId: params.workspaceId,
  });
}

/**
 * Client-side counterpart to `isKpiClassificationLockedOk` in `/firestore.rules`.
 * Rejects any reclassification that changes an already-established `ownerUnitId` or
 * `isSharedAcrossScopes`, or marks a KPI as unit-specific without a valid `ownerUnitId`.
 */
export function validateKpiClassificationLock(params: {
  previousKpi: Pick<KpiMetric, 'id' | 'ownerUnitId' | 'isSharedAcrossScopes'>;
  nextOwnerUnitId?: string | null;
  nextIsSharedAcrossScopes?: boolean;
}): { ok: true } | { ok: false; errorCode: 'classification_conflict'; message: string } {
  const prev = params.previousKpi;
  const hasPrevShared = typeof prev.isSharedAcrossScopes === 'boolean';
  const hasPrevUnit = typeof prev.ownerUnitId === 'string' && prev.ownerUnitId.length > 0;

  if (
    hasPrevShared &&
    params.nextIsSharedAcrossScopes !== undefined &&
    params.nextIsSharedAcrossScopes !== prev.isSharedAcrossScopes
  ) {
    return {
      ok: false,
      errorCode: 'classification_conflict',
      message: `Klassificeringen för KPI ${prev.id} (delad/enhet) är redan fastställd och kan inte ändras eftersom det skulle låsa befintliga månadsdata.`,
    };
  }

  if (
    hasPrevUnit &&
    params.nextOwnerUnitId !== undefined &&
    params.nextOwnerUnitId !== prev.ownerUnitId
  ) {
    return {
      ok: false,
      errorCode: 'classification_conflict',
      message: `Ägarenheten (ownerUnitId) för KPI ${prev.id} är redan fastställd och kan inte ändras eftersom det skulle låsa befintliga månadsdata.`,
    };
  }

  const effectiveShared =
    params.nextIsSharedAcrossScopes !== undefined
      ? params.nextIsSharedAcrossScopes
      : prev.isSharedAcrossScopes;
  const effectiveUnit =
    params.nextOwnerUnitId !== undefined ? params.nextOwnerUnitId : prev.ownerUnitId;

  if (effectiveShared === false && (!effectiveUnit || !VALID_UNIT_ID_RE.test(effectiveUnit))) {
    return {
      ok: false,
      errorCode: 'classification_conflict',
      message: `KPI ${prev.id} kan inte klassificeras som enhetsspecifik utan ett giltigt ownerUnitId.`,
    };
  }

  return { ok: true };
}

function timestampToIso(raw: unknown, fallbackIso: string): string {
  if (typeof raw === 'string' && raw.length > 0) return raw;
  if (raw && typeof raw === 'object') {
    const maybeTs = raw as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      try {
        return maybeTs.toDate().toISOString();
      } catch {
        return fallbackIso;
      }
    }
    if (typeof maybeTs.seconds === 'number') {
      return new Date(maybeTs.seconds * 1000).toISOString();
    }
  }
  return fallbackIso;
}

function mapFirestoreError(err: unknown): { errorCode: KpiSeriesErrorCode; message: string } {
  const code = (err as { code?: string })?.code || '';
  const msg = (err as { message?: string })?.message || 'Firestore monthly storage operation failed.';
  if (code === 'permission-denied' || /PERMISSION_DENIED/i.test(msg)) {
    return { errorCode: 'forbidden_scope', message: `Firestore security rules denied operation: ${msg}` };
  }
  if (code === 'aborted' || code === 'failed-precondition') {
    return { errorCode: 'conflict_concurrent_write', message: `Firestore transaction conflict: ${msg}` };
  }
  return { errorCode: 'conflict_concurrent_write', message: msg };
}

function projectMonthDocsToSeries(params: {
  workspaceId: string;
  kpiId: string;
  year: string;
  docs: ReadonlyArray<Record<string, unknown>>;
  fallbackIso: string;
}): KpiAnnualSeriesDoc | null {
  if (params.docs.length === 0) return null;

  const values = createEmptyTwelveSlots();
  const targets = createEmptyTwelveSlots();
  const monthRevisions = createZeroMonthRevisions();
  let version = 0;
  let ownerUid = '';
  let memberUids: string[] = [];
  let direction: 'higher' | 'lower' | 'range' = 'higher';
  let isSharedAcrossScopes = true;
  let createdOrigin: KpiAnnualSeriesSourceType = 'direct_entry';
  let sourceType: KpiAnnualSeriesSourceType = 'direct_entry';
  let sourceLabel = '';
  let sourceUpdated = '';
  let createdAt = params.fallbackIso;
  let updatedAt = '';
  let updatedByUid = '';
  let legacyCopyProvenance: KpiLegacyCopyProvenance | undefined;

  for (const raw of params.docs) {
    const idx = raw.monthIndex;
    if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx > 11) continue;
    values[idx] = typeof raw.actual === 'number' && Number.isFinite(raw.actual) ? raw.actual : null;
    targets[idx] = typeof raw.target === 'number' && Number.isFinite(raw.target) ? raw.target : null;
    const rev = typeof raw.monthRevision === 'number' && Number.isInteger(raw.monthRevision) && raw.monthRevision >= 0
      ? raw.monthRevision
      : 0;
    monthRevisions[idx] = rev;
    version += rev;

    if (!ownerUid && typeof raw.ownerUid === 'string') ownerUid = raw.ownerUid;
    if (memberUids.length === 0 && Array.isArray(raw.memberUids)) {
      memberUids = raw.memberUids.filter((u): u is string => typeof u === 'string');
    }
    if (validateSeriesDirection(raw.direction)) direction = raw.direction;
    if (typeof raw.isSharedAcrossScopes === 'boolean') isSharedAcrossScopes = raw.isSharedAcrossScopes;
    if (raw.createdOrigin === 'human_confirmed_legacy_copy') createdOrigin = 'human_confirmed_legacy_copy';
    else if (createdOrigin !== 'human_confirmed_legacy_copy' && raw.createdOrigin === 'csv_import') createdOrigin = 'csv_import';

    const docUpdatedAt = timestampToIso(raw.updatedAt, params.fallbackIso);
    if (docUpdatedAt >= updatedAt) {
      updatedAt = docUpdatedAt;
      if (typeof raw.updatedByUid === 'string') updatedByUid = raw.updatedByUid;
      if (raw.sourceType === 'direct_entry' || raw.sourceType === 'csv_import' || raw.sourceType === 'human_confirmed_legacy_copy') {
        sourceType = raw.sourceType;
      }
      if (typeof raw.sourceLabel === 'string') sourceLabel = raw.sourceLabel;
      if (typeof raw.sourceUpdated === 'string') sourceUpdated = raw.sourceUpdated;
    }
    const docCreatedAt = timestampToIso(raw.createdAt, params.fallbackIso);
    if (docCreatedAt < createdAt) createdAt = docCreatedAt;

    if (!legacyCopyProvenance && raw.legacyCopyProvenance && typeof raw.legacyCopyProvenance === 'object') {
      const lp = raw.legacyCopyProvenance as Record<string, unknown>;
      if (typeof lp.copiedFromLegacyKpiId === 'string' && typeof lp.confirmedByUid === 'string') {
        legacyCopyProvenance = {
          copiedFromLegacyKpiId: lp.copiedFromLegacyKpiId,
          confirmedByUid: lp.confirmedByUid,
          confirmedAt: timestampToIso(lp.confirmedAt, params.fallbackIso),
        };
      }
    }
  }

  return {
    id: params.year,
    year: params.year,
    workspaceId: params.workspaceId,
    kpiId: params.kpiId,
    ownerUid,
    memberUids,
    direction,
    values,
    targets,
    createdOrigin,
    sourceType,
    sourceLabel,
    sourceUpdated,
    ...(legacyCopyProvenance ? { legacyCopyProvenance } : {}),
    version: Math.max(1, version),
    monthRevisions,
    isSharedAcrossScopes,
    createdAt,
    updatedAt: updatedAt || params.fallbackIso,
    updatedByUid,
  };
}

const WRITE_DISABLED_ROLLBACK_MESSAGE =
  'KPI-skrivning är avstängd (skrivskyddat återställningsläge). Redan sparade månadsvärden visas fortsatt.';

/**
 * Shared monthly KPI storage adapter for all organizations.
 * Reads always remain active so rollback never hides recorded monthly outcomes;
 * writes strictly require the activation flag to be ON.
 */
export class FirestoreKpiMonthlyStorageAdapter {
  private readonly db: Firestore;
  private readonly projectId: string;
  private readonly workspaceId: string;
  private readonly emulatorConnected: boolean;
  private flagEnabled: boolean;

  constructor(params: {
    db: Firestore;
    projectId?: string;
    workspaceId: string;
    emulatorConnected?: boolean;
    flagEnabled?: boolean;
  }) {
    this.db = params.db;
    this.projectId = params.projectId || '';
    this.workspaceId = params.workspaceId;
    this.emulatorConnected = Boolean(params.emulatorConnected);
    this.flagEnabled = Boolean(params.flagEnabled);
  }

  /** Returns true when monthly KPI writes are enabled (false = read-only rollback mode). */
  isEnabled(): boolean {
    return isKpiMonthlyStorageWritesEnabled({
      flagEnabled: this.flagEnabled,
      workspaceId: this.workspaceId,
      projectId: this.projectId,
      emulatorConnected: this.emulatorConnected,
    });
  }

  isWriteEnabled(): boolean {
    return this.isEnabled();
  }

  setFlagEnabled(next: boolean): void {
    this.flagEnabled = Boolean(next);
  }

  private monthsCollectionRef(kpiId: string, year: string) {
    return collection(this.db, 'workspaces', this.workspaceId, 'kpis', kpiId, 'series', year, 'months');
  }

  private monthDocRef(kpiId: string, year: string, monthIndex: number) {
    return doc(
      this.db,
      'workspaces',
      this.workspaceId,
      'kpis',
      kpiId,
      'series',
      year,
      'months',
      monthIndexToKey(monthIndex)
    );
  }

  private legacyKpiRef(kpiId: string) {
    return doc(this.db, 'workspaces', this.workspaceId, 'kpis', kpiId);
  }

  async listSeriesForYear(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    kpis: ReadonlyArray<KpiMetric>;
    goals: ReadonlyArray<StrategicGoal>;
    year: string;
  }): Promise<KpiSeriesResult<KpiAnnualSeriesDoc[]>> {
    // Reads remain enabled even in read-only rollback mode so recorded monthly outcomes stay visible.
    if (!isValidSeriesYear(params.year)) {
      return { ok: false, errorCode: 'invalid_year', message: 'Year must be a 4-digit string.' };
    }
    const wsAuth = authorizeWorkspaceRead({
      auth: params.auth,
      workspace: params.workspace,
      requestedWorkspaceId: this.workspaceId,
    });
    if (!wsAuth.ok) {
      return { ok: false, errorCode: wsAuth.errorCode, message: wsAuth.message };
    }

    const readableKpis = params.kpis.filter((k) =>
      canPrincipalReadKpi({
        auth: params.auth,
        workspace: params.workspace,
        kpi: k,
        goals: params.goals,
      })
    );

    const nowIso = new Date().toISOString();
    const collected: KpiAnnualSeriesDoc[] = [];

    try {
      for (const kpi of readableKpis) {
        const snap = await getDocs(this.monthsCollectionRef(kpi.id, params.year));
        const docs = snap.docs.map((d) => d.data() as Record<string, unknown>);
        const projected = projectMonthDocsToSeries({
          workspaceId: this.workspaceId,
          kpiId: kpi.id,
          year: params.year,
          docs,
          fallbackIso: nowIso,
        });
        if (projected) collected.push(projected);
      }
      return { ok: true, data: collected };
    } catch (err) {
      const mapped = mapFirestoreError(err);
      return { ok: false, errorCode: mapped.errorCode, message: mapped.message };
    }
  }

  async readYearAsSeries(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    kpi: KpiMetric | null;
    goals: ReadonlyArray<StrategicGoal>;
    year: string;
  }): Promise<KpiSeriesResult<KpiAnnualSeriesDoc | null>> {
    // Reads remain enabled even in read-only rollback mode so recorded monthly outcomes stay visible.
    if (!isValidSeriesYear(params.year)) {
      return { ok: false, errorCode: 'invalid_year', message: 'Year must be a 4-digit string.' };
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

    try {
      const snap = await getDocs(this.monthsCollectionRef(params.kpi!.id, params.year));
      const docs = snap.docs.map((d) => d.data() as Record<string, unknown>);
      return {
        ok: true,
        data: projectMonthDocsToSeries({
          workspaceId: this.workspaceId,
          kpiId: params.kpi!.id,
          year: params.year,
          docs,
          fallbackIso: new Date().toISOString(),
        }),
      };
    } catch (err) {
      const mapped = mapFirestoreError(err);
      return { ok: false, errorCode: mapped.errorCode, message: mapped.message };
    }
  }

  async upsertMonth(params: {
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
    expectedMonthRevision?: number;
    sourceLabel?: string;
    sourceType?: 'direct_entry' | 'csv_import';
  }): Promise<KpiSeriesResult<KpiMonthlySlotDoc>> {
    if (!this.isWriteEnabled()) {
      return { ok: false, errorCode: 'feature_disabled', message: WRITE_DISABLED_ROLLBACK_MESSAGE };
    }
    if (!isValidSeriesYear(params.year)) {
      return { ok: false, errorCode: 'invalid_year', message: 'Year must be a 4-digit string.' };
    }
    if (!Number.isInteger(params.monthIndex) || params.monthIndex < 0 || params.monthIndex > 11) {
      return { ok: false, errorCode: 'invalid_month', message: 'monthIndex must be 0..11.' };
    }
    const updateActual = params.updateActual !== false;
    const updateTarget = params.updateTarget === true;
    if (updateActual && params.actual !== null && params.actual !== undefined) {
      if (typeof params.actual !== 'number' || !Number.isFinite(params.actual)) {
        return { ok: false, errorCode: 'invalid_value', message: 'Actual must be a finite number or null.' };
      }
    }
    if (updateTarget && params.target !== null && params.target !== undefined) {
      if (typeof params.target !== 'number' || !Number.isFinite(params.target)) {
        return { ok: false, errorCode: 'invalid_target', message: 'Target must be a finite number or null.' };
      }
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
      return { ok: false, errorCode: 'invalid_direction', message: 'Invalid KPI direction.' };
    }
    const monthKey = monthIndexToKey(params.monthIndex);
    const ref = this.monthDocRef(kpi.id, params.year, params.monthIndex);
    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);
    const sourceType = params.sourceType || 'direct_entry';
    const sourceLabel = params.sourceLabel || `Direct entry (${authz.effectiveRole})`;

    try {
      return await runTransaction(this.db, async (tx): Promise<KpiSeriesResult<KpiMonthlySlotDoc>> => {
        const snap = await tx.get(ref);
        const prev = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
        const curRev = prev && typeof prev.monthRevision === 'number' ? prev.monthRevision : 0;

        if (params.expectedMonthRevision !== undefined && curRev !== params.expectedMonthRevision) {
          return {
            ok: false,
            errorCode: 'conflict_concurrent_write',
            message: `Concurrent write conflict on ${kpi.id} (${params.year}-${monthKey}): expected rev ${params.expectedMonthRevision}, found ${curRev}.`,
            conflictedMonths: [params.monthIndex],
          };
        }

        const prevActual = prev && typeof prev.actual === 'number' ? prev.actual : null;
        const prevTarget = prev && typeof prev.target === 'number' ? prev.target : null;
        const nextActual = updateActual ? (params.actual ?? null) : prevActual;
        const nextTarget = updateTarget ? (params.target ?? null) : prevTarget;

        if (!prev) {
          if (nextActual === null && nextTarget === null) {
            return { ok: false, errorCode: 'invalid_value', message: 'Cannot create an empty month document.' };
          }
          const createDoc: Record<string, unknown> = {
            id: monthKey,
            year: params.year,
            monthIndex: params.monthIndex,
            monthKey,
            workspaceId: this.workspaceId,
            kpiId: kpi.id,
            ownerUid: kpi.ownerUid,
            memberUids: [...(params.workspace?.memberUids || kpi.memberUids)],
            direction: kpi.direction,
            actual: nextActual,
            target: nextTarget,
            createdOrigin: sourceType,
            sourceType,
            sourceLabel,
            sourceUpdated: today,
            monthRevision: 1,
            isSharedAcrossScopes: authz.scopeInfo.isSharedAcrossScopes,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            updatedByUid: params.auth.uid!,
          };
          tx.set(ref, createDoc);
          return {
            ok: true,
            data: {
              ...(createDoc as unknown as KpiMonthlySlotDoc),
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          };
        }

        if (prev && prev.isSharedAcrossScopes !== authz.scopeInfo.isSharedAcrossScopes) {
          return {
            ok: false,
            errorCode: 'classification_conflict',
            message: `KPI-klassificeringen för ${kpi.id} krockar med redan sparade månadsdata (${params.year}-${monthKey}). Ändra inte delad/enhet-klassificeringen efter första månadsregistreringen.`,
          };
        }
        if (prev && validateSeriesDirection(prev.direction) && prev.direction !== kpi.direction) {
          return {
            ok: false,
            errorCode: 'classification_conflict',
            message: `KPI-riktningen för ${kpi.id} krockar med redan sparade månadsdata (${params.year}-${monthKey}).`,
          };
        }

        if (nextActual === prevActual && nextTarget === prevTarget) {
          return {
            ok: true,
            data: {
              id: monthKey,
              year: params.year,
              monthIndex: params.monthIndex,
              monthKey,
              workspaceId: this.workspaceId,
              kpiId: kpi.id,
              ownerUid: String(prev.ownerUid || kpi.ownerUid),
              memberUids: Array.isArray(prev.memberUids) ? (prev.memberUids as string[]) : [],
              direction: kpi.direction,
              actual: prevActual,
              target: prevTarget,
              createdOrigin: (prev.createdOrigin as KpiAnnualSeriesSourceType) || 'direct_entry',
              sourceType: (prev.sourceType as KpiAnnualSeriesSourceType) || 'direct_entry',
              sourceLabel: String(prev.sourceLabel || ''),
              sourceUpdated: String(prev.sourceUpdated || today),
              monthRevision: curRev,
              isSharedAcrossScopes: prev.isSharedAcrossScopes === true,
              createdAt: timestampToIso(prev.createdAt, nowIso),
              updatedAt: timestampToIso(prev.updatedAt, nowIso),
              updatedByUid: String(prev.updatedByUid || ''),
            },
          };
        }

        const nextRev = curRev + 1;
        tx.update(ref, {
          actual: nextActual,
          target: nextTarget,
          sourceType,
          sourceLabel,
          sourceUpdated: today,
          monthRevision: nextRev,
          updatedAt: serverTimestamp(),
          updatedByUid: params.auth.uid!,
        });

        return {
          ok: true,
          data: {
            id: monthKey,
            year: params.year,
            monthIndex: params.monthIndex,
            monthKey,
            workspaceId: this.workspaceId,
            kpiId: kpi.id,
            ownerUid: String(prev.ownerUid || kpi.ownerUid),
            memberUids: Array.isArray(prev.memberUids) ? (prev.memberUids as string[]) : [],
            direction: kpi.direction,
            actual: nextActual,
            target: nextTarget,
            createdOrigin: (prev.createdOrigin as KpiAnnualSeriesSourceType) || 'direct_entry',
            sourceType,
            sourceLabel,
            sourceUpdated: today,
            monthRevision: nextRev,
            isSharedAcrossScopes: prev.isSharedAcrossScopes === true,
            createdAt: timestampToIso(prev.createdAt, nowIso),
            updatedAt: nowIso,
            updatedByUid: params.auth.uid!,
          },
        };
      });
    } catch (err) {
      const mapped = mapFirestoreError(err);
      return { ok: false, errorCode: mapped.errorCode, message: mapped.message };
    }
  }

  /**
   * Copies every non-empty legacy month slot into `series/{targetYear}/months/{01..12}`
   * atomically in a single Firestore `runTransaction`. Each month doc validates in O(1).
   */
  async confirmCopyLegacyToYear(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    legacyKpi: KpiMetric | null;
    goals: ReadonlyArray<StrategicGoal>;
    targetYear: string;
    confirmed: boolean;
  }): Promise<KpiSeriesResult<KpiAnnualSeriesDoc>> {
    if (!this.isWriteEnabled()) {
      return { ok: false, errorCode: 'feature_disabled', message: WRITE_DISABLED_ROLLBACK_MESSAGE };
    }
    if (params.confirmed !== true) {
      return { ok: false, errorCode: 'confirmation_required', message: 'Explicit human confirmation is required.' };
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
    const parentRef = this.legacyKpiRef(kpi.id);
    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);

    try {
      return await runTransaction(this.db, async (tx): Promise<KpiSeriesResult<KpiAnnualSeriesDoc>> => {
        const parentSnap = await tx.get(parentRef);
        if (!parentSnap.exists()) {
          return { ok: false, errorCode: 'kpi_not_found', message: `Parent legacy KPI ${kpi.id} not found.` };
        }
        const parentData = parentSnap.data() as Record<string, unknown>;
        const legacyValues = normalizeTwelveSlotArray(parentData.values as Array<number | null | undefined>);
        const legacyTargets = normalizeTwelveSlotArray(parentData.targets as Array<number | null | undefined>);
        const isShared =
          typeof parentData.isSharedAcrossScopes === 'boolean'
            ? parentData.isSharedAcrossScopes
            : true;
        const ownerUid = typeof parentData.ownerUid === 'string' ? parentData.ownerUid : kpi.ownerUid;
        const memberUids = [...(params.workspace?.memberUids || kpi.memberUids)];

        const nonEmptyIndices: number[] = [];
        for (let i = 0; i < 12; i++) {
          if (legacyValues[i] !== null || legacyTargets[i] !== null) nonEmptyIndices.push(i);
        }
        if (nonEmptyIndices.length === 0) {
          return { ok: false, errorCode: 'no_legacy_values', message: `Legacy KPI ${kpi.id} has no numeric values or targets to copy.` };
        }

        // Read all 12 month slots (0..11) so any pre-existing data in the target year blocks copying,
        // even if the legacy KPI itself is null for the occupied month.
        const existingSnaps = await Promise.all(
          Array.from({ length: 12 }, (_, idx) => tx.get(this.monthDocRef(kpi.id, params.targetYear, idx)))
        );
        if (existingSnaps.some((s) => s.exists())) {
          return { ok: false, errorCode: 'conflict_year_exists', message: `One or more months in ${params.targetYear} already exist.` };
        }

        const writtenDocs: Record<string, unknown>[] = [];
        for (const idx of nonEmptyIndices) {
          const monthKey = monthIndexToKey(idx);
          const payload: Record<string, unknown> = {
            id: monthKey,
            year: params.targetYear,
            monthIndex: idx,
            monthKey,
            workspaceId: this.workspaceId,
            kpiId: kpi.id,
            ownerUid,
            memberUids,
            direction: kpi.direction,
            actual: legacyValues[idx],
            target: legacyTargets[idx],
            createdOrigin: 'human_confirmed_legacy_copy',
            sourceType: 'human_confirmed_legacy_copy',
            sourceLabel: `Confirmed legacy copy from ${kpi.id}`,
            sourceUpdated: today,
            legacyCopyProvenance: {
              copiedFromLegacyKpiId: kpi.id,
              confirmedByUid: params.auth.uid!,
              confirmedAt: serverTimestamp(),
            },
            monthRevision: 1,
            isSharedAcrossScopes: isShared,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            updatedByUid: params.auth.uid!,
          };
          tx.set(this.monthDocRef(kpi.id, params.targetYear, idx), payload);
          writtenDocs.push({ ...payload, createdAt: nowIso, updatedAt: nowIso });
        }

        return {
          ok: true,
          data: projectMonthDocsToSeries({
            workspaceId: this.workspaceId,
            kpiId: kpi.id,
            year: params.targetYear,
            docs: writtenDocs,
            fallbackIso: nowIso,
          })!,
        };
      });
    } catch (err) {
      const mapped = mapFirestoreError(err);
      return { ok: false, errorCode: mapped.errorCode, message: mapped.message };
    }
  }

  /**
   * Atomic CSV batch import into per-month docs inside a single Firestore `runTransaction`.
   * Rejects the entire batch if ANY row has wrong year, invalid month, invalid number, or forbidden KPI.
   */
  async commitCsvBatch(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    kpis: ReadonlyArray<KpiMetric>;
    goals: ReadonlyArray<StrategicGoal>;
    year: string;
    records: ReadonlyArray<ParsedCsvRecord>;
  }): Promise<KpiSeriesResult<number>> {
    if (!this.isWriteEnabled()) {
      return { ok: false, errorCode: 'feature_disabled', message: WRITE_DISABLED_ROLLBACK_MESSAGE };
    }
    if (!isValidSeriesYear(params.year)) {
      return { ok: false, errorCode: 'invalid_year', message: 'Year must be a 4-digit string.' };
    }
    if (!params.records.length) {
      return { ok: false, errorCode: 'invalid_value', message: 'No CSV records to import.' };
    }

    for (const r of params.records) {
      const rowYear = r.year || (r.month && /^\d{4}-\d{2}$/.test(r.month) ? r.month.slice(0, 4) : null);
      if (rowYear !== params.year) {
        return { ok: false, errorCode: 'invalid_year', message: `CSV row ${r.key} (${r.month}) expected year ${params.year}.` };
      }
      if (!Number.isInteger(r.index) || r.index < 0 || r.index > 11) {
        return { ok: false, errorCode: 'invalid_month', message: `Invalid month index for ${r.key}.` };
      }
      if (typeof r.actual !== 'number' || !Number.isFinite(r.actual)) {
        return { ok: false, errorCode: 'invalid_value', message: `Invalid actual for ${r.key}.` };
      }
      if (r.target !== null && (typeof r.target !== 'number' || !Number.isFinite(r.target))) {
        return { ok: false, errorCode: 'invalid_target', message: `Invalid target for ${r.key}.` };
      }
      const kpi = params.kpis.find((k) => k.id === r.key) || null;
      const authz = authorizeKpiSeriesAccess({
        action: 'write',
        auth: params.auth,
        workspace: params.workspace,
        kpi,
        goals: params.goals,
        requestedWorkspaceId: this.workspaceId,
      });
      if (!authz.ok) return { ok: false, errorCode: authz.errorCode, message: authz.message };
    }

    // Deduplicate/merge rows sharing the same (kpiId, monthIndex) so a single transaction
    // never issues two conflicting writes to the same month document.
    const mergedMap = new Map<string, ParsedCsvRecord>();
    for (const r of params.records) {
      const k = `${r.key}::${r.index}`;
      const existing = mergedMap.get(k);
      if (!existing) {
        mergedMap.set(k, { ...r });
      } else {
        mergedMap.set(k, {
          ...existing,
          actual: r.actual,
          target: r.target !== null ? r.target : existing.target,
        });
      }
    }
    const mergedRecords = Array.from(mergedMap.values());

    const today = new Date().toISOString().slice(0, 10);

    try {
      return await runTransaction(this.db, async (tx): Promise<KpiSeriesResult<number>> => {
        const refs = mergedRecords.map((r) => this.monthDocRef(r.key, params.year, r.index));
        const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));
        let writes = 0;

        for (let i = 0; i < mergedRecords.length; i++) {
          const r = mergedRecords[i];
          const kpi = params.kpis.find((k) => k.id === r.key)!;
          const authz = authorizeKpiSeriesAccess({
            action: 'write',
            auth: params.auth,
            workspace: params.workspace,
            kpi,
            goals: params.goals,
            requestedWorkspaceId: this.workspaceId,
          });
          if (!authz.ok) return { ok: false, errorCode: authz.errorCode, message: authz.message };

          const snap = snaps[i];
          const monthKey = monthIndexToKey(r.index);
          if (!snap.exists()) {
            tx.set(refs[i], {
              id: monthKey,
              year: params.year,
              monthIndex: r.index,
              monthKey,
              workspaceId: this.workspaceId,
              kpiId: kpi.id,
              ownerUid: kpi.ownerUid,
              memberUids: [...(params.workspace?.memberUids || kpi.memberUids)],
              direction: kpi.direction,
              actual: r.actual,
              target: r.target,
              createdOrigin: 'csv_import',
              sourceType: 'csv_import',
              sourceLabel: `CSV import (${params.year}-${monthKey})`,
              sourceUpdated: today,
              monthRevision: 1,
              isSharedAcrossScopes: authz.scopeInfo.isSharedAcrossScopes,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              updatedByUid: params.auth.uid!,
            });
            writes++;
          } else {
            const prev = snap.data() as Record<string, unknown>;
            if (prev.isSharedAcrossScopes !== authz.scopeInfo.isSharedAcrossScopes) {
              return {
                ok: false,
                errorCode: 'classification_conflict',
                message: `KPI-klassificeringen för ${kpi.id} krockar med redan sparade månadsdata (${params.year}-${monthKey}). Ändra inte delad/enhet-klassificeringen efter första månadsregistreringen.`,
              };
            }
            if (validateSeriesDirection(prev.direction) && prev.direction !== kpi.direction) {
              return {
                ok: false,
                errorCode: 'classification_conflict',
                message: `KPI-riktningen för ${kpi.id} krockar med redan sparade månadsdata (${params.year}-${monthKey}).`,
              };
            }
            const prevActual = typeof prev.actual === 'number' ? prev.actual : null;
            const prevTarget = typeof prev.target === 'number' ? prev.target : null;
            const nextTarget = r.target !== null ? r.target : prevTarget;
            if (r.actual === prevActual && nextTarget === prevTarget) continue;
            tx.update(refs[i], {
              actual: r.actual,
              target: nextTarget,
              sourceType: 'csv_import',
              sourceLabel: `CSV import (${params.year}-${monthKey})`,
              sourceUpdated: today,
              monthRevision: (typeof prev.monthRevision === 'number' ? prev.monthRevision : 0) + 1,
              updatedAt: serverTimestamp(),
              updatedByUid: params.auth.uid!,
            });
            writes++;
          }
        }

        return { ok: true, data: writes };
      });
    } catch (err) {
      const mapped = mapFirestoreError(err);
      return { ok: false, errorCode: mapped.errorCode, message: mapped.message };
    }
  }

  /**
   * Synchronizes a goal/Catchball target plan into the selected year's monthly KPI storage
   * (`series/{year}/months/{01..12}`) WITHOUT modifying legacy `kpis/{kpiId}.targets` or
   * rewriting historical months strictly before the last measured actual in Firestore.
   */
  async syncTargetPlanForYear(params: {
    auth: KpiAnnualSeriesAuthContext;
    workspace: WorkspaceDoc | null;
    kpi: KpiMetric | null;
    goals: ReadonlyArray<StrategicGoal>;
    year: string;
    targets: ReadonlyArray<number | null>;
    startMonthIndex?: number;
    sourceLabel?: string;
  }): Promise<KpiSeriesResult<{ updatedMonths: number[]; startMonthIndex: number }>> {
    if (!this.isWriteEnabled()) {
      return { ok: false, errorCode: 'feature_disabled', message: WRITE_DISABLED_ROLLBACK_MESSAGE };
    }
    if (!isValidSeriesYear(params.year)) {
      return { ok: false, errorCode: 'invalid_year', message: 'Year must be a 4-digit string.' };
    }
    if (!Array.isArray(params.targets) || params.targets.length !== 12) {
      return { ok: false, errorCode: 'invalid_target', message: 'Targets array must contain 12 monthly slots.' };
    }
    for (const t of params.targets) {
      if (t !== null && (typeof t !== 'number' || !Number.isFinite(t))) {
        return { ok: false, errorCode: 'invalid_target', message: 'Each monthly target must be a finite number or null.' };
      }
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
      return { ok: false, errorCode: 'invalid_direction', message: 'Invalid KPI direction.' };
    }

    const requestedStart =
      typeof params.startMonthIndex === 'number' && Number.isInteger(params.startMonthIndex)
        ? Math.max(0, Math.min(11, params.startMonthIndex))
        : 0;
    const today = new Date().toISOString().slice(0, 10);
    const sourceLabel = (params.sourceLabel || `Goal target sync (${authz.effectiveRole})`).slice(0, 200);

    try {
      return await runTransaction(
        this.db,
        async (tx): Promise<KpiSeriesResult<{ updatedMonths: number[]; startMonthIndex: number }>> => {
          const allRefs = Array.from({ length: 12 }, (_, idx) =>
            this.monthDocRef(kpi.id, params.year, idx)
          );
          const allSnaps = await Promise.all(allRefs.map((ref) => tx.get(ref)));

          let lastActualIdx = -1;
          for (let i = 11; i >= 0; i--) {
            if (!allSnaps[i].exists()) continue;
            const d = allSnaps[i].data() as Record<string, unknown>;
            if (typeof d.actual === 'number' && Number.isFinite(d.actual)) {
              lastActualIdx = i;
              break;
            }
          }
          // Preserve targets for every historical month strictly before the latest persisted actual.
          const effectiveStart = Math.max(requestedStart, lastActualIdx >= 0 ? lastActualIdx : 0);
          const updatedMonths: number[] = [];

          for (let i = effectiveStart; i < 12; i++) {
            const snap = allSnaps[i];
            const nextTarget = params.targets[i] ?? null;
            const monthKey = monthIndexToKey(i);

            if (!snap.exists()) {
              if (nextTarget === null) continue;
              tx.set(allRefs[i], {
                id: monthKey,
                year: params.year,
                monthIndex: i,
                monthKey,
                workspaceId: this.workspaceId,
                kpiId: kpi.id,
                ownerUid: kpi.ownerUid,
                memberUids: [...(params.workspace?.memberUids || kpi.memberUids)],
                direction: kpi.direction,
                actual: null,
                target: nextTarget,
                createdOrigin: 'direct_entry',
                sourceType: 'direct_entry',
                sourceLabel,
                sourceUpdated: today,
                monthRevision: 1,
                isSharedAcrossScopes: authz.scopeInfo.isSharedAcrossScopes,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
                updatedByUid: params.auth.uid!,
              });
              updatedMonths.push(i);
            } else {
              const prev = snap.data() as Record<string, unknown>;
              if (prev.isSharedAcrossScopes !== authz.scopeInfo.isSharedAcrossScopes) {
                return {
                  ok: false,
                  errorCode: 'classification_conflict',
                  message: `KPI-klassificeringen för ${kpi.id} krockar med redan sparade månadsdata (${params.year}-${monthKey}).`,
                };
              }
              if (validateSeriesDirection(prev.direction) && prev.direction !== kpi.direction) {
                return {
                  ok: false,
                  errorCode: 'classification_conflict',
                  message: `KPI-riktningen för ${kpi.id} krockar med redan sparade månadsdata (${params.year}-${monthKey}).`,
                };
              }
              const prevActual = typeof prev.actual === 'number' && Number.isFinite(prev.actual) ? prev.actual : null;
              const prevTarget = typeof prev.target === 'number' && Number.isFinite(prev.target) ? prev.target : null;
              if (prevTarget === nextTarget) continue;
              const curRev = typeof prev.monthRevision === 'number' ? prev.monthRevision : 0;
              tx.update(allRefs[i], {
                actual: prevActual,
                target: nextTarget,
                sourceType: 'direct_entry',
                sourceLabel,
                sourceUpdated: today,
                monthRevision: curRev + 1,
                updatedAt: serverTimestamp(),
                updatedByUid: params.auth.uid!,
              });
              updatedMonths.push(i);
            }
          }

          return { ok: true, data: { updatedMonths, startMonthIndex: effectiveStart } };
        }
      );
    } catch (err) {
      const mapped = mapFirestoreError(err);
      return { ok: false, errorCode: mapped.errorCode, message: mapped.message };
    }
  }
}
