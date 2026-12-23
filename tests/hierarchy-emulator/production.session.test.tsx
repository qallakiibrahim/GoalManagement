import './setupJsdom.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { LanguageProvider } from '../../src/context/LanguageContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import { AppShell } from '../../src/components/layout/AppShell';
import { XMatrixPage } from '../../src/components/pages/XMatrixPage';
import {
  LOCAL_HIERARCHY_BUNDLE_KEY,
  LOCAL_HIERARCHY_SESSION_KEY,
  LOCAL_HIERARCHY_WORKSPACE_DOC,
  LOCAL_HIERARCHY_WORKSPACE_ID,
  purgeLegacyLocalDemoSession,
  resolveAuthorizedRealWorkspaceId,
} from '../../src/domain/localHierarchyWorkspace';
import { createSeedDataset } from '../../src/domain/seedData';
import type { AppRoute, SafeQmsRole, WorkspaceDoc } from '../../src/types/safeqms';

let container: HTMLElement | null = null;
let root: Root | null = null;

function mount(element: React.ReactElement) {
  if (root) {
    act(() => root!.unmount());
  }
  document.body.innerHTML = '';
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(element);
  });
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  document.body.innerHTML = '';
});

function buildRealWorkspaceHarness(options: {
  signedIn: boolean;
  initialWorkspaceId?: string;
  role?: SafeQmsRole;
  includeLegacyDefaultInProfile?: boolean;
}) {
  const nordicSeed = createSeedDataset('ws_nordic_ops', 'uid_real_user', 'Ibrahim Qallaki', 'SafeQMS · Nordic Operations');
  const plantSeed = createSeedDataset('ws_uppsala_plant', 'uid_real_user', 'Ibrahim Qallaki', 'Uppsala Plant Ops');
  const realWorkspaces: WorkspaceDoc[] = [nordicSeed.workspace, plantSeed.workspace];

  const Harness: React.FC = () => {
    // Mirrors WorkspaceProvider boot: purge any previously saved local demo session keys
    const [activeWsId, setActiveWsId] = useState<string>(() => {
      purgeLegacyLocalDemoSession();
      const preferred = options.includeLegacyDefaultInProfile
        ? LOCAL_HIERARCHY_WORKSPACE_ID
        : options.initialWorkspaceId || nordicSeed.workspace.id;
      return resolveAuthorizedRealWorkspaceId(realWorkspaces, preferred);
    });
    const [route, setRoute] = useState<AppRoute>('myfocus');

    const activeWs = realWorkspaces.find((w) => w.id === activeWsId) || realWorkspaces[0];
    const activeSeed = activeWs.id === plantSeed.workspace.id ? plantSeed : nordicSeed;
    const activeRole: SafeQmsRole = options.role || 'General director';

    const ctxValue: Partial<WorkspaceContextValue> = {
      isLocalExampleWorkspace: false,
      matrixPlanningWriteEnabled: false,
      authReady: true,
      user: options.signedIn
        ? ({ uid: 'uid_real_user', email: 'user@example.com', displayName: 'Test User' } as any)
        : null,
      userProfile: options.signedIn
        ? {
            uid: 'uid_real_user',
            email: 'user@example.com',
            displayName: 'Test User',
            defaultWorkspaceId: options.includeLegacyDefaultInProfile
              ? LOCAL_HIERARCHY_WORKSPACE_ID
              : activeWs.id,
          }
        : null,
      loadingWorkspace: false,
      firestoreError: null,
      clearFirestoreError: () => {},
      signInWithGoogle: async () => {},
      signOutUser: async () => {
        purgeLegacyLocalDemoSession();
      },
      workspaces: realWorkspaces.filter((w) => w.id !== LOCAL_HIERARCHY_WORKSPACE_ID),
      activeWorkspace: activeWs,
      enabledModules: {
        dailyBoard: true,
        pdca: true,
        xMatrix: true,
        strategyA3: true,
        catchball: true,
        approvals: true,
        iso: true,
      },
      packageTier: 'enterprise',
      isModuleEnabled: () => true,
      switchWorkspace: async (wsId: string) => {
        purgeLegacyLocalDemoSession();
        const safeId = resolveAuthorizedRealWorkspaceId(realWorkspaces, wsId);
        setActiveWsId(safeId);
        setRoute('myfocus');
      },
      theme: 'light',
      toggleTheme: () => {},
      uiMode: 'full',
      setUiMode: () => {},
      route,
      routeId: '',
      navigate: (r: AppRoute) => setRoute(r),
      scope: activeWs.scope,
      setScope: async () => {},
      year: '2027',
      setYear: async () => {},
      reportingMonth: 6,
      setReportingMonth: () => {},
      activeRole,
      actualRole: activeRole,
      isActualAdmin: activeRole === 'Administratör',
      setPreviewRole: () => {},
      goals: activeSeed.goals,
      kpis: activeSeed.kpis,
      initiatives: activeSeed.initiatives,
      projects: activeSeed.projects,
      tasks: activeSeed.tasks,
      relations: activeSeed.relations,
      kpiOwners: activeSeed.kpiOwners,
      pulseCards: activeSeed.pulseCards,
      safetyCross: activeSeed.safetyCross,
      blockers: activeSeed.blockers,
      reviews: activeSeed.reviews,
      catchballs: activeSeed.catchballs,
      approvals: activeSeed.approvals,
      activities: activeSeed.activities,
      markActivityRead: async () => {},
      domainSnapshot: {
        scope: activeWs.scope,
        year: '2027',
        activeRole,
        goals: activeSeed.goals,
        kpis: activeSeed.kpis,
        initiatives: activeSeed.initiatives,
        projects: activeSeed.projects,
        tasks: activeSeed.tasks,
        relations: activeSeed.relations,
        kpiOwners: activeSeed.kpiOwners,
        blockers: activeSeed.blockers,
        reviews: activeSeed.reviews,
        catchballs: activeSeed.catchballs,
        approvals: activeSeed.approvals,
        isoStandards: activeWs.isoStandards || [],
        isoCatalogSource: activeWs.isoCatalogSource || '',
        activities: activeSeed.activities,
      },
      toasts: [],
      toast: () => {},
      modal: { isOpen: false, type: 'alert', title: '', message: '' },
      showModal: async () => {},
      closeModal: () => {},
      quickCreateOpen: false,
      openQuickCreate: () => {},
      closeQuickCreate: () => {},
    };

    return (
      <LanguageProvider>
        <WorkspaceContext.Provider value={ctxValue as WorkspaceContextValue}>
          <WalkthroughProvider>
            <AppShell>
              <div data-testid="active-ws-indicator">{activeWs.name}</div>
              {route === 'matrix' && <XMatrixPage />}
            </AppShell>
          </WalkthroughProvider>
        </WorkspaceContext.Provider>
      </LanguageProvider>
    );
  };

  return Harness;
}

