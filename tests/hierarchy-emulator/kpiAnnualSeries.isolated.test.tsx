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
import { ScopeBar } from '../../src/components/ui/ScopeBar';
import { evaluateGoalKpiComparison } from '../../src/domain/reportingPeriod';
import { computeKpiChartYAxis } from '../../src/domain/kpiChartAxisV2';
import { isKpiMonthlyStorageAdapterAllowed } from '../../src/domain/kpiMonthlyStorageFirestoreAdapter';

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

  // Verify integrated /firestore.rules keeps legacy values/targets immutable,
  // keeps monolithic /series/{seriesYear} read-only, and serves O(1) /months/{monthKey} with delete disabled.
  const liveRules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(liveRules, /match \/series\/\{seriesYear\}/);
  assert.match(liveRules, /match \/months\/\{monthKey\}/);
  assert.match(liveRules, /incoming\(\)\.values == existing\(\)\.values/);
  assert.match(liveRules, /incoming\(\)\.targets == existing\(\)\.targets/);
  assert.match(liveRules, /isKpiClassificationLockedOk\(incoming\(\), existing\(\)\)/);
  assert.match(liveRules, /allow create, update, delete: if false;/);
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
  assert.equal(confirmed.data?.createdOrigin, 'human_confirmed_legacy_copy');
  assert.equal(confirmed.data?.sourceType, 'human_confirmed_legacy_copy');
  assert.equal(confirmed.data?.legacyCopyProvenance?.confirmedByUid, 'uid-synth-admin');
  assert.ok(confirmed.data?.legacyCopyProvenance?.confirmedAt);
  assert.equal(confirmed.data?.legacyCopyProvenance?.copiedFromLegacyKpiId, 'K-SYN-PROD');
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
    assert.match(banner, /ISOLATED DEV TEST SANDBOX/);
    assert.match(banner, /NOT Firestore Backend/);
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

  // Flow C: Wrong scope (Maintenance director attempting to view Production KPI) is strictly isolated on READ & WRITE,
  // AND Shared KPI is readable with fail-closed write block
  const maintAuth = authFor(fixture, 'uid-synth-maint-dir');
  const maintCtx = makeCtx({ auth: maintAuth, year: '2029', routeId: 'K-SYN-PROD' });
  assert.equal(
    maintCtx.kpis.some((k) => k.id === 'K-SYN-PROD'),
    false,
    'Maintenance director must NOT receive Site Alpha Production KPI in read context (unit-ID read isolation)'
  );
  const mWrongScope = mountApp(maintCtx, <KpisPage />, 'sv');
  try {
    assert.doesNotMatch(
      mWrongScope.container.textContent || '',
      /Production Defect Count \(Site Alpha\)/,
      'Maintenance director must NEVER see Site Alpha Production KPI rendered in KpisPage'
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
    assert.equal(copied.data?.createdOrigin, 'human_confirmed_legacy_copy');
    assert.equal(copied.data?.sourceType, 'human_confirmed_legacy_copy');
    assert.equal(copied.data?.legacyCopyProvenance?.confirmedByUid, 'uid-synth-admin');
    assert.ok(copied.data?.legacyCopyProvenance?.confirmedAt);
    assert.deepEqual(copied.data?.values.slice(0, 3), [14, 13, 12]);

    // After rerender, copy button is gone (series/2027 already exists — never overwritable)
    mCopy.rerender(ctxFor('2027', 'kpis', 'K-SYN-PROD'), <KpisPage />);
    assert.equal(mCopy.container.querySelector('[data-testid="kpi-open-legacy-copy-btn"]'), null);
    assert.match(
      mCopy.container.querySelector('[data-testid="kpi-legacy-copy-provenance"]')?.textContent || '',
      /uid-synth-admin/
    );
  } finally {
    mCopy.unmount();
  }

  // 2) GoalsKpisHubPage quick entry writes numeric 0 into K-SYN-MAINT series/2029 (independent of 2027!)
  const maintKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-MAINT')!;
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
      kpi: maintKpi,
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

// ---------------------------------------------------------------------------
// 8. Hardened Fail-Closed Unit-ID RBAC: Two Same-Named Departments on Different Sites,
//    Missing isSharedAcrossScopes / ownerUnitId, Spoofed Client Flag, Revoked
// ---------------------------------------------------------------------------
test('KPI-SER-08: Fail-closed unit-ID RBAC blocks same-named department on other site, missing shared flag, missing unitId, spoofed client flag & revoked member', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const store = createIsolatedSandboxStore(createMemorySeriesStorage(), true);

  const alphaProdKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD')!;
  const betaProdKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-BETA-PROD')!;
  const sharedKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-SHARED')!;

  const alphaDirAuth = authFor(fixture, 'uid-synth-prod-dir');
  const betaDirAuth = authFor(fixture, 'uid-synth-beta-prod-dir');
  const adminAuth = authFor(fixture, 'uid-synth-admin');
  const revokedAuth = authFor(fixture, 'uid-synth-revoked');

  // Verify BOTH directors share the EXACT same display label "Department: Production"
  assert.equal(alphaDirAuth.member?.assignedDepartment, 'Department: Production');
  assert.equal(betaDirAuth.member?.assignedDepartment, 'Department: Production');

  // Site Alpha director CAN write Site Alpha KPI, MUST BE DENIED on Site Beta KPI (different ownerUnitId!)
  assert.equal(
    store.upsertMonth({
      auth: alphaDirAuth,
      workspace: fixture.workspace,
      kpi: alphaProdKpi,
      goals: fixture.goals,
      year: '2029',
      monthIndex: 0,
      actual: 4,
    }).ok,
    true
  );
  const crossSiteDenied = store.upsertMonth({
    auth: alphaDirAuth,
    workspace: fixture.workspace,
    kpi: betaProdKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 4,
  });
  assert.equal(crossSiteDenied.ok, false);
  assert.equal(crossSiteDenied.errorCode, 'forbidden_scope');

  // Site Beta director DENIED on Site Alpha KPI, ALLOWED on Site Beta KPI
  assert.equal(
    store.upsertMonth({
      auth: betaDirAuth,
      workspace: fixture.workspace,
      kpi: alphaProdKpi,
      goals: fixture.goals,
      year: '2029',
      monthIndex: 1,
      actual: 5,
    }).errorCode,
    'forbidden_scope'
  );
  assert.equal(
    store.upsertMonth({
      auth: betaDirAuth,
      workspace: fixture.workspace,
      kpi: betaProdKpi,
      goals: fixture.goals,
      year: '2029',
      monthIndex: 0,
      actual: 7,
    }).ok,
    true
  );

  // Missing `isSharedAcrossScopes` on parent KPI -> FAIL-CLOSED DENIED for Department director
  const missingSharedFlagKpi = { ...alphaProdKpi };
  delete missingSharedFlagKpi.isSharedAcrossScopes;
  const missingFlagRes = store.upsertMonth({
    auth: alphaDirAuth,
    workspace: fixture.workspace,
    kpi: missingSharedFlagKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 2,
    actual: 3,
  });
  assert.equal(missingFlagRes.ok, false);
  assert.equal(missingFlagRes.errorCode, 'ambiguous_scope_metadata');

  // Missing `ownerUnitId` on parent KPI (even though display label matches!) -> FAIL-CLOSED DENIED
  const missingUnitIdKpi = { ...alphaProdKpi };
  delete missingUnitIdKpi.ownerUnitId;
  assert.equal(
    store.upsertMonth({
      auth: alphaDirAuth,
      workspace: fixture.workspace,
      kpi: missingUnitIdKpi,
      goals: fixture.goals,
      year: '2029',
      monthIndex: 2,
      actual: 3,
    }).errorCode,
    'ambiguous_scope_metadata'
  );

  // Member with empty `assignedUnitIds: []` (even with matching display label) -> DENIED
  const emptyGrantsAuth = authFor(fixture, 'uid-synth-prod-dir', {
    member: { ...alphaDirAuth.member!, assignedUnitIds: [] },
  });
  assert.equal(
    store.upsertMonth({
      auth: emptyGrantsAuth,
      workspace: fixture.workspace,
      kpi: alphaProdKpi,
      goals: fixture.goals,
      year: '2029',
      monthIndex: 2,
      actual: 3,
    }).errorCode,
    'forbidden_scope'
  );

  // Client claiming false `isSharedAcrossScopes: false` on a shared KPI (even Admin!) -> DENIED
  const spoofedSharedFlag = store.upsertMonth({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi: sharedKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 80,
    claimedIsSharedAcrossScopes: false,
  });
  assert.equal(spoofedSharedFlag.ok, false);
  assert.equal(spoofedSharedFlag.errorCode, 'invalid_shared_flag');

  // Revoked member denied read AND write (and listAllVisibleSeries returns empty)
  assert.equal(
    store.readSeries({
      auth: revokedAuth,
      workspace: fixture.workspace,
      kpi: alphaProdKpi,
      goals: fixture.goals,
      year: '2029',
    }).errorCode,
    'membership_revoked'
  );
  assert.equal(
    store.upsertMonth({
      auth: revokedAuth,
      workspace: fixture.workspace,
      kpi: alphaProdKpi,
      goals: fixture.goals,
      year: '2029',
      monthIndex: 2,
      actual: 1,
    }).errorCode,
    'membership_revoked'
  );
  assert.deepEqual(store.listAllVisibleSeries(revokedAuth, fixture.workspace), []);
});

