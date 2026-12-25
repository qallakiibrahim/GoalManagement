// Pure, read-only view-model & session-resume helpers for the voluntary Guided Board Meeting
// inside existing DailyBoardPage (Tier 1–3).
// Reuses existing domain calculations (computeKpiStatus, pdcaExceptionQueue, blockerMatchesScope,
// visibleToRole, formatPeriodLabel) with zero data mutation and zero fabricated dates/periods.

import type {
  AppRoute,
  EscalatedBlocker,
  Initiative,
  KpiMetric,
  PdcaReview,
  ProjectA3,
  ProjectTask,
  PulseCard,
  SafeQmsRole,
  SafetyCrossMonth,
  StrategicGoal,
  WorkspaceMember,
} from '../types/safeqms';
import { ASSIGNED_DEPARTMENT, ASSIGNED_SITE } from '../types/safeqms';
import type { AppLanguage } from '../context/LanguageContext';
import {
  blockerMatchesScope,
  blockerTargetInfo,
  computeKpiStatus,
  isLimitedRole,
  kpiById,
  pdcaExceptionQueue,
  visibleToRole,
  type DomainSnapshot,
} from './syncEngine';
import {
  formatPeriodLabel,
  isValidMeasurement,
  resolveKpiSeriesYearContext,
  summarizeWorkspaceKpiProvenance,
  type KpiSeriesYearProvenance,
  type WorkspaceKpiProvenanceSummary,
} from './reportingPeriod';

export type DailyTier = 'tier1' | 'tier2' | 'tier3';
export type BoardMeetingStep = 1 | 2 | 3;

export const BOARD_MEETING_PAGE_SIZE = 5;

export interface PaginatedSlice<T> {
  items: T[];
  page: number;
  totalPages: number;
  totalItems: number;
  startItem: number; // 1-based, 0 when empty
  endItem: number; // 1-based, 0 when empty
  hasPrev: boolean;
  hasNext: boolean;
}

export function paginateMeetingItems<T>(
  allItems: ReadonlyArray<T>,
  requestedPage: number,
  pageSize = BOARD_MEETING_PAGE_SIZE
): PaginatedSlice<T> {
  const safeSize = Math.max(1, Math.trunc(pageSize));
  const totalItems = allItems.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safeRequested = Number.isFinite(requestedPage) ? Math.trunc(requestedPage) : 1;
  const page = Math.max(1, Math.min(totalPages, safeRequested));
  const startIdx = (page - 1) * safeSize;
  const items = allItems.slice(startIdx, startIdx + safeSize);
  return {
    items,
    page,
    totalPages,
    totalItems,
    startItem: totalItems === 0 ? 0 : startIdx + 1,
    endItem: totalItems === 0 ? 0 : startIdx + items.length,
    hasPrev: page > 1,
    hasNext: page < totalPages,
  };
}

export interface MeetingKpiItem {
  kpi: KpiMetric;
  status: ReturnType<typeof computeKpiStatus>;
  /** Explicit persisted source year from kpi.year ONLY, or null when unrecorded. */
  sourceYear: string | null;
  /** Conservative provenance classification (never inferred from selected Strategy Year). */
  provenance: KpiSeriesYearProvenance;
  /** Exact latest measured monthly period (e.g. "Jun 2027" or "Jul (År ej dokumenterat)"), or null when unmeasured. */
  measuredPeriodLabel: string | null;
  /** Latest planned target if available, even when actual is not yet measured. */
  plannedTarget: number | null;
  isDeviating: boolean;
}

export interface MeetingSafetyCrossSummary {
  scope: string;
  month: string;
  monthLabel: string;
  green: number;
  amber: number;
  red: number;
  loggedDays: number;
  ytdYear: string;
  ytdGreen: number;
  ytdAmber: number;
  ytdRed: number;
  ytdMonthsLogged: number;
  hasData: boolean;
}

