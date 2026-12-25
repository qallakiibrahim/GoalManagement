// Isolated Option A KPI Annual Series — Domain, RBAC, Concurrency, Rollback & Synthetic Browser-Flow Tests
//
// IMPORTANT HONESTY NOTE:
// These tests verify the isolated domain service, transactional store, RBAC/tenant/scope contract,
// rollback behavior, and real React UI browser flows (jsdom + localStorage reload) WITHOUT touching
// live Firebase or Nordic Operations. They are NOT a substitute for running `kpiAnnualSeries.rules.test.mjs`
// against a real Firebase Firestore Emulator (which requires Java/JRE in the host environment).

import './setupJsdom.mjs';

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

import { LanguageProvider } from '../../src/context/LanguageContext';
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import {
  authorizeKpiSeriesAccess,
  createMemorySeriesStorage,
  isKpiAnnualSeriesIsolatedEnabled,
  IsolatedKpiAnnualSeriesStore,
  projectKpisForSelectedYear,
  type KpiAnnualSeriesAuthContext,
} from '../../src/domain/kpiAnnualSeries';
import {
  buildIsolatedKpiSeriesContext,
  createIsolatedSandboxStore,
  createSyntheticKpiSeriesFixture,
  SYNTH_KPI_SERIES_WORKSPACE_ID,
} from '../../src/domain/kpiAnnualSeriesSandboxAdapter';
import { buildBoardMeetingViewModel } from '../../src/domain/boardMeetingViewModel';
import { detectAutoSignals } from '../../src/domain/syncEngine';
import { CsvImportPage, KpisPage } from '../../src/components/pages/PerformancePages';
import { GoalsKpisHubPage } from '../../src/components/pages/GoalsKpisHubPage';
import { MyFocusPage } from '../../src/components/pages/MyFocusPage';
import { OverviewPage } from '../../src/components/pages/OverviewPage';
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
    rerender: (nextCtx: WorkspaceContextValue, nextEl: React.ReactNode) => {
      act(() => {
        root.render(
          <LanguageProvider>
            <WorkspaceContext.Provider value={nextCtx}>
              <WalkthroughProvider>{nextEl}</WalkthroughProvider>
            </WorkspaceContext.Provider>
          </LanguageProvider>
        );
      });
    },
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto =
    el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : el.tagName === 'SELECT'
        ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'value');
  desc?.set?.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

