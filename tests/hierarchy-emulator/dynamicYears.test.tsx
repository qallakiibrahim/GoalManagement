// Dynamic Years Regression & Real-View Tests
// Covers 2026 (current calendar year), 2027 (planning), and 2035 (long-term planning),
// verifying shared dynamic helpers, future outcome isolation, CSV year validation,
// and real ScopeBar + DailyBoardPage Safety Cross selectors.

import './setupJsdom.mjs';

import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { LanguageProvider } from '../../src/context/LanguageContext';
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '../../src/context/WorkspaceDataContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import {
  buildAvailableYears,
  getDefaultCatchballDueDate,
  getDefaultPlanDueDate,
  isFutureYear,
  resolveFourDigitYearOrCurrent,
} from '../../src/domain/reportingPeriod';
import {
  IsolatedKpiAnnualSeriesStore,
  createMemorySeriesStorage,
  projectKpisForSelectedYear,
  type KpiAnnualSeriesDoc,
} from '../../src/domain/kpiAnnualSeries';
import {
  buildIsolatedKpiSeriesContext,
  createSyntheticKpiSeriesFixture,
} from '../../src/domain/kpiAnnualSeriesSandboxAdapter';
import { computeKpiStatus, parseCsvText } from '../../src/domain/syncEngine';
import { isIsoDateOverdue } from '../../src/domain/boardMeetingViewModel';
import { ScopeBar } from '../../src/components/ui/ScopeBar';
import { DailyBoardPage } from '../../src/components/pages/DailyBoardPage';

const FIXED_NOW_2026 = new Date('2026-12-25T12:00:00.000Z');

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

function buildTestContext(overrides: {
  selectedYear: string;
  onYearChange?: (y: string) => void;
  extraGoals?: WorkspaceContextValue['goals'];
  extraSafetyCross?: WorkspaceContextValue['safetyCross'];
  safetyMonth?: string;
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
    year: overrides.selectedYear,
    scope: 'Organization',
    safetyMonth: overrides.safetyMonth ?? `${overrides.selectedYear}-01`,
    onYearChange: overrides.onYearChange ?? (() => {}),
    onScopeChange: () => {},
    onNavigate: () => {},
    onToast: () => {},
    showModalImpl: async () => null,
    onMutated: () => {},
  });
  return {
    ...baseCtx,
    activeWorkspace: baseCtx.activeWorkspace
      ? { ...baseCtx.activeWorkspace, year: '2026' }
      : baseCtx.activeWorkspace,
    goals: overrides.extraGoals ? [...baseCtx.goals, ...overrides.extraGoals] : baseCtx.goals,
    safetyCross: overrides.extraSafetyCross ?? baseCtx.safetyCross,
    plans: [],
    kpiAnnualSeries: undefined,
  };
}

test('DYN-YEAR-01: buildAvailableYears combines current year, history, multi-year goal ranges, and arbitrary planning years like 2035', () => {
  const years = buildAvailableYears({
    now: FIXED_NOW_2026,
    selectedYear: '2026',
    workspaceYear: '2026',
    goals: [
      { year: '2027–2030', endYear: '2031', planDue: '2032-12-31' },
      { year: '2035', endYear: '2035', planDue: '2035-06-30' },
    ],
    kpis: [
      { year: '2024', availableSeriesYears: ['2024', '2025', '2026'], values: [12] },
    ],
    plans: [{ period: '2026–2028' }],
    safetyCross: [{ month: '2023-11' }],
    futureHorizonYears: 2,
  });

  // Historical data years
  assert.ok(years.includes('2023'));
  assert.ok(years.includes('2024'));
  assert.ok(years.includes('2025'));
  // Current calendar year + rolling horizon
  assert.ok(years.includes('2026'));
  assert.ok(years.includes('2027'));
  assert.ok(years.includes('2028'));
  // Expanded multi-year period + endYear + planDue
  assert.ok(years.includes('2029'));
  assert.ok(years.includes('2030'));
  assert.ok(years.includes('2031'));
  assert.ok(years.includes('2032'));
  // Arbitrary long-term planning year
  assert.ok(years.includes('2035'));
  // Sorted & deduplicated
  assert.deepEqual(years, Array.from(new Set(years)).sort());
});

