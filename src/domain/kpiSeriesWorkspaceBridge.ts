// Unified WorkspaceContext Bridge for the Standard Monthly KPI Storage Backend.
//
// Guarantees:
// - ONE shared KPI storage adapter (`FirestoreKpiMonthlyStorageAdapter`) for all organizations
//   in the same app, Firebase project, and database. No parallel annual-series adapter.
// - Write activation flag is OFF by default (`VITE_ENABLE_KPI_MONTHLY_STORAGE === 'true'` /
//   `SAFEQMS_ENABLE_KPI_MONTHLY_STORAGE === '1'`).
// - Read-only rollback: when writes are disabled, the bridge STILL returns the monthly backend
//   in read-only mode so already-saved monthly values remain visible and all KPI writes fail
//   closed (NEVER falls back to a writable legacy KPI model or hides recorded outcomes).
// - ZERO imports of `src/lib/firebase.ts` or `firebase-applet-config.json`.

import type { Firestore } from 'firebase/firestore';
import type {
  KpiMetric,
  StrategicGoal,
  WorkspaceDoc,
  WorkspaceMember,
} from '../types/safeqms';
import type { KpiAnnualSeriesCapability } from '../context/WorkspaceDataContext';
import {
  authorizeKpiSeriesAccess,
  buildAllowedUnitScopeOptions,
  normalizeTwelveSlotArray,
  type KpiAnnualSeriesAuthContext,
  type KpiAnnualSeriesDoc,
  type KpiSeriesResult,
} from './kpiAnnualSeries';
import {
  FirestoreKpiMonthlyStorageAdapter,
  resolveEnvKpiMonthlyStorageAllowed,
} from './kpiMonthlyStorageFirestoreAdapter';

export interface WorkspaceKpiSeriesBackend {
  mode: 'monthly';
  adapter: FirestoreKpiMonthlyStorageAdapter;
  label: string;
}

export const MONTHLY_READ_ONLY_ROLLBACK_LABEL =
  'Skrivskyddat läge · Redan sparade månadsvärden visas (nya KPI-skrivningar pausade)';

export const MONTHLY_ACTIVE_LABEL =
  'Månadslagring · Ordinarie KPI-vy';

const ROLLBACK_WRITE_BLOCK_REASON =
  'KPI-skrivning är avstängd (skrivskyddat återställningsläge). Redan sparade månadsvärden visas fortsatt.';

export function resolveWorkspaceKpiSeriesBackend(params: {
  db: Firestore;
  workspaceId: string | null | undefined;
  projectId?: string;
  emulatorConnected?: boolean;
  /** Optional explicit override for tests; omitted reads env flag (OFF by default). */
  writeFlagOverride?: boolean;
}): WorkspaceKpiSeriesBackend | null {
  const workspaceId = (params.workspaceId || '').trim();
  if (!workspaceId) return null;

  const writesEnabled =
    typeof params.writeFlagOverride === 'boolean'
      ? params.writeFlagOverride
      : resolveEnvKpiMonthlyStorageAllowed({
          workspaceId,
          projectId: params.projectId,
          emulatorConnected: params.emulatorConnected,
        });

  return {
    mode: 'monthly',
    adapter: new FirestoreKpiMonthlyStorageAdapter({
      db: params.db,
      projectId: params.projectId,
      workspaceId,
      emulatorConnected: params.emulatorConnected,
      flagEnabled: writesEnabled,
    }),
    label: writesEnabled ? MONTHLY_ACTIVE_LABEL : MONTHLY_READ_ONLY_ROLLBACK_LABEL,
  };
}

export async function loadWorkspaceSeriesForYear(params: {
  backend: WorkspaceKpiSeriesBackend;
  auth: KpiAnnualSeriesAuthContext;
  workspace: WorkspaceDoc;
  kpis: ReadonlyArray<KpiMetric>;
  goals: ReadonlyArray<StrategicGoal>;
  year: string;
}): Promise<KpiSeriesResult<KpiAnnualSeriesDoc[]>> {
  // Always read saved monthly outcomes even during read-only rollback.
  return params.backend.adapter.listSeriesForYear({
    auth: params.auth,
    workspace: params.workspace,
    kpis: params.kpis,
    goals: params.goals,
    year: params.year,
  });
}

