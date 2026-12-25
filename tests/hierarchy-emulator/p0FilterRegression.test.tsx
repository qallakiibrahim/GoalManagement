// P0 Filter Regression Tests:
// 1. Year filter actually filters active goals (annual exact year, multi-year inclusive range),
//    initiatives, and KPI views across 2026 / 2027 / 2029 / 2035 — keeping out-of-year records
//    accessible in History sections instead of deleting or mixing them.
// 2. ScopeBar navigation is strictly separated from fail-closed KPI write permissions:
//    full saved orgUnits hierarchy (incl. sites, duplicate-named departments by stable ID, teams)
//    AND legacy scopes without unitIds appear for authorized leadership, while limited roles
//    and revoked principals remain strictly fail-closed with zero name-matching privilege escalation.
// 3. Real React views tested against Nordic Operations-like legacy data without stable IDs.

import './setupJsdom.mjs';

import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Firestore } from 'firebase/firestore';

import { LanguageProvider } from '../../src/context/LanguageContext';
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '../../src/context/WorkspaceDataContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import {
  IsolatedKpiAnnualSeriesStore,
  createMemorySeriesStorage,
} from '../../src/domain/kpiAnnualSeries';
import {
  buildIsolatedKpiSeriesContext,
  createSyntheticKpiSeriesFixture,
} from '../../src/domain/kpiAnnualSeriesSandboxAdapter';
import {
  buildWorkspaceKpiSeriesCapability,
  type WorkspaceKpiSeriesBackend,
} from '../../src/domain/kpiSeriesWorkspaceBridge';
import { FirestoreKpiMonthlyStorageAdapter } from '../../src/domain/kpiMonthlyStorageFirestoreAdapter';
import { xm3Data } from '../../src/domain/syncEngine';
import type { OrgUnit } from '../../src/domain/orgHierarchy';
import type { Initiative, KpiMetric, SafeQmsRole, StrategicGoal, WorkspaceDoc } from '../../src/types/safeqms';
import { ScopeBar } from '../../src/components/ui/ScopeBar';
import { OverviewPage } from '../../src/components/pages/OverviewPage';
import { CascadePage } from '../../src/components/pages/StrategyPages';
import { ProjectsListPage } from '../../src/components/pages/ExecutionPages';
import { GoalsKpisHubPage } from '../../src/components/pages/GoalsKpisHubPage';
import { DailyBoardPage } from '../../src/components/pages/DailyBoardPage';

