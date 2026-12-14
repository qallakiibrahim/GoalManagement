// Dev/Test-only bridge that connects REAL SafeQMS pages (BasicWorkPage, GoalsKpisHubPage)
// to the local loopback Firestore Emulator via WorkspaceDataProvider.
// NEVER imports src/lib/firebase.ts or firebase-applet-config.json.
// Aborts clearly if dev flag is off, projectId is not demo-*, or emulator is unreachable.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { LanguageProvider } from '../../src/context/LanguageContext';
import {
  InjectedHierarchyData,
  WorkspaceContextValue,
  WorkspaceDataProvider,
} from '../../src/context/WorkspaceDataContext';
import { isOfflineDemoHierarchyActive } from '../../src/domain/hierarchyDevFlag';
import type { AppRoute } from '../../src/types/safeqms';
import {
  ALLOWED_EMULATOR_PROJECT_ID,
  EmulatorWorkspaceSnapshot,
  FirestoreSdkOps,
  assertOfflineEmulatorConfig,
  completeOwnTaskInEmulator,
  loadScopedWorkspaceFromEmulator,
  saveUnitKpiActualInEmulator,
} from './emulatorDataClient';

export interface EmulatorWorkspaceBridgeProps {
  db: any;
  ops: FirestoreSdkOps;
  workspaceId: string;
  uid: string;
  projectId?: string;
  host?: string;
  onNavigate?: (route: AppRoute, id?: string) => void;
  children?: React.ReactNode;
}

const noopAsync = async () => {};
const noopNullAsync = async () => null;
const noopFalseAsync = async () => false;

function buildInjectedWorkspaceValue(params: {
  snapshot: EmulatorWorkspaceSnapshot;
  hierarchyData: InjectedHierarchyData;
  onNavigate?: (route: AppRoute, id?: string) => void;
}): WorkspaceContextValue {
  const { snapshot, hierarchyData, onNavigate } = params;
  const role = snapshot.member.safeqmsRole;

  return {
    hierarchyData,
    authReady: true,
    user: null,
    userProfile: {
      uid: snapshot.member.uid,
      email: `${snapshot.member.uid}@synthetic.local`,
      displayName: snapshot.member.displayName,
      defaultWorkspaceId: snapshot.workspaceId,
    },
    loadingWorkspace: false,
    firestoreError: null,
    clearFirestoreError: () => {},
    signInWithGoogle: noopAsync,
    signOutUser: noopAsync,
    workspaces: [],
    activeWorkspace: null,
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
    updateWorkspaceModules: noopAsync,
    applyPackageTier: noopAsync,
    switchWorkspace: noopAsync,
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
    route: 'myfocus',
    routeId: '',
    routeGroup: 'daily',
    navigate: (route, id) => {
      onNavigate?.(route, id);
    },
    scope: 'Organization',
    year: '2027',
    setScope: noopAsync,
    setYear: noopAsync,
    actualRole: role,
    activeRole: role,
    isActualAdmin: role === 'Administratör',
    setPreviewRole: () => {},
    myFocusOwner: snapshot.member.displayName,
    setMyFocusOwner: () => {},
    members: [],
    plans: [],
    goals: [],
    kpis: [],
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
    isoStandards: [],
    isoCatalogSource: 'synthetic-emulator',
    domainSnapshot: {
      scope: 'Organization',
      year: '2027',
      activeRole: role,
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
      isoStandards: [],
      isoCatalogSource: 'synthetic-emulator',
      activities: [],
    },
    dailyTier: 'tier1',
    setDailyTier: () => {},
    safetyMonth: '2027-02',
    setSafetyMonth: () => {},
    toasts: [],
    toast: () => {},
    modal: { isOpen: false, type: 'alert', title: '', message: '' },
    showModal: noopNullAsync,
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
    toggleTaskStatus: async (taskId) => hierarchyData.completeOwnTask(taskId),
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
}

export const EmulatorWorkspaceBridge: React.FC<EmulatorWorkspaceBridgeProps> = ({
  db,
  ops,
  workspaceId,
  uid,
  projectId = ALLOWED_EMULATOR_PROJECT_ID,
  host = '127.0.0.1',
  onNavigate,
  children,
}) => {
  const [snapshot, setSnapshot] = useState<EmulatorWorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const flagActive = isOfflineDemoHierarchyActive(projectId);

  const loadData = useCallback(async () => {
    if (!flagActive) {
      setError('Utvecklings-/testläget för ID-hierarki är avstängt.');
      setSnapshot(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      assertOfflineEmulatorConfig(projectId, host);
      const next = await loadScopedWorkspaceFromEmulator({
        db,
        ops,
        projectId,
        host,
        workspaceId,
        uid,
      });
      setSnapshot(next);
    } catch (err: any) {
      setError(err?.message || String(err));
      setSnapshot(null);
    } finally {
      setLoading(false);
    }
  }, [flagActive, db, ops, projectId, host, workspaceId, uid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const completeOwnTask = useCallback(
    async (taskId: string): Promise<boolean> => {
      try {
        await completeOwnTaskInEmulator({
          db,
          ops,
          projectId,
          host,
          workspaceId,
          taskId,
          updatedAt: '2027-02-05',
        });
        await loadData();
        return true;
      } catch {
        return false;
      }
    },
    [db, ops, projectId, host, workspaceId, loadData]
  );

  const saveUnitKpiActual = useCallback(
    async (seriesId: string, nextValues: (number | null)[]): Promise<boolean> => {
      try {
        await saveUnitKpiActualInEmulator({
          db,
          ops,
          projectId,
          host,
          workspaceId,
          seriesId,
          values: nextValues,
        });
        await loadData();
        return true;
      } catch {
        return false;
      }
    },
    [db, ops, projectId, host, workspaceId, loadData]
  );

  const workspaceValue = useMemo<WorkspaceContextValue | null>(() => {
    if (!snapshot) return null;
    const hierarchyData: InjectedHierarchyData = {
      enabled: true,
      projectId,
      workspaceId,
      memberUid: snapshot.member.uid,
      memberDisplayName: snapshot.member.displayName,
      assignedUnitIds: snapshot.member.assignedUnitIds,
      contextAncestorUnitIds: snapshot.member.contextAncestorUnitIds,
      units: snapshot.orgUnits,
      directGoals: snapshot.directGoals,
      parentContextGoals: snapshot.parentContextGoals,
      allGoals: snapshot.allGoals,
      tasks: snapshot.tasks,
      pulseCards: snapshot.pulseCards,
      kpiDefinitions: snapshot.kpiDefinitions,
      kpiSeries: snapshot.kpiSeries,
      completeOwnTask,
      saveUnitKpiActual,
      reload: loadData,
    };
    return buildInjectedWorkspaceValue({ snapshot, hierarchyData, onNavigate });
  }, [snapshot, projectId, workspaceId, completeOwnTask, saveUnitKpiActual, loadData, onNavigate]);

  if (loading) {
    return <div data-testid="bridge-loading">Laddar från lokal Firestore-emulator...</div>;
  }
  if (error || !workspaceValue) {
    return (
      <div role="alert" data-testid="bridge-error">
        {error || 'Kunde inte initiera lokal emulatorbrygga.'}
      </div>
    );
  }

  return (
    <LanguageProvider>
      <WorkspaceDataProvider value={workspaceValue}>
        <div data-testid="bridge-ready">{children}</div>
      </WorkspaceDataProvider>
    </LanguageProvider>
  );
};
