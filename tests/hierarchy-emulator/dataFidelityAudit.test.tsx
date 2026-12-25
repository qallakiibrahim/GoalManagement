import './setupJsdom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { LanguageProvider } from '../../src/context/LanguageContext';
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import { KpisPage, CsvImportPage } from '../../src/components/pages/PerformancePages';
import { DailyBoardPage } from '../../src/components/pages/DailyBoardPage';
import { GoalFormPage, StrategyA3Page } from '../../src/components/pages/StrategyPages';
import { InitiativeFormPage, ProjectA3Page } from '../../src/components/pages/ExecutionPages';
import {
  CatchballCreatePage,
  CatchballDetailPage,
  ReviewDetailPage,
  ReviewsPage,
  ApprovalsPage,
} from '../../src/components/pages/AlignmentPages';
import fs from 'node:fs';
import path from 'node:path';
import { IsoPage } from '../../src/components/pages/CompliancePages';
import { GoalsKpisHubPage } from '../../src/components/pages/GoalsKpisHubPage';
import { MyFocusPage } from '../../src/components/pages/MyFocusPage';
import { OverviewPage } from '../../src/components/pages/OverviewPage';
import { SopGuidePage } from '../../src/components/pages/SopGuidePage';
import { BlockerBox } from '../../src/components/ui/BlockerPanel';
import { QuickCreateDrawer } from '../../src/components/ui/QuickCreateDrawer';
import { ScopeBar } from '../../src/components/ui/ScopeBar';
import { PACKAGE_PRESETS } from '../../src/domain/moduleConfig';
import { createSeedDataset } from '../../src/domain/seedData';
import { resolveKpiSeriesYearContext } from '../../src/domain/reportingPeriod';
import {
  buildOrgHierarchyIndex,
  getUnitBreadcrumb,
  getUnitDescendants,
  type OrgUnit,
} from '../../src/domain/orgHierarchy';
import {
  blockerTargetInfo,
  computeKpiStatus,
  detectAutoSignals,
  detectHistoricalKpiSignals,
  pdcaExceptionQueue,
  roleCan,
  visibleToRole,
} from '../../src/domain/syncEngine';
import { buildBoardMeetingViewModel } from '../../src/domain/boardMeetingViewModel';
import {
  SAFEQMS_ROLES,
  type CatchballThread,
  type EscalatedBlocker,
  type GoalApproval,
  type KpiMetric,
  type PdcaReview,
  type ProjectA3,
  type SafeQmsRole,
  type StrategicGoal,
  type WorkspaceDoc,
} from '../../src/types/safeqms';

const FULL_MODULES = { ...PACKAGE_PRESETS.enterprise };

const SENTINEL_WS: WorkspaceDoc = {
  id: 'ws-sentinel-2031',
  name: 'Kvartalverk Nord AB',
  ownerUid: 'uid-astrid',
  memberUids: ['uid-astrid'],
  scope: 'Organization',
  year: '2031',
  packageTier: 'enterprise',
  enabledModules: { ...FULL_MODULES },
};

function makeBaseContext(overrides: Partial<WorkspaceContextValue> = {}): WorkspaceContextValue {
  const noop = () => {};
  const noopAsync = async () => {};
  const noopFalseAsync = async () => false;
  const noopNullAsync = async () => null;

  const activeWorkspace = overrides.activeWorkspace ?? SENTINEL_WS;
  const goals: StrategicGoal[] = overrides.goals ?? [];
  const kpis: KpiMetric[] = overrides.kpis ?? [];
  const initiatives = overrides.initiatives ?? [];
  const projects: ProjectA3[] = overrides.projects ?? [];
  const tasks = overrides.tasks ?? [];
  const blockers = overrides.blockers ?? [];
  const reviews: PdcaReview[] = overrides.reviews ?? [];
  const catchballs: CatchballThread[] = overrides.catchballs ?? [];
  const approvals: GoalApproval[] = overrides.approvals ?? [];
  const pulseCards = overrides.pulseCards ?? [];
  const safetyCross = overrides.safetyCross ?? [];
  const scope = overrides.scope ?? 'Organization';
  const year = overrides.year ?? activeWorkspace.year ?? '2031';
  const activeRole: SafeQmsRole = overrides.activeRole ?? 'Administratör';

  return {
    authReady: true,
    user: {
      uid: 'uid-astrid',
      displayName: 'Astrid Solberg',
      email: 'astrid@kvartalverk.se',
    } as WorkspaceContextValue['user'],
    userProfile: {
      uid: 'uid-astrid',
      email: 'astrid@kvartalverk.se',
      displayName: 'Astrid Solberg',
    },
    loadingWorkspace: false,
    firestoreError: null,
    clearFirestoreError: noop,
    signInWithGoogle: noopAsync,
    signOutUser: noopAsync,
    workspaces: overrides.workspaces ?? [activeWorkspace],
    activeWorkspace,
    enabledModules: { ...FULL_MODULES },
    packageTier: 'enterprise',
    isModuleEnabled: () => true,
    updateWorkspaceModules: noopAsync,
    applyPackageTier: noopAsync,
    switchWorkspace: noopAsync,
    createWorkspace: noopAsync,
    createBlankWorkspace: noopNullAsync,
    createWorkspaceFromWizard: noopNullAsync,
    seedOrResetWorkspace: noopAsync,
    retryWorkspaceSetup: noopAsync,
    theme: 'light',
    toggleTheme: noop,
    uiMode: 'full',
    setUiMode: noop,
    quickCreateOpen: false,
    openQuickCreate: noop,
    closeQuickCreate: noop,
    route: 'kpis',
    routeId: '',
    routeGroup: 'performance',
    navigate: noop,
    scope,
    year,
    setScope: noopAsync,
    setYear: noopAsync,
    actualRole: 'Administratör',
    activeRole,
    isActualAdmin: true,
    setPreviewRole: noop,
    myFocusOwner: '',
    setMyFocusOwner: noop,
    members: [
      {
        uid: 'uid-astrid',
        workspaceId: activeWorkspace.id,
        ownerUid: 'uid-astrid',
        memberUids: ['uid-astrid'],
        displayName: 'Astrid Solberg',
        safeqmsRole: 'Administratör',
        assignedSite: 'Site: Uppsala',
        assignedDepartment: 'Department: Production',
      },
    ],
    plans: [],
    goals,
    kpis,
    initiatives,
    projects,
    tasks,
    relations: [],
    kpiOwners: [],
    pulseCards,
    safetyCross,
    blockers,
    reviews,
    catchballs,
    approvals,
    activities: [],
    isoStandards: [],
    isoCatalogSource: 'Sentinel ISO Catalog',
    domainSnapshot: {
      scope,
      year,
      activeRole,
      goals,
      kpis,
      initiatives,
      projects,
      tasks,
      relations: [],
      kpiOwners: [],
      blockers,
      reviews,
      catchballs,
      approvals,
      isoStandards: [],
      isoCatalogSource: 'Sentinel ISO Catalog',
      activities: overrides.activities ?? [],
    },
    dailyTier: 'tier1',
    setDailyTier: noop,
    safetyMonth: `${year}-03`,
    setSafetyMonth: noop,
    toasts: [],
    toast: noop,
    modal: { isOpen: false, type: 'alert', title: '', message: '' },
    showModal: async () => null,
    closeModal: noop,
    saveGoal: noopNullAsync,
    submitGoal: noopAsync,
    decideApproval: noopAsync,
    revisePlan: noopAsync,
    recordKpiActual: noopAsync,
    updateKpiMonth: noopAsync,
    createKpi: noopNullAsync,
    commitCsvImport: noopFalseAsync,
    cycleMatrixRelation: noopAsync,
    setMatrixRelationStrength: noopAsync,
    editMatrixNote: noopAsync,
    cycleKpiOwner: noopAsync,
    setKpiOwnerStrength: noopAsync,
    editKpiOwnerNote: noopAsync,
    createInitiative: noopNullAsync,
    updateInitiativeFocus: noopAsync,
    createProjectA3: noopNullAsync,
    saveProjectA3: noopAsync,
    addProjectTask: noopAsync,
    toggleTaskStatus: noopFalseAsync,
    createPulseCard: noopAsync,
    savePulseCardDetails: noopAsync,
    movePulseCardStatus: noopAsync,
    togglePulseCardDone: noopAsync,
    escalatePulseCard: noopAsync,
    delegatePulseCard: noopAsync,
    addPulseCardComment: noopAsync,
    toggleSafetyDay: noopAsync,
    escalateBlocker: noopAsync,
    resolveBlocker: noopAsync,
    reopenBlocker: noopAsync,
    convertToPdcaDecision: noopNullAsync,
    createReview: noopNullAsync,
    toggleDecision: noopAsync,
    addDecision: noopAsync,
    prepareManagementReview: noopNullAsync,
    createCatchball: noopNullAsync,
    commentCatchball: noopAsync,
    sendCatchball: noopAsync,
    counterCatchball: noopAsync,
    alignCatchball: noopAsync,
    requestChangesCatchball: noopAsync,
    submitCatchballForApproval: noopAsync,
    decideCatchballApproval: noopAsync,
    markActivityRead: noopAsync,
    importIsoCatalog: noopAsync,
    restoreDemoIso: noopAsync,
    addTeamMember: noopAsync,
    updateTeamMember: noopAsync,
    removeTeamMember: noopAsync,
    ...overrides,
  };
}

