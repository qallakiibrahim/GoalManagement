// Integrated Main-App Test Suite for SafeQMS Goal Management ID-Hierarchy.
// Exercises the REAL AppShell, MyFocusPage, BasicWorkPage, GoalsKpisHubPage, OverviewPage,
// and CatchballDetailPage wired through WorkspaceDataProvider + localHierarchyWorkspace.
// ZERO Firebase imports, ZERO Firestore calls, ZERO mutations to live workspaces.

import './setupJsdom.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useCallback, useMemo, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { LanguageProvider } from '../../src/context/LanguageContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import {
  InjectedHierarchyData,
  WorkspaceContextValue,
  WorkspaceDataProvider,
} from '../../src/context/WorkspaceDataContext';
import { AppShell } from '../../src/components/layout/AppShell';
import { MyFocusPage } from '../../src/components/pages/MyFocusPage';
import { GoalsKpisHubPage } from '../../src/components/pages/GoalsKpisHubPage';
import { OverviewPage } from '../../src/components/pages/OverviewPage';
import { CatchballDetailPage } from '../../src/components/pages/AlignmentPages';
import {
  DEFAULT_LOCAL_PERSONA_UID,
  LOCAL_HIERARCHY_ENABLED_MODULES,
  LOCAL_HIERARCHY_KPI_DEFINITIONS,
  LOCAL_HIERARCHY_PERSONAS,
  LOCAL_HIERARCHY_WORKSPACE_DOC,
  LOCAL_HIERARCHY_WORKSPACE_ID,
  LOCAL_ORG_UNITS,
  LocalHierarchySessionState,
  buildScopedLocalWorkspaceProjection,
  clearLocalHierarchySessionState,
  createInitialLocalHierarchyState,
  getLocalPersonaByUid,
  loadLocalHierarchySessionState,
  saveLocalHierarchySessionState,
} from '../../src/domain/localHierarchyWorkspace';
import { ISO_EXAMPLE_CATALOG } from '../../src/domain/seedData';
import type { AppRoute, WorkspaceDoc } from '../../src/types/safeqms';

