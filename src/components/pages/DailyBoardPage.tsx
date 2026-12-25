import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CornerDownRight,
  GripVertical,
  LayoutGrid,
  List,
  Play,
  Plus,
  Search,
} from 'lucide-react';
import { ALL_SCOPES, ASSIGNED_DEPARTMENT, ASSIGNED_SITE, AppRoute, PulseCard, SafetyDayState } from '../../types/safeqms';
import { useLanguage } from '../../context/LanguageContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  blockerMatchesScope,
  computeKpiStatus,
  isLimitedRole,
  kpiById,
  pdcaExceptionQueue,
  roleCan,
  visibleToRole,
} from '../../domain/syncEngine';
import {
  buildBoardMeetingViewModel,
  clearBoardMeetingResume,
  readBoardMeetingResume,
  saveBoardMeetingResume,
  type BoardMeetingStep,
} from '../../domain/boardMeetingViewModel';
import { Card, SectionHeader, StatusBadge } from '../ui/Badge';
import { ScopeBar } from '../ui/ScopeBar';
import { BlockerExceptionList } from '../ui/BlockerPanel';
import { BoardMeetingPanel } from '../ui/BoardMeetingPanel';
import { PulseCardDetailModal } from '../ui/PulseCardDetailModal';
import { AttachmentAuthContext, PulseCardAttachmentAdapter } from '../../domain/pulseCardAttachments';
import { createSharedAttachmentsClient, SharedAttachmentsClient } from '../../domain/sharedAttachmentsClient';
import { PulseCardEventAuthContext, PulseCardEventHistoryAdapter } from '../../domain/pulseCardEvents';
import {
  buildAvailableYears,
  formatPeriodLabel,
  getCurrentCalendarYear,
  isGoalActiveInYear,
  resolveKpiSeriesYearContext,
  summarizeWorkspaceKpiProvenance,
} from '../../domain/reportingPeriod';
import { buildNavigationScopeOptions } from '../../domain/scopeNavigation';
import { BackToBasicWorkLink } from './BasicWorkPage';

const SAFETY_CROSS_SLOTS: Array<number | null> = [
  null, null, 1, 2, 3, null, null,
  null, null, 4, 5, 6, null, null,
  7, 8, 9, 10, 11, 12, 13,
  14, 15, 16, 17, 18, 19, 20,
  21, 22, 23, 24, 25, 26, 27,
  null, null, 28, 29, 30, null, null,
  null, null, null, 31, null, null, null,
];

function buildSafetyMonthOptions(
  years: string[],
  lang: 'en' | 'sv'
): Array<{ value: string; label: string }> {
  const uniqueYears = [...new Set(years.filter((y) => /^\d{4}$/.test(y)))];
  const orderedYears = uniqueYears.length ? uniqueYears : [String(new Date().getFullYear())];
  const out: Array<{ value: string; label: string }> = [];
  for (const yr of orderedYears) {
    for (let mIdx = 0; mIdx < 12; mIdx++) {
      const mm = String(mIdx + 1).padStart(2, '0');
      out.push({
        value: `${yr}-${mm}`,
        label: formatPeriodLabel(yr, mIdx, lang, true),
      });
    }
  }
  return out;
}

export type DailyBoardViewMode = 'cards' | 'rows';

const DAILY_BOARD_VIEW_STORAGE_PREFIX = 'safeqms_daily_board_view_v1';