function mountApp(ctx: WorkspaceContextValue, element: React.ReactNode, lang: 'sv' | 'en' = 'sv') {
  window.localStorage.setItem('safeqms_lang', lang);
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

function makeYearFilterDataset() {
  const wsId = 'ws-p0-filter';
  const base = { workspaceId: wsId, ownerUid: 'uid-admin', memberUids: ['uid-admin'] };
  const goals: StrategicGoal[] = [
    {
      ...base,
      id: 'G-2026',
      title: 'Annual Efficiency 2026',
      level: 'Organization',
      parent: '',
      owner: 'VD',
      year: '2026',
      kpi: 'K-2026',
      baseline: 70,
      target: 75,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      revision: 1,
      performance: 'On track',
      horizon: 'annual',
    },
    {
      ...base,
      id: 'G-2027',
      title: 'Annual Quality 2027',
      level: 'Department: Quality',
      parent: 'G-STRAT-2729',
      owner: 'QM',
      year: '2027',
      kpi: 'K-2027',
      baseline: 92,
      target: 96,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      revision: 1,
      performance: 'At risk',
      horizon: 'annual',
    },
    {
      ...base,
      id: 'G-STRAT-2729',
      title: 'Multi-Year Zero Harm 2027-2029',
      level: 'Organization',
      parent: '',
      owner: 'VD',
      year: '2027',
      endYear: '2029',
      kpi: 'K-2729',
      baseline: 5,
      target: 0,
      unit: 'incidents',
      status: 'Active',
      approval: 'Approved',
      revision: 1,
      performance: 'On track',
      horizon: 'strategic',
    },
    {
      ...base,
      id: 'G-2029',
      title: 'Annual Scrap 2029',
      level: 'Department: Production',
      parent: 'G-STRAT-2729',
      owner: 'PM',
      year: '2029',
      kpi: 'K-2029',
      baseline: 4,
      target: 2,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      revision: 1,
      performance: 'On track',
      horizon: 'annual',
    },
    {
      ...base,
      id: 'G-2035',
      title: 'Climate Neutrality 2035',
      level: 'Organization',
      parent: '',
      owner: 'VD',
      year: '2035',
      endYear: '2035',
      kpi: 'K-2035',
      baseline: 100,
      target: 0,
      unit: 'tCO2',
      status: 'Active',
      approval: 'Draft',
      revision: 1,
      performance: 'Not measured',
      horizon: 'strategic',
    },
  ];

  const makeKpi = (id: string, name: string, yr: string, unit: string, actual: number | null): KpiMetric => ({
    ...base,
    id,
    name,
    unit,
    direction: 'higher',
    tolerance: 2,
    year: yr,
    values: [actual, ...Array(11).fill(null)],
    targets: Array(12).fill(10),
  });

  const kpis: KpiMetric[] = [
    makeKpi('K-2026', 'Efficiency Metric 2026', '2026', '%', 74),
    makeKpi('K-2027', 'Quality Metric 2027', '2027', '%', 94),
    makeKpi('K-2729', 'Safety Index 2027-2029', '2027', 'incidents', 1),
    makeKpi('K-2029', 'Scrap Metric 2029', '2029', '%', 2.5),
    makeKpi('K-2035', 'Carbon Metric 2035', '2035', 'tCO2', null),
  ];

  const initiatives: Initiative[] = [
    { ...base, id: 'I-2026', title: 'SMED Wave 2026', owner: 'PM', goal: 'G-2026', status: 'On track', progress: 80, sqdc: { S: 0, Q: 1, D: 2, C: 1 }, isBottleneck: false },
    { ...base, id: 'I-2027', title: 'SPC Rollout 2027', owner: 'QM', goal: 'G-2027', status: 'Planned', progress: 10, sqdc: { S: 0, Q: 2, D: 0, C: 1 }, isBottleneck: false },
    { ...base, id: 'I-2729', title: 'Safety Culture 2027-2029', owner: 'EHS', goal: 'G-STRAT-2729', status: 'On track', progress: 30, sqdc: { S: 2, Q: 0, D: 0, C: 0 }, isBottleneck: false },
    { ...base, id: 'I-2029', title: 'Scrap Vision 2029', owner: 'PM', goal: 'G-2029', status: 'Planned', progress: 0, sqdc: { S: 0, Q: 2, D: 0, C: 2 }, isBottleneck: false },
    { ...base, id: 'I-2035', title: 'Zero Carbon Energy 2035', owner: 'VD', goal: 'G-2035', status: 'Planned', progress: 0, sqdc: { S: 1, Q: 0, D: 0, C: 2 }, isBottleneck: false },
  ];

  return { wsId, goals, kpis, initiatives };
}

function buildContext(params: {
  year: string;
  scope?: string;
  role?: SafeQmsRole;
  goals: StrategicGoal[];
  kpis: KpiMetric[];
  initiatives?: Initiative[];
  workspace?: WorkspaceDoc;
  hierarchyUnits?: OrgUnit[];
  kpiAnnualSeries?: WorkspaceContextValue['kpiAnnualSeries'];
}): WorkspaceContextValue {
  const fixture = createSyntheticKpiSeriesFixture();
  const member = fixture.members.find((m) => m.uid === 'uid-synth-admin') || fixture.members[0];
  const store = new IsolatedKpiAnnualSeriesStore({
    flagEnabled: false,
    storage: createMemorySeriesStorage(),
    workspaceId: fixture.workspace.id,
  });
  const baseCtx = buildIsolatedKpiSeriesContext({
    fixture,
    store,
    auth: { uid: member.uid, emailVerified: true, member },
    year: params.year,
    scope: params.scope ?? 'Organization',
    safetyMonth: `${params.year}-01`,
    onYearChange: () => {},
    onScopeChange: () => {},
    onNavigate: () => {},
    onToast: () => {},
    showModalImpl: async () => null,
    onMutated: () => {},
  });
  const ws = params.workspace ?? (baseCtx.activeWorkspace ? { ...baseCtx.activeWorkspace, year: '2026' } : baseCtx.activeWorkspace);
  const role = params.role ?? 'Administratör';
  const scope = params.scope ?? 'Organization';
  const initiatives = params.initiatives ?? [];
  return {
    ...baseCtx,
    activeRole: role,
    activeWorkspace: ws,
    year: params.year,
    scope,
    goals: params.goals,
    kpis: params.kpis,
    initiatives,
    plans: [],
    projects: [],
    tasks: [],
    pulseCards: [],
    blockers: [],
    reviews: [],
    catchballs: [],
    approvals: [],
    relations: [],
    hierarchyData: params.hierarchyUnits
      ? ({
          units: params.hierarchyUnits,
          kpiDefinitions: [],
          kpiSeries: [],
          allGoals: params.goals,
          directGoals: params.goals,
        } as unknown as WorkspaceContextValue['hierarchyData'])
      : undefined,
    kpiAnnualSeries: params.kpiAnnualSeries,
    domainSnapshot: {
      ...baseCtx.domainSnapshot,
      year: params.year,
      scope,
      activeRole: role,
      goals: params.goals,
      kpis: params.kpis,
      initiatives,
      relations: [],
    },
  };
}

test('P0-FILT-01: Year filter separates active goals, initiatives, and KPIs across 2026, 2027, 2029, and 2035 while preserving History', () => {
  const { goals, kpis, initiatives } = makeYearFilterDataset();

  const expectedActiveGoals: Record<string, string[]> = {
    '2026': ['G-2026'],
    '2027': ['G-2027', 'G-STRAT-2729'],
    '2029': ['G-STRAT-2729', 'G-2029'],
    '2035': ['G-2035'],
  };
  const expectedActiveInits: Record<string, string[]> = {
    '2026': ['I-2026'],
    '2027': ['I-2027', 'I-2729'],
    '2029': ['I-2729', 'I-2029'],
    '2035': ['I-2035'],
  };

  for (const yr of ['2026', '2027', '2029', '2035']) {
    const ctx = buildContext({ year: yr, goals, kpis, initiatives });

    // 1. OverviewPage: active goal rows match ONLY selected year; others live in History disclosure
    const ov = mountApp(ctx, <OverviewPage />);
    try {
      const activeIds = Array.from(ov.container.querySelectorAll('[data-testid^="overview-goal-row-"]')).map((el) =>
        el.getAttribute('data-testid')!.replace('overview-goal-row-', '')
      );
      assert.deepEqual(activeIds.sort(), [...expectedActiveGoals[yr]].sort(), `OverviewPage active goals for ${yr}`);

      const historyText = ov.container.querySelector('[data-testid="overview-history-goals"]')?.textContent || '';
      for (const g of goals) {
        if (!expectedActiveGoals[yr].includes(g.id)) {
          assert.ok(historyText.includes(g.id), `History on OverviewPage(${yr}) must retain ${g.id}`);
        }
      }
    } finally {
      ov.unmount();
    }

    // 2. CascadePage: active tree/table excludes out-of-year goals; History retains them
    const cas = mountApp(ctx, <CascadePage />);
    try {
      const clone = cas.container.cloneNode(true) as HTMLElement;
      const hist = clone.querySelector('[data-testid="cascade-history-goals"]');
      const histTxt = hist?.textContent || '';
      hist?.remove();
      const activeTxt = clone.textContent || '';
      for (const g of goals) {
        if (expectedActiveGoals[yr].includes(g.id)) {
          assert.ok(activeTxt.includes(g.id), `CascadePage(${yr}) must include active goal ${g.id}`);
        } else {
          assert.ok(!activeTxt.includes(g.id), `CascadePage(${yr}) must NOT mix out-of-year goal ${g.id} in active view`);
          assert.ok(histTxt.includes(g.id), `CascadePage(${yr}) History must retain ${g.id}`);
        }
      }
    } finally {
      cas.unmount();
    }

    // 3. ProjectsListPage (Initiatives): only active-year initiatives appear in active table
    const initView = mountApp(ctx, <ProjectsListPage />);
    try {
      const clone = initView.container.cloneNode(true) as HTMLElement;
      const hist = clone.querySelector('[data-testid="initiatives-history"]');
      const histTxt = hist?.textContent || '';
      hist?.remove();
      const activeTxt = clone.textContent || '';
      for (const i of initiatives) {
        if (expectedActiveInits[yr].includes(i.id)) {
          assert.ok(activeTxt.includes(i.id), `Initiatives(${yr}) must show active ${i.id}`);
        } else {
          assert.ok(!activeTxt.includes(i.id), `Initiatives(${yr}) must NOT mix out-of-year ${i.id}`);
          assert.ok(histTxt.includes(i.id), `Initiatives(${yr}) History must retain ${i.id}`);
        }
      }
    } finally {
      initView.unmount();
    }

    // 4. GoalsKpisHubPage (Quick Entry): active goal count & KPI table match selected year; history is read-only
    const hub = mountApp(ctx, <GoalsKpisHubPage />);
    try {
      assert.ok(
        (hub.container.textContent || '').includes(`Mål (${expectedActiveGoals[yr].length})`),
        `Goals tab badge for ${yr} must show active goal count ${expectedActiveGoals[yr].length}`
      );
      const histCard = hub.container.querySelector('[data-testid="quick-entry-history-kpis"]');
      assert.ok(histCard, `Quick Entry(${yr}) should render read-only History KPIs`);
      assert.equal(histCard.querySelector('form'), null, 'History KPI rows must never render inline edit forms');
    } finally {
      hub.unmount();
    }

    // 5. xm3Data (X-Matrix): active goals and initiatives differ strictly across years
    const xm = xm3Data(ctx.domainSnapshot);
    const xmGoalIds = [...xm.org, ...xm.annual].map((g) => g.id).sort();
    assert.deepEqual(xmGoalIds, [...expectedActiveGoals[yr]].sort(), `X-Matrix goals for ${yr}`);
    assert.deepEqual(xm.initiatives.map((i) => i.id).sort(), [...expectedActiveInits[yr]].sort(), `X-Matrix initiatives for ${yr}`);
  }
});

test('P0-FILT-02: ScopeBar restores full orgUnits hierarchy (sites, duplicate depts by stable ID, teams) for leadership while keeping KPI write permissions fail-closed', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const orgUnits: OrgUnit[] = [
    { id: 'org-root', kind: 'organization', name: 'Nordic Group', parentId: null },
    { id: 'site-uppsala', kind: 'site', name: 'Uppsala', parentId: 'org-root' },
    { id: 'site-falkenberg', kind: 'site', name: 'Falkenberg', parentId: 'org-root' },
    { id: 'dept-upp-prod', kind: 'department', name: 'Production', parentId: 'site-uppsala' },
    { id: 'dept-falk-prod', kind: 'department', name: 'Production', parentId: 'site-falkenberg' },
    { id: 'team-upp-a', kind: 'team' as OrgUnit['kind'], name: 'Team Line A', parentId: 'dept-upp-prod' },
  ];

  // Legacy-like KPI missing ownerUnitId — leadership can STILL navigate the full orgUnits tree,
  // while KPI write check stays strictly fail-closed in read-only rollback!
  const unownedKpi: KpiMetric = {
    id: 'K-NO-OWNER-UNIT',
    workspaceId: fixture.workspace.id,
    ownerUid: 'uid-synth-admin',
    memberUids: fixture.workspace.memberUids,
    name: 'Ambiguous Org KPI',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
    year: '2026',
    values: [75, ...Array(11).fill(null)],
    targets: Array(12).fill(80),
  };

  const adapter = new FirestoreKpiMonthlyStorageAdapter({
    db: {} as Firestore,
    projectId: 'demo-safeqms-kpi-series',
    workspaceId: fixture.workspace.id,
    emulatorConnected: true,
    flagEnabled: false, // write flag OFF
  });
  const backend: WorkspaceKpiSeriesBackend = {
    mode: 'monthly',
    adapter,
    label: 'Read-only rollback',
  };

  const adminAuth = {
    uid: 'uid-synth-admin',
    emailVerified: true,
    member: fixture.members.find((m) => m.uid === 'uid-synth-admin') || null,
  };
  const adminCap = buildWorkspaceKpiSeriesCapability({
    backend,
    auth: adminAuth,
    workspace: fixture.workspace,
    members: fixture.members,
    goals: [],
    kpis: [unownedKpi],
    seriesDocs: [],
    onReload: () => {},
    onToast: () => {},
  });

  // Leadership sees FULL saved orgUnits hierarchy (stable IDs + parent disambiguation + team)
  const adminCtx = buildContext({
    year: '2026',
    role: 'Administratör',
    workspace: fixture.workspace,
    goals: [],
    kpis: [unownedKpi],
    hierarchyUnits: orgUnits,
    kpiAnnualSeries: adminCap,
  });
  const adminView = mountApp(adminCtx, <ScopeBar />);
  try {
    const sel = adminView.container.querySelector('select[aria-label="Organisationsnivå"]') as HTMLSelectElement;
    const opts = Array.from(sel.options).map((o) => ({ value: o.value, label: o.textContent || '' }));
    assert.ok(opts.some((o) => o.value === 'Organization'));
    assert.ok(opts.some((o) => o.value === 'unit:site-uppsala' && /Uppsala/.test(o.label)));
    assert.ok(opts.some((o) => o.value === 'unit:site-falkenberg' && /Falkenberg/.test(o.label)));
    assert.ok(opts.some((o) => o.value === 'unit:dept-upp-prod' && /Uppsala.*Production/.test(o.label)));
    assert.ok(opts.some((o) => o.value === 'unit:dept-falk-prod' && /Falkenberg.*Production/.test(o.label)));
    assert.ok(opts.some((o) => o.value === 'unit:team-upp-a' && /Team Line A/.test(o.label)));
    // KPI write remains strictly fail-closed!
    assert.equal(adminCap?.canWriteKpi('K-NO-OWNER-UNIT').allowed, false);
  } finally {
    adminView.unmount();
  }

  // Limited role (Department director) remains strictly restricted to granted unit ID only
  const dirAuth = {
    uid: 'uid-synth-prod-dir',
    emailVerified: true,
    member: fixture.members.find((m) => m.uid === 'uid-synth-prod-dir') || null,
  };
  const dirCap = buildWorkspaceKpiSeriesCapability({
    backend,
    auth: dirAuth,
    workspace: fixture.workspace,
    members: fixture.members,
    goals: fixture.goals,
    kpis: fixture.legacyKpis,
    seriesDocs: [],
    onReload: () => {},
    onToast: () => {},
  });
  const dirCtx = buildContext({
    year: '2026',
    role: 'Department director',
    scope: 'unit:unit-site-alpha-prod',
    workspace: fixture.workspace,
    goals: fixture.goals,
    kpis: fixture.legacyKpis,
    hierarchyUnits: orgUnits,
    kpiAnnualSeries: dirCap,
  });
  const dirView = mountApp(dirCtx, <ScopeBar />);
  try {
    const sel = dirView.container.querySelector('select[aria-label="Organisationsnivå"]') as HTMLSelectElement;
    const vals = Array.from(sel.options).map((o) => o.value);
    assert.ok(!vals.includes('Organization'), 'Limited role must not see Organization in unit-ID mode');
    assert.ok(!vals.includes('unit:site-falkenberg'), 'Limited role must not see foreign sites');
    assert.ok(!vals.includes('unit:dept-falk-prod'), 'No name-matching privilege escalation allowed');
  } finally {
    dirView.unmount();
  }

  // Revoked principal fails closed (zero navigation options)
  const revokedCtx = buildContext({
    year: '2026',
    role: 'Administratör',
    workspace: fixture.workspace,
    goals: [],
    kpis: [unownedKpi],
    hierarchyUnits: orgUnits,
    kpiAnnualSeries: adminCap ? { ...adminCap, accessDeniedReason: 'Membership revoked' } : undefined,
  });
  const revokedView = mountApp(revokedCtx, <ScopeBar />);
  try {
    const sel = revokedView.container.querySelector('select[aria-label="Organisationsnivå"]') as HTMLSelectElement;
    assert.equal(sel.options.length, 0, 'Revoked principal must get zero scope options');
  } finally {
    revokedView.unmount();
  }
});