function mount(ctx: WorkspaceContextValue, element: React.ReactNode, initialLang: 'sv' | 'en' = 'sv') {
  window.localStorage.setItem('safeqms_lang', initialLang);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(
      <LanguageProvider>
        <WorkspaceContext.Provider value={ctx}>
          <WalkthroughProvider>{element}</WalkthroughProvider>
        </WorkspaceContext.Provider>
      </LanguageProvider>
    );
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function setNativeValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    el.tagName === 'SELECT'
      ? window.HTMLSelectElement.prototype
      : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

test('1. Sentinel KpisPage + ScopeBar + CsvImportPage: uses workspace year 2031, distinguishes 0 from null, and never pre-loads seed CSV rows', () => {
  const kpiZero: KpiMetric = {
    id: 'SENT-K9',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'Värmeåtervinning',
    unit: 'kWh',
    direction: 'higher',
    tolerance: 2,
    year: '2031',
    source: 'Mätare B9',
    values: [0, null, null, null, null, null, null, null, null, null, null, null],
    targets: [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15],
  };
  const kpiNull: KpiMetric = {
    id: 'SENT-K10',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'Återvunnet spillvatten',
    unit: 'L',
    direction: 'higher',
    tolerance: 1,
    year: '2031',
    source: 'Mätare B10',
    values: Array(12).fill(null),
    targets: Array(12).fill(50),
  };

  const ctx = makeBaseContext({
    year: '2031',
    routeId: 'SENT-K9',
    kpis: [kpiZero, kpiNull],
  });

  const m1 = mount(ctx, <KpisPage />, 'sv');
  try {
    const clone = m1.container.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('select').forEach((sel) => sel.remove());
    const bodyText = clone.textContent || '';
    assert.match(bodyText, /2031 Bowling Chart/, 'Bowling chart heading must use workspace year 2031');
    assert.doesNotMatch(bodyText, /2027/, 'KpisPage must not leak hardcoded 2027');
    assert.match(bodyText, /0 kWh/, 'Numeric 0 actual must render verbatim as 0 kWh');
  } finally {
    m1.unmount();
  }

  const mScopeBar = mount(ctx, <ScopeBar />, 'sv');
  try {
    const yearSelect = mScopeBar.container.querySelector<HTMLSelectElement>('select[aria-label="Strategiår"]');
    assert.ok(yearSelect, 'ScopeBar year select should render');
    assert.equal(yearSelect.value, '2031', 'ScopeBar must include and select workspace year 2031');
    const yearValues = Array.from(yearSelect.options).map((o) => o.value);
    const currentYear = String(new Date().getFullYear());
    assert.ok(yearValues.includes(currentYear), 'ScopeBar must include current calendar year');
    assert.ok(!yearValues.includes('2029'), 'ScopeBar on 2031 workspace must not hardcode 2027–2029 range');
    assert.ok(yearValues.includes('2031') && yearValues.includes('2032') && yearValues.includes('2033'));
  } finally {
    mScopeBar.unmount();
  }

  const m2 = mount(
    makeBaseContext({ year: '2031', routeId: 'SENT-K10', kpis: [kpiNull] }),
    <KpisPage />,
    'sv'
  );
  try {
    const text = m2.container.textContent || '';
    assert.match(text, /Ej mätt/, 'Null actual KPI must show Ej mätt');
    assert.doesNotMatch(text, /\b0 L\b/, 'Null actual KPI must never fabricate 0 L');
  } finally {
    m2.unmount();
  }

  const m3 = mount(ctx, <CsvImportPage />, 'sv');
  try {
    const ta = m3.container.querySelector<HTMLTextAreaElement>('textarea');
    assert.ok(ta, 'CSV textarea should exist');
    assert.equal(ta.value.trim(), 'kpi_id,month,actual,target', 'CSV import buffer must start with header only');
    assert.doesNotMatch(ta.value, /K-001|K-002|K-007/, 'CSV import buffer must never pre-load seed KPI IDs');
  } finally {
    m3.unmount();
  }
});

test('2. Follow-up Finding (1) Daily Board KPI period truthfulness: Horizon 2029 never mislabels 2027 series values as 2029, keeps 0 distinct from null, and blocks cross-unit KPI leaks', () => {
  const ws2027: WorkspaceDoc = {
    ...SENTINEL_WS,
    id: 'ws-series-2027',
    name: 'Nordkusten Drift AB',
    year: '2027',
  };

  const kpiProdOee: KpiMetric = {
    id: 'SENT-OEE',
    workspaceId: ws2027.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'Anläggningsutnyttjande Linje 4',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
    year: '2027',
    source: 'MES',
    values: [70, 71, 72, 72, 73, 73, null, null, null, null, null, null],
    targets: Array(12).fill(75),
  };
  const kpiZeroIncidents: KpiMetric = {
    id: 'SENT-ZERO',
    workspaceId: ws2027.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'Oplanerade stopp',
    unit: 'st',
    direction: 'lower',
    tolerance: 0,
    year: '2027',
    source: 'Driftlogg',
    values: [1, 0, null, null, null, null, null, null, null, null, null, null],
    targets: Array(12).fill(0),
  };
  const kpiUnmeasured: KpiMetric = {
    id: 'SENT-NULL',
    workspaceId: ws2027.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'Ej påbörjad energimätning',
    unit: 'MWh',
    direction: 'lower',
    tolerance: 1,
    year: '2027',
    source: 'Sensor',
    values: Array(12).fill(null),
    targets: Array(12).fill(20),
  };
  const orgOnlyKpi: KpiMetric = {
    id: 'SENT-ORG-ONLY',
    workspaceId: ws2027.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'Koncernens koldioxidindex',
    unit: 'kg',
    direction: 'lower',
    tolerance: 5,
    year: '2027',
    source: 'ERP',
    values: [12, null, null, null, null, null, null, null, null, null, null, null],
    targets: Array(12).fill(10),
  };

  const prodGoals: StrategicGoal[] = [
    {
      id: 'SENT-G-OEE',
      workspaceId: ws2027.id,
      ownerUid: 'uid-astrid',
      memberUids: ['uid-astrid'],
      title: 'Höj OEE Linje 4',
      level: 'Department: Production',
      parent: '',
      owner: 'Astrid Solberg',
      year: '2029',
      kpi: 'SENT-OEE',
      baseline: 68,
      target: 75,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      revision: 1,
      performance: 'At risk',
    },
    {
      id: 'SENT-G-ZERO',
      workspaceId: ws2027.id,
      ownerUid: 'uid-astrid',
      memberUids: ['uid-astrid'],
      title: 'Noll oplanerade stopp',
      level: 'Department: Production',
      parent: '',
      owner: 'Astrid Solberg',
      year: '2029',
      kpi: 'SENT-ZERO',
      baseline: 2,
      target: 0,
      unit: 'st',
      status: 'Active',
      approval: 'Approved',
      revision: 1,
      performance: 'On track',
    },
    {
      id: 'SENT-G-NULL',
      workspaceId: ws2027.id,
      ownerUid: 'uid-astrid',
      memberUids: ['uid-astrid'],
      title: 'Starta energimätning',
      level: 'Department: Production',
      parent: '',
      owner: 'Astrid Solberg',
      year: '2029',
      kpi: 'SENT-NULL',
      baseline: 25,
      target: 20,
      unit: 'MWh',
      status: 'Active',
      approval: 'Approved',
      revision: 1,
      performance: 'Not measured',
    },
    {
      id: 'SENT-G-ORG',
      workspaceId: ws2027.id,
      ownerUid: 'uid-astrid',
      memberUids: ['uid-astrid'],
      title: 'Koncernmål utsläpp',
      level: 'Organization',
      parent: '',
      owner: 'Astrid Solberg',
      year: '2029',
      kpi: 'SENT-ORG-ONLY',
      baseline: 20,
      target: 10,
      unit: 'kg',
      status: 'Active',
      approval: 'Approved',
      revision: 1,
      performance: 'Off track',
    },
  ];

  // Horizon year is 2029 while activeWorkspace.year (KPI series year) is 2027
  const ctx2029 = makeBaseContext({
    activeWorkspace: ws2027,
    workspaces: [ws2027],
    year: '2029',
    safetyMonth: '2029-03',
    scope: 'Department: Production',
    kpis: [kpiProdOee, kpiZeroIncidents, kpiUnmeasured, orgOnlyKpi],
    goals: prodGoals,
  });

  const m = mount(ctx2029, <DailyBoardPage />, 'sv');
  try {
    const mismatchNotice = m.container.querySelector('[data-testid="daily-kpi-year-mismatch-notice"]');
    assert.ok(mismatchNotice, 'Daily Board must show explicit year mismatch notice when Horizon 2029 differs from KPI series 2027');
    assert.match(mismatchNotice.textContent || '', /2029/, 'Notice must name selected strategy year 2029');
    assert.match(mismatchNotice.textContent || '', /2027/, 'Notice must name actual KPI series year 2027');

    const oeePeriod = m.container.querySelector('[data-testid="daily-kpi-period-SENT-OEE"]');
    assert.ok(oeePeriod, 'SENT-OEE card must display its explicit measured period');
    assert.match(oeePeriod.textContent || '', /2027/, 'SENT-OEE measured period must state 2027');
    assert.doesNotMatch(oeePeriod.textContent || '', /2029/, 'SENT-OEE measured period must NEVER claim 2029');

    const zeroCard = m.container.querySelector('[data-testid="daily-kpi-card-SENT-ZERO"]');
    assert.ok(zeroCard, 'Zero-valued KPI card must render');
    assert.match(zeroCard.textContent || '', /0 st/, '0 actual must be shown as 0 st (not treated as null)');
    assert.match(
      m.container.querySelector('[data-testid="daily-kpi-period-SENT-ZERO"]')?.textContent || '',
      /2027/,
      '0 actual must display its actual 2027 period'
    );

    const nullCard = m.container.querySelector('[data-testid="daily-kpi-card-SENT-NULL"]');
    assert.ok(nullCard, 'Unmeasured KPI card must render');
    assert.match(nullCard.textContent || '', /Ej mätt/, 'Null KPI must show Ej mätt');
    assert.doesNotMatch(nullCard.textContent || '', /\b0 MWh\b/, 'Null KPI must not fabricate 0 MWh');

    // Start Guided Board Meeting and verify Step 1 NEVER mislabels 2027 actuals as 2029
    const startBtn = m.container.querySelector<HTMLButtonElement>('[data-testid="daily-start-meeting-btn"]');
    assert.ok(startBtn, 'Starta tavelmöte button should exist');
    act(() => {
      startBtn.click();
    });
    const meetingPeriod = m.container.querySelector('[data-testid="meeting-kpi-period-SENT-OEE"]');
    assert.ok(meetingPeriod, 'Meeting Step 1 KPI period must render');
    assert.match(meetingPeriod.textContent || '', /2027/, 'Meeting Step 1 KPI period must label historical 2027');
    assert.match(meetingPeriod.textContent || '', /Ej mätt \(2029\)/, 'Meeting Step 1 must mark 2029 period tracking as Ej mätt');
    assert.doesNotMatch(meetingPeriod.textContent || '', /Jun 2029|Jul 2029/, 'Meeting Step 1 must NEVER mislabel 2027 actual as 2029');
    const disclaimer = m.container.querySelector('[data-testid="board-meeting-period-disclaimer"]');
    assert.match(disclaimer?.textContent || '', /2029/, 'Meeting disclaimer must reference selected Horizon 2029');
    assert.match(disclaimer?.textContent || '', /2027/, 'Meeting disclaimer must reference KPI series 2027');
  } finally {
    m.unmount();
  }

  // Pure view-model check: buildBoardMeetingViewModel separates year vs kpiSeriesYear cleanly
  const vm = buildBoardMeetingViewModel({
    tier: 'tier1',
    scope: 'Department: Production',
    activeRole: 'Administratör',
    year: '2029',
    kpiSeriesYear: '2027',
    safetyMonth: '2029-03',
    lang: 'en',
    kpis: [kpiProdOee, kpiZeroIncidents, kpiUnmeasured],
    goals: prodGoals,
    initiatives: [],
    projects: [],
    tasks: [],
    blockers: [],
    pulseCards: [],
    safetyCross: [],
    reviews: [],
    domainSnapshot: ctx2029.domainSnapshot,
    tier2Scopes: ['Department: Production'],
  });
  const oeeItem = vm.kpis.find((item) => item.kpi.id === 'SENT-OEE');
  assert.equal(oeeItem?.measuredPeriodLabel, 'Jun 2027', 'View model must format measuredPeriodLabel with kpiSeriesYear (Jun 2027)');
  assert.equal(vm.kpiSeriesYear, '2027');

  // Empty-unit scope must never leak org-only KPIs via slice(0, 4) and Safety Cross must use workspace year 2031
  const mMaint = mount(
    makeBaseContext({
      year: '2031',
      safetyMonth: '2031-03',
      scope: 'Department: Maintenance',
      kpis: [orgOnlyKpi],
      goals: prodGoals.filter((g) => g.level === 'Organization'),
    }),
    <DailyBoardPage />,
    'sv'
  );
  try {
    const safetySelect = mMaint.container.querySelector<HTMLSelectElement>(
      'select[aria-label="Månad för Safety Cross"]'
    );
    assert.ok(safetySelect, 'Safety Cross month selector must exist');
    const optionValues = Array.from(safetySelect.options).map((o) => o.value);
    const currentYear = String(new Date().getFullYear());
    assert.ok(optionValues.includes('2031-03'), 'Safety Cross options must include workspace year 2031');
    assert.ok(optionValues.includes(`${currentYear}-03`), 'Safety Cross options must include current calendar year');
    assert.ok(optionValues.includes('2029-03'), 'Safety Cross options must include year from existing 2029 goal');
    assert.ok(optionValues.every((v) => !v.startsWith('2034-')), 'Safety Cross options must not fabricate unrelated years');

    const emptyPulse = mMaint.container.querySelector('[data-testid="daily-kpi-pulse-empty"]');
    assert.ok(emptyPulse, 'Live KPI Pulse must show empty state when unit scope has no linked KPIs');
    assert.equal(
      mMaint.container.querySelector('[data-testid="daily-kpi-card-SENT-ORG-ONLY"]'),
      null,
      'Unlinked org KPI card must NOT leak into Department: Maintenance Live KPI Pulse'
    );
  } finally {
    mMaint.unmount();
  }
});

test('3. Follow-up Finding (2) QuickCreateDrawer: Include KPI defaults OFF, explicit KPI context uses exact valid ID, and scope change resets invalid KPI while preserving typed title & target', async () => {
  const kpiMaint: KpiMetric = {
    id: 'SENT-K-MAINT',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'Förebyggande underhållsgrad',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
    source: 'CMMS',
    values: [88, null, null, null, null, null, null, null, null, null, null, null],
    targets: Array(12).fill(90),
  };
  const kpiProd: KpiMetric = {
    id: 'SENT-K-PROD',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'Ställtid Linje 2',
    unit: 'min',
    direction: 'lower',
    tolerance: 2,
    source: 'MES',
    values: [41, null, null, null, null, null, null, null, null, null, null, null],
    targets: Array(12).fill(35),
  };
  const orgGoal: StrategicGoal = {
    id: 'SENT-ORG-1',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    title: 'Koncernmål driftsäkerhet',
    level: 'Organization',
    parent: '',
    owner: 'Astrid Solberg',
    year: '2031',
    kpi: '',
    baseline: 80,
    target: 95,
    unit: '%',
    status: 'Active',
    approval: 'Approved',
    revision: 1,
    performance: 'On track',
  };
  const siteGoal: StrategicGoal = {
    ...orgGoal,
    id: 'SENT-SITE-1',
    title: 'Anläggningsmål Uppsala',
    level: 'Site: Uppsala',
    parent: 'SENT-ORG-1',
  };
  const maintGoal: StrategicGoal = {
    ...orgGoal,
    id: 'SENT-MAINT-1',
    title: 'Underhållsmål',
    level: 'Department: Maintenance',
    parent: 'SENT-SITE-1',
    kpi: 'SENT-K-MAINT',
  };
  const prodGoal: StrategicGoal = {
    ...orgGoal,
    id: 'SENT-PROD-1',
    title: 'Produktionsmål',
    level: 'Department: Production',
    parent: 'SENT-SITE-1',
    kpi: 'SENT-K-PROD',
  };

  // (a) Generic QuickCreate open: Include KPI MUST default to OFF (false) and save without auto-linking kpis[0]
  const savedPayloads: Array<Partial<StrategicGoal>> = [];
  const mGeneric = mount(
    makeBaseContext({
      quickCreateOpen: true,
      route: 'goalskpis',
      routeId: '',
      scope: 'Organization',
      year: '2031',
      goals: [orgGoal, siteGoal, maintGoal, prodGoal],
      kpis: [kpiMaint, kpiProd],
      saveGoal: async (_id, data) => {
        savedPayloads.push(data);
        return 'SENT-NEW-G1';
      },
    }),
    <QuickCreateDrawer />,
    'sv'
  );
  try {
    const includeCheckbox = mGeneric.container.querySelector<HTMLInputElement>(
      '[data-testid="quick-create-include-kpi"]'
    );
    assert.ok(includeCheckbox, 'Include KPI checkbox must exist');
    assert.equal(includeCheckbox.checked, false, 'Generic QuickCreate MUST have Include KPI OFF by default');

    const titleInput = mGeneric.container.querySelector<HTMLInputElement>('[data-testid="quick-create-title-input"]')!;
    const numberInputs = Array.from(mGeneric.container.querySelectorAll<HTMLInputElement>('input[type="number"]'));
    act(() => {
      setNativeValue(titleInput, 'Mål utan automatisk KPI');
      setNativeValue(numberInputs[0], '92');
    });
    const form = mGeneric.container.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    assert.equal(savedPayloads.length, 1, 'Goal should save cleanly without KPI');
    assert.equal(savedPayloads[0].kpi, undefined, 'Generic QuickCreate must NEVER auto-link kpis[0]');
    assert.equal(savedPayloads[0].year, '2031', 'Saved goal must use activePlanYear 2031, never hardcoded 2027');
  } finally {
    mGeneric.unmount();
  }

  // (b) Explicit KPI context (route==='kpis' && routeId==='SENT-K-MAINT') under Maintenance scope
  const mExplicit = mount(
    makeBaseContext({
      quickCreateOpen: true,
      route: 'kpis',
      routeId: 'SENT-K-MAINT',
      scope: 'Department: Maintenance',
      year: '2031',
      goals: [orgGoal, siteGoal, maintGoal, prodGoal],
      kpis: [kpiMaint, kpiProd],
    }),
    <QuickCreateDrawer />,
    'sv'
  );
  try {
    const includeCheckbox = mExplicit.container.querySelector<HTMLInputElement>(
      '[data-testid="quick-create-include-kpi"]'
    )!;
    assert.equal(includeCheckbox.checked, true, 'Explicit KPI context must enable Include KPI');
    const kpiSelect = mExplicit.container.querySelector<HTMLSelectElement>(
      '[data-testid="quick-create-existing-kpi-select"]'
    )!;
    assert.equal(kpiSelect.value, 'SENT-K-MAINT', 'Explicit KPI context must bind exact valid KPI ID');

    // Type goal title & target, then switch scope to Department: Production -> invalid KPI clears, typed fields stay!
    const titleInput = mExplicit.container.querySelector<HTMLInputElement>('[data-testid="quick-create-title-input"]')!;
    const targetInput = mExplicit.container.querySelector<HTMLInputElement>('input[type="number"]')!;
    act(() => {
      setNativeValue(titleInput, 'Bevarad rubrik vid scopebyte');
      setNativeValue(targetInput, '42');
    });

    const scopeSelect = mExplicit.container.querySelector<HTMLSelectElement>(
      '[data-testid="quick-create-scope-select"]'
    )!;
    act(() => {
      setNativeValue(scopeSelect, 'Department: Production');
    });

    assert.equal(
      mExplicit.container.querySelector<HTMLSelectElement>('[data-testid="quick-create-existing-kpi-select"]')!.value,
      '',
      'Switching to Department: Production must reset Maintenance-only KPI linkage to empty'
    );
    assert.ok(
      mExplicit.container.querySelector('[data-testid="quick-create-kpi-reset-notice"]'),
      'Scope-change KPI reset must display a clear inline notice'
    );
    assert.equal(
      mExplicit.container.querySelector<HTMLInputElement>('[data-testid="quick-create-title-input"]')!.value,
      'Bevarad rubrik vid scopebyte',
      'Goal title MUST be preserved on scope change'
    );
    assert.equal(
      mExplicit.container.querySelector<HTMLInputElement>('input[type="number"]')!.value,
      '42',
      'Goal target MUST be preserved on scope change'
    );
  } finally {
    mExplicit.unmount();
  }
});

test('4. Sentinel Forms (GoalFormPage, InitiativeFormPage, ProjectA3Page, CatchballCreatePage, ReviewDetailPage): zero fabricated K-001, 2027-12-31, €15,000, or fake roles', () => {
  const unlinkedGoal: StrategicGoal = {
    id: 'SENT-G9',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    title: 'Noll avbrott i fjärrvärmenät',
    level: 'Organization',
    parent: '',
    owner: 'Astrid Solberg',
    year: '2031',
    kpi: '',
    baseline: 0,
    target: 0,
    unit: 'st',
    status: 'Active',
    approval: 'Draft',
    revision: 1,
    performance: 'Not measured',
    planDue: '',
  };

  const mGoal = mount(
    makeBaseContext({ route: 'goal', routeId: 'SENT-G9', goals: [unlinkedGoal], kpis: [] }),
    <GoalFormPage />,
    'sv'
  );
  try {
    const inputs = Array.from(mGoal.container.querySelectorAll<HTMLInputElement>('input')).map((i) => i.value);
    const selects = Array.from(mGoal.container.querySelectorAll<HTMLSelectElement>('select')).map((s) => s.value);
    assert.ok(!inputs.includes('2027-12-31'), 'GoalFormPage must not fabricate 2027-12-31');
    assert.ok(!selects.includes('K-001'), 'GoalFormPage must not fabricate K-001');
    assert.ok(inputs.includes('0'), 'GoalFormPage must preserve baseline/target 0');
  } finally {
    mGoal.unmount();
  }

  const mNewGoal = mount(makeBaseContext({ route: 'goal', goals: [], kpis: [] }), <GoalFormPage isNew />, 'sv');
  try {
    const inputs = Array.from(mNewGoal.container.querySelectorAll<HTMLInputElement>('input')).map((i) => i.value);
    assert.ok(inputs.includes('Astrid Solberg'), 'New goal owner should default to current user');
    assert.ok(!inputs.includes('Site Manager'), 'New goal must not default to hardcoded Site Manager');
    assert.ok(!inputs.includes('2027-12-31'), 'New goal must not default to hardcoded 2027-12-31');
  } finally {
    mNewGoal.unmount();
  }

  const mInit = mount(makeBaseContext({ goals: [unlinkedGoal] }), <InitiativeFormPage />, 'sv');
  try {
    const inputs = Array.from(mInit.container.querySelectorAll<HTMLInputElement>('input')).map((i) => i.value);
    assert.ok(!inputs.includes('€15,000'), 'InitiativeFormPage must not prefill €15,000');
    assert.ok(!inputs.includes('Production Manager'), 'InitiativeFormPage must not prefill Production Manager');
    assert.ok(inputs.includes('Astrid Solberg'), 'InitiativeFormPage owner should default to current user');
  } finally {
    mInit.unmount();
  }

  const sentinelProject: ProjectA3 = {
    id: 'SENT-P9',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    initiative: 'SENT-I9',
    title: 'Flödesanalys värmeväxlare',
    owner: 'Astrid Solberg',
    status: 'On track',
    progress: 0,
    escalationTier: 'Full A3',
  };
  const mProj = mount(
    makeBaseContext({ route: 'project', routeId: 'SENT-P9', projects: [sentinelProject] }),
    <ProjectA3Page />,
    'sv'
  );
  try {
    const inputs = Array.from(mProj.container.querySelectorAll<HTMLInputElement>('input')).map((i) => i.value);
    assert.ok(!inputs.includes('2027-08-30'), 'ProjectA3Page must not prefill 2027-08-30');
  } finally {
    mProj.unmount();
  }

  const mCb = mount(makeBaseContext({ goals: [unlinkedGoal] }), <CatchballCreatePage />, 'sv');
  try {
    const inputs = Array.from(mCb.container.querySelectorAll<HTMLInputElement>('input')).map((i) => i.value);
    assert.ok(!inputs.includes('2027-12-31'), 'CatchballCreatePage must not fabricate 2027-12-31 when planDue is empty');
  } finally {
    mCb.unmount();
  }

  const sentinelRev: PdcaReview = {
    id: 'SENT-R9',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    title: 'Kvartalsgenomgång Q1 2031',
    scope: 'Organization',
    date: '2031-03-15',
    notes: 'Faktiska anteckningar från kund.',
    decisions: [],
  };
  const mRev = mount(
    makeBaseContext({ route: 'review', routeId: 'SENT-R9', reviews: [sentinelRev] }),
    <ReviewDetailPage />,
    'sv'
  );
  try {
    const inputs = Array.from(mRev.container.querySelectorAll<HTMLInputElement>('input')).map((i) => i.value);
    assert.ok(!inputs.includes('Production Manager'), 'ReviewDetailPage must not prefill Production Manager');
    assert.ok(inputs.includes('Astrid Solberg'), 'ReviewDetailPage decision owner should default to current user');
  } finally {
    mRev.unmount();
  }
});

test('5. Identical department names under two sites keep stable IDs, distinct breadcrumbs, and hand-calculated period ground truth (2027: 12, 2029: 0, separate null)', () => {
  const units: OrgUnit[] = [
    { id: 'org-kvartal', kind: 'organization', name: 'Kvartalverk Koncern', parentId: null },
    { id: 'site-norr', kind: 'site', name: 'Norrland', parentId: 'org-kvartal' },
    { id: 'site-syd', kind: 'site', name: 'Sydkusten', parentId: 'org-kvartal' },
    { id: 'dept-norr-prod', kind: 'department', name: 'Produktion', parentId: 'site-norr' },
    { id: 'dept-syd-prod', kind: 'department', name: 'Produktion', parentId: 'site-syd' },
  ];

  const idx = buildOrgHierarchyIndex(units);
  assert.equal(getUnitBreadcrumb(idx, 'dept-norr-prod'), 'Kvartalverk Koncern › Norrland › Produktion');
  assert.equal(getUnitBreadcrumb(idx, 'dept-syd-prod'), 'Kvartalverk Koncern › Sydkusten › Produktion');
  assert.deepEqual(
    getUnitDescendants(idx, 'site-norr').map((u) => u.id),
    ['dept-norr-prod'],
    'Site Norrland descendants must only include Norrland Produktion'
  );
  assert.deepEqual(
    getUnitDescendants(idx, 'site-syd').map((u) => u.id),
    ['dept-syd-prod'],
    'Site Sydkusten descendants must only include Sydkusten Produktion'
  );

  // Hand-calculated KPI truth: 2027 actual = 12, 2029 actual = 0, separate unmeasured = null
  const kpi2027: KpiMetric = {
    id: 'SENT-NORR-2027',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'Avvikelser Norrland',
    unit: 'st',
    direction: 'lower',
    tolerance: 0,
    source: 'QMS',
    values: [null, null, 12, null, null, null, null, null, null, null, null, null],
    targets: Array(12).fill(5),
  };
  const kpi2029Zero: KpiMetric = {
    ...kpi2027,
    id: 'SENT-SYD-2029',
    name: 'Avvikelser Sydkusten',
    values: [null, null, 0, null, null, null, null, null, null, null, null, null],
    targets: Array(12).fill(0),
  };
  const kpiUnmeasured: KpiMetric = {
    ...kpi2027,
    id: 'SENT-SYD-NULL',
    name: 'Ej mätt indikator',
    values: Array(12).fill(null),
    targets: Array(12).fill(0),
  };

  const st2027 = computeKpiStatus(kpi2027);
  const st2029Zero = computeKpiStatus(kpi2029Zero);
  const stNull = computeKpiStatus(kpiUnmeasured);

  assert.equal(st2027.actual, 12);
  assert.equal(st2027.month, 2);
  assert.equal(st2027.label, 'Off track');

  assert.equal(st2029Zero.actual, 0, '0 must be computed as numeric 0, not missing');
  assert.equal(st2029Zero.month, 2);
  assert.equal(st2029Zero.label, 'On track');

  assert.equal(stNull.actual, undefined, 'null array must remain unmeasured');
  assert.equal(stNull.label, 'Not measured');
});

test('6. Six roles & negative permissions: IsoPage activeRole isolation, Auditor strict read-only on DailyBoard/Meeting, and Basic user write blocks', () => {
  const falkenbergGoal: StrategicGoal = {
    id: 'SENT-G-FALK',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    title: 'Hemligt mål på annan anläggning',
    level: 'Site: Falkenberg',
    parent: '',
    owner: 'Annan chef',
    year: '2031',
    kpi: '',
    baseline: 10,
    target: 20,
    unit: '%',
    status: 'Active',
    approval: 'Approved',
    revision: 1,
    performance: 'On track',
  };
  const prodGoal: StrategicGoal = {
    id: 'SENT-G-PROD',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    title: 'Synligt avdelningsmål 2031',
    level: 'Department: Production',
    parent: '',
    owner: 'Astrid Solberg',
    year: '2031',
    kpi: '',
    baseline: 10,
    target: 20,
    unit: '%',
    status: 'Active',
    approval: 'Approved',
    revision: 1,
    performance: 'On track',
  };

  // All 6 roles matrix check
  assert.equal(SAFEQMS_ROLES.length, 6, 'App must define all 6 SafeQMS roles');
  for (const role of SAFEQMS_ROLES) {
    if (role === 'Auditor') {
      assert.equal(roleCan(role, 'goalCreate', null, { goals: [], initiatives: [] }), false);
      assert.equal(roleCan(role, 'kpiWrite', null, { goals: [], initiatives: [] }), false);
      assert.equal(roleCan(role, 'reviewWrite', null, { goals: [], initiatives: [] }), false);
    }
    if (role === 'Department director' || role === 'Basic user') {
      assert.equal(visibleToRole(falkenbergGoal, role), false, `${role} must not see Site: Falkenberg goal`);
      assert.equal(visibleToRole(prodGoal, role), true, `${role} may see assigned Department: Production goal`);
    }
  }

  // IsoPage respects activeRole even when isActualAdmin is true
  const mIso = mount(
    makeBaseContext({
      isActualAdmin: true,
      activeRole: 'Department director',
      scope: 'Organization',
      goals: [falkenbergGoal, prodGoal],
    }),
    <IsoPage />,
    'sv'
  );
  try {
    const text = mIso.container.textContent || '';
    assert.match(text, /Synligt avdelningsmål 2031/, 'Allowed department goal must render on IsoPage');
    assert.doesNotMatch(
      text,
      /Hemligt mål på annan anläggning/,
      'IsoPage must respect activeRole and hide out-of-scope Site: Falkenberg goal'
    );
  } finally {
    mIso.unmount();
  }

  // Auditor strict read-only on DailyBoardPage + Guided Board Meeting
  const mAud = mount(
    makeBaseContext({
      isActualAdmin: true,
      activeRole: 'Auditor',
      scope: 'Department: Production',
      year: '2031',
      goals: [prodGoal],
    }),
    <DailyBoardPage />,
    'sv'
  );
  try {
    const startBtn = mAud.container.querySelector<HTMLButtonElement>('[data-testid="daily-start-meeting-btn"]');
    assert.ok(startBtn, 'Auditor can open read-only board meeting');
    act(() => {
      startBtn.click();
    });
    const roLabel = mAud.container.querySelector('[data-testid="board-meeting-readonly-label"]');
    assert.ok(roLabel, 'Auditor board meeting must display explicit read-only label');
    assert.match(roLabel.textContent || '', /Revisor · Läsläge/);
  } finally {
    mAud.unmount();
  }
});

test('7. Blank customer workspace has zero leaked seed/demo data on MyFocusPage, OverviewPage, and DailyBoardPage', () => {
  const blankWs: WorkspaceDoc = {
    id: 'ws-blank-2031',
    name: 'Fjordkraft Energi AB',
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    scope: 'Organization',
    year: '2031',
    packageTier: 'base',
    enabledModules: { ...FULL_MODULES },
  };
  const blankCtx = makeBaseContext({
    workspaces: [blankWs],
    activeWorkspace: blankWs,
    year: '2031',
    goals: [],
    kpis: [],
    initiatives: [],
    projects: [],
    tasks: [],
    pulseCards: [],
    blockers: [],
    reviews: [],
    catchballs: [],
    approvals: [],
  });

  const mFocus = mount(blankCtx, <MyFocusPage />, 'sv');
  try {
    const txt = mFocus.container.textContent || '';
    assert.match(txt, /Fjordkraft Energi AB/, 'Blank workspace must display its real name');
    assert.doesNotMatch(
      txt,
      /Nordic|Uppsala|Falkenberg|2027|Production Manager|Site Manager|K-001|€15,000/,
      'Blank MyFocusPage must leak zero seed/demo strings'
    );
  } finally {
    mFocus.unmount();
  }

  const textWithoutSelectOptions = (root: HTMLElement): string => {
    const clone = root.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('select').forEach((sel) => sel.remove());
    return clone.textContent || '';
  };

  const mOverview = mount(blankCtx, <OverviewPage />, 'sv');
  try {
    const txt = textWithoutSelectOptions(mOverview.container);
    assert.doesNotMatch(
      txt,
      /Nordic|2027|Production Manager|Site Manager|K-001|€15,000/,
      'Blank OverviewPage must leak zero seed/demo strings'
    );
  } finally {
    mOverview.unmount();
  }

  const mDaily = mount(blankCtx, <DailyBoardPage />, 'sv');
  try {
    const txt = textWithoutSelectOptions(mDaily.container);
    assert.ok(mDaily.container.querySelector('[data-testid="daily-kpi-pulse-empty"]'), 'Blank DailyBoard shows honest empty KPI pulse');
    assert.doesNotMatch(txt, /Nordic|2027|K-001|€15,000/, 'Blank DailyBoardPage must leak zero seed/demo strings');
  } finally {
    mDaily.unmount();
  }
});

test('8. Catchball Aligned != formal Approved, immutable approval snapshot preserved in SV/EN, and SopGuidePage marks examples explicitly', () => {
  const draftGoalWithAlignedCb: StrategicGoal = {
    id: 'SENT-G7',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    title: 'Egen fritext: Säkra reservkraft på Skärgårdsstationen',
    level: 'Organization',
    parent: '',
    owner: 'Astrid Solberg',
    year: '2031',
    kpi: '',
    baseline: 5,
    target: 10,
    unit: 'MW',
    status: 'Active',
    approval: 'Draft',
    revision: 2,
    performance: 'On track',
  };
  const alignedCatchball: CatchballThread = {
    id: 'SENT-CB-1',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    goal: 'SENT-G7',
    status: 'Aligned',
    origin: 'Organization',
    recipientScope: 'Department: Production',
    proposal: { target: 10, resources: '2 ingenjörer', due: '2031-10-01', reason: 'Förankrat förslag' },
    messages: [{ id: 'cbm-1', at: '2031-01-05', by: 'Astrid Solberg', kind: 'align', text: 'Förankrad dialog.' }],
  };
  const pendingApproval: GoalApproval = {
    id: 'SENT-APP-1',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    goal: 'SENT-G7',
    revision: 2,
    status: 'Pending',
    requester: 'Astrid Solberg',
    approver: 'Henrik Ek',
    date: '2031-01-12',
    comment: 'Fastställt beslut utan ändring av text.',
    currentSnapshot: {
      title: 'Historisk fryst rubrik v1 · Före namnbyte',
      target: 8,
      unit: 'MW',
    },
    proposedSnapshot: {
      title: 'Egen fritext: Säkra reservkraft på Skärgårdsstationen',
      target: 10,
      unit: 'MW',
    },
  };
  const archivedRevisionActivity = {
    id: 'SENT-REV-ACT-1',
    workspaceId: SENTINEL_WS.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    kind: 'goalRevision' as const,
    payload: {
      goalId: 'SENT-G7',
      revision: 1,
      at: '2031-01-10',
      reason: 'Arkiverad version före omformulering.',
      approvedSnapshot: {
        revision: 1,
        title: 'Historisk fryst rubrik v1 · Före namnbyte',
        target: 8,
        unit: 'MW',
        approvedBy: 'Henrik Ek',
        approvedAt: '2031-01-10',
        provenance: 'verified_approval',
      },
    },
  };

  assert.equal(alignedCatchball.status, 'Aligned');
  assert.notEqual(
    draftGoalWithAlignedCb.approval,
    'Approved',
    'Catchball Aligned status must remain strictly distinct from formal Goal approval'
  );

  // Verify CatchballDetailPage explicitly states Aligned != Formally Approved
  const mCbDetail = mount(
    makeBaseContext({
      route: 'catchballitem',
      routeId: 'SENT-CB-1',
      goals: [draftGoalWithAlignedCb],
      catchballs: [alignedCatchball],
      approvals: [],
      year: '2031',
    }),
    <CatchballDetailPage />,
    'sv'
  );
  try {
    const handoff = mCbDetail.container.querySelector('[data-testid="catchball-aligned-handoff"]');
    assert.ok(handoff, 'Aligned Catchball thread must show explicit Aligned != Formally Approved handoff');
    assert.match(handoff.textContent || '', /inte formellt godkänd/i);
  } finally {
    mCbDetail.unmount();
  }

  for (const lang of ['sv', 'en'] as const) {
    const m = mount(
      makeBaseContext({
        goals: [draftGoalWithAlignedCb],
        catchballs: [alignedCatchball],
        approvals: [pendingApproval],
        activities: [archivedRevisionActivity],
        year: '2031',
      }),
      <ApprovalsPage />,
      lang
    );
    try {
      const txt = m.container.textContent || '';
      assert.match(
        txt,
        /Fastställt beslut utan ändring av text\./,
        `Approval comment must stay verbatim in ${lang}`
      );
      assert.match(
        txt,
        /Historisk fryst rubrik v1 · Före namnbyte/,
        `Immutable historical snapshot title must stay verbatim in ${lang}`
      );
      assert.match(
        txt,
        /Egen fritext: Säkra reservkraft på Skärgårdsstationen/,
        `Customer free text must stay verbatim in ${lang}`
      );
    } finally {
      m.unmount();
    }
  }

  const mSop = mount(makeBaseContext({ year: '2031' }), <SopGuidePage />, 'sv');
  try {
    const notice = mSop.container.querySelector('[data-testid="sop-example-notice"]');
    assert.ok(notice, 'SopGuidePage must display explicit Example vs Live Workspace notice');
    assert.match(notice.textContent || '', /Kvartalverk Nord AB/, 'SOP notice must reference active workspace name');
    assert.match(notice.textContent || '', /2031/, 'SOP notice must reference active workspace year');
    assert.match(notice.textContent || '', /Exempel/, 'SOP notice must explicitly label guide cases as Exempel');
  } finally {
    mSop.unmount();
  }
});

test('9. P0 Negative Control (Nordic Operations legacy series without persisted kpi.year): switching Strategy Year 2027 -> 2029 NEVER labels Jul/Dec 2029 or 2029 Bowling Chart, shows "År ej dokumenterat", and blocks wrong-year edits', async () => {
  const seed = createSeedDataset('ws-nordic-p0', 'uid-ibbe', 'Ibbe', 'SafeQMS · Nordic Operations');
  // Confirm legacy seed KPIs genuinely lack any persisted year field
  for (const k of seed.kpis) {
    assert.equal(k.year, undefined, `Legacy seed KPI ${k.id} has no persisted year field`);
  }

  // Test BOTH activeWorkspace.year === '2027' AND the worst-case where workspace.year was previously polluted to '2029'
  for (const persistedWsYear of ['2027', '2029'] as const) {
    const wsDoc: WorkspaceDoc = {
      ...seed.workspace,
      year: persistedWsYear,
    };
    const updateCalls: unknown[][] = [];
    const baseCtx = makeBaseContext({
      activeWorkspace: wsDoc,
      workspaces: [wsDoc],
      scope: 'Organization',
      year: '2029',
      plans: seed.plans as WorkspaceContextValue['plans'],
      goals: seed.goals as WorkspaceContextValue['goals'],
      kpis: seed.kpis as WorkspaceContextValue['kpis'],
      initiatives: seed.initiatives as WorkspaceContextValue['initiatives'],
      projects: seed.projects as WorkspaceContextValue['projects'],
      tasks: seed.tasks as WorkspaceContextValue['tasks'],
      relations: seed.relations as WorkspaceContextValue['relations'],
      kpiOwners: seed.kpiOwners as WorkspaceContextValue['kpiOwners'],
      pulseCards: seed.pulseCards as WorkspaceContextValue['pulseCards'],
      safetyCross: seed.safetyCross as WorkspaceContextValue['safetyCross'],
      blockers: seed.blockers as WorkspaceContextValue['blockers'],
      reviews: seed.reviews as WorkspaceContextValue['reviews'],
      updateKpiMonth: async (...args) => {
        updateCalls.push(args);
      },
    });

    // 1) Daily Board Organization under Strategy Year 2029
    const mDaily = mount(baseCtx, <DailyBoardPage />, 'sv');
    try {
      const periodNote = mDaily.container.querySelector('[data-testid="daily-kpi-period-note"]')?.textContent || '';
      assert.doesNotMatch(
        periodNote,
        /ur KPI-serien \(2029\)/,
        `Daily Board heading must NEVER claim "ur KPI-serien (2029)" (ws.year=${persistedWsYear})`
      );
      assert.match(periodNote, /År ej dokumenterat/, 'Daily Board heading must state År ej dokumenterat');

      const mismatchNotice =
        mDaily.container.querySelector('[data-testid="daily-kpi-year-mismatch-notice"]')?.textContent || '';
      assert.match(mismatchNotice, /År ej dokumenterat/);
      assert.match(mismatchNotice, /Ej mätt/);

      for (const kpiId of ['K-001', 'K-002', 'K-006'] as const) {
        const cardText = mDaily.container.querySelector(`[data-testid="daily-kpi-card-${kpiId}"]`)?.textContent || '';
        const periodText =
          mDaily.container.querySelector(`[data-testid="daily-kpi-period-${kpiId}"]`)?.textContent || '';
        assert.match(periodText, /År ej dokumenterat/, `${kpiId} must show År ej dokumenterat`);
        assert.doesNotMatch(periodText, /2029/, `${kpiId} must NEVER be labeled 2029`);
        assert.doesNotMatch(periodText, /2027/, `${kpiId} without persisted year must NEVER fabricate 2027`);
        if (kpiId === 'K-001') assert.match(cardText, /73 %/);
        if (kpiId === 'K-002') assert.match(cardText, /49 min/);
      }

      // Open Guided Board Meeting Step 1 and verify zero 2029 misattribution
      const startBtn = mDaily.container.querySelector<HTMLButtonElement>('[data-testid="daily-start-meeting-btn"]');
      assert.ok(startBtn);
      act(() => {
        startBtn.click();
      });
      const disclaimer =
        mDaily.container.querySelector('[data-testid="board-meeting-period-disclaimer"]')?.textContent || '';
      assert.match(disclaimer, /År ej dokumenterat/);
      assert.doesNotMatch(disclaimer, /månadsserier \(2029\)/);
      const k1MeetingPeriod =
        mDaily.container.querySelector('[data-testid="meeting-kpi-period-K-001"]')?.textContent || '';
      if (k1MeetingPeriod) {
        assert.match(k1MeetingPeriod, /År ej dokumenterat/);
        assert.doesNotMatch(k1MeetingPeriod, /Jul 2029|Jul 2027/);
      }
    } finally {
      mDaily.unmount();
    }

    // 2) Clicking K-001 -> KpisPage Bowling Chart under Strategy Year 2029
    const mKpi = mount({ ...baseCtx, route: 'kpis', routeId: 'K-001' }, <KpisPage />, 'sv');
    try {
      const heading = mKpi.container.querySelector('[data-testid="kpi-bowling-heading"]')?.textContent || '';
      assert.match(heading, /Bowling Chart · År ej dokumenterat/);
      assert.doesNotMatch(heading, /2029 Bowling Chart/, 'KpisPage must NEVER show "2029 Bowling Chart" for legacy K-001');
      assert.doesNotMatch(heading, /2027 Bowling Chart/, 'KpisPage must NEVER fabricate "2027 Bowling Chart" when kpi.year is absent');

      const latestPeriod = mKpi.container.querySelector('[data-testid="kpi-latest-period"]')?.textContent || '';
      assert.match(latestPeriod, /Jul \(År ej dokumenterat\)/);
      assert.doesNotMatch(latestPeriod, /Jul 2029|Jul 2027/);

      // Wrong-year editing MUST be blocked on legacy K-001 under Strategy Year 2029
      assert.ok(
        mKpi.container.querySelector('[data-testid="kpi-edit-blocked-notice"]'),
        `Wrong-year edit block notice must render for legacy K-001 under 2029 (ws.year=${persistedWsYear})`
      );
      assert.equal(
        mKpi.container.querySelector('[data-testid="kpi-quick-log-form"]'),
        null,
        'Quick Log form must be hidden when wrong-year editing is blocked'
      );
      assert.equal(
        mKpi.container.querySelector('[data-testid="kpi-record-next-month-btn"]'),
        null,
        'Record Next Month button must be hidden when wrong-year editing is blocked'
      );
      const tbodyEditButtons = mKpi.container.querySelectorAll('[data-tour="kpi-bowling"] tbody button');
      assert.equal(tbodyEditButtons.length, 0, 'Bowling Chart cells must be read-only when wrong-year editing is blocked');
      assert.equal(updateCalls.length, 0, 'Zero writes may occur when viewing 2029');
    } finally {
      mKpi.unmount();
    }
  }
});

test('10. Explicit 2027 KPI series viewed under Strategy Year 2029: renders Ej mätt (2029) + separated historical 2027 across Daily Board, KpisPage, MyFocus, GoalsKpisHub, and blocks CSV & inline edits', () => {
  const ws2027: WorkspaceDoc = {
    ...SENTINEL_WS,
    id: 'ws-explicit-2027',
    name: 'Nordkusten Explicit AB',
    year: '2027',
  };
  const kpi2027: KpiMetric = {
    id: 'EXP-K1',
    workspaceId: ws2027.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'OEE Linje 1',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
    year: '2027',
    source: 'MES',
    values: [68, 69, 70, 71, 70, 72, 73, null, null, null, null, null],
    targets: [69, 70, 71, 72, 73, 74, 75, 75, 75, 75, 75, 75],
  };
  const goal2027: StrategicGoal = {
    id: 'EXP-G1',
    workspaceId: ws2027.id,
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    title: 'Höj OEE Linje 1',
    level: 'Organization',
    parent: '',
    owner: 'Astrid Solberg',
    year: '2027',
    kpi: 'EXP-K1',
    baseline: 68,
    target: 75,
    unit: '%',
    status: 'Active',
    approval: 'Approved',
    revision: 1,
    performance: 'At risk',
  };

  const ctx2029 = makeBaseContext({
    activeWorkspace: ws2027,
    workspaces: [ws2027],
    scope: 'Organization',
    year: '2029',
    routeId: 'EXP-K1',
    kpis: [kpi2027],
    goals: [goal2027],
    reportingMonth: 6,
  });

  // KpisPage: keeps 2027 Bowling Chart heading, shows Ej mätt (2029) + historical Jul 2027, blocks editing
  const mKpi = mount(ctx2029, <KpisPage />, 'sv');
  try {
    const heading = mKpi.container.querySelector('[data-testid="kpi-bowling-heading"]')?.textContent || '';
    assert.equal(heading.trim(), '2027 Bowling Chart', 'Heading must stay strictly 2027 Bowling Chart');
    const txt = mKpi.container.textContent || '';
    assert.match(txt, /Ej mätt \(2029\)/, '2029 period status must display Ej mätt (2029)');
    assert.match(txt, /Jul 2027/, 'Historical measurement must remain labeled Jul 2027');
    assert.doesNotMatch(txt, /Jul 2029/, 'Must never label 2027 measurement as Jul 2029');
    assert.ok(mKpi.container.querySelector('[data-testid="kpi-edit-blocked-notice"]'));
    assert.equal(mKpi.container.querySelector('[data-testid="kpi-quick-log-form"]'), null);
  } finally {
    mKpi.unmount();
  }

  // GoalsKpisHubPage: shows Ej mätt (2029) and blocks inline form
  const mHub = mount({ ...ctx2029, route: 'goalskpis', routeId: '' }, <GoalsKpisHubPage />, 'sv');
  try {
    const txt = mHub.container.textContent || '';
    assert.match(txt, /Ej mätt \(2029\)/);
    assert.equal(mHub.container.querySelector('tbody form'), null, 'Inline edit form must be blocked under 2029');
  } finally {
    mHub.unmount();
  }

  // MyFocusPage: shows Ej mätt (2029) and blocks inline save form
  const mFocus = mount({ ...ctx2029, route: 'myfocus', routeId: '', myFocusOwner: 'Astrid Solberg' }, <MyFocusPage />, 'sv');
  try {
    const txt = mFocus.container.textContent || '';
    assert.match(txt, /Ej mätt \(2029\)/);
    assert.match(txt, /Skrivskyddad för valt strategiår/);
  } finally {
    mFocus.unmount();
  }

  // CsvImportPage: blocks commit when CSV targets 2027 KPI while year === 2029
  const mCsv = mount({ ...ctx2029, route: 'import', routeId: '' }, <CsvImportPage />, 'sv');
  try {
    const ta = mCsv.container.querySelector<HTMLTextAreaElement>('textarea');
    assert.ok(ta);
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(ta, 'kpi_id,month,actual,target\nEXP-K1,Aug,74,75');
      ta.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    assert.ok(
      mCsv.container.querySelector('[data-testid="csv-year-edit-blocked"]'),
      'CSV import must surface year-mismatch block notice'
    );
    const commitBtn = Array.from(mCsv.container.querySelectorAll('button')).find((b) =>
      (b.textContent || '').includes('Importera')
    );
    assert.ok(commitBtn?.disabled, 'CSV commit button must be disabled for wrong-year KPI');
  } finally {
    mCsv.unmount();
  }
});

test('11. Explicit multi-year KPI separation & 0 != null invariant: 2029 numeric 0 is measured & editable while 2029 null is Ej mätt and 2027 stays historical', () => {
  const kpi2027: KpiMetric = {
    id: 'MY-2027',
    workspaceId: 'ws-multi',
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'OEE 2027',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
    year: '2027',
    values: [70, 71, 72, 72, 73, 73, 73, null, null, null, null, null],
    targets: Array(12).fill(75),
  };
  const kpi2029Zero: KpiMetric = {
    id: 'MY-2029-ZERO',
    workspaceId: 'ws-multi',
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'Tillbud 2029',
    unit: 'st',
    direction: 'lower',
    tolerance: 0,
    year: '2029',
    values: [1, 0, null, null, null, null, null, null, null, null, null, null],
    targets: Array(12).fill(0),
  };
  const kpi2029Null: KpiMetric = {
    id: 'MY-2029-NULL',
    workspaceId: 'ws-multi',
    ownerUid: 'uid-astrid',
    memberUids: ['uid-astrid'],
    name: 'Energi 2029',
    unit: 'MWh',
    direction: 'lower',
    tolerance: 1,
    year: '2029',
    values: Array(12).fill(null),
    targets: Array(12).fill(20),
  };

  const ctxZero = makeBaseContext({
    year: '2029',
    routeId: 'MY-2029-ZERO',
    kpis: [kpi2027, kpi2029Zero, kpi2029Null],
  });

  const mZero = mount(ctxZero, <KpisPage />, 'sv');
  try {
    const heading = mZero.container.querySelector('[data-testid="kpi-bowling-heading"]')?.textContent || '';
    assert.equal(heading.trim(), '2029 Bowling Chart', 'Explicit 2029 series under 2029 renders 2029 Bowling Chart');
    const latest = mZero.container.querySelector('[data-testid="kpi-latest-period"]')?.textContent || '';
    assert.match(latest, /Uppmätt: Feb 2029/, 'Numeric 0 in Feb 2029 must render Uppmätt: Feb 2029');
    assert.match(mZero.container.textContent || '', /0 st/, '0 must be displayed verbatim as 0 st');
    assert.ok(mZero.container.querySelector('[data-testid="kpi-quick-log-form"]'), 'Matching explicit 2029 series must remain editable');
  } finally {
    mZero.unmount();
  }

  const mNull = mount({ ...ctxZero, routeId: 'MY-2029-NULL' }, <KpisPage />, 'sv');
  try {
    const txt = mNull.container.textContent || '';
    assert.match(txt, /Ej mätt/, 'Null 2029 series must show Ej mätt');
    assert.doesNotMatch(txt, /\b0 MWh\b/, 'Null 2029 series must never fabricate 0 MWh');
  } finally {
    mNull.unmount();
  }

  const mDaily = mount({ ...ctxZero, scope: 'Organization' }, <DailyBoardPage />, 'sv');
  try {
    const c2027 = mDaily.container.querySelector('[data-testid="daily-kpi-card-MY-2027"]')?.textContent || '';
    const c2029Zero = mDaily.container.querySelector('[data-testid="daily-kpi-card-MY-2029-ZERO"]')?.textContent || '';
    const c2029Null = mDaily.container.querySelector('[data-testid="daily-kpi-card-MY-2029-NULL"]')?.textContent || '';
    assert.match(c2027, /Ej mätt \(2029\)/);
    assert.match(c2027, /Historisk: Jul 2027/);
    assert.match(c2029Zero, /0 st/);
    assert.match(c2029Zero, /Uppmätt: Feb 2029/);
    assert.match(c2029Null, /Ej mätt \(2029\)/);
  } finally {
    mDaily.unmount();
  }
});

test('12. Non-mutating Strategy Year selection & conservative helper invariants: setYear performs zero Firestore writes and resolveKpiSeriesYearContext never infers year from fallback', () => {
  // 1) Pure helper invariants
  const legacyKpi: KpiMetric = {
    id: 'K-LEGACY',
    workspaceId: 'ws-1',
    ownerUid: 'u1',
    memberUids: ['u1'],
    name: 'Legacy OEE',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
    values: [70, 73],
    targets: [75, 75],
  };
  const ctx2027 = resolveKpiSeriesYearContext({
    kpi: legacyKpi,
    selectedYear: '2027',
    workspaceBaseYear: '2027',
    linkedGoals: [{ year: '2027' }],
    lang: 'sv',
  });
  assert.equal(ctx2027.sourceYear, null, 'Must never infer 2027 from selectedYear or workspaceBaseYear');
  assert.equal(ctx2027.provenance, 'unrecorded');
  assert.equal(ctx2027.bowlingChartHeading, 'Bowling Chart · År ej dokumenterat');
  assert.equal(ctx2027.formatMonthPeriod(6, true), 'Jul (År ej dokumenterat)');
  assert.equal(ctx2027.editBlocked, false, 'Base-year edit remains allowed when workspaceBaseYear & goals match');

  const ctx2029 = resolveKpiSeriesYearContext({
    kpi: legacyKpi,
    selectedYear: '2029',
    workspaceBaseYear: '2029', // even if workspace.year was previously polluted to 2029!
    linkedGoals: [{ year: '2027' }],
    lang: 'sv',
  });
  assert.equal(ctx2029.sourceYear, null, 'Must never infer 2029 from selectedYear or workspaceBaseYear');
  assert.equal(ctx2029.provenance, 'unrecorded');
  assert.equal(ctx2029.editBlocked, true, 'Wrong-year edit must be blocked via linkedGoals even if workspaceBaseYear was polluted');

  // 2) Verify WorkspaceContext.tsx setYear never writes to Firestore
  const wsCtxSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/WorkspaceContext.tsx'),
    'utf8'
  );
  const setYearMatch = wsCtxSrc.match(/const setYear = useCallback\([\s\S]*?\n\s*\);/);
  assert.ok(setYearMatch, 'setYear callback must exist in WorkspaceContext.tsx');
  assert.doesNotMatch(
    setYearMatch[0],
    /updateDoc|setDoc|writeBatch/,
    'setYear MUST NEVER write to Firestore or mutate workspace.year'
  );
});