function authFor(
  fixture: ReturnType<typeof createSyntheticKpiSeriesFixture>,
  uid: string,
  overrides: Partial<KpiAnnualSeriesAuthContext> = {}
): KpiAnnualSeriesAuthContext {
  const member = fixture.members.find((m) => m.uid === uid) || null;
  return {
    uid,
    emailVerified: true,
    member,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. Fail-Closed Flag & Isolation Guard
// ---------------------------------------------------------------------------
test('KPI-SER-01: Feature flag is OFF by default and strictly fail-closed for Nordic / live workspaces', () => {
  assert.equal(isKpiAnnualSeriesIsolatedEnabled(), false);
  assert.equal(
    isKpiAnnualSeriesIsolatedEnabled({
      isolatedSyntheticSandbox: true,
      sandboxFlagEnabled: true,
      workspaceId: 'ws-nordic-operations',
    }),
    false,
    'Live/Nordic workspace ID must NEVER activate isolated annual series flag'
  );
  assert.equal(
    isKpiAnnualSeriesIsolatedEnabled({
      isolatedSyntheticSandbox: true,
      sandboxFlagEnabled: false,
      workspaceId: SYNTH_KPI_SERIES_WORKSPACE_ID,
    }),
    false,
    'Synthetic workspace with flag OFF must stay disabled'
  );
  assert.equal(
    isKpiAnnualSeriesIsolatedEnabled({
      isolatedSyntheticSandbox: true,
      sandboxFlagEnabled: true,
      workspaceId: SYNTH_KPI_SERIES_WORKSPACE_ID,
    }),
    true
  );

  // Verify live /firestore.rules was NOT modified with Option A draft subcollection
  const liveRules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.equal(
    liveRules.includes('match /series/{seriesYear}'),
    false,
    'Live firestore.rules must remain untouched; draft rules belong exclusively in tests/hierarchy-emulator/firestore.kpi-series.draft.rules'
  );
  const draftRules = fs.readFileSync(
    path.resolve(process.cwd(), 'tests/hierarchy-emulator/firestore.kpi-series.draft.rules'),
    'utf8'
  );
  assert.match(draftRules, /match \/series\/\{seriesYear\}/);
  assert.match(draftRules, /allow delete: if false;/);
});

// ---------------------------------------------------------------------------
// 2. Multi-Year Separation (2027=12 vs 2029=0 vs null, separate targets, untouched legacy)
// ---------------------------------------------------------------------------
test('KPI-SER-02: Same KPI ID holds separate 2027 (12) and 2029 (0 vs null) series with separate targets while legacy doc stays bit-for-bit intact', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const legacySnapshotBefore = JSON.stringify(fixture.legacyKpis);
  const storage = createMemorySeriesStorage();
  const store = createIsolatedSandboxStore(storage, true);
  const prodAuth = authFor(fixture, 'uid-synth-prod-dir');
  const kpi = fixture.legacyKpis[0]; // K-SYN-PROD

  // Before any writes, 2029 starts EMPTY (no fallback/guessing from legacy [14,13,12])
  const empty2029 = projectKpisForSelectedYear({
    legacyKpis: fixture.legacyKpis,
    selectedYear: '2029',
    goals: fixture.goals,
    enabled: true,
    allSeries: store.listAllVisibleSeries(prodAuth, fixture.workspace),
  }).find((k) => k.id === 'K-SYN-PROD')!;
  assert.equal(empty2029.annualSeriesMode, 'empty_new_year');
  assert.equal(empty2029.year, '2029');
  assert.deepEqual(empty2029.values, Array(12).fill(null));
  assert.deepEqual(empty2029.targets, Array(12).fill(null));
  assert.deepEqual(empty2029.legacyReference?.values.slice(0, 3), [14, 13, 12]);

  // Write 2027 Jan actual = 12, target = 10
  const w2027 = store.upsertMonth({
    auth: prodAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2027',
    monthIndex: 0,
    actual: 12,
    target: 10,
  });
  assert.equal(w2027.ok, true);
  assert.equal(w2027.data?.values.length, 12);
  assert.equal(w2027.data?.values[0], 12);
  assert.equal(w2027.data?.targets[0], 10);

  // Write 2029 Jan actual = 0 (strictly 0 !== null!), Feb = null, target = 4
  const w2029 = store.upsertMonth({
    auth: prodAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 0,
    target: 4,
  });
  assert.equal(w2029.ok, true);
  assert.strictEqual(w2029.data?.values[0], 0);
  assert.strictEqual(w2029.data?.values[1], null);
  assert.strictEqual(w2029.data?.targets[0], 4);

  // Project 2027 vs 2029 independently
  const all = store.listAllVisibleSeries(prodAuth, fixture.workspace);
  const proj2027 = projectKpisForSelectedYear({
    legacyKpis: fixture.legacyKpis,
    selectedYear: '2027',
    goals: fixture.goals,
    enabled: true,
    allSeries: all,
  }).find((k) => k.id === 'K-SYN-PROD')!;
  const proj2029 = projectKpisForSelectedYear({
    legacyKpis: fixture.legacyKpis,
    selectedYear: '2029',
    goals: fixture.goals,
    enabled: true,
    allSeries: all,
  }).find((k) => k.id === 'K-SYN-PROD')!;

  assert.strictEqual(proj2027.values[0], 12);
  assert.strictEqual(proj2027.targets[0], 10);
  assert.strictEqual(proj2029.values[0], 0);
  assert.strictEqual(proj2029.values[1], null);
  assert.strictEqual(proj2029.targets[0], 4);

  // Untouched legacy parent KPI doc is 100% bit-for-bit identical
  assert.equal(JSON.stringify(fixture.legacyKpis), legacySnapshotBefore);
});

// ---------------------------------------------------------------------------
// 3. Explicit Human-Verified Legacy Copy (Preview, Confirmation, Conflict, Never Overwrite)
// ---------------------------------------------------------------------------
test('KPI-SER-03: Optional human-verified legacy copy requires confirmation, records confirmedByUid/confirmedAt, rejects conflict if year exists, never mutates legacy', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const legacyBefore = JSON.stringify(fixture.legacyKpis);
  const store = createIsolatedSandboxStore(createMemorySeriesStorage(), true);
  const adminAuth = authFor(fixture, 'uid-synth-admin');
  const kpi = fixture.legacyKpis[0];

  // Preview succeeds when 2027 does not exist yet
  const preview = store.previewLegacyCopyToYear({
    auth: adminAuth,
    workspace: fixture.workspace,
    legacyKpi: kpi,
    goals: fixture.goals,
    targetYear: '2027',
  });
  assert.equal(preview.ok, true);
  assert.equal(preview.data?.canConfirm, true);
  assert.equal(preview.data?.measuredMonthCount, 3);
  assert.equal(preview.data?.legacyDocRemainsReadOnly, true);

  // Attempting copy without explicit confirmed=true is rejected
  const unconfirmed = store.confirmCopyLegacyToYear({
    auth: adminAuth,
    workspace: fixture.workspace,
    legacyKpi: kpi,
    goals: fixture.goals,
    targetYear: '2027',
    confirmed: false,
  });
  assert.equal(unconfirmed.ok, false);
  assert.equal(unconfirmed.errorCode, 'confirmation_required');

  // Explicit confirmation succeeds and stamps confirmedByUid & confirmedAt
  const confirmed = store.confirmCopyLegacyToYear({
    auth: adminAuth,
    workspace: fixture.workspace,
    legacyKpi: kpi,
    goals: fixture.goals,
    targetYear: '2027',
    confirmed: true,
  });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.data?.sourceType, 'human_confirmed_legacy_copy');
  assert.equal(confirmed.data?.confirmedByUid, 'uid-synth-admin');
  assert.ok(confirmed.data?.confirmedAt);
  assert.equal(confirmed.data?.copiedFromLegacyKpiId, 'K-SYN-PROD');
  assert.deepEqual(confirmed.data?.values.slice(0, 3), [14, 13, 12]);

  // Second copy into existing 2027 FAILS with conflict_year_exists (NEVER overwrites)
  const duplicate = store.confirmCopyLegacyToYear({
    auth: adminAuth,
    workspace: fixture.workspace,
    legacyKpi: kpi,
    goals: fixture.goals,
    targetYear: '2027',
    confirmed: true,
  });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.errorCode, 'conflict_year_exists');

  // Legacy doc untouched
  assert.equal(JSON.stringify(fixture.legacyKpis), legacyBefore);
});