function setReactInputValue(input: HTMLInputElement, value: string): void {
  const prevValue = input.value;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  if (!setter) throw new Error('HTMLInputElement value setter missing');
  setter.call(input, value);
  const tracker = (input as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
  if (tracker) tracker.setValue(prevValue);
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

function setReactSelectValue(select: HTMLSelectElement, value: string): void {
  const prevValue = select.value;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
  if (!setter) throw new Error('HTMLSelectElement value setter missing');
  setter.call(select, value);
  const tracker = (select as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
  if (tracker) tracker.setValue(prevValue);
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
}

async function waitForSelector(selector: string, timeoutMs = 3000): Promise<HTMLElement> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = document.querySelector(selector) as HTMLElement | null;
    if (el) return el;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(
    `Timed out waiting for selector "${selector}". Body:\n${(document.body.textContent || '').slice(0, 1200)}`
  );
}

async function waitForCondition(predicate: () => boolean, label: string, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(
    `Timed out waiting for "${label}". Body:\n${(document.body.textContent || '').slice(0, 1200)}`
  );
}

const LEGACY_NORDIC_DOC: WorkspaceDoc = {
  id: 'ws_legacy_nordic_sim',
  name: 'Nordic Operations (Legacy Test)',
  ownerUid: 'uid_legacy_admin',
  memberUids: ['uid_legacy_admin'],
  scope: 'Organization',
  year: '2027',
  packageTier: 'enterprise',
  enabledModules: LOCAL_HIERARCHY_ENABLED_MODULES,
  isoCatalogSource: 'SafeQMS Legacy',
  isoStandards: ISO_EXAMPLE_CATALOG,
};

interface HarnessControl {
  openLocal: (uid?: string) => void;
  exitLocal: () => void;
  selectPersona: (uid: string) => void;
  resetLocal: () => void;
}

let harnessControl: HarnessControl | null = null;

interface HarnessProps {
  initialSignedInLegacy?: boolean;
  initialLocalActive?: boolean;
  initialPersonaUid?: string;
  initialLang?: 'sv' | 'en';
  initialUiMode?: 'focus' | 'full';
  onLegacyMutation?: (op: string) => void;
  onNavigate?: (route: AppRoute) => void;
}

const MainAppHarness: React.FC<HarnessProps> = ({
  initialSignedInLegacy = false,
  initialLocalActive = false,
  initialPersonaUid = DEFAULT_LOCAL_PERSONA_UID,
  initialLang = 'sv',
  initialUiMode = 'focus',
  onLegacyMutation,
  onNavigate,
}) => {
  const [localActive, setLocalActive] = useState(initialLocalActive);
  const [signedInLegacy] = useState(initialSignedInLegacy);
  const [personaUid, setPersonaUid] = useState(initialPersonaUid);
  const [uiMode, setUiMode] = useState<'focus' | 'full'>(initialUiMode);
  const [sessionState, setSessionState] = useState<LocalHierarchySessionState>(() =>
    loadLocalHierarchySessionState()
  );
  const [route, setRoute] = useState<AppRoute>(() =>
    initialLocalActive ? getLocalPersonaByUid(initialPersonaUid).defaultRoute : 'myfocus'
  );
  const [routeId, setRouteId] = useState<string>('');

  const persistState = useCallback((updater: (prev: LocalHierarchySessionState) => LocalHierarchySessionState) => {
    setSessionState((prev) => {
      const next = updater(prev);
      saveLocalHierarchySessionState(next);
      return next;
    });
  }, []);

  const persona = useMemo(() => getLocalPersonaByUid(personaUid), [personaUid]);

  const completeOwnTask = useCallback(
    async (taskId: string): Promise<boolean> => {
      const target = sessionState.tasks.find((t) => t.id === taskId);
      if (!target) return false;
      if (persona.safeqmsRole === 'Auditor') return false;
      if (
        persona.safeqmsRole === 'Basic user' &&
        (target.assigneeUid !== persona.uid || !persona.assignedUnitIds.includes(target.unitId))
      ) {
        return false;
      }
      persistState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, status: 'Done' } : t)),
        changeCount: prev.changeCount + 1,
      }));
      return true;
    },
    [sessionState.tasks, persona, persistState]
  );

  const saveUnitKpiActual = useCallback(
    async (seriesId: string, nextValues: (number | null)[]): Promise<boolean> => {
      const target = sessionState.kpiSeries.find((s) => s.id === seriesId);
      if (!target) return false;
      if (persona.safeqmsRole === 'Auditor' || persona.safeqmsRole === 'Basic user') {
        return false;
      }
      if (
        persona.safeqmsRole === 'Department director' &&
        !persona.assignedUnitIds.includes(target.unitId)
      ) {
        return false;
      }
      persistState((prev) => ({
        ...prev,
        kpiSeries: prev.kpiSeries.map((s) => (s.id === seriesId ? { ...s, values: [...nextValues] } : s)),
        changeCount: prev.changeCount + 1,
      }));
      return true;
    },
    [sessionState.kpiSeries, persona, persistState]
  );

  const resolveBlocker = useCallback(
    async (blockerId: string) => {
      if (persona.safeqmsRole === 'Auditor') return;
      persistState((prev) => ({
        ...prev,
        blockers: prev.blockers.map((b) =>
          b.blocker.id === blockerId
            ? { ...b, blocker: { ...b.blocker, status: 'Resolved' as const } }
            : b
        ),
        changeCount: prev.changeCount + 1,
      }));
    },
    [persona.safeqmsRole, persistState]
  );

  const reopenBlocker = useCallback(
    async (blockerId: string) => {
      if (persona.safeqmsRole === 'Auditor') return;
      persistState((prev) => ({
        ...prev,
        blockers: prev.blockers.map((b) =>
          b.blocker.id === blockerId
            ? { ...b, blocker: { ...b.blocker, status: 'Open' as const } }
            : b
        ),
        changeCount: prev.changeCount + 1,
      }));
    },
    [persona.safeqmsRole, persistState]
  );

  const alignCatchball = useCallback(
    async (id: string) => {
      if (persona.safeqmsRole === 'Auditor') return;
      persistState((prev) => ({
        ...prev,
        catchballs: prev.catchballs.map((c) =>
          c.thread.id === id
            ? {
                ...c,
                thread: {
                  ...c.thread,
                  status: 'Aligned' as const,
                  messages: [
                    ...c.thread.messages,
                    {
                      id: `MSG_${Date.now().toString(36)}`,
                      by: persona.safeqmsRole,
                      at: '2027-02-05',
                      kind: 'Alignment',
                      text: 'Enades om föreslaget målvärde.',
                    },
                  ],
                },
              }
            : c
        ),
        changeCount: prev.changeCount + 1,
      }));
    },
    [persona.safeqmsRole, persistState]
  );

  const projection = useMemo(
    () => buildScopedLocalWorkspaceProjection(persona, sessionState),
    [persona, sessionState]
  );

  const navigate = useCallback(
    (nextRoute: AppRoute, id?: string) => {
      if (localActive && nextRoute === 'daily' && id && id !== 'new' && route === 'myfocus') {
        return;
      }
      setRoute(nextRoute);
      setRouteId(id ?? '');
      onNavigate?.(nextRoute);
    },
    [localActive, route, onNavigate]
  );

  const noopAsync = useCallback(async () => {
    if (!localActive && onLegacyMutation) onLegacyMutation('noop');
  }, [localActive, onLegacyMutation]);
  const noopNullAsync = useCallback(async () => null, []);
  const noopFalseAsync = useCallback(async () => false, []);

  const value = useMemo<WorkspaceContextValue>(() => {
    const workspaces = signedInLegacy
      ? [LEGACY_NORDIC_DOC, LOCAL_HIERARCHY_WORKSPACE_DOC]
      : [LOCAL_HIERARCHY_WORKSPACE_DOC];

    const openLocal = (uid?: string) => {
      const target = getLocalPersonaByUid(uid || personaUid);
      setPersonaUid(target.uid);
      setLocalActive(true);
      setRoute(target.defaultRoute);
      setRouteId('');
    };

    const exitLocal = () => {
      setLocalActive(false);
      setRoute('myfocus');
      setRouteId('');
    };

    const selectPersona = (uid: string) => {
      const target = getLocalPersonaByUid(uid);
      setPersonaUid(target.uid);
      setRoute(target.defaultRoute);
      setRouteId('');
    };

    const resetLocal = () => {
      clearLocalHierarchySessionState();
      setSessionState(createInitialLocalHierarchyState());
    };

    harnessControl = {
      openLocal,
      exitLocal,
      selectPersona,
      resetLocal,
    };

    const switchWs = async (wsId: string) => {
      if (wsId === LOCAL_HIERARCHY_WORKSPACE_ID) {
        openLocal();
      } else {
        setLocalActive(false);
        setRoute('overview');
        setRouteId('');
      }
    };

    const hierarchyData: InjectedHierarchyData = {
      enabled: true,
      source: 'workspace-id-model',
      projectId: 'local-synthetic-hierarchy',
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      memberUid: persona.uid,
      memberDisplayName: persona.displayName,
      assignedUnitIds: persona.assignedUnitIds,
      contextAncestorUnitIds: projection.contextAncestorUnitIds,
      units: LOCAL_ORG_UNITS,
      directGoals: projection.directGoals,
      parentContextGoals: projection.parentContextGoals,
      allGoals: projection.allGoals,
      tasks: projection.tasks,
      pulseCards: projection.pulseCards,
      kpiDefinitions: LOCAL_HIERARCHY_KPI_DEFINITIONS,
      kpiSeries: projection.kpiSeries,
      catchballs: projection.hierarchyCatchballs,
      blockers: projection.hierarchyBlockers,
      completeOwnTask,
      saveUnitKpiActual,
      reload: noopAsync,
    };

    if (localActive) {
      return {
        isLocalExampleWorkspace: true,
        localExampleChangeCount: sessionState.changeCount,
        localExamplePersonas: LOCAL_HIERARCHY_PERSONAS,
        activeLocalPersonaUid: persona.uid,
        openLocalExampleWorkspace: openLocal,
        exitLocalExampleWorkspace: exitLocal,
        resetLocalExampleWorkspace: resetLocal,
        selectLocalExamplePersona: selectPersona,
        authReady: true,
        user: {
          uid: persona.uid,
          displayName: persona.displayName,
          email: `${persona.uid}@local.safeqms`,
        } as WorkspaceContextValue['user'],
        userProfile: {
          uid: persona.uid,
          displayName: persona.displayName,
          email: `${persona.uid}@local.safeqms`,
          defaultWorkspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
        },
        loadingWorkspace: false,
        firestoreError: null,
        clearFirestoreError: () => {},
        signInWithGoogle: noopAsync,
        signOutUser: async () => exitLocal(),
        workspaces,
        activeWorkspace: LOCAL_HIERARCHY_WORKSPACE_DOC,
        enabledModules: LOCAL_HIERARCHY_ENABLED_MODULES,
        packageTier: 'enterprise',
        isModuleEnabled: () => true,
        updateWorkspaceModules: noopAsync,
        applyPackageTier: noopAsync,
        switchWorkspace: switchWs,
        createWorkspace: noopAsync,
        createBlankWorkspace: noopNullAsync,
        createWorkspaceFromWizard: noopNullAsync,
        seedOrResetWorkspace: async () => resetLocal(),
        retryWorkspaceSetup: noopAsync,
        theme: 'light',
        toggleTheme: () => {},
        uiMode,
        setUiMode,
        quickCreateOpen: false,
        openQuickCreate: () => {},
        closeQuickCreate: () => {},
        route,
        routeId,
        routeGroup: 'overview',
        navigate,
        scope: 'Organization',
        year: '2027',
        setScope: noopAsync,
        setYear: noopAsync,
        actualRole: persona.safeqmsRole,
        activeRole: persona.safeqmsRole,
        isActualAdmin: false,
        setPreviewRole: () => {},
        myFocusOwner: persona.displayName,
        setMyFocusOwner: () => {},
        members: projection.legacyMembers,
        plans: projection.legacyPlans,
        goals: projection.legacyGoals,
        kpis: projection.legacyKpis,
        initiatives: projection.legacyInitiatives,
        projects: projection.legacyProjects,
        tasks: projection.legacyTasks,
        relations: [],
        kpiOwners: [],
        pulseCards: projection.legacyPulseCards,
        safetyCross: [],
        blockers: projection.legacyBlockers,
        reviews: projection.legacyReviews,
        catchballs: projection.legacyCatchballs,
        approvals: projection.legacyApprovals,
        activities: projection.legacyActivities,
        isoStandards: ISO_EXAMPLE_CATALOG,
        isoCatalogSource: 'SafeQMS Synthetic ISO Catalog (local)',
        domainSnapshot: {
          scope: 'Organization',
          year: '2027',
          activeRole: persona.safeqmsRole,
          goals: projection.legacyGoals,
          kpis: projection.legacyKpis,
          initiatives: projection.legacyInitiatives,
          projects: projection.legacyProjects,
          tasks: projection.legacyTasks,
          relations: [],
          kpiOwners: [],
          blockers: projection.legacyBlockers,
          reviews: projection.legacyReviews,
          catchballs: projection.legacyCatchballs,
          approvals: projection.legacyApprovals,
          isoStandards: ISO_EXAMPLE_CATALOG,
          isoCatalogSource: 'SafeQMS Synthetic ISO Catalog (local)',
          activities: projection.legacyActivities,
        },
        hierarchyData,
        dailyTier: 'tier1',
        setDailyTier: () => {},
        safetyMonth: '2027-02',
        setSafetyMonth: () => {},
        toasts: [],
        toast: () => {},
        modal: { isOpen: false, type: 'alert', title: '', message: '' },
        showModal: async () => null,
        closeModal: () => {},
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
        toggleTaskStatus: completeOwnTask,
        createPulseCard: noopAsync,
        savePulseCardDetails: noopAsync,
        movePulseCardStatus: noopAsync,
        togglePulseCardDone: noopAsync,
        escalatePulseCard: noopAsync,
        delegatePulseCard: noopAsync,
        addPulseCardComment: noopAsync,
        toggleSafetyDay: noopAsync,
        escalateBlocker: noopAsync,
        resolveBlocker,
        reopenBlocker,
        convertToPdcaDecision: noopNullAsync,
        createReview: noopNullAsync,
        toggleDecision: noopAsync,
        addDecision: noopAsync,
        prepareManagementReview: noopNullAsync,
        createCatchball: noopNullAsync,
        commentCatchball: noopAsync,
        sendCatchball: noopAsync,
        counterCatchball: noopAsync,
        alignCatchball,
        requestChangesCatchball: noopAsync,
        submitCatchballForApproval: noopAsync,
        decideCatchballApproval: noopAsync,
        markActivityRead: noopAsync,
        importIsoCatalog: noopAsync,
        restoreDemoIso: noopAsync,
        addTeamMember: noopAsync,
        updateTeamMember: noopAsync,
        removeTeamMember: noopAsync,
      };
    }

    // Legacy or signed-out state (hierarchyData === undefined)
    return {
      isLocalExampleWorkspace: false,
      localExampleChangeCount: sessionState.changeCount,
      localExamplePersonas: LOCAL_HIERARCHY_PERSONAS,
      activeLocalPersonaUid: persona.uid,
      openLocalExampleWorkspace: openLocal,
      exitLocalExampleWorkspace: exitLocal,
      resetLocalExampleWorkspace: resetLocal,
      selectLocalExamplePersona: selectPersona,
      authReady: true,
      user: signedInLegacy
        ? ({
            uid: 'uid_legacy_admin',
            displayName: 'Legacy Admin',
            email: 'admin@legacy.local',
          } as WorkspaceContextValue['user'])
        : null,
      userProfile: signedInLegacy
        ? {
            uid: 'uid_legacy_admin',
            displayName: 'Legacy Admin',
            email: 'admin@legacy.local',
            defaultWorkspaceId: LEGACY_NORDIC_DOC.id,
          }
        : null,
      loadingWorkspace: false,
      firestoreError: null,
      clearFirestoreError: () => {},
      signInWithGoogle: noopAsync,
      signOutUser: noopAsync,
      workspaces,
      activeWorkspace: signedInLegacy ? LEGACY_NORDIC_DOC : null,
      enabledModules: LOCAL_HIERARCHY_ENABLED_MODULES,
      packageTier: 'enterprise',
      isModuleEnabled: () => true,
      updateWorkspaceModules: noopAsync,
      applyPackageTier: noopAsync,
      switchWorkspace: switchWs,
      createWorkspace: noopAsync,
      createBlankWorkspace: noopNullAsync,
      createWorkspaceFromWizard: noopNullAsync,
      seedOrResetWorkspace: noopAsync,
      retryWorkspaceSetup: noopAsync,
      theme: 'light',
      toggleTheme: () => {},
      uiMode: 'focus',
      setUiMode: () => {},
      quickCreateOpen: false,
      openQuickCreate: () => {},
      closeQuickCreate: () => {},
      route,
      routeId,
      routeGroup: 'overview',
      navigate,
      scope: 'Organization',
      year: '2027',
      setScope: noopAsync,
      setYear: noopAsync,
      actualRole: 'Administratör',
      activeRole: 'Administratör',
      isActualAdmin: true,
      setPreviewRole: () => {},
      myFocusOwner: 'Site Manager',
      setMyFocusOwner: () => {},
      members: [],
      plans: [],
      goals: [
        {
          id: 'G-LEGACY-01',
          workspaceId: LEGACY_NORDIC_DOC.id,
          ownerUid: 'uid_legacy_admin',
          memberUids: ['uid_legacy_admin'],
          title: 'Legacy Nordic Strategy Goal',
          level: 'Organization',
          owner: 'Site Manager',
          target: 95,
          unit: '%',
          kpi: 'K-LEGACY-01',
          approval: 'Approved',
          performance: 'On track',
          year: '2027',
          status: 'Active',
          revision: 1,
        },
      ],
      kpis: [
        {
          id: 'K-LEGACY-01',
          workspaceId: LEGACY_NORDIC_DOC.id,
          ownerUid: 'uid_legacy_admin',
          memberUids: ['uid_legacy_admin'],
          name: 'Legacy On-Time Delivery',
          unit: '%',
          direction: 'higher',
          tolerance: 2,
          targets: [95, 95, 95, 95, 95, 95, 95, 95, 95, 95, 95, 95],
          values: [94, 96, null, null, null, null, null, null, null, null, null, null],
        },
      ],
      initiatives: [],
      projects: [],
      tasks: [],
      relations: [],
      kpiOwners: [],
      pulseCards: [],
      safetyCross: [],
      blockers: [],
      reviews: [],
      catchballs: [],
      approvals: [],
      activities: [],
      isoStandards: ISO_EXAMPLE_CATALOG,
      isoCatalogSource: 'SafeQMS Legacy',
      domainSnapshot: {
        scope: 'Organization',
        year: '2027',
        activeRole: 'Administratör',
        goals: [],
        kpis: [],
        initiatives: [],
        projects: [],
        tasks: [],
        relations: [],
        kpiOwners: [],
        blockers: [],
        reviews: [],
        catchballs: [],
        approvals: [],
        isoStandards: ISO_EXAMPLE_CATALOG,
        isoCatalogSource: 'SafeQMS Legacy',
        activities: [],
      },
      hierarchyData: undefined,
      dailyTier: 'tier1',
      setDailyTier: () => {},
      safetyMonth: '2027-02',
      setSafetyMonth: () => {},
      toasts: [],
      toast: () => {},
      modal: { isOpen: false, type: 'alert', title: '', message: '' },
      showModal: async () => null,
      closeModal: () => {},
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
    };
  }, [
    localActive,
    signedInLegacy,
    persona,
    personaUid,
    sessionState.changeCount,
    projection,
    route,
    routeId,
    uiMode,
    navigate,
    completeOwnTask,
    resolveBlocker,
    reopenBlocker,
    alignCatchball,
    noopAsync,
    noopNullAsync,
    noopFalseAsync,
  ]);

  const renderPage = () => {
    switch (route) {
      case 'myfocus':
        return <MyFocusPage />;
      case 'goalskpis':
        return <GoalsKpisHubPage />;
      case 'overview':
        return <OverviewPage />;
      case 'catchballitem':
        return <CatchballDetailPage />;
      default:
        return <OverviewPage />;
    }
  };

  return (
    <LanguageProvider forcedLang={initialLang}>
      <WorkspaceDataProvider value={value}>
        <WalkthroughProvider>
          <AppShell>{renderPage()}</AppShell>
        </WalkthroughProvider>
      </WorkspaceDataProvider>
    </LanguageProvider>
  );
};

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
  clearLocalHierarchySessionState();
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  document.body.innerHTML = '';
});