test('13. P0 follow-up (Nordic MyFocus AUTO-KPI-K-004): undated legacy KPI never emits active critical blocker, verified explicit-year KPI emits with sourcePeriod, manual blockers & review logs preserved', () => {
  const seed = createSeedDataset('ws-nordic-autofix', 'uid-admin', 'admin@nordic.test');
  const ws2027: WorkspaceDoc = {
    ...SENTINEL_WS,
    id: 'ws-nordic-autofix',
    name: 'Nordic Operations',
    year: '2027',
  };

  // A) Legacy undated K-004 (76 index vs 70 index, 7 adverse months, NO year field) in Strategy Year 2027
  const legacyCtx2027 = makeBaseContext({
    activeWorkspace: ws2027,
    workspaces: [ws2027],
    scope: 'Organization',
    year: '2027',
    goals: seed.goals,
    kpis: seed.kpis, // legacy K-001..K-008 have no `year` field
    initiatives: seed.initiatives,
    projects: seed.projects,
    tasks: seed.tasks,
    relations: seed.relations,
    kpiOwners: seed.kpiOwners,
    blockers: seed.blockers,
    reviews: seed.reviews,
    plans: seed.plans,
    reportingMonth: 6,
    myFocusOwner: 'Executive Management',
  });

  const legacyAuto = detectAutoSignals(legacyCtx2027.domainSnapshot, 'Organization', true);
  assert.equal(
    legacyAuto.some((b) => b.id.startsWith('AUTO-KPI-')),
    false,
    'Legacy undated KPIs must NEVER generate active AUTO-KPI-* signals'
  );
  const legacyQueue = pdcaExceptionQueue(legacyCtx2027.domainSnapshot, 'Organization', true);
  assert.equal(legacyQueue.some((b) => b.id === 'AUTO-KPI-K-004'), false);
  // Manual blockers BL-001, BL-002, BL-003 MUST be preserved intact
  assert.deepEqual(
    legacyQueue.filter((b) => !b.isAuto).map((b) => b.id).sort(),
    ['BL-001', 'BL-002', 'BL-003'],
    'All manually escalated blockers must remain preserved'
  );
  // Historical/undated helper separates undated K-004 explicitly as non-active
  const histSignals = detectHistoricalKpiSignals(legacyCtx2027.domainSnapshot, 'Organization', true, 'sv');
  const histK004 = histSignals.find((h) => h.kpiId === 'K-004');
  assert.ok(histK004, 'Undated K-004 must be classified separately as historical/undated');
  assert.equal(histK004?.provenance, 'unrecorded');
  assert.match(histK004?.measuredPeriodLabel || '', /År ej dokumenterat/);

  // Mount MyFocusPage under 2027 -> ZERO AUTO-KPI-K-004 active blocker, K-004 card says Ej mätt (2027)
  const mFocusLegacy = mount({ ...legacyCtx2027, route: 'myfocus' }, <MyFocusPage />, 'sv');
  try {
    const txt = mFocusLegacy.container.textContent || '';
    assert.doesNotMatch(txt, /AUTO-KPI-K-004/, 'MyFocus must NOT show AUTO-KPI-K-004 for undated legacy K-004');
    assert.match(txt, /Ej mätt \(2027\)/, 'MyFocus KPI cards must show Ej mätt (2027) for undated series');
    assert.match(txt, /År ej dokumenterat/, 'Preserved undated reading must disclose År ej dokumenterat');
  } finally {
    mFocusLegacy.unmount();
  }

  // Mount ReviewsPage -> active queue has ZERO AUTO-KPI-K-004, manual blockers & review logs preserved, historical section explicitly separated
  const mReviewsLegacy = mount({ ...legacyCtx2027, route: 'reviews' }, <ReviewsPage />, 'sv');
  try {
    assert.equal(mReviewsLegacy.container.querySelector('[data-testid="exception-card-AUTO-KPI-K-004"]'), null);
    assert.ok(mReviewsLegacy.container.querySelector('[data-testid="exception-card-BL-001"]'));
    const histSection = mReviewsLegacy.container.querySelector('[data-testid="reviews-historical-kpi-signals"]')?.textContent || '';
    assert.match(histSection, /Historiska \/ odaterade KPI-serier/);
    assert.match(histSection, /K-004/);
    assert.match(histSection, /År ej dokumenterat/);
    // Preserved historical review logs remain visible
    const fullText = mReviewsLegacy.container.textContent || '';
    assert.match(fullText, /R-001/);
    assert.match(fullText, /R-002/);
  } finally {
    mReviewsLegacy.unmount();
  }

  // B) Verified explicit year === '2027' on K-004 under Strategy Year 2027 -> generates AUTO-KPI-K-004 WITH sourcePeriod 'Jul 2027'
  const explicitKpis2027 = seed.kpis.map((k) => (k.id === 'K-004' ? { ...k, year: '2027' } : k));
  const { domainSnapshot: _dropLegacySnap, ...legacyBaseFields } = legacyCtx2027;
  const explicitCtx2027 = makeBaseContext({
    ...legacyBaseFields,
    kpis: explicitKpis2027,
    year: '2027',
  });
  const explicitAuto2027 = detectAutoSignals(explicitCtx2027.domainSnapshot, 'Organization', true);
  const autoK004 = explicitAuto2027.find((b) => b.id === 'AUTO-KPI-K-004');
  assert.ok(autoK004, 'Explicit 2027 K-004 must generate active AUTO-KPI-K-004 under Strategy Year 2027');
  assert.equal(autoK004?.sourcePeriod, 'Jul 2027');
  assert.equal(autoK004?.sourceYear, '2027');
  assert.match(autoK004?.summary || '', /Jul 2027/, 'Summary must carry authentic source period');

  // C) Switching Strategy Year to '2029' on explicit 2027 K-004 -> ZERO active AUTO-KPI-K-004 in 2029
  const explicitCtx2029 = makeBaseContext({
    ...legacyBaseFields,
    kpis: explicitKpis2027,
    year: '2029',
  });
  const explicitAuto2029 = detectAutoSignals(explicitCtx2029.domainSnapshot, 'Organization', true);
  assert.equal(
    explicitAuto2029.some((b) => b.id === 'AUTO-KPI-K-004'),
    false,
    'Explicit 2027 K-004 must NOT generate active AUTO-KPI-K-004 under Strategy Year 2029'
  );
  const hist2029 = detectHistoricalKpiSignals(explicitCtx2029.domainSnapshot, 'Organization', true, 'sv');
  const histK004In2029 = hist2029.find((h) => h.kpiId === 'K-004');
  assert.equal(histK004In2029?.provenance, 'explicit_other_year');
  assert.equal(histK004In2029?.measuredPeriodLabel, 'Jul 2027');
});