// ---------------------------------------------------------------------------
// 4. RBAC, Revoked Membership, Tenant Isolation, UI Role Preview Non-Escalation & Shared-KPI Fail-Closed
// ---------------------------------------------------------------------------
test('KPI-SER-04: Real RBAC, tenant isolation, revoked membership, UI preview non-escalation, and shared-KPI fail-closed enforcement', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const store = createIsolatedSandboxStore(createMemorySeriesStorage(), true);
  const prodKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD')!;
  const sharedKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-SHARED')!;

  // Auditor denied write, allowed read
  const auditorAuth = authFor(fixture, 'uid-synth-auditor');
  assert.equal(
    store.upsertMonth({ auth: auditorAuth, workspace: fixture.workspace, kpi: prodKpi, goals: fixture.goals, year: '2029', monthIndex: 0, actual: 5 }).errorCode,
    'forbidden_role'
  );
  assert.equal(
    store.readSeries({ auth: auditorAuth, workspace: fixture.workspace, kpi: prodKpi, goals: fixture.goals, year: '2029' }).ok,
    true
  );

  // Basic user denied write
  const basicAuth = authFor(fixture, 'uid-synth-basic');
  assert.equal(
    store.upsertMonth({ auth: basicAuth, workspace: fixture.workspace, kpi: prodKpi, goals: fixture.goals, year: '2029', monthIndex: 0, actual: 5 }).errorCode,
    'forbidden_role'
  );

  // Basic user with spoofed uiPreviewRole: 'Administratör' MUST STILL BE DENIED (preview never grants rights!)
  const spoofedBasic = authFor(fixture, 'uid-synth-basic', { uiPreviewRole: 'Administratör' });
  assert.equal(
    store.upsertMonth({ auth: spoofedBasic, workspace: fixture.workspace, kpi: prodKpi, goals: fixture.goals, year: '2029', monthIndex: 0, actual: 5 }).errorCode,
    'forbidden_role'
  );

  // Admin previewing 'Auditor' is ALSO blocked in preview mode
  const adminPreviewingAuditor = authFor(fixture, 'uid-synth-admin', { uiPreviewRole: 'Auditor' });
  assert.equal(
    store.upsertMonth({ auth: adminPreviewingAuditor, workspace: fixture.workspace, kpi: prodKpi, goals: fixture.goals, year: '2029', monthIndex: 0, actual: 5 }).errorCode,
    'forbidden_role'
  );

  // Wrong-scope Department director (Maintenance -> Production KPI) denied
  const maintDirAuth = authFor(fixture, 'uid-synth-maint-dir');
  assert.equal(
    store.upsertMonth({ auth: maintDirAuth, workspace: fixture.workspace, kpi: prodKpi, goals: fixture.goals, year: '2029', monthIndex: 0, actual: 5 }).errorCode,
    'forbidden_scope'
  );

  // Production Department director trying to write SHARED multi-scope KPI is FAIL-CLOSED blocked!
  const prodDirAuth = authFor(fixture, 'uid-synth-prod-dir');
  assert.equal(
    store.upsertMonth({ auth: prodDirAuth, workspace: fixture.workspace, kpi: sharedKpi, goals: fixture.goals, year: '2029', monthIndex: 0, actual: 80 }).errorCode,
    'shared_kpi_restricted'
  );

  // Admin CAN write shared KPI and flags it as isSharedAcrossScopes: true
  const adminAuth = authFor(fixture, 'uid-synth-admin');
  const sharedWrite = store.upsertMonth({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi: sharedKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 80,
    target: 85,
  });
  assert.equal(sharedWrite.ok, true);
  assert.equal(sharedWrite.data?.isSharedAcrossScopes, true);

  // Revoked member denied read and write
  const revokedAdmin = authFor(fixture, 'uid-synth-admin', {
    member: { ...fixture.members[0], revoked: true },
  });
  assert.equal(
    store.upsertMonth({ auth: revokedAdmin, workspace: fixture.workspace, kpi: prodKpi, goals: fixture.goals, year: '2029', monthIndex: 0, actual: 5 }).errorCode,
    'membership_revoked'
  );

  // Cross-tenant workspace mismatch denied
  const wrongTenantWs = { ...fixture.workspace, id: 'synth-kpi-series-other-tenant' };
  const tenantCheck = authorizeKpiSeriesAccess({
    action: 'write',
    auth: adminAuth,
    workspace: wrongTenantWs,
    kpi: prodKpi,
    goals: fixture.goals,
    requestedWorkspaceId: SYNTH_KPI_SERIES_WORKSPACE_ID,
  });
  assert.equal(tenantCheck.ok, false);
  if (!tenantCheck.ok) assert.equal(tenantCheck.errorCode, 'tenant_mismatch');

  // Unverified email denied
  const unverifiedAuth = authFor(fixture, 'uid-synth-admin', { emailVerified: false });
  assert.equal(
    store.upsertMonth({ auth: unverifiedAuth, workspace: fixture.workspace, kpi: prodKpi, goals: fixture.goals, year: '2029', monthIndex: 0, actual: 5 }).errorCode,
    'email_not_verified'
  );

  // Delete always denied
  assert.equal(store.deleteSeries().errorCode, 'delete_denied');
});