test('MA-1: Production login screen exposes zero demo workspace controls and ID-hierarchy Basic user sees short AppShell menu', async () => {
  mount(<MainAppHarness initialLocalActive={false} />);

  // Production login screen must NOT expose the removed local example workspace button or banner
  assert.equal(document.querySelector('[data-testid="open-local-hierarchy-btn"]'), null);
  assert.equal(document.querySelector('[data-testid="local-example-bar"]'), null);
  assert.equal(document.querySelector('[data-testid="sidebar-open-local-example-btn"]'), null);

  // Mount isolated ID-hierarchy workspace fixture in test harness -> AppShell stays clean (no demo bar)
  await act(async () => {
    harnessControl!.openLocal('uid_upp_basic');
  });

  await waitForSelector('[data-testid="basic-work-hierarchy-view"]');
  assert.equal(document.querySelector('[data-testid="local-example-bar"]'), null);
  assert.equal(document.querySelector('[data-testid="local-persona-select"]'), null);

  // Short Basic user sidebar menu: Mitt arbete, Mina mål (Hjälp moved to top-right profile menu)
  const nav = document.querySelector('nav[aria-label="Vardagsmeny"]');
  assert.ok(nav, 'Basic user short navigation should render inside ordinary AppShell');
  assert.match(nav.textContent || '', /Mitt arbete/);
  assert.match(nav.textContent || '', /Mina mål/);
  assert.doesNotMatch(nav.textContent || '', /Hjälp|Kom igång/);
  assert.doesNotMatch(nav.textContent || '', /Catchball/);

  const profileTrigger = document.querySelector('[data-testid="profile-menu-trigger"]') as HTMLButtonElement;
  assert.ok(profileTrigger, 'Expected top-right profile menu trigger');
  await act(async () => {
    profileTrigger.click();
  });
  const profileMenu = document.querySelector('[data-testid="profile-account-menu"]');
  assert.ok(profileMenu, 'Expected profile menu to open');
  assert.match(profileMenu.textContent || '', /Hjälp & SOP-guide/);
  assert.equal(profileMenu.querySelector('[data-testid="profile-menu-onboarding"]'), null);
});