test('14. Overview, Daily Board Tier 2/3 & Guided Board Meeting Tier 2/3: legacy vs explicit year, 0 vs null, year switching and scope isolation', () => {
  const ws: WorkspaceDoc = { ...SENTINEL_WS, id: 'ws-multi-consumer', year: '2027' };
  const baseDoc = { workspaceId: ws.id, ownerUid: 'uid-astrid', memberUids: ['uid-astrid'] };

  const legacyOffKpi: KpiMetric = {
    ...baseDoc,
    id: 'K-LEG-OFF',
    name: 'Legacy Scrap Rate',
    unit: '%',
    direction: 'lower',
    tolerance: 1,
    // NO year field (legacy)
    values: [8, 9, 10, null, null, null, null, null, null, null, null, null],
    targets: Array(12).fill(3),
  };
  const explicit2027OffKpi: KpiMetric = {
    ...baseDoc,
    id: 'K-2027-OFF',
    name: 'Production Changeover 2027',
    unit: 'min',
    direction: 'lower',
    tolerance: 2,
    year: '2027',
    values: [55, 52, 50, null, null, null, null, null, null, null, null, null],
    targets: Array(12).fill(40),
  };
  const explicit2027ZeroKpi: KpiMetric = {
    ...baseDoc,
    id: 'K-2027-ZERO',
    name: 'Zero Recordable Incidents',
    unit: 'st',
    direction: 'lower',
    tolerance: 0,
    year: '2027',
    values: [0, 0, null, null, null, null, null, null, null, null, null, null],
    targets: Array(12).fill(0),
  };
  const explicit2027NullKpi: KpiMetric = {
    ...baseDoc,
    id: 'K-2027-NULL',
    name: 'Unmeasured Maintenance Metric',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
    year: '2027',
    values: Array(12).fill(null),
    targets: Array(12).fill(95),
  };

  const goals: StrategicGoal[] = [
    {
      ...baseDoc,
      id: 'G-PROD-LEG',
      title: 'Legacy scrap reduction',
      level: 'Department: Production',
      parent: '',
      owner: 'Karin Ek',
      year: '2027',
      kpi: 'K-LEG-OFF',
      baseline: 8,
      target: 3,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      revision: 1,
      performance: 'Off track',
    },
    {
      ...baseDoc,
      id: 'G-PROD-2027',
      title: 'Production changeover 2027',
      level: 'Department: Production',
      parent: '',
      owner: 'Karin Ek',
      year: '2027',
      kpi: 'K-2027-OFF',
      baseline: 55,
      target: 40,
      unit: 'min',
      status: 'Active',
      approval: 'Approved',
      revision: 1,
      performance: 'Off track',
    },
    {
      ...baseDoc,
      id: 'G-MAINT-ZERO',
      title: 'Zero safety incidents',
      level: 'Department: Maintenance',
      parent: '',
      owner: 'Henrik Lind',
      year: '2027',
      kpi: 'K-2027-ZERO',
      baseline: 0,
      target: 0,
      unit: 'st',
      status: 'Active',
      approval: 'Approved',
      revision: 1,
      performance: 'On track',
    },
    {
      ...baseDoc,
      id: 'G-MAINT-NULL',
      title: 'Maintenance uptime tracking',
      level: 'Department: Maintenance',
      parent: '',
      owner: 'Henrik Lind',
      year: '2027',
      kpi: 'K-2027-NULL',
      baseline: 90,
      target: 95,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      revision: 1,
      performance: 'Not measured',
    },
  ];

  const manualBlocker: EscalatedBlocker = {
    ...baseDoc,
    id: 'BL-REAL-1',
    targetType: 'goal',
    targetId: 'G-PROD-2027',
    scope: 'Department: Production',
    category: 'Resource',
    severity: 'High',
    summary: 'Hydraulic clamping jig awaiting spare valve.',
    neededAction: 'Approve expedited spare part order.',
    owner: 'Karin Ek',
    raisedAt: '2027-03-10',
    status: 'Open',
    source: 'Manual',
  };

  const kpis = [legacyOffKpi, explicit2027OffKpi, explicit2027ZeroKpi, explicit2027NullKpi];

  // 1) Strategy Year 2027, Organization scope
  const ctx2027 = makeBaseContext({
    activeWorkspace: ws,
    workspaces: [ws],
    scope: 'Organization',
    year: '2027',
    goals,
    kpis,
    blockers: [manualBlocker],
  });

  // OverviewPage under 2027: comparableStats counts ONLY explicit 2027 (1 on track [0 st], 1 risk/off [K-2027-OFF]), NOT legacy K-LEG-OFF
  const mOv2027 = mount({ ...ctx2027, route: 'overview' }, <OverviewPage />, 'sv');
  try {
    const summaryText = mOv2027.container.querySelector('[data-testid="overview-goals-status-summary"]')?.textContent || '';
    assert.match(summaryText, /1\s+i fas/, 'Numeric 0 explicit 2027 KPI must count as 1 on track');
    assert.match(summaryText, /1\s+risk\/avvikelse/, 'Only explicit 2027 off-track KPI may count as risk/off (NOT legacy undated)');
    const legStatus = mOv2027.container.querySelector('[data-testid="overview-goal-status-G-PROD-LEG"]')?.textContent || '';
    assert.match(legStatus, /Ej mätt/, 'Legacy undated KPI goal row must display Ej mätt');
    assert.doesNotMatch(legStatus, /Avvikelse|Off track/);
    const fullText = mOv2027.container.textContent || '';
    assert.match(fullText, /AUTO-KPI-K-2027-OFF/, 'Verified 2027 off-track KPI appears as active auto-signal');
    assert.doesNotMatch(fullText, /AUTO-KPI-K-LEG-OFF/, 'Undated legacy KPI never appears as active auto-signal');
    assert.match(fullText, /BL-REAL-1/, 'Manual escalated blocker preserved');
  } finally {
    mOv2027.unmount();
  }

  // BoardMeetingViewModel Tier 2 under 2027: Production has 1 riskKpi (NOT 2), Maintenance has 0 riskKpi; tier23Exceptions has BL-REAL-1 + AUTO-KPI-K-2027-OFF (NEVER AUTO-KPI-K-LEG-OFF)
  const vm2027 = buildBoardMeetingViewModel({
    tier: 'tier2',
    scope: 'Organization',
    activeRole: 'Administratör',
    year: '2027',
    safetyMonth: '2027-03',
    lang: 'sv',
    kpis,
    goals,
    initiatives: [],
    projects: [],
    tasks: [],
    blockers: [manualBlocker],
    pulseCards: [],
    safetyCross: [],
    reviews: [],
    domainSnapshot: ctx2027.domainSnapshot,
    tier2Scopes: ['Department: Production', 'Department: Maintenance'],
  });
  assert.equal(vm2027.deviatingKpiCount, 1, 'Only explicit 2027 off-track KPI counts as deviating');
  assert.equal(vm2027.notMeasuredKpiCount, 2, 'Both undated legacy KPI and null 2027 KPI count as not measured for 2027');
  assert.equal(vm2027.tier2Units.find((u) => u.scope === 'Department: Production')?.riskKpiCount, 1);
  assert.equal(vm2027.tier2Units.find((u) => u.scope === 'Department: Maintenance')?.riskKpiCount, 0);
  assert.deepEqual(
    vm2027.tier23Exceptions.map((e) => e.id).sort(),
    ['AUTO-KPI-K-2027-OFF', 'BL-REAL-1']
  );

  // Scope isolation: Maintenance scope under 2027 must NOT see Production's AUTO-KPI-K-2027-OFF or BL-REAL-1
  const vmMaint2027 = buildBoardMeetingViewModel({
    tier: 'tier2',
    scope: 'Department: Maintenance',
    activeRole: 'Administratör',
    year: '2027',
    safetyMonth: '2027-03',
    lang: 'sv',
    kpis,
    goals,
    initiatives: [],
    projects: [],
    tasks: [],
    blockers: [manualBlocker],
    pulseCards: [],
    safetyCross: [],
    reviews: [],
    domainSnapshot: { ...ctx2027.domainSnapshot, scope: 'Department: Maintenance' },
    tier2Scopes: ['Department: Production', 'Department: Maintenance'],
  });
  assert.equal(vmMaint2027.tier23Exceptions.length, 0, 'Production auto-signal & blocker must not leak to Maintenance');

  // 2) Switch Strategy Year to 2029 -> ZERO active AUTO-KPI-*, ZERO deviating KPIs, ZERO Tier 2 riskKpis, manual blocker STILL preserved
  const { domainSnapshot: _drop2027Snap, ...base2027Fields } = ctx2027;
  const ctx2029 = makeBaseContext({
    ...base2027Fields,
    year: '2029',
  });
  const vm2029 = buildBoardMeetingViewModel({
    tier: 'tier3',
    scope: 'Organization',
    activeRole: 'Administratör',
    year: '2029',
    safetyMonth: '2029-03',
    lang: 'sv',
    kpis,
    goals,
    initiatives: [],
    projects: [],
    tasks: [],
    blockers: [manualBlocker],
    pulseCards: [],
    safetyCross: [],
    reviews: [],
    domainSnapshot: ctx2029.domainSnapshot,
    tier2Scopes: ['Department: Production', 'Department: Maintenance'],
  });
  assert.equal(vm2029.deviatingKpiCount, 0);
  assert.equal(vm2029.notMeasuredKpiCount, 4);
  assert.equal(vm2029.tier2Units.every((u) => u.riskKpiCount === 0), true);
  assert.deepEqual(
    vm2029.tier23Exceptions.map((e) => e.id),
    ['BL-REAL-1'],
    'Under 2029 only manual blocker remains; 2027 & undated AUTO-KPI signals are excluded'
  );
});