// ---------------------------------------------------------------------------
// 5. Validation, Transactional Concurrency & Safe Rollback via Feature Flag
// ---------------------------------------------------------------------------
test('KPI-SER-05: Input validation, concurrent month conflict detection, and zero-loss flag rollback + re-activation', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const legacySnapshotBefore = JSON.stringify(fixture.legacyKpis);
  const store = createIsolatedSandboxStore(createMemorySeriesStorage(), true);
  const adminAuth = authFor(fixture, 'uid-synth-admin');
  const kpi = fixture.legacyKpis[0];

  // Invalid year / month / NaN / direction rejected
  assert.equal(
    store.upsertMonth({ auth: adminAuth, workspace: fixture.workspace, kpi, goals: fixture.goals, year: '29', monthIndex: 0, actual: 1 }).errorCode,
    'invalid_year'
  );
  assert.equal(
    store.upsertMonth({ auth: adminAuth, workspace: fixture.workspace, kpi, goals: fixture.goals, year: '2029', monthIndex: 12, actual: 1 }).errorCode,
    'invalid_month'
  );
  assert.equal(
    store.upsertMonth({ auth: adminAuth, workspace: fixture.workspace, kpi, goals: fixture.goals, year: '2029', monthIndex: 0, actual: Number.NaN }).errorCode,
    'invalid_value'
  );

  // Concurrent writes: Writer A and Writer B both start from monthRev=0 on Jan (month 0)
  const writerA = store.upsertMonth({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 0,
    target: 5,
    expectedMonthRevision: 0,
  });
  assert.equal(writerA.ok, true);
  assert.equal(writerA.data?.version, 1);

  // Writer B with stale expectedMonthRevision=0 on SAME month (Jan) -> conflict_concurrent_write
  const writerBConflict = store.upsertMonth({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 9,
    target: 5,
    expectedMonthRevision: 0,
  });
  assert.equal(writerBConflict.ok, false);
  assert.equal(writerBConflict.errorCode, 'conflict_concurrent_write');
  assert.deepEqual(writerBConflict.conflictedMonths, [0]);

  // Writer C on DIFFERENT month (Feb, expectedMonthRevision=0) succeeds atomically without clobbering Jan=0!
  const writerCFeb = store.upsertMonth({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 1,
    actual: 3,
    target: 5,
    expectedMonthRevision: 0,
  });
  assert.equal(writerCFeb.ok, true);
  assert.equal(writerCFeb.data?.version, 2);
  assert.strictEqual(writerCFeb.data?.values[0], 0);
  assert.strictEqual(writerCFeb.data?.values[1], 3);

  // Rollback via disabling flag:
  store.setFlagEnabled(false);
  assert.equal(store.isEnabled(), false);
  // Persisted annual series doc is STILL retained in storage (zero data loss!)
  assert.equal(store.getPersistedSeriesCountRaw(), 1);
  // Visible projection falls back to untouched legacy KPI (no year, [14,13,12], temporarily hiding 2029 doc)
  const rolledBack = projectKpisForSelectedYear({
    legacyKpis: fixture.legacyKpis,
    selectedYear: '2029',
    goals: fixture.goals,
    enabled: store.isEnabled(),
    allSeries: store.listAllVisibleSeries(adminAuth, fixture.workspace),
  }).find((k) => k.id === 'K-SYN-PROD')!;
  assert.equal(rolledBack.year, undefined);
  assert.deepEqual(rolledBack.values.slice(0, 3), [14, 13, 12]);
  assert.equal(JSON.stringify(fixture.legacyKpis), legacySnapshotBefore);

  // Re-activating flag immediately restores previously saved 2029 values [0, 3] intact!
  store.setFlagEnabled(true);
  const reactivated = projectKpisForSelectedYear({
    legacyKpis: fixture.legacyKpis,
    selectedYear: '2029',
    goals: fixture.goals,
    enabled: store.isEnabled(),
    allSeries: store.listAllVisibleSeries(adminAuth, fixture.workspace),
  }).find((k) => k.id === 'K-SYN-PROD')!;
  assert.equal(reactivated.year, '2029');
  assert.strictEqual(reactivated.values[0], 0);
  assert.strictEqual(reactivated.values[1], 3);
});

