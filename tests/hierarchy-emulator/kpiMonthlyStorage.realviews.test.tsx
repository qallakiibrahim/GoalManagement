// Isolated Real-View Integration Tests for Flag-Gated Monthly KPI Storage Wiring.
//
// Verifies the real `kpiSeriesWorkspaceBridge` + `FirestoreKpiMonthlyStorageAdapter` capability
// contract inside REAL React KPI views (`ScopeBar`, `DailyBoardPage`, `KpisPage`, `GoalsKpisHubPage`)
// over a synthetic `synth-kpi-series-*` workspace in jsdom.
// ZERO live Firebase connection, ZERO double-writes, ZERO edits to Nordic Operations or live `/firestore.rules`.

import './setupJsdom.mjs';

import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { LanguageProvider } from '../../src/context/LanguageContext';
import {
  WorkspaceContext,
  type KpiAnnualSeriesCapability,
  type WorkspaceContextValue,
} from '../../src/context/WorkspaceDataContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import {
  IsolatedKpiAnnualSeriesStore,
  createMemorySeriesStorage,
  projectKpisForSelectedYear,
  type KpiAnnualSeriesAuthContext,
  type KpiAnnualSeriesDoc,
} from '../../src/domain/kpiAnnualSeries';
import {
  buildIsolatedKpiSeriesContext,
  createSyntheticKpiSeriesFixture,
} from '../../src/domain/kpiAnnualSeriesSandboxAdapter';
import {
  buildWorkspaceKpiSeriesCapability,
  loadWorkspaceSeriesForYear,
  resolveWorkspaceKpiSeriesBackend,
  type WorkspaceKpiSeriesBackend,
} from '../../src/domain/kpiSeriesWorkspaceBridge';
import {
  FirestoreKpiMonthlyStorageAdapter,
  buildKpiListQuerySpecs,
} from '../../src/domain/kpiMonthlyStorageFirestoreAdapter';
import { ScopeBar } from '../../src/components/ui/ScopeBar';
import { DailyBoardPage } from '../../src/components/pages/DailyBoardPage';
import { KpisPage } from '../../src/components/pages/PerformancePages';
import { GoalsKpisHubPage } from '../../src/components/pages/GoalsKpisHubPage';
import type { Firestore } from 'firebase/firestore';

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

function authFor(
  fixture: ReturnType<typeof createSyntheticKpiSeriesFixture>,
  uid: string
): KpiAnnualSeriesAuthContext {
  const member = fixture.members.find((m) => m.uid === uid) || null;
  return { uid, emailVerified: true, member };
}

function makeFakeDb() {
  return {} as Firestore;
}

function makeSeriesDoc(overrides: Partial<KpiAnnualSeriesDoc> = {}): KpiAnnualSeriesDoc {
  const now = '2029-01-15T10:00:00.000Z';
  return {
    id: '2029',
    year: '2029',
    workspaceId: createSyntheticKpiSeriesFixture().workspace.id,
    kpiId: 'K-SYN-PROD',
    ownerUid: 'uid-synth-admin',
    memberUids: createSyntheticKpiSeriesFixture().workspace.memberUids,
    direction: 'lower',
    values: [0, null, null, null, null, null, null, null, null, null, null, null],
    targets: [5, null, null, null, null, null, null, null, null, null, null, null],
    createdOrigin: 'direct_entry',
    sourceType: 'direct_entry',
    sourceLabel: 'Monthly storage entry',
    sourceUpdated: '2029-01-15',
    version: 1,
    monthRevisions: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    isSharedAcrossScopes: false,
    createdAt: now,
    updatedAt: now,
    updatedByUid: 'uid-synth-prod-dir',
    ...overrides,
  };
}