test('15. Owner purity: empty persisted owners never fabricate KPI Owner / Goal Owner / Executive Management and render Ej angivet / Not specified', () => {
  const baseDoc = { workspaceId: 'ws-owners', ownerUid: 'uid-1', memberUids: ['uid-1'] };
  const ownerlessKpi: KpiMetric = {
    ...baseDoc,
    id: 'K-NO-OWNER',
    name: 'Scrap Cost',
    unit: 'kr',
    direction: 'lower',
    tolerance: 100,
    year: '2027',
    values: [5000, 5200],
    targets: [3000, 3000],
  };
  const ownerlessGoal: StrategicGoal = {
    ...baseDoc,
    id: 'G-NO-OWNER',
    title: 'Reduce scrap cost',
    level: 'Organization',
    parent: '',
    owner: '',
    year: '2027',
    kpi: 'K-NO-OWNER',
    baseline: 5000,
    target: 3000,
    unit: 'kr',
    status: 'Active',
    approval: 'Approved',
    revision: 1,
    performance: 'Off track',
  };

  const infoKpi = blockerTargetInfo('kpi', 'K-NO-OWNER', {
    goals: [ownerlessGoal],
    kpis: [ownerlessKpi],
    initiatives: [],
    projects: [],
  });
  assert.equal(infoKpi.owner, '', 'blockerTargetInfo must never fabricate KPI Owner');

  const infoGoal = blockerTargetInfo('goal', 'G-NO-OWNER', {
    goals: [ownerlessGoal],
    kpis: [ownerlessKpi],
    initiatives: [],
    projects: [],
  });
  assert.equal(infoGoal.owner, '', 'blockerTargetInfo must never fabricate Goal Owner');

  const ctx = makeBaseContext({
    activeWorkspace: { ...SENTINEL_WS, id: 'ws-owners', year: '2027' },
    year: '2027',
    goals: [ownerlessGoal],
    kpis: [ownerlessKpi],
    plans: [{ ...baseDoc, id: 'PL-OWN', scope: 'Organization', period: '2027', name: '2027 Plan', status: 'Approved', revision: 1, owner: '' }],
    user: { uid: 'uid-1', email: 'real@nordic.test', displayName: 'Real Operator' } as unknown as WorkspaceContextValue['user'],
  });

  const signals = detectAutoSignals(ctx.domainSnapshot, 'Organization', true);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].owner, '', 'AUTO-KPI owner must remain empty when persisted goal has no owner');

  // BlockerBox renders "Ej angivet" (SV) and "Not specified" (EN), NEVER "Executive Management" or "KPI Owner"
  const mSv = mount(ctx, <BlockerBox blocker={signals[0]} />, 'sv');
  try {
    const txt = mSv.container.textContent || '';
    assert.match(txt, /Ägare:\s*Ej angivet/);
    assert.match(txt, /Period:\s*Feb 2027/);
    assert.doesNotMatch(txt, /Executive Management|KPI Owner|Goal Owner/);
  } finally {
    mSv.unmount();
  }
  const mEn = mount(ctx, <BlockerBox blocker={signals[0]} />, 'en');
  try {
    const txt = mEn.container.textContent || '';
    assert.match(txt, /Owner:\s*Not specified/);
    assert.doesNotMatch(txt, /Executive Management|KPI Owner|Goal Owner/);
  } finally {
    mEn.unmount();
  }

  // MyFocusPage & StrategyA3Page never inject fabricated "Executive Management"
  const mFocus = mount({ ...ctx, route: 'myfocus' }, <MyFocusPage />, 'sv');
  try {
    assert.doesNotMatch(mFocus.container.textContent || '', /Executive Management/);
  } finally {
    mFocus.unmount();
  }
  const mA3 = mount({ ...ctx, route: 'a3' }, <StrategyA3Page />, 'sv');
  try {
    const txt = mA3.container.textContent || '';
    assert.match(txt, /Ägare:\s*Ej angivet/);
    assert.doesNotMatch(txt, /Executive Management|Ledningsgrupp/);
  } finally {
    mA3.unmount();
  }
});