test('P0-FILT-03: Nordic Operations-like legacy data without stable IDs remains fully navigable for leadership while KPI writes fail closed', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const wsId = fixture.workspace.id;
  const base = { workspaceId: wsId, ownerUid: 'uid-synth-admin', memberUids: fixture.workspace.memberUids };

  // Legacy goals with NO unitId, and KPIs with NO ownerUnitId / NO isSharedAcrossScopes
  const legacyGoals: StrategicGoal[] = [
    { ...base, id: 'G-LEG-ORG', title: 'Nordic Growth', level: 'Organization', parent: '', owner: 'VD', year: '2026', kpi: 'K-LEG-1', baseline: 10, target: 15, unit: '%', status: 'Active', approval: 'Approved', revision: 1, performance: 'On track' },
    { ...base, id: 'G-LEG-UPP', title: 'Uppsala Safety', level: 'Site: Uppsala', parent: 'G-LEG-ORG', owner: 'Site Mgr', year: '2026', kpi: 'K-LEG-1', baseline: 2, target: 0, unit: 'inc', status: 'Active', approval: 'Approved', revision: 1, performance: 'At risk' },
    { ...base, id: 'G-LEG-FALK', title: 'Falkenberg Delivery', level: 'Site: Falkenberg', parent: 'G-LEG-ORG', owner: 'Site Mgr', year: '2026', kpi: 'K-LEG-2', baseline: 90, target: 98, unit: '%', status: 'Active', approval: 'Approved', revision: 1, performance: 'On track' },
    { ...base, id: 'G-LEG-PROD', title: 'Production OEE', level: 'Department: Production', parent: 'G-LEG-UPP', owner: 'Prod Mgr', year: '2026', kpi: 'K-LEG-1', baseline: 65, target: 75, unit: '%', status: 'Active', approval: 'Approved', revision: 1, performance: 'On track' },
    { ...base, id: 'G-LEG-TEAM', title: 'Line 1 Changeover', level: 'Team: Line 1', parent: 'G-LEG-PROD', owner: 'Lead', year: '2026', kpi: 'K-LEG-1', baseline: 45, target: 30, unit: 'min', status: 'Active', approval: 'Approved', revision: 1, performance: 'On track' },
  ];
  const legacyKpis: KpiMetric[] = [
    { ...base, id: 'K-LEG-1', name: 'Legacy OEE', unit: '%', direction: 'higher', tolerance: 2, year: '2026', values: [70, ...Array(11).fill(null)], targets: Array(12).fill(75) },
    { ...base, id: 'K-LEG-2', name: 'Legacy OTIF', unit: '%', direction: 'higher', tolerance: 2, year: '2026', values: [95, ...Array(11).fill(null)], targets: Array(12).fill(98) },
  ];

  const adapter = new FirestoreKpiMonthlyStorageAdapter({
    db: {} as Firestore,
    projectId: 'demo-safeqms-kpi-series',
    workspaceId: wsId,
    emulatorConnected: true,
    flagEnabled: false,
  });
  const cap = buildWorkspaceKpiSeriesCapability({
    backend: { mode: 'monthly', adapter, label: 'Read-only rollback' },
    auth: { uid: 'uid-synth-admin', emailVerified: true, member: fixture.members.find((m) => m.uid === 'uid-synth-admin') || null },
    workspace: fixture.workspace,
    members: fixture.members,
    goals: legacyGoals,
    kpis: legacyKpis,
    seriesDocs: [],
    onReload: () => {},
    onToast: () => {},
  });

  // KPI permissions stay fail-closed (no stable unit IDs / ambiguous metadata)
  assert.equal(cap?.canWriteKpi('K-LEG-1').allowed, false);
  assert.equal(cap?.canWriteKpi('K-LEG-1').isSharedAcrossScopes, true);

  // Leadership ScopeBar preserves ALL legacy scopes (Organization, Sites, Department, Team)
  const orgCtx = buildContext({
    year: '2026',
    role: 'General director',
    scope: 'Organization',
    workspace: fixture.workspace,
    goals: legacyGoals,
    kpis: legacyKpis,
    kpiAnnualSeries: cap,
  });
  const scopeView = mountApp(orgCtx, <ScopeBar />);
  try {
    const sel = scopeView.container.querySelector('select[aria-label="Organisationsnivå"]') as HTMLSelectElement;
    const vals = Array.from(sel.options).map((o) => o.value);
    assert.ok(vals.includes('Organization'));
    assert.ok(vals.includes('Site: Uppsala'));
    assert.ok(vals.includes('Site: Falkenberg'));
    assert.ok(vals.includes('Department: Production'));
    assert.ok(vals.includes('Team: Line 1'));
  } finally {
    scopeView.unmount();
  }

  // OverviewPage scoped to Site: Uppsala shows Uppsala & descendant Production/Line 1, NOT Falkenberg
  const uppCtx = buildContext({
    year: '2026',
    role: 'General director',
    scope: 'Site: Uppsala',
    workspace: fixture.workspace,
    goals: legacyGoals,
    kpis: legacyKpis,
    kpiAnnualSeries: cap,
  });
  const ovView = mountApp(uppCtx, <OverviewPage />);
  try {
    const rows = Array.from(ovView.container.querySelectorAll('[data-testid^="overview-goal-row-"]')).map((el) =>
      el.getAttribute('data-testid')!.replace('overview-goal-row-', '')
    );
    assert.ok(rows.includes('G-LEG-UPP'));
    assert.ok(rows.includes('G-LEG-PROD'));
    assert.ok(rows.includes('G-LEG-TEAM'));
    assert.ok(!rows.includes('G-LEG-FALK'), 'Falkenberg goal must not leak under Site: Uppsala');
  } finally {
    ovView.unmount();
  }

  // DailyBoardPage Tier 2 includes legacy Site: Uppsala and Site: Falkenberg tiles for leadership
  const dbView = mountApp(orgCtx, <DailyBoardPage />);
  try {
    const txt = dbView.container.textContent || '';
    assert.match(txt, /Uppsala/);
    assert.match(txt, /Falkenberg/);
  } finally {
    dbView.unmount();
  }
});