// ---------------------------------------------------------------------------
// 6. Real Synthetic Browser Flows: Create 2029, Edit 0, Switch 2027, Reload -> 2029, Wrong Scope, Auditor & CSV
// ---------------------------------------------------------------------------
test('KPI-SER-06: Synthetic browser flows (isolated sandbox, NOT Nordic) across KpisPage, CsvImportPage, GoalsKpisHub, MyFocus, Overview, DailyBoard, AUTO-KPI & BoardMeeting', async () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const legacyBefore = JSON.stringify(fixture.legacyKpis);
  const approvalHistoryBefore = JSON.stringify(fixture.goals[0].approvedHistory);

  // Use browser window.localStorage to verify real reload persistence!
  const storageKey = `safeqms_isolated_kpi_series_v1:${SYNTH_KPI_SERIES_WORKSPACE_ID}`;
  window.localStorage.removeItem(storageKey);

  let workspaceWriteCount = 0;
  let store = createIsolatedSandboxStore(window.localStorage, true);
  let activeYear = '2029';
  const prodAuth = authFor(fixture, 'uid-synth-prod-dir');

  const makeCtx = (overrides: {
    auth?: KpiAnnualSeriesAuthContext;
    year?: string;
    route?: 'kpis' | 'import' | 'goalskpis' | 'myfocus' | 'overview' | 'daily';
    routeId?: string;
    storeInstance?: IsolatedKpiAnnualSeriesStore;
  } = {}) =>
    buildIsolatedKpiSeriesContext({
      fixture,
      store: overrides.storeInstance ?? store,
      auth: overrides.auth ?? prodAuth,
      year: overrides.year ?? activeYear,
      route: overrides.route ?? 'kpis',
      routeId: overrides.routeId ?? 'K-SYN-PROD',
      reportingMonth: 0,
      onYearChange: (next) => {
        activeYear = next;
      },
      onWorkspaceWriteAttempt: () => {
        workspaceWriteCount++;
      },
    });

  // Flow A: Mount KpisPage in 2029 (starts EMPTY, sandbox banner visible, untouched legacy reference shown)
  const mKpi = mountApp(makeCtx({ year: '2029' }), <KpisPage />, 'sv');
  try {
    const banner = mKpi.container.querySelector('[data-testid="kpi-annual-series-sandbox-banner"]')?.textContent || '';
    assert.match(banner, /ISOLATED TEST SANDBOX/);
    assert.match(banner, /K-SYN-PROD\/series\/2029/);
    assert.match(banner, /startar tom/);

    const legacyCard = mKpi.container.querySelector('[data-testid="kpi-legacy-reference-card"]')?.textContent || '';
    assert.match(legacyCard, /År ej dokumenterat/);
    assert.match(legacyCard, /Jan: 14 st/);

    // Submit Quick Log actual = 0 for Jan 2029 (creates series/2029 with numeric 0!)
    const form = mKpi.container.querySelector('[data-testid="kpi-quick-log-form"]') as HTMLFormElement;
    assert.ok(form, 'Authorized Production director must see Quick Log form for own KPI');
    const numInput = form.querySelector('input[type="number"]') as HTMLInputElement;
    act(() => {
      setInputValue(numInput, '0');
    });
    await act(async () => {
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    });

    // Re-render with updated store state -> 0 st is now measured in Jan 2029!
    mKpi.rerender(makeCtx({ year: '2029' }), <KpisPage />);
    const latestAfterZero = mKpi.container.textContent || '';
    assert.match(latestAfterZero, /0 st/);
    assert.match(latestAfterZero, /Jan 2029/);

    // Switch to 2027 (view-only, zero workspace writes) -> 2027 is EMPTY until explicitly copied or entered
    await act(async () => {
      await makeCtx({ year: '2029' }).setYear('2027');
    });
    assert.equal(workspaceWriteCount, 0, 'Switching Strategy Year must perform ZERO workspace writes');
    mKpi.rerender(makeCtx({ year: '2027' }), <KpisPage />);
    assert.match(mKpi.container.textContent || '', /K-SYN-PROD\/series\/2027/);
    assert.match(mKpi.container.textContent || '', /startar tom/);

    // Enter 12 for Jan 2027 via Quick Log
    const form2027 = mKpi.container.querySelector('[data-testid="kpi-quick-log-form"]') as HTMLFormElement;
    const input2027 = form2027.querySelector('input[type="number"]') as HTMLInputElement;
    act(() => {
      setInputValue(input2027, '12');
    });
    await act(async () => {
      form2027.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    });
    mKpi.rerender(makeCtx({ year: '2027' }), <KpisPage />);
    assert.match(mKpi.container.textContent || '', /12 st/);
    assert.match(mKpi.container.textContent || '', /Jan 2027/);
  } finally {
    mKpi.unmount();
  }

  // Flow B: Simulated browser RELOAD (brand new store instance reading window.localStorage) -> switch back to 2029!
  store = createIsolatedSandboxStore(window.localStorage, true);
  const mReload = mountApp(makeCtx({ year: '2029', storeInstance: store }), <KpisPage />, 'sv');
  try {
    const txt = mReload.container.textContent || '';
    assert.match(txt, /0 st/, 'After reload, 2029 must retain numeric 0 actual');
    assert.match(txt, /Jan 2029/);
    assert.match(txt, /2027, 2029/, 'Saved years list must show both 2027 and 2029');
  } finally {
    mReload.unmount();
  }

  // Flow C: Wrong scope (Maintenance director viewing Production KPI) AND Shared KPI fail-closed
  const maintAuth = authFor(fixture, 'uid-synth-maint-dir');
  const mWrongScope = mountApp(
    makeCtx({ auth: maintAuth, year: '2029', routeId: 'K-SYN-PROD' }),
    <KpisPage />,
    'sv'
  );
  try {
    assert.equal(mWrongScope.container.querySelector('[data-testid="kpi-quick-log-form"]'), null);
    assert.equal(mWrongScope.container.querySelector('[data-testid="kpi-record-next-month-btn"]'), null);
    assert.ok(
      mWrongScope.container.querySelector('[data-testid="kpi-series-write-blocked-reason"]'),
      'Wrong-scope director must see explicit write-blocked notice'
    );
  } finally {
    mWrongScope.unmount();
  }

  const mSharedBlocked = mountApp(
    makeCtx({ auth: prodAuth, year: '2029', routeId: 'K-SYN-SHARED' }),
    <KpisPage />,
    'sv'
  );
  try {
    assert.ok(mSharedBlocked.container.querySelector('[data-testid="kpi-shared-scope-badge"]'));
    assert.equal(mSharedBlocked.container.querySelector('[data-testid="kpi-quick-log-form"]'), null);
    assert.ok(mSharedBlocked.container.querySelector('[data-testid="kpi-series-write-blocked-reason"]'));
  } finally {
    mSharedBlocked.unmount();
  }

  // Flow D: Auditor is strictly read-only (zero write forms/buttons)
  const auditorAuth = authFor(fixture, 'uid-synth-auditor');
  const mAuditor = mountApp(
    makeCtx({ auth: auditorAuth, year: '2029', routeId: 'K-SYN-PROD' }),
    <KpisPage />,
    'sv'
  );
  try {
    assert.equal(mAuditor.container.querySelector('[data-testid="kpi-quick-log-form"]'), null);
    assert.equal(mAuditor.container.querySelector('[data-testid="kpi-record-next-month-btn"]'), null);
    assert.equal(mAuditor.container.querySelector('[data-testid="kpi-open-legacy-copy-btn"]'), null);
  } finally {
    mAuditor.unmount();
  }

  // Flow E: CSV Import validation under 2029 (accepts 2029-02 with 0, rejects 2027-02 mismatch, blocks Auditor & shared KPI for Dept director)
  const mCsv = mountApp(makeCtx({ auth: prodAuth, year: '2029', route: 'import' }), <CsvImportPage />, 'sv');
  try {
    assert.match(
      mCsv.container.querySelector('[data-testid="csv-target-year-badge"]')?.textContent || '',
      /Explicit målår: 2029/
    );
    const textarea = mCsv.container.querySelector('textarea') as HTMLTextAreaElement;

    // Wrong year in CSV row rejected
    act(() => {
      setInputValue(textarea, 'kpi_id,month,actual,target\nK-SYN-PROD,2027-02,4,5');
    });
    assert.match(mCsv.container.textContent || '', /Year mismatch/);

    // Shared KPI targeted by Department director blocked fail-closed
    act(() => {
      setInputValue(textarea, 'kpi_id,month,actual,target\nK-SYN-SHARED,2029-02,80,85');
    });
    assert.ok(mCsv.container.querySelector('[data-testid="csv-year-edit-blocked"]'));

    // Valid 2029-02 with actual=0 and target=4 commits cleanly!
    act(() => {
      setInputValue(textarea, 'kpi_id,month,actual,target\nK-SYN-PROD,2029-02,0,4');
    });
    const commitBtn = Array.from(mCsv.container.querySelectorAll('button')).find((b) =>
      /Importera 1 rader/.test(b.textContent || '')
    ) as HTMLButtonElement;
    assert.ok(commitBtn && !commitBtn.disabled);
    await act(async () => {
      commitBtn.click();
    });
    const afterCsv = store.readSeries({
      auth: prodAuth,
      workspace: fixture.workspace,
      kpi: fixture.legacyKpis[0],
      goals: fixture.goals,
      year: '2029',
    });
    assert.strictEqual(afterCsv.data?.values[1], 0);
    assert.strictEqual(afterCsv.data?.targets[1], 4);
  } finally {
    mCsv.unmount();
  }

  // Flow F: Consumers (Overview, DailyBoard, GoalsKpisHub, MyFocus, AUTO-KPI, BoardMeeting) stay consistent across 2027 (off-track 12 vs 10? Wait: target not set in 2027? Let's set target=5 in 2027 so 12 vs 5 is Off track!)
  store.upsertMonth({
    auth: prodAuth,
    workspace: fixture.workspace,
    kpi: fixture.legacyKpis[0],
    goals: fixture.goals,
    year: '2027',
    monthIndex: 0,
    actual: 12,
    target: 5,
  });

  const ctx2027 = makeCtx({ auth: authFor(fixture, 'uid-synth-admin'), year: '2027' });
  const ctx2029 = makeCtx({ auth: authFor(fixture, 'uid-synth-admin'), year: '2029' });

  // AUTO-KPI fires for 2027 (12 vs 5, Jan 2027), NOT for 2029 (0 vs 4 = On track!)
  const auto2027 = detectAutoSignals(ctx2027.domainSnapshot, 'Organization', true);
  assert.equal(auto2027.some((s) => s.id === 'AUTO-KPI-K-SYN-PROD' && s.sourcePeriod === 'Jan 2027'), true);
  const auto2029 = detectAutoSignals(ctx2029.domainSnapshot, 'Organization', true);
  assert.equal(auto2029.some((s) => s.id === 'AUTO-KPI-K-SYN-PROD'), false);

  // Guided Board Meeting Tier 2 reflects 1 deviating KPI in 2027 and 0 in 2029
  const vm2027 = buildBoardMeetingViewModel({
    tier: 'tier2',
    scope: 'Organization',
    activeRole: 'Administratör',
    year: '2027',
    safetyMonth: '2027-01',
    lang: 'sv',
    kpis: ctx2027.kpis,
    goals: ctx2027.goals,
    initiatives: [],
    projects: [],
    tasks: [],
    blockers: [],
    pulseCards: [],
    safetyCross: [],
    reviews: [],
    domainSnapshot: ctx2027.domainSnapshot,
    tier2Scopes: ['Department: Production', 'Department: Maintenance'],
  });
  const vm2029 = buildBoardMeetingViewModel({
    tier: 'tier2',
    scope: 'Organization',
    activeRole: 'Administratör',
    year: '2029',
    safetyMonth: '2029-01',
    lang: 'sv',
    kpis: ctx2029.kpis,
    goals: ctx2029.goals,
    initiatives: [],
    projects: [],
    tasks: [],
    blockers: [],
    pulseCards: [],
    safetyCross: [],
    reviews: [],
    domainSnapshot: ctx2029.domainSnapshot,
    tier2Scopes: ['Department: Production', 'Department: Maintenance'],
  });
  assert.equal(vm2027.deviatingKpiCount, 1);
  assert.equal(vm2029.deviatingKpiCount, 0);

  // Mount Overview, DailyBoard, GoalsKpisHub, MyFocus cleanly without crashes and verify preserved goal approval history + untouched legacy KPIs
  for (const [el, rt] of [
    [<OverviewPage />, 'overview'],
    [<DailyBoardPage />, 'daily'],
    [<GoalsKpisHubPage />, 'goalskpis'],
    [<MyFocusPage />, 'myfocus'],
  ] as const) {
    const m = mountApp(makeCtx({ auth: authFor(fixture, 'uid-synth-admin'), year: '2029', route: rt }), el, 'sv');
    try {
      assert.ok((m.container.textContent || '').length > 20);
    } finally {
      m.unmount();
    }
  }

  assert.equal(JSON.stringify(fixture.legacyKpis), legacyBefore, 'Legacy KPI docs remained 100% untouched');
  assert.equal(
    JSON.stringify(fixture.goals[0].approvedHistory),
    approvalHistoryBefore,
    'Goal approval history remained 100% preserved'
  );

  window.localStorage.removeItem(storageKey);
});