test('MA-2: Uppsala Basic user completes own task (persists across reload), opens pulse card read-only, sees separated goals', async () => {
  mount(<MainAppHarness initialLocalActive={true} initialPersonaUid="uid_upp_basic" />);

  await waitForSelector('[data-testid="basic-work-hierarchy-view"]');
  assert.ok(document.querySelector('[data-testid="bw-task-row-T_UPP_OWN"]'));
  assert.ok(document.querySelector('[data-testid="bw-task-row-T_UPP_OTHER"]'));
  assert.equal(document.querySelector('[data-testid="bw-complete-task-T_UPP_OTHER"]'), null);
  assert.equal(document.querySelector('[data-testid="bw-task-row-T_FAL_OWN"]'), null);

  // Open pulse card -> inline read-only detail shown, status stays unchanged
  const openPulseBtn = await waitForSelector('[data-testid="bw-open-pulse-PC_UPP_01"]');
  await act(async () => {
    openPulseBtn.click();
  });
  const detail = await waitForSelector('[data-testid="bw-pulse-detail"]');
  assert.match(detail.textContent || '', /Mikrostopp etikettering Uppsala/);
  assert.match(detail.textContent || '', /Status: Teamåtgärd/);
  assert.match(
    document.querySelector('[data-testid="bw-pulse-row-PC_UPP_01"]')?.textContent || '',
    /Teamåtgärd/,
    'Opening pulse card must not change its status'
  );

  // Complete own task -> disappears from open "Att göra nu" list
  const completeBtn = await waitForSelector('[data-testid="bw-complete-task-T_UPP_OWN"]');
  await act(async () => {
    completeBtn.click();
  });
  await waitForCondition(
    () => document.querySelector('[data-testid="bw-task-row-T_UPP_OWN"]') === null,
    'T_UPP_OWN removed from open to-do list after completion'
  );
  assert.equal(
    loadLocalHierarchySessionState().tasks.find((t) => t.id === 'T_UPP_OWN')?.status,
    'Done',
    'sessionStorage should persist Done status'
  );

  // Simulate full browser reload (unmount + remount reading sessionStorage)
  mount(<MainAppHarness initialLocalActive={true} initialPersonaUid="uid_upp_basic" />);
  await waitForSelector('[data-testid="basic-work-hierarchy-view"]');
  assert.equal(
    document.querySelector('[data-testid="bw-task-row-T_UPP_OWN"]'),
    null,
    'Completed own task must stay completed (absent from open list) across reload via sessionStorage'
  );

  // Navigate to Mina mål via ordinary sidebar button
  const myGoalsBtn = Array.from(document.querySelectorAll('nav button')).find((b) =>
    (b.textContent || '').includes('Mina mål')
  ) as HTMLButtonElement | undefined;
  assert.ok(myGoalsBtn, 'Mina mål nav button should exist');
  await act(async () => {
    myGoalsBtn.click();
  });
  await waitForSelector('[data-testid="gk-basic-hierarchy"]');
  assert.match(
    document.querySelector('[data-testid="gk-basic-direct-goals"]')?.textContent || '',
    /Minska ställtid/
  );
  assert.match(
    document.querySelector('[data-testid="gk-basic-parent-goals"]')?.textContent || '',
    /Koncernmål OEE 80 %/
  );
});

test('MA-3: Scoped unit-ID isolation separates Falkenberg vs Uppsala, supports Both sites, and blocks Unassigned user', async () => {
  mount(<MainAppHarness initialLocalActive={true} initialPersonaUid="uid_upp_basic" />);
  await waitForSelector('[data-testid="bw-task-row-T_UPP_OWN"]');

  // Switch to Falkenberg Basic user (same department name "Produktion", distinct unit ID)
  await act(async () => {
    harnessControl!.selectPersona('uid_fal_basic');
  });
  await waitForSelector('[data-testid="bw-task-row-T_FAL_OWN"]');
  assert.equal(document.querySelector('[data-testid="bw-task-row-T_UPP_OWN"]'), null);
  assert.match(document.body.textContent || '', /Koncern › Falkenberg › Produktion/);

  // Switch to Both sites Basic user
  await act(async () => {
    harnessControl!.selectPersona('uid_both_basic');
  });
  await waitForSelector('[data-testid="bw-task-row-T_FAL_BOTH"]');
  assert.match(document.body.textContent || '', /Koncern › Uppsala › Produktion/);
  assert.match(document.body.textContent || '', /Koncern › Falkenberg › Produktion/);

  // Switch to Unassigned Basic user
  await act(async () => {
    harnessControl!.selectPersona('uid_none_basic');
  });
  const noAssign = await waitForSelector('[data-testid="basic-work-zero-assignment"]');
  assert.match(noAssign.textContent || '', /Ingen tilldelad avdelning|Ingen tilldelad enhet|Ingen enhetstilldelning/i);
  assert.equal(document.querySelector('[data-testid="bw-task-row-T_UPP_OWN"]'), null);
  assert.equal(document.querySelector('[data-testid="bw-task-row-T_FAL_OWN"]'), null);
});

test('MA-4: Department director lands on Min avdelning and completes KPI actual, Catchball alignment, and blocker resolution without affecting Falkenberg', async () => {
  mount(<MainAppHarness initialLocalActive={true} initialPersonaUid="uid_upp_dir" />);

  await waitForSelector('[data-testid="dept-focus-page"]');
  assert.match(document.body.textContent || '', /Min avdelning/);

  // Only Uppsala series, proposal, and blocker visible (zero Falkenberg leakage)
  assert.ok(document.querySelector('[data-testid="dept-kpi-row-kser_oee_uppsala_prod_2027"]'));
  assert.equal(document.querySelector('[data-testid="dept-kpi-row-kser_oee_falkenberg_prod_2027"]'), null);
  assert.ok(document.querySelector('[data-testid="dept-catchball-row-CB_UPP_OEE"]'));
  assert.equal(document.querySelector('[data-testid="dept-catchball-row-CB_FAL_OEE"]'), null);
  assert.ok(document.querySelector('[data-testid="dept-blocker-row-BLK_UPP_01"]'));
  assert.equal(document.querySelector('[data-testid="dept-blocker-row-BLK_FAL_01"]'), null);

  // 1. Rapportera utfall -> save 74% for Uppsala Produktion
  const kpiInput = (await waitForSelector(
    '[data-testid="dept-kpi-input-kser_oee_uppsala_prod_2027"]'
  )) as HTMLInputElement;
  await act(async () => {
    setReactInputValue(kpiInput, '74');
  });
  const saveBtn = await waitForSelector('[data-testid="dept-kpi-save-kser_oee_uppsala_prod_2027"]');
  await act(async () => {
    saveBtn.click();
  });
  await waitForCondition(
    () =>
      (document.querySelector('[data-testid="dept-kpi-actual-kser_oee_uppsala_prod_2027"]')?.textContent || '').includes(
        '74'
      ),
    'Uppsala OEE updated to 74'
  );

  // 2. Hantera hinder -> mark Uppsala blocker resolved
  const resolveBtn = await waitForSelector('[data-testid="dept-blocker-resolve-BLK_UPP_01"]');
  await act(async () => {
    resolveBtn.click();
  });
  await waitForCondition(
    () => (document.querySelector('[data-testid="dept-blocker-row-BLK_UPP_01"]')?.textContent || '').includes('Löst'),
    'Uppsala blocker resolved'
  );

  // 3. Svara på förslag -> open real CatchballDetailPage & align
  const openCbBtn = await waitForSelector('[data-testid="dept-catchball-open-CB_UPP_OEE"]');
  await act(async () => {
    openCbBtn.click();
  });
  await waitForCondition(
    () => (document.body.textContent || '').includes('CB_UPP_OEE'),
    'CatchballDetailPage opened for CB_UPP_OEE'
  );
  const alignBtn = Array.from(document.querySelectorAll('button')).find((b) =>
    (b.textContent || '').includes('Enas & förankra')
  ) as HTMLButtonElement | undefined;
  assert.ok(alignBtn, 'Real CatchballDetailPage should show Enas & förankra button for Department director');
  await act(async () => {
    alignBtn.click();
  });
  await waitForCondition(
    () => (document.body.textContent || '').includes('Förankrad'),
    'Catchball CB_UPP_OEE aligned'
  );

  // Switch to VD to verify Uppsala = 74 % and Falkenberg untouched = 76 %
  await act(async () => {
    harnessControl!.selectPersona('uid_ceo');
  });
  await waitForSelector('[data-testid="vd-overview-page"]');
  assert.match(
    document.querySelector('[data-testid="vd-kpi-actual-kser_oee_uppsala_prod_2027"]')?.textContent || '',
    /74 %/
  );
  assert.match(
    document.querySelector('[data-testid="vd-kpi-actual-kser_oee_falkenberg_prod_2027"]')?.textContent || '',
    /76 %/
  );
});