test('PROD-1: Unauthenticated login screen has NO local example workspace button or demo controls, even after stale saved demo session', () => {
  // Simulate a returning user who previously had a local demo session saved
  sessionStorage.setItem('safeqms_local_hierarchy_active_v1', '1');
  sessionStorage.setItem('safeqms_local_hierarchy_persona_v1', 'uid_upp_basic');
  sessionStorage.setItem(LOCAL_HIERARCHY_SESSION_KEY, '{"scenario":"oee_smed"}');
  sessionStorage.setItem(LOCAL_HIERARCHY_BUNDLE_KEY, '{"activeScenario":"oee_smed"}');
  sessionStorage.setItem(`safeqms_xmatrix_ui_${LOCAL_HIERARCHY_WORKSPACE_ID}_uid_ceo_oee_smed`, '{}');
  localStorage.setItem('safeqms_theme', 'dark'); // unrelated user pref must stay intact

  const Harness = buildRealWorkspaceHarness({ signedIn: false });
  mount(<Harness />);

  // Google sign-in button IS shown
  assert.match(document.body.textContent || '', /Logga in med Google|Sign in with Google/i);

  // NO local example workspace entry points exist
  assert.equal(document.querySelector('[data-testid="open-local-hierarchy-btn"]'), null);
  assert.equal(document.querySelector('[data-testid="local-example-bar"]'), null);
  assert.equal(document.querySelector('[data-testid="local-scenario-select"]'), null);
  assert.equal(document.querySelector('[data-testid="local-persona-select"]'), null);
  assert.doesNotMatch(document.body.textContent || '', /exempelarbetsyta|local example workspace/i);

  // Legacy demo session keys were purged, unrelated preference preserved
  assert.equal(sessionStorage.getItem('safeqms_local_hierarchy_active_v1'), null);
  assert.equal(sessionStorage.getItem('safeqms_local_hierarchy_persona_v1'), null);
  assert.equal(sessionStorage.getItem(LOCAL_HIERARCHY_SESSION_KEY), null);
  assert.equal(sessionStorage.getItem(LOCAL_HIERARCHY_BUNDLE_KEY), null);
  assert.equal(sessionStorage.getItem(`safeqms_xmatrix_ui_${LOCAL_HIERARCHY_WORKSPACE_ID}_uid_ceo_oee_smed`), null);
  assert.equal(localStorage.getItem('safeqms_theme'), 'dark');
});