export interface MeetingUnitSummary {
  scope: string;
  goalCount: number;
  riskKpiCount: number;
  openBlockerCount: number;
  openPulseCount: number;
  redSafetyDays: number;
}

export interface MeetingActionItemTier1 {
  kind: 'pulse_card';
  id: string;
  card: PulseCard;
  isOverdue: boolean;
  isDeviating: boolean;
  priorityRank: number;
}

export interface MeetingActionItemException {
  kind: 'exception';
  id: string;
  blocker: EscalatedBlocker;
  targetInfo: ReturnType<typeof blockerTargetInfo>;
  isDeviating: boolean;
}

export type MeetingPriorityKind = 'pulse_card' | 'task' | 'exception' | 'pdca_decision';

export interface MeetingPriorityItem {
  key: string;
  kind: MeetingPriorityKind;
  id: string;
  title: string;
  owner: string;
  scope: string;
  status: string;
  /** Real due date (YYYY-MM-DD) ONLY when present in source record; null otherwise. */
  due: string | null;
  /** Real raised date for escalated exceptions that do not have a due field (never mislabeled as due). */
  raisedAt: string | null;
  isOverdue: boolean;
  /** Existing record references for opening real details/routes without duplicating state. */
  card?: PulseCard;
  task?: ProjectTask;
  blocker?: EscalatedBlocker;
  targetRoute?: {
    route: AppRoute;
    routeId: string;
    code: string;
  };
  reviewId?: string;
}

export interface BoardMeetingViewModel {
  tier: DailyTier;
  scope: string;
  activeRole: SafeQmsRole;
  readOnly: boolean;
  year: string;
  /** Explicit KPI series year ONLY when all scoped KPIs share one persisted kpi.year; otherwise null. */
  kpiSeriesYear: string | null;
  /** Aggregated provenance summary across scoped KPIs for honest Step 1 disclaimers. */
  kpiProvenance: WorkspaceKpiProvenanceSummary;
  kpis: MeetingKpiItem[];
  deviatingKpiCount: number;
  notMeasuredKpiCount: number;
  safetyCross: MeetingSafetyCrossSummary;
  tier2Units: MeetingUnitSummary[];
  /** Step 2 items for Tier 1 (strictly scope-filtered PulseCards, never mixed with blockers). */
  tier1Actions: MeetingActionItemTier1[];
  /** Step 2 items for Tier 2 & 3 (strictly pdcaExceptionQueue blockers & auto signals, never mixed with PulseCards). */
  tier23Exceptions: MeetingActionItemException[];
  /** Step 3 real next priorities with accountability and real due dates only. */
  priorities: MeetingPriorityItem[];
}

export function isIsoDateOverdue(isoDate: string | undefined | null, referenceDateIso: string): boolean {
  if (!isoDate) return false;
  const trimmed = isoDate.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  return trimmed < referenceDateIso;
}

export function getAuthorizedUnitScopes(
  activeRole: SafeQmsRole,
  members?: ReadonlyArray<WorkspaceMember>,
  uid?: string | null
): Set<string> | null {
  if (!isLimitedRole(activeRole)) return null;
  const currentMember = uid ? members?.find((m) => m.uid === uid) : undefined;
  return new Set<string>([
    currentMember?.assignedDepartment || ASSIGNED_DEPARTMENT,
    currentMember?.assignedSite || ASSIGNED_SITE,
    'Organization',
  ]);
}

export function isPulseCardAuthorizedInMeeting(params: {
  card: PulseCard;
  scope: string;
  activeRole: SafeQmsRole;
  members?: ReadonlyArray<WorkspaceMember>;
  uid?: string | null;
}): boolean {
  const { card, scope, activeRole, members, uid } = params;
  if (!blockerMatchesScope(card.scope, scope)) return false;
  const permitted = getAuthorizedUnitScopes(activeRole, members, uid);
  if (permitted && !permitted.has(card.scope)) return false;
  return true;
}