test('MA-5: VD lands on Koncernöversikt with 9 unique goals, zero double-counting, and separated unit drill-down', async () => {
  mount(<MainAppHarness initialLocalActive={true} initialPersonaUid="uid_ceo" />);

  await waitForSelector('[data-testid="vd-overview-page"]');
  assert.equal(document.querySelector('[data-testid="vd-unique-goals-count"]')?.textContent?.trim(), '9');
  assert.equal(document.querySelector('[data-testid="vd-org-goals-count"]')?.textContent?.trim(), '2');

  // Drill into Uppsala plant first, then Uppsala Produktion department
  const drillUppSite = await waitForSelector('[data-testid="vd-drill-site_uppsala"]');
  await act(async () => {
    drillUppSite.click();
  });
  const drillUpp = await waitForSelector('[data-testid="vd-drill-dept_uppsala_prod"]');
  await act(async () => {
    drillUpp.click();
  });
  assert.match(
    document.querySelector('[data-testid="vd-drill-own-goals"]')?.textContent || '',
    /Uppsala Produktion · Minska ställtid/
  );
  assert.match(
    document.querySelector('[data-testid="vd-drill-parent-goals"]')?.textContent || '',
    /Koncernmål OEE 80 %/
  );

  // Switch to Falkenberg plant, then drill into Falkenberg Produktion department
  const drillFalSite = await waitForSelector('[data-testid="vd-drill-site_falkenberg"]');
  await act(async () => {
    drillFalSite.click();
  });
  const drillFal = await waitForSelector('[data-testid="vd-drill-dept_falkenberg_prod"]');
  await act(async () => {
    drillFal.click();
  });
  assert.match(
    document.querySelector('[data-testid="vd-drill-own-goals"]')?.textContent || '',
    /Falkenberg Produktion · Privat effektiviseringsmål/
  );
  assert.doesNotMatch(
    document.querySelector('[data-testid="vd-drill-own-goals"]')?.textContent || '',
    /Uppsala/
  );
});

test('MA-6: Auditor is strictly read-only and Reset restores all example data cleanly', async () => {
  // First mutate Uppsala OEE as Department director
  mount(<MainAppHarness initialLocalActive={true} initialPersonaUid="uid_upp_dir" />);
  const kpiInput = (await waitForSelector(
    '[data-testid="dept-kpi-input-kser_oee_uppsala_prod_2027"]'
  )) as HTMLInputElement;
  await act(async () => {
    setReactInputValue(kpiInput, '79');
  });
  await act(async () => {
    (await waitForSelector('[data-testid="dept-kpi-save-kser_oee_uppsala_prod_2027"]')).click();
  });
  await waitForCondition(
    () =>
      (document.querySelector('[data-testid="dept-kpi-actual-kser_oee_uppsala_prod_2027"]')?.textContent || '').includes(
        '79'
      ),
    'Uppsala OEE set to 79 before reset'
  );

  // Switch to Auditor
  await act(async () => {
    harnessControl!.selectPersona('uid_upp_auditor');
  });
  await waitForSelector('[data-testid="gk-auditor-hierarchy"]');
  const pageContainer = document.querySelector('[data-testid="gk-auditor-hierarchy"]')!;
  assert.equal(pageContainer.querySelectorAll('input').length, 0, 'Auditor must have 0 inputs');
  assert.equal(pageContainer.querySelectorAll('button').length, 0, 'Auditor must have 0 write buttons');
  assert.doesNotMatch(pageContainer.textContent || '', /Falkenberg/);

  // Reset test fixture session state via harness (AppShell exposes no production demo reset button)
  assert.equal(document.querySelector('[data-testid="local-reset-btn"]'), null);
  await act(async () => {
    harnessControl!.resetLocal();
  });

  // Switch back to Department director and verify Uppsala OEE is back to 71
  await act(async () => {
    harnessControl!.selectPersona('uid_upp_dir');
  });
  await waitForSelector('[data-testid="dept-focus-page"]');
  assert.match(
    document.querySelector('[data-testid="dept-kpi-actual-kser_oee_uppsala_prod_2027"]')?.textContent || '',
    /71 %/,
    'Reset must restore Uppsala OEE back to initial 71 %'
  );
});

test('MA-7: Switching back to a real shared workspace (Nordic Operations simulation) renders shared view with zero auto-writes and zero demo sidebar buttons', async () => {
  const legacyMutations: string[] = [];
  mount(
    <MainAppHarness
      initialSignedInLegacy={true}
      initialLocalActive={true}
      initialPersonaUid="uid_ceo"
      onLegacyMutation={(op) => legacyMutations.push(op)}
    />
  );

  await waitForSelector('[data-testid="vd-overview-page"]');
  assert.equal(document.querySelector('[data-testid="local-exit-btn"]'), null);

  await act(async () => {
    harnessControl!.exitLocal();
  });

  await waitForCondition(
    () => (document.body.textContent || '').includes('Legacy Nordic Strategy Goal'),
    'Legacy overview loaded'
  );
  assert.equal(document.querySelector('[data-testid="local-example-bar"]'), null);
  assert.equal(document.querySelector('[data-testid="sidebar-open-local-example-btn"]'), null);
  assert.equal(legacyMutations.length, 0, 'Opening legacy workspace must trigger zero automatic writes');
});

test('MA-8: Don’t Make Me Think — Att göra nu excludes colleague tasks, shows completion confirmation + Klara uppgifter after Klarmarkera', async () => {
  mount(<MainAppHarness initialLocalActive={true} initialPersonaUid="uid_upp_basic" />);
  await waitForSelector('[data-testid="basic-work-hierarchy-view"]');

  // Att göra nu contains own task and pulse card, NEVER colleague read-only task
  const todoList = await waitForSelector('[data-testid="basic-work-todo-list"]');
  assert.ok(todoList.querySelector('[data-testid="bw-task-row-T_UPP_OWN"]'), 'Own task must be in Att göra nu');
  assert.ok(todoList.querySelector('[data-testid="bw-pulse-row-PC_UPP_01"]'), 'Own unit pulse card must be in Att göra nu');
  assert.equal(
    todoList.querySelector('[data-testid="bw-task-row-T_UPP_OTHER"]'),
    null,
    'Colleague read-only task must NOT appear inside Att göra nu'
  );

  // Colleague task sits in a separate collapsed secondary section outside Att göra nu
  const colleagueDetails = (await waitForSelector('[data-testid="bw-colleague-tasks-section"]')) as HTMLDetailsElement;
  assert.equal(colleagueDetails.open, false, 'Colleague read-only section must be collapsed by default');
  assert.ok(colleagueDetails.querySelector('[data-testid="bw-readonly-task-T_UPP_OTHER"]'));
  assert.equal(colleagueDetails.querySelector('[data-testid="bw-complete-task-T_UPP_OTHER"]'), null);

  // Complete own task -> clear confirmation banner + visible under Klara uppgifter
  const completeBtn = await waitForSelector('[data-testid="bw-complete-task-T_UPP_OWN"]');
  await act(async () => {
    completeBtn.click();
  });

  const confirm = await waitForSelector('[data-testid="bw-complete-confirmation"]');
  assert.match(confirm.textContent || '', /Klarmarkerad/i);
  assert.match(confirm.textContent || '', /Kalibrera verktygsvagn Linje 1 \(Uppsala\)/);
  assert.match(confirm.textContent || '', /Klara uppgifter/i);

  const completedSection = await waitForSelector('[data-testid="bw-completed-tasks-section"]');
  assert.ok(
    completedSection.querySelector('[data-testid="bw-done-task-row-T_UPP_OWN"]'),
    'Completed task must be listed inside Klara uppgifter'
  );

  // After reload, completed task remains under Klara uppgifter (not vanished)
  mount(<MainAppHarness initialLocalActive={true} initialPersonaUid="uid_upp_basic" />);
  await waitForSelector('[data-testid="basic-work-hierarchy-view"]');
  const reloadedCompleted = await waitForSelector('[data-testid="bw-completed-tasks-section"]');
  assert.ok(reloadedCompleted.querySelector('[data-testid="bw-done-task-row-T_UPP_OWN"]'));
});