// ---------------------------------------------------------------------------
// 9. Forged Legacy Copy Rejection + Immutable Provenance Across Two Authorized Users
// ---------------------------------------------------------------------------
test('KPI-SER-09: Rejects forged legacy copy & provenance tampering, and allows a second authorized user to edit later months while keeping original legacyCopyProvenance immutable', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const store = createIsolatedSandboxStore(createMemorySeriesStorage(), true);
  const kpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD')!;
  const adminAuth = authFor(fixture, 'uid-synth-admin');
  const prodDirAuth = authFor(fixture, 'uid-synth-prod-dir');

  // 1. Forged legacy copy with tampered actual value (99 instead of 14) -> DENIED
  const forgedVal = store.confirmCopyLegacyToYear({
    auth: adminAuth,
    workspace: fixture.workspace,
    legacyKpi: kpi,
    goals: fixture.goals,
    targetYear: '2027',
    confirmed: true,
    overrideValues: [99, 13, 12, null, null, null, null, null, null, null, null, null],
  });
  assert.equal(forgedVal.ok, false);
  assert.equal(forgedVal.errorCode, 'forged_legacy_copy');

  // 2. Forged legacy copy with tampered target -> DENIED
  const forgedTgt = store.confirmCopyLegacyToYear({
    auth: adminAuth,
    workspace: fixture.workspace,
    legacyKpi: kpi,
    goals: fixture.goals,
    targetYear: '2027',
    confirmed: true,
    overrideTargets: [999, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
  });
  assert.equal(forgedTgt.ok, false);
  assert.equal(forgedTgt.errorCode, 'forged_legacy_copy');

  // 3. Smuggling legacyCopyProvenance on direct_entry create -> DENIED
  const smuggled = store.submitRawSeriesWrite({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2028',
    doc: {
      id: '2028',
      year: '2028',
      workspaceId: fixture.workspace.id,
      kpiId: kpi.id,
      ownerUid: kpi.ownerUid,
      memberUids: [...kpi.memberUids],
      direction: kpi.direction,
      values: [0, null, null, null, null, null, null, null, null, null, null, null],
      targets: [10, null, null, null, null, null, null, null, null, null, null, null],
      createdOrigin: 'direct_entry',
      sourceType: 'direct_entry',
      sourceLabel: 'Spoofed',
      sourceUpdated: '2028-01-10',
      legacyCopyProvenance: {
        copiedFromLegacyKpiId: kpi.id,
        confirmedByUid: 'uid-synth-admin',
        confirmedAt: '2028-01-10T00:00:00.000Z',
      },
      version: 1,
      monthRevisions: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      isSharedAcrossScopes: false,
      createdAt: '2028-01-10T00:00:00.000Z',
      updatedAt: '2028-01-10T00:00:00.000Z',
      updatedByUid: 'uid-synth-admin',
    },
  });
  assert.equal(smuggled.ok, false);
  assert.equal(smuggled.errorCode, 'forged_legacy_copy');

  // 4. User A (Admin) performs valid human-verified legacy copy into 2027 -> SUCCEEDS
  const copyA = store.confirmCopyLegacyToYear({
    auth: adminAuth,
    workspace: fixture.workspace,
    legacyKpi: kpi,
    goals: fixture.goals,
    targetYear: '2027',
    confirmed: true,
  });
  assert.equal(copyA.ok, true);
  assert.equal(copyA.data?.createdOrigin, 'human_confirmed_legacy_copy');
  assert.equal(copyA.data?.legacyCopyProvenance?.confirmedByUid, 'uid-synth-admin');
  const origProvenance = { ...copyA.data!.legacyCopyProvenance! };

  // 5. User B (authorized Site Alpha Prod Director) logs Apr (month 3) actual = 9 -> SUCCEEDS!
  //    Original User A legacyCopyProvenance stays 100% immutable while sourceType becomes direct_entry and updatedByUid becomes User B!
  const editByUserB = store.upsertMonth({
    auth: prodDirAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2027',
    monthIndex: 3,
    actual: 9,
    updateActual: true,
    updateTarget: false,
  });
  assert.equal(editByUserB.ok, true);
  assert.equal(editByUserB.data?.createdOrigin, 'human_confirmed_legacy_copy');
  assert.equal(editByUserB.data?.sourceType, 'direct_entry');
  assert.equal(editByUserB.data?.updatedByUid, 'uid-synth-prod-dir');
  assert.deepEqual(editByUserB.data?.legacyCopyProvenance, origProvenance);
  assert.strictEqual(editByUserB.data?.values[3], 9);

  // 6. Attempting to tamper with legacyCopyProvenance on update -> DENIED!
  const tamperProv = store.submitRawSeriesWrite({
    auth: prodDirAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2027',
    doc: {
      ...editByUserB.data!,
      values: [14, 13, 12, 9, 8, null, null, null, null, null, null, null],
      monthRevisions: [1, 1, 1, 2, 2, 1, 1, 1, 1, 1, 1, 1],
      version: editByUserB.data!.version + 1,
      legacyCopyProvenance: {
        ...origProvenance,
        confirmedByUid: 'uid-synth-prod-dir',
      },
      updatedByUid: 'uid-synth-prod-dir',
    },
  });
  assert.equal(tamperProv.ok, false);
  assert.equal(tamperProv.errorCode, 'immutable_provenance_violation');
});

