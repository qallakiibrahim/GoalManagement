import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Compass,
  FileCheck2,
  FileSpreadsheet,
  FolderKanban,
  GitBranch,
  Grid3X3,
  Kanban,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareMore,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  ShieldCheck,
  Sun,
  Target,
  Upload,
  UserCog,
  X,
} from 'lucide-react';
import { AppRoute, SAFEQMS_ROLES, SafeQmsRole } from '../../types/safeqms';
import { hasAnyGovernanceModule } from '../../domain/moduleConfig';
import { useLanguage } from '../../context/LanguageContext';
import { useWorkspace } from '../../context/WorkspaceDataContext';
import { isInjectedHierarchyDataActive } from '../../domain/hierarchyDevFlag';
import { useWalkthrough } from '../../context/WalkthroughContext';
import {
  cbCanRead,
  isLimitedRole,
  leadershipRole,
  roleCan,
  visibleInitiative,
  visibleProject,
  visibleToRole,
} from '../../domain/syncEngine';
import { FirestoreErrorBanner, SkeletonView } from '../ui/SkeletonView';
import { ModalHost } from '../ui/ModalHost';
import { ToastHost } from '../ui/ToastHost';

interface NavItem {
  route: AppRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  hidden?: boolean;
}

interface NavSection {
  id: string;
  title: string;
  items: NavItem[];
}

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { lang, setLang, t, tRole, routeTitle } = useLanguage();
  const {
    authReady,
    user,
    loadingWorkspace,
    signInWithGoogle,
    signOutUser,
    activeWorkspace,
    workspaces,
    enabledModules,
    switchWorkspace,
    retryWorkspaceSetup,
    theme,
    toggleTheme,
    uiMode,
    setUiMode,
    openQuickCreate,
    route,
    navigate,
    actualRole,
    activeRole,
    isActualAdmin,
    setPreviewRole,
    goals,
    kpis,
    initiatives,
    projects,
    catchballs,
    approvals,
    activities,
    markActivityRead,
    hierarchyData,
    isLocalExampleWorkspace,
    localExampleScenario,
    switchLocalExampleScenario,
    localExampleChangeCount,
    localExamplePersonas,
    activeLocalPersonaUid,
    openLocalExampleWorkspace,
    exitLocalExampleWorkspace,
    resetLocalExampleWorkspace,
    selectLocalExamplePersona,
  } = useWorkspace();
  const { onboardingBanner, setOnboardingBanner } = useWalkthrough();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('safeqms_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('safeqms_sidebar_open_sections');
      if (!saved) return {};
      const parsed = JSON.parse(saved);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [quickSearchQuery, setQuickSearchQuery] = useState('');
  const [quickSearchIdx, setQuickSearchIdx] = useState(0);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [localResetNotice, setLocalResetNotice] = useState(false);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const quickSearchInputRef = useRef<HTMLInputElement | null>(null);
  const mobileMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  const toggleSection = (title: string) => {
    setOpenSections((prev) => {
      const next = { ...prev, [title]: !prev[title] };
      try {
        localStorage.setItem('safeqms_sidebar_open_sections', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('safeqms_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen((prev) => {
          const next = !prev;
          if (next) {
            setQuickSearchQuery('');
            setQuickSearchIdx(0);
          }
          return next;
        });
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  useEffect(() => {
    if (!quickSearchOpen) return;
    setTimeout(() => quickSearchInputRef.current?.focus(), 0);
  }, [quickSearchOpen]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [userMenuOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMobileOpen(false);
        setTimeout(() => mobileMenuBtnRef.current?.focus(), 0);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen]);

  const isBasic = activeRole === 'Basic user';
  const isHierarchyActive = isInjectedHierarchyDataActive(hierarchyData);
  const isDeptDirectorHierarchy = isHierarchyActive && activeRole === 'Department director';
  const isExecutiveHierarchy = isHierarchyActive && activeRole === 'General director';
  const canCreateGoal = roleCan(activeRole, 'goalCreate', null, { goals, initiatives });
  const canWriteKpi = roleCan(activeRole, 'kpiWrite', { id: 'K-002' }, { goals, initiatives });
  const hasGovernance = hasAnyGovernanceModule(enabledModules);

  const myFocusNavLabel = isDeptDirectorHierarchy
    ? t('My Department', 'Min avdelning')
    : t('My Focus (Obeya)', 'Mitt fokus');
  const overviewNavLabel = isExecutiveHierarchy
    ? t('Group Overview', 'Koncernöversikt')
    : t('Overview', 'Översikt');

  const sections: NavSection[] = [
    {
      id: 'Workspace',
      title: t('Workspace', 'Arbetsyta'),
      items: [
        { route: 'myfocus', label: myFocusNavLabel, icon: Compass },
        { route: 'overview', label: overviewNavLabel, icon: LayoutDashboard },
        { route: 'sop', label: t('SOP & User Guide', 'SOP & Användarguide'), icon: BookOpen },
        { route: 'onboarding', label: t('Start from Zero', 'Starta från noll'), icon: Rocket },
      ],
    },
    {
      id: 'Daily Operations',
      title: t('Daily Operations', 'Daglig drift'),
      items: [
        { route: 'daily', label: t('Daily Board', 'Daglig styrning'), icon: Kanban, hidden: !enabledModules.dailyBoard },
      ],
    },
    {
      id: 'Strategy Deployment',
      title: t('Strategy Deployment', 'Strategisk styrning'),
      items: [
        { route: 'pillars', label: t('Strategic Pillars', 'Strategiska pelare'), icon: Layers },
        { route: 'cascade', label: t('Goal Cascade', 'Målkaskad'), icon: GitBranch },
        { route: 'matrix', label: t('X-Matrix · Goal planning', 'X-matris · Målsättning'), icon: Grid3X3, hidden: isBasic || !enabledModules.xMatrix },
        { route: 'a3', label: t('Strategy A3', 'Strategi-A3'), icon: Target, hidden: !enabledModules.strategyA3 },
      ],
    },
    {
      id: 'Execution & KPIs',
      title: t('Execution & KPIs', 'Genomförande & KPI'),
      items: [
        { route: 'projects', label: t('Initiatives & A3', 'Initiativ & A3'), icon: FolderKanban },
        { route: 'kpis', label: t('KPIs & Bowling Chart', 'Nyckeltal & KPI-tavla'), icon: BarChart3 },
        { route: 'import', label: t('CSV KPI Import', 'CSV-import av KPI'), icon: Upload, hidden: !canWriteKpi && isLimitedRole(activeRole) },
      ],
    },
    {
      id: 'Governance',
      title: t('Governance', 'Styrning & Beslut'),
      items: [
        { route: 'catchball', label: t('Catchball Alignment', 'Catchball-förankring'), icon: MessageSquareMore, hidden: isBasic || !enabledModules.catchball },
        { route: 'reviews', label: t('PDCA Reviews', 'PDCA-genomgångar'), icon: RefreshCw, hidden: !enabledModules.pdca },
        { route: 'approvals', label: t('Formal Approvals', 'Formella godkännanden'), icon: CheckCircle2, hidden: isBasic || !enabledModules.approvals },
      ],
    },
    {
      id: 'ISO Assurance',
      title: t('ISO Assurance', 'ISO & Revision'),
      items: [
        { route: 'iso', label: t('ISO Compliance', 'ISO-efterlevnad'), icon: Award, hidden: isBasic || !enabledModules.iso },
        { route: 'evidence', label: t('Audit Evidence Pack', 'Revisionsbevis'), icon: ClipboardCheck, hidden: isBasic || !enabledModules.iso },
        { route: 'management', label: t('Management Review', 'Ledningens genomgång'), icon: FileSpreadsheet, hidden: isBasic || !enabledModules.iso },
      ],
    },
  ];

  const focusPrimaryItems: NavItem[] = (
    [
      {
        route: 'myfocus',
        label: isDeptDirectorHierarchy ? t('My Department', 'Min avdelning') : t('My Focus', 'Mitt fokus'),
        icon: Compass,
      },
      { route: 'daily', label: t('Daily Board', 'Daglig styrning'), icon: Kanban, hidden: !enabledModules.dailyBoard },
      { route: 'matrix', label: t('X-Matrix · Goal planning', 'X-matris · Målsättning'), icon: Grid3X3, hidden: isBasic || !enabledModules.xMatrix },
      { route: 'goalskpis', label: t('Goals & KPIs', 'Mål & KPI'), icon: BarChart3 },
      { route: 'projects', label: t('Initiatives', 'Initiativ'), icon: FolderKanban },
      { route: 'reviews', label: t('PDCA & Exceptions', 'PDCA & Avvikelser'), icon: RefreshCw, hidden: !enabledModules.pdca },
      { route: 'governance', label: t('Governance & ISO', 'Styrning & ISO'), icon: ShieldCheck, hidden: !hasGovernance },
    ] as NavItem[]
  ).filter((item) => !item.hidden);

  const focusSecondaryItems: NavItem[] = [
    {
      route: 'overview',
      label: isExecutiveHierarchy ? t('Group Overview', 'Koncernöversikt') : t('Executive Overview', 'Översikt'),
      icon: LayoutDashboard,
    },
    { route: 'onboarding', label: t('Start from Zero', 'Starta från noll'), icon: Rocket },
    { route: 'sop', label: t('SOP & User Guide', 'SOP & Användarguide'), icon: BookOpen },
  ];

  const pendingApprovalsCount = useMemo(
    () => (enabledModules.approvals ? approvals.filter((a) => a.status === 'Pending').length : 0),
    [approvals, enabledModules.approvals]
  );

  const quickSearchItems = useMemo(() => {
    if (isBasic) {
      const basicList: Array<{
        key: string;
        category: string;
        code?: string;
        label: string;
        meta: string;
        route: AppRoute;
        id?: string;
      }> = [
        {
          key: 'nav-myfocus',
          category: t('View', 'Vy'),
          label: t('My Work', 'Mitt arbete'),
          meta: t('To do now', 'Att göra nu'),
          route: 'myfocus',
        },
        {
          key: 'nav-goalskpis',
          category: t('View', 'Vy'),
          label: t('My Goals', 'Mina mål'),
          meta: t('Approved goals', 'Godkända mål'),
          route: 'goalskpis',
        },
        {
          key: 'nav-sop',
          category: t('View', 'Vy'),
          label: t('Help', 'Hjälp'),
          meta: t('Guide for your role', 'Hjälp för din roll'),
          route: 'sop',
        },
      ];

      for (const g of goals) {
        if (visibleToRole(g, activeRole)) {
          basicList.push({
            key: `goal-${g.id}`,
            category: t('Goal', 'Mål'),
            label: g.title,
            meta: g.level,
            route: 'goal',
            id: g.id,
          });
        }
      }

      for (const p of projects) {
        if (visibleProject(p, initiatives, goals, activeRole)) {
          basicList.push({
            key: `proj-${p.id}`,
            category: t('Task', 'Uppgift'),
            label: p.title,
            meta: p.owner,
            route: 'project',
            id: p.id,
          });
        }
      }

      return basicList;
    }

    const list: Array<{
      key: string;
      category: string;
      code?: string;
      label: string;
      meta: string;
      route: AppRoute;
      id?: string;
    }> = [
      {
        key: 'nav-goalskpis',
        category: t('View', 'Vy'),
        label: t('Goals & KPIs (Quick Entry)', 'Mål & KPI (Snabbinmatning)'),
        meta: t('Focus Mode', 'Fokusläge'),
        route: 'goalskpis',
      },
      ...(hasGovernance
        ? [
            {
              key: 'nav-governance',
              category: t('View', 'Vy'),
              label: t('Governance & ISO Hub', 'Styrning & ISO (Samlad vy)'),
              meta: t('Governance & ISO', 'Styrning & ISO'),
              route: 'governance' as AppRoute,
            },
          ]
        : []),
    ];

    for (const sec of sections) {
      for (const item of sec.items) {
        if (!item.hidden) {
          list.push({
            key: `nav-${item.route}`,
            category: t('View', 'Vy'),
            label: item.label,
            meta: sec.title,
            route: item.route,
          });
        }
      }
    }
    if (isActualAdmin) {
      list.push({
        key: 'nav-settings',
        category: t('View', 'Vy'),
        label: t('Team & Workspace Settings', 'Team & Arbetsyteinställningar'),
        meta: 'Administration',
        route: 'settings',
      });
    }

    for (const g of goals) {
      if (visibleToRole(g, activeRole)) {
        list.push({
          key: `goal-${g.id}`,
          category: t('Goal', 'Mål'),
          code: g.id,
          label: g.title,
          meta: `${g.level} · ${g.owner}`,
          route: 'goal',
          id: g.id,
        });
      }
    }

    for (const k of kpis) {
      list.push({
        key: `kpi-${k.id}`,
        category: 'KPI',
        code: k.id,
        label: k.name,
        meta: `${t('Unit', 'Enhet')}: ${k.unit}`,
        route: 'kpis',
        id: k.id,
      });
    }

    for (const i of initiatives) {
      if (visibleInitiative(i, goals, activeRole)) {
        list.push({
          key: `init-${i.id}`,
          category: t('Initiative', 'Initiativ'),
          code: i.id,
          label: i.title,
          meta: `${i.owner} · ${i.progress}%`,
          route: 'initiative',
          id: i.id,
        });
      }
    }

    for (const p of projects) {
      if (visibleProject(p, initiatives, goals, activeRole)) {
        list.push({
          key: `proj-${p.id}`,
          category: t('Project A3', 'Projekt-A3'),
          code: p.id,
          label: p.title,
          meta: `${p.initiative} · ${p.owner}`,
          route: 'project',
          id: p.id,
        });
      }
    }

    if (enabledModules.catchball) {
      for (const c of catchballs) {
        if (cbCanRead(c, goals, activeRole)) {
          list.push({
            key: `cb-${c.id}`,
            category: 'Catchball',
            code: c.id,
            label: `${t('Goal', 'Mål')} ${c.goal} · ${t('Target', 'Målvärde')} ${c.proposal.target}`,
            meta: c.status,
            route: 'catchballitem',
            id: c.id,
          });
        }
      }
    }

    return list;
  }, [activeRole, isActualAdmin, canWriteKpi, isBasic, goals, kpis, initiatives, projects, catchballs, lang, enabledModules, hasGovernance]);

  const filteredQuickResults = useMemo(() => {
    const q = quickSearchQuery.trim().toLowerCase();
    if (!q) return quickSearchItems.slice(0, 12);
    return quickSearchItems
      .filter((item) => {
        const hay = `${item.code || ''} ${item.label} ${item.meta} ${item.category}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 14);
  }, [quickSearchItems, quickSearchQuery]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center p-6">
        <div className="w-full max-w-2xl">
          <SkeletonView />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] p-8 space-y-6 shadow-[var(--card-shadow)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-700 dark:bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-[var(--ink)]">SafeQMS Goal Management</h1>
              <p className="text-xs text-[var(--muted)]">Hoshin Kanri · Daily Management · ISO Governance</p>
            </div>
          </div>

          <div className="space-y-2.5 border-y border-[var(--border)] py-4 text-xs text-[var(--muted)]">
            <div className="flex items-center gap-2.5 text-[var(--ink)] font-medium">
              <Grid3X3 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span>{t('360° Interactive Hoshin X-Matrix & Goal Cascade', '360° Interaktiv Hoshin X-Matrix & Målkaskad')}</span>
            </div>
            <div className="flex items-center gap-2.5 text-[var(--ink)] font-medium">
              <Kanban className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span>{t('Tier 1–3 Daily Management, Safety Cross & Escalation', 'Daglig styrning Nivå 1–3, Safety Cross & Eskalering')}</span>
            </div>
            <div className="flex items-center gap-2.5 text-[var(--ink)] font-medium">
              <FileCheck2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span>{t('Project A3 + 5-Why Builder & ISO 9001/14001/45001 Evidence', 'Projekt-A3 + 5-Why & ISO 9001/14001/45001 Revisionsbevis')}</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={signInWithGoogle}
              className="w-full flex items-center justify-center gap-2.5 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
            >
              <span>{t('Sign in with Google', 'Logga in med Google')}</span>
            </button>

            {openLocalExampleWorkspace && (
              <div className="pt-1 space-y-1.5">
                <button
                  type="button"
                  data-testid="open-local-hierarchy-btn"
                  onClick={() => openLocalExampleWorkspace()}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-teal-700/35 bg-teal-600/8 px-4 py-3 text-xs font-semibold text-teal-900 dark:border-teal-400/35 dark:bg-teal-400/10 dark:text-teal-200 hover:bg-teal-600/14 transition-colors cursor-pointer"
                >
                  <GitBranch className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  <span>
                    {t('Open local example workspace', 'Öppna lokal exempelarbetsyta')}
                  </span>
                </button>
                <p className="text-[11px] text-center text-[var(--muted)]">
                  {t(
                    'Try all roles directly with sample data — no sign-in needed and no changes to real workspaces.',
                    'Prova alla roller direkt med exempeldata — ingen inloggning krävs och inga riktiga arbetsytor ändras.'
                  )}
                </p>
              </div>
            )}
          </div>

          <p className="text-[11px] text-center text-[var(--muted)]">
            {t(
              'Shared team workspaces sync via Firebase Firestore.',
              'Delade arbetsytor synkas via Firebase Firestore.'
            )}
          </p>
        </div>
        <ToastHost />
      </div>
    );
  }

  // Unread Catchball notifications for current role
  const cbUnread = enabledModules.catchball
    ? activities.filter(
        (a) =>
          a.kind === 'cbNotification' &&
          !a.read &&
          (a.payload?.recipient === activeRole || (leadershipRole(activeRole) && leadershipRole(String(a.payload?.recipient || ''))))
      )
    : [];

  // Director unread notifications
  const dirUnread =
    enabledModules.approvals && activeRole === 'General director'
      ? activities.filter((a) => a.kind === 'directorNotification' && !a.read)
      : [];

  const isNavItemActive = (itemRoute: AppRoute) =>
    route === itemRoute ||
    (itemRoute === 'goalskpis' && ['kpis', 'import', 'cascade', 'pillars', 'goal', 'newgoal'].includes(route)) ||
    (itemRoute === 'governance' && ['a3', 'catchball', 'catchballnew', 'catchballitem', 'approvals', 'iso', 'evidence', 'management'].includes(route)) ||
    (itemRoute === 'cascade' && (route === 'goal' || route === 'newgoal')) ||
    (itemRoute === 'projects' && (route === 'initiative' || route === 'newinitiative' || route === 'project')) ||
    (itemRoute === 'catchball' && (route === 'catchballnew' || route === 'catchballitem')) ||
    (itemRoute === 'reviews' && (route === 'review' || route === 'newreview'));

  const basicPrimaryItems: NavItem[] = [
    { route: 'myfocus', label: t('My Work', 'Mitt arbete'), icon: Compass },
    { route: 'goalskpis', label: t('My Goals', 'Mina mål'), icon: Target },
  ];

  const basicPageTitle = (r: AppRoute): string => {
    switch (r) {
      case 'myfocus':
        return t('My Work', 'Mitt arbete');
      case 'goalskpis':
      case 'kpis':
      case 'cascade':
      case 'goal':
        return t('My Goals', 'Mina mål');
      case 'sop':
        return t('Help', 'Hjälp');
      case 'daily':
        return t('Pulse Card', 'Pulskort');
      case 'project':
        return t('Task Details', 'Uppgift');
      default:
        return routeTitle(r);
    }
  };

  const renderModeSwitcher = (collapsed: boolean) =>
    collapsed || !hasGovernance || isBasic ? null : (
      <div className="border-t border-[var(--border)] px-3 py-2.5 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--muted)]">
          <span>{t('Workspace Mode', 'Arbetsläge')}</span>
          <span className="font-mono text-[10px]">
            {uiMode === 'focus' ? `${focusPrimaryItems.length} ${t('views', 'vyer')}` : t('Full', 'Alla')}
          </span>
        </div>
        <div
          role="group"
          aria-label={t('Workspace navigation mode', 'Navigeringsläge')}
          className="grid grid-cols-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] p-0.5 text-[11px] font-semibold"
        >
          <button
            type="button"
            onClick={() => setUiMode('focus')}
            aria-pressed={uiMode === 'focus'}
            className={`rounded-md py-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              uiMode === 'focus'
                ? 'bg-teal-700 text-white dark:bg-teal-600'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t('Focus', 'Fokus')}
          </button>
          <button
            type="button"
            onClick={() => setUiMode('full')}
            aria-pressed={uiMode === 'full'}
            className={`rounded-md py-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              uiMode === 'full'
                ? 'bg-teal-700 text-white dark:bg-teal-600'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t('Full Hoshin', 'Fullt läge')}
          </button>
        </div>
      </div>
    );

  const renderNavList = (collapsed: boolean) => {
    if (isBasic) {
      return (
        <nav
          aria-label={t('Everyday navigation', 'Vardagsmeny')}
          className={`flex-1 flex flex-col justify-between overflow-y-auto ${
            collapsed ? 'px-2 py-3' : 'px-3 py-3'
          }`}
        >
          <div className="space-y-1">
            {basicPrimaryItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.route === 'myfocus'
                  ? route === 'myfocus' || route === 'daily' || route === 'project'
                  : isNavItemActive(item.route);
              return (
                <button
                  key={item.route}
                  type="button"
                  title={collapsed ? item.label : undefined}
                  aria-label={item.label}
                  onClick={() => {
                    navigate(item.route);
                    setMobileOpen(false);
                  }}
                  className={`w-full min-h-[44px] flex items-center rounded-lg text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)] ${
                    collapsed ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-2.5 py-2.5'
                  } ${
                    isActive
                      ? 'bg-teal-600/10 text-teal-800 ring-1 ring-inset ring-teal-700/15 dark:bg-teal-400/10 dark:text-teal-300 dark:ring-teal-400/20'
                      : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className={`${collapsed ? 'w-[18px] h-[18px]' : 'w-4 h-4'} shrink-0`} />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[var(--border)]">
            <button
              type="button"
              title={collapsed ? t('Help', 'Hjälp') : undefined}
              aria-label={t('Help', 'Hjälp')}
              onClick={() => {
                navigate('sop');
                setMobileOpen(false);
              }}
              className={`w-full min-h-[44px] flex items-center rounded-lg text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)] ${
                collapsed ? 'justify-center px-0 py-2' : 'gap-2.5 px-2.5 py-2'
              } ${
                route === 'sop'
                  ? 'bg-teal-600/10 text-teal-800 ring-1 ring-inset ring-teal-700/15 dark:bg-teal-400/10 dark:text-teal-300 dark:ring-teal-400/20'
                  : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
              }`}
            >
              <BookOpen className={`${collapsed ? 'w-[18px] h-[18px]' : 'w-4 h-4'} shrink-0`} />
              {!collapsed && <span className="truncate">{t('Help', 'Hjälp')}</span>}
            </button>
          </div>
        </nav>
      );
    }

    return (
    <nav className={`flex-1 overflow-y-auto ${collapsed ? 'px-2 py-3 space-y-3' : 'px-3 py-3 space-y-1.5'}`}>
      {!collapsed && workspaces.length > 1 && (
        <div className="px-2 pb-2">
          <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--muted)] mb-1">
            {t('Active Workspace', 'Aktiv arbetsyta')}
          </label>
          <select
            value={activeWorkspace?.id || ''}
            onChange={(e) => switchWorkspace(e.target.value)}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)]"
          >
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {uiMode === 'focus' ? (
        <div className="space-y-3">
          <div className="space-y-0.5">
            {focusPrimaryItems.map((item) => {
              const Icon = item.icon;
              const isActive = isNavItemActive(item.route);
              const showCount =
                item.route === 'governance' && !isBasic && pendingApprovalsCount > 0
                  ? pendingApprovalsCount
                  : 0;
              return (
                <button
                  key={item.route}
                  type="button"
                  title={collapsed ? item.label : undefined}
                  aria-label={item.label}
                  onClick={() => {
                    navigate(item.route);
                    setMobileOpen(false);
                  }}
                  className={`w-full flex items-center rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    collapsed ? 'justify-center px-0 py-2.5' : 'justify-between gap-2 px-2.5 py-2.5'
                  } ${
                    isActive
                      ? 'bg-teal-600/10 text-teal-800 ring-1 ring-inset ring-teal-700/15 dark:bg-teal-400/10 dark:text-teal-300 dark:ring-teal-400/20'
                      : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span className={`flex items-center ${collapsed ? '' : 'gap-2.5 min-w-0'}`}>
                    <Icon className={`${collapsed ? 'w-[18px] h-[18px]' : 'w-4 h-4'} shrink-0`} />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!collapsed && showCount > 0 && (
                    <span className="font-mono tabular-nums text-[11px] text-amber-700 dark:text-amber-400 shrink-0">
                      {showCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="mx-2 border-t border-[var(--border)]" />

          <div className="space-y-0.5">
            {focusSecondaryItems.map((item) => {
              const Icon = item.icon;
              const isActive = route === item.route;
              return (
                <button
                  key={item.route}
                  type="button"
                  title={collapsed ? item.label : undefined}
                  aria-label={item.label}
                  onClick={() => {
                    navigate(item.route);
                    setMobileOpen(false);
                  }}
                  className={`w-full flex items-center rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    collapsed ? 'justify-center px-0 py-2' : 'gap-2.5 px-2.5 py-2'
                  } ${
                    isActive
                      ? 'bg-teal-600/10 text-teal-800 ring-1 ring-inset ring-teal-700/15 dark:bg-teal-400/10 dark:text-teal-300 dark:ring-teal-400/20'
                      : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className={`${collapsed ? 'w-[18px] h-[18px]' : 'w-4 h-4'} shrink-0`} />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        sections
          .map((sec) => ({ ...sec, visibleItems: sec.items.filter((i) => !i.hidden) }))
          .filter((sec) => sec.visibleItems.length > 0)
          .map((sec, secIdx) => {
            const isOpen = !!openSections[sec.id];
            const hasActiveItem = sec.visibleItems.some((item) => isNavItemActive(item.route));
            const showItems = collapsed || isOpen;

            return (
              <div key={sec.id} className={collapsed ? 'space-y-1' : 'space-y-1'}>
                {!collapsed ? (
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleSection(sec.id)}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                      hasActiveItem && !isOpen
                        ? 'text-teal-700 bg-teal-600/8 dark:text-teal-300 dark:bg-teal-400/10'
                        : isOpen
                          ? 'text-[var(--ink)] bg-[var(--surface-subtle)]/60'
                          : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span className="truncate">{sec.title}</span>
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                ) : (
                  secIdx > 0 && <div className="mx-2 my-1 border-t border-[var(--border)]" />
                )}

                {showItems && (
                  <div className={`space-y-0.5 ${!collapsed ? 'pb-1.5' : ''}`}>
                    {sec.visibleItems.map((item) => {
                      const Icon = item.icon;
                      const isActive = isNavItemActive(item.route);
                      return (
                        <button
                          key={item.route}
                          type="button"
                          title={collapsed ? item.label : undefined}
                          aria-label={item.label}
                          onClick={() => {
                            navigate(item.route);
                            setMobileOpen(false);
                          }}
                          className={`w-full flex items-center rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            collapsed ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-2.5 py-2'
                          } ${
                            isActive
                              ? 'bg-teal-600/10 text-teal-800 ring-1 ring-inset ring-teal-700/15 dark:bg-teal-400/10 dark:text-teal-300 dark:ring-teal-400/20'
                              : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                          }`}
                        >
                          <Icon className={`${collapsed ? 'w-[18px] h-[18px]' : 'w-4 h-4'} shrink-0`} />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
      )}
    </nav>
    );
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[var(--bg)] text-[var(--ink)] flex flex-col">
      <a
        href="#main-content"
        data-testid="skip-to-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-teal-700 focus:px-4 focus:py-2.5 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-teal-400"
      >
        {t('Skip to main content', 'Hoppa till innehåll')}
      </a>
      {/* Top Header */}
      <header className="sticky top-0 z-30 h-14 border-b border-[var(--border)] bg-[var(--surface)]/90 backdrop-blur-md px-2 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-4 no-print overflow-x-clip">
        {/* Left: Navigation Toggle + Brand */}
        <div className="flex items-center gap-1 sm:gap-2 min-w-0 shrink">
          <button
            ref={mobileMenuBtnRef}
            type="button"
            data-testid="mobile-menu-open-btn"
            onClick={() => setMobileOpen(true)}
            className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 transition-colors cursor-pointer"
            aria-label={t('Open navigation', 'Öppna meny')}
            aria-expanded={mobileOpen}
          >
            <Menu className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            className="hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 transition-colors cursor-pointer"
            aria-label={
              sidebarCollapsed
                ? t('Expand sidebar', 'Visa sidomeny')
                : t('Collapse sidebar', 'Dölj sidomeny')
            }
            title={
              sidebarCollapsed
                ? t('Expand sidebar', 'Visa sidomeny')
                : t('Collapse sidebar', 'Dölj sidomeny')
            }
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => navigate('myfocus')}
            className="flex items-center gap-2 text-left cursor-pointer whitespace-nowrap shrink-0 rounded-lg py-1 pr-1 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 transition-opacity"
          >
            <div className="w-7 h-7 rounded-lg bg-teal-700 dark:bg-teal-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <span className="text-sm font-bold tracking-tight text-[var(--ink)]">SafeQMS</span>
          </button>
        </div>

        {/* Center: Active Page Title */}
        <div className="hidden md:flex items-center justify-center min-w-0">
          <span className="text-[13px] font-semibold tracking-tight text-[var(--ink)] truncate">
            {isBasic
              ? basicPageTitle(route)
              : isDeptDirectorHierarchy && route === 'myfocus'
                ? t('My Department', 'Min avdelning')
                : isExecutiveHierarchy && route === 'overview'
                  ? t('Group Overview', 'Koncernöversikt')
                  : routeTitle(route)}
          </span>
        </div>

        {/* Right: Quick Search, Primary Action, Language Switcher, Theme & Account */}
        <div className="flex items-center gap-1 sm:gap-2 whitespace-nowrap shrink-0">
          <button
            type="button"
            data-tour="global-search"
            onClick={() => {
              setQuickSearchQuery('');
              setQuickSearchIdx(0);
              setQuickSearchOpen(true);
            }}
            className="h-9 sm:h-8 min-w-[36px] inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 sm:px-2.5 text-xs text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] transition-colors cursor-pointer"
            aria-label={t('Quick search', 'Snabbsök')}
            title={t('Quick search (Ctrl+K / ⌘K)', 'Snabbsök (Ctrl+K / ⌘K)')}
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">{t('Search...', 'Sök...')}</span>
            <kbd className="hidden lg:inline font-mono text-[10px] text-[var(--muted)]">⌘K</kbd>
          </button>
          {canCreateGoal && !isBasic && (
            <button
              type="button"
              onClick={openQuickCreate}
              className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('Quick Create', 'Snabbskapa')}</span>
            </button>
          )}
          <div
            role="group"
            aria-label={t('Interface language', 'Gränssnittsspråk')}
            className="inline-flex h-9 sm:h-8 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] p-0.5 text-[11px] font-bold"
          >
            <button
              type="button"
              onClick={() => setLang('sv')}
              aria-pressed={lang === 'sv'}
              title="Byt språk till svenska"
              className={`h-full rounded-md px-1.5 sm:px-2 transition-colors cursor-pointer ${
                lang === 'sv'
                  ? 'bg-teal-700 text-white dark:bg-teal-600'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              SV
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              aria-pressed={lang === 'en'}
              title="Switch language to English"
              className={`h-full rounded-md px-1.5 sm:px-2 transition-colors cursor-pointer ${
                lang === 'en'
                  ? 'bg-teal-700 text-white dark:bg-teal-600'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              EN
            </button>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] transition-colors cursor-pointer"
            aria-label={t('Toggle color theme', 'Växla färgtema')}
            title={
              theme === 'dark'
                ? t('Switch to light theme', 'Byt till ljust tema')
                : t('Switch to dark theme', 'Byt till mörkt tema')
            }
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <div ref={userMenuRef} className="relative sm:pl-2 sm:border-l sm:border-[var(--border)]">
            <button
              type="button"
              onClick={() => setUserMenuOpen((prev) => !prev)}
              aria-expanded={userMenuOpen}
              aria-haspopup="menu"
              className="h-9 sm:h-8 flex items-center gap-1.5 sm:gap-2 rounded-lg px-1.5 sm:px-2 text-left hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
              title={t('Account & Administration', 'Konto & Administration')}
            >
              <div className="w-6 h-6 rounded-md bg-teal-700/12 text-teal-800 ring-1 ring-inset ring-teal-700/20 dark:bg-teal-400/12 dark:text-teal-300 dark:ring-teal-400/20 flex items-center justify-center text-[11px] font-bold shrink-0">
                {(user.displayName || user.email || 'U')
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase() || '')
                  .join('')}
              </div>
              <div className="hidden sm:block text-left leading-tight">
                <div className="font-semibold text-xs text-[var(--ink)] max-w-[130px] truncate">
                  {user.displayName || user.email}
                </div>
                <div className="text-[10px] text-[var(--muted)]">{tRole(activeRole)}</div>
              </div>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--muted)] transition-transform ${userMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {userMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-xl py-2 z-50"
              >
                <div className="px-3.5 py-2 border-b border-[var(--border)] space-y-0.5">
                  <div className="text-xs font-bold text-[var(--ink)] truncate">
                    {user.displayName || user.email}
                  </div>
                  {user.email && (
                    <div className="text-[11px] text-[var(--muted)] truncate">{user.email}</div>
                  )}
                  <div className="pt-1 flex items-center justify-between text-[10px] font-semibold text-teal-700 dark:text-teal-300">
                    <span>{tRole(actualRole)}</span>
                    {activeWorkspace && (
                      <span className="text-[var(--muted)] font-normal truncate max-w-[120px]">
                        {activeWorkspace.name}
                      </span>
                    )}
                  </div>
                </div>

                {isActualAdmin && (
                  <div className="py-1.5 border-b border-[var(--border)]">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        navigate('settings');
                        setUserMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                        route === 'settings'
                          ? 'bg-teal-600/10 text-teal-800 dark:bg-teal-400/10 dark:text-teal-300'
                          : 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                      }`}
                    >
                      <UserCog className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                      <div className="min-w-0">
                        <div>Administration</div>
                        <div className="text-[10px] font-normal text-[var(--muted)]">
                          {t('Team, roles & workspace', 'Team, roller & arbetsyta')}
                        </div>
                      </div>
                    </button>

                    <div className="px-3.5 pt-2 pb-1 space-y-1">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                        {t('Role Preview', 'Förhandsgranska roll')}
                      </label>
                      <select
                        value={activeRole}
                        onChange={(e) => setPreviewRole(e.target.value as SafeQmsRole)}
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 py-1 text-xs font-semibold text-[var(--ink)]"
                      >
                        {SAFEQMS_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {tRole(r)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {!isLocalExampleWorkspace && openLocalExampleWorkspace && (
                  <div className="py-1.5 border-b border-[var(--border)]">
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="usermenu-open-local-example-btn"
                      onClick={() => {
                        setUserMenuOpen(false);
                        openLocalExampleWorkspace();
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-left text-teal-800 dark:text-teal-300 hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
                    >
                      <GitBranch className="w-4 h-4 shrink-0" />
                      <div className="min-w-0">
                        <div>{t('Open local example workspace', 'Öppna lokal exempelarbetsyta')}</div>
                        <div className="text-[10px] font-normal text-[var(--muted)]">
                          {t('Try roles with sample data', 'Prova alla roller med exempeldata')}
                        </div>
                      </div>
                    </button>
                  </div>
                )}

                <div className="sm:hidden py-1.5 border-b border-[var(--border)]">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      toggleTheme();
                      setUserMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-left text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
                  >
                    {theme === 'dark' ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
                    <span>{theme === 'dark' ? t('Light theme', 'Ljust tema') : t('Dark theme', 'Mörkt tema')}</span>
                  </button>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      signOutUser();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50/70 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 shrink-0" />
                    <span>{t('Sign out', 'Logga ut')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Desktop Sidebar */}
        <aside
          className={`hidden lg:flex shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)] transition-[width] duration-200 ease-out no-print ${
            sidebarCollapsed ? 'w-16' : 'w-64'
          }`}
        >
          {renderNavList(sidebarCollapsed)}
          {renderModeSwitcher(sidebarCollapsed)}
          {!isLocalExampleWorkspace && openLocalExampleWorkspace && !sidebarCollapsed && (
            <div className="border-t border-[var(--border)] p-3">
              <button
                type="button"
                data-testid="sidebar-open-local-example-btn"
                onClick={() => openLocalExampleWorkspace()}
                className="w-full flex items-center gap-2 rounded-lg border border-teal-700/25 bg-teal-600/8 px-2.5 py-2 text-left text-xs font-semibold text-teal-900 dark:border-teal-400/25 dark:bg-teal-400/10 dark:text-teal-200 hover:bg-teal-600/14 transition-colors cursor-pointer"
              >
                <GitBranch className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                <div className="min-w-0 leading-tight">
                  <div className="truncate">{t('Local example workspace', 'Öppna exempelarbetsyta')}</div>
                  <div className="text-[10px] font-normal text-[var(--muted)] truncate">
                    {t('Try roles with sample data', 'Prova alla roller lokalt')}
                  </div>
                </div>
              </button>
            </div>
          )}
          {isActualAdmin && !sidebarCollapsed && (
            <div className="border-t border-[var(--border)] p-3.5 space-y-1.5">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                {t('Admin Role Preview', 'Förhandsgranska roll')}
              </label>
              <select
                value={activeRole}
                onChange={(e) => setPreviewRole(e.target.value as SafeQmsRole)}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)]"
              >
                {SAFEQMS_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {tRole(r)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex no-print" data-testid="mobile-nav-drawer">
            <div
              className="fixed inset-0 bg-slate-950/60"
              onClick={() => {
                setMobileOpen(false);
                setTimeout(() => mobileMenuBtnRef.current?.focus(), 0);
              }}
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label={t('Navigation menu', 'Navigeringsmeny')}
              className="relative z-10 w-64 max-w-[85vw] bg-[var(--surface)] border-r border-[var(--border)] flex flex-col"
            >
              <div className="h-14 px-4 flex items-center justify-between border-b border-[var(--border)]">
                <span className="text-sm font-bold">{t('SafeQMS Menu', 'SafeQMS Meny')}</span>
                <button
                  type="button"
                  data-testid="mobile-menu-close-btn"
                  aria-label={t('Close navigation', 'Stäng meny')}
                  onClick={() => {
                    setMobileOpen(false);
                    setTimeout(() => mobileMenuBtnRef.current?.focus(), 0);
                  }}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {renderNavList(false)}
              {renderModeSwitcher(false)}
            </aside>
          </div>
        )}

        {/* Main Workspace Canvas */}
        <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 max-w-full overflow-x-clip flex flex-col focus:outline-none">
          <FirestoreErrorBanner />

          {/* Built-in Local ID-Hierarchy Example Workspace Bar (visible for all roles so Basic/Auditor never get trapped) */}
          {isLocalExampleWorkspace && (
            <div
              data-testid="local-example-bar"
              className="mx-3 sm:mx-6 mt-3 sm:mt-4 max-w-full overflow-hidden rounded-xl border border-teal-600/30 bg-teal-600/8 dark:border-teal-400/25 dark:bg-teal-400/8 px-3 sm:px-4 py-3 text-xs space-y-2.5 no-print"
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 font-bold text-teal-900 dark:text-teal-200">
                    <GitBranch className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {t(
                        'Local example workspace · sample data only',
                        'Lokal exempelarbetsyta · endast testdata'
                      )}
                    </span>
                  </span>
                  <span className="text-[11px] text-[var(--muted)]">
                    {t(
                      '(does not affect real workspaces)',
                      '(ändrar inte riktiga arbetsytor)'
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0 max-w-full">
                  {switchLocalExampleScenario && (
                    <label className="flex sm:inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink)] w-full sm:w-auto min-w-0 max-w-full">
                      <span className="text-[var(--muted)] shrink-0">{t('Scenario', 'Scenario')}:</span>
                      <select
                        id="local-scenario-select"
                        data-testid="local-scenario-select"
                        aria-label={t('Example scenario', 'Exempelscenario')}
                        value={localExampleScenario || 'default_9'}
                        onChange={(e) => {
                          setLocalResetNotice(false);
                          switchLocalExampleScenario(e.target.value as 'default_9' | 'oee_smed');
                        }}
                        className="flex-1 sm:flex-initial min-w-0 w-full sm:w-auto max-w-full truncate min-h-[44px] sm:min-h-[36px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                      >
                        <option value="default_9">{t('9-goal example', '9-målsexempel')}</option>
                        <option value="oee_smed">{t('OEE & SMED (85% → 30 min)', 'OEE & SMED (85% → 30 min)')}</option>
                      </select>
                    </label>
                  )}

                  {localExamplePersonas && localExamplePersonas.length > 0 && selectLocalExamplePersona && (
                    <label className="flex sm:inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink)] w-full sm:w-auto min-w-0 max-w-full">
                      <span className="text-[var(--muted)] shrink-0">{t('View as', 'Visa som')}:</span>
                      <select
                        id="local-persona-select"
                        data-testid="local-persona-select"
                        aria-label={t('View as', 'Visa som')}
                        value={activeLocalPersonaUid || localExamplePersonas[0].uid}
                        onChange={(e) => {
                          setLocalResetNotice(false);
                          selectLocalExamplePersona(e.target.value);
                        }}
                        className="flex-1 sm:flex-initial min-w-0 w-full sm:w-auto max-w-full truncate min-h-[44px] sm:min-h-[36px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                      >
                        {localExamplePersonas.map((p) => (
                          <option key={p.uid} value={p.uid}>
                            {lang === 'en' && p.labelEn ? p.labelEn : p.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {resetLocalExampleWorkspace && (
                    <button
                      type="button"
                      data-testid="local-reset-btn"
                      onClick={() => {
                        resetLocalExampleWorkspace();
                        setLocalResetNotice(true);
                      }}
                      className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3 shrink-0" />
                      <span className="tabular-nums">
                        {t('Reset example data', 'Återställ exempeldata')}
                        {localExampleChangeCount && localExampleChangeCount > 0
                          ? ` (${localExampleChangeCount})`
                          : ''}
                      </span>
                    </button>
                  )}

                  {(() => {
                    const realWorkspaces = workspaces.filter((w) => w.id !== activeWorkspace?.id);
                    if (realWorkspaces.length > 0) {
                      return (
                        <button
                          type="button"
                          data-testid="local-exit-btn"
                          onClick={() => switchWorkspace(realWorkspaces[0].id)}
                          className="min-h-[44px] sm:min-h-[36px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-[11px] font-semibold text-teal-800 dark:text-teal-300 hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 transition-colors cursor-pointer"
                        >
                          {t('Switch to', 'Byt till')} {realWorkspaces[0].name}
                        </button>
                      );
                    }
                    if (exitLocalExampleWorkspace) {
                      return (
                        <button
                          type="button"
                          data-testid="local-exit-btn"
                          onClick={exitLocalExampleWorkspace}
                          className="min-h-[44px] sm:min-h-[36px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 transition-colors cursor-pointer"
                        >
                          {t('Back to sign-in', 'Till inloggning')}
                        </button>
                      );
                    }
                    return null;
                  })()}
                </div>
              </div>

              {localResetNotice && (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="local-reset-confirmation"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-600/30 bg-emerald-600/10 px-3 py-2 text-[11px] font-medium text-emerald-950 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-100"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span>
                      {t(
                        'Example data has been restored to its starting state.',
                        'Exempeldata har återställts till utgångsläget.'
                      )}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setLocalResetNotice(false)}
                    className="min-h-[32px] px-2 rounded-md font-semibold text-emerald-900/80 hover:text-emerald-950 dark:text-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer"
                  >
                    {t('Dismiss', 'Stäng')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Cross-Module Onboarding Follow-Along Banner */}
          {onboardingBanner && route !== 'onboarding' && (
            <div className="mx-4 sm:mx-6 mt-4 rounded-xl border border-teal-600/30 bg-teal-600/10 px-4 py-2.5 text-xs text-teal-950 dark:border-teal-400/30 dark:bg-teal-400/10 dark:text-teal-100 flex flex-wrap items-center justify-between gap-3 no-print">
              <div className="flex items-center gap-2.5 min-w-0">
                <Rocket className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-300" />
                <div className="min-w-0">
                  <span className="font-bold">
                    {t('Guided Setup · Step', 'Guidad uppstart · Steg')} {onboardingBanner.step}/{onboardingBanner.total}: {onboardingBanner.title}
                  </span>
                  <span className="ml-2 text-[var(--ink)]/80 dark:text-teal-100/85">
                    {onboardingBanner.instruction}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => navigate('onboarding', `step-${onboardingBanner.step}`)}
                  className="rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
                >
                  ← {t('Back to Step', 'Tillbaka till Steg')} {onboardingBanner.step}
                </button>
                <button
                  type="button"
                  onClick={() => setOnboardingBanner(null)}
                  aria-label={t('Close setup banner', 'Stäng uppstartsbanner')}
                  className="rounded-md p-1 text-teal-900/70 hover:bg-teal-600/15 hover:text-teal-950 dark:text-teal-200/70 dark:hover:text-teal-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Role Preview Strip */}
          {isActualAdmin && activeRole !== actualRole && (
            <div className="mx-4 sm:mx-6 mt-4 rounded-xl border border-amber-600/25 bg-amber-500/10 px-4 py-2 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200 flex items-center justify-between gap-2 no-print">
              <span>
                {t('Previewing UI perspective as', 'Förhandsgranskar gränssnittet som')}{' '}
                <strong>{tRole(activeRole)}</strong> ({t('Actual role', 'Din roll')}: {tRole(actualRole)}).
              </span>
              <button
                type="button"
                onClick={() => setPreviewRole(actualRole)}
                className="font-semibold underline hover:no-underline cursor-pointer"
              >
                {t('Reset to', 'Återställ till')} {tRole(actualRole)}
              </button>
            </div>
          )}

          {/* Unread Catchball / Director Strips */}
          {(cbUnread.length > 0 || dirUnread.length > 0) && (
            <div className="mx-4 sm:mx-6 mt-4 space-y-2 no-print">
              {cbUnread.slice(0, 2).map((act) => (
                <div
                  key={act.id}
                  className="rounded-xl border border-sky-600/20 bg-sky-500/10 px-4 py-2 text-xs text-sky-900 dark:border-sky-400/20 dark:bg-sky-400/10 dark:text-sky-200 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Activity className="w-3.5 h-3.5 shrink-0 text-sky-700 dark:text-sky-400" />
                    <span className="truncate">
                      <strong>Catchball:</strong> {String(act.payload?.text || '')} ({String(act.payload?.at || '')})
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {act.payload?.catchballId && (
                      <button
                        type="button"
                        onClick={() => {
                          markActivityRead(act.id);
                          navigate('catchballitem', String(act.payload.catchballId));
                        }}
                        className="font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                      >
                        {t('Open', 'Öppna')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => markActivityRead(act.id)}
                      className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      {t('Dismiss', 'Stäng')}
                    </button>
                  </div>
                </div>
              ))}
              {dirUnread.slice(0, 1).map((act) => (
                <div
                  key={act.id}
                  className="rounded-xl border border-teal-600/20 bg-teal-500/10 px-4 py-2 text-xs text-teal-900 dark:border-teal-400/20 dark:bg-teal-400/10 dark:text-teal-200 flex items-center justify-between gap-3"
                >
                  <span>
                    <strong>{t('Director Log', 'Ledningslogg')}:</strong>{' '}
                    {t('New approval event recorded', 'Ny godkännandehändelse registrerad')} ({String(act.payload?.at || '')}).
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        markActivityRead(act.id);
                        navigate('approvals');
                      }}
                      className="font-semibold hover:underline cursor-pointer"
                    >
                      {t('View Decisions', 'Visa beslut')}
                    </button>
                    <button
                      type="button"
                      onClick={() => markActivityRead(act.id)}
                      className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      {t('Dismiss', 'Stäng')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
            {loadingWorkspace ? (
              <SkeletonView />
            ) : !activeWorkspace ? (
              <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-[var(--card-shadow)] p-6 max-w-lg mx-auto mt-8 space-y-3 text-center">
                <h2 className="text-sm font-bold text-[var(--ink)]">
                  {t('Workspace initialization needed', 'Arbetsytan behöver initieras')}
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  {t(
                    'Your SafeQMS workspace has not finished initializing yet. Click below to create or reload your shared workspace.',
                    'Din SafeQMS-arbetsyta har inte initierats ännu. Klicka nedan för att skapa eller ladda din delade arbetsyta.'
                  )}
                </p>
                <button
                  type="button"
                  onClick={retryWorkspaceSetup}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t('Initialize Workspace', 'Initiera arbetsyta')}
                </button>
              </div>
            ) : (
              children
            )}
          </div>
        </main>
      </div>

      {quickSearchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 pt-[12vh] p-4 backdrop-blur-[2px] no-print"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setQuickSearchOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-label={t('Quick search', 'Snabbsök')}
            className="w-full max-w-xl rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--border)]">
              <Search className="w-4 h-4 text-[var(--muted)] shrink-0" />
              <input
                ref={quickSearchInputRef}
                type="text"
                value={quickSearchQuery}
                onChange={(e) => {
                  setQuickSearchQuery(e.target.value);
                  setQuickSearchIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setQuickSearchOpen(false);
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setQuickSearchIdx((prev) =>
                      filteredQuickResults.length ? (prev + 1) % filteredQuickResults.length : 0
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setQuickSearchIdx((prev) =>
                      filteredQuickResults.length
                        ? (prev - 1 + filteredQuickResults.length) % filteredQuickResults.length
                        : 0
                    );
                  } else if (e.key === 'Enter') {
                    const hit = filteredQuickResults[quickSearchIdx];
                    if (hit) {
                      e.preventDefault();
                      navigate(hit.route, hit.id);
                      setQuickSearchOpen(false);
                    }
                  }
                }}
                placeholder={t(
                  'Jump to a view, goal (G-001), KPI (K-002), initiative, or A3...',
                  'Hoppa till en vy, mål (G-001), KPI (K-002), initiativ eller A3...'
                )}
                className="flex-1 bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setQuickSearchOpen(false)}
                className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] cursor-pointer"
                aria-label={t('Close quick search', 'Stäng snabbsök')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto py-1.5">
              {filteredQuickResults.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-[var(--muted)]">
                  {t('No matching views or workspace items found.', 'Inga matchande vyer eller poster hittades.')}
                </div>
              ) : (
                filteredQuickResults.map((item, idx) => {
                  const selected = idx === quickSearchIdx;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onMouseEnter={() => setQuickSearchIdx(idx)}
                      onClick={() => {
                        navigate(item.route, item.id);
                        setQuickSearchOpen(false);
                      }}
                      className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-teal-600/10 text-teal-800 dark:bg-teal-400/12 dark:text-teal-200'
                          : 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">
                          {item.code && (
                            <span className="font-mono text-[var(--muted)] mr-1.5">{item.code}</span>
                          )}
                          {item.label}
                        </div>
                        <div className="text-[11px] text-[var(--muted)] truncate">{item.meta}</div>
                      </div>
                      <span className="text-[11px] font-medium text-[var(--muted)] shrink-0">
                        {item.category}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2 border-t border-[var(--border)] bg-[var(--surface-subtle)]/50 flex items-center justify-between text-[11px] text-[var(--muted)]">
              <span>{t('↑↓ Navigate · Enter Open', '↑↓ Navigera · Enter Öppna')}</span>
              <span>{t('Esc Close', 'Esc Stäng')}</span>
            </div>
          </div>
        </div>
      )}

      <ModalHost />
      <ToastHost />
    </div>
  );
};
