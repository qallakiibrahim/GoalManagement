// Standalone DEV-ONLY browser preview for /kpi-series-test-preview.html.
//
// HARD ISOLATION GUARANTEES:
// - NEVER imported by index.html, src/main.tsx, src/App.tsx, or any production navigation menu.
// - NEVER bundled in `vite build` (default rollup entry is index.html only).
// - ZERO imports of src/lib/firebase.ts, firebase-applet-config.json, or any Firebase SDK.
// - Hard-disabled in production builds (`import.meta.env.PROD === true` or `DEV !== true`).
// - Uses local browser `localStorage` test adapter (`IsolatedKpiAnnualSeriesStore`) over clearly
//   marked synthetic workspace `synth-kpi-series-sandbox-01` (NOT live Firestore, NOT Nordic Operations).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { LanguageProvider } from '../../src/context/LanguageContext';
import {
  WorkspaceContext,
  type ToastMessage,
  type WorkspaceContextValue,
} from '../../src/context/WorkspaceDataContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import {
  buildIsolatedKpiSeriesContext,
  createIsolatedSandboxStore,
  createSyntheticKpiSeriesFixture,
  SYNTH_KPI_SERIES_WORKSPACE_ID,
} from '../../src/domain/kpiAnnualSeriesSandboxAdapter';
import type { KpiAnnualSeriesAuthContext } from '../../src/domain/kpiAnnualSeries';
import type { AppRoute } from '../../src/types/safeqms';
import { CsvImportPage, KpisPage } from '../../src/components/pages/PerformancePages';
import { GoalsKpisHubPage } from '../../src/components/pages/GoalsKpisHubPage';
import { MyFocusPage } from '../../src/components/pages/MyFocusPage';
import { OverviewPage } from '../../src/components/pages/OverviewPage';
import { DailyBoardPage } from '../../src/components/pages/DailyBoardPage';
import { ModalHost } from '../../src/components/ui/ModalHost';
import { ToastHost } from '../../src/components/ui/ToastHost';

type PreviewTab = 'kpis' | 'import' | 'goalskpis' | 'myfocus' | 'overview' | 'daily';

const SESSION_UI_STATE_KEY = 'safeqms_kpi_series_preview_ui_v1';

interface PersistedPreviewUiState {
  uid: string;
  year: string;
  scope: string;
  tab: PreviewTab;
  routeId: string;
  flagOn: boolean;
  dailyTier: 'tier1' | 'tier2' | 'tier3';
  reportingMonth: number;
}

const DEFAULT_UI_STATE: PersistedPreviewUiState = {
  uid: 'uid-synth-prod-dir',
  year: '2029',
  scope: 'Organization',
  tab: 'kpis',
  routeId: 'K-SYN-PROD',
  flagOn: true,
  dailyTier: 'tier1',
  reportingMonth: 0,
};

function loadPreviewUiState(): PersistedPreviewUiState {
  try {
    const raw = window.sessionStorage.getItem(SESSION_UI_STATE_KEY);
    if (!raw) return DEFAULT_UI_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedPreviewUiState>;
    return {
      uid: typeof parsed.uid === 'string' ? parsed.uid : DEFAULT_UI_STATE.uid,
      year: typeof parsed.year === 'string' ? parsed.year : DEFAULT_UI_STATE.year,
      scope: typeof parsed.scope === 'string' ? parsed.scope : DEFAULT_UI_STATE.scope,
      tab:
        parsed.tab && ['kpis', 'import', 'goalskpis', 'myfocus', 'overview', 'daily'].includes(parsed.tab)
          ? parsed.tab
          : DEFAULT_UI_STATE.tab,
      routeId: typeof parsed.routeId === 'string' ? parsed.routeId : DEFAULT_UI_STATE.routeId,
      flagOn: typeof parsed.flagOn === 'boolean' ? parsed.flagOn : DEFAULT_UI_STATE.flagOn,
      dailyTier:
        parsed.dailyTier && ['tier1', 'tier2', 'tier3'].includes(parsed.dailyTier)
          ? parsed.dailyTier
          : DEFAULT_UI_STATE.dailyTier,
      reportingMonth:
        typeof parsed.reportingMonth === 'number' && parsed.reportingMonth >= 0 && parsed.reportingMonth <= 11
          ? parsed.reportingMonth
          : DEFAULT_UI_STATE.reportingMonth,
    };
  } catch {
    return DEFAULT_UI_STATE;
  }
}