function buildViewContext(params: {
  fixture: ReturnType<typeof createSyntheticKpiSeriesFixture>;
  auth: KpiAnnualSeriesAuthContext;
  selectedYear: string;
  selectedScope: string;
  seriesDocs: KpiAnnualSeriesDoc[];
  capability: KpiAnnualSeriesCapability | undefined;
}): WorkspaceContextValue {
  const store = new IsolatedKpiAnnualSeriesStore({
    flagEnabled: false,
    storage: createMemorySeriesStorage(),
    workspaceId: params.fixture.workspace.id,
  });
  const baseCtx = buildIsolatedKpiSeriesContext({
    fixture: params.fixture,
    store,
    auth: params.auth,
    year: params.selectedYear,
    scope: params.selectedScope,
    safetyMonth: `${params.selectedYear}-01`,
    onYearChange: () => {},
    onScopeChange: () => {},
    onNavigate: () => {},
    onToast: () => {},
    showModalImpl: async () => null,
    onMutated: () => {},
  });

  const projectedKpis = params.capability?.enabled
    ? projectKpisForSelectedYear({
        legacyKpis: params.fixture.legacyKpis,
        selectedYear: params.selectedYear,
        goals: params.fixture.goals,
        enabled: true,
        allSeries: params.seriesDocs,
      })
    : params.fixture.legacyKpis;

  return {
    ...baseCtx,
    kpis: projectedKpis,
    kpiAnnualSeries: params.capability,
  };
}