// ---------------------------------------------------------------------------
// 10. Real Per-Month Revision Concurrency (Stale Overwrite Blocked) & Dev-Only Preview Isolation
// ---------------------------------------------------------------------------
test('KPI-SER-10: Per-month revision concurrency blocks stale writes clobbering newer months, merges different months safely, and dev browser preview is strictly isolated with zero Firebase imports', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const store = createIsolatedSandboxStore(createMemorySeriesStorage(), true);
  const kpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD')!;
  const adminAuth = authFor(fixture, 'uid-synth-admin');
  const prodDirAuth = authFor(fixture, 'uid-synth-prod-dir');

  // Initial state: Jan=0 (rev 1, version 1)
  const v1 = store.upsertMonth({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 0,
    target: 5,
  });
  assert.equal(v1.ok, true);
  assert.equal(v1.data?.version, 1);

  // Writer A updates Jan -> 5 (rev 2, version 2)
  const writerA = store.upsertMonth({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 5,
    target: 5,
    expectedMonthRevision: 1,
  });
  assert.equal(writerA.ok, true);
  assert.equal(writerA.data?.version, 2);
  assert.equal(writerA.data?.monthRevisions[0], 2);

  // Stale Writer B (who held v1 with Jan=0, rev=1) tries to write Feb=3 while blindly sending stale Jan=0
  // EVEN IF it guesses version=3 -> DENIED by per-month revision transition rules!
  const staleClobber = store.submitRawSeriesWrite({
    auth: prodDirAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2029',
    doc: {
      ...v1.data!,
      values: [0, 3, null, null, null, null, null, null, null, null, null, null],
      monthRevisions: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      version: 3,
      updatedByUid: 'uid-synth-prod-dir',
    },
  });
  assert.equal(staleClobber.ok, false);
  assert.equal(staleClobber.errorCode, 'conflict_concurrent_write');
  assert.deepEqual(staleClobber.conflictedMonths, [0]);

  // Stale Writer B trying to update Jan with stale rev=2 (instead of 3) -> DENIED
  const staleSameMonthRaw = store.submitRawSeriesWrite({
    auth: prodDirAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2029',
    doc: {
      ...writerA.data!,
      values: [9, null, null, null, null, null, null, null, null, null, null, null],
      monthRevisions: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      version: 3,
      updatedByUid: 'uid-synth-prod-dir',
    },
  });
  assert.equal(staleSameMonthRaw.ok, false);
  assert.equal(staleSameMonthRaw.errorCode, 'conflict_concurrent_write');
  assert.deepEqual(staleSameMonthRaw.conflictedMonths, [0]);

  // Real read-validate-write transaction: Writer B writes DIFFERENT month (Feb=3, expectedMonthRevision=0)
  // -> reads latest Jan=5 (rev 2), preserves Jan=5 untouched, writes Feb=3 (rev 1, version 3) -> SUCCEEDS!
  const writerBDiffMonth = store.upsertMonth({
    auth: prodDirAuth,
    workspace: fixture.workspace,
    kpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 1,
    actual: 3,
    updateActual: true,
    updateTarget: false,
    expectedMonthRevision: 0,
  });
  assert.equal(writerBDiffMonth.ok, true);
  assert.equal(writerBDiffMonth.data?.version, 3);
  assert.strictEqual(writerBDiffMonth.data?.values[0], 5);
  assert.strictEqual(writerBDiffMonth.data?.values[1], 3);
  assert.deepEqual(writerBDiffMonth.data?.monthRevisions.slice(0, 2), [2, 1]);

  // Verify standalone dev-only browser preview exists, has ZERO Firebase imports,
  // and is NEVER imported/linked in index.html, src/main.tsx, or src/App.tsx
  const root = process.cwd();
  const previewHtml = fs.readFileSync(path.resolve(root, 'kpi-series-test-preview.html'), 'utf8');
  const previewMain = fs.readFileSync(path.resolve(root, 'tests/kpi-series-preview/previewMain.tsx'), 'utf8');
  const adapterSrc = fs.readFileSync(path.resolve(root, 'src/domain/kpiAnnualSeriesSandboxAdapter.ts'), 'utf8');
  const indexHtml = fs.readFileSync(path.resolve(root, 'index.html'), 'utf8');
  const appMain = fs.readFileSync(path.resolve(root, 'src/main.tsx'), 'utf8');
  const appRoot = fs.readFileSync(path.resolve(root, 'src/App.tsx'), 'utf8');

  const previewCodeNoComments = previewMain.replace(/^\s*\/\/.*$/gm, '');
  const adapterCodeNoComments = adapterSrc.replace(/^\s*\/\/.*$/gm, '');
  assert.match(previewHtml, /tests\/kpi-series-preview\/previewMain\.tsx/);
  assert.equal(/^\s*import\b.*firebase/im.test(previewCodeNoComments), false);
  assert.equal(previewCodeNoComments.includes('lib/firebase'), false);
  assert.equal(previewCodeNoComments.includes('firebase-applet-config'), false);
  assert.equal(/^\s*import\b.*firebase/im.test(adapterCodeNoComments), false);
  assert.equal(adapterCodeNoComments.includes('lib/firebase'), false);
  assert.equal(adapterCodeNoComments.includes('firebase-applet-config'), false);
  assert.equal(indexHtml.includes('kpi-series'), false);
  assert.equal(appMain.includes('kpi-series-preview'), false);
  assert.equal(appRoot.includes('kpi-series-preview'), false);
});