function formatSafetyMonthLabel(monthStr: string, lang: AppLanguage): string {
  const m = /^(\d{4})-(\d{2})$/.exec((monthStr || '').trim());
  if (!m) return monthStr;
  const monthIndex = Number(m[2]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return monthStr;
  return formatPeriodLabel(m[1], monthIndex, lang, true);
}

function latestDefinedTarget(kpi: KpiMetric): number | null {
  if (!Array.isArray(kpi.targets)) return null;
  for (let i = kpi.targets.length - 1; i >= 0; i--) {
    if (isValidMeasurement(kpi.targets[i])) return Number(kpi.targets[i]);
  }
  return null;
}

function kpiStatusSortOrder(label: ReturnType<typeof computeKpiStatus>['label']): number {
  switch (label) {
    case 'Off track':
      return 0;
    case 'At risk':
      return 1;
    case 'On track':
      return 2;
    case 'Not measured':
    default:
      return 3;
  }
}

function compareDueDatesAsc(a: string | null, b: string | null): number {
  if (a && b) return a.localeCompare(b);
  if (a && !b) return -1;
  if (!a && b) return 1;
  return 0;
}

export interface BuildBoardMeetingInput {
  tier: DailyTier;
  scope: string;
  activeRole: SafeQmsRole;
  year: string;
  /** Optional actual year of the workspace KPI monthly series (prevents mislabeling 2027 values as 2029). */
  kpiSeriesYear?: string;
  safetyMonth: string;
  lang: AppLanguage;
  uid?: string | null;
  members?: ReadonlyArray<WorkspaceMember>;
  kpis: ReadonlyArray<KpiMetric>;
  goals: ReadonlyArray<StrategicGoal>;
  initiatives: ReadonlyArray<Initiative>;
  projects: ReadonlyArray<ProjectA3>;
  tasks: ReadonlyArray<ProjectTask>;
  blockers: ReadonlyArray<EscalatedBlocker>;
  pulseCards: ReadonlyArray<PulseCard>;
  safetyCross: ReadonlyArray<SafetyCrossMonth>;
  reviews: ReadonlyArray<PdcaReview>;
  domainSnapshot: DomainSnapshot;
  tier2Scopes: ReadonlyArray<string>;
  /** Optional deterministic YYYY-MM-DD reference date for overdue checks (defaults to today). */
  referenceDate?: string;
}

export function buildBoardMeetingViewModel(input: BuildBoardMeetingInput): BoardMeetingViewModel {
  const {
    tier,
    scope,
    activeRole,
    year,
    safetyMonth,
    lang,
    uid,
    members,
    kpis,
    goals,
    initiatives,
    projects,
    tasks,
    blockers,
    pulseCards,
    safetyCross,
    reviews,
    domainSnapshot,
    tier2Scopes,
  } = input;

  const referenceDate =
    input.referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(input.referenceDate)
      ? input.referenceDate
      : new Date().toISOString().slice(0, 10);

  const readOnly = activeRole === 'Auditor';
  const permittedUnits = getAuthorizedUnitScopes(activeRole, members, uid);

  // 1) Scoped & authorized PulseCards (used on Tier 1 Steps 2 & 3)
  const authorizedPulseCards = pulseCards.filter((card) =>
    isPulseCardAuthorizedInMeeting({ card, scope, activeRole, members, uid })
  );

  // 2) Scoped & authorized Escalated Blockers & Auto Signals (used on Tier 2/3 Steps 2 & 3)
  const scopedExceptions = pdcaExceptionQueue(domainSnapshot, scope, true);

  // 3) Scoped & authorized KPIs (exact existing computeKpiStatus, zero fabrication)
  const scopedKpiList: KpiMetric[] = (() => {
    if (scope === 'Organization' && !isLimitedRole(activeRole)) {
      return [...kpis];
    }
    const isUnitScoped = scope.startsWith('unit:');
    const targetUnitId = isUnitScoped ? scope.slice(5) : null;
    const matchingGoalKpis = new Set<string>();
    for (const g of goals) {
      if (!visibleToRole(g, activeRole)) continue;
      if (isUnitScoped) {
        if (!targetUnitId || g.unitId !== targetUnitId) continue;
      } else {
        if (!blockerMatchesScope(g.level, scope)) continue;
        if (permittedUnits && !permittedUnits.has(g.level)) continue;
      }
      if (g.kpi) matchingGoalKpis.add(g.kpi);
    }
    if (isUnitScoped && targetUnitId) {
      for (const k of kpis) {
        if (k.ownerUnitId === targetUnitId) matchingGoalKpis.add(k.id);
      }
    }
    // Also include KPIs explicitly linked on scoped PulseCards (Tier 1) or scoped Exceptions (Tier 2/3)
    if (tier === 'tier1') {
      for (const c of authorizedPulseCards) {
        if (c.kpi) matchingGoalKpis.add(c.kpi);
      }
    } else {
      for (const ex of scopedExceptions) {
        if (ex.targetType === 'kpi' && ex.targetId) matchingGoalKpis.add(ex.targetId);
      }
    }
    return kpis.filter((k) => matchingGoalKpis.has(k.id));
  })();

  const kpiProvenance = summarizeWorkspaceKpiProvenance({
    kpis: scopedKpiList,
    selectedYear: year,
    lang,
  });
  const kpiSeriesYear =
    kpiProvenance.explicitYears.length === 1 && !kpiProvenance.hasUnrecorded
      ? kpiProvenance.explicitYears[0]
      : null;

  const meetingKpis: MeetingKpiItem[] = scopedKpiList
    .map((kpi) => {
      const status = computeKpiStatus(kpi);
      const yearCtx = resolveKpiSeriesYearContext({
        kpi,
        selectedYear: year,
        lang,
      });
      const measuredPeriodLabel =
        status.month !== undefined && status.actual !== undefined
          ? yearCtx.formatMonthPeriod(status.month, true)
          : null;
      const plannedTarget = status.target !== undefined ? status.target : latestDefinedTarget(kpi);
      const isDeviating =
        yearCtx.provenance === 'explicit_match' &&
        (status.label === 'Off track' || status.label === 'At risk');
      return {
        kpi,
        status,
        sourceYear: yearCtx.sourceYear,
        provenance: yearCtx.provenance,
        measuredPeriodLabel,
        plannedTarget,
        isDeviating,
      };
    })
    .sort((a, b) => {
      const aEff = a.provenance === 'explicit_match' ? a.status.label : 'Not measured';
      const bEff = b.provenance === 'explicit_match' ? b.status.label : 'Not measured';
      const diff = kpiStatusSortOrder(aEff) - kpiStatusSortOrder(bEff);
      if (diff !== 0) return diff;
      return a.kpi.id.localeCompare(b.kpi.id);
    });

  // 4) Safety Cross summary for active scope & safetyMonth (strictly real logged days)
  const monthDoc = safetyCross.find((s) => s.scope === scope && s.month === safetyMonth);
  const monthDayVals = Object.values(monthDoc?.days || {});
  const green = monthDayVals.filter((v) => v === 'green').length;
  const amber = monthDayVals.filter((v) => v === 'amber').length;
  const red = monthDayVals.filter((v) => v === 'red').length;
  const ytdYear = (safetyMonth || year).slice(0, 4);
  const ytdDocs = safetyCross.filter((s) => s.scope === scope && s.month.startsWith(ytdYear));
  let ytdGreen = 0;
  let ytdAmber = 0;
  let ytdRed = 0;
  for (const doc of ytdDocs) {
    for (const v of Object.values(doc.days || {})) {
      if (v === 'green') ytdGreen++;
      else if (v === 'amber') ytdAmber++;
      else if (v === 'red') ytdRed++;
    }
  }
  const safetyCrossSummary: MeetingSafetyCrossSummary = {
    scope,
    month: safetyMonth,
    monthLabel: formatSafetyMonthLabel(safetyMonth, lang),
    green,
    amber,
    red,
    loggedDays: green + amber + red,
    ytdYear,
    ytdGreen,
    ytdAmber,
    ytdRed,
    ytdMonthsLogged: ytdDocs.length,
    hasData: green + amber + red > 0 || ytdDocs.length > 0,
  };

  // 5) Tier 2 unit summary (strictly filtered to authorized scopes matching active scope)
  const visibleTier2Scopes = tier2Scopes.filter((sc) => {
    if (sc.startsWith('unit:')) {
      return scope === 'Organization' || sc === scope;
    }
    if (permittedUnits && !permittedUnits.has(sc)) return false;
    return blockerMatchesScope(sc, scope);
  });
  const tier2Units: MeetingUnitSummary[] = visibleTier2Scopes.map((sc) => {
    const scGoals = sc.startsWith('unit:')
      ? goals.filter((g) => g.unitId === sc.slice(5) && visibleToRole(g, activeRole))
      : goals.filter((g) => g.level === sc && visibleToRole(g, activeRole));
    const riskKpiCount = scGoals.filter((g) => {
      const linkedKpi = kpiById([...kpis], g.kpi);
      if (!linkedKpi) return false;
      const kCtx = resolveKpiSeriesYearContext({ kpi: linkedKpi, selectedYear: year, lang });
      if (kCtx.provenance !== 'explicit_match') return false;
      const lbl = computeKpiStatus(linkedKpi).label;
      return lbl === 'Off track' || lbl === 'At risk';
    }).length;
    const openBlockerCount = blockers.filter((b) => b.scope === sc && b.status !== 'Resolved').length;
    const openPulseCount = pulseCards.filter((c) => c.scope === sc && c.status !== 'Done').length;
    const scCross = safetyCross.find((s) => s.scope === sc && s.month === safetyMonth)?.days || {};
    const redSafetyDays = Object.values(scCross).filter((v) => v === 'red').length;
    return {
      scope: sc,
      goalCount: scGoals.length,
      riskKpiCount,
      openBlockerCount,
      openPulseCount,
      redSafetyDays,
    };
  });

  // 6) Step 2 — Tier 1 PulseCards (prioritized: Escalated -> Overdue open -> Open w/ due -> Open -> Done)
  const tier1Actions: MeetingActionItemTier1[] = authorizedPulseCards
    .map((card) => {
      const isClosed = card.status === 'Done';
      const isOverdue = !isClosed && isIsoDateOverdue(card.due, referenceDate);
      const isDeviating = !isClosed && (card.status === 'Escalated' || isOverdue);
      const priorityRank = isClosed
        ? 4
        : card.status === 'Escalated' && isOverdue
          ? 0
          : card.status === 'Escalated'
            ? 1
            : isOverdue
              ? 2
              : 3;
      return {
        kind: 'pulse_card' as const,
        id: card.id,
        card,
        isOverdue,
        isDeviating,
        priorityRank,
      };
    })
    .sort((a, b) => {
      if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
      const dueCmp = compareDueDatesAsc(a.card.due?.trim() || null, b.card.due?.trim() || null);
      if (dueCmp !== 0) return dueCmp;
      return a.id.localeCompare(b.id);
    });

  // 7) Step 2 — Tier 2/3 Blockers & Auto Signals (exact pdcaExceptionQueue, never mixed with PulseCards)
  const lookupData = {
    goals: [...goals],
    kpis: [...kpis],
    initiatives: [...initiatives],
    projects: [...projects],
  };
  const tier23Exceptions: MeetingActionItemException[] = scopedExceptions.map((blocker) => ({
    kind: 'exception',
    id: blocker.id,
    blocker,
    targetInfo: blockerTargetInfo(blocker.targetType, blocker.targetId, lookupData),
    isDeviating: blocker.status !== 'Resolved',
  }));

  // 8) Step 3 — Next Priorities (real accountability & real dates ONLY)
  const priorities: MeetingPriorityItem[] = [];

  if (tier === 'tier1') {
    // Open PulseCards in scope
    for (const item of tier1Actions) {
      if (item.card.status === 'Done') continue;
      priorities.push({
        key: `pulse:${item.card.id}`,
        kind: 'pulse_card',
        id: item.card.id,
        title: item.card.title,
        owner: item.card.owner,
        scope: item.card.scope,
        status: item.card.status,
        due: item.card.due?.trim() || null,
        raisedAt: null,
        isOverdue: item.isOverdue,
        card: item.card,
      });
    }

    // Open Team Tasks in scope (exact same visibility rules as DailyBoardPage)
    const openScopedTasks = tasks.filter((task) => {
      if (task.status === 'Done') return false;
      const proj = projects.find((x) => x.id === task.project);
      const init = proj ? initiatives.find((i) => i.id === proj.initiative) : undefined;
      const goal = init ? goals.find((g) => g.id === init.goal) : undefined;
      if (activeRole === 'Basic user') return task.owner === 'Team Leader';
      if (permittedUnits && goal && !permittedUnits.has(goal.level)) return false;
      if (scope === 'Organization') return true;
      return !goal || blockerMatchesScope(goal.level, scope);
    });

    for (const task of openScopedTasks) {
      const proj = projects.find((x) => x.id === task.project);
      const init = proj ? initiatives.find((i) => i.id === proj.initiative) : undefined;
      const goal = init ? goals.find((g) => g.id === init.goal) : undefined;
      const due = task.due?.trim() || null;
      priorities.push({
        key: `task:${task.id}`,
        kind: 'task',
        id: task.id,
        title: task.title,
        owner: task.owner,
        scope: goal?.level || scope,
        status: task.status,
        due,
        raisedAt: null,
        isOverdue: isIsoDateOverdue(due, referenceDate),
        task,
        targetRoute: task.project
          ? { route: 'project', routeId: task.project, code: task.project }
          : undefined,
      });
    }

    priorities.sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      const dueCmp = compareDueDatesAsc(a.due, b.due);
      if (dueCmp !== 0) return dueCmp;
      if (a.status === 'Escalated' && b.status !== 'Escalated') return -1;
      if (b.status === 'Escalated' && a.status !== 'Escalated') return 1;
      return a.id.localeCompare(b.id);
    });
  } else {
    // Tier 2 / 3: Open PDCA Review decisions (with real due dates) + open escalated exceptions
    if (activeRole !== 'Basic user') {
      const authorizedReviews = reviews.filter((rev) => {
        if (!blockerMatchesScope(rev.scope, scope)) return false;
        if (permittedUnits && !permittedUnits.has(rev.scope)) return false;
        return true;
      });
      for (const rev of authorizedReviews) {
        (rev.decisions || []).forEach((dec, idx) => {
          if (dec.status === 'Done') return;
          const due = dec.due?.trim() || null;
          priorities.push({
            key: `decision:${rev.id}:${idx}`,
            kind: 'pdca_decision',
            id: `${rev.id}`,
            title: dec.text,
            owner: dec.owner,
            scope: rev.scope,
            status: dec.status,
            due,
            raisedAt: null,
            isOverdue: isIsoDateOverdue(due, referenceDate),
            reviewId: rev.id,
            targetRoute: { route: 'review', routeId: rev.id, code: rev.id },
          });
        });
      }
    }

    for (const ex of tier23Exceptions) {
      if (ex.blocker.status === 'Resolved') continue;
      priorities.push({
        key: `exception:${ex.id}`,
        kind: 'exception',
        id: ex.id,
        title: `${ex.targetInfo.typeLabel} ${ex.targetInfo.code} · ${ex.targetInfo.title}`,
        owner: ex.blocker.owner,
        scope: ex.blocker.scope,
        status: ex.blocker.status,
        due: null, // Blockers do not have a due date field — never fabricate one
        raisedAt: ex.blocker.raisedAt?.trim() || null,
        isOverdue: false,
        blocker: ex.blocker,
        targetRoute: {
          route: ex.targetInfo.route,
          routeId: ex.targetInfo.routeId,
          code: ex.targetInfo.code,
        },
        reviewId: ex.blocker.reviewId,
      });
    }

    const sevWeight: Record<string, number> = { Critical: 0, High: 1, Medium: 2 };
    priorities.sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      const dueCmp = compareDueDatesAsc(a.due, b.due);
      if (dueCmp !== 0) return dueCmp;
      const aSev = a.blocker ? (sevWeight[a.blocker.severity] ?? 3) : 2;
      const bSev = b.blocker ? (sevWeight[b.blocker.severity] ?? 3) : 2;
      if (aSev !== bSev) return aSev - bSev;
      return a.id.localeCompare(b.id);
    });
  }

  return {
    tier,
    scope,
    activeRole,
    readOnly,
    year,
    kpiSeriesYear,
    kpiProvenance,
    kpis: meetingKpis,
    deviatingKpiCount: meetingKpis.filter((k) => k.isDeviating).length,
    notMeasuredKpiCount: meetingKpis.filter(
      (k) => k.status.label === 'Not measured' || k.provenance !== 'explicit_match'
    ).length,
    safetyCross: safetyCrossSummary,
    tier2Units,
    tier1Actions,
    tier23Exceptions,
    priorities,
  };
}