test('MA-9: Plain Swedish wording across Basic, Department director, VD, and Revisor views (no technical jargon in headings)', async () => {
  // 1. Basic user view
  mount(<MainAppHarness initialLocalActive={true} initialPersonaUid="uid_upp_basic" />);
  const basicView = await waitForSelector('[data-testid="basic-work-hierarchy-view"]');
  const basicText = basicView.textContent || '';
  assert.match(basicText, /Mål för din avdelning/);
  assert.match(basicText, /Överordnade mål/);
  assert.doesNotMatch(basicText, /enhets-ID|sammanhang|site-mål/i);

  // 2. Department director view: explicit period + unit + confirmation with saved value
  await act(async () => {
    harnessControl!.selectPersona('uid_upp_dir');
  });
  const deptView = await waitForSelector('[data-testid="dept-focus-page"]');
  const deptText = deptView.textContent || '';
  assert.match(deptText, /Period:\s*Februari 2027/i);
  assert.match(deptText, /Koncern › Uppsala › Produktion/);
  assert.match(deptText, /Mål för din avdelning/);
  assert.match(deptText, /Överordnade mål/);
  assert.doesNotMatch(deptText, /enhets-ID|sammanhang|Catchball-förslag/i);

  const kpiInput = (await waitForSelector(
    '[data-testid="dept-kpi-input-kser_oee_uppsala_prod_2027"]'
  )) as HTMLInputElement;
  await act(async () => {
    setReactInputValue(kpiInput, '74');
  });
  await act(async () => {
    (await waitForSelector('[data-testid="dept-kpi-save-kser_oee_uppsala_prod_2027"]')).click();
  });
  const feedback = await waitForSelector('[data-testid="dept-kpi-feedback"]');
  assert.match(feedback.textContent || '', /Utfall sparat:\s*74 % för februari 2027 \(Koncern › Uppsala › Produktion\)/);

  // 3. VD overview: plain Swedish drill-down heading, full paths for both Produktion, no double-counting statement
  await act(async () => {
    harnessControl!.selectPersona('uid_ceo');
  });
  const vdView = await waitForSelector('[data-testid="vd-overview-page"]');
  const vdText = vdView.textContent || '';
  assert.match(vdText, /Välj anläggning eller avdelning/);
  assert.match(vdText, /Koncern › Uppsala › Produktion/);
  assert.match(vdText, /Koncern › Falkenberg › Produktion/);
  assert.match(vdText, /räknas (inte två gånger|aldrig två gånger|bara en gång)/i);
  assert.doesNotMatch(vdText, /enhets-ID|sammanhang|manual_only|egna site-/i);

  // 4. Revisor view: Swedish "Revisor" label and strictly read-only
  await act(async () => {
    harnessControl!.selectPersona('uid_upp_auditor');
  });
  const auditorView = await waitForSelector('[data-testid="gk-auditor-hierarchy"]');
  const auditorText = auditorView.textContent || '';
  assert.match(auditorText, /Revisor · endast läsläge/);
  assert.doesNotMatch(auditorText, /Auditor|sammanhang|enhets-ID/i);
  assert.equal(auditorView.querySelectorAll('input').length, 0);
  assert.equal(auditorView.querySelectorAll('button').length, 0);
});

test('MA-10: Sidebar shows Swedish "Daglig styrning" and English "Daily Board" in both Focus and Full modes without changing route', async () => {
  const navigatedRoutes: AppRoute[] = [];

  // 1. Swedish Focus mode (VD)
  mount(
    <MainAppHarness
      initialLocalActive={true}
      initialPersonaUid="uid_ceo"
      initialLang="sv"
      initialUiMode="focus"
      onNavigate={(r) => navigatedRoutes.push(r)}
    />
  );
  await waitForSelector('[data-testid="vd-overview-page"]');
  const svFocusNavs = Array.from(document.querySelectorAll('nav'));
  const svFocusText = svFocusNavs.map((n) => n.textContent || '').join(' ');
  assert.match(svFocusText, /Daglig styrning/);
  assert.doesNotMatch(svFocusText, /Daily Board/);

  const svDailyBtn = Array.from(document.querySelectorAll('nav button')).find((b) =>
    (b.textContent || '').includes('Daglig styrning')
  ) as HTMLButtonElement | undefined;
  assert.ok(svDailyBtn, 'Swedish Focus sidebar must expose Daglig styrning button');
  await act(async () => {
    svDailyBtn.click();
  });
  assert.equal(navigatedRoutes.at(-1), 'daily', 'Clicking Daglig styrning must still navigate to unchanged route "daily"');

  // 2. Swedish Full mode (VD) -> expand "Daglig drift" group
  mount(
    <MainAppHarness
      initialLocalActive={true}
      initialPersonaUid="uid_ceo"
      initialLang="sv"
      initialUiMode="full"
    />
  );
  await waitForSelector('[data-testid="vd-overview-page"]');
  const svDailyGroupBtn = Array.from(document.querySelectorAll('nav button')).find((b) =>
    (b.textContent || '').includes('Daglig drift')
  ) as HTMLButtonElement | undefined;
  assert.ok(svDailyGroupBtn, 'Swedish Full sidebar must have Daglig drift group');
  await act(async () => {
    svDailyGroupBtn.click();
  });
  const svFullText = Array.from(document.querySelectorAll('nav'))
    .map((n) => n.textContent || '')
    .join(' ');
  assert.match(svFullText, /Daglig styrning/);
  assert.doesNotMatch(svFullText, /Daily Board/);

  // 3. English Focus mode (VD) -> Daily Board unchanged
  mount(
    <MainAppHarness
      initialLocalActive={true}
      initialPersonaUid="uid_ceo"
      initialLang="en"
      initialUiMode="focus"
      onNavigate={(r) => navigatedRoutes.push(r)}
    />
  );
  await waitForSelector('[data-testid="vd-overview-page"]');
  const enFocusText = Array.from(document.querySelectorAll('nav'))
    .map((n) => n.textContent || '')
    .join(' ');
  assert.match(enFocusText, /Daily Board/);
  assert.doesNotMatch(enFocusText, /Daglig styrning/);

  const enDailyBtn = Array.from(document.querySelectorAll('nav button')).find((b) =>
    (b.textContent || '').includes('Daily Board')
  ) as HTMLButtonElement | undefined;
  assert.ok(enDailyBtn, 'English Focus sidebar must keep Daily Board label');
  await act(async () => {
    enDailyBtn.click();
  });
  assert.equal(navigatedRoutes.at(-1), 'daily', 'Clicking Daily Board must navigate to unchanged route "daily"');

  // 4. English Full mode (VD) -> ensure "Daily Operations" group is open, Daily Board unchanged
  mount(
    <MainAppHarness
      initialLocalActive={true}
      initialPersonaUid="uid_ceo"
      initialLang="en"
      initialUiMode="full"
    />
  );
  await waitForSelector('[data-testid="vd-overview-page"]');
  const enDailyGroupBtn = Array.from(document.querySelectorAll('nav button')).find((b) =>
    (b.textContent || '').includes('Daily Operations')
  ) as HTMLButtonElement | undefined;
  assert.ok(enDailyGroupBtn, 'English Full sidebar must have Daily Operations group');
  if (enDailyGroupBtn.getAttribute('aria-expanded') !== 'true') {
    await act(async () => {
      enDailyGroupBtn.click();
    });
  }
  const enFullText = Array.from(document.querySelectorAll('nav'))
    .map((n) => n.textContent || '')
    .join(' ');
  assert.match(enFullText, /Daily Board/);
  assert.doesNotMatch(enFullText, /Daglig styrning/);
});