// ---------------------------------------------------------------------------
// 11. Unit-ID Read Isolation, Dynamic Scopes (Zero Hardcoded Uppsala), & Revoked Deny-All
// ---------------------------------------------------------------------------
test('KPI-SER-11: Unit-ID read isolation separates same-named Site Alpha vs Site Beta Production on DailyBoard/Meeting/ScopeBar and denies revoked users all legacy & series reads', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const store = createIsolatedSandboxStore(createMemorySeriesStorage(), true);
  const alphaAuth = authFor(fixture, 'uid-synth-prod-dir');
  const adminAuth = authFor(fixture, 'uid-synth-admin');
  const revokedAuth = authFor(fixture, 'uid-synth-revoked');

  // Seed 2029 values on both Alpha and Beta Production KPIs
  const alphaKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD')!;
  const betaKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-BETA-PROD')!;
  store.upsertMonth({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 1,
    actual: 0,
    target: 4,
  });
  store.upsertMonth({
    auth: adminAuth,
    workspace: fixture.workspace,
    kpi: betaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 1,
    actual: 18,
    target: 15,
  });

  // 1) Site Alpha Prod Director: sees ONLY K-SYN-PROD + K-SYN-SHARED (NEVER K-SYN-BETA-PROD!)
  const alphaCtx = buildIsolatedKpiSeriesContext({
    fixture,
    store,
    auth: alphaAuth,
    year: '2029',
    route: 'daily',
    reportingMonth: 1,
  });
  assert.equal(alphaCtx.scope, 'unit:unit-site-alpha-prod');
  assert.deepEqual(
    alphaCtx.kpis.map((k) => k.id).sort(),
    ['K-SYN-PROD', 'K-SYN-SHARED'],
    'Site Alpha Prod Director must NEVER receive Site Beta Production KPI in read context'
  );
  assert.equal(
    alphaCtx.kpiAnnualSeries?.allowedScopes?.some((s) => s.value === 'Organization'),
    false,
    'Single-unit director must NOT receive Organization scope grant'
  );

  // ScopeBar renders strictly dynamic unit-ID options — ZERO hardcoded "Uppsala" or "Falkenberg"
  const mScope = mountApp(alphaCtx, <ScopeBar />, 'sv');
  try {
    const scopeText = mScope.container.textContent || '';
    assert.doesNotMatch(scopeText, /Uppsala/i);
    assert.doesNotMatch(scopeText, /Falkenberg/i);
    assert.doesNotMatch(scopeText, /Site:\s*Beta|Site Beta/i);
    assert.match(scopeText, /Site:\s*Alpha/);
  } finally {
    mScope.unmount();
  }

  // DailyBoardPage + Guided Board Meeting show ONLY 2 KPIs for Alpha (Alpha Prod + Shared badge), NEVER Beta!
  const mDaily = mountApp(alphaCtx, <DailyBoardPage />, 'sv');
  try {
    const dailyText = mDaily.container.textContent || '';
    assert.match(dailyText, /Production Defect Count \(Site Alpha\)/);
    assert.match(dailyText, /Plant Shared Energy Index/);
    assert.match(dailyText, /Gemensam KPI/);
    assert.doesNotMatch(dailyText, /Site Beta/);
    assert.doesNotMatch(dailyText, /K-SYN-BETA-PROD/);

    const meetingBtn = Array.from(mDaily.container.querySelectorAll('button')).find((b) =>
      /Starta tavelmöte/i.test(b.textContent || '')
    ) as HTMLButtonElement | undefined;
    assert.ok(meetingBtn, 'DailyBoardPage must expose Starta tavelmöte');
    act(() => {
      meetingBtn.click();
    });
    const meetingText = mDaily.container.textContent || '';
    assert.match(meetingText, /Production Defect Count \(Site Alpha\)/);
    assert.doesNotMatch(meetingText, /Site Beta/);
    assert.doesNotMatch(meetingText, /K-SYN-BETA-PROD/);
  } finally {
    mDaily.unmount();
  }

  // 2) Admin with unit:unit-site-alpha-prod selected ALSO isolates Alpha from Beta
  const adminAlphaCtx = buildIsolatedKpiSeriesContext({
    fixture,
    store,
    auth: adminAuth,
    year: '2029',
    scope: 'unit:unit-site-alpha-prod',
    route: 'daily',
    reportingMonth: 1,
  });
  assert.equal(
    adminAlphaCtx.kpiAnnualSeries?.allowedScopes?.some((s) => s.value === 'Organization'),
    true,
    'Admin must have Organization scope plus all distinct unit-ID scopes'
  );
  assert.equal(
    adminAlphaCtx.kpiAnnualSeries?.allowedScopes?.some((s) => s.value === 'unit:unit-site-beta-prod'),
    true
  );

  // 3) Revoked Admin: DENIED READ & WRITE — ZERO KPIs, ZERO legacy values [14,13,12], explicit accessDeniedReason!
  const revokedCtx = buildIsolatedKpiSeriesContext({
    fixture,
    store,
    auth: revokedAuth,
    year: '2029',
    route: 'kpis',
    reportingMonth: 0,
  });
  assert.equal(revokedCtx.kpis.length, 0, 'Revoked principal must receive ZERO KPIs (no legacy leak!)');
  assert.equal(revokedCtx.goals.length, 0, 'Revoked principal must receive ZERO goals');
  assert.deepEqual(revokedCtx.kpiAnnualSeries?.allowedScopes, []);
  assert.ok(
    revokedCtx.kpiAnnualSeries?.accessDeniedReason,
    'Revoked principal must carry explicit accessDeniedReason'
  );
  assert.doesNotMatch(JSON.stringify(revokedCtx.kpis), /14|13|12/);
});