const TABS: Array<{ id: PreviewTab; label: string }> = [
  { id: 'kpis', label: 'KPI & Bowling Chart' },
  { id: 'import', label: 'CSV Import' },
  { id: 'goalskpis', label: 'Mål & KPI' },
  { id: 'myfocus', label: 'Mitt fokus' },
  { id: 'overview', label: 'Översikt' },
  { id: 'daily', label: 'Daglig styrning & Tavelmöte' },
];

const YEARS = ['2027', '2028', '2029'];

const KpiSeriesIsolatedPreviewApp: React.FC = () => {
  const isDevOnlyAllowed = Boolean(import.meta.env.DEV) && !import.meta.env.PROD;

  const fixture = useMemo(() => createSyntheticKpiSeriesFixture(), []);
  const initialUi = useMemo(() => loadPreviewUiState(), []);

  const [uid, setUid] = useState<string>(initialUi.uid);
  const [year, setYearState] = useState<string>(initialUi.year);
  const [scope, setScopeState] = useState<string>(initialUi.scope);
  const [tab, setTab] = useState<PreviewTab>(initialUi.tab);
  const [routeId, setRouteId] = useState<string>(initialUi.routeId);
  const [flagOn, setFlagOn] = useState<boolean>(initialUi.flagOn);
  const [dailyTier, setDailyTier] = useState<'tier1' | 'tier2' | 'tier3'>(initialUi.dailyTier);
  const [reportingMonth, setReportingMonth] = useState<number>(initialUi.reportingMonth);
  const [safetyMonth, setSafetyMonth] = useState<string>(`${initialUi.year}-01`);
  const [storeVersionTick, setStoreVersionTick] = useState(0);
  const [workspaceWriteCount, setWorkspaceWriteCount] = useState(0);

  const storeRef = useRef<ReturnType<typeof createIsolatedSandboxStore> | null>(null);
  if (!storeRef.current) {
    storeRef.current = createIsolatedSandboxStore(window.localStorage, initialUi.flagOn);
  }
  const store = storeRef.current;

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastSeqRef = useRef(1);
  const [modal, setModal] = useState<WorkspaceContextValue['modal']>({
    isOpen: false,
    type: 'alert',
    title: '',
    message: '',
  });
  const modalResolverRef = useRef<((val: any) => void) | null>(null);

  useEffect(() => {
    store.setFlagEnabled(flagOn);
    setStoreVersionTick((n) => n + 1);
  }, [store, flagOn]);

  useEffect(() => {
    const unsub = store.subscribe(() => setStoreVersionTick((n) => n + 1));
    return unsub;
  }, [store]);

  useEffect(() => {
    try {
      const state: PersistedPreviewUiState = {
        uid,
        year,
        scope,
        tab,
        routeId,
        flagOn,
        dailyTier,
        reportingMonth,
      };
      window.sessionStorage.setItem(SESSION_UI_STATE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, [uid, year, scope, tab, routeId, flagOn, dailyTier, reportingMonth]);

  useEffect(() => {
    setSafetyMonth(`${year}-01`);
  }, [year]);

  const pushToast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = toastSeqRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3600);
  }, []);

  const showModal = useCallback<WorkspaceContextValue['showModal']>((config) => {
    return new Promise<any>((resolve) => {
      modalResolverRef.current = resolve;
      setModal({ ...config, isOpen: true });
    });
  }, []);

  const closeModal = useCallback((result?: any) => {
    setModal((prev) => ({ ...prev, isOpen: false }));
    const resolver = modalResolverRef.current;
    modalResolverRef.current = null;
    resolver?.(result);
  }, []);

  const activeMember = useMemo(
    () => fixture.members.find((m) => m.uid === uid) || null,
    [fixture.members, uid]
  );

  const auth: KpiAnnualSeriesAuthContext = useMemo(
    () => ({
      uid,
      emailVerified: true,
      member: activeMember,
    }),
    [uid, activeMember]
  );

  const handleNavigate = useCallback((nextRoute: AppRoute, nextId?: string) => {
    if (
      nextRoute === 'kpis' ||
      nextRoute === 'import' ||
      nextRoute === 'goalskpis' ||
      nextRoute === 'myfocus' ||
      nextRoute === 'overview' ||
      nextRoute === 'daily'
    ) {
      setTab(nextRoute);
    }
    if (nextId !== undefined) {
      setRouteId(nextId);
    }
  }, []);

  const ctx = useMemo(() => {
    // storeVersionTick guarantees fresh projection whenever localStorage store mutates
    void storeVersionTick;
    return buildIsolatedKpiSeriesContext({
      fixture,
      store,
      auth,
      year,
      scope,
      route: tab,
      routeId,
      reportingMonth,
      dailyTier,
      safetyMonth,
      modal,
      toasts,
      onYearChange: (nextYear) => {
        // View-only selection: NEVER writes to workspace or legacy KPIs
        setYearState(nextYear);
      },
      onScopeChange: (nextScope) => setScopeState(nextScope),
      onNavigate: handleNavigate,
      onReportingMonthChange: setReportingMonth,
      onDailyTierChange: setDailyTier,
      onSafetyMonthChange: setSafetyMonth,
      onMutated: () => setStoreVersionTick((n) => n + 1),
      onToast: pushToast,
      onWorkspaceWriteAttempt: () => setWorkspaceWriteCount((n) => n + 1),
      showModalImpl: showModal,
      closeModalImpl: closeModal,
    });
  }, [
    storeVersionTick,
    fixture,
    store,
    auth,
    year,
    scope,
    tab,
    routeId,
    reportingMonth,
    dailyTier,
    safetyMonth,
    modal,
    toasts,
    handleNavigate,
    pushToast,
    showModal,
    closeModal,
  ]);

  const allowedScopeOptions = ctx.kpiAnnualSeries?.allowedScopes || [];
  const accessDeniedReason = ctx.kpiAnnualSeries?.accessDeniedReason || null;

  useEffect(() => {
    if (allowedScopeOptions.length > 0 && !allowedScopeOptions.some((o) => o.value === scope)) {
      setScopeState(allowedScopeOptions[0].value);
    }
  }, [allowedScopeOptions, scope]);

  useEffect(() => {
    if (ctx.kpis.length > 0 && routeId && !ctx.kpis.some((k) => k.id === routeId)) {
      setRouteId(ctx.kpis[0].id);
    }
  }, [ctx.kpis, routeId]);

  if (!isDevOnlyAllowed) {
    return (
      <main className="min-h-screen bg-slate-50 text-slate-900 p-8">
        <div className="max-w-xl mx-auto rounded-xl border border-rose-300 bg-rose-50 p-6 space-y-2">
          <h1 className="text-lg font-bold">Dev-Only Preview Blocked</h1>
          <p className="text-sm">
            Denna isolerade KPI-årsserietestyta är hårt avstängd i produktionsbyggen och saknar koppling till skarp Firebase.
          </p>
        </div>
      </main>
    );
  }

  const persistedDocCount = store.getPersistedSeriesCountRaw();

  return (
    <LanguageProvider>
      <WorkspaceContext.Provider value={ctx}>
        <WalkthroughProvider>
          <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
            {/* Top Isolation Banner & Interactive Test Controls */}
            <header
              data-testid="kpi-preview-control-bar"
              className="sticky top-0 z-30 border-b border-amber-500/40 bg-amber-50/95 dark:bg-slate-900/95 backdrop-blur px-4 py-3 space-y-2.5"
            >
              <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-amber-950 dark:text-amber-200">
                    <span className="rounded bg-amber-600 px-2 py-0.5 text-[10px] uppercase tracking-wider text-white">
                      DEV-ONLY SYNTHETIC PREVIEW
                    </span>
                    <span>
                      Arbetsyta: <code className="font-mono">{SYNTH_KPI_SERIES_WORKSPACE_ID}</code> (ej Nordic Operations)
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-900/90 dark:text-amber-200/80">
                    <strong>Viktigt:</strong> Backas av lokal testadapter (<code>localStorage</code>),{' '}
                    <strong>INTE</strong> live Firebase/Firestore-backend. Noll Firebase-importer, noll skarpa skrivningar.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span
                    data-testid="preview-year-writes-counter"
                    className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-slate-800"
                  >
                    Workspace-skrivningar vid årsväxling: {workspaceWriteCount}
                  </span>
                  <span
                    data-testid="preview-persisted-count"
                    className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-slate-800"
                  >
                    Sparade series-docs (localStorage): {persistedDocCount}
                  </span>
                  <button
                    type="button"
                    data-testid="preview-reload-btn"
                    onClick={() => window.location.reload()}
                    className="rounded-lg border border-slate-400 bg-white px-2.5 py-1 font-semibold text-slate-900 hover:bg-slate-100 cursor-pointer"
                  >
                    Ladda om sida (F5)
                  </button>
                  <button
                    type="button"
                    data-testid="preview-reset-btn"
                    onClick={() => {
                      store.resetSandboxStorage();
                      pushToast('Isolerad sandbox-lagring rensad (legacy-KPI:er orörda).', 'info');
                    }}
                    className="rounded-lg border border-rose-400 bg-rose-50 px-2.5 py-1 font-semibold text-rose-900 hover:bg-rose-100 cursor-pointer"
                  >
                    Rensa sandbox
                  </button>
                </div>
              </div>

              {/* Controls Row: Principal, Year, Scope, Flag Toggle */}
              <div className="max-w-7xl mx-auto flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                  <span>Identitet:</span>
                  <select
                    data-testid="preview-identity-select"
                    value={uid}
                    onChange={(e) => setUid(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900"
                  >
                    {fixture.members.map((m) => (
                      <option key={m.uid} value={m.uid}>
                        {m.displayName} ({m.safeqmsRole}
                        {m.revoked ? ' · REVOKED' : ''} · units: {(m.assignedUnitIds || []).join(',') || 'none'})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                  <span>Strategiår:</span>
                  <select
                    data-testid="preview-year-select"
                    value={year}
                    onChange={(e) => setYearState(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-900"
                  >
                    {YEARS.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                  <span>Scope:</span>
                  <select
                    data-testid="preview-scope-select"
                    value={ctx.scope}
                    disabled={allowedScopeOptions.length === 0}
                    onChange={(e) => setScopeState(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 disabled:opacity-50"
                  >
                    {allowedScopeOptions.length === 0 ? (
                      <option value="">Inga beviljade enheter</option>
                    ) : (
                      allowedScopeOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))
                    )}
                  </select>
                </label>

                <button
                  type="button"
                  data-testid="preview-flag-toggle"
                  onClick={() => setFlagOn((prev) => !prev)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                    flagOn
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-500 bg-slate-700 text-white'
                  }`}
                >
                  {flagOn ? 'Flagga: PÅ (Option A)' : 'Flagga: AV (Rollback till legacy)'}
                </button>
              </div>

              {/* Consumer Navigation Tabs */}
              <nav className="max-w-7xl mx-auto flex flex-wrap items-center gap-1.5 pt-0.5">
                {TABS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`preview-tab-${item.id}`}
                    onClick={() => setTab(item.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      tab === item.id
                        ? 'bg-teal-700 text-white'
                        : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </nav>
            </header>

            <main className="max-w-7xl mx-auto px-4 py-6">
              {accessDeniedReason ? (
                <section
                  data-testid="preview-access-denied"
                  className="max-w-2xl mx-auto rounded-2xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-6 space-y-2"
                >
                  <h1 className="text-lg font-bold text-rose-900 dark:text-rose-200">
                    Åtkomst nekad / Access denied
                  </h1>
                  <p className="text-sm text-rose-800 dark:text-rose-300">
                    {accessDeniedReason}
                  </p>
                  <p className="text-xs text-rose-700/90 dark:text-rose-300/80">
                    Fail-closed: inga KPI-serier, inga legacy-värden, inga mål och inga godkännanden visas för denna identitet.
                  </p>
                </section>
              ) : (
                <>
                  {tab === 'kpis' && <KpisPage />}
                  {tab === 'import' && <CsvImportPage />}
                  {tab === 'goalskpis' && <GoalsKpisHubPage />}
                  {tab === 'myfocus' && <MyFocusPage />}
                  {tab === 'overview' && <OverviewPage />}
                  {tab === 'daily' && <DailyBoardPage />}
                </>
              )}
            </main>

            <ModalHost />
            <ToastHost />
          </div>
        </WalkthroughProvider>
      </WorkspaceContext.Provider>
    </LanguageProvider>
  );
};

createRoot(document.getElementById('root')!).render(<KpiSeriesIsolatedPreviewApp />);