test('MA-11: VD Koncernöversikt two-level selector shows Group + plants first, reveals only active plant departments, resets on plant switch, and supports back navigation with 9 unique goals', async () => {
  mount(<MainAppHarness initialLocalActive={true} initialPersonaUid="uid_ceo" initialLang="sv" />);
  await waitForSelector('[data-testid="vd-overview-page"]');

  // Initial state: 9 unique goals, Koncern selected, primary row shows only Koncern + plants, no department row yet
  assert.equal(document.querySelector('[data-testid="vd-unique-goals-count"]')?.textContent?.trim(), '9');
  assert.equal(document.querySelector('[data-testid="vd-selected-breadcrumb"]')?.textContent?.trim(), 'Koncern');
  const primaryRow = await waitForSelector('[data-testid="vd-level-primary"]');
  assert.ok(primaryRow.querySelector('[data-testid="vd-drill-org_koncern"]'));
  assert.ok(primaryRow.querySelector('[data-testid="vd-drill-site_uppsala"]'));
  assert.ok(primaryRow.querySelector('[data-testid="vd-drill-site_falkenberg"]'));
  assert.equal(document.querySelector('[data-testid="vd-level-departments"]'), null, 'No department row before selecting a plant');
  assert.equal(document.querySelector('[data-testid="vd-drill-dept_uppsala_prod"]'), null);
  assert.equal(document.querySelector('[data-testid="vd-drill-dept_falkenberg_prod"]'), null);
  assert.equal(document.querySelector('[data-testid="vd-back-to-org"]'), null);
  assert.equal(document.querySelector('[data-testid="vd-back-to-site"]'), null);

  // Select Uppsala -> reveals ONLY Uppsala's departments in separate row
  const uppSiteBtn = (await waitForSelector('[data-testid="vd-drill-site_uppsala"]')) as HTMLButtonElement;
  assert.equal(uppSiteBtn.type, 'button');
  await act(async () => {
    uppSiteBtn.click();
  });
  assert.equal(document.querySelector('[data-testid="vd-selected-breadcrumb"]')?.textContent?.trim(), 'Koncern › Uppsala');
  assert.equal(uppSiteBtn.getAttribute('aria-pressed'), 'true');
  const uppDeptRow = await waitForSelector('[data-testid="vd-level-departments"]');
  assert.match(uppDeptRow.textContent || '', /Avdelningar i Uppsala/);
  assert.ok(uppDeptRow.querySelector('[data-testid="vd-drill-dept_uppsala_prod"]'));
  assert.equal(
    uppDeptRow.querySelector('[data-testid="vd-drill-dept_falkenberg_prod"]'),
    null,
    'Falkenberg Produktion must not appear while Uppsala is selected'
  );
  assert.ok(document.querySelector('[data-testid="vd-back-to-org"]'), 'Return to Koncern must be available');

  // Select Uppsala Produktion -> full path shown + back-to-Uppsala button works
  const uppDeptBtn = (await waitForSelector('[data-testid="vd-drill-dept_uppsala_prod"]')) as HTMLButtonElement;
  await act(async () => {
    uppDeptBtn.click();
  });
  assert.equal(
    document.querySelector('[data-testid="vd-selected-breadcrumb"]')?.textContent?.trim(),
    'Koncern › Uppsala › Produktion'
  );
  assert.equal(uppDeptBtn.getAttribute('aria-pressed'), 'true');
  assert.match(document.querySelector('[data-testid="vd-drill-own-goals"]')?.textContent || '', /Uppsala Produktion/);
  const backToSiteBtn = await waitForSelector('[data-testid="vd-back-to-site"]');
  assert.match(backToSiteBtn.textContent || '', /Tillbaka till Uppsala/);

  // Step back from department to its parent plant (Uppsala)
  await act(async () => {
    backToSiteBtn.click();
  });
  assert.equal(document.querySelector('[data-testid="vd-selected-breadcrumb"]')?.textContent?.trim(), 'Koncern › Uppsala');
  assert.equal(document.querySelector('[data-testid="vd-back-to-site"]'), null);
  assert.equal(
    document.querySelector('[data-testid="vd-drill-dept_uppsala_prod"]')?.getAttribute('aria-pressed'),
    'false'
  );

  // Re-select Uppsala Produktion, then switch directly to Falkenberg -> department selection resets to Falkenberg
  await act(async () => {
    (await waitForSelector('[data-testid="vd-drill-dept_uppsala_prod"]')).click();
  });
  assert.equal(
    document.querySelector('[data-testid="vd-selected-breadcrumb"]')?.textContent?.trim(),
    'Koncern › Uppsala › Produktion'
  );
  const falSiteBtn = (await waitForSelector('[data-testid="vd-drill-site_falkenberg"]')) as HTMLButtonElement;
  await act(async () => {
    falSiteBtn.click();
  });
  assert.equal(
    document.querySelector('[data-testid="vd-selected-breadcrumb"]')?.textContent?.trim(),
    'Koncern › Falkenberg',
    'Switching plant must reset department selection back to the newly selected plant'
  );
  assert.equal(document.querySelector('[data-testid="vd-back-to-site"]'), null);
  const falDeptRow = await waitForSelector('[data-testid="vd-level-departments"]');
  assert.match(falDeptRow.textContent || '', /Avdelningar i Falkenberg/);
  assert.ok(falDeptRow.querySelector('[data-testid="vd-drill-dept_falkenberg_prod"]'));
  assert.equal(
    falDeptRow.querySelector('[data-testid="vd-drill-dept_uppsala_prod"]'),
    null,
    'Uppsala Produktion must disappear immediately when switching to Falkenberg'
  );

  // Select Falkenberg Produktion -> distinct Produktion department, zero Uppsala leakage, still 9 unique goals
  const falDeptBtn = (await waitForSelector('[data-testid="vd-drill-dept_falkenberg_prod"]')) as HTMLButtonElement;
  await act(async () => {
    falDeptBtn.click();
  });
  assert.equal(
    document.querySelector('[data-testid="vd-selected-breadcrumb"]')?.textContent?.trim(),
    'Koncern › Falkenberg › Produktion'
  );
  assert.match(document.querySelector('[data-testid="vd-drill-own-goals"]')?.textContent || '', /Falkenberg Produktion/);
  assert.doesNotMatch(document.querySelector('[data-testid="vd-drill-own-goals"]')?.textContent || '', /Uppsala/);
  assert.equal(document.querySelector('[data-testid="vd-unique-goals-count"]')?.textContent?.trim(), '9');

  // Easy return to Koncern hides department row and preserves 9 unique goals
  const backToOrgBtn = await waitForSelector('[data-testid="vd-back-to-org"]');
  await act(async () => {
    backToOrgBtn.click();
  });
  assert.equal(document.querySelector('[data-testid="vd-selected-breadcrumb"]')?.textContent?.trim(), 'Koncern');
  assert.equal(document.querySelector('[data-testid="vd-level-departments"]'), null);
  assert.equal(document.querySelector('[data-testid="vd-unique-goals-count"]')?.textContent?.trim(), '9');
});