test('PROD-2: Returning authenticated user with stale demo defaultWorkspaceId recovers straight into Nordic Operations without demo UI', async () => {
  sessionStorage.setItem('safeqms_local_hierarchy_active_v1', '1');
  sessionStorage.setItem('safeqms_local_hierarchy_persona_v1', 'uid_upp_auditor');
  localStorage.setItem(LOCAL_HIERARCHY_BUNDLE_KEY, '{"activeScenario":"default_9"}');

  const Harness = buildRealWorkspaceHarness({
    signedIn: true,
    includeLegacyDefaultInProfile: true,
    role: 'General director',
  });
  mount(<Harness />);

  assert.equal(document.querySelector('[data-testid="active-ws-indicator"]')?.textContent, 'SafeQMS · Nordic Operations');
  assert.equal(document.querySelector('[data-testid="local-example-bar"]'), null);
  assert.equal(document.querySelector('[data-testid="sidebar-open-local-example-btn"]'), null);
  assert.equal(document.querySelector('[data-testid="usermenu-open-local-example-btn"]'), null);
  assert.equal(document.querySelector('[data-testid="local-scenario-select"]'), null);
  assert.equal(document.querySelector('[data-testid="local-persona-select"]'), null);
  assert.equal(localStorage.getItem(LOCAL_HIERARCHY_BUNDLE_KEY), null);
  assert.equal(sessionStorage.getItem('safeqms_local_hierarchy_active_v1'), null);
});

test('PROD-3: Workspace switcher lists ONLY real authorized workspaces, switches cleanly, and survives reload', async () => {
  const Harness = buildRealWorkspaceHarness({
    signedIn: true,
    initialWorkspaceId: 'ws_nordic_ops',
    role: 'General director',
  });
  mount(<Harness />);

  assert.equal(document.querySelector('[data-testid="active-ws-indicator"]')?.textContent, 'SafeQMS · Nordic Operations');

  // Workspace selector contains ONLY authorized real workspaces (never ws_local_id_hierarchy)
  const selects = [...document.querySelectorAll('select')];
  const wsSelect = selects.find((el) =>
    [...el.options].some((o) => o.value === 'ws_nordic_ops')
  ) as HTMLSelectElement | undefined;
  assert.ok(wsSelect, 'Expected real workspace selector in AppShell');
  const optionValues = [...wsSelect.options].map((o) => o.value);
  assert.deepEqual(optionValues, ['ws_nordic_ops', 'ws_uppsala_plant']);
  assert.ok(!optionValues.includes(LOCAL_HIERARCHY_WORKSPACE_ID));

  // Switch to Uppsala Plant Ops
  await act(async () => {
    wsSelect.value = 'ws_uppsala_plant';
    wsSelect.dispatchEvent(new Event('change', { bubbles: true }));
  });
  assert.equal(document.querySelector('[data-testid="active-ws-indicator"]')?.textContent, 'Uppsala Plant Ops');

  // Simulate reload into Uppsala Plant Ops
  const ReloadedHarness = buildRealWorkspaceHarness({
    signedIn: true,
    initialWorkspaceId: 'ws_uppsala_plant',
    role: 'General director',
  });
  mount(<ReloadedHarness />);
  assert.equal(document.querySelector('[data-testid="active-ws-indicator"]')?.textContent, 'Uppsala Plant Ops');
  assert.equal(document.querySelector('[data-testid="local-example-bar"]'), null);
});

