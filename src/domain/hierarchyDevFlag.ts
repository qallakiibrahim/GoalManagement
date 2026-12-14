// Explicit dev/test-only feature gate for ID-based hierarchy testing with local emulator.
// OFF by default and statically disabled in Vite production builds (import.meta.env.PROD).

export const HIERARCHY_EMULATOR_PROJECT_ID = 'demo-safeqms-hierarchy';

/**
 * Returns true ONLY when explicitly enabled in local development or Node emulator test execution.
 * Strictly returns false in production builds and whenever no explicit opt-in flag is set.
 */
export function isHierarchyDevTestModeAllowed(): boolean {
  const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env;

  // Hard compile-time & runtime guard: NEVER available in production builds
  if (metaEnv?.PROD === true) {
    return false;
  }

  // Browser Vite dev opt-in: requires BOTH dev mode AND explicit VITE_ENABLE_HIERARCHY_DEV_TEST=true
  if (metaEnv?.DEV === true) {
    return metaEnv.VITE_ENABLE_HIERARCHY_DEV_TEST === 'true';
  }

  // Node/tsx isolated test runner opt-in: requires explicit SAFEQMS_HIERARCHY_EMULATOR_TEST=1 and non-production NODE_ENV
  if (typeof process !== 'undefined' && process.env) {
    if (process.env.NODE_ENV === 'production') {
      return false;
    }
    return process.env.SAFEQMS_HIERARCHY_EMULATOR_TEST === '1';
  }

  return false;
}

export const LOCAL_HIERARCHY_PROJECT_ID = 'local-id-hierarchy-workspace';

export function isOfflineDemoHierarchyActive(projectId?: string): boolean {
  if (!isHierarchyDevTestModeAllowed()) return false;
  return Boolean(projectId && projectId.startsWith('demo-'));
}

/**
 * Checks whether an ID-hierarchy data interface is active for the current workspace:
 * - 'workspace-id-model': real workspace (or built-in local synthetic ID-hierarchy workspace)
 *   whose data model & membership explicitly provide unit-ID hierarchy records.
 *   Legacy workspaces (such as Nordic Operations without orgUnits) leave hierarchyData undefined,
 *   so they stay on legacy behavior without automatic writes, guessing, or expanded access.
 * - 'emulator' (or omitted): keeps the strict dev/test opt-in guard for isolated emulator tests.
 */
export function isInjectedHierarchyDataActive(data?: {
  enabled?: boolean;
  source?: 'emulator' | 'workspace-id-model';
  projectId?: string;
  units?: unknown[];
}): boolean {
  if (!data?.enabled) return false;
  if (data.source === 'workspace-id-model') {
    return Array.isArray(data.units) && data.units.length > 0;
  }
  return isOfflineDemoHierarchyActive(data.projectId);
}