export function buildWorkspaceKpiSeriesCapability(params: {
  backend: WorkspaceKpiSeriesBackend | null;
  auth: KpiAnnualSeriesAuthContext;
  workspace: WorkspaceDoc | null;
  members: ReadonlyArray<WorkspaceMember>;
  goals: ReadonlyArray<StrategicGoal>;
  kpis: ReadonlyArray<KpiMetric>;
  seriesDocs: ReadonlyArray<KpiAnnualSeriesDoc>;
  onReload: () => void;
  onToast: (message: string, kind?: 'success' | 'error') => void;
}): KpiAnnualSeriesCapability | undefined {
  const { backend, auth, workspace, members, goals, kpis, seriesDocs, onReload, onToast } = params;
  if (!backend || !workspace) return undefined;

  const writesEnabled = backend.adapter.isWriteEnabled();
  const scopeBuild = buildAllowedUnitScopeOptions({
    auth,
    workspace,
    members: [...members],
    goals: [...goals],
    kpis: [...kpis],
  });

  return {
    enabled: true,
    storageMode: 'monthly',
    writesEnabled,
    isolatedSandboxLabel: writesEnabled ? MONTHLY_ACTIVE_LABEL : MONTHLY_READ_ONLY_ROLLBACK_LABEL,
    allowedScopes: scopeBuild.options,
    accessDeniedReason: scopeBuild.deniedReason,
    canWriteKpi: (kpiId: string) => {
      const legacyKpi = kpis.find((k) => k.id === kpiId) || null;
      const res = authorizeKpiSeriesAccess({
        action: 'write',
        auth,
        workspace,
        kpi: legacyKpi,
        goals: [...goals],
        requestedWorkspaceId: workspace.id,
      });
      if (!writesEnabled) {
        return {
          allowed: false,
          reason: ROLLBACK_WRITE_BLOCK_REASON,
          isSharedAcrossScopes: res.ok
            ? res.scopeInfo.isSharedAcrossScopes
            : res.errorCode === 'shared_kpi_restricted' || res.errorCode === 'ambiguous_scope_metadata',
        };
      }
      if (!res.ok) {
        return {
          allowed: false,
          reason: res.message,
          isSharedAcrossScopes:
            res.errorCode === 'shared_kpi_restricted' || res.errorCode === 'ambiguous_scope_metadata',
        };
      }
      return { allowed: true, isSharedAcrossScopes: res.scopeInfo.isSharedAcrossScopes };
    },
    previewLegacyCopyToYear: (kpiId: string, targetYear: string) => {
      const legacyKpi = kpis.find((k) => k.id === kpiId) || null;
      if (!legacyKpi) return { ok: false, errorCode: 'kpi_not_found', message: 'KPI not found.' };
      const existing = seriesDocs.some((d) => d.kpiId === kpiId && d.year === targetYear);
      const writeRes = authorizeKpiSeriesAccess({
        action: 'copy_legacy',
        auth,
        workspace,
        kpi: legacyKpi,
        goals: [...goals],
        requestedWorkspaceId: workspace.id,
      });
      const values = normalizeTwelveSlotArray(legacyKpi.values);
      const targets = normalizeTwelveSlotArray(legacyKpi.targets);
      const hasLegacyValues = values.some((v) => v !== null) || targets.some((v) => v !== null);
      const blockedReason = !writesEnabled
        ? ROLLBACK_WRITE_BLOCK_REASON
        : !writeRes.ok
          ? writeRes.message
          : existing
            ? `A ${targetYear} annual series already exists for ${kpiId}.`
            : !hasLegacyValues
              ? `Legacy KPI ${kpiId} has no numeric values or targets to copy.`
              : undefined;
      return {
        ok: true,
        data: {
          kpiId: legacyKpi.id,
          kpiName: legacyKpi.name,
          unit: legacyKpi.unit,
          direction: legacyKpi.direction,
          targetYear,
          values,
          targets,
          measuredMonthCount: values.filter((v) => v !== null).length,
          targetMonthCount: targets.filter((v) => v !== null).length,
          alreadyExistsForYear: existing,
          hasLegacyValues,
          isSharedAcrossScopes: Boolean(legacyKpi.isSharedAcrossScopes),
          sharedScopeNames: legacyKpi.sharedScopeNames || [],
          legacyDocRemainsReadOnly: true,
          canConfirm: !blockedReason,
          blockedReason,
        },
      };
    },
    confirmCopyLegacyToYear: async (kpiId: string, targetYear: string) => {
      const legacyKpi = kpis.find((k) => k.id === kpiId) || null;
      const res = await backend.adapter.confirmCopyLegacyToYear({
        auth,
        workspace,
        legacyKpi,
        goals: [...goals],
        targetYear,
        confirmed: true,
      });
      if (res.ok) {
        onReload();
        onToast(`Verified copy created for ${kpiId} (${targetYear})`, 'success');
      } else {
        onToast(res.message || 'Could not copy legacy KPI', 'error');
      }
      return res;
    },
  };
}