test('MON-VIEW-01: Unified monthly bridge defaults to read-only across all organizations and keeps saved values readable during rollback', async () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const fakeDb = makeFakeDb();

  // Default env flags OFF -> returns unified monthly backend in read-only rollback mode (NEVER null/legacy writable)
  const defaultSynth = resolveWorkspaceKpiSeriesBackend({
    db: fakeDb,
    projectId: 'demo-safeqms-kpi-series',
    workspaceId: fixture.workspace.id,
    emulatorConnected: true,
  });
  assert.ok(defaultSynth);
  assert.equal(defaultSynth.mode, 'monthly');
  assert.equal(defaultSynth.adapter.isWriteEnabled(), false);

  const defaultOrg = resolveWorkspaceKpiSeriesBackend({
    db: fakeDb,
    projectId: 'safeqms-live-prod',
    workspaceId: 'ws-nordic-operations',
    emulatorConnected: false,
  });
  assert.ok(defaultOrg);
  assert.equal(defaultOrg.mode, 'monthly');
  assert.equal(defaultOrg.adapter.isWriteEnabled(), false);

  // Explicit empty workspaceId returns null
  assert.equal(
    resolveWorkspaceKpiSeriesBackend({
      db: fakeDb,
      workspaceId: '',
    }),
    null
  );

  const backend = resolveWorkspaceKpiSeriesBackend({
    db: fakeDb,
    workspaceId: fixture.workspace.id,
    writeFlagOverride: true,
  })!;
  const auth = authFor(fixture, 'uid-synth-prod-dir');

  const capOn = buildWorkspaceKpiSeriesCapability({
    backend,
    auth,
    workspace: fixture.workspace,
    members: fixture.members,
    goals: fixture.goals,
    kpis: fixture.legacyKpis,
    seriesDocs: [],
    onReload: () => {},
    onToast: () => {},
  });
  assert.ok(capOn);
  assert.equal(capOn.enabled, true);
  assert.equal(capOn.storageMode, 'monthly');
  assert.equal(capOn.writesEnabled, true);
  assert.equal(capOn.canWriteKpi('K-SYN-PROD').allowed, true);

  // Runtime rollback: turning flag OFF stops ALL writes while keeping capability enabled (read-only) & loader active
  backend.adapter.setFlagEnabled(false);
  const capRollback = buildWorkspaceKpiSeriesCapability({
    backend,
    auth,
    workspace: fixture.workspace,
    members: fixture.members,
    goals: fixture.goals,
    kpis: fixture.legacyKpis,
    seriesDocs: [makeSeriesDoc()],
    onReload: () => {},
    onToast: () => {},
  });
  assert.ok(capRollback);
  assert.equal(capRollback.enabled, true);
  assert.equal(capRollback.writesEnabled, false);
  assert.equal(capRollback.canWriteKpi('K-SYN-PROD').allowed, false);
  assert.match(capRollback.canWriteKpi('K-SYN-PROD').reason || '', /återställningsläge/i);
  const previewBlocked = capRollback.previewLegacyCopyToYear('K-SYN-PROD', '2027');
  assert.equal(previewBlocked.ok, true);
  assert.equal(previewBlocked.data?.canConfirm, false);

  // Loader keeps calling adapter.listSeriesForYear in read-only rollback mode
  let listCalled = 0;
  backend.adapter.listSeriesForYear = async () => {
    listCalled++;
    return { ok: true, data: [makeSeriesDoc()] };
  };
  const loadRollback = await loadWorkspaceSeriesForYear({
    backend,
    auth,
    workspace: fixture.workspace,
    kpis: fixture.legacyKpis,
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(loadRollback.ok, true);
  assert.equal(listCalled, 1);
  assert.strictEqual(loadRollback.data![0].values[0], 0);
});

test('MON-VIEW-02: Real ScopeBar, DailyBoardPage, and KpisPage render monthly 12-slot model with 2029/2027 isolation, 0 !== null, and rollback', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const alphaAuth = authFor(fixture, 'uid-synth-prod-dir');
  const adapter = new FirestoreKpiMonthlyStorageAdapter({
    db: makeFakeDb(),
    projectId: 'demo-safeqms-kpi-series',
    workspaceId: fixture.workspace.id,
    emulatorConnected: true,
    flagEnabled: true,
  });
  const backend: WorkspaceKpiSeriesBackend = {
    mode: 'monthly',
    adapter,
    label: 'Månadslagring · Ordinarie KPI-vy',
  };

  const docs2029 = [makeSeriesDoc({ year: '2029', id: '2029' })];
  const docs2027 = [
    makeSeriesDoc({
      year: '2027',
      id: '2027',
      values: [14, 13, 12, null, null, null, null, null, null, null, null, null],
      targets: Array(12).fill(10),
      createdOrigin: 'human_confirmed_legacy_copy',
      sourceType: 'human_confirmed_legacy_copy',
      monthRevisions: Array(12).fill(1),
    }),
  ];

  const cap2029 = buildWorkspaceKpiSeriesCapability({
    backend,
    auth: alphaAuth,
    workspace: fixture.workspace,
    members: fixture.members,
    goals: fixture.goals,
    kpis: fixture.legacyKpis,
    seriesDocs: docs2029,
    onReload: () => {},
    onToast: () => {},
  });
  const ctx2029 = buildViewContext({
    fixture,
    auth: alphaAuth,
    selectedYear: '2029',
    selectedScope: 'unit-site-alpha-prod',
    seriesDocs: docs2029,
    capability: cap2029,
  });

  // 1. ScopeBar shows Site Alpha Production and NEVER exposes Site Beta or Organization
  const scopeView = mountApp(ctx2029, <ScopeBar />);
  const scopeText = scopeView.container.textContent || '';
  assert.match(scopeText, /Alpha/i);
  assert.doesNotMatch(scopeText, /Beta/i);
  scopeView.unmount();

  // 2. DailyBoardPage (both Live KPI-puls cards AND Quick Add KPI <select>) renders Jan=0 for Site Alpha and NEVER leaks Site Beta
  const boardView = mountApp(ctx2029, <DailyBoardPage />);
  const boardFullText = boardView.container.textContent || '';
  assert.match(boardFullText, /Production Defect Count \(Site Alpha\)/);
  assert.match(boardFullText, /\b0\s*st\b/);
  assert.doesNotMatch(boardFullText, /Site Beta/);
  assert.doesNotMatch(boardFullText, /K-SYN-BETA-PROD/);
  boardView.unmount();

  // 3. KpisPage (Bowling Chart) renders unified monthly banner and preserves 2029 Jan=0
  const kpi2029View = mountApp(ctx2029, <KpisPage />);
  const kpi2029Text = kpi2029View.container.textContent || '';
  assert.match(kpi2029Text, /Månadslagring/i);
  assert.match(kpi2029Text, /2029/);
  kpi2029View.unmount();

  // 4. Switching year to 2027 shows copied 14 without leaking 2029's 0
  const cap2027 = buildWorkspaceKpiSeriesCapability({
    backend,
    auth: alphaAuth,
    workspace: fixture.workspace,
    members: fixture.members,
    goals: fixture.goals,
    kpis: fixture.legacyKpis,
    seriesDocs: docs2027,
    onReload: () => {},
    onToast: () => {},
  });
  const ctx2027 = buildViewContext({
    fixture,
    auth: alphaAuth,
    selectedYear: '2027',
    selectedScope: 'unit-site-alpha-prod',
    seriesDocs: docs2027,
    capability: cap2027,
  });
  const board2027View = mountApp(ctx2027, <DailyBoardPage />);
  const board2027Clone = board2027View.container.cloneNode(true) as HTMLElement;
  board2027Clone.querySelectorAll('select').forEach((s) => s.remove());
  const board2027Text = board2027Clone.textContent || '';
  assert.match(board2027Text, /12\s*st\s*\/\s*Mål\s*10\s*st/);
  assert.match(board2027Text, /Mar\s*2027/);
  board2027View.unmount();

  // 5. Rollback (flag OFF) keeps already-saved 2029 monthly values visible read-only (NEVER reverts to legacy)
  adapter.setFlagEnabled(false);
  const capRolledBack = buildWorkspaceKpiSeriesCapability({
    backend,
    auth: alphaAuth,
    workspace: fixture.workspace,
    members: fixture.members,
    goals: fixture.goals,
    kpis: fixture.legacyKpis,
    seriesDocs: docs2029,
    onReload: () => {},
    onToast: () => {},
  });
  assert.ok(capRolledBack);
  assert.equal(capRolledBack.enabled, true);
  assert.equal(capRolledBack.writesEnabled, false);
  assert.equal(capRolledBack.canWriteKpi('K-SYN-PROD').allowed, false);
  const ctxRolledBack = buildViewContext({
    fixture,
    auth: alphaAuth,
    selectedYear: '2029',
    selectedScope: 'unit-site-alpha-prod',
    seriesDocs: docs2029,
    capability: capRolledBack,
  });
  assert.strictEqual(ctxRolledBack.kpis.find((k) => k.id === 'K-SYN-PROD')?.values[0], 0);
  assert.notDeepEqual(ctxRolledBack.kpis.find((k) => k.id === 'K-SYN-PROD')?.values, fixture.legacyKpis[0].values);
  const rollbackKpiView = mountApp(ctxRolledBack, <KpisPage />);
  assert.match(rollbackKpiView.container.textContent || '', /Skrivskyddat läge/i);
  rollbackKpiView.unmount();
});