test('P0-FILT-04: Unmapped legacy goal/plan scopes survive unique legacyScopeKey matches and empty orgs have no ALL_SCOPES fallback', async () => {
  const { buildNavigationScopeOptions } = await import('../../src/domain/scopeNavigation');
  const orgUnits: OrgUnit[] = [
    { id: 'org-root', kind: 'organization', name: 'Nordic Group', parentId: null, legacyScopeKey: 'Organization' },
    { id: 'site-uppsala', kind: 'site', name: 'Uppsala', parentId: 'org-root', legacyScopeKey: 'Site: Uppsala' },
    { id: 'dept-upp-qual', kind: 'department', name: 'Quality', parentId: 'site-uppsala', legacyScopeKey: 'Department: Quality' },
  ];

  // Legacy goal and plan lack unitId even though orgUnits uniquely match legacyScopeKey
  const opts = buildNavigationScopeOptions({
    activeRole: 'General director',
    hierarchyUnits: orgUnits,
    goals: [{ id: 'G-UNMAPPED-SITE', level: 'Site: Uppsala' }],
    plans: [{ scope: 'Department: Quality' }],
  });
  const vals = opts.map((o) => o.value);
  assert.ok(vals.includes('Organization'));
  assert.ok(vals.includes('unit:site-uppsala'));
  assert.ok(vals.includes('Site: Uppsala'), 'Legacy goal without unitId must remain selectable even with unique legacyScopeKey');
  assert.ok(vals.includes('unit:dept-upp-qual'));
  assert.ok(vals.includes('Department: Quality'), 'Legacy plan without unitId must remain selectable even with unique legacyScopeKey');

  // Empty organization: ONLY Organization, ZERO ALL_SCOPES fallback
  const emptyOpts = buildNavigationScopeOptions({
    activeRole: 'Administratör',
    hierarchyUnits: [],
    goals: [],
    kpis: [],
    plans: [],
  });
  assert.deepEqual(
    emptyOpts.map((o) => o.value),
    ['Organization'],
    'Empty organization must not fall back to hardcoded ALL_SCOPES'
  );
});