test('DYN-YEAR-02: default plan due dates and Catchball deadlines derive from selected year or today', () => {
  assert.equal(getDefaultPlanDueDate('2026', undefined, FIXED_NOW_2026), '2026-12-31');
  assert.equal(getDefaultPlanDueDate('2027', undefined, FIXED_NOW_2026), '2027-12-31');
  assert.equal(getDefaultPlanDueDate('2035', undefined, FIXED_NOW_2026), '2035-12-31');
  assert.equal(getDefaultPlanDueDate('2027–2035', undefined, FIXED_NOW_2026), '2035-12-31');

  // Current year (2026-12-25) -> today + 14 days = 2027-01-08
  assert.equal(getDefaultCatchballDueDate('2026', FIXED_NOW_2026), '2027-01-08');
  assert.equal(getDefaultCatchballDueDate(undefined, FIXED_NOW_2026), '2027-01-08');
  // Explicit planning years -> YYYY-03-15
  assert.equal(getDefaultCatchballDueDate('2027', FIXED_NOW_2026), '2027-03-15');
  assert.equal(getDefaultCatchballDueDate('2035', FIXED_NOW_2026), '2035-03-15');

  assert.equal(resolveFourDigitYearOrCurrent('2035', '2026', FIXED_NOW_2026), '2035');
  assert.equal(resolveFourDigitYearOrCurrent('', '2027', FIXED_NOW_2026), '2027');
  assert.equal(resolveFourDigitYearOrCurrent('', '', FIXED_NOW_2026), '2026');
});

test('DYN-YEAR-03: future years (2027, 2035) never leak 2026 outcomes and never show as measured or overdue', () => {
  assert.equal(isFutureYear('2026', FIXED_NOW_2026), false);
  assert.equal(isFutureYear('2027', FIXED_NOW_2026), true);
  assert.equal(isFutureYear('2035', FIXED_NOW_2026), true);

  const fixture = createSyntheticKpiSeriesFixture();
  const baseKpi = fixture.legacyKpis[0];
  const series2026: KpiAnnualSeriesDoc = {
    id: '2026',
    year: '2026',
    workspaceId: baseKpi.workspaceId,
    kpiId: baseKpi.id,
    ownerUid: 'uid-synth-admin',
    memberUids: fixture.workspace.memberUids,
    direction: baseKpi.direction,
    values: [12, 14, 15, 16, null, null, null, null, null, null, null, null],
    targets: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
    createdOrigin: 'direct_entry',
    sourceType: 'direct_entry',
    sourceLabel: 'Test 2026',
    sourceUpdated: '2026-04-15',
    version: 1,
    monthRevisions: [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
    isSharedAcrossScopes: false,
    createdAt: '2026-04-15T10:00:00.000Z',
    updatedAt: '2026-04-15T10:00:00.000Z',
    updatedByUid: 'uid-synth-admin',
  };
  const series2035Planned: KpiAnnualSeriesDoc = {
    ...series2026,
    id: '2035',
    year: '2035',
    values: Array(12).fill(null),
    targets: Array(12).fill(75),
    sourceLabel: 'Plan 2035',
    sourceUpdated: '2026-12-25',
    monthRevisions: Array(12).fill(0),
  };

  const proj2026 = projectKpisForSelectedYear({
    legacyKpis: [baseKpi],
    selectedYear: '2026',
    goals: fixture.goals,
    enabled: true,
    allSeries: [series2026, series2035Planned],
  })[0];
  assert.equal(proj2026.values[0], 12);
  assert.equal(proj2026.values[3], 16);

  const proj2027 = projectKpisForSelectedYear({
    legacyKpis: [baseKpi],
    selectedYear: '2027',
    goals: fixture.goals,
    enabled: true,
    allSeries: [series2026, series2035Planned],
  })[0];
  assert.equal(proj2027.annualSeriesMode, 'empty_new_year');
  assert.ok(proj2027.values.every((v) => v === null));
  assert.equal(computeKpiStatus(proj2027).label, 'Not measured');

  const proj2035 = projectKpisForSelectedYear({
    legacyKpis: [baseKpi],
    selectedYear: '2035',
    goals: fixture.goals,
    enabled: true,
    allSeries: [series2026, series2035Planned],
  })[0];
  assert.ok(proj2035.values.every((v) => v === null));
  assert.equal(proj2035.targets[11], 75);
  assert.equal(computeKpiStatus(proj2035).label, 'Not measured');

  // Future deadlines are never overdue relative to 2026-12-25
  assert.equal(isIsoDateOverdue('2027-12-31', '2026-12-25'), false);
  assert.equal(isIsoDateOverdue('2035-12-31', '2026-12-25'), false);
  assert.equal(isIsoDateOverdue('2026-12-20', '2026-12-25'), true);
});

test('DYN-YEAR-04: parseCsvText respects explicitly selected year across 2026, 2027, and 2035', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const kpi = fixture.legacyKpis[0];

  const ok2026 = parseCsvText(`kpi_id,month,actual,target\n${kpi.id},2026-01,10,12`, [kpi], '2026');
  assert.equal(ok2026.errors.length, 0);
  assert.equal(ok2026.records[0].year, '2026');

  const bad2026 = parseCsvText(`kpi_id,month,actual,target\n${kpi.id},2027-01,10,12`, [kpi], '2026');
  assert.equal(bad2026.errors.length, 1);
  assert.match(bad2026.errors[0], /2026/);

  const ok2027 = parseCsvText(`kpi_id,month,actual,target\n${kpi.id},2027-01,11,12`, [kpi], '2027');
  assert.equal(ok2027.errors.length, 0);
  assert.equal(ok2027.records[0].year, '2027');

  const bad2027 = parseCsvText(`kpi_id,month,actual,target\n${kpi.id},2026-01,11,12`, [kpi], '2027');
  assert.equal(bad2027.errors.length, 1);
  assert.match(bad2027.errors[0], /2027/);

  const ok2035 = parseCsvText(`kpi_id,month,actual,target\n${kpi.id},2035-01,5,10`, [kpi], '2035');
  assert.equal(ok2035.errors.length, 0);
  assert.equal(ok2035.records[0].year, '2035');

  const bad2035 = parseCsvText(`kpi_id,month,actual,target\n${kpi.id},2027-01,5,10`, [kpi], '2035');
  assert.equal(bad2035.errors.length, 1);
  assert.match(bad2035.errors[0], /2035/);

  // Plain month name adopts the explicitly selected year
  const plainJan2035 = parseCsvText(`kpi_id,month,actual\n${kpi.id},Jan,42`, [kpi], '2035');
  assert.equal(plainJan2035.errors.length, 0);
  assert.equal(plainJan2035.records[0].year, '2035');
});