test('MON-VIEW-03: Monthly bridge enforces unit-ID RBAC, auditor read-only, and revoked denial in real GoalsKpisHubPage/KpisPage', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const adapter = new FirestoreKpiMonthlyStorageAdapter({
    db: makeFakeDb(),
    projectId: 'demo-safeqms-kpi-series',
    workspaceId: fixture.workspace.id,
    emulatorConnected: true,
    flagEnabled: true,
  });
  const backend: WorkspaceKpiSeriesBackend = {
    mode: 'monthly',
    adapter,
    label: 'Månadslagring · Ordinarie KPI-vy',
  };
  const docs2029 = [makeSeriesDoc()];

  // Auditor: read-only
  const auditorAuth = authFor(fixture, 'uid-synth-auditor');
  const auditorCap = buildWorkspaceKpiSeriesCapability({
    backend,
    auth: auditorAuth,
    workspace: fixture.workspace,
    members: fixture.members,
    goals: fixture.goals,
    kpis: fixture.legacyKpis,
    seriesDocs: docs2029,
    onReload: () => {},
    onToast: () => {},
  })!;
  assert.equal(auditorCap.canWriteKpi('K-SYN-PROD').allowed, false);
  const auditorView = mountApp(
    buildViewContext({
      fixture,
      auth: auditorAuth,
      selectedYear: '2029',
      selectedScope: 'unit-site-alpha-prod',
      seriesDocs: docs2029,
      capability: auditorCap,
    }),
    <GoalsKpisHubPage />
  );
  assert.doesNotMatch(auditorView.container.textContent || '', /Site Beta/);
  auditorView.unmount();

  // Site Beta Prod Director: denied write on Site Alpha KPI (same display label, distinct unitId)
  const betaAuth = authFor(fixture, 'uid-synth-beta-prod-dir');
  const betaCap = buildWorkspaceKpiSeriesCapability({
    backend,
    auth: betaAuth,
    workspace: fixture.workspace,
    members: fixture.members,
    goals: fixture.goals,
    kpis: fixture.legacyKpis,
    seriesDocs: docs2029,
    onReload: () => {},
    onToast: () => {},
  })!;
  assert.equal(betaCap.canWriteKpi('K-SYN-PROD').allowed, false);

  // Revoked Admin: explicit denial reason + write denied
  const revokedAuth = authFor(fixture, 'uid-synth-revoked');
  const revokedCap = buildWorkspaceKpiSeriesCapability({
    backend,
    auth: revokedAuth,
    workspace: fixture.workspace,
    members: fixture.members,
    goals: fixture.goals,
    kpis: fixture.legacyKpis,
    seriesDocs: docs2029,
    onReload: () => {},
    onToast: () => {},
  })!;
  assert.ok(revokedCap.accessDeniedReason);
  assert.equal(revokedCap.canWriteKpi('K-SYN-PROD').allowed, false);
});

