import type { AppRoute, EnabledModules, SafeQmsRole } from '../types/safeqms';
import { isRouteEnabled } from './moduleConfig';

export interface InitialLandingParams {
  activeRole: SafeQmsRole;
  isActualAdmin: boolean;
  isBlankWorkspace: boolean;
  enabledModules: EnabledModules;
}

/**
 * Resolves the initial landing route when the app opens with an empty URL hash.
 * Pure UI-routing helper: uses only existing routes and never broadens permissions
 * or alters workspace/Firestore data access. Explicit hashes always take precedence.
 */
export function resolveInitialLandingRoute(params: InitialLandingParams): AppRoute {
  const { activeRole, isActualAdmin, isBlankWorkspace, enabledModules } = params;

  let candidate: AppRoute = 'myfocus';

  if (activeRole === 'General director') {
    candidate = 'overview';
  } else if (activeRole === 'Auditor') {
    candidate = 'overview';
  } else if (activeRole === 'Administratör' && isActualAdmin) {
    candidate = isBlankWorkspace ? 'onboarding' : 'myfocus';
  } else if (activeRole === 'Basic user') {
    candidate = 'myfocus';
  } else if (activeRole === 'Department director') {
    candidate = 'myfocus';
  } else {
    candidate = 'myfocus';
  }

  if (candidate === 'onboarding' && !(isActualAdmin && activeRole === 'Administratör')) {
    candidate = 'myfocus';
  }

  return isRouteEnabled(candidate, enabledModules) ? candidate : 'myfocus';
}

/**
 * Pure UI-routing guard: administrative onboarding is only shown when the user is
 * an actual workspace administrator AND is not previewing another role.
 */
export function canAccessAdminOnboardingView(isActualAdmin: boolean, activeRole: SafeQmsRole): boolean {
  return isActualAdmin && activeRole === 'Administratör';
}

/**
 * Resolves the allowed standard landing route when redirecting away from the
 * admin-only onboarding view (e.g. during non-admin role preview or direct hash deep link).
 */
export function resolveOnboardingAccessFallback(params: {
  activeRole: SafeQmsRole;
  enabledModules: EnabledModules;
}): AppRoute {
  return resolveInitialLandingRoute({
    activeRole: params.activeRole,
    isActualAdmin: false,
    isBlankWorkspace: false,
    enabledModules: params.enabledModules,
  });
}