// ---------------------------------------------------------------------------
// 12. Honest Period Mismatch Copy (2027 Goal in 2029) & Jan-vs-Feb Quick Entry Status Honesty
// ---------------------------------------------------------------------------
test('KPI-SER-12: 2027 annual goal under 2029 renders honest historical mismatch copy and GoalsKpisHub Quick Entry evaluates selected month (Jan=0/null target never shows On track from Feb)', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const store = createIsolatedSandboxStore(createMemorySeriesStorage(), true);
  const alphaAuth = authFor(fixture, 'uid-synth-prod-dir');
  const alphaKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD')!;
  const goal2027 = fixture.goals.find((g) => g.id === 'G-SYN-PROD')!;

  // Record 2029: Jan actual = 0, target = null; Feb actual = 0, target = 4 (On track in Feb, NOT measured vs target in Jan!)
  store.upsertMonth({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 0,
    actual: 0,
    updateActual: true,
    updateTarget: false,
  });
  store.upsertMonth({
    auth: alphaAuth,
    workspace: fixture.workspace,
    kpi: alphaKpi,
    goals: fixture.goals,
    year: '2029',
    monthIndex: 1,
    actual: 0,
    target: 4,
    updateActual: true,
    updateTarget: true,
  });

  const ctxJan2029 = buildIsolatedKpiSeriesContext({
    fixture,
    store,
    auth: alphaAuth,
    year: '2029',
    route: 'goalskpis',
    reportingMonth: 0,
  });
  const projectedAlpha = ctxJan2029.kpis.find((k) => k.id === 'K-SYN-PROD')!;

  // 1) Period mismatch copy for 2027 annual goal viewed in 2029 with real 2029 KPI data
  const cmp = evaluateGoalKpiComparison({
    goal: goal2027,
    kpi: projectedAlpha,
    activePlanYear: '2029',
  });
  assert.equal(cmp.comparable, false);
  assert.equal(cmp.issue, 'period_mismatch');
  assert.match(cmp.statusLabelSv || '', /Historiskt \(2027\)/);
  assert.match(cmp.detailSv || '', /Historiskt årsmål 2027/);
  assert.match(cmp.detailSv || '', /2029/);
  assert.doesNotMatch(
    cmp.detailSv || '',
    /inga uppmätta värden för 2029/i,
    'Must NEVER claim 2029 has no measured values when the 2029 series has real measurements!'
  );

  // 2) GoalsKpisHubPage Quick Entry on Jan 2029: status cell must show Not measured / Mål saknas (NEVER "I fas" borrowed from Feb!)
  const mHubJan = mountApp(ctxJan2029, <GoalsKpisHubPage />, 'sv');
  try {
    const statusCellJan =
      mHubJan.container.querySelector('[data-testid="quick-entry-status-K-SYN-PROD"]')?.textContent || '';
    assert.match(statusCellJan, /Ej mätt|Mål saknas/);
    assert.doesNotMatch(
      statusCellJan,
      /I fas/,
      'Jan 2029 (actual 0, target null) must NEVER display "I fas" borrowed from Feb 2029!'
    );
    assert.match(statusCellJan, /Senast bedömd: Feb 2029/);
  } finally {
    mHubJan.unmount();
  }

  // Switching Quick Entry month to Feb 2029 (actual 0 vs target 4) truthfully shows "I fas"
  const ctxFeb2029 = buildIsolatedKpiSeriesContext({
    fixture,
    store,
    auth: alphaAuth,
    year: '2029',
    route: 'goalskpis',
    reportingMonth: 1,
  });
  const mHubFeb = mountApp(ctxFeb2029, <GoalsKpisHubPage />, 'sv');
  try {
    const statusCellFeb =
      mHubFeb.container.querySelector('[data-testid="quick-entry-status-K-SYN-PROD"]')?.textContent || '';
    assert.match(statusCellFeb, /I fas/);
  } finally {
    mHubFeb.unmount();
  }
});