test('DYN-YEAR-05: ScopeBar renders dynamic years and lets users select custom year 2035', () => {
  let chosenYear = '2026';
  const ctx = buildTestContext({
    selectedYear: chosenYear,
    onYearChange: (y) => {
      chosenYear = y;
    },
  });
  const view = mountApp(ctx, <ScopeBar />);
  try {
    const yearSelect = view.container.querySelector('select[aria-label="Strategiår"]') as HTMLSelectElement | null;
    assert.ok(yearSelect, 'ScopeBar strategy year select should render');
    const optionValues = Array.from(yearSelect.options).map((o) => o.value);
    assert.ok(optionValues.includes('2026'));
    assert.ok(optionValues.includes('2027'));
    assert.ok(optionValues.includes('2028'));
    assert.ok(optionValues.includes('__custom_year__'));

    // Trigger custom year inline input and submit 2035
    act(() => {
      yearSelect.value = '__custom_year__';
      yearSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
    });

    const input = view.container.querySelector('input[aria-label="Valfritt strategiår"]') as HTMLInputElement | null;
    assert.ok(input, 'Custom year input should appear');
    const nativeInputSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      nativeInputSetter.call(input, '2035');
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    const form = input.closest('form');
    assert.ok(form, 'Custom year input should be inside a form');
    act(() => {
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    });
    assert.equal(chosenYear, '2035');
  } finally {
    view.unmount();
  }
});

test('DYN-YEAR-06: DailyBoardPage Safety Cross month options include 2026, 2027, and 2035 dynamically', () => {
  const ctx = buildTestContext({
    selectedYear: '2035',
    safetyMonth: '2035-01',
    extraGoals: [
      {
        id: 'G-DYN-2035',
        workspaceId: createSyntheticKpiSeriesFixture().workspace.id,
        title: 'Long-term Zero Harm 2035',
        pillar: 'People & Safety',
        level: 'Strategic',
        owner: 'Admin',
        scope: 'Organization',
        year: '2035',
        endYear: '2035',
        planDue: '2035-12-31',
        status: 'On track',
        approval: 'Draft',
        target: 0,
        unit: 'incidents',
        kpi: '',
        parent: '',
        horizon: 'strategic',
      } as unknown as WorkspaceContextValue['goals'][number],
    ],
  });
  const view = mountApp(ctx, <DailyBoardPage />);
  try {
    const selects = Array.from(view.container.querySelectorAll('select'));
    const safetySelect = selects.find((sel) =>
      Array.from(sel.options).some((o) => /^\d{4}-\d{2}$/.test(o.value))
    );
    assert.ok(safetySelect, 'Safety Cross month select should render');
    const values = Array.from(safetySelect.options).map((o) => o.value);
    assert.ok(values.includes('2026-01'));
    assert.ok(values.includes('2027-01'));
    assert.ok(values.includes('2035-01'));
  } finally {
    view.unmount();
  }
});