export function getDailyBoardViewStorageKey(uid?: string | null, workspaceId?: string | null): string {
  const safeUid = (uid || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeWs = (workspaceId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${DAILY_BOARD_VIEW_STORAGE_PREFIX}:${safeUid}:${safeWs}`;
}

export function readDailyBoardViewPreference(
  uid?: string | null,
  workspaceId?: string | null
): DailyBoardViewMode {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'cards';
    const raw = window.localStorage.getItem(getDailyBoardViewStorageKey(uid, workspaceId));
    return raw === 'rows' ? 'rows' : 'cards';
  } catch {
    return 'cards';
  }
}

export function writeDailyBoardViewPreference(
  mode: DailyBoardViewMode,
  uid?: string | null,
  workspaceId?: string | null
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const safeMode: DailyBoardViewMode = mode === 'rows' ? 'rows' : 'cards';
    window.localStorage.setItem(getDailyBoardViewStorageKey(uid, workspaceId), safeMode);
  } catch {
    // Ignore restricted storage environments silently
  }
}

export interface DailyBoardPageProps {
  /** Optional isolated attachment adapter override (used by isolated pilot tests; defaults to browser IndexedDB). */
  attachmentAdapter?: PulseCardAttachmentAdapter;
  /** Optional shared server-side attachment client override (defaults to /api/attachments/* with Firebase ID token). */
  sharedAttachmentClient?: SharedAttachmentsClient;
  /** Optional append-only subcollection event history adapter (UX-Iteration 7). */
  eventHistoryAdapter?: PulseCardEventHistoryAdapter;
  /** Optional deterministic YYYY-MM-DD reference date for overdue checks in guided board meeting tests. */
  meetingReferenceDate?: string;
}

export const DailyBoardPage: React.FC<DailyBoardPageProps> = ({
  attachmentAdapter,
  sharedAttachmentClient,
  eventHistoryAdapter,
  meetingReferenceDate,
}) => {
  const { lang, t, tScope } = useLanguage();
  const {
    user,
    workspaces,
    activeWorkspace,
    members,
    scope,
    year,
    setScope,
    activeRole,
    plans,
    kpis,
    goals,
    initiatives,
    projects,
    tasks,
    blockers,
    reviews,
    pulseCards,
    safetyCross,
    hierarchyData,
    domainSnapshot,
    dailyTier,
    setDailyTier,
    safetyMonth,
    setSafetyMonth,
    routeId,
    navigate,
    toggleSafetyDay,
    createPulseCard,
    savePulseCardDetails,
    movePulseCardStatus,
    togglePulseCardDone,
    escalatePulseCard,
    delegatePulseCard,
    addPulseCardComment,
    toggleTaskStatus,
    convertToPdcaDecision,
    resolveBlocker,
    reopenBlocker,
    kpiAnnualSeries,
  } = useWorkspace();

  const readOnly = activeRole === 'Auditor';
  const canReviewWrite = !readOnly && roleCan(activeRole, 'reviewWrite', null, { goals, initiatives });
  const resolvedSharedClient = useMemo(
    () =>
      sharedAttachmentClient ??
      createSharedAttachmentsClient({
        getIdToken: async () => {
          const maybeGetToken = (user as { getIdToken?: () => Promise<string> } | null)?.getIdToken;
          return typeof maybeGetToken === 'function' ? await maybeGetToken.call(user) : null;
        },
      }),
    [sharedAttachmentClient, user]
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [routeFilter, setRouteFilter] = useState<string>('ALL');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');

  // Local-only Cards / Rows view preference scoped per user + workspace (defaults to 'cards')
  const prefUid = user?.uid ?? null;
  const prefWorkspaceId = activeWorkspace?.id ?? null;
  const [boardView, setBoardView] = useState<DailyBoardViewMode>(() =>
    readDailyBoardViewPreference(prefUid, prefWorkspaceId)
  );

  // Voluntary Guided Board Meeting state (UX-Iteration 9 — zero new DB writes or data model)
  const initialMeetingResume = useMemo(
    () =>
      routeId === 'new'
        ? null
        : readBoardMeetingResume({
            uid: prefUid,
            workspaceId: prefWorkspaceId,
            expectedScope: scope,
            expectedRole: activeRole,
            expectedTier: dailyTier,
          }),
    // Only evaluate once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [meetingOpen, setMeetingOpen] = useState<boolean>(() => Boolean(initialMeetingResume));
  const [meetingStep, setMeetingStep] = useState<BoardMeetingStep>(
    () => initialMeetingResume?.step ?? 1
  );
  const [meetingPages, setMeetingPages] = useState<Record<BoardMeetingStep, number>>(
    () => initialMeetingResume?.pages ?? { 1: 1, 2: 1, 3: 1 }
  );
  const [meetingContextNotice, setMeetingContextNotice] = useState<string | null>(null);
  const prevMeetingContextRef = useRef({ scope, activeRole, dailyTier });

  useEffect(() => {
    setBoardView(readDailyBoardViewPreference(prefUid, prefWorkspaceId));
  }, [prefUid, prefWorkspaceId]);

  const handleSelectBoardView = (nextMode: DailyBoardViewMode) => {
    const normalized: DailyBoardViewMode = nextMode === 'rows' ? 'rows' : 'cards';
    setBoardView(normalized);
    writeDailyBoardViewPreference(normalized, prefUid, prefWorkspaceId);
  };

  const handleStartMeeting = () => {
    setMeetingContextNotice(null);
    setMeetingStep(1);
    setMeetingPages({ 1: 1, 2: 1, 3: 1 });
    setMeetingOpen(true);
    clearBoardMeetingResume(prefUid, prefWorkspaceId);
  };

  const handleExitMeeting = () => {
    setMeetingOpen(false);
    setMeetingContextNotice(null);
    clearBoardMeetingResume(prefUid, prefWorkspaceId);
  };

  const handleSelectMeetingStep = (nextStep: BoardMeetingStep) => {
    setMeetingStep(nextStep);
    setMeetingContextNotice(null);
  };

  const handleChangeMeetingPage = (stepNum: BoardMeetingStep, nextPage: number) => {
    setMeetingPages((prev) => ({ ...prev, [stepNum]: Math.max(1, nextPage) }));
  };

  const handleMeetingNavigateExternal = (targetRoute: AppRoute, targetId?: string) => {
    if (meetingOpen) {
      saveBoardMeetingResume(
        {
          tier: dailyTier,
          scope,
          activeRole,
          step: meetingStep,
          pages: meetingPages,
        },
        prefUid,
        prefWorkspaceId
      );
    }
    navigate(targetRoute, targetId);
  };

  // New quick card form
  const [newTitle, setNewTitle] = useState('');
  const [newRoute, setNewRoute] = useState<PulseCard['routeType']>('Direct fix');
  const [newKpi, setNewKpi] = useState('');
  const defaultOwnerForRole = activeRole === 'Basic user' ? 'Team Leader' : activeRole;
  const [newOwner, setNewOwner] = useState(defaultOwnerForRole);
  const [ownerCustomized, setOwnerCustomized] = useState(false);

  useEffect(() => {
    if (!ownerCustomized) {
      setNewOwner(defaultOwnerForRole);
    }
  }, [defaultOwnerForRole, ownerCustomized]);

  // Drag & Drop state
  const [dragCardId, setDragCardId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<PulseCard['status'] | null>(null);

  // Inline Delegate popover state
  const [delegateCardId, setDelegateCardId] = useState<string | null>(null);
  const [delegateScope, setDelegateScope] = useState<string>(ASSIGNED_DEPARTMENT);
  const [delegateOwner, setDelegateOwner] = useState<string>('Team Leader');
  const [delegateNote, setDelegateNote] = useState<string>('');

  // Opened Card Detail View
  const [drawerCardId, setDrawerCardId] = useState<string | null>(null);
  const drawerCard = useMemo(
    () => pulseCards.find((c) => c.id === drawerCardId) || null,
    [pulseCards, drawerCardId]
  );

  const newCardInputRef = useRef<HTMLInputElement | null>(null);
  const handledRouteIdRef = useRef<string | undefined>(undefined);

  const isDrawerCardAllowed = (card: PulseCard): boolean => {
    // 1. Active selected board scope must include the card's scope
    if (!blockerMatchesScope(card.scope, scope)) return false;

    // 2. Limited roles (Department director / Basic user) must also stay within their authorized unit scope
    if (isLimitedRole(activeRole)) {
      const currentMember = members?.find((m) => m.uid === user?.uid);
      const permittedUnitScopes = new Set<string>([
        currentMember?.assignedDepartment || ASSIGNED_DEPARTMENT,
        currentMember?.assignedSite || ASSIGNED_SITE,
        'Organization',
      ]);
      if (!permittedUnitScopes.has(card.scope)) return false;
    }
    return true;
  };

  const openDrawer = (c: PulseCard) => {
    if (!isDrawerCardAllowed(c)) return;
    setDrawerCardId(c.id);
  };

  // Re-evaluate open PulseCardDetailModal whenever scope, activeRole, or membership changes
  useEffect(() => {
    if (!drawerCard) return;
    if (!isDrawerCardAllowed(drawerCard)) {
      setDrawerCardId(null);
    }
  }, [drawerCard, scope, activeRole, members, user?.uid]);

  // Safely re-evaluate or reset guided board meeting & open modal whenever scope, role, or tier changes
  useEffect(() => {
    const prev = prevMeetingContextRef.current;
    const scopeChanged = prev.scope !== scope;
    const roleChanged = prev.activeRole !== activeRole;
    const tierChanged = prev.dailyTier !== dailyTier;
    if (!scopeChanged && !roleChanged && !tierChanged) return;
    prevMeetingContextRef.current = { scope, activeRole, dailyTier };

    // Always invalidate stale cross-scope/cross-role/cross-tier resume tokens
    clearBoardMeetingResume(prefUid, prefWorkspaceId);

    if (meetingOpen) {
      // Close any open detail modal on scope/role/tier switch so no wrong-unit card can linger
      setDrawerCardId(null);
      setMeetingPages({ 1: 1, 2: 1, 3: 1 });
      if (scopeChanged || roleChanged) {
        setMeetingContextNotice(
          t(
            `Board meeting updated for ${tScope(scope)}.`,
            `Tavelmötet uppdaterades för ${tScope(scope)}.`
          )
        );
      } else if (tierChanged) {
        const nextTierText =
          dailyTier === 'tier1'
            ? t('Tier 1 · Team Pulse', 'Nivå 1 · Teampuls')
            : dailyTier === 'tier2'
              ? t('Tier 2 · Site Scorecard', 'Nivå 2 · Anläggning')
              : t('Tier 3 · Obeya', 'Nivå 3 · Obeya');
        setMeetingContextNotice(
          t(
            `Board meeting switched to ${nextTierText}.`,
            `Tavelmötet växlade till ${nextTierText}.`
          )
        );
      }
    }
  }, [scope, activeRole, dailyTier, meetingOpen, prefUid, prefWorkspaceId, t, tScope]);

  useEffect(() => {
    if (!routeId) {
      handledRouteIdRef.current = undefined;
      return;
    }
    if (handledRouteIdRef.current === routeId) return;
    if (routeId === 'new') {
      handledRouteIdRef.current = routeId;
      setMeetingOpen(false);
      clearBoardMeetingResume(prefUid, prefWorkspaceId);
      window.setTimeout(() => {
        newCardInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        newCardInputRef.current?.focus();
      }, 60);
      return;
    }
    const matched = pulseCards.find((c) => c.id === routeId);
    if (matched && isDrawerCardAllowed(matched)) {
      handledRouteIdRef.current = routeId;
      openDrawer(matched);
    }
  }, [routeId, pulseCards, scope, activeRole, members, user?.uid]);

  // Safety Cross calculations for active scope + month & YTD cumulative
  const monthCrossDoc = safetyCross.find((s) => s.scope === scope && s.month === safetyMonth);
  const monthDays = monthCrossDoc?.days || {};
  const monthStats = useMemo(() => {
    const vals = Object.values(monthDays);
    return {
      green: vals.filter((v) => v === 'green').length,
      amber: vals.filter((v) => v === 'amber').length,
      red: vals.filter((v) => v === 'red').length,
    };
  }, [monthDays]);

  const ytdYearPrefix = safetyMonth.slice(0, 4);
  const ytdStats = useMemo(() => {
    const matching = safetyCross.filter((s) => s.scope === scope && s.month.startsWith(ytdYearPrefix));
    let green = 0;
    let amber = 0;
    let red = 0;
    for (const m of matching) {
      for (const v of Object.values(m.days || {})) {
        if (v === 'green') green++;
        else if (v === 'amber') amber++;
        else if (v === 'red') red++;
      }
    }
    return { green, amber, red, monthsLogged: matching.length };
  }, [safetyCross, scope, ytdYearPrefix]);

  // Scoped pulse cards
  const scopedCards = useMemo(() => {
    return pulseCards.filter((c) => {
      if (!blockerMatchesScope(c.scope, scope)) return false;
      if (routeFilter !== 'ALL' && c.routeType !== routeFilter) return false;
      if (ownerFilter !== 'ALL' && c.owner !== ownerFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${c.id} ${c.title} ${c.details || ''} ${c.owner} ${c.kpi || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [pulseCards, scope, dailyTier, routeFilter, ownerFilter, searchQuery]);

  const uniqueOwners = useMemo(
    () => [...new Set(pulseCards.map((c) => c.owner).filter(Boolean))],
    [pulseCards]
  );

  const activePlanYear = year || activeWorkspace?.year || getCurrentCalendarYear();
  const safetyMonthOptions = useMemo(() => {
    const selectedSafetyYear = /^\d{4}-/.test(safetyMonth) ? safetyMonth.slice(0, 4) : '';
    const availableYears = buildAvailableYears({
      selectedYear: activePlanYear,
      workspaceYear: activeWorkspace?.year,
      goals,
      kpis,
      plans,
      safetyCross,
      extraYears: selectedSafetyYear ? [selectedSafetyYear] : [],
    });
    return buildSafetyMonthOptions(availableYears, lang);
  }, [activePlanYear, activeWorkspace?.year, goals, kpis, plans, safetyCross, safetyMonth, lang]);

  // Live KPI strip filtered strictly for active scope & role (never fall back to unrelated KPIs)
  const scopedKpis = useMemo(() => {
    if (scope === 'Organization' && !isLimitedRole(activeRole)) return kpis;
    const isUnitScoped = scope.startsWith('unit:');
    const targetUnitId = isUnitScoped ? scope.slice(5) : null;

    const linkedIds = new Set(
      goals
        .filter((g) => {
          if (!visibleToRole(g, activeRole)) return false;
          if (!isGoalActiveInYear(g, activePlanYear)) return false;
          if (isUnitScoped) {
            return Boolean(targetUnitId && g.unitId === targetUnitId);
          }
          return g.level === scope || (scope === ASSIGNED_SITE && g.level.startsWith('Department:'));
        })
        .map((g) => g.kpi)
        .filter(Boolean)
    );
    if (isUnitScoped && targetUnitId) {
      for (const k of kpis) {
        if (k.ownerUnitId === targetUnitId) linkedIds.add(k.id);
        if (
          k.isSharedAcrossScopes === true &&
          goals.some((g) => visibleToRole(g, activeRole) && g.kpi === k.id && g.unitId === targetUnitId)
        ) {
          linkedIds.add(k.id);
        }
      }
    }
    for (const c of scopedCards) {
      if (c.kpi) linkedIds.add(c.kpi);
    }
    return kpis.filter((k) => linkedIds.has(k.id));
  }, [kpis, goals, scopedCards, scope, activeRole, activePlanYear]);

  // Quick Add KPI options strictly bounded to the active scope and allowed unitIds (never leak foreign sites)
  const quickAddKpis = useMemo(() => {
    const allowedScopes = kpiAnnualSeries?.enabled ? kpiAnnualSeries.allowedScopes : undefined;
    if (!Array.isArray(allowedScopes)) return scopedKpis;
    if (allowedScopes.some((opt) => opt.value === 'Organization') && scope === 'Organization') {
      return scopedKpis;
    }
    const allowedUnitIds = new Set(
      allowedScopes.filter((opt) => opt.value.startsWith('unit:')).map((opt) => opt.value.slice(5))
    );
    return scopedKpis.filter((k) => {
      if (k.ownerUnitId && allowedUnitIds.has(k.ownerUnitId)) return true;
      if (k.isSharedAcrossScopes === true) {
        return goals.some((g) => g.kpi === k.id && Boolean(g.unitId && allowedUnitIds.has(g.unitId)));
      }
      return false;
    });
  }, [scopedKpis, kpiAnnualSeries?.enabled, kpiAnnualSeries?.allowedScopes, scope, goals]);

  useEffect(() => {
    if (newKpi && !quickAddKpis.some((k) => k.id === newKpi)) {
      setNewKpi('');
    }
  }, [newKpi, quickAddKpis]);

  const kpiProvenanceSummary = useMemo(
    () =>
      summarizeWorkspaceKpiProvenance({
        kpis: scopedKpis,
        selectedYear: activePlanYear,
        workspaceBaseYear: activeWorkspace?.year,
        lang,
      }),
    [scopedKpis, activePlanYear, activeWorkspace?.year, lang]
  );

  // Scoped Team Tasks
  const visibleTasks = useMemo(() => {
    return tasks.filter((t) => {
      const p = projects.find((x) => x.id === t.project);
      const init = p ? initiatives.find((i) => i.id === p.initiative) : undefined;
      const g = init ? goals.find((x) => x.id === init.goal) : undefined;
      if (activeRole === 'Basic user') return t.owner === 'Team Leader';
      if (scope === 'Organization') return true;
      if (scope.startsWith('unit:')) return !g || g.unitId === scope.slice(5);
      return !g || blockerMatchesScope(g.level, scope);
    });
  }, [tasks, projects, initiatives, goals, activeRole, scope]);

  // Tier 2 Site/Department Scorecard tiles (full org navigation for leadership; strictly grant-bounded for limited roles)
  const tier2Scopes = useMemo(() => {
    const navOptions = buildNavigationScopeOptions({
      activeRole,
      hierarchyUnits: hierarchyData?.units,
      goals,
      kpis,
      plans,
      kpiAnnualSeries,
      tScope,
    });
    return navOptions.filter((opt) => opt.value !== 'Organization').map((opt) => opt.value);
  }, [activeRole, hierarchyData?.units, goals, kpis, plans, kpiAnnualSeries, tScope]);

  const obeyaExceptions = pdcaExceptionQueue(domainSnapshot, scope, true);
  const manualExceptionCount = obeyaExceptions.filter((b) => !b.isAuto).length;
  const autoSignalCount = obeyaExceptions.filter((b) => b.isAuto).length;

  const tier2Summary = useMemo(() => {
    let riskKpis = 0;
    let openPulse = 0;
    let redDays = 0;
    for (const sc of tier2Scopes) {
      const scGoals = sc.startsWith('unit:')
        ? goals.filter((g) => g.unitId === sc.slice(5))
        : goals.filter((g) => g.level === sc);
      riskKpis += scGoals.filter((g) => {
        const linkedKpi = kpiById(kpis, g.kpi);
        if (!linkedKpi) return false;
        const kCtx = resolveKpiSeriesYearContext({ kpi: linkedKpi, selectedYear: activePlanYear, lang });
        if (kCtx.provenance !== 'explicit_match') return false;
        const l = computeKpiStatus(linkedKpi).label;
        return l === 'Off track' || l === 'At risk';
      }).length;
      openPulse += pulseCards.filter((c) => c.scope === sc && c.status !== 'Done').length;
      const scCross = safetyCross.find((s) => s.scope === sc && s.month === safetyMonth)?.days || {};
      redDays += Object.values(scCross).filter((v) => v === 'red').length;
    }
    return { riskKpis, openPulse, redDays };
  }, [tier2Scopes, goals, kpis, activePlanYear, lang, pulseCards, safetyCross, safetyMonth]);

  const meetingViewModel = useMemo(
    () =>
      buildBoardMeetingViewModel({
        tier: dailyTier,
        scope,
        activeRole,
        year: activePlanYear,
        safetyMonth,
        lang,
        uid: user?.uid,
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
        referenceDate: meetingReferenceDate,
      }),
    [
      dailyTier,
      scope,
      activeRole,
      year,
      activeWorkspace?.year,
      safetyMonth,
      lang,
      user?.uid,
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
      meetingReferenceDate,
    ]
  );

  const handleAddCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await createPulseCard({
      title: newTitle,
      routeType: newRoute,
      kpi: newKpi,
      owner: newOwner || 'Team Leader',
    });
    setNewTitle('');
  };

  const renderViewSwitcher = (testIdPrefix: 'daily-view' | 'tier-exception-view', ariaLabel: string) => (
    <div
      role="group"
      aria-label={ariaLabel}
      data-testid={`${testIdPrefix}-switcher`}
      className="inline-flex rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] p-0.5 shrink-0"
    >
      <button
        type="button"
        data-testid={`${testIdPrefix}-cards`}
        aria-pressed={boardView === 'cards'}
        onClick={() => handleSelectBoardView('cards')}
        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap ${
          boardView === 'cards'
            ? 'bg-teal-700 text-white dark:bg-teal-600'
            : 'text-[var(--muted)] hover:text-[var(--ink)]'
        }`}
      >
        <LayoutGrid className="w-3.5 h-3.5" />
        <span>{t('Cards', 'Kort')}</span>
      </button>
      <button
        type="button"
        data-testid={`${testIdPrefix}-rows`}
        aria-pressed={boardView === 'rows'}
        onClick={() => handleSelectBoardView('rows')}
        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap ${
          boardView === 'rows'
            ? 'bg-teal-700 text-white dark:bg-teal-600'
            : 'text-[var(--muted)] hover:text-[var(--ink)]'
        }`}
      >
        <List className="w-3.5 h-3.5" />
        <span>{t('Rows', 'Rader')}</span>
      </button>
    </div>
  );

  const renderTierHeader = (opts: {
    tier: 'tier1' | 'tier2' | 'tier3';
    kicker: string;
    title: string;
    purpose: string;
    metrics: string[];
    action?: React.ReactNode;
  }) => (
    <Card
      data-testid="daily-tier-header"
      data-tier={opts.tier}
      className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 min-w-0 max-w-full"
    >
      <div className="min-w-0 space-y-0.5 flex-1 basis-60">
        <div className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
          {opts.kicker} <span aria-hidden="true">·</span> {tScope(scope)}
        </div>
        <h2 className="text-sm sm:text-base font-bold text-[var(--ink)] tracking-tight break-words">
          {opts.title}
        </h2>
        <p className="text-xs text-[var(--muted)] leading-relaxed break-words">{opts.purpose}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 shrink-0">
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-[var(--muted)]">
          {opts.metrics.map((metric, idx) => (
            <React.Fragment key={metric}>
              {idx > 0 && <span aria-hidden="true">·</span>}
              <span>{metric}</span>
            </React.Fragment>
          ))}
        </div>
        {opts.action}
      </div>
    </Card>
  );

  const renderExceptionSection = (opts: {
    tier: 'tier2' | 'tier3';
    title: string;
    emptyMessage: string;
    showPdcaLink?: boolean;
  }) => (
    <Card
      data-testid={`daily-${opts.tier}-exceptions`}
      className="p-4 sm:p-5 space-y-3.5 min-w-0 max-w-full"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border)]">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <h3 className="text-sm font-bold text-[var(--ink)] break-words">
              {opts.title}{' '}
              <span className="font-mono tabular-nums text-[var(--muted)]">({obeyaExceptions.length})</span>
            </h3>
          </div>
          <div className="text-xs text-[var(--muted)]">
            {tScope(scope)} <span aria-hidden="true">·</span>{' '}
            <span className="font-mono tabular-nums">{manualExceptionCount}</span>{' '}
            {t('blockers', 'hinder')} <span aria-hidden="true">·</span>{' '}
            <span className="font-mono tabular-nums">{autoSignalCount}</span>{' '}
            {t('auto signals', 'autosignaler')}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {opts.showPdcaLink && (
            <button
              type="button"
              data-testid="daily-tier3-open-pdca"
              onClick={() => navigate('reviews')}
              className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              {t('Open PDCA Reviews →', 'Öppna PDCA-genomgångar →')}
            </button>
          )}
          {renderViewSwitcher(
            'tier-exception-view',
            t('Exception list view mode', 'Visningsläge för avvikelselista')
          )}
        </div>
      </div>

      <BlockerExceptionList
        items={obeyaExceptions}
        viewMode={boardView}
        emptyMessage={opts.emptyMessage}
      />
    </Card>
  );

  const renderKanbanBoard = (sectionTitle?: string) => {
    const columns: Array<{ status: PulseCard['status']; title: string; subtitle: string }> = [
      { status: 'Team action', title: t('Team Action', 'Teamåtgärd'), subtitle: t('Owned by shift / tier 1 team', 'Ägs av skift / nivå 1-team') },
      { status: 'Escalated', title: t('Escalated', 'Eskalerad'), subtitle: t('Tier 2/3 & PDCA support needed', 'Kräver nivå 2/3- & PDCA-stöd') },
      { status: 'Done', title: t('Done', 'Klar'), subtitle: t('Verified & closed countermeasures', 'Verifierade & stängda åtgärder') },
    ];

    const toggleInlineDelegate = (c: PulseCard) => {
      if (delegateCardId === c.id) {
        setDelegateCardId(null);
      } else {
        setDelegateCardId(c.id);
        setDelegateScope(c.scope || ASSIGNED_DEPARTMENT);
        setDelegateOwner('Team Leader');
        setDelegateNote('');
      }
    };

    const renderCardActionButtons = (c: PulseCard, layout: 'card' | 'row') => {
      if (readOnly) return null;
      return (
        <div
          className={
            layout === 'card'
              ? 'flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border)]'
              : 'flex flex-wrap items-center lg:justify-end gap-1.5'
          }
        >
          <button
            type="button"
            data-testid={`pulse-action-done-${c.id}`}
            onClick={() => togglePulseCardDone(c.id)}
            className="rounded border border-[var(--border-strong)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer whitespace-nowrap"
          >
            {c.status === 'Done' ? t('Reopen', 'Återöppna') : t('✓ Done', '✓ Klar')}
          </button>
          {c.status !== 'Escalated' && (
            <button
              type="button"
              data-testid={`pulse-action-escalate-${c.id}`}
              onClick={() => escalatePulseCard(c.id)}
              className="rounded border border-rose-600/25 bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-500/15 dark:border-rose-400/25 dark:bg-rose-400/10 dark:text-rose-300 cursor-pointer whitespace-nowrap"
            >
              {t('↑ Escalate', '↑ Eskalera')}
            </button>
          )}
          <button
            type="button"
            data-testid={`pulse-action-delegate-${c.id}`}
            onClick={() => toggleInlineDelegate(c)}
            className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer whitespace-nowrap"
          >
            <CornerDownRight className="w-3 h-3" />
            {t('Delegate', 'Delegera')}
          </button>
          {c.project && (
            <button
              type="button"
              data-testid={`pulse-action-a3-${c.id}`}
              onClick={() => navigate('project', c.project)}
              className={`${layout === 'card' ? 'ml-auto ' : ''}text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap`}
            >
              A3 {c.project}
            </button>
          )}
        </div>
      );
    };

    const renderInlineDelegateForm = (c: PulseCard) => {
      if (readOnly || delegateCardId !== c.id) return null;
      return (
        <div
          data-testid={`pulse-inline-delegate-${c.id}`}
          className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] p-2.5 space-y-2 text-xs"
        >
          <div className="font-semibold text-[var(--ink)]">{t('Delegate to Team / Owner', 'Delegera till team / ägare')}</div>
          <select
            value={delegateScope}
            onChange={(e) => setDelegateScope(e.target.value)}
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-xs"
          >
            {ALL_SCOPES.map((s) => (
              <option key={s} value={s}>
                {tScope(s)}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={delegateOwner}
            onChange={(e) => setDelegateOwner(e.target.value)}
            placeholder={t('New accountable owner', 'Ny ansvarig ägare')}
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-xs"
          />
          <input
            type="text"
            value={delegateNote}
            onChange={(e) => setDelegateNote(e.target.value)}
            placeholder={t('Delegation instruction (optional)', 'Instruktion (valfritt)')}
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-xs"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setDelegateCardId(null)}
              className="rounded border border-[var(--border-strong)] px-2 py-1 text-[11px] cursor-pointer"
            >
              {t('Cancel', 'Avbryt')}
            </button>
            <button
              type="button"
              data-testid={`pulse-inline-delegate-confirm-${c.id}`}
              onClick={async () => {
                await delegatePulseCard(c.id, delegateScope, delegateOwner, delegateNote);
                setDelegateCardId(null);
              }}
              className="rounded bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700 cursor-pointer"
            >
              {t('Confirm Delegate', 'Bekräfta delegering')}
            </button>
          </div>
        </div>
      );
    };

    return (
      <div className="space-y-4 min-w-0 max-w-full">
        {sectionTitle && (
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
            <h3 className="text-sm font-bold text-[var(--ink)]">
              {sectionTitle}{' '}
              <span className="font-mono tabular-nums text-[var(--muted)]">({scopedCards.length})</span>
            </h3>
            <span className="text-xs text-[var(--muted)]">
              {t('Pulse Cards (PC) · click any card to inspect details', 'Pulskort (PC) · klicka på kort för detaljer')}
            </span>
          </div>
        )}
        {/* Filter + View Switcher + Quick Add Toolbar */}
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0 sm:min-w-[240px]">
              <div className="relative flex-1 min-w-[160px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('Search Kanban cards...', 'Sök Kanban-kort...')}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] pl-8 pr-3 py-1.5 text-xs text-[var(--ink)]"
                />
              </div>
              <select
                value={routeFilter}
                onChange={(e) => setRouteFilter(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)]"
              >
                <option value="ALL">{t('All paths', 'Alla spår')}</option>
                <option value="Direct fix">{t('Direct fix', 'Snabbåtgärd')}</option>
                <option value="A3">A3</option>
                <option value="Escalate">{t('Escalate', 'Eskalera')}</option>
              </select>
              <select
                value={ownerFilter}
                onChange={(e) => setOwnerFilter(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)]"
              >
                <option value="ALL">{t('All owners', 'Alla ägare')}</option>
                {uniqueOwners.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-[var(--muted)] hidden xl:inline">
                {boardView === 'cards'
                  ? t('Drag cards across columns or click any card to inspect details', 'Dra kort mellan kolumner eller klicka på ett kort för detaljer')
                  : t('Click any ID or title to inspect full card details', 'Klicka på ID eller rubrik för fullständiga kortdetaljer')}
              </span>
              {renderViewSwitcher('daily-view', t('Board view mode', 'Visningsläge för åtgärdstavla'))}
            </div>
          </div>

          {!readOnly && (
            <form onSubmit={handleAddCard} className="grid grid-cols-1 md:grid-cols-12 gap-2 pt-2 border-t border-[var(--border)]">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={t('Add Tier 1 deviation, countermeasure, or stand-up action...', 'Lägg till avvikelse, motåtgärd eller daglig åtgärd...')}
                className="md:col-span-5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
              />
              <select
                value={newRoute}
                onChange={(e) => setNewRoute(e.target.value as PulseCard['routeType'])}
                className="md:col-span-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
              >
                <option value="Direct fix">{t('Direct fix', 'Snabbåtgärd')}</option>
                <option value="A3">A3</option>
                <option value="Escalate">{t('Escalate', 'Eskalera')}</option>
              </select>
              <select
                value={newKpi}
                onChange={(e) => setNewKpi(e.target.value)}
                className="md:col-span-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
              >
                <option value="">{t('No KPI link', 'Ingen KPI-koppling')}</option>
                {quickAddKpis.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.id} · {k.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newOwner}
                onChange={(e) => {
                  setOwnerCustomized(true);
                  setNewOwner(e.target.value);
                }}
                placeholder={t('Owner', 'Ägare')}
                className="md:col-span-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
              />
              <button
                type="submit"
                className="md:col-span-1 inline-flex items-center justify-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('Add', 'Lägg till')}
              </button>
            </form>
          )}
        </Card>

        {boardView === 'cards' ? (
          /* 3 Kanban Columns with Drag & Drop (default view) */
          <div data-testid="daily-cards-view" className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {columns.map((col) => {
              const colCards = scopedCards.filter((c) => c.status === col.status);
              const isOver = dragOverCol === col.status;
              return (
                <div
                  key={col.status}
                  onDragOver={(e) => {
                    if (readOnly) return;
                    e.preventDefault();
                    setDragOverCol(col.status);
                  }}
                  onDragLeave={() => {
                    if (dragOverCol === col.status) setDragOverCol(null);
                  }}
                  onDrop={async (e) => {
                    e.preventDefault();
                    setDragOverCol(null);
                    const cid = e.dataTransfer.getData('text/plain') || dragCardId;
                    setDragCardId(null);
                    if (cid && !readOnly) {
                      await movePulseCardStatus(cid, col.status);
                    }
                  }}
                  className={`rounded-xl border p-3.5 space-y-3 min-h-[260px] transition-colors ${
                    isOver
                      ? 'border-teal-600 bg-teal-600/10 dark:border-teal-400 dark:bg-teal-400/10'
                      : 'border-[var(--border)] bg-[var(--surface-subtle)]/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
                    <div>
                      <div className="text-xs font-bold text-[var(--ink)]">{col.title}</div>
                      <div className="text-[11px] text-[var(--muted)]">{col.subtitle}</div>
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums text-[var(--muted)]">
                      {colCards.length}
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {colCards.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-[var(--border-strong)] p-4 text-center text-xs text-[var(--muted)]">
                        {t('Drop cards here', 'Släpp kort här')}
                      </div>
                    ) : (
                      colCards.map((c) => (
                        <div
                          key={c.id}
                          data-testid={`daily-card-${c.id}`}
                          draggable={!readOnly}
                          onDragStart={(e) => {
                            setDragCardId(c.id);
                            e.dataTransfer.setData('text/plain', c.id);
                          }}
                          onDragEnd={() => {
                            setDragCardId(null);
                            setDragOverCol(null);
                          }}
                          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2 hover:border-teal-500 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openDrawer(c)}
                              className="text-left flex-1 min-w-0 cursor-pointer group"
                            >
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span className="font-mono font-bold text-[var(--muted)]">{c.id}</span>
                                <StatusBadge label={c.routeType} />
                                {c.blockerId && <StatusBadge label={c.blockerId} tone="red" />}
                              </div>
                              <div className="mt-1 text-xs font-semibold text-[var(--ink)] group-hover:text-teal-600 dark:group-hover:text-teal-400">
                                {c.title}
                              </div>
                            </button>
                            {!readOnly && (
                              <span className="text-[var(--muted)] cursor-grab pt-0.5" title={t('Drag card', 'Dra kort')}>
                                <GripVertical className="w-3.5 h-3.5" />
                              </span>
                            )}
                          </div>

                          <div className="text-[11px] text-[var(--muted)]">
                            {c.owner} · {tScope(c.scope)}
                            {c.due ? ` · ${t('Due', 'Förfaller')} ${c.due}` : ''}
                            {c.kpi ? ` · ${c.kpi}` : ''}
                          </div>

                          {c.delegatedBy && (
                            <div className="rounded bg-sky-500/10 px-2 py-1 text-[11px] text-sky-800 dark:bg-sky-400/10 dark:text-sky-300">
                              {t('Delegated by', 'Delegerad av')} {c.delegatedBy} ({c.delegatedAt})
                            </div>
                          )}

                          {renderCardActionButtons(c, 'card')}
                          {renderInlineDelegateForm(c)}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Compact Responsive Rows View (single DOM, exact same filtered dataset & handlers) */
          <Card data-testid="daily-rows-view" className="overflow-hidden min-w-0 max-w-full">
            <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-2.5 bg-[var(--surface-subtle)] border-b border-[var(--border)] text-[11px] font-semibold text-[var(--muted)]">
              <div className="lg:col-span-4">{t('ID & Title', 'ID & Rubrik')}</div>
              <div className="lg:col-span-2">{t('Status & Path', 'Status & Spår')}</div>
              <div className="lg:col-span-2">{t('Owner & Unit', 'Ansvarig & Enhet')}</div>
              <div className="lg:col-span-1">{t('Due', 'Deadline')}</div>
              <div className="lg:col-span-1">KPI</div>
              <div className="lg:col-span-2 text-right">{readOnly ? '' : t('Actions', 'Åtgärder')}</div>
            </div>

            {scopedCards.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--muted)]">
                {t('No cards match the current filters.', 'Inga kort matchar aktuella filter.')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {scopedCards.map((c) => (
                  <div
                    key={c.id}
                    data-testid={`daily-row-${c.id}`}
                    className="px-3.5 sm:px-4 py-3 grid grid-cols-1 lg:grid-cols-12 gap-2 lg:gap-3 items-start lg:items-center hover:bg-[var(--surface-subtle)]/40 transition-colors min-w-0"
                  >
                    {/* ID & Title (opens exact same PulseCardDetailModal) */}
                    <div className="lg:col-span-4 min-w-0 space-y-1">
                      <button
                        type="button"
                        data-testid={`daily-row-open-${c.id}`}
                        onClick={() => openDrawer(c)}
                        className="text-left w-full min-w-0 cursor-pointer group"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-mono font-bold tabular-nums text-[var(--muted)] group-hover:text-teal-600 dark:group-hover:text-teal-400">
                            {c.id}
                          </span>
                          {c.blockerId && <StatusBadge label={c.blockerId} tone="red" />}
                        </div>
                        <div className="mt-0.5 text-xs font-semibold text-[var(--ink)] group-hover:text-teal-600 dark:group-hover:text-teal-400 break-words">
                          {c.title}
                        </div>
                      </button>
                      {c.delegatedBy && (
                        <div className="text-[11px] text-sky-800 dark:text-sky-300">
                          {t('Delegated by', 'Delegerad av')} {c.delegatedBy} ({c.delegatedAt})
                        </div>
                      )}
                    </div>

                    {/* Status & Routing Path */}
                    <div className="lg:col-span-2 flex flex-wrap items-center gap-1.5 min-w-0">
                      <StatusBadge label={c.status} />
                      <StatusBadge label={c.routeType} />
                    </div>

                    {/* Owner & Scope / Org unit */}
                    <div className="lg:col-span-2 min-w-0 text-xs">
                      <div className="font-medium text-[var(--ink)] truncate">{c.owner}</div>
                      <div className="text-[11px] text-[var(--muted)] truncate">{tScope(c.scope)}</div>
                    </div>

                    {/* Due Date */}
                    <div className="lg:col-span-1 text-[11px] font-mono tabular-nums text-[var(--muted)]">
                      <span className="lg:hidden font-sans font-semibold mr-1">{t('Due', 'Deadline')}:</span>
                      {c.due || '—'}
                    </div>

                    {/* Linked KPI */}
                    <div className="lg:col-span-1 text-[11px] font-mono tabular-nums text-[var(--muted)]">
                      <span className="lg:hidden font-sans font-semibold mr-1">KPI:</span>
                      {c.kpi || '—'}
                    </div>

                    {/* Existing Actions (shared helper & handlers; hidden for read-only Auditor) */}
                    <div className="lg:col-span-2 min-w-0">
                      {renderCardActionButtons(c, 'row')}
                    </div>

                    {/* Shared inline Delegate form spanning full width when active */}
                    {!readOnly && delegateCardId === c.id && (
                      <div className="lg:col-span-12 pt-1">
                        {renderInlineDelegateForm(c)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {activeRole === 'Basic user' && <BackToBasicWorkLink />}
      <SectionHeader
        title={t('Daily Management Board (Tier 1–3)', 'Daglig styrning · Daily Board (Nivå 1–3)')}
        subtitle={t(
          'Real-time operational pulse: Safety Cross calendar, Live KPI status, Drag & Drop Kanban escalation/delegation, and synced Team Tasks.',
          'Operativ realtidspuls: Safety Cross-kalender, live KPI-status, dra-och-släpp Kanban med eskalering/delegering samt synkade teamuppgifter.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="daily-start-meeting-btn"
              aria-pressed={meetingOpen}
              onClick={meetingOpen ? handleExitMeeting : handleStartMeeting}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap ${
                meetingOpen
                  ? 'border border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600'
                  : 'border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              <span>
                {meetingOpen
                  ? t('Exit board meeting', 'Avsluta tavelmöte')
                  : t('Start board meeting', 'Starta tavelmöte')}
              </span>
            </button>

            <div
              data-tour="daily-tiers"
              className="inline-flex rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] p-0.5"
            >
              {(
                [
                  { id: 'tier1', label: t('Tier 1 · Team Pulse', 'Nivå 1 · Teampuls') },
                  { id: 'tier2', label: t('Tier 2 · Site Scorecard', 'Nivå 2 · Anläggning') },
                  { id: 'tier3', label: t('Tier 3 · Obeya', 'Nivå 3 · Obeya') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`daily-tier-tab-${tab.id}`}
                  aria-pressed={dailyTier === tab.id}
                  onClick={() => setDailyTier(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap ${
                    dailyTier === tab.id
                      ? 'bg-teal-700 text-white dark:bg-teal-600'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        }
      />

      <ScopeBar />

      {meetingOpen ? (
        <BoardMeetingPanel
          viewModel={meetingViewModel}
          step={meetingStep}
          pages={meetingPages}
          canReviewWrite={canReviewWrite}
          isModalOpen={Boolean(drawerCard)}
          contextNotice={meetingContextNotice}
          onSelectStep={handleSelectMeetingStep}
          onChangePage={handleChangeMeetingPage}
          onExit={handleExitMeeting}
          onOpenPulseCard={openDrawer}
          onTogglePulseCardDone={togglePulseCardDone}
          onEscalatePulseCard={escalatePulseCard}
          onToggleTaskStatus={toggleTaskStatus}
          onConvertToPdcaDecision={(blockerId, targetType, targetId) =>
            convertToPdcaDecision(blockerId, targetType, targetId)
          }
          onResolveBlocker={resolveBlocker}
          onReopenBlocker={reopenBlocker}
          onNavigateExternal={handleMeetingNavigateExternal}
        />
      ) : (
        <>
          {!readOnly && (
            <Card className="p-3.5">
          <form onSubmit={handleAddCard} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-[var(--muted)] whitespace-nowrap">
              {t('Quick Log:', 'Snabblogga:')}
            </span>
            <input
              ref={newCardInputRef}
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={t(
                'Capture deviation, blocker, or shift action and press Enter...',
                'Skriv in avvikelse, hinder eller skiftåtgärd och tryck Enter...'
              )}
              className="flex-1 min-w-[220px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
            />
            <select
              value={newRoute}
              onChange={(e) => setNewRoute(e.target.value as PulseCard['routeType'])}
              aria-label={t('Action path', 'Åtgärdsspår')}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)]"
            >
              <option value="Direct fix">{t('Direct fix', 'Snabbåtgärd')}</option>
              <option value="A3">A3</option>
              <option value="Escalate">{t('Escalate', 'Eskalera')}</option>
            </select>
            <button
              type="submit"
              disabled={!newTitle.trim()}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-45 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('Log Card', 'Lägg till')}</span>
            </button>
          </form>
        </Card>
      )}

      {/* Tier 1 View */}
      {dailyTier === 'tier1' && (
        <div data-testid="daily-tier1-view" className="space-y-5 min-w-0">
          {renderTierHeader({
            tier: 'tier1',
            kicker: t('Tier 1 · Team Pulse', 'Nivå 1 · Teampuls'),
            title: t('Shift & Team Daily Pulse', 'Daglig skift- och teampuls'),
            purpose: t(
              'Daily operational follow-up: Safety Cross, live KPI pulse, PulseCard action board, and synced team tasks.',
              'Daglig operativ uppföljning: säkerhetskors, live KPI-puls, pulskortstavla och synkade teamuppgifter.'
            ),
            metrics: [
              `${scopedCards.length} ${t('cards', 'kort')}`,
              `${visibleTasks.length} ${t('tasks', 'uppgifter')}`,
              `${monthStats.green} OK`,
            ],
          })}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Safety & Quality Cross */}
            <Card className="lg:col-span-5 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[var(--ink)]">{t('Safety & Quality Cross', 'Säkerhets- & Kvalitetskors')}</h2>
                  <p className="text-[11px] text-[var(--muted)]">{t('Click day cell: OK → Near-miss → Incident', 'Klicka på dag: OK → Tillbud → Incident')}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[var(--muted)]" />
                  <select
                    value={safetyMonth}
                    onChange={(e) => setSafetyMonth(e.target.value)}
                    aria-label={t('Safety Cross month', 'Månad för Safety Cross')}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 py-1 text-xs font-semibold text-[var(--ink)] tabular-nums"
                  >
                    {safetyMonthOptions.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="sc-cross">
                {SAFETY_CROSS_SLOTS.map((dayNum, idx) => {
                  if (dayNum === null) return <div key={`empty-${idx}`} className="sc-cell empty" />;
                  const state = monthDays[String(dayNum)] as SafetyDayState | undefined;
                  return (
                    <button
                      key={dayNum}
                      type="button"
                      disabled={readOnly}
                      onClick={() => toggleSafetyDay(scope, safetyMonth, dayNum)}
                      title={`${t('Day', 'Dag')} ${dayNum}: ${state === 'green' ? t('Safe / OK', 'Säker / OK') : state === 'amber' ? t('Near-miss / Minor', 'Tillbud / Mindre') : state === 'red' ? t('Incident / Deviation', 'Incident / Avvikelse') : t('Not logged', 'Ej loggad')}`}
                      className={`sc-cell tabular-nums cursor-pointer ${state || ''}`}
                    >
                      {dayNum}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[var(--border)] text-xs">
                <div className="rounded-lg bg-[var(--surface-subtle)]/60 p-2.5 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                    {t('Selected Month', 'Vald månad')} ({safetyMonth})
                  </div>
                  <div className="font-mono tabular-nums text-[var(--ink)]">
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">{monthStats.green} OK</span> ·{' '}
                    <span className="text-amber-600 dark:text-amber-400 font-bold">{monthStats.amber} {t('NM', 'Tillb')}</span> ·{' '}
                    <span className="text-rose-600 dark:text-rose-400 font-bold">{monthStats.red} Inc</span>
                  </div>
                </div>
                <div className="rounded-lg bg-[var(--surface-subtle)]/60 p-2.5 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                    {t('YTD', 'Ack.')} {ytdYearPrefix} ({ytdStats.monthsLogged} {t('mo', 'mån')})
                  </div>
                  <div className="font-mono tabular-nums text-[var(--ink)]">
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">{ytdStats.green} OK</span> ·{' '}
                    <span className="text-amber-600 dark:text-amber-400 font-bold">{ytdStats.amber} {t('NM', 'Tillb')}</span> ·{' '}
                    <span className="text-rose-600 dark:text-rose-400 font-bold">{ytdStats.red} Inc</span>
                  </div>
                </div>
              </div>
            </Card>

            {/* Live KPI Pulse Panel */}
            <Card className="lg:col-span-7 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-[var(--ink)]">{t('Live KPI Pulse', 'Live KPI-puls')} ({tScope(scope)})</h2>
                  <p data-testid="daily-kpi-period-note" className="text-[11px] text-[var(--muted)]">
                    {t(kpiProvenanceSummary.headerSubtitleEn, kpiProvenanceSummary.headerSubtitleSv)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('kpis')}
                  className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer shrink-0"
                >
                  {t('Open KPI Charts →', 'Öppna KPI-diagram →')}
                </button>
              </div>
              {kpiProvenanceSummary.bannerNoticeEn && kpiProvenanceSummary.bannerNoticeSv && (
                <div
                  data-testid="daily-kpi-year-mismatch-notice"
                  className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed"
                >
                  {t(kpiProvenanceSummary.bannerNoticeEn, kpiProvenanceSummary.bannerNoticeSv)}
                </div>
              )}
              {scopedKpis.length === 0 ? (
                <div
                  data-testid="daily-kpi-pulse-empty"
                  className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg)] px-4 py-6 text-center text-xs text-[var(--muted)]"
                >
                  {t(
                    `No KPIs are linked to ${tScope(scope)} yet.`,
                    `Inga KPI:er är kopplade till ${tScope(scope)} ännu.`
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {scopedKpis.map((k) => {
                    const st = computeKpiStatus(k);
                    const kCtx = resolveKpiSeriesYearContext({
                      kpi: k,
                      selectedYear: activePlanYear,
                      workspaceBaseYear: activeWorkspace?.year,
                      linkedGoals: goals.filter((g) => g.kpi === k.id),
                      plans,
                      lang,
                    });
                    const isNotCurrentYear = kCtx.provenance !== 'explicit_match';
                    const measuredLabel = kCtx.formatMeasuredLine(st.month, st.actual !== undefined, true);
                    return (
                      <button
                        key={k.id}
                        type="button"
                        data-testid={`daily-kpi-card-${k.id}`}
                        onClick={() => navigate('kpis', k.id)}
                        className="text-left rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 hover:border-teal-500 transition-colors cursor-pointer space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="font-mono text-[11px] font-bold text-[var(--muted)]">{k.id}</span>
                            {k.isSharedAcrossScopes && (
                              <span
                                data-testid={`daily-kpi-shared-${k.id}`}
                                className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                              >
                                {t('Shared KPI', 'Gemensam KPI')}
                              </span>
                            )}
                            {!k.isSharedAcrossScopes && k.ownerUnitId && (
                              <span className="font-mono text-[10px] text-[var(--muted)] truncate">
                                {k.ownerUnitId}
                              </span>
                            )}
                          </div>
                          <StatusBadge label={isNotCurrentYear ? 'Not measured' : st.label} />
                        </div>
                        <div className="text-xs font-bold text-[var(--ink)]">{k.name}</div>
                        {isNotCurrentYear ? (
                          <div className="space-y-0.5">
                            <div className="text-sm font-bold font-mono tabular-nums text-[var(--muted)]">
                              {t('Not measured', 'Ej mätt')} ({activePlanYear})
                            </div>
                            {st.actual !== undefined && (
                              <div className="text-[11px] font-mono tabular-nums text-[var(--muted)]">
                                {kCtx.provenance === 'explicit_other_year'
                                  ? t('Latest recorded', 'Senast uppmätt')
                                  : t('Preserved', 'Bevarat')}
                                : {st.actual} {k.unit} / {t('Target', 'Mål')}{' '}
                                {st.target !== undefined ? `${st.target} ${k.unit}` : '—'}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-sm font-bold font-mono tabular-nums text-[var(--ink)]">
                            {st.actual !== undefined ? `${st.actual} ${k.unit}` : t('Not measured', 'Ej mätt')}{' '}
                            <span className="text-xs font-normal text-[var(--muted)]">
                              / {t('Target', 'Mål')} {st.target !== undefined ? `${st.target} ${k.unit}` : '—'}
                            </span>
                          </div>
                        )}
                        <div
                          data-testid={`daily-kpi-period-${k.id}`}
                          className="text-[11px] text-[var(--muted)] font-mono tabular-nums"
                        >
                          {measuredLabel}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          {renderKanbanBoard()}

          {/* Active Team Tasks synced to Project A3 % */}
          <Card className="overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-[var(--ink)]">{t('Active Team Tasks', 'Aktiva teamuppgifter')} ({visibleTasks.length})</h2>
                <p className="text-xs text-[var(--muted)]">{t('Click task status to cycle Open → In progress → Done (auto-syncs Project A3 & Initiative %)', 'Klicka på status för att växla Öppen → Pågående → Klar (synkar automatiskt Projekt-A3 & Initiativ %)')}</p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--surface-subtle)] text-[var(--muted)] border-b border-[var(--border)]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">{t('Task', 'Uppgift')}</th>
                    <th className="px-4 py-2.5 font-semibold">{t('Project A3', 'Projekt-A3')}</th>
                    <th className="px-4 py-2.5 font-semibold">{t('Owner', 'Ägare')}</th>
                    <th className="px-4 py-2.5 font-semibold">{t('Due', 'Förfaller')}</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {visibleTasks.map((t) => (
                    <tr key={t.id} className="hover:bg-[var(--surface-subtle)]/40">
                      <td className="px-4 py-2.5 font-semibold text-[var(--ink)]">
                        <span className="font-mono text-[var(--muted)] mr-1.5">{t.id}</span>
                        {t.title}
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => navigate('project', t.project)}
                          className="font-mono font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          {t.project}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-[var(--muted)]">{t.owner}</td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-[var(--muted)]">{t.due || '—'}</td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => toggleTaskStatus(t.id)}
                          className="cursor-pointer"
                        >
                          <StatusBadge label={t.status} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tier 2 Site & Department Scorecard */}
      {dailyTier === 'tier2' && (
        <div data-testid="daily-tier2-view" className="space-y-5 min-w-0">
          {renderTierHeader({
            tier: 'tier2',
            kicker: t('Tier 2 · Site Scorecard', 'Nivå 2 · Anläggning'),
            title: t('Site & Department Risk Overview', 'Anläggnings- och avdelningsöversikt'),
            purpose: t(
              'Compare risk KPIs, open PulseCards, and safety incidents per unit, and act on escalated blockers and auto signals.',
              'Jämför risk-KPI:er, öppna pulskort och säkerhetsavvikelser per enhet samt hantera eskalerade hinder och autosignaler.'
            ),
            metrics: [
              `${tier2Scopes.length} ${t('units', 'enheter')}`,
              `${tier2Summary.riskKpis} ${t('risk KPIs', 'risk-KPI')}`,
              `${obeyaExceptions.length} ${t('escalated', 'eskalerade')}`,
            ],
          })}

          <div data-testid="daily-tier2-scorecards" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {tier2Scopes.map((sc) => {
              const scGoals = goals.filter((g) => g.level === sc);
              const offOrRisk = scGoals.filter((g) => {
                const linkedKpi = kpiById(kpis, g.kpi);
                if (!linkedKpi) return false;
                const kCtx = resolveKpiSeriesYearContext({ kpi: linkedKpi, selectedYear: activePlanYear, lang });
                if (kCtx.provenance !== 'explicit_match') return false;
                const l = computeKpiStatus(linkedKpi).label;
                return l === 'Off track' || l === 'At risk';
              }).length;
              const openBlockers = blockers.filter((b) => b.scope === sc && b.status !== 'Resolved').length;
              const scCards = pulseCards.filter((c) => c.scope === sc && c.status !== 'Done').length;
              const scCross = safetyCross.find((s) => s.scope === sc && s.month === safetyMonth)?.days || {};
              const incidents = Object.values(scCross).filter((v) => v === 'red').length;
              const isSelected = scope === sc;

              return (
                <Card
                  key={sc}
                  data-testid={`tier2-scope-card-${sc}`}
                  className={`p-5 space-y-3 transition-colors ${isSelected ? 'border-teal-500 ring-1 ring-teal-500/40' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[var(--ink)] truncate">{tScope(sc)}</div>
                      <div className="text-xs text-[var(--muted)]">
                        <span className="font-mono tabular-nums">{scGoals.length}</span> {t('goals', 'mål')} ·{' '}
                        <span className="font-mono tabular-nums">{openBlockers}</span> {t('open blockers', 'öppna hinder')}
                      </div>
                    </div>
                    <StatusBadge
                      label={openBlockers > 0 || offOrRisk > 0 ? t('Attention', 'Fokus') : t('Stable', 'Stabil')}
                      tone={openBlockers > 0 || offOrRisk > 0 ? 'amber' : 'green'}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center rounded-lg bg-[var(--surface-subtle)]/60 p-2.5 text-xs">
                    <div>
                      <div className="font-mono font-bold tabular-nums text-[var(--ink)]">{offOrRisk}</div>
                      <div className="text-[10px] text-[var(--muted)]">{t('Risk KPIs', 'Risk-KPI')}</div>
                    </div>
                    <div>
                      <div className="font-mono font-bold tabular-nums text-[var(--ink)]">{scCards}</div>
                      <div className="text-[10px] text-[var(--muted)]">{t('Pulse Open', 'Öppna kort')}</div>
                    </div>
                    <div>
                      <div className="font-mono font-bold tabular-nums text-[var(--ink)]">{incidents}</div>
                      <div className="text-[10px] text-[var(--muted)]">{t('Safety Red', 'Röda dagar')}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setScope(sc)}
                      className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      {t('Filter Tier 2 scope', 'Filtrera nivå 2')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await setScope(sc);
                        setDailyTier('tier1');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
                    >
                      {t('Open Tier 1', 'Öppna Nivå 1')}
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>

          {renderExceptionSection({
            tier: 'tier2',
            title: t('Escalated Items & Auto Signals', 'Eskalerade ärenden & autosignaler'),
            emptyMessage: `${t('No open escalations in', 'Inga öppna eskaleringar i')} ${tScope(scope)}.`,
          })}
        </div>
      )}

      {/* Tier 3 Management Obeya */}
      {dailyTier === 'tier3' && (
        <div data-testid="daily-tier3-view" className="space-y-5 min-w-0">
          {renderTierHeader({
            tier: 'tier3',
            kicker: t('Tier 3 · Management Obeya', 'Nivå 3 · Lednings-Obeya'),
            title: t('Management Exception Queue & Follow-up', 'Ledningens avvikelsekö & uppföljning'),
            purpose: t(
              'Review escalated cross-functional blockers, KPI auto signals, PDCA decisions, and active PulseCards across the selected scope.',
              'Granska eskalerade tvärfunktionella hinder, KPI-autosignaler, PDCA-beslut och aktiva pulskort inom valt scope.'
            ),
            metrics: [
              `${obeyaExceptions.length} ${t('exceptions', 'avvikelser')}`,
              `${scopedCards.length} ${t('pulse cards', 'pulskort')}`,
            ],
            action: (
              <button
                type="button"
                onClick={() => navigate('reviews')}
                className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                {t('Open PDCA Reviews →', 'Öppna PDCA-genomgångar →')}
              </button>
            ),
          })}

          {renderExceptionSection({
            tier: 'tier3',
            title: t('Obeya Exception Queue', 'Obeya · Avvikelsekö'),
            emptyMessage: `${t('All strategic goals, KPIs, and initiatives in', 'Alla strategiska mål, KPI:er och initiativ i')} ${tScope(scope)} ${t('are operating within tolerance.', 'ligger inom tolerans.')}`,
            showPdcaLink: true,
          })}

          {renderKanbanBoard(t('Pulse Cards in Scope', 'Pulskort i valt scope'))}
        </div>
      )}
        </>
      )}

      {/* Opened Card Detail Surface */}
      {drawerCard && (
        <PulseCardDetailModal
          card={drawerCard}
          readOnly={readOnly}
          kpis={kpis}
          goals={goals}
          initiatives={initiatives}
          projects={projects}
          blockers={blockers}
          tasks={tasks}
          attachmentAuth={
            user?.uid && (activeWorkspace?.id || drawerCard.workspaceId)
              ? ({
                  uid: user.uid,
                  activeWorkspaceId: activeWorkspace?.id || drawerCard.workspaceId,
                  activeRole,
                  memberWorkspaceIds:
                    workspaces && workspaces.length > 0 ? workspaces.map((w) => w.id) : undefined,
                  assignedSite: members?.find((m) => m.uid === user.uid)?.assignedSite,
                  assignedDepartment: members?.find((m) => m.uid === user.uid)?.assignedDepartment,
                } satisfies AttachmentAuthContext)
              : undefined
          }
          attachmentAdapter={attachmentAdapter}
          sharedAttachmentClient={resolvedSharedClient}
          eventHistoryAdapter={eventHistoryAdapter}
          eventHistoryAuth={
            user?.uid
              ? ({
                  uid: user.uid,
                  emailVerified: (user as { emailVerified?: boolean }).emailVerified !== false,
                  displayName: user.displayName || undefined,
                  rolePreview: activeRole,
                } satisfies PulseCardEventAuthContext)
              : undefined
          }
          onClose={() => setDrawerCardId(null)}
          onSaveDetails={savePulseCardDetails}
          onToggleDone={togglePulseCardDone}
          onEscalate={escalatePulseCard}
          onDelegate={delegatePulseCard}
          onAddComment={addPulseCardComment}
          onNavigate={navigate}
        />
      )}
    </div>
  );
};