test('PROD-4: resolveAuthorizedRealWorkspaceId strictly blocks removed local example workspace ID', () => {
  const listWithLegacy = [
    LOCAL_HIERARCHY_WORKSPACE_DOC,
    { id: 'ws_nordic_ops' },
    { id: 'ws_uppsala_plant' },
  ];
  assert.equal(resolveAuthorizedRealWorkspaceId(listWithLegacy, LOCAL_HIERARCHY_WORKSPACE_ID), 'ws_nordic_ops');
  assert.equal(resolveAuthorizedRealWorkspaceId(listWithLegacy, 'ws_uppsala_plant'), 'ws_uppsala_plant');
  assert.equal(resolveAuthorizedRealWorkspaceId(listWithLegacy, 'ws_unknown_id'), 'ws_nordic_ops');
  assert.equal(resolveAuthorizedRealWorkspaceId([LOCAL_HIERARCHY_WORKSPACE_DOC], LOCAL_HIERARCHY_WORKSPACE_ID), '');
});

test('PROD-5: Shared workspace X-Matrix read-only notice never directs users to open an example workspace', () => {
  const seed = createSeedDataset('ws_nordic_ops', 'uid_real_user', 'Ibrahim Qallaki', 'SafeQMS · Nordic Operations');
  const mockValue: Partial<WorkspaceContextValue> = {
    isLocalExampleWorkspace: false,
    matrixPlanningWriteEnabled: false,
    activeWorkspace: seed.workspace,
    scope: 'Site: Uppsala',
    year: '2027',
    reportingMonth: 6,
    setReportingMonth: () => {},
    activeRole: 'General director',
    goals: seed.goals,
    initiatives: seed.initiatives,
    relations: seed.relations,
    kpiOwners: seed.kpiOwners,
    kpiCorrectionHistory: [],
    localNotificationIntents: [],
    domainSnapshot: {
      scope: 'Site: Uppsala',
      year: '2027',
      activeRole: 'General director',
      goals: seed.goals,
      kpis: seed.kpis,
      initiatives: seed.initiatives,
      projects: seed.projects,
      tasks: seed.tasks,
      relations: seed.relations,
      kpiOwners: seed.kpiOwners,
      blockers: seed.blockers,
      reviews: seed.reviews,
      catchballs: seed.catchballs,
      approvals: seed.approvals,
      isoStandards: seed.workspace.isoStandards || [],
      isoCatalogSource: seed.workspace.isoCatalogSource || '',
      activities: seed.activities,
    },
    navigate: () => {},
  };

  mount(
    <LanguageProvider>
      <WorkspaceContext.Provider value={mockValue as WorkspaceContextValue}>
        <XMatrixPage />
      </WorkspaceContext.Provider>
    </LanguageProvider>
  );

  const notice = document.querySelector('[data-testid="xmatrix-readonly-notice"]');
  assert.ok(notice);
  assert.doesNotMatch(notice.textContent || '', /exempelarbetsyta|example workspace/i);
});