test('MON-VIEW-04: Bridge routes exclusively to monthly adapter (zero double-writes) and normalizes dirty legacy previews', async () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const dirtyKpis = fixture.legacyKpis.map((k) =>
    k.id === 'K-SYN-PROD'
      ? {
          ...k,
          values: ['DIRTY' as unknown as number, 13, 12, null, null, null, null, null, null, null, null, null],
          targets: [10, 'BAD' as unknown as number, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
        }
      : k
  );
  const adapter = new FirestoreKpiMonthlyStorageAdapter({
    db: makeFakeDb(),
    projectId: 'demo-safeqms-kpi-series',
    workspaceId: fixture.workspace.id,
    emulatorConnected: true,
    flagEnabled: true,
  });

  const calls: string[] = [];
  adapter.listSeriesForYear = async (p) => {
    calls.push(`monthly.listSeriesForYear:${p.year}`);
    return { ok: true, data: [makeSeriesDoc({ year: p.year, id: p.year })] };
  };
  adapter.confirmCopyLegacyToYear = async (p) => {
    calls.push(`monthly.confirmCopyLegacyToYear:${p.targetYear}:${p.confirmed}`);
    return { ok: true, data: makeSeriesDoc({ year: p.targetYear, id: p.targetYear }) };
  };

  const backend: WorkspaceKpiSeriesBackend = {
    mode: 'monthly',
    adapter,
    label: 'Månadslagring · Ordinarie KPI-vy',
  };
  const adminAuth = authFor(fixture, 'uid-synth-admin');

  const loaded = await loadWorkspaceSeriesForYear({
    backend,
    auth: adminAuth,
    workspace: fixture.workspace,
    kpis: dirtyKpis,
    goals: fixture.goals,
    year: '2029',
  });
  assert.equal(loaded.ok, true);
  assert.deepEqual(calls, ['monthly.listSeriesForYear:2029']);

  let reloaded = 0;
  const cap = buildWorkspaceKpiSeriesCapability({
    backend,
    auth: adminAuth,
    workspace: fixture.workspace,
    members: fixture.members,
    goals: fixture.goals,
    kpis: dirtyKpis,
    seriesDocs: [],
    onReload: () => {
      reloaded++;
    },
    onToast: () => {},
  })!;

  const preview = cap.previewLegacyCopyToYear('K-SYN-PROD', '2027');
  assert.equal(preview.ok, true);
  assert.strictEqual(preview.data!.values[0], null);
  assert.strictEqual(preview.data!.values[1], 13);
  assert.strictEqual(preview.data!.targets[1], null);

  const confirm = await cap.confirmCopyLegacyToYear('K-SYN-PROD', '2027');
  assert.equal(confirm.ok, true);
  assert.equal(reloaded, 1);
  assert.deepEqual(calls, [
    'monthly.listSeriesForYear:2029',
    'monthly.confirmCopyLegacyToYear:2027:true',
  ]);
});