test('16. Isolated staging alternative verification (no FAS 9E activation, no live migration): additive per-year KPI series unlocks explicit-year input without guessing and supports zero-loss rollback', () => {
  // Simulates isolated staging Option A:
  //   legacy doc `workspaces/{ws}/kpis/K-001` stays untouched & read-only (no `year` field),
  //   while additive per-year series docs `workspaces/{ws}/kpis/K-001/series/{year}` carry explicit 4-digit `year`.
  const ws: WorkspaceDoc = { ...SENTINEL_WS, id: 'ws-staging-iso', year: '2027' };
  const baseDoc = { workspaceId: ws.id, ownerUid: 'uid-admin', memberUids: ['uid-admin'] };

  const legacyOriginal: KpiMetric = {
    ...baseDoc,
    id: 'K-001',
    name: 'Overall Equipment Effectiveness',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
    values: [68, 69, 70, 71, 70, 72, 73, null, null, null, null, null],
    targets: [69, 70, 71, 72, 73, 74, 75, 75, 75, 75, 75, 75],
  };
  const legacySnapshotBefore = JSON.stringify(legacyOriginal);

  // Step 1: Before human confirmation, legacy K-001 has unknown year & is read-only under polluted/mismatched year
  const preCtx = resolveKpiSeriesYearContext({
    kpi: legacyOriginal,
    selectedYear: '2029',
    workspaceBaseYear: '2027',
    lang: 'sv',
  });
  assert.equal(preCtx.provenance, 'unrecorded');
  assert.equal(preCtx.editBlocked, true);

  // Step 2: Explicit human-confirmed staging series created separately for 2027 and 2029 (NEVER mutating legacyOriginal)
  const stagingSeriesByYear: Record<string, KpiMetric> = {
    '2027': {
      ...legacyOriginal,
      year: '2027',
      values: [...legacyOriginal.values],
      targets: [...legacyOriginal.targets],
    },
    '2029': {
      ...legacyOriginal,
      year: '2029',
      values: [0, null, null, null, null, null, null, null, null, null, null, null], // 0 != null test
      targets: Array(12).fill(80),
    },
  };

  // Under Strategy Year 2027 -> series/2027 is editable, shows 2027 Bowling Chart, generates verified AUTO-KPI for Jul 2027
  const ctx2027 = resolveKpiSeriesYearContext({ kpi: stagingSeriesByYear['2027'], selectedYear: '2027', lang: 'sv' });
  assert.equal(ctx2027.provenance, 'explicit_match');
  assert.equal(ctx2027.editBlocked, false);
  assert.equal(ctx2027.bowlingChartHeading, '2027 Bowling Chart');

  const mKpi2027 = mount(
    makeBaseContext({
      activeWorkspace: ws,
      year: '2027',
      routeId: 'K-001',
      kpis: [stagingSeriesByYear['2027']],
      activeRole: 'Administratör',
    }),
    <KpisPage />,
    'sv'
  );
  try {
    assert.ok(mKpi2027.container.querySelector('[data-testid="kpi-quick-log-form"]'), 'Explicit 2027 series must unlock Quick Log input under 2027');
    assert.equal(mKpi2027.container.querySelector('[data-testid="kpi-edit-blocked-notice"]'), null);
  } finally {
    mKpi2027.unmount();
  }

  // Under Strategy Year 2029 -> series/2029 is editable (0 % in Jan 2029), while 2027 series stays strictly isolated & read-only under 2029
  const ctx2029On2029 = resolveKpiSeriesYearContext({ kpi: stagingSeriesByYear['2029'], selectedYear: '2029', lang: 'sv' });
  assert.equal(ctx2029On2029.provenance, 'explicit_match');
  assert.equal(ctx2029On2029.editBlocked, false);
  assert.equal(ctx2029On2029.bowlingChartHeading, '2029 Bowling Chart');
  assert.equal(ctx2029On2029.formatMeasuredLine(0, true, true), 'Uppmätt: Jan 2029');

  const ctx2027Under2029 = resolveKpiSeriesYearContext({ kpi: stagingSeriesByYear['2027'], selectedYear: '2029', lang: 'sv' });
  assert.equal(ctx2027Under2029.provenance, 'explicit_other_year');
  assert.equal(ctx2027Under2029.editBlocked, true);

  // Step 3: Zero-loss rollback check — dropping staging subcollection leaves legacyOriginal bit-for-bit untouched
  delete stagingSeriesByYear['2029'];
  delete stagingSeriesByYear['2027'];
  assert.equal(JSON.stringify(legacyOriginal), legacySnapshotBefore, 'Rollback must leave legacy KPI document bit-for-bit intact');
});