// ---------------------------------------------------------------------------
// Ephemeral session-scoped return state (client-only sessionStorage, NOT DB)
// Allows navigating from Guided Board Meeting to a KPI/Project/Goal/Review
// and returning directly to the exact same step & page when scope/tier/role match.
// ---------------------------------------------------------------------------

export interface BoardMeetingResumeState {
  tier: DailyTier;
  scope: string;
  activeRole: SafeQmsRole;
  step: BoardMeetingStep;
  pages: Record<BoardMeetingStep, number>;
}

const MEETING_RESUME_PREFIX = 'safeqms_board_meeting_resume_v1';

export function getBoardMeetingResumeKey(uid?: string | null, workspaceId?: string | null): string {
  const safeUid = (uid || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeWs = (workspaceId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${MEETING_RESUME_PREFIX}:${safeUid}:${safeWs}`;
}

export function saveBoardMeetingResume(
  state: BoardMeetingResumeState,
  uid?: string | null,
  workspaceId?: string | null
): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.setItem(getBoardMeetingResumeKey(uid, workspaceId), JSON.stringify(state));
  } catch {
    // Ignore restricted sessionStorage environments silently
  }
}

export function readBoardMeetingResume(params: {
  uid?: string | null;
  workspaceId?: string | null;
  expectedScope: string;
  expectedRole: SafeQmsRole;
  expectedTier: DailyTier;
}): BoardMeetingResumeState | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(
      getBoardMeetingResumeKey(params.uid, params.workspaceId)
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BoardMeetingResumeState> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (
      parsed.scope !== params.expectedScope ||
      parsed.activeRole !== params.expectedRole ||
      parsed.tier !== params.expectedTier
    ) {
      return null;
    }
    const step: BoardMeetingStep =
      parsed.step === 1 || parsed.step === 2 || parsed.step === 3 ? parsed.step : 1;
    const rawPages = parsed.pages || ({} as Partial<Record<BoardMeetingStep, number>>);
    const normPage = (n: unknown) =>
      typeof n === 'number' && Number.isFinite(n) && n >= 1 ? Math.trunc(n) : 1;
    return {
      tier: parsed.tier,
      scope: parsed.scope,
      activeRole: parsed.activeRole,
      step,
      pages: {
        1: normPage(rawPages[1]),
        2: normPage(rawPages[2]),
        3: normPage(rawPages[3]),
      },
    };
  } catch {
    return null;
  }
}

export function clearBoardMeetingResume(uid?: string | null, workspaceId?: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.removeItem(getBoardMeetingResumeKey(uid, workspaceId));
  } catch {
    // Ignore restricted sessionStorage environments silently
  }
}