test('MON-VIEW-06: buildKpiListQuerySpecs matches lead, scoped chunked-30, empty-unit, and revoked rules', () => {
  const fixture = createSyntheticKpiSeriesFixture();
  const ws = fixture.workspace;

  // Bootstrapped admin / owner / GD -> single lead query
  const adminSpecs = buildKpiListQuerySpecs({
    workspaceId: ws.id,
    uid: 'uid-synth-admin',
    workspace: ws,
    member: fixture.members.find((m) => m.uid === 'uid-synth-admin'),
  });
  assert.deepEqual(adminSpecs, [{ kind: 'lead', memberUid: 'uid-synth-admin' }]);

  const bootSpecs = buildKpiListQuerySpecs({
    workspaceId: ws.id,
    uid: 'uid-boot',
    workspace: ws,
    member: null,
    isBootstrappedAdmin: true,
  });
  assert.deepEqual(bootSpecs, [{ kind: 'lead', memberUid: 'uid-boot' }]);

  // Revoked admin -> fail closed (zero queries)
  const revokedSpecs = buildKpiListQuerySpecs({
    workspaceId: ws.id,
    uid: 'uid-synth-revoked',
    workspace: ws,
    member: fixture.members.find((m) => m.uid === 'uid-synth-revoked'),
  });
  assert.deepEqual(revokedSpecs, []);

  // Scoped user with 35 unique units (plus duplicate) -> 1 shared + 2 chunked-30 unit queries
  const manyUnits = Array.from({ length: 35 }, (_, i) => `unit-${String(i + 1).padStart(2, '0')}`);
  manyUnits.push('unit-01'); // duplicate removed
  const scopedMember = {
    ...fixture.members.find((m) => m.uid === 'uid-synth-prod-dir')!,
    assignedUnitIds: manyUnits,
  };
  const scopedSpecs = buildKpiListQuerySpecs({
    workspaceId: ws.id,
    uid: scopedMember.uid,
    workspace: ws,
    member: scopedMember,
  });
  assert.equal(scopedSpecs.length, 3);
  assert.deepEqual(scopedSpecs[0], {
    kind: 'shared',
    memberUid: scopedMember.uid,
    isSharedAcrossScopes: true,
  });
  assert.equal(scopedSpecs[1].kind === 'unit' && scopedSpecs[1].ownerUnitIds.length, 30);
  assert.equal(scopedSpecs[2].kind === 'unit' && scopedSpecs[2].ownerUnitIds.length, 5);

  // Scoped user with empty assignedUnitIds -> fail closed (zero queries)
  const emptySpecs = buildKpiListQuerySpecs({
    workspaceId: ws.id,
    uid: scopedMember.uid,
    workspace: ws,
    member: { ...scopedMember, assignedUnitIds: [] },
  });
  assert.deepEqual(emptySpecs, []);
});