test('MA-12: Full English bilingual parity across Employee, Department director, VD, and Auditor views (zero hardcoded Swedish UI strings)', async () => {
  mount(<MainAppHarness initialLocalActive={true} initialPersonaUid="uid_upp_basic" initialLang="en" />);
  await waitForSelector('[data-testid="basic-work-hierarchy-view"]');

  // 1. Verify English persona metadata (fixture-level; no demo persona switcher rendered in production AppShell)
  assert.equal(document.querySelector('[data-testid="local-persona-select"]'), null);
  const enLabels = LOCAL_HIERARCHY_PERSONAS.map((p) => p.labelEn || '');
  assert.ok(enLabels.some((l) => l.includes('Employee · Uppsala Production')));
  assert.ok(enLabels.some((l) => l.includes('Department director · Uppsala Production')));
  assert.ok(enLabels.some((l) => l.includes('CEO · Group')));
  assert.ok(enLabels.some((l) => l.includes('Auditor · Uppsala Production')));
  assert.ok(
    enLabels.every((l) => !/Medarbetare|Avdelningschef|Revisor|VD ·/.test(l)),
    'English fixture labels must not leak Swedish role names'
  );

  // Singular English grammar in BasicWorkPage summary (1 own task · 1 pulse card)
  const summary = await waitForSelector('[data-testid="bw-todo-summary"]');
  assert.match(summary.textContent || '', /1 own task · 1 pulse card/);

  // 2. Department director in English: localized aria-label, KPI form submit & blocker confirmation
  await act(async () => {
    harnessControl!.selectPersona('uid_upp_dir');
  });
  await waitForSelector('[data-testid="dept-focus-page"]');
  const kpiInput = (await waitForSelector(
    '[data-testid="dept-kpi-input-kser_oee_uppsala_prod_2027"]'
  )) as HTMLInputElement;
  assert.match(kpiInput.getAttribute('aria-label') || '', /February 2027/);
  assert.doesNotMatch(kpiInput.getAttribute('aria-label') || '', /februari/i);

  await act(async () => {
    setReactInputValue(kpiInput, '73');
  });
  const form = kpiInput.closest('form');
  assert.ok(form, 'KPI input must be wrapped in a <form> for Enter-key submission');
  await act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  const feedback = await waitForSelector('[data-testid="dept-kpi-feedback"]');
  assert.match(feedback.textContent || '', /Actual saved:\s*73 % for February 2027/);

  const resolveBtn = await waitForSelector('[data-testid="dept-blocker-resolve-BLK_UPP_01"]');
  await act(async () => {
    resolveBtn.click();
  });
  const blockerFeedback = await waitForSelector('[data-testid="dept-kpi-feedback"]');
  assert.match(blockerFeedback.textContent || '', /Blocker marked resolved/i);

  // 3. VD in English: clickable plant summary card + English KPI labels in Goals & KPIs
  await act(async () => {
    harnessControl!.selectPersona('uid_ceo');
  });
  await waitForSelector('[data-testid="vd-overview-page"]');
  const uppCard = (await waitForSelector('[data-testid="vd-site-card-site_uppsala"]')) as HTMLButtonElement;
  assert.equal(uppCard.tagName, 'BUTTON', 'VD plant summary card should be a clickable button shortcut');
  await act(async () => {
    uppCard.click();
  });
  assert.equal(document.querySelector('[data-testid="vd-selected-breadcrumb"]')?.textContent?.trim(), 'Koncern › Uppsala');

  const goalsKpisNavBtn = Array.from(document.querySelectorAll('nav button')).find((b) =>
    (b.textContent || '').includes('Goals & KPIs')
  ) as HTMLButtonElement | undefined;
  assert.ok(goalsKpisNavBtn, 'Goals & KPIs nav button should exist for VD');
  await act(async () => {
    goalsKpisNavBtn.click();
  });
  const execGk = await waitForSelector('[data-testid="gk-executive-hierarchy"]');
  assert.match(execGk.textContent || '', /Actual:/);
  assert.match(execGk.textContent || '', /Period target:/);
  assert.match(execGk.textContent || '', /Year target:/);
  assert.doesNotMatch(execGk.textContent || '', /Utfall:|Periodmål:|Årsmål:/);

  // 4. Auditor in English: English KPI labels and strictly 0 inputs/buttons
  await act(async () => {
    harnessControl!.selectPersona('uid_upp_auditor');
  });
  const audView = await waitForSelector('[data-testid="gk-auditor-hierarchy"]');
  assert.match(audView.textContent || '', /Actual:/);
  assert.match(audView.textContent || '', /Period target:/);
  assert.match(audView.textContent || '', /Year target:/);
  assert.doesNotMatch(audView.textContent || '', /Utfall:|Periodmål:|Årsmål:/);
  assert.equal(audView.querySelectorAll('input').length, 0);
  assert.equal(audView.querySelectorAll('button').length, 0);
});

test('MA-13: Workflow polish & keyboard accessibility — 1-click jump to completed tasks, Escape closes pulse detail & mobile drawer, inline KPI validation, blocker reopen feedback, and clean fixture reset', async () => {
  mount(<MainAppHarness initialLocalActive={true} initialPersonaUid="uid_upp_basic" initialLang="sv" />);
  await waitForSelector('[data-testid="basic-work-hierarchy-view"]');

  // Skip-to-content link points to #main-content
  const skipLink = await waitForSelector('[data-testid="skip-to-content"]');
  assert.equal(skipLink.getAttribute('href'), '#main-content');
  assert.ok(document.querySelector('main#main-content'));

  // Mobile drawer opens and closes via Escape key
  const mobileOpenBtn = await waitForSelector('[data-testid="mobile-menu-open-btn"]');
  await act(async () => {
    mobileOpenBtn.click();
  });
  await waitForSelector('[data-testid="mobile-nav-drawer"]');
  await act(async () => {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  assert.equal(document.querySelector('[data-testid="mobile-nav-drawer"]'), null, 'Escape must close mobile drawer');

  // Open pulse card -> Escape closes detail panel cleanly
  await act(async () => {
    (await waitForSelector('[data-testid="bw-open-pulse-PC_UPP_01"]')).click();
  });
  await waitForSelector('[data-testid="bw-pulse-detail"]');
  await act(async () => {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  assert.equal(document.querySelector('[data-testid="bw-pulse-detail"]'), null, 'Escape must close pulse detail');

  // Complete own task -> 1-click "Visa klara uppgifter" button opens completed section
  await act(async () => {
    (await waitForSelector('[data-testid="bw-complete-task-T_UPP_OWN"]')).click();
  });
  const jumpBtn = await waitForSelector('[data-testid="bw-jump-completed-btn"]');
  const completedDetails = (await waitForSelector('[data-testid="bw-completed-tasks-section"]')) as HTMLDetailsElement;
  assert.equal(completedDetails.open, false);
  await act(async () => {
    jumpBtn.click();
  });
  assert.equal(completedDetails.open, true, '1-click jump button must expand Klara uppgifter');

  // Switch to Department director -> test empty KPI validation + blocker resolve/reopen feedback + dismiss
  await act(async () => {
    harnessControl!.selectPersona('uid_upp_dir');
  });
  await waitForSelector('[data-testid="dept-focus-page"]');
  const kpiInput = (await waitForSelector(
    '[data-testid="dept-kpi-input-kser_oee_uppsala_prod_2027"]'
  )) as HTMLInputElement;
  await act(async () => {
    setReactInputValue(kpiInput, '');
  });
  await act(async () => {
    kpiInput.closest('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  const errFeedback = await waitForSelector('[data-testid="dept-kpi-feedback"]');
  assert.equal(errFeedback.getAttribute('role'), 'alert');
  assert.match(errFeedback.textContent || '', /giltigt numeriskt värde/i);

  // Resolve and then reopen blocker with immediate confirmation feedback
  await act(async () => {
    (await waitForSelector('[data-testid="dept-blocker-resolve-BLK_UPP_01"]')).click();
  });
  let statusBanner = await waitForSelector('[data-testid="dept-kpi-feedback"]');
  assert.match(statusBanner.textContent || '', /Hinder markerat som åtgärdat/i);

  await act(async () => {
    (await waitForSelector('[data-testid="dept-blocker-reopen-BLK_UPP_01"]')).click();
  });
  statusBanner = await waitForSelector('[data-testid="dept-kpi-feedback"]');
  assert.match(statusBanner.textContent || '', /Hinder återöppnat/i);

  await act(async () => {
    (await waitForSelector('[data-testid="dept-feedback-dismiss"]')).click();
  });
  assert.equal(document.querySelector('[data-testid="dept-kpi-feedback"]'), null);

  // Reset via isolated test harness restores task state cleanly (no demo reset button in AppShell)
  assert.equal(document.querySelector('[data-testid="local-reset-btn"]'), null);
  await act(async () => {
    harnessControl!.resetLocal();
  });
  assert.equal(
    loadLocalHierarchySessionState().tasks.find((t) => t.id === 'T_UPP_OWN')?.status,
    'Open',
    'Harness fixture reset must restore task state cleanly'
  );
});