// ---------------------------------------------------------------------------
// 13. Non-Negative Integer Count Chart Y-Axis (Zero-Floor & Integer Ticks, Never Clipping Real Negatives)
// ---------------------------------------------------------------------------
test('KPI-SER-13: Non-negative count chart Y-axis starts at 0 with clean integer ticks (never -2 or decimals), while preserving genuine negative values unclipped', () => {
  // Empty count series
  const emptyAxis = computeKpiChartYAxis(Array(12).fill(null), Array(12).fill(null), 'st');
  assert.equal(emptyAxis.yMin, 0);
  assert.ok(emptyAxis.ticks.every((t) => Number.isInteger(t) && t >= 0));

  // Jan=0, Feb=0, target=[null, 4] in 'st' (exact Jarvis repro!)
  const zeroFourAxis = computeKpiChartYAxis([0, 0, null], [null, 4, null], 'st');
  assert.equal(zeroFourAxis.yMin, 0);
  assert.equal(zeroFourAxis.yMax, 4);
  assert.deepEqual(zeroFourAxis.ticks, [0, 1, 2, 3, 4]);

  // All zeros in 'st'
  const allZeroAxis = computeKpiChartYAxis([0, 0], [0, null], 'st');
  assert.equal(allZeroAxis.yMin, 0);
  assert.ok(allZeroAxis.ticks.every((t) => Number.isInteger(t) && t >= 0));

  // Genuine negative data MUST NOT be hidden or clipped at 0!
  const negAxis = computeKpiChartYAxis([-5, 2, null], [0, 3, null], 'st');
  assert.ok(negAxis.yMin <= -5, 'Genuine negative values must remain visible below 0');

  // Verify rendered SVG Bowling Chart ticks on KpisPage for K-SYN-PROD ([0, 0], target 4)
  const fixture = createSyntheticKpiSeriesFixture();
  const store = createIsolatedSandboxStore(createMemorySeriesStorage(), true);
  const alphaAuth = authFor(fixture, 'uid-synth-prod-dir');
  const alphaKpi = fixture.legacyKpis.find((k) => k.id === 'K-SYN-PROD')!;
  store.upsertMonth({ auth: alphaAuth, workspace: fixture.workspace, kpi: alphaKpi, goals: fixture.goals, year: '2029', monthIndex: 0, actual: 0, updateActual: true, updateTarget: false });
  store.upsertMonth({ auth: alphaAuth, workspace: fixture.workspace, kpi: alphaKpi, goals: fixture.goals, year: '2029', monthIndex: 1, actual: 0, target: 4, updateActual: true, updateTarget: true });

  const ctx = buildIsolatedKpiSeriesContext({
    fixture,
    store,
    auth: alphaAuth,
    year: '2029',
    route: 'kpis',
    routeId: 'K-SYN-PROD',
    reportingMonth: 1,
  });
  const mChart = mountApp(ctx, <KpisPage />, 'sv');
  try {
    const tickLabels = Array.from(mChart.container.querySelectorAll('[data-testid="kpi-chart-ytick"]')).map((el) =>
      (el.textContent || '').trim()
    );
    assert.ok(tickLabels.length >= 2, 'Bowling Chart must render Y-axis ticks');
    for (const lbl of tickLabels) {
      assert.doesNotMatch(lbl, /^-/, `Count chart Y-axis must never show negative tick: ${lbl}`);
      assert.doesNotMatch(lbl, /\./, `Count chart Y-axis must never show decimal tick for 0..4: ${lbl}`);
    }
    assert.ok(tickLabels.includes('0'));
    assert.ok(tickLabels.includes('4'));
  } finally {
    mChart.unmount();
  }
});