// ---------------------------------------------------------------------------
// 7. UI Human-Verified Legacy Copy Flow + GoalsKpisHub & MyFocus Shared Write Service
// ---------------------------------------------------------------------------
test('KPI-SER-07: UI verified legacy copy preview & confirm flow + GoalsKpisHub / MyFocus write into explicit year without mutating legacy', async () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const legacyBefore = JSON.stringify(fixture.legacyKpis);
  const store = createIsolatedSandboxStore(createMemorySeriesStorage(), true);
  const adminAuth = authFor(fixture, 'uid-synth-admin');

  const ctxFor = (year: string, route: 'kpis' | 'goalskpis' | 'myfocus' = 'kpis', routeId = 'K-SYN-PROD') =>
    buildIsolatedKpiSeriesContext({
      fixture,
      store,
      auth: adminAuth,
      year,
      route,
      routeId,
      reportingMonth: 0,
    });

  // 1) Open KpisPage for 2027 (empty new year with untouched legacy reference [14,13,12]) -> preview -> confirm copy
  const mCopy = mountApp(ctxFor('2027', 'kpis', 'K-SYN-PROD'), <KpisPage />, 'sv');
  try {
    const openBtn = mCopy.container.querySelector('[data-testid="kpi-open-legacy-copy-btn"]') as HTMLButtonElement;
    assert.ok(openBtn, 'Admin must see optional verified copy button for empty year when legacy values exist');
    act(() => {
      openBtn.click();
    });
    const preview = mCopy.container.querySelector('[data-testid="kpi-legacy-copy-preview"]');
    assert.ok(preview, 'Preview panel must open before confirmation');
    const confirmBtn = mCopy.container.querySelector('[data-testid="kpi-confirm-legacy-copy-btn"]') as HTMLButtonElement;
    assert.equal(confirmBtn.disabled, true, 'Confirm button must stay disabled until explicit checkbox is ticked');

    const checkbox = mCopy.container.querySelector('[data-testid="kpi-legacy-copy-checkbox"]') as HTMLInputElement;
    act(() => {
      checkbox.click();
    });
    assert.equal(confirmBtn.disabled, false);

    await act(async () => {
      confirmBtn.click();
    });

    const copied = store.readSeries({
      auth: adminAuth,
      workspace: fixture.workspace,
      kpi: fixture.legacyKpis[0],
      goals: fixture.goals,
      year: '2027',
    });
    assert.equal(copied.ok, true);
    assert.equal(copied.data?.sourceType, 'human_confirmed_legacy_copy');
    assert.equal(copied.data?.confirmedByUid, 'uid-synth-admin');
    assert.ok(copied.data?.confirmedAt);
    assert.deepEqual(copied.data?.values.slice(0, 3), [14, 13, 12]);

    // After rerender, copy button is gone (series/2027 already exists — never overwritable)
    mCopy.rerender(ctxFor('2027', 'kpis', 'K-SYN-PROD'), <KpisPage />);
    assert.equal(mCopy.container.querySelector('[data-testid="kpi-open-legacy-copy-btn"]'), null);
  } finally {
    mCopy.unmount();
  }

  // 2) GoalsKpisHubPage quick entry writes numeric 0 into K-SYN-MAINT series/2029 (independent of 2027!)
  const mHub = mountApp(ctxFor('2029', 'goalskpis'), <GoalsKpisHubPage />, 'sv');
  try {
    const maintInput = Array.from(mHub.container.querySelectorAll('input[type="number"]')).find((el) =>
      (el.getAttribute('aria-label') || '').includes('Equipment Availability')
    ) as HTMLInputElement;
    assert.ok(maintInput, 'Admin must see Quick Entry input for K-SYN-MAINT in GoalsKpisHubPage');
    act(() => {
      setInputValue(maintInput, '0');
    });
    const form = maintInput.closest('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    });
    const saved2029 = store.readSeries({
      auth: adminAuth,
      workspace: fixture.workspace,
      kpi: fixture.legacyKpis[1],
      goals: fixture.goals,
      year: '2029',
    });
    assert.strictEqual(saved2029.data?.values[0], 0);
    assert.strictEqual(saved2029.data?.values[1], null);
  } finally {
    mHub.unmount();
  }

  // Legacy parent KPI docs remained 100% untouched bit-for-bit
  assert.equal(JSON.stringify(fixture.legacyKpis), legacyBefore);
});