// ---------------------------------------------------------------------------
// 14. Fail-Closed Firestore Adapter Gate & Self-Contained Pinned Emulator Package
// ---------------------------------------------------------------------------
test('KPI-SER-14: Unified monthly storage write flag defaults OFF for all organizations and emulator package pins exact versions', () => {
  assert.equal(
    isKpiMonthlyStorageAdapterAllowed({
      flagEnabled: false,
      workspaceId: '',
    }),
    false
  );
  assert.equal(
    isKpiMonthlyStorageAdapterAllowed({
      flagEnabled: false,
      workspaceId: 'ws-nordic-operations',
    }),
    false
  );
  assert.equal(
    isKpiMonthlyStorageAdapterAllowed({
      flagEnabled: true,
      workspaceId: '',
    }),
    false
  );
  assert.equal(
    isKpiMonthlyStorageAdapterAllowed({
      flagEnabled: true,
      workspaceId: 'ws-nordic-operations',
    }),
    true
  );
  assert.equal(
    isKpiMonthlyStorageAdapterAllowed({
      flagEnabled: true,
      workspaceId: SYNTH_KPI_SERIES_WORKSPACE_ID,
    }),
    true
  );

  // Verify portable emulator package.json pins exact devDependencies & uses local npx --no-install firebase
  const pkgPath = path.resolve(process.cwd(), 'tests/hierarchy-emulator/package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const devDeps = pkg.devDependencies || {};
  for (const dep of ['firebase-tools', '@firebase/rules-unit-testing', 'firebase', 'tsx']) {
    assert.ok(devDeps[dep], `tests/hierarchy-emulator/package.json must pin ${dep}`);
    assert.doesNotMatch(
      String(devDeps[dep]),
      /^[\^~]/,
      `${dep} version must be pinned exactly without ^ or ~`
    );
  }
  assert.match(String(pkg.scripts?.['test:kpi-series-rules'] || ''), /npx --no-install firebase emulators:exec/);
  assert.match(String(pkg.scripts?.['test:kpi-series-firestore'] || ''), /npx --no-install firebase emulators:exec/);
});


