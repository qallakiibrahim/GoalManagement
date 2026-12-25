import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  stripUndefined,
  testConnection,
  toValidDocId,
} from '../lib/firebase';
import {
  ALL_SCOPES,
  ASSIGNED_DEPARTMENT,
  ASSIGNED_SITE,
  AppRoute,
  CatchballThread,
  EnabledModules,
  EscalatedBlocker,
  EscalationTier,
  FiveWhyStep,
  GoalApproval,
  GoalHorizon,
  IndustryTemplateId,
  Initiative,
  IsoStandard,
  KpiMetric,
  KpiOwnerLink,
  LocalExampleScenario,
  MatrixRelation,
  PackageTier,
  PdcaReview,
  ProjectA3,
  ProjectTask,
  PulseCard,
  RouteGroup,
  SAFEQMS_ROLES,
  SafeQmsRole,
  SafetyCrossMonth,
  SafetyDayState,
  StrategicGoal,
  StrategyPlan,
  UiMode,
  UserProfile,
  WorkspaceActivity,
  WorkspaceDoc,
  WorkspaceMember,
  WorkspaceModuleKey,
  formatRoleLabel,
} from '../types/safeqms';
import {
  DomainSnapshot,
  ParsedCsvRecord,
  blockerTargetInfo,
  cbCanAct,
  cbTurn,
  computeKpiStatus,
  computeUpdatedKpiTargets,
  goalById,
  goalPlanCheck,
  initById,
  initiativeLinkedToGoal,
  isLimitedRole,
  isoName,
  isoShort,
  kpiById,
  leadershipRole,
  managementSummary,
  permittedParents,
  roleCan,
  visibleToRole,
} from '../domain/syncEngine';
import {
  appendLegacyCommentSafe,
  LEGACY_PULSE_COMMENTS_CAP,
} from '../domain/pulseCardEvents';
import {
  findNextUnmeasuredMonthIndex,
  isValidFirestoreId,
  projectKpisForSelectedYear,
  type KpiAnnualSeriesAuthContext,
  type KpiAnnualSeriesDoc,
} from '../domain/kpiAnnualSeries';
import { canActorWriteGoalByUnit } from '../domain/scopeNavigation';
import {
  buildWorkspaceKpiSeriesCapability,
  loadWorkspaceSeriesForYear,
  resolveWorkspaceKpiSeriesBackend,
} from '../domain/kpiSeriesWorkspaceBridge';
import { buildKpiListQuerySpecs } from '../domain/kpiMonthlyStorageFirestoreAdapter';
import type { KpiAnnualSeriesCapability } from './WorkspaceDataContext';
import { ISO_EXAMPLE_CATALOG, createSeedDataset } from '../domain/seedData';
import {
  PACKAGE_PRESETS,
  inferTierFromModules,
  isModuleEnabled as checkModuleEnabled,
  isRouteEnabled,
  normalizeEnabledModules,
  resolveEnabledModules,
  resolvePackageTier,
} from '../domain/moduleConfig';
import {
  canAccessAdminOnboardingView,
  resolveInitialLandingRoute,
  resolveOnboardingAccessFallback,
} from '../domain/defaultLandingRoute';
import { buildIndustryTemplateDataset } from '../domain/industryTemplates';
import {
  InjectedHierarchyData,
  ModalConfig,
  ToastMessage,
  WorkspaceContext,
  WorkspaceContextValue,
  useWorkspace,
} from './WorkspaceDataContext';
import { LOCAL_HIERARCHY_PROJECT_ID } from '../domain/hierarchyDevFlag';
import {
  DEFAULT_LOCAL_PERSONA_UID,
  LOCAL_HIERARCHY_ENABLED_MODULES,
  LOCAL_HIERARCHY_KPI_DEFINITIONS,
  LOCAL_HIERARCHY_PERSONAS,
  LOCAL_HIERARCHY_WORKSPACE_DOC,
  LOCAL_HIERARCHY_WORKSPACE_ID,
  LOCAL_ORG_UNITS,
  LocalHierarchyScenarioBundle,
  LocalHierarchySessionState,
  applyLocalAlignKpiFutureTargets,
  applyLocalCatchballUpdate,
  applyLocalConvertToPdcaDecision,
  applyLocalCreateReview,
  applyLocalCreateUnitKpi,
  applyLocalDecideApproval,
  applyLocalPrepareManagementReview,
  applyLocalSaveGoal,
  applyLocalSaveInitiative,
  applyLocalSubmitApproval,
  applyLocalUpdateKpiMonth,
  buildScopedLocalWorkspaceProjection,
  createInitialLocalHierarchyState,
  getLocalPersonaByUid,
  isLocalHierarchyWorkspaceId,
  loadLocalHierarchyBundle,
  purgeLegacyLocalDemoSession,
  resolveAuthorizedRealWorkspaceId,
  saveLocalHierarchyBundle,
} from '../domain/localHierarchyWorkspace';
import {
  getCurrentCalendarYear,
  getCurrentYearMonth,
  getDefaultCatchballDueDate,
  getDefaultPlanDueDate,
  resolveFourDigitYearOrCurrent,
  resolveKpiSeriesYearContext,
  resolveSharedReportingPeriod,
} from '../domain/reportingPeriod';
import { upsertKpiOwnerLink, upsertMatrixRelation } from '../domain/planningModel';

export { useWorkspace };
export type { ModalConfig, ToastMessage, WorkspaceContextValue };

const LOCAL_ACTIVE_SESSION_KEY = 'safeqms_local_hierarchy_active_v1';
const LOCAL_PERSONA_SESSION_KEY = 'safeqms_local_hierarchy_persona_v1';

const ROUTE_GROUP_MAP: Record<AppRoute, RouteGroup> = {
  overview: 'overview',
  sop: 'overview',
  onboarding: 'overview',
  daily: 'daily',
  myfocus: 'daily',
  goalskpis: 'performance',
  governance: 'compliance',
  pillars: 'strategy',
  cascade: 'strategy',
  matrix: 'strategy',
  a3: 'strategy',
  goal: 'strategy',
  newgoal: 'strategy',
  projects: 'execution',
  initiative: 'execution',
  newinitiative: 'execution',
  project: 'execution',
  kpis: 'performance',
  import: 'performance',
  catchball: 'alignment',
  catchballnew: 'alignment',
  catchballitem: 'alignment',
  reviews: 'alignment',
  newreview: 'alignment',
  review: 'alignment',
  approvals: 'alignment',
  iso: 'compliance',
  evidence: 'compliance',
  management: 'compliance',
  settings: 'settings',
};

const ALL_SUBCOLLECTIONS = [
  'members',
  'plans',
  'goals',
  'kpis',
  'initiatives',
  'projects',
  'tasks',
  'relations',
  'kpiOwners',
  'pulseCards',
  'safetyCross',
  'blockers',
  'reviews',
  'catchballs',
  'approvals',
  'activities',
] as const;

function nextCode(ids: string[], prefix: string): string {
  const max = Math.max(0, ...ids.map((id) => Number(String(id).split('-')[1]) || 0));
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

async function commitBatchedOps(ops: Array<(batch: ReturnType<typeof writeBatch>) => void>) {
  const chunkSize = 380;
  for (let i = 0; i < ops.length; i += chunkSize) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + chunkSize);
    for (const op of slice) op(batch);
    await batch.commit();
  }
}

function parseHashRoute(): { route: AppRoute; routeId: string } {
  const raw = (window.location.hash.replace(/^#/, '') || 'myfocus').split('/');
  const routeName = (raw[0] || 'myfocus') as AppRoute;
  const aliases: Record<string, AppRoute> = {
    strategy: 'pillars',
    execution: 'projects',
    performance: 'kpis',
    alignment: 'reviews',
    compliance: 'iso',
  };
  const resolved = aliases[routeName] || routeName;
  const valid = resolved in ROUTE_GROUP_MAP ? resolved : 'myfocus';
  return { route: valid, routeId: raw[1] ? decodeURIComponent(raw[1]) : '' };
}

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [workspaces, setWorkspaces] = useState<WorkspaceDoc[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('');

  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [plans, setPlans] = useState<StrategyPlan[]>([]);
  const [goals, setGoals] = useState<StrategicGoal[]>([]);
  const [kpis, setKpis] = useState<KpiMetric[]>([]);
  const [annualSeriesDocs, setAnnualSeriesDocs] = useState<KpiAnnualSeriesDoc[]>([]);
  const [annualSeriesReloadTick, setAnnualSeriesReloadTick] = useState(0);
  const [initiatives, setInitiatives] = useState<Initiative[]>([]);
  const [projects, setProjects] = useState<ProjectA3[]>([]);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  const [relations, setRelations] = useState<MatrixRelation[]>([]);
  const [kpiOwners, setKpiOwners] = useState<KpiOwnerLink[]>([]);
  const [pulseCards, setPulseCards] = useState<PulseCard[]>([]);
  const [safetyCross, setSafetyCross] = useState<SafetyCrossMonth[]>([]);
  const [blockers, setBlockers] = useState<EscalatedBlocker[]>([]);
  const [reviews, setReviews] = useState<PdcaReview[]>([]);
  const [catchballs, setCatchballs] = useState<CatchballThread[]>([]);
  const [approvals, setApprovals] = useState<GoalApproval[]>([]);
  const [activities, setActivities] = useState<WorkspaceActivity[]>([]);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('safeqms_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [uiMode, setUiModeState] = useState<UiMode>(() => {
    try {
      return localStorage.getItem('safeqms_ui_mode') === 'full' ? 'full' : 'focus';
    } catch {
      return 'focus';
    }
  });
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);

  const setUiMode = useCallback((mode: UiMode) => {
    setUiModeState(mode);
    try {
      localStorage.setItem('safeqms_ui_mode', mode);
    } catch {
      // ignore
    }
  }, []);

  const openQuickCreate = useCallback(() => setQuickCreateOpen(true), []);
  const closeQuickCreate = useCallback(() => setQuickCreateOpen(false), []);

  const [navState, setNavState] = useState<{ route: AppRoute; routeId: string }>(parseHashRoute);
  const initialHashWasExplicitRef = useRef<boolean>(
    typeof window !== 'undefined' && Boolean(window.location.hash && window.location.hash !== '#')
  );
  const appliedInitialLandingRef = useRef<boolean>(false);
  const [hydratedCoreForWs, setHydratedCoreForWs] = useState<{
    wsId: string;
    members: boolean;
    goals: boolean;
    kpis: boolean;
  }>({ wsId: '', members: false, goals: false, kpis: false });
  const [previewRole, setPreviewRoleState] = useState<SafeQmsRole | null>(null);
  const [localScope, setLocalScope] = useState<string>('');
  const [localYear, setLocalYear] = useState<string>('');
  const [myFocusOwner, setMyFocusOwner] = useState<string>('');
  const [dailyTier, setDailyTier] = useState<'tier1' | 'tier2' | 'tier3'>('tier1');
  const [safetyMonth, setSafetyMonth] = useState<string>(() => getCurrentYearMonth());

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastCounter = useRef(1);
  const [modal, setModal] = useState<ModalConfig>({ isOpen: false, type: 'alert', title: '', message: '' });

  // Local example workspace is disabled in the production app; purge any previously saved demo session keys.
  const [localExampleActive, setLocalExampleActive] = useState<boolean>(() => {
    purgeLegacyLocalDemoSession();
    return false;
  });
  const [localPersonaUid, setLocalPersonaUid] = useState<string>(DEFAULT_LOCAL_PERSONA_UID);
  const [localBundle, setLocalBundle] = useState<LocalHierarchyScenarioBundle>(
    loadLocalHierarchyBundle
  );
  const localSessionState = localBundle.scenarios[localBundle.activeScenario];
  const setLocalSessionState = useCallback(
    (updater: LocalHierarchySessionState | ((prev: LocalHierarchySessionState) => LocalHierarchySessionState)) => {
      setLocalBundle((prev) => {
        const curr = prev.scenarios[prev.activeScenario];
        const next = typeof updater === 'function' ? updater(curr) : updater;
        return {
          activeScenario: next.scenario,
          scenarios: {
            ...prev.scenarios,
            [next.scenario]: next,
          },
        };
      });
    },
    []
  );
  const [sharedReportingMonth, setSharedReportingMonth] = useState<number>(
    () => resolveSharedReportingPeriod().monthIndex
  );

  useEffect(() => {
    purgeLegacyLocalDemoSession();
  }, []);

  const today = new Date().toISOString().slice(0, 10);

  const toast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = toastCounter.current++;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const failMutation = useCallback(
    (err: unknown, op: OperationType, path: string, userMsg: string): never => {
      const detail = err instanceof Error ? err.message : String(err);
      toast(userMsg, 'error');
      setFirestoreError(`${userMsg} (${detail})`);
      handleFirestoreError(err, op, path);
    },
    [toast]
  );

  const showModal = useCallback((cfg: Omit<ModalConfig, 'isOpen' | 'resolve'>): Promise<any> => {
    return new Promise<any>((resolve) => {
      setModal({ ...cfg, isOpen: true, resolve });
    });
  }, []);

  const closeModal = useCallback((result: any) => {
    setModal((prev) => {
      if (prev.resolve) prev.resolve(result);
      return { ...prev, isOpen: false, resolve: undefined };
    });
  }, []);

  // Theme sync
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('safeqms_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Hash navigation
  useEffect(() => {
    const onHash = () => setNavState(parseHashRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = useCallback((r: AppRoute, id?: string) => {
    appliedInitialLandingRef.current = true;
    const targetHash = id ? `#${r}/${encodeURIComponent(id)}` : `#${r}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    } else {
      setNavState({ route: r, routeId: id || '' });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const seedWorkspaceIntoFirestore = useCallback(
    async (
      wsId: string,
      ownerUid: string,
      ownerName: string,
      wsName?: string,
      memberUids?: string[],
      mode: 'create' | 'reset' = 'create'
    ) => {
      const ds = createSeedDataset(wsId, ownerUid, ownerName, wsName, memberUids);
      const wsRef = doc(db, 'workspaces', wsId);
      const wsSnap = await getDoc(wsRef);

      // Step 1: Ensure parent workspace document exists in Firestore BEFORE any subcollection writes
      // (Firestore security rules check wsExists(workspaceId) / wsData(workspaceId) against committed docs).
      if (!wsSnap.exists()) {
        await setDoc(wsRef, {
          ...stripUndefined(ds.workspace),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(wsRef, {
          name: ds.workspace.name,
          scope: ds.workspace.scope,
          year: ds.workspace.year,
          isoCatalogSource: ds.workspace.isoCatalogSource,
          isoStandards: ds.workspace.isoStandards,
          updatedAt: serverTimestamp(),
        });
      }

      // Step 2: Ensure owner member record exists with Administratör role BEFORE seeding data collections
      const ownerMemberRef = doc(db, 'workspaces', wsId, 'members', ds.ownerMember.uid);
      const ownerMemberSnap = await getDoc(ownerMemberRef);
      if (!ownerMemberSnap.exists()) {
        await setDoc(ownerMemberRef, {
          ...stripUndefined(ds.ownerMember),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Step 3: Commit all 15 subcollections now that parent workspace & admin member exist
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      const existingBySub = new Map<string, Set<string>>();

      if (mode === 'reset') {
        const subNames = [
          'plans',
          'goals',
          'kpis',
          'initiatives',
          'projects',
          'tasks',
          'relations',
          'kpiOwners',
          'pulseCards',
          'safetyCross',
          'blockers',
          'reviews',
          'catchballs',
          'approvals',
          'activities',
        ] as const;
        await Promise.all(
          subNames.map(async (sub) => {
            const snap = await getDocs(collection(db, 'workspaces', wsId, sub));
            existingBySub.set(sub, new Set(snap.docs.map((d) => d.id)));
          })
        );
      }

      const enqueue = (sub: string, arr: any[], idKey = 'id') => {
        const existingIds = existingBySub.get(sub);
        for (const item of arr) {
          const docId = toValidDocId(String(item[idKey]));
          const docRef = doc(db, 'workspaces', wsId, sub, docId);
          if (existingIds?.has(docId)) {
            if (sub === 'activities') continue;
            const cleaned = stripUndefined({ ...item });
            delete cleaned.id;
            delete cleaned.workspaceId;
            delete cleaned.ownerUid;
            ops.push((b) =>
              b.update(docRef, {
                ...cleaned,
                updatedAt: serverTimestamp(),
              })
            );
          } else {
            ops.push((b) =>
              b.set(docRef, {
                ...stripUndefined(item),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          }
        }
      };

      enqueue('plans', ds.plans);
      enqueue('goals', ds.goals);
      enqueue('kpis', ds.kpis);
      enqueue('initiatives', ds.initiatives);
      enqueue('projects', ds.projects);
      enqueue('tasks', ds.tasks);
      enqueue('relations', ds.relations);
      enqueue('kpiOwners', ds.kpiOwners);
      enqueue('pulseCards', ds.pulseCards);
      enqueue('safetyCross', ds.safetyCross);
      enqueue('blockers', ds.blockers);
      enqueue('reviews', ds.reviews);
      enqueue('catchballs', ds.catchballs);
      enqueue('approvals', ds.approvals);
      enqueue('activities', ds.activities);

      if (ops.length > 0) {
        await commitBatchedOps(ops);
      }
    },
    []
  );

  const initializeWorkspaceForUser = useCallback(
    async (fbUser: User) => {
      setLoadingWorkspace(true);
      setFirestoreError(null);
      try {
        await testConnection();
        const userRef = doc(db, 'users', fbUser.uid);
        const userSnap = await getDoc(userRef);
        const displayName =
          (fbUser.displayName || fbUser.email?.split('@')[0] || 'SafeQMS User').trim().slice(0, 120) || 'SafeQMS User';
        const email = (fbUser.email || 'user@safeqms.local').trim().slice(0, 200);
        const isBootstrappedEmail = Boolean(
          fbUser.email && fbUser.email.toLowerCase() === 'ibrahim.qallaki@gmail.com' && fbUser.emailVerified
        );

        let profile: UserProfile;
        if (!userSnap.exists()) {
          const createdProfile = {
            uid: fbUser.uid,
            email,
            displayName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, createdProfile);
          profile = { uid: fbUser.uid, email, displayName };
        } else {
          profile = userSnap.data() as UserProfile;
          if (profile.displayName !== displayName) {
            await updateDoc(userRef, { displayName, updatedAt: serverTimestamp() });
            profile = { ...profile, displayName };
          }
        }
        setUserProfile(profile);

        // Discover workspaces this user is a member of
        const wsQuery = query(collection(db, 'workspaces'), where('memberUids', 'array-contains', fbUser.uid));
        const wsSnap = await getDocs(wsQuery);
        let list = wsSnap.docs.map((d) => d.data() as WorkspaceDoc);

        if (list.length === 0) {
          const newWsId = toValidDocId(`ws_${fbUser.uid.slice(0, 14)}`);
          await seedWorkspaceIntoFirestore(newWsId, fbUser.uid, displayName, undefined, undefined, 'create');
          await updateDoc(userRef, { defaultWorkspaceId: newWsId, updatedAt: serverTimestamp() });
          const createdSnap = await getDoc(doc(db, 'workspaces', newWsId));
          if (createdSnap.exists()) {
            list = [createdSnap.data() as WorkspaceDoc];
          }
        }

        const preferred = resolveAuthorizedRealWorkspaceId(list, profile.defaultWorkspaceId);

        // Self-heal owner/bootstrapped admin membership doc if missing
        const preferredWs = list.find((w) => w.id === preferred);
        if (preferredWs && (preferredWs.ownerUid === fbUser.uid || isBootstrappedEmail)) {
          const memRef = doc(db, 'workspaces', preferredWs.id, 'members', fbUser.uid);
          const memSnap = await getDoc(memRef);
          if (!memSnap.exists()) {
            await setDoc(memRef, {
              uid: fbUser.uid,
              workspaceId: preferredWs.id,
              ownerUid: preferredWs.ownerUid,
              memberUids: preferredWs.memberUids?.length ? preferredWs.memberUids : [fbUser.uid],
              displayName,
              safeqmsRole: 'Administratör',
              assignedSite: ASSIGNED_SITE,
              assignedDepartment: ASSIGNED_DEPARTMENT,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else if (isBootstrappedEmail && (memSnap.data() as WorkspaceMember).safeqmsRole !== 'Administratör') {
            await updateDoc(memRef, {
              safeqmsRole: 'Administratör',
              updatedAt: serverTimestamp(),
            });
          }
        }

        setWorkspaces(list);
        setActiveWorkspaceId(preferred);
      } catch (err) {
        setFirestoreError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingWorkspace(false);
        setAuthReady(true);
      }
    },
    [seedWorkspaceIntoFirestore]
  );

  // Firebase Auth listener & initial profile/workspace discovery
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (!fbUser) {
        setUserProfile(null);
        setWorkspaces([]);
        setActiveWorkspaceId('');
        setFirestoreError(null);
        setAuthReady(true);
        return;
      }
      await initializeWorkspaceForUser(fbUser);
    });
    return () => unsub();
  }, [initializeWorkspaceForUser]);

  const retryWorkspaceSetup = useCallback(async () => {
    if (!user) return;
    await initializeWorkspaceForUser(user);
  }, [user, initializeWorkspaceForUser]);

  // Real-time workspace & subcollection listeners (gated behind authReady && user && activeWorkspaceId)
  useEffect(() => {
    if (!authReady || !user || !activeWorkspaceId) return;

    const unsubs: Array<() => void> = [];
    const uid = user.uid;

    // Watch active workspace doc + all user workspaces
    unsubs.push(
      onSnapshot(
        query(collection(db, 'workspaces'), where('memberUids', 'array-contains', uid)),
        (snap) => {
          setWorkspaces(snap.docs.map((d) => d.data() as WorkspaceDoc));
        },
        (err) => {
          setFirestoreError(err.message);
        }
      )
    );

    setHydratedCoreForWs({ wsId: activeWorkspaceId, members: false, goals: false, kpis: false });

    const watchSub = <T,>(sub: string, setter: React.Dispatch<React.SetStateAction<T[]>>) => {
      const q = query(collection(db, 'workspaces', activeWorkspaceId, sub), where('memberUids', 'array-contains', uid));
      const u = onSnapshot(
        q,
        (snap) => {
          setter(snap.docs.map((d) => d.data() as T));
          if (sub === 'members' || sub === 'goals' || sub === 'kpis') {
            setHydratedCoreForWs((prev) =>
              prev.wsId === activeWorkspaceId ? { ...prev, [sub]: true } : prev
            );
          }
        },
        (err) => {
          setFirestoreError(`${sub}: ${err.message}`);
        }
      );
      unsubs.push(u);
    };

    watchSub<WorkspaceMember>('members', setMembers);
    watchSub<StrategyPlan>('plans', setPlans);
    watchSub<StrategicGoal>('goals', setGoals);
    watchSub<Initiative>('initiatives', setInitiatives);
    watchSub<ProjectA3>('projects', setProjects);
    watchSub<ProjectTask>('tasks', setTasks);
    watchSub<MatrixRelation>('relations', setRelations);
    watchSub<KpiOwnerLink>('kpiOwners', setKpiOwners);
    watchSub<PulseCard>('pulseCards', setPulseCards);
    watchSub<SafetyCrossMonth>('safetyCross', setSafetyCross);
    watchSub<EscalatedBlocker>('blockers', setBlockers);
    watchSub<PdcaReview>('reviews', setReviews);
    watchSub<CatchballThread>('catchballs', setCatchballs);
    watchSub<GoalApproval>('approvals', setApprovals);
    watchSub<WorkspaceActivity>('activities', setActivities);

    return () => {
      for (const u of unsubs) u();
    };
  }, [authReady, user, activeWorkspaceId]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || null,
    [workspaces, activeWorkspaceId]
  );

  const enabledModules = useMemo(() => resolveEnabledModules(activeWorkspace), [activeWorkspace]);
  const packageTier = useMemo(() => resolvePackageTier(activeWorkspace), [activeWorkspace]);
  const isModuleEnabled = useCallback(
    (key: WorkspaceModuleKey) => checkModuleEnabled(key, enabledModules),
    [enabledModules]
  );

  // Route guard: redirect gently to My Focus if the current route's module is disabled
  useEffect(() => {
    if (!activeWorkspace) return;
    if (!isRouteEnabled(navState.route, enabledModules)) {
      navigate('myfocus');
    }
  }, [activeWorkspace, navState.route, enabledModules, navigate]);

  const isBootstrappedAdminEmail = Boolean(
    user?.email && user.email.toLowerCase() === 'ibrahim.qallaki@gmail.com' && user.emailVerified
  );

  // Rule-aligned KPI list subscription:
  // - Lead (bootstrapped admin, owner, Administratör, General director, QMS auditor):
  //   single `memberUids array-contains uid` query.
  // - Scoped (Department director, Auditor, Basic user):
  //   shared query (`isSharedAcrossScopes == true`) + chunked-30 unit queries (`ownerUnitId in [...]`).
  // - Revoked or unassigned scoped user: fail-closed with zero queries and empty KPI list.
  const kpiListMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) || null : null),
    [user, members]
  );
  const kpiListReady = Boolean(
    authReady &&
      user &&
      activeWorkspace &&
      activeWorkspace.id === activeWorkspaceId &&
      (isBootstrappedAdminEmail ||
        activeWorkspace.ownerUid === user.uid ||
        (hydratedCoreForWs.wsId === activeWorkspaceId && hydratedCoreForWs.members))
  );
  const kpiListSpecs = useMemo(() => {
    if (!kpiListReady || !user || !activeWorkspace) return null;
    return buildKpiListQuerySpecs({
      workspaceId: activeWorkspaceId,
      uid: user.uid,
      workspace: activeWorkspace,
      member: kpiListMember,
      isBootstrappedAdmin: isBootstrappedAdminEmail,
    });
  }, [kpiListReady, user, activeWorkspace, activeWorkspaceId, kpiListMember, isBootstrappedAdminEmail]);
  const kpiListSpecsKey = useMemo(
    () => (kpiListSpecs === null ? '__PENDING__' : JSON.stringify(kpiListSpecs)),
    [kpiListSpecs]
  );

  useEffect(() => {
    if (!authReady || !user || !activeWorkspaceId) return;
    if (kpiListSpecsKey === '__PENDING__') return;
    const specs = JSON.parse(kpiListSpecsKey) as ReturnType<typeof buildKpiListQuerySpecs>;
    if (specs.length === 0) {
      setKpis([]);
      setHydratedCoreForWs((prev) =>
        prev.wsId === activeWorkspaceId ? { ...prev, kpis: true } : prev
      );
      return;
    }

    const colRef = collection(db, 'workspaces', activeWorkspaceId, 'kpis');
    const bucketMaps = specs.map(() => new Map<string, KpiMetric>());
    const received = specs.map(() => false);
    const unsubs: Array<() => void> = [];

    const flush = () => {
      const merged = new Map<string, KpiMetric>();
      for (const bucket of bucketMaps) {
        for (const [id, docData] of bucket.entries()) {
          merged.set(id, docData);
        }
      }
      setKpis(Array.from(merged.values()));
      if (received.every(Boolean)) {
        setHydratedCoreForWs((prev) =>
          prev.wsId === activeWorkspaceId ? { ...prev, kpis: true } : prev
        );
      }
    };

    specs.forEach((spec, idx) => {
      const q =
        spec.kind === 'lead'
          ? query(colRef, where('memberUids', 'array-contains', spec.memberUid))
          : spec.kind === 'shared'
          ? query(
              colRef,
              where('memberUids', 'array-contains', spec.memberUid),
              where('isSharedAcrossScopes', '==', true)
            )
          : query(
              colRef,
              where('memberUids', 'array-contains', spec.memberUid),
              where('ownerUnitId', 'in', spec.ownerUnitIds)
            );
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            const nextBucket = new Map<string, KpiMetric>();
            for (const d of snap.docs) {
              const data = d.data() as KpiMetric;
              nextBucket.set(data.id || d.id, data);
            }
            bucketMaps[idx] = nextBucket;
            received[idx] = true;
            flush();
          },
          (err) => {
            setFirestoreError(`kpis: ${err.message}`);
          }
        )
      );
    });

    return () => {
      for (const u of unsubs) u();
    };
  }, [authReady, user, activeWorkspaceId, kpiListSpecsKey]);

  const actualRole: SafeQmsRole = useMemo(() => {
    if (!user) return 'Basic user';
    if (isBootstrappedAdminEmail) return 'Administratör';
    if (!activeWorkspace) return 'Basic user';
    const member = members.find((m) => m.uid === user.uid);
    if (member) return member.safeqmsRole;
    if (activeWorkspace.ownerUid === user.uid) return 'Administratör';
    return 'Basic user';
  }, [user, isBootstrappedAdminEmail, activeWorkspace, members]);

  const isActualAdmin =
    actualRole === 'Administratör' ||
    isBootstrappedAdminEmail ||
    Boolean(user && activeWorkspace?.ownerUid === user.uid);
  const activeRole: SafeQmsRole = isActualAdmin && previewRole ? previewRole : actualRole;

  // Role-aware initial landing route ONLY on empty URL hash after core workspace snapshots hydrate.
  // Never overrides explicit deep links (#matrix, #goalskpis, etc.) or subsequent user navigation.
  useEffect(() => {
    if (initialHashWasExplicitRef.current || appliedInitialLandingRef.current) return;
    if (!authReady || !user || !activeWorkspace || loadingWorkspace) return;
    if (
      hydratedCoreForWs.wsId !== activeWorkspace.id ||
      !hydratedCoreForWs.members ||
      !hydratedCoreForWs.goals ||
      !hydratedCoreForWs.kpis
    ) {
      return;
    }
    appliedInitialLandingRef.current = true;
    const targetRoute = resolveInitialLandingRoute({
      activeRole,
      isActualAdmin,
      isBlankWorkspace: goals.length === 0 && kpis.length === 0,
      enabledModules,
    });
    if (targetRoute !== navState.route) {
      setNavState({ route: targetRoute, routeId: '' });
      if (typeof window !== 'undefined' && window.history?.replaceState) {
        window.history.replaceState(null, '', `#${targetRoute}`);
      }
    }
  }, [
    authReady,
    user,
    activeWorkspace,
    loadingWorkspace,
    hydratedCoreForWs,
    activeRole,
    isActualAdmin,
    goals.length,
    kpis.length,
    enabledModules,
    navState.route,
  ]);

  // Guard admin-only onboarding route whenever activeRole is not active Admin
  // (covers direct #onboarding / #onboarding/step-* deep links during non-admin role preview
  // or non-admin accounts, without touching backend permissions or other active routes).
  useEffect(() => {
    if (!authReady || !user || !activeWorkspace || loadingWorkspace) return;
    if (navState.route !== 'onboarding') return;
    if (canAccessAdminOnboardingView(isActualAdmin, activeRole)) return;
    const fallback = resolveOnboardingAccessFallback({
      activeRole,
      enabledModules,
    });
    setNavState({ route: fallback, routeId: '' });
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      window.history.replaceState(null, '', `#${fallback}`);
    }
  }, [
    authReady,
    user,
    activeWorkspace,
    loadingWorkspace,
    navState.route,
    isActualAdmin,
    activeRole,
    enabledModules,
  ]);

  const scope = useMemo(() => {
    const candidate = localScope || activeWorkspace?.scope || 'Site: Uppsala';
    if (isLimitedRole(activeRole) && !['Organization', ASSIGNED_SITE, ASSIGNED_DEPARTMENT].includes(candidate)) {
      return ASSIGNED_DEPARTMENT;
    }
    return ALL_SCOPES.includes(candidate) ? candidate : 'Site: Uppsala';
  }, [localScope, activeWorkspace?.scope, activeRole]);

  const year = localYear || activeWorkspace?.year || getCurrentCalendarYear();

  const isoStandards = useMemo(
    () => (activeWorkspace?.isoStandards?.length ? activeWorkspace.isoStandards : ISO_EXAMPLE_CATALOG),
    [activeWorkspace?.isoStandards]
  );

  const isoCatalogSource = activeWorkspace?.isoCatalogSource || 'SafeQMS ISO Standards Registry';

  // Unified monthly KPI storage backend for all organizations (same Firebase & DB).
  // Write activation flag defaults to OFF until final verification is approved.
  // When writes are OFF (read-only rollback), saved monthly outcomes STILL load and render,
  // and all KPI writes fail closed (never fall back to writable legacy `kpis/{kpiId}`).
  const kpiSeriesBackend = useMemo(() => {
    const projectId = db.app?.options?.projectId || '';
    const host = String(
      (db as unknown as { _settings?: { host?: string } })?._settings?.host || ''
    );
    const emulatorConnected =
      host.includes('localhost') || host.includes('127.0.0.1') || host.includes('[::1]');
    return resolveWorkspaceKpiSeriesBackend({
      db,
      projectId,
      workspaceId: activeWorkspaceId,
      emulatorConnected,
    });
  }, [activeWorkspaceId]);

  const kpiSeriesAuthContext: KpiAnnualSeriesAuthContext = useMemo(() => {
    const member = user ? members.find((m) => m.uid === user.uid) || null : null;
    return {
      uid: user?.uid || null,
      emailVerified: Boolean(user?.emailVerified),
      member,
      uiPreviewRole: isActualAdmin && previewRole ? previewRole : null,
    };
  }, [user, members, isActualAdmin, previewRole]);

  useEffect(() => {
    if (!kpiSeriesBackend || !activeWorkspace) {
      setAnnualSeriesDocs([]);
      return;
    }
    let cancelled = false;
    setAnnualSeriesDocs([]);
    loadWorkspaceSeriesForYear({
      backend: kpiSeriesBackend,
      auth: kpiSeriesAuthContext,
      workspace: activeWorkspace,
      kpis,
      goals,
      year,
    })
      .then((res) => {
        if (!cancelled) {
          setAnnualSeriesDocs(res.ok && res.data ? res.data : []);
        }
      })
      .catch(() => {
        if (!cancelled) setAnnualSeriesDocs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [
    kpiSeriesBackend,
    activeWorkspace,
    kpiSeriesAuthContext,
    kpis,
    goals,
    year,
    annualSeriesReloadTick,
  ]);

  const effectiveKpis = useMemo(() => {
    if (!kpiSeriesBackend) return kpis;
    return projectKpisForSelectedYear({
      legacyKpis: kpis,
      selectedYear: year,
      goals,
      enabled: true,
      allSeries: annualSeriesDocs,
    });
  }, [kpiSeriesBackend, kpis, year, goals, annualSeriesDocs]);

  const kpiAnnualSeriesCapability: KpiAnnualSeriesCapability | undefined = useMemo(
    () =>
      buildWorkspaceKpiSeriesCapability({
        backend: kpiSeriesBackend,
        auth: kpiSeriesAuthContext,
        workspace: activeWorkspace || null,
        members,
        goals,
        kpis,
        seriesDocs: annualSeriesDocs,
        onReload: () => setAnnualSeriesReloadTick((n) => n + 1),
        onToast: (message, kind) => toast(message, kind),
      }),
    [
      kpiSeriesBackend,
      activeWorkspace,
      kpiSeriesAuthContext,
      members,
      goals,
      kpis,
      annualSeriesDocs,
      toast,
    ]
  );

  const domainSnapshot: DomainSnapshot = useMemo(
    () => ({
      scope,
      year,
      activeRole,
      goals,
      kpis: effectiveKpis,
      initiatives,
      projects,
      tasks,
      relations,
      kpiOwners,
      blockers,
      reviews,
      catchballs,
      approvals,
      isoStandards,
      isoCatalogSource,
      activities,
    }),
    [
      scope,
      year,
      activeRole,
      goals,
      effectiveKpis,
      initiatives,
      projects,
      tasks,
      relations,
      kpiOwners,
      blockers,
      reviews,
      catchballs,
      approvals,
      isoStandards,
      isoCatalogSource,
      activities,
    ]
  );

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      toast('Signed in with Google', 'success');
    } catch (err: any) {
      toast(err?.message || 'Google sign-in failed', 'error');
    }
  }, [toast]);

  const signOutUser = useCallback(async () => {
    purgeLegacyLocalDemoSession();
    setLocalExampleActive(false);
    await signOut(auth);
    setPreviewRoleState(null);
    navigate('myfocus');
  }, [navigate]);

  const baseFields = useCallback(
    () => ({
      workspaceId: activeWorkspaceId,
      ownerUid: activeWorkspace?.ownerUid || user?.uid || '',
      memberUids: activeWorkspace?.memberUids?.length ? activeWorkspace.memberUids : user ? [user.uid] : [],
    }),
    [activeWorkspaceId, activeWorkspace?.ownerUid, activeWorkspace?.memberUids, user]
  );

  const addHistoryEntry = useCallback(
    (batch: ReturnType<typeof writeBatch>, text: string) => {
      if (!activeWorkspaceId) return;
      const id = `ACT-H-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', id), {
        ...baseFields(),
        id,
        kind: 'history',
        payload: { time: today, text: text.slice(0, 300) },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    },
    [activeWorkspaceId, baseFields, today]
  );

  const setScope = useCallback(
    async (nextScope: string) => {
      setLocalScope(nextScope);
      if (!activeWorkspaceId || activeRole === 'Auditor') return;
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId), {
          scope: nextScope,
          updatedAt: serverTimestamp(),
        });
      } catch (e) {
        // Non-blocking scope change
        console.warn(e);
      }
    },
    [activeWorkspaceId, activeRole]
  );

  const setYear = useCallback(async (nextYear: string) => {
    // Strategy Year is a view/filter selection only — never mutate workspace.year or KPI source docs in Firestore.
    setLocalYear(nextYear);
    if (/^\d{4}$/.test(nextYear.trim())) {
      const targetYear = nextYear.trim();
      setSafetyMonth((prev) => {
        const mm = /^\d{4}-(0[1-9]|1[0-2])$/.test(prev)
          ? prev.slice(5)
          : getCurrentYearMonth().slice(5);
        return `${targetYear}-${mm}`;
      });
    }
  }, []);

  const setPreviewRole = useCallback(
    (r: SafeQmsRole) => {
      if (!isActualAdmin) return;
      const nextActiveRole: SafeQmsRole = r === actualRole ? actualRole : r;
      setPreviewRoleState(r === actualRole ? null : r);
      if (navState.route === 'onboarding' && !canAccessAdminOnboardingView(isActualAdmin, nextActiveRole)) {
        const fallback = resolveOnboardingAccessFallback({
          activeRole: nextActiveRole,
          enabledModules,
        });
        setNavState({ route: fallback, routeId: '' });
        navigate(fallback);
      }
      toast(`Role preview: ${r}`);
    },
    [isActualAdmin, actualRole, navState.route, enabledModules, navigate, toast]
  );

  const openLocalExampleWorkspace = useCallback(
    (_personaUid?: string) => {
      purgeLegacyLocalDemoSession();
      setLocalExampleActive(false);
      const fallbackReal = resolveAuthorizedRealWorkspaceId(workspaces, userProfile?.defaultWorkspaceId);
      if (fallbackReal) {
        setActiveWorkspaceId(fallbackReal);
      }
      navigate('myfocus');
    },
    [workspaces, userProfile?.defaultWorkspaceId, navigate]
  );

  const exitLocalExampleWorkspace = useCallback(() => {
    setLocalExampleActive(false);
    navigate('myfocus');
  }, [navigate]);

  const selectLocalExamplePersona = useCallback(
    (uid: string) => {
      const next = getLocalPersonaByUid(uid);
      setLocalPersonaUid(next.uid);
      navigate(next.defaultRoute);
    },
    [navigate]
  );

  const clearLocalMatrixTransientState = useCallback(() => {
    try {
      if (typeof sessionStorage !== 'undefined') {
        const toRemove: string[] = [];
        for (let i = 0; i < sessionStorage.length; i++) {
          const k = sessionStorage.key(i);
          if (k && (k.startsWith('safeqms_xmatrix_ui_') || k.startsWith('safeqms_kpi_draft_'))) {
            toRemove.push(k);
          }
        }
        for (const k of toRemove) sessionStorage.removeItem(k);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const resetLocalExampleWorkspace = useCallback(() => {
    clearLocalMatrixTransientState();
    setLocalBundle((prev) => {
      const scenario = prev.activeScenario;
      const fresh = createInitialLocalHierarchyState(scenario);
      const next: LocalHierarchyScenarioBundle = {
        activeScenario: scenario,
        scenarios: {
          ...prev.scenarios,
          [scenario]: fresh,
        },
      };
      saveLocalHierarchyBundle(next);
      return next;
    });
    toast('Exempeldata för aktivt scenario återställda till ursprungligt läge.', 'info');
  }, [clearLocalMatrixTransientState, toast]);

  const switchLocalExampleScenario = useCallback(
    (scenario: LocalExampleScenario) => {
      clearLocalMatrixTransientState();
      setLocalBundle((prev) => {
        const next: LocalHierarchyScenarioBundle = {
          activeScenario: scenario,
          scenarios: prev.scenarios,
        };
        saveLocalHierarchyBundle(next);
        return next;
      });
      toast(
        scenario === 'oee_smed'
          ? 'Bytte till scenariot OEE 85 % & SMED (sparade ändringar bevaras per scenario).'
          : 'Bytte till standardexemplet med 9 unika mål (sparade ändringar bevaras per scenario).',
        'info'
      );
    },
    [clearLocalMatrixTransientState, toast]
  );

  const switchWorkspace = useCallback(
    async (wsId: string) => {
      purgeLegacyLocalDemoSession();
      setLocalExampleActive(false);
      const targetWsId = isLocalHierarchyWorkspaceId(wsId)
        ? resolveAuthorizedRealWorkspaceId(workspaces, userProfile?.defaultWorkspaceId)
        : wsId;
      if (!targetWsId) {
        navigate('myfocus');
        return;
      }
      setActiveWorkspaceId(targetWsId);
      setLocalScope('');
      setLocalYear('');
      setPreviewRoleState(null);
      if (user) {
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            defaultWorkspaceId: targetWsId,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // ignore
        }
      }
      navigate('myfocus');
    },
    [user, userProfile?.defaultWorkspaceId, workspaces, navigate]
  );

  const updateWorkspaceModules = useCallback(
    async (next: EnabledModules, explicitTier?: PackageTier) => {
      if (!activeWorkspace) {
        toast('Ingen aktiv arbetsyta vald att spara på', 'error');
        throw new Error('Ingen aktiv arbetsyta är laddad.');
      }
      if (!isActualAdmin) {
        toast('Endast administratörer kan ändra arbetsytans moduler', 'error');
        throw new Error('Endast administratörer kan ändra arbetsytans moduler.');
      }
      const normalized = normalizeEnabledModules(next);
      const nextTier = explicitTier || inferTierFromModules(normalized);
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspace.id), {
          packageTier: nextTier,
          enabledModules: normalized,
          updatedAt: serverTimestamp(),
        });
        setFirestoreError(null);
        setWorkspaces((prev) =>
          prev.map((ws) =>
            ws.id === activeWorkspace.id
              ? { ...ws, packageTier: nextTier, enabledModules: normalized }
              : ws
          )
        );
        toast('Arbetsytans moduler har sparats', 'success');
      } catch (err) {
        failMutation(
          err,
          OperationType.UPDATE,
          `workspaces/${activeWorkspace.id}`,
          'Kunde inte spara arbetsytans moduler'
        );
      }
    },
    [activeWorkspace, isActualAdmin, toast, failMutation]
  );

  const applyPackageTier = useCallback(
    async (tier: Exclude<PackageTier, 'custom'>) => {
      await updateWorkspaceModules({ ...PACKAGE_PRESETS[tier] }, tier);
    },
    [updateWorkspaceModules]
  );

  const createWorkspace = useCallback(
    async (name: string) => {
      if (!user) return;
      const cleanName = name.trim();
      if (!cleanName) return;
      const wsId = toValidDocId(`ws_${Date.now().toString(36)}_${user.uid.slice(0, 6)}`);
      setLoadingWorkspace(true);
      try {
        await seedWorkspaceIntoFirestore(
          wsId,
          user.uid,
          userProfile?.displayName || user.displayName || 'Administrator',
          cleanName
        );
        await updateDoc(doc(db, 'users', user.uid), {
          defaultWorkspaceId: wsId,
          updatedAt: serverTimestamp(),
        });
        setActiveWorkspaceId(wsId);
        toast(`Workspace "${cleanName}" created`, 'success');
        navigate('myfocus');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `workspaces/${wsId}`);
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [user, userProfile?.displayName, seedWorkspaceIntoFirestore, toast, navigate]
  );

  const createWorkspaceFromWizard = useCallback(
    async (input: {
      name: string;
      year: string;
      packageTier: Exclude<PackageTier, 'custom'>;
      enabledModules: EnabledModules;
      templateId: IndustryTemplateId;
      lang: 'sv' | 'en';
    }): Promise<string | null> => {
      if (!user) return null;
      const cleanName = input.name.trim().slice(0, 140);
      if (!cleanName) {
        toast(
          input.lang === 'sv' ? 'Ange ett namn för arbetsytan' : 'Enter a workspace name',
          'error'
        );
        return null;
      }
      const cleanYear = input.year.trim().slice(0, 20) || getCurrentCalendarYear();
      const normalizedModules = normalizeEnabledModules(input.enabledModules);
      const resolvedTier = inferTierFromModules(normalizedModules);
      const wsId = toValidDocId(`ws_start_${Date.now().toString(36)}_${user.uid.slice(0, 6)}`);
      const ownerDisplayName =
        (userProfile?.displayName || user.displayName || 'Administrator').trim().slice(0, 120) ||
        'Administrator';
      const todayStr = new Date().toISOString().slice(0, 10);

      setLoadingWorkspace(true);
      try {
        // Step 1: Create parent workspace doc with chosen package tier & module flags
        await setDoc(doc(db, 'workspaces', wsId), {
          id: wsId,
          name: cleanName,
          ownerUid: user.uid,
          memberUids: [user.uid],
          scope: 'Organization',
          year: cleanYear,
          isoCatalogSource: 'SafeQMS Standard ISO 9001 / 14001 / 45001',
          isoStandards: ISO_EXAMPLE_CATALOG,
          packageTier: resolvedTier,
          enabledModules: normalizedModules,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        // Step 2: Create owner admin membership doc
        await setDoc(doc(db, 'workspaces', wsId, 'members', user.uid), {
          uid: user.uid,
          workspaceId: wsId,
          ownerUid: user.uid,
          memberUids: [user.uid],
          displayName: ownerDisplayName,
          safeqmsRole: 'Administratör',
          assignedSite: ASSIGNED_SITE,
          assignedDepartment: ASSIGNED_DEPARTMENT,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        // Step 3: Build starter template records and write atomically
        const starter = buildIndustryTemplateDataset(input.templateId, {
          ownerName: ownerDisplayName,
          year: cleanYear,
          lang: input.lang,
          enabledModules: normalizedModules,
        });

        const baseMeta = {
          workspaceId: wsId,
          ownerUid: user.uid,
          memberUids: [user.uid],
        };

        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        ops.push((b) =>
          b.set(doc(db, 'workspaces', wsId, 'plans', 'PL-001'), {
            ...baseMeta,
            id: 'PL-001',
            scope: 'Organization',
            period: (() => {
              const startYr = Number(resolveFourDigitYearOrCurrent(cleanYear));
              return `${startYr}–${startYr + 2}`;
            })(),
            name: `${cleanName} · Strategic Plan`.slice(0, 240),
            status: 'Draft',
            revision: 1,
            owner: ownerDisplayName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
        ops.push((b) =>
          b.set(doc(db, 'workspaces', wsId, 'activities', 'ACT-001'), {
            ...baseMeta,
            id: 'ACT-001',
            kind: 'history',
            payload: {
              time: todayStr,
              text:
                input.lang === 'sv'
                  ? `Arbetsyta "${cleanName}" skapad (${resolvedTier} · ${input.templateId})`
                  : `Workspace "${cleanName}" created (${resolvedTier} · ${input.templateId})`,
            },
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );

        const enqueue = (sub: string, arr: any[]) => {
          for (const item of arr) {
            const docId = toValidDocId(String(item.id));
            ops.push((b) =>
              b.set(doc(db, 'workspaces', wsId, sub, docId), {
                ...stripUndefined({ ...baseMeta, ...item }),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          }
        };

        enqueue('goals', starter.goals);
        enqueue('kpis', starter.kpis);
        enqueue('initiatives', starter.initiatives);
        enqueue('projects', starter.projects);
        enqueue('tasks', starter.tasks);
        enqueue('relations', starter.relations);
        enqueue('kpiOwners', starter.kpiOwners);
        enqueue('pulseCards', starter.pulseCards);
        enqueue('reviews', starter.reviews);

        await commitBatchedOps(ops);

        await updateDoc(doc(db, 'users', user.uid), {
          defaultWorkspaceId: wsId,
          updatedAt: serverTimestamp(),
        });

        setActiveWorkspaceId(wsId);
        setLocalScope('Organization');
        setLocalYear(cleanYear);
        setPreviewRoleState(null);
        toast(
          input.lang === 'sv'
            ? `Arbetsytan "${cleanName}" är klar att använda`
            : `Workspace "${cleanName}" is ready`,
          'success'
        );
        navigate('myfocus');
        return wsId;
      } catch (err) {
        return failMutation(
          err,
          OperationType.WRITE,
          `workspaces/${wsId}`,
          input.lang === 'sv' ? 'Kunde inte skapa ny arbetsyta' : 'Could not create workspace'
        );
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [user, userProfile?.displayName, toast, navigate, failMutation]
  );

  const createBlankWorkspace = useCallback(
    async (name: string): Promise<string | null> => {
      if (!user) return null;
      const cleanName = name.trim().slice(0, 140);
      if (!cleanName) {
        toast('Ange ett namn för kundarbetsytan', 'error');
        return null;
      }
      const wsId = toValidDocId(`ws_clean_${Date.now().toString(36)}_${user.uid.slice(0, 6)}`);
      const ownerDisplayName = (userProfile?.displayName || user.displayName || 'Administrator').trim().slice(0, 120) || 'Administrator';
      const todayStr = new Date().toISOString().slice(0, 10);
      setLoadingWorkspace(true);
      try {
        // Step 1: Create parent workspace doc with ISO standard catalog (0 demo items)
        await setDoc(doc(db, 'workspaces', wsId), {
          id: wsId,
          name: cleanName,
          ownerUid: user.uid,
          memberUids: [user.uid],
          scope: 'Organization',
          year: getCurrentCalendarYear(),
          isoCatalogSource: 'SafeQMS Standard ISO 9001 / 14001 / 45001',
          isoStandards: ISO_EXAMPLE_CATALOG,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        // Step 2: Create owner admin membership doc
        await setDoc(doc(db, 'workspaces', wsId, 'members', user.uid), {
          uid: user.uid,
          workspaceId: wsId,
          ownerUid: user.uid,
          memberUids: [user.uid],
          displayName: ownerDisplayName,
          safeqmsRole: 'Administratör',
          assignedSite: ASSIGNED_SITE,
          assignedDepartment: ASSIGNED_DEPARTMENT,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        // Step 3: Create initial blank Strategy Plan & welcome audit log entry
        const batch = writeBatch(db);
        batch.set(doc(db, 'workspaces', wsId, 'plans', 'PL-001'), {
          id: 'PL-001',
          workspaceId: wsId,
          ownerUid: user.uid,
          memberUids: [user.uid],
          scope: 'Organization',
          period: (() => {
            const startYr = Number(getCurrentCalendarYear());
            return `${startYr}–${startYr + 2}`;
          })(),
          name: `${cleanName} · Strategic Plan`.slice(0, 240),
          status: 'Draft',
          revision: 1,
          owner: ownerDisplayName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'workspaces', wsId, 'activities', 'ACT-001'), {
          id: 'ACT-001',
          workspaceId: wsId,
          ownerUid: user.uid,
          memberUids: [user.uid],
          kind: 'history',
          payload: { time: todayStr, text: `Ny tom kundarbetsyta "${cleanName}" skapad från noll` },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();

        await updateDoc(doc(db, 'users', user.uid), {
          defaultWorkspaceId: wsId,
          updatedAt: serverTimestamp(),
        });
        setActiveWorkspaceId(wsId);
        setLocalScope('Organization');
        setLocalYear(getCurrentCalendarYear());
        setPreviewRoleState(null);
        toast(`Tom kundarbetsyta "${cleanName}" skapad`, 'success');
        navigate('onboarding');
        return wsId;
      } catch (err) {
        return failMutation(err, OperationType.WRITE, `workspaces/${wsId}`, 'Kunde inte skapa ny kundarbetsyta');
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [user, userProfile?.displayName, toast, navigate, failMutation]
  );

  const seedOrResetWorkspace = useCallback(async () => {
    if (!user || !activeWorkspace) return;
    const ok = await showModal({
      type: 'confirm',
      title: 'Reset & Load Synchronized SafeQMS Data',
      message:
        'This will restore the complete synchronized Hoshin Kanri dataset (Organization, Sites, Departments, X-Matrix, KPIs, Daily Board, Catchball & A3s) inside this shared workspace while preserving existing team members.',
    });
    if (!ok) return;

    setLoadingWorkspace(true);
    try {
      const existingMemberUids = activeWorkspace.memberUids;
      await seedWorkspaceIntoFirestore(
        activeWorkspace.id,
        activeWorkspace.ownerUid,
        userProfile?.displayName || user.displayName || 'Administrator',
        activeWorkspace.name,
        existingMemberUids,
        'reset'
      );
      toast('Synchronized SafeQMS dataset loaded', 'success');
      navigate('overview');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${activeWorkspace.id}`);
    } finally {
      setLoadingWorkspace(false);
    }
  }, [user, activeWorkspace, showModal, seedWorkspaceIntoFirestore, userProfile?.displayName, toast, navigate]);

  const syncSelectedYearKpiTargets = useCallback(
    async (params: {
      kpi: KpiMetric;
      effectiveKpi: KpiMetric;
      goalsSnapshot: StrategicGoal[];
      targets: Array<number | null>;
      sourceLabel: string;
    }) => {
      if (!kpiSeriesBackend || !activeWorkspace) return;
      if (!kpiSeriesBackend.adapter.isWriteEnabled()) {
        toast('Mål sparat — KPI-målsynk till månadslagring är pausad i skrivskyddat läge', 'info');
        return;
      }
      let lastIdx = -1;
      if (Array.isArray(params.effectiveKpi.values)) {
        for (let i = params.effectiveKpi.values.length - 1; i >= 0; i--) {
          const v = params.effectiveKpi.values[i];
          if (v !== null && v !== undefined && Number.isFinite(Number(v))) {
            lastIdx = i;
            break;
          }
        }
      }
      const startMonthIndex = lastIdx >= 0 ? lastIdx : 0;
      const res = await kpiSeriesBackend.adapter.syncTargetPlanForYear({
        auth: kpiSeriesAuthContext,
        workspace: activeWorkspace,
        kpi: params.kpi,
        goals: params.goalsSnapshot,
        year,
        targets: params.targets,
        startMonthIndex,
        sourceLabel: params.sourceLabel,
      });
      if (!res.ok) {
        if (res.errorCode === 'feature_disabled') {
          toast('Mål sparat — KPI-målsynk till månadslagring är pausad i skrivskyddat läge', 'info');
        } else {
          toast(`Mål sparat, men KPI-månadsmål kunde inte synkas: ${res.message}`, 'error');
        }
        return;
      }
      if (res.data && res.data.updatedMonths.length > 0) {
        setAnnualSeriesReloadTick((t) => t + 1);
      }
    },
    [kpiSeriesBackend, activeWorkspace, kpiSeriesAuthContext, year, toast]
  );

  const saveGoal = useCallback(
    async (id: string | undefined, data: Partial<StrategicGoal>): Promise<string | null> => {
      if (!activeWorkspaceId) return null;
      const existing = id ? goalById(goals, id) : undefined;
      const currentMember = user ? members.find((m) => m.uid === user.uid) || null : null;
      const requestedLevel = String(data.level || existing?.level || (activeRole === 'Department director' ? ASSIGNED_DEPARTMENT : 'Site: Uppsala'));
      const requestedUnitId = typeof data.unitId === 'string' ? data.unitId.trim() : '';

      const unitAccess = canActorWriteGoalByUnit({
        activeRole,
        member: currentMember,
        mode: existing ? 'edit' : 'create',
        level: requestedLevel,
        unitId: requestedUnitId,
        existingGoal: existing || null,
      });
      if (!unitAccess.allowed) {
        const msg =
          unitAccess.reason === 'org_goal_forbidden'
            ? 'Department director cannot create or modify Organization goals'
            : unitAccess.reason === 'missing_unit_id'
              ? 'Select a verified unit ID (legacy goals without unitId require leadership)'
              : unitAccess.reason === 'foreign_unit'
                ? 'You can only create or modify goals for your assigned unit'
                : 'Your role cannot create or modify a goal at this level';
        toast(msg, 'error');
        return null;
      }

      const isDeptDir = activeRole === 'Department director';
      const level = existing && isDeptDir ? existing.level : requestedLevel;
      const resolvedUnitId: string | undefined = existing
        ? isDeptDir
          ? existing.unitId
          : requestedUnitId && isValidFirestoreId(requestedUnitId)
            ? requestedUnitId
            : existing.unitId
        : level !== 'Organization' && requestedUnitId && isValidFirestoreId(requestedUnitId)
          ? requestedUnitId
          : undefined;
      const parent = level === 'Organization' ? '' : String(data.parent || '');
      if (level !== 'Organization' && !parent) {
        toast('Select a Primary Parent Goal', 'error');
        return null;
      }
      if (parent && !permittedParents(goals, level, id).some((x) => x.id === parent)) {
        toast('Parent goal is not valid for this organizational level', 'error');
        return null;
      }
      if (existing) {
        const kids = goals.filter((x) => x.parent === existing.id);
        if (
          kids.some(
            (x) =>
              !(
                (x.level.startsWith('Site:') && level === 'Organization') ||
                (x.level.startsWith('Department:') && level.startsWith('Site:'))
              )
          )
        ) {
          toast('Reassign child goals before changing this level', 'error');
          return null;
        }
      }

      const isoRefs = (Array.isArray(data.isoRefs) ? data.isoRefs : existing?.isoRefs || []).slice(0, 30);
      const fullIsoStr = isoRefs.map((r) => isoName(isoStandards, r)).join(' | ');
      const isoStr =
        fullIsoStr.length <= 240
          ? fullIsoStr
          : isoRefs
              .map((r) => isoName(isoStandards, r).split(' — ')[0].trim())
              .join(' | ')
              .slice(0, 240);
      const kpiId = (data.kpi !== undefined ? data.kpi : existing?.kpi || 'K-001').slice(0, 128);
      const kpiObj = kpiById(kpis, kpiId);
      const effectiveKpiObj = kpiById(effectiveKpis, kpiId) || kpiObj;
      const perfLabel = computeKpiStatus(effectiveKpiObj).label;
      const batch = writeBatch(db);
      const goalId = existing?.id || nextCode(goals.map((g) => g.id), 'G');
      const targetNum = Number(data.target ?? existing?.target ?? 0);
      const baselineNum = Number(data.baseline ?? existing?.baseline ?? 0);
      let pendingTargetSync: {
        kpi: KpiMetric;
        effectiveKpi: KpiMetric;
        goalsSnapshot: StrategicGoal[];
        targets: Array<number | null>;
        sourceLabel: string;
      } | null = null;

      if (existing) {
        let nextRev = existing.revision || 1;
        let nextApproval = existing.approval;

        if (existing.approval === 'Approved') {
          const revActId = `ACT-REV-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
          batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', revActId), {
            ...baseFields(),
            id: revActId,
            kind: 'goalRevision',
            payload: { goalId, at: today, approvedSnapshot: existing, revision: nextRev },
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          nextRev = Math.min(999, nextRev + 1);
          nextApproval = 'Draft';
          addHistoryEntry(batch, `${goalId}: approved v${nextRev - 1} archived; new v${nextRev} draft created`);
        } else if (existing.approval === 'Pending') {
          nextApproval = 'Draft';
          for (const ap of approvals.filter((a) => a.goal === goalId && a.status === 'Pending')) {
            batch.update(doc(db, 'workspaces', activeWorkspaceId, 'approvals', ap.id), {
              status: 'Superseded',
              updatedAt: serverTimestamp(),
            });
          }
        }

        if (existing.parent !== parent) {
          addHistoryEntry(batch, `${goalId}: primary parent changed from ${existing.parent || 'none'} to ${parent || 'none'}`);
        }

        const updatePayload = stripUndefined({
          title: (String(data.title ?? existing.title).trim() || existing.title).slice(0, 200),
          level: level.slice(0, 120),
          ...(resolvedUnitId ? { unitId: resolvedUnitId } : {}),
          parent: parent.slice(0, 128),
          owner: (String(data.owner ?? existing.owner).trim() || existing.owner).slice(0, 120),
          year: (String(data.year ?? existing.year).trim() || existing.year).slice(0, 40),
          kpi: kpiId,
          baseline: Number.isFinite(baselineNum) ? baselineNum : 0,
          target: Number.isFinite(targetNum) ? targetNum : 0,
          unit: String(data.unit ?? existing.unit ?? '%').slice(0, 40),
          status: data.status ?? existing.status,
          approval: nextApproval,
          performance: perfLabel,
          iso: isoStr,
          description: String(data.description ?? existing.description ?? '').slice(0, 2000),
          planWhat: String(data.planWhat ?? existing.planWhat ?? '').slice(0, 1000),
          resources: String(data.resources ?? existing.resources ?? '').slice(0, 1000),
          planDue: String(data.planDue ?? existing.planDue ?? '').slice(0, 40),
          evaluation: String(data.evaluation ?? existing.evaluation ?? '').slice(0, 1000),
          isoRefs,
          riskRefs: String(data.riskRefs ?? existing.riskRefs ?? '').slice(0, 240),
          processRefs: String(data.processRefs ?? existing.processRefs ?? '').slice(0, 240),
          evidenceRefs: String(data.evidenceRefs ?? existing.evidenceRefs ?? '').slice(0, 240),
          revision: nextRev,
          updatedAt: serverTimestamp(),
        });

        batch.update(doc(db, 'workspaces', activeWorkspaceId, 'goals', goalId), updatePayload);

        if (existing.target !== targetNum || existing.kpi !== kpiId) {
          const fakeNextGoal = { ...existing, ...updatePayload } as StrategicGoal;
          const nextTargets = effectiveKpiObj
            ? computeUpdatedKpiTargets(fakeNextGoal, effectiveKpiObj, goals)
            : null;
          if (kpiObj && effectiveKpiObj && nextTargets) {
            pendingTargetSync = {
              kpi: kpiObj,
              effectiveKpi: effectiveKpiObj,
              goalsSnapshot: goals,
              targets: nextTargets,
              sourceLabel: `Goal target sync (${goalId})`,
            };
          }
        }
      } else {
        const newGoal: Omit<StrategicGoal, 'createdAt' | 'updatedAt'> = stripUndefined({
          ...baseFields(),
          id: goalId,
          title: (String(data.title || '').trim() || 'Untitled Goal').slice(0, 200),
          level: level.slice(0, 120),
          ...(resolvedUnitId ? { unitId: resolvedUnitId } : {}),
          parent: parent.slice(0, 128),
          owner: (String(data.owner || 'Site Manager').trim() || 'Site Manager').slice(0, 120),
          year: (String(data.year || year).trim() || year).slice(0, 40),
          kpi: kpiId,
          baseline: Number.isFinite(baselineNum) ? baselineNum : 0,
          target: Number.isFinite(targetNum) ? targetNum : 0,
          unit: String(data.unit || '%').slice(0, 40),
          status: (data.status as StrategicGoal['status']) || 'Planned',
          approval: 'Draft',
          performance: perfLabel,
          iso: isoStr,
          description: String(data.description || '').slice(0, 2000),
          planWhat: String(data.planWhat || '').slice(0, 1000),
          resources: String(data.resources || '').slice(0, 1000),
          planDue: String(data.planDue || getDefaultPlanDueDate(String(data.year || year), year)).slice(0, 40),
          evaluation: String(data.evaluation || '').slice(0, 1000),
          isoRefs,
          riskRefs: String(data.riskRefs || '').slice(0, 240),
          processRefs: String(data.processRefs || '').slice(0, 240),
          evidenceRefs: String(data.evidenceRefs || '').slice(0, 240),
          revision: 1,
        });

        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'goals', goalId), {
          ...newGoal,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        addHistoryEntry(batch, `New goal ${goalId} saved as draft`);

        const goalsWithNew = [...goals, newGoal as StrategicGoal];
        const nextTargets = effectiveKpiObj
          ? computeUpdatedKpiTargets(newGoal as StrategicGoal, effectiveKpiObj, goalsWithNew)
          : null;
        if (kpiObj && effectiveKpiObj && nextTargets) {
          pendingTargetSync = {
            kpi: kpiObj,
            effectiveKpi: effectiveKpiObj,
            goalsSnapshot: goalsWithNew,
            targets: nextTargets,
            sourceLabel: `Goal target sync (${goalId})`,
          };
        }
      }

      try {
        await batch.commit();
        if (pendingTargetSync) {
          await syncSelectedYearKpiTargets(pendingTargetSync);
        } else {
          toast('Goal saved — ISO references, KPI target & hierarchy synced', 'success');
        }
        return goalId;
      } catch (err) {
        return failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/goals/${goalId}`, 'Could not save goal');
      }
    },
    [activeWorkspaceId, goals, activeRole, members, user, isoStandards, kpis, effectiveKpis, baseFields, today, addHistoryEntry, approvals, year, syncSelectedYearKpiTargets, toast, failMutation]
  );

  const decideCatchballApproval = useCallback(
    async (approvalId: string, decision: 'Approved' | 'Changes requested') => {
      if (!activeWorkspaceId) return;
      const a = approvals.find((x) => x.id === approvalId);
      const c = catchballs.find((x) => x.id === a?.catchballId);
      const g = goalById(goals, a?.goal);
      if (!leadershipRole(activeRole) || !a || !c || !g || a.status !== 'Pending' || c.status !== 'Pending approval') {
        toast('Formal decision unavailable to this role', 'error');
        return;
      }
      if (decision === 'Approved') {
        const plan = goalPlanCheck(g, kpis);
        if (!plan.ready) {
          await showModal({
            type: 'alert',
            title: 'Approval Blocked',
            message: 'Goal plan is missing required ISO planning fields:',
            items: plan.checks.filter((x) => !x.ok).map((x) => x.label),
          });
          return;
        }
      }
      const note = await showModal({
        type: 'prompt',
        title: decision === 'Approved' ? 'Formal Goal Approval' : 'Request Changes',
        message: decision === 'Approved' ? 'Approval rationale / note:' : 'Why are changes requested? (required):',
        defaultValue: decision === 'Approved' ? 'Approved based on aligned Catchball negotiation and complete ISO planning.' : '',
        required: decision !== 'Approved',
      });
      if (note === null) return;
      if (decision !== 'Approved' && !String(note).trim()) return;

      const batch = writeBatch(db);
      const nextMsg = {
        id: nextCode(c.messages.map((m) => m.id), 'M'),
        at: today,
        by: activeRole,
        kind: decision === 'Approved' ? 'Approved' : 'Approval changes requested',
        text: String(note || 'Formal approval recorded'),
        target: decision === 'Approved' ? Number(c.proposal.target) : null,
        resources: decision === 'Approved' ? c.proposal.resources : '',
      };

      let pendingTargetSync: {
        kpi: KpiMetric;
        effectiveKpi: KpiMetric;
        goalsSnapshot: StrategicGoal[];
        targets: Array<number | null>;
        sourceLabel: string;
      } | null = null;

      if (decision === 'Approved') {
        const revId = `ACT-REV-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', revId), {
          ...baseFields(),
          id: revId,
          kind: 'goalRevision',
          payload: { goalId: g.id, at: today, approvedSnapshot: g, revision: g.revision || 1, reason: `Catchball alignment ${c.id}` },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const nextTarget = Number(c.proposal.target);
        const kObj = kpiById(kpis, g.kpi);
        const effectiveKObj = kpiById(effectiveKpis, g.kpi) || kObj;
        const updatedGoal = {
          ...g,
          target: Number.isFinite(nextTarget) ? nextTarget : g.target,
          resources: String(c.proposal.resources || '').slice(0, 1000),
          approval: 'Approved' as const,
          revision: Math.min(999, (g.revision || 1) + 1),
        };

        batch.update(doc(db, 'workspaces', activeWorkspaceId, 'goals', g.id), {
          target: updatedGoal.target,
          resources: updatedGoal.resources,
          approval: 'Approved',
          revision: updatedGoal.revision,
          updatedAt: serverTimestamp(),
        });

        if (kObj && effectiveKObj) {
          const nextTargets = computeUpdatedKpiTargets(updatedGoal, effectiveKObj, goals);
          if (nextTargets) {
            pendingTargetSync = {
              kpi: kObj,
              effectiveKpi: effectiveKObj,
              goalsSnapshot: goals,
              targets: nextTargets,
              sourceLabel: `Catchball approval (${c.id})`,
            };
          }
        }

        batch.update(doc(db, 'workspaces', activeWorkspaceId, 'catchballs', c.id), {
          status: 'Approved',
          messages: [...c.messages, nextMsg].slice(-50),
          updatedDate: today,
          updatedAt: serverTimestamp(),
        });

        // Director log
        const dlId = `ACT-DL-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', dlId), {
          ...baseFields(),
          id: dlId,
          kind: 'directorDecision',
          payload: {
            id: dlId,
            approvalId: a.id,
            goalId: g.id,
            goalTitle: g.title,
            isoLinks: isoShort(isoStandards, g),
            approvedBy: activeRole,
            at: today,
            revision: updatedGoal.revision,
            catchballId: c.id,
            kind: 'Goal approved',
          },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (activeRole !== 'General director') {
          const dnId = `ACT-DN-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
          batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', dnId), {
            ...baseFields(),
            id: dnId,
            kind: 'directorNotification',
            read: false,
            payload: { id: dnId, eventId: dlId, recipient: 'General director', at: today },
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        batch.update(doc(db, 'workspaces', activeWorkspaceId, 'goals', g.id), {
          approval: 'Draft',
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'workspaces', activeWorkspaceId, 'catchballs', c.id), {
          status: 'Changes requested',
          turn: leadershipRole(c.origin) ? c.origin : 'Department director',
          messages: [...c.messages, nextMsg].slice(-50),
          updatedDate: today,
          updatedAt: serverTimestamp(),
        });
      }

      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'approvals', a.id), {
        status: decision,
        comment: String(note || '').slice(0, 1000),
        resolvedAt: today,
        approvedBy: activeRole,
        updatedAt: serverTimestamp(),
      });

      const notifId = `ACT-CBN-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', notifId), {
        ...baseFields(),
        id: notifId,
        kind: 'cbNotification',
        read: false,
        payload: {
          id: notifId,
          recipient: 'Department director',
          catchballId: c.id,
          text: decision === 'Approved' ? `Goal approved: ${g.title}` : `Formal changes requested: ${g.title}`,
          at: today,
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      addHistoryEntry(batch, `${g.id} ${decision} by ${activeRole}`);

      try {
        await batch.commit();
        if (pendingTargetSync) {
          await syncSelectedYearKpiTargets(pendingTargetSync);
        } else {
          toast(decision === 'Approved' ? 'Goal formally approved' : 'Changes requested', 'success');
        }
      } catch (err) {
        failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/approvals/${a.id}`, 'Could not save formal decision');
      }
    },
    [activeWorkspaceId, approvals, catchballs, goals, activeRole, kpis, effectiveKpis, showModal, today, baseFields, isoStandards, addHistoryEntry, syncSelectedYearKpiTargets, toast, failMutation]
  );

  const submitCatchballForApproval = useCallback(
    async (id: string) => {
      if (!activeWorkspaceId) return;
      const c = catchballs.find((x) => x.id === id);
      if (!c || !cbCanAct(c, 'approval', activeRole, goals, initiatives)) {
        toast('Alignment is required before formal approval', 'error');
        return;
      }
      const g = goalById(goals, c.goal);
      if (!g) return;
      const plan = goalPlanCheck(g, kpis);
      if (!plan.ready) {
        await showModal({
          type: 'alert',
          title: 'Formal Submission Blocked',
          message: 'Complete ISO goal planning first before submitting:',
          items: plan.checks.filter((a) => !a.ok).map((a) => a.label),
        });
        return;
      }
      if (approvals.some((a) => a.goal === g.id && a.status === 'Pending')) {
        toast('An approval request already exists', 'error');
        return;
      }

      const aid = nextCode(approvals.map((a) => a.id), 'AP');
      const batch = writeBatch(db);
      batch.set(doc(db, 'workspaces', activeWorkspaceId, 'approvals', aid), {
        ...baseFields(),
        id: aid,
        goal: g.id,
        catchballId: id,
        requester: activeRole,
        approver: 'General director / QMS auditor',
        status: 'Pending',
        comment: `Catchball aligned. ISO planning complete. Proposed target ${c.proposal.target}`.slice(0, 1000),
        date: today,
        proposedTarget: Number(c.proposal.target),
        proposedResources: String(c.proposal.resources || '').slice(0, 1000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'goals', g.id), {
        approval: 'Pending',
        updatedAt: serverTimestamp(),
      });
      const nextMsg = {
        id: nextCode(c.messages.map((m) => m.id), 'M'),
        at: today,
        by: activeRole,
        kind: 'Approval submitted',
        text: `Aligned target ${c.proposal.target} ${g.unit || ''} submitted for formal approval; recorded target unchanged until approval.`,
      };
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'catchballs', c.id), {
        status: 'Pending approval',
        messages: [...c.messages, nextMsg].slice(-50),
        updatedDate: today,
        updatedAt: serverTimestamp(),
      });
      for (const rec of ['General director', 'QMS auditor']) {
        const nid = `ACT-CBN-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}-${rec.slice(0, 2)}`;
        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', nid), {
          ...baseFields(),
          id: nid,
          kind: 'cbNotification',
          read: false,
          payload: { id: nid, recipient: rec, catchballId: c.id, text: `Formal approval requested: ${g.title}`, at: today },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      addHistoryEntry(batch, `${c.id} submitted for formal approval`);
      try {
        await batch.commit();
        toast('Submitted for formal approval', 'success');
      } catch (err) {
        failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/catchballs/${c.id}`, 'Could not submit Catchball for approval');
      }
    },
    [activeWorkspaceId, catchballs, activeRole, goals, initiatives, kpis, showModal, approvals, baseFields, today, addHistoryEntry, toast, failMutation]
  );

  const submitGoal = useCallback(
    async (id: string) => {
      if (!activeWorkspaceId) return;
      const g = goalById(goals, id);
      if (!g) return;
      if (g.level !== 'Organization') {
        const c = catchballs.find((x) => x.goal === id && !['Approved', 'Cancelled'].includes(x.status));
        if (!c) {
          toast('Catchball alignment required before submitting this objective', 'error');
          navigate('catchball');
          return;
        }
        if (c.status !== 'Aligned') {
          toast('Complete Catchball alignment before formal approval', 'error');
          navigate('catchballitem', c.id);
          return;
        }
        await submitCatchballForApproval(c.id);
        return;
      }
      const v = goalPlanCheck(g, kpis);
      if (!v.ready) {
        await showModal({
          type: 'alert',
          title: 'Goal Plan Incomplete',
          message: 'Goal not ready for approval. Complete these required items:',
          items: v.checks.filter((x) => !x.ok).map((x) => x.label),
        });
        return;
      }
      if (g.approval === 'Pending') {
        toast('This goal already has a pending approval');
        return;
      }

      const aid = nextCode(approvals.map((a) => a.id), 'AP');
      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'goals', id), {
        approval: 'Pending',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'workspaces', activeWorkspaceId, 'approvals', aid), {
        ...baseFields(),
        id: aid,
        goal: id,
        requester: g.owner,
        approver: 'General director / QMS auditor',
        status: 'Pending',
        comment: 'Please review planned activities, resources, ISO requirements and alignment.',
        date: today,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addHistoryEntry(batch, `${id} submitted for formal approval`);
      try {
        await batch.commit();
        toast(`${id} submitted for formal approval`, 'success');
        navigate('approvals');
      } catch (err) {
        failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/approvals/${aid}`, 'Could not submit goal for approval');
      }
    },
    [activeWorkspaceId, goals, catchballs, navigate, submitCatchballForApproval, kpis, showModal, approvals, baseFields, today, addHistoryEntry, toast, failMutation]
  );

  const decideApproval = useCallback(
    async (approvalId: string, status: 'Approved' | 'Changes requested') => {
      if (!activeWorkspaceId) return;
      const a = approvals.find((x) => x.id === approvalId);
      if (!a) return;
      if (a.catchballId) {
        await decideCatchballApproval(approvalId, status);
        return;
      }
      const g = goalById(goals, a.goal);
      if (!roleCan(activeRole, 'approve', g, { goals, initiatives })) {
        toast('Formal approval requires General director or QMS auditor authority', 'error');
        return;
      }
      if (!g || a.status !== 'Pending') {
        toast('Approval request is no longer pending');
        return;
      }
      if (status === 'Approved') {
        const v = goalPlanCheck(g, kpis);
        if (!v.ready) {
          await showModal({
            type: 'alert',
            title: 'Approval Blocked',
            message: `Approval blocked for ${g.id}. Missing required fields:`,
            items: v.checks.filter((c) => !c.ok).map((c) => c.label),
          });
          return;
        }
      }
      const comment = await showModal({
        type: 'prompt',
        title: status === 'Approved' ? 'Approve Goal' : 'Request Changes',
        message: status === 'Approved' ? 'Approval comment (optional):' : 'Reason / changes requested (required):',
        defaultValue: '',
        required: status !== 'Approved',
      });
      if (comment === null) return;
      if (status !== 'Approved' && !String(comment).trim()) return;

      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'approvals', a.id), {
        status,
        comment: String(comment || '').slice(0, 1000),
        resolvedAt: today,
        approvedBy: activeRole,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'goals', g.id), {
        approval: status === 'Approved' ? 'Approved' : 'Draft',
        updatedAt: serverTimestamp(),
      });
      if (status === 'Approved') {
        const dlId = `ACT-DL-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', dlId), {
          ...baseFields(),
          id: dlId,
          kind: 'directorDecision',
          payload: {
            id: dlId,
            approvalId: a.id,
            goalId: g.id,
            goalTitle: g.title,
            isoLinks: isoShort(isoStandards, g),
            approvedBy: activeRole,
            at: today,
            revision: g.revision || 1,
            kind: 'Goal approved',
          },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (activeRole !== 'General director') {
          const dnId = `ACT-DN-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
          batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', dnId), {
            ...baseFields(),
            id: dnId,
            kind: 'directorNotification',
            read: false,
            payload: { id: dnId, eventId: dlId, recipient: 'General director', at: today },
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      addHistoryEntry(batch, `${g.id} ${status} by ${activeRole}`);
      try {
        await batch.commit();
        toast(`${g.id} ${status}`, 'success');
      } catch (err) {
        failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/approvals/${a.id}`, 'Could not save formal decision');
      }
    },
    [activeWorkspaceId, approvals, decideCatchballApproval, goals, activeRole, initiatives, kpis, showModal, today, baseFields, isoStandards, addHistoryEntry, toast, failMutation]
  );

  const revisePlan = useCallback(
    async (planId: string) => {
      if (!activeWorkspaceId) return;
      if (!roleCan(activeRole, 'config', null, { goals, initiatives }) && !roleCan(activeRole, 'approve', null, { goals, initiatives })) {
        toast('Your role cannot create strategy plan revisions', 'error');
        return;
      }
      const p = plans.find((x) => x.id === planId);
      if (!p) return;
      const ok = await showModal({
        type: 'confirm',
        title: 'Create Revision',
        message: `Create a draft revision of ${p.name}?`,
      });
      if (!ok) return;

      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'plans', planId), {
        revision: (p.revision || 1) + 1,
        status: 'Draft',
        updatedAt: serverTimestamp(),
      });
      addHistoryEntry(batch, `${p.name} revision ${(p.revision || 1) + 1} created as draft`);
      try {
        await batch.commit();
        toast(`Revision ${(p.revision || 1) + 1} created`, 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/plans/${planId}`, 'Could not create strategy plan revision');
      }
    },
    [activeWorkspaceId, activeRole, goals, initiatives, plans, showModal, addHistoryEntry, toast, failMutation]
  );

  const recordKpiActual = useCallback(
    async (kpiId: string) => {
      if (!activeWorkspaceId) return;
      if (kpiSeriesBackend && activeWorkspace) {
        const projected = kpiById(effectiveKpis, kpiId);
        const legacyKpi = kpiById(kpis, kpiId) || null;
        if (!projected || !legacyKpi) return;
        const nextIdx = findNextUnmeasuredMonthIndex(projected.values);
        if (nextIdx < 0) {
          toast('All 12 months have been entered');
          return;
        }
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const val = await showModal({
          type: 'prompt',
          title: 'Record KPI Actual',
          message: `Enter ${months[nextIdx]} (${year}) actual (${projected.unit}):`,
          defaultValue: '',
          required: true,
          isNumber: true,
        });
        if (val === null) return;
        const parsedVal = Number(String(val).trim().replace(',', '.'));
        if (String(val).trim() === '' || !Number.isFinite(parsedVal)) {
          toast('Enter a valid number', 'error');
          return;
        }
        const res = await kpiSeriesBackend.adapter.upsertMonth({
          auth: kpiSeriesAuthContext,
          workspace: activeWorkspace,
          kpi: legacyKpi,
          goals,
          year,
          monthIndex: nextIdx,
          actual: parsedVal,
          updateActual: true,
          updateTarget: false,
        });
        if (!res.ok) {
          toast(res.message || 'Could not save KPI actual', 'error');
          return;
        }
        setAnnualSeriesReloadTick((n) => n + 1);
        toast(`${legacyKpi.id} (${year}) saved`, 'success');
        return;
      }
      const k = kpiById(kpis, kpiId);
      if (!k) return;
      if (!roleCan(activeRole, 'kpiWrite', k, { goals, initiatives })) {
        toast('Your role cannot update this KPI', 'error');
        return;
      }
      const yearCtx = resolveKpiSeriesYearContext({
        kpi: k,
        selectedYear: year,
        workspaceBaseYear: activeWorkspace?.year,
        linkedGoals: goals.filter((g) => g.kpi === k.id),
        plans,
        lang: 'en',
      });
      if (yearCtx.editBlocked) {
        toast(yearCtx.editBlockedReasonEn || 'Editing blocked for selected strategy year', 'error');
        return;
      }
      const n = k.values.length;
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      if (n >= 12) {
        toast('All 12 months have been entered');
        return;
      }
      const val = await showModal({
        type: 'prompt',
        title: 'Record KPI Actual',
        message: `Enter ${months[n]} actual (${k.unit}):`,
        defaultValue: '',
        required: true,
        isNumber: true,
      });
      if (val === null) return;
      const parsedVal = Number(String(val).trim().replace(',', '.'));
      if (String(val).trim() === '' || !Number.isFinite(parsedVal)) {
        toast('Enter a valid number', 'error');
        return;
      }

      const nextValues = [...k.values, parsedVal];
      const nextKpi = { ...k, values: nextValues };
      const nextPerf = computeKpiStatus(nextKpi).label;

      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'kpis', k.id), {
        values: nextValues,
        source: `Manual entry (${formatRoleLabel(activeRole)})`,
        sourceUpdated: today,
        updatedAt: serverTimestamp(),
      });
      for (const g of goals.filter((x) => x.kpi === k.id && x.performance !== nextPerf)) {
        batch.update(doc(db, 'workspaces', activeWorkspaceId, 'goals', g.id), {
          performance: nextPerf,
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
        toast('KPI saved & goal performance updated', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/kpis/${k.id}`, 'Could not save KPI actual');
      }
    },
    [activeWorkspaceId, kpiSeriesBackend, activeWorkspace, effectiveKpis, kpis, kpiSeriesAuthContext, activeRole, goals, initiatives, plans, year, showModal, today, toast, failMutation]
  );

  const updateKpiMonth = useCallback(
    async (kpiId: string, monthIndex: number, actual: number | null, target: number | null) => {
      if (!activeWorkspaceId) return;
      if (monthIndex < 0 || monthIndex > 11) return;
      if (kpiSeriesBackend && activeWorkspace) {
        const legacyKpi = kpiById(kpis, kpiId) || null;
        if (!legacyKpi) return;
        const res = await kpiSeriesBackend.adapter.upsertMonth({
          auth: kpiSeriesAuthContext,
          workspace: activeWorkspace,
          kpi: legacyKpi,
          goals,
          year,
          monthIndex,
          actual,
          target,
          updateActual: true,
          updateTarget: true,
        });
        if (!res.ok) {
          toast(res.message || 'Could not save KPI month', 'error');
          return;
        }
        setAnnualSeriesReloadTick((n) => n + 1);
        toast(`${legacyKpi.id} (${year}) updated`, 'success');
        return;
      }
      const k = kpiById(kpis, kpiId);
      if (!k) return;
      if (!roleCan(activeRole, 'kpiWrite', k, { goals, initiatives })) {
        toast('Your role cannot update this KPI', 'error');
        return;
      }
      const yearCtx = resolveKpiSeriesYearContext({
        kpi: k,
        selectedYear: year,
        workspaceBaseYear: activeWorkspace?.year,
        linkedGoals: goals.filter((g) => g.kpi === k.id),
        plans,
        lang: 'en',
      });
      if (yearCtx.editBlocked) {
        toast(yearCtx.editBlockedReasonEn || 'Editing blocked for selected strategy year', 'error');
        return;
      }

      const nextValues = [...k.values].slice(0, 12);
      const nextTargets = [...k.targets].slice(0, 12);
      while (nextValues.length <= monthIndex) nextValues.push(null);
      while (nextTargets.length <= monthIndex) nextTargets.push(null);
      nextValues[monthIndex] = actual;
      nextTargets[monthIndex] = target;

      // Trim trailing nulls to match compact month-array style if cleared at the end
      while (nextValues.length > 0 && (nextValues[nextValues.length - 1] === null || nextValues[nextValues.length - 1] === undefined)) {
        nextValues.pop();
      }

      const nextKpi: KpiMetric = { ...k, values: nextValues, targets: nextTargets };
      const nextPerf = computeKpiStatus(nextKpi).label;

      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'kpis', k.id), {
        values: nextValues,
        targets: nextTargets,
        source: `Manual entry (${formatRoleLabel(activeRole)})`,
        sourceUpdated: today,
        updatedAt: serverTimestamp(),
      });
      for (const g of goals.filter((x) => x.kpi === k.id && x.performance !== nextPerf)) {
        batch.update(doc(db, 'workspaces', activeWorkspaceId, 'goals', g.id), {
          performance: nextPerf,
          updatedAt: serverTimestamp(),
        });
      }

      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      try {
        await batch.commit();
        toast(`${k.id} (${months[monthIndex]}) updated`, 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/kpis/${k.id}`, 'Could not save KPI month');
      }
    },
    [activeWorkspaceId, kpiSeriesBackend, activeWorkspace, kpis, kpiSeriesAuthContext, activeRole, goals, initiatives, plans, year, today, toast, failMutation]
  );

  const commitCsvImport = useCallback(
    async (records: ParsedCsvRecord[]): Promise<boolean> => {
      if (!activeWorkspaceId || !records.length) return false;
      if (kpiSeriesBackend && activeWorkspace) {
        const res = await kpiSeriesBackend.adapter.commitCsvBatch({
          auth: kpiSeriesAuthContext,
          workspace: activeWorkspace,
          kpis,
          goals,
          year,
          records,
        });
        if (!res.ok) {
          toast(res.message || 'CSV import blocked', 'error');
          return false;
        }
        setAnnualSeriesReloadTick((n) => n + 1);
        toast(`Imported ${records.length} rows into ${year}`, 'success');
        return true;
      }
      if (activeRole === 'Department director' && records.some((r) => !roleCan(activeRole, 'kpiWrite', kpiById(kpis, r.key), { goals, initiatives }))) {
        toast('Import blocked: only KPIs assigned to your department may be updated', 'error');
        return false;
      }
      for (const r of records) {
        const targetKpi = kpiById(kpis, r.key);
        if (!targetKpi) continue;
        const yearCtx = resolveKpiSeriesYearContext({
          kpi: targetKpi,
          selectedYear: year,
          workspaceBaseYear: activeWorkspace?.year,
          linkedGoals: goals.filter((g) => g.kpi === targetKpi.id),
          plans,
          lang: 'en',
        });
        if (yearCtx.editBlocked) {
          toast(yearCtx.editBlockedReasonEn || 'Import blocked for selected strategy year', 'error');
          return false;
        }
      }
      const batch = writeBatch(db);
      const updatedKpis = new Map<string, KpiMetric>();

      for (const r of records) {
        const base = updatedKpis.get(r.key) || kpiById(kpis, r.key);
        if (!base) continue;
        const nextValues = [...base.values];
        const nextTargets = [...base.targets];
        while (nextValues.length <= r.index) nextValues.push(null);
        nextValues[r.index] = r.actual;
        while (nextTargets.length <= r.index) nextTargets.push(null);
        if (r.target !== null) nextTargets[r.index] = r.target;
        updatedKpis.set(r.key, { ...base, values: nextValues, targets: nextTargets });
      }

      for (const [kId, uk] of updatedKpis.entries()) {
        batch.update(doc(db, 'workspaces', activeWorkspaceId, 'kpis', kId), {
          values: uk.values,
          targets: uk.targets,
          source: 'CSV import',
          sourceUpdated: today,
          updatedAt: serverTimestamp(),
        });
        const nextPerf = computeKpiStatus(uk).label;
        for (const g of goals.filter((x) => x.kpi === kId && x.performance !== nextPerf)) {
          batch.update(doc(db, 'workspaces', activeWorkspaceId, 'goals', g.id), {
            performance: nextPerf,
            updatedAt: serverTimestamp(),
          });
        }
      }

      const csvActId = `ACT-CSV-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', csvActId), {
        ...baseFields(),
        id: csvActId,
        kind: 'csvImport',
        payload: { date: today, count: records.length, source: 'CSV paste/upload' },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addHistoryEntry(batch, `KPI import: ${records.length} CSV rows`);

      try {
        await batch.commit();
        toast('KPI values imported & goals recalculated', 'success');
        return true;
      } catch (err) {
        return failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/kpis`, 'Could not import KPI CSV');
      }
    },
    [activeWorkspaceId, kpiSeriesBackend, activeWorkspace, kpiSeriesAuthContext, activeRole, kpis, goals, initiatives, plans, year, today, baseFields, addHistoryEntry, toast, failMutation]
  );

  const setMatrixRelationStrength = useCallback(
    async (from: string, to: string, strength: 0 | 0.5 | 1 | 2, note?: string) => {
      if (!activeWorkspaceId) return;
      if (!roleCan(activeRole, 'matrixEdit', { from, to }, { goals, initiatives })) {
        toast('Only an authorized goal owner can edit this relationship', 'error');
        return;
      }
      const existing = relations.find((r) => r.from === from && r.to === to);
      const docId = existing?.id || toValidDocId(`${from}__${to}`);
      const ref = doc(db, 'workspaces', activeWorkspaceId, 'relations', docId);
      try {
        if (strength === 0) {
          if (existing) {
            await deleteDoc(ref);
          } else {
            const snap = await getDoc(ref);
            if (snap.exists()) await deleteDoc(ref);
          }
        } else if (existing) {
          const patch: Record<string, any> = { strength, updatedAt: serverTimestamp() };
          if (note !== undefined) patch.note = note.trim();
          await updateDoc(ref, patch);
        } else {
          const snap = await getDoc(ref);
          if (snap.exists()) {
            const patch: Record<string, any> = { strength, updatedAt: serverTimestamp() };
            if (note !== undefined) patch.note = note.trim();
            await updateDoc(ref, patch);
          } else {
            await setDoc(ref, {
              ...baseFields(),
              id: docId,
              from,
              to,
              strength,
              note: (note || '').trim(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
        toast(
          `Relationship set to ${strength === 2 ? 'Strong' : strength === 1 ? 'Medium' : strength === 0.5 ? 'Weak' : 'None'}`,
          'success'
        );
      } catch (err) {
        failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/relations/${docId}`, 'Could not save X-Matrix relationship');
      }
    },
    [activeWorkspaceId, activeRole, goals, initiatives, relations, baseFields, toast, failMutation]
  );

  const cycleMatrixRelation = useCallback(
    async (from: string, to: string) => {
      const existing = relations.find((r) => r.from === from && r.to === to);
      const cur = Number(existing?.strength || 0);
      const next: 0 | 0.5 | 1 | 2 = cur === 0 ? 0.5 : cur === 0.5 ? 1 : cur === 1 ? 2 : 0;
      await setMatrixRelationStrength(from, to, next);
    },
    [relations, setMatrixRelationStrength]
  );

  const editMatrixNote = useCallback(
    async (from: string, to: string) => {
      if (!activeWorkspaceId) return;
      if (!roleCan(activeRole, 'matrixEdit', { from, to }, { goals, initiatives })) {
        toast('Editing not allowed', 'error');
        return;
      }
      const r = relations.find((x) => x.from === from && x.to === to);
      if (!r || r.strength <= 0) {
        toast('Set a relationship strength before adding rationale');
        return;
      }
      const note = await showModal({
        type: 'prompt',
        title: 'Relationship Rationale',
        message: 'Why does this item influence the other?',
        defaultValue: r.note || '',
      });
      if (note === null) return;
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'relations', r.id), {
          note: String(note).trim(),
          updatedAt: serverTimestamp(),
        });
        toast('Rationale saved', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/relations/${r.id}`, 'Could not save relationship rationale');
      }
    },
    [activeWorkspaceId, activeRole, goals, initiatives, relations, showModal, toast, failMutation]
  );

  const setKpiOwnerStrength = useCallback(
    async (kpiId: string, ownerName: string, strength: 0 | 1 | 2, note?: string) => {
      if (!activeWorkspaceId) return;
      if (!(activeRole === 'Administratör' || leadershipRole(activeRole) || activeRole === 'Department director')) {
        toast('Only leadership or department directors can edit ownership', 'error');
        return;
      }
      const existing = kpiOwners.find((x) => x.kpi === kpiId && x.owner === ownerName);
      const docId = existing?.id || toValidDocId(`${kpiId}__${ownerName}`);
      const ref = doc(db, 'workspaces', activeWorkspaceId, 'kpiOwners', docId);
      try {
        if (strength === 0) {
          if (existing) {
            await deleteDoc(ref);
          } else {
            const snap = await getDoc(ref);
            if (snap.exists()) await deleteDoc(ref);
          }
        } else if (existing) {
          const patch: Record<string, any> = { strength, updatedAt: serverTimestamp() };
          if (note !== undefined) patch.note = note.trim();
          await updateDoc(ref, patch);
        } else {
          const snap = await getDoc(ref);
          if (snap.exists()) {
            const patch: Record<string, any> = { strength, updatedAt: serverTimestamp() };
            if (note !== undefined) patch.note = note.trim();
            await updateDoc(ref, patch);
          } else {
            await setDoc(ref, {
              ...baseFields(),
              id: docId,
              kpi: kpiId,
              owner: ownerName,
              strength,
              note: (note || '').trim(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
        toast(
          `${ownerName}: ${strength === 2 ? 'Primary Owner' : strength === 1 ? 'Cross-Functional Support' : 'Removed'}`,
          'success'
        );
      } catch (err) {
        failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/kpiOwners/${docId}`, 'Could not save KPI owner assignment');
      }
    },
    [activeWorkspaceId, activeRole, kpiOwners, baseFields, toast, failMutation]
  );

  const cycleKpiOwner = useCallback(
    async (kpiId: string, ownerName: string) => {
      const existing = kpiOwners.find((x) => x.kpi === kpiId && x.owner === ownerName);
      const cur = Number(existing?.strength || 0);
      const next: 0 | 1 | 2 = cur === 0 ? 1 : cur === 1 ? 2 : 0;
      await setKpiOwnerStrength(kpiId, ownerName, next);
    },
    [kpiOwners, setKpiOwnerStrength]
  );

  const editKpiOwnerNote = useCallback(
    async (kpiId: string, ownerName: string) => {
      if (!activeWorkspaceId) return;
      if (!(activeRole === 'Administratör' || leadershipRole(activeRole) || activeRole === 'Department director')) {
        toast('Editing not allowed', 'error');
        return;
      }
      const r = kpiOwners.find((x) => x.kpi === kpiId && x.owner === ownerName);
      if (!r || r.strength <= 0) {
        toast('Assign Primary or Support accountability first');
        return;
      }
      const note = await showModal({
        type: 'prompt',
        title: 'Cross-Functional Accountability Note',
        message: `Role of ${ownerName} on ${kpiId}:`,
        defaultValue: r.note || '',
      });
      if (note === null) return;
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'kpiOwners', r.id), {
          note: String(note).trim(),
          updatedAt: serverTimestamp(),
        });
        toast('Accountability note saved', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/kpiOwners/${r.id}`, 'Could not save accountability note');
      }
    },
    [activeWorkspaceId, activeRole, kpiOwners, showModal, toast, failMutation]
  );

  const createInitiative = useCallback(
    async (
      data: Omit<Initiative, 'id' | 'workspaceId' | 'ownerUid' | 'memberUids' | 'createdAt' | 'updatedAt'>
    ): Promise<string | null> => {
      if (!activeWorkspaceId) return null;
      if (!roleCan(activeRole, 'initiativeWrite', { goal: data.goal }, { goals, initiatives })) {
        toast('Your role cannot create an initiative for this goal', 'error');
        return null;
      }
      const id = nextCode(initiatives.map((i) => i.id), 'I');
      const relId = toValidDocId(`${data.goal}__${id}`);
      const batch = writeBatch(db);
      const sanitizedData = stripUndefined({
        ...data,
        title: (String(data.title || '').trim() || 'Untitled Initiative').slice(0, 200),
        owner: (String(data.owner || '').trim() || 'Owner').slice(0, 120),
        budget: String(data.budget || '').slice(0, 80),
        description: String(data.description || '').slice(0, 2000),
        valueStream: String(data.valueStream || '').slice(0, 240),
        progress: Math.max(0, Math.min(100, Math.round(Number(data.progress || 0)))),
        isBottleneck: Boolean(data.isBottleneck),
      });
      batch.set(doc(db, 'workspaces', activeWorkspaceId, 'initiatives', id), {
        ...baseFields(),
        ...sanitizedData,
        id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'workspaces', activeWorkspaceId, 'relations', relId), {
        ...baseFields(),
        id: relId,
        from: data.goal,
        to: id,
        strength: 2,
        note: 'Direct goal assignment',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      try {
        await batch.commit();
        toast(`Initiative ${id} created`, 'success');
        return id;
      } catch (err) {
        return failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/initiatives/${id}`, 'Could not create initiative');
      }
    },
    [activeWorkspaceId, activeRole, goals, initiatives, baseFields, toast, failMutation]
  );

  const updateInitiativeFocus = useCallback(
    async (
      id: string,
      patch: Pick<Initiative, 'progress' | 'status' | 'valueStream' | 'isBottleneck' | 'sqdc'>
    ) => {
      if (!activeWorkspaceId) return;
      const i = initById(initiatives, id);
      if (!i || !roleCan(activeRole, 'initiativeWrite', i, { goals, initiatives })) {
        toast('Your role cannot update this initiative', 'error');
        return;
      }
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'initiatives', id), {
          progress: Math.max(0, Math.min(100, Math.round(Number(patch.progress || 0)))),
          status: patch.status,
          valueStream: String(patch.valueStream || '').slice(0, 240),
          isBottleneck: Boolean(patch.isBottleneck),
          sqdc: patch.sqdc,
          updatedAt: serverTimestamp(),
        });
        toast('Initiative execution & SQDC updated', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/initiatives/${id}`, 'Could not update initiative');
      }
    },
    [activeWorkspaceId, initiatives, activeRole, goals, toast, failMutation]
  );

  const createKpi = useCallback(
    async (input: {
      name: string;
      unit: string;
      direction: 'higher' | 'lower' | 'range';
      tolerance: number;
      monthlyTarget: number;
      initialActual?: number | null;
      source?: string;
    }): Promise<string | null> => {
      if (!activeWorkspaceId) return null;
      if (!(activeRole === 'Administratör' || leadershipRole(activeRole))) {
        toast('Endast Administratör, General director eller QMS auditor kan skapa nya KPI-definitioner', 'error');
        return null;
      }
      const cleanName = String(input.name || '').trim().slice(0, 200);
      if (!cleanName) {
        toast('Ange ett namn på KPI:n', 'error');
        return null;
      }
      const id = nextCode(kpis.map((k) => k.id), 'K');
      const targetNum = Number.isFinite(Number(input.monthlyTarget)) ? Number(input.monthlyTarget) : 0;
      const tolNum = Math.max(0, Number.isFinite(Number(input.tolerance)) ? Number(input.tolerance) : 0);
      const targets: Array<number | null> = Array.from({ length: 12 }, () => targetNum);
      const values: Array<number | null> = Array.from({ length: 12 }, (_, idx) =>
        idx === 0 && input.initialActual !== undefined && input.initialActual !== null && Number.isFinite(Number(input.initialActual))
          ? Number(input.initialActual)
          : null
      );
      const batch = writeBatch(db);
      batch.set(doc(db, 'workspaces', activeWorkspaceId, 'kpis', id), {
        ...baseFields(),
        id,
        name: cleanName,
        unit: String(input.unit || '%').trim().slice(0, 40),
        direction: input.direction,
        tolerance: tolNum,
        values,
        targets,
        source: String(input.source || 'Manual entry').trim().slice(0, 200),
        sourceUpdated: today,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addHistoryEntry(batch, `KPI ${id} (${cleanName}) skapad`);
      try {
        await batch.commit();
        toast(`KPI ${id} · ${cleanName} skapad`, 'success');
        return id;
      } catch (err) {
        return failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/kpis/${id}`, 'Kunde inte skapa KPI');
      }
    },
    [activeWorkspaceId, activeRole, kpis, baseFields, today, addHistoryEntry, toast, failMutation]
  );

  const createProjectA3 = useCallback(
    async (input: {
      title: string;
      initiative: string;
      owner: string;
      escalationTier?: EscalationTier;
      problem?: string;
      current?: string;
      target?: string;
      root?: string;
      fiveWhys?: FiveWhyStep[];
      counter?: string;
      learning?: string;
    }): Promise<string | null> => {
      if (!activeWorkspaceId) return null;
      if (!roleCan(activeRole, 'projectWrite', { initiative: input.initiative }, { goals, initiatives })) {
        toast('Din roll saknar behörighet att skapa Project A3 under detta initiativ', 'error');
        return null;
      }
      const cleanTitle = String(input.title || '').trim().slice(0, 200);
      if (!cleanTitle || !input.initiative) {
        toast('Ange projekttitel och kopplat initiativ', 'error');
        return null;
      }
      const id = nextCode(projects.map((p) => p.id), 'P');
      const batch = writeBatch(db);
      batch.set(doc(db, 'workspaces', activeWorkspaceId, 'projects', id), {
        ...baseFields(),
        id,
        title: cleanTitle,
        initiative: input.initiative,
        owner: (String(input.owner || '').trim() || 'Project Leader').slice(0, 120),
        status: 'Planned',
        progress: 0,
        escalationTier: input.escalationTier || 'Full A3',
        problem: String(input.problem || '').slice(0, 3000),
        current: String(input.current || '').slice(0, 2000),
        target: String(input.target || '').slice(0, 2000),
        root: String(input.root || '').slice(0, 3000),
        fiveWhys: (input.fiveWhys || []).slice(0, 5),
        counter: String(input.counter || '').slice(0, 3000),
        learning: String(input.learning || '').slice(0, 3000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addHistoryEntry(batch, `Project A3 ${id} (${cleanTitle}) skapad under ${input.initiative}`);
      try {
        await batch.commit();
        toast(`Project A3 ${id} skapad`, 'success');
        return id;
      } catch (err) {
        return failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/projects/${id}`, 'Kunde inte skapa Project A3');
      }
    },
    [activeWorkspaceId, activeRole, goals, initiatives, projects, baseFields, addHistoryEntry, toast, failMutation]
  );

  const saveProjectA3 = useCallback(
    async (
      id: string,
      patch: {
        escalationTier: EscalationTier;
        problem: string;
        current: string;
        target: string;
        root: string;
        fiveWhys: FiveWhyStep[];
        counter: string;
        learning: string;
      }
    ) => {
      if (!activeWorkspaceId) return;
      const p = projects.find((x) => x.id === id);
      if (!p || !roleCan(activeRole, 'projectWrite', p, { goals, initiatives })) {
        toast('Your role cannot edit this Project A3', 'error');
        return;
      }
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'projects', id), {
          escalationTier: patch.escalationTier,
          problem: patch.problem.slice(0, 3000),
          current: patch.current.slice(0, 2000),
          target: patch.target.slice(0, 2000),
          root: patch.root.slice(0, 3000),
          fiveWhys: patch.fiveWhys.slice(0, 5),
          counter: patch.counter.slice(0, 3000),
          learning: patch.learning.slice(0, 3000),
          updatedAt: serverTimestamp(),
        });
        toast('Project A3 & 5-Why saved', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/projects/${id}`, 'Could not save Project A3');
      }
    },
    [activeWorkspaceId, projects, activeRole, goals, initiatives, toast, failMutation]
  );

  const syncProjectAndInitiativeBatch = useCallback(
    (
      batch: ReturnType<typeof writeBatch>,
      projectId: string,
      overrideTasks: ProjectTask[]
    ) => {
      if (!activeWorkspaceId) return;
      const p = projects.find((x) => x.id === projectId);
      if (!p) return;
      const ts = overrideTasks.filter((t) => t.project === projectId);
      let nextProjProgress = p.progress;
      let nextProjStatus = p.status;
      if (ts.length) {
        const score = ts.reduce((acc, t) => acc + (t.status === 'Done' ? 1 : t.status === 'In progress' ? 0.5 : 0), 0);
        nextProjProgress = Math.round((score / ts.length) * 100);
        if (nextProjProgress === 100 && nextProjStatus !== 'Completed') nextProjStatus = 'Completed';
        else if (nextProjProgress < 100 && nextProjStatus === 'Completed') nextProjStatus = 'On track';
        batch.update(doc(db, 'workspaces', activeWorkspaceId, 'projects', projectId), {
          progress: nextProjProgress,
          status: nextProjStatus,
          updatedAt: serverTimestamp(),
        });
      }
      if (p.initiative) {
        const init = initById(initiatives, p.initiative);
        const siblingProjs = projects.filter((x) => x.initiative === p.initiative);
        if (init && siblingProjs.length) {
          const sum = siblingProjs.reduce(
            (acc, sp) => acc + (sp.id === projectId ? nextProjProgress : Number(sp.progress || 0)),
            0
          );
          const nextInitProgress = Math.round(sum / siblingProjs.length);
          let nextInitStatus = init.status;
          if (nextInitProgress === 100 && nextInitStatus !== 'Completed') nextInitStatus = 'Completed';
          else if (nextInitProgress < 100 && nextInitStatus === 'Completed') nextInitStatus = 'On track';
          batch.update(doc(db, 'workspaces', activeWorkspaceId, 'initiatives', init.id), {
            progress: nextInitProgress,
            status: nextInitStatus,
            updatedAt: serverTimestamp(),
          });
        }
      }
    },
    [activeWorkspaceId, projects, initiatives]
  );

  const addProjectTask = useCallback(
    async (projectId: string, providedTitle?: string, providedOwner?: string, providedDue?: string) => {
      if (!activeWorkspaceId) return;
      let p = projects.find((x) => x.id === projectId);
      if (!p) {
        try {
          const snap = await getDoc(doc(db, 'workspaces', activeWorkspaceId, 'projects', projectId));
          if (snap.exists()) p = snap.data() as ProjectA3;
        } catch {
          // fall through to role check
        }
      }
      if (!p || !roleCan(activeRole, 'projectWrite', p, { goals, initiatives })) {
        toast('Your role cannot add activities to this project', 'error');
        return;
      }
      let title = providedTitle;
      if (!title) {
        title = await showModal({ type: 'prompt', title: 'New Activity', message: 'Activity title:', required: true });
      }
      if (!title?.trim()) return;
      let owner = providedOwner;
      if (!owner) {
        owner = (await showModal({ type: 'prompt', title: 'Responsible Person', message: 'Responsible person:', defaultValue: 'Project Leader' })) || 'Project Leader';
      }
      const id = nextCode(tasks.map((t) => t.id), 'T');
      const newTask: Omit<ProjectTask, 'createdAt' | 'updatedAt'> = {
        ...baseFields(),
        id,
        project: projectId,
        title: title.trim().slice(0, 240),
        owner: (owner || 'Project Leader').trim().slice(0, 120) || 'Project Leader',
        due: (providedDue || today).slice(0, 40),
        status: 'Open',
      };
      const batch = writeBatch(db);
      batch.set(doc(db, 'workspaces', activeWorkspaceId, 'tasks', id), {
        ...newTask,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      syncProjectAndInitiativeBatch(batch, projectId, [...tasks, newTask as ProjectTask]);
      try {
        await batch.commit();
        toast('Activity added & progress synced', 'success');
      } catch (err) {
        failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/tasks/${id}`, 'Could not add activity');
      }
    },
    [activeWorkspaceId, projects, activeRole, goals, initiatives, showModal, tasks, baseFields, today, syncProjectAndInitiativeBatch, toast, failMutation]
  );

  const toggleTaskStatus = useCallback(
    async (taskId: string, explicitStatus?: ProjectTask['status']): Promise<boolean> => {
      if (!activeWorkspaceId) return false;
      const t = tasks.find((x) => x.id === taskId);
      const p = t ? projects.find((x) => x.id === t.project) : undefined;
      if (!t || !p || activeRole === 'Auditor') {
        toast('Read-only role cannot update tasks', 'error');
        return false;
      }
      if (activeRole === 'Basic user' && !roleCan(activeRole, 'taskOwn', t, { goals, initiatives })) {
        toast('Basic user can only update tasks assigned to Team Leader', 'error');
        return false;
      }
      if (activeRole !== 'Basic user' && !roleCan(activeRole, 'projectWrite', p, { goals, initiatives })) {
        toast('Your role cannot update tasks on this project', 'error');
        return false;
      }
      const nextStatus: ProjectTask['status'] =
        explicitStatus ?? (t.status === 'Open' ? 'In progress' : t.status === 'In progress' ? 'Done' : 'Open');
      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'tasks', t.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      const updatedTasks = tasks.map((x) => (x.id === t.id ? { ...x, status: nextStatus } : x));
      syncProjectAndInitiativeBatch(batch, p.id, updatedTasks);
      try {
        await batch.commit();
        toast(`Task ${t.id} → ${nextStatus}`, 'success');
        return true;
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/tasks/${t.id}`, 'Could not update task status');
        return false;
      }
    },
    [activeWorkspaceId, tasks, projects, activeRole, goals, initiatives, syncProjectAndInitiativeBatch, toast, failMutation]
  );

  const createPulseCard = useCallback(
    async (input: { title: string; routeType: PulseCard['routeType']; kpi: string; owner: string; details?: string; due?: string }) => {
      if (!activeWorkspaceId || activeRole === 'Auditor') {
        toast('Read-only role cannot add pulse cards', 'error');
        return;
      }
      const cleanTitle = input.title.trim().slice(0, 240);
      if (!cleanTitle) return;
      const id = nextCode(pulseCards.map((c) => c.id), 'PC');
      const linkedKpiId = (input.kpi || '').slice(0, 128);
      const matchedGoal = linkedKpiId ? goals.find((g) => g.kpi === linkedKpiId && visibleToRole(g, activeRole)) : undefined;
      const matchedInit = matchedGoal ? initiatives.find((i) => initiativeLinkedToGoal(i, matchedGoal.id, relations)) : undefined;
      const matchedProj = matchedInit ? projects.find((p) => p.initiative === matchedInit.id) : undefined;
      const cleanOwner = (input.owner || activeRole).trim().slice(0, 120) || activeRole;

      let blockerId = '';
      let status: PulseCard['status'] = 'Team action';
      const batch = writeBatch(db);

      if (input.routeType === 'Escalate') {
        blockerId = nextCode(blockers.map((b) => b.id), 'BL');
        const targetType = matchedInit ? 'initiative' : linkedKpiId ? 'kpi' : 'goal';
        const targetId = matchedInit?.id || linkedKpiId || matchedGoal?.id || 'G-002';
        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'blockers', blockerId), {
          ...baseFields(),
          id: blockerId,
          targetType,
          targetId,
          scope: scope.slice(0, 120),
          category: 'Technical',
          severity: 'High',
          summary: cleanTitle.slice(0, 1000),
          neededAction: 'Review escalated Tier 1 daily board issue in Tier 2 / PDCA meeting.',
          owner: cleanOwner,
          raisedBy: activeRole,
          raisedAt: today,
          status: 'Open',
          source: 'Daily Board',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        status = 'Escalated';
      }

      batch.set(doc(db, 'workspaces', activeWorkspaceId, 'pulseCards', id), {
        ...baseFields(),
        id,
        title: cleanTitle,
        details: (input.details || '').trim().slice(0, 3000),
        due: (input.due || '').slice(0, 40),
        scope: scope.slice(0, 120),
        routeType: input.routeType,
        owner: cleanOwner,
        kpi: linkedKpiId,
        initiative: matchedInit?.id || '',
        project: matchedProj?.id || '',
        blockerId,
        status,
        createdDate: today,
        comments: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
        toast(blockerId ? `Added ${id} and escalated ${blockerId}` : `Added ${id} to Daily Board`, 'success');
      } catch (err) {
        failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/pulseCards/${id}`, 'Could not add Daily Board card');
      }
    },
    [activeWorkspaceId, activeRole, pulseCards, goals, initiatives, relations, projects, blockers, baseFields, scope, today, toast, failMutation]
  );

  const savePulseCardDetails = useCallback(
    async (
      cardId: string,
      patch: { title: string; details: string; due: string; routeType: PulseCard['routeType']; kpi: string }
    ) => {
      if (!activeWorkspaceId || activeRole === 'Auditor') return;
      const c = pulseCards.find((x) => x.id === cardId);
      if (!c) return;
      const linkedKpiId = (patch.kpi || '').slice(0, 128);
      const matchedGoal = linkedKpiId ? goals.find((g) => g.kpi === linkedKpiId && visibleToRole(g, activeRole)) : undefined;
      const matchedInit = matchedGoal ? initiatives.find((i) => initiativeLinkedToGoal(i, matchedGoal.id, relations)) : undefined;
      const matchedProj = matchedInit ? projects.find((p) => p.initiative === matchedInit.id) : undefined;
      const cleanTitle = (patch.title.trim() || c.title).slice(0, 240);

      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'pulseCards', cardId), {
        title: cleanTitle,
        details: patch.details.trim().slice(0, 3000),
        due: (patch.due || '').slice(0, 40),
        routeType: patch.routeType,
        kpi: linkedKpiId,
        initiative: matchedInit?.id || (!linkedKpiId ? '' : c.initiative || ''),
        project: matchedProj?.id || (!linkedKpiId ? '' : c.project || ''),
        updatedAt: serverTimestamp(),
      });

      if (c.blockerId) {
        const b = blockers.find((x) => x.id === c.blockerId);
        if (b) {
          const nextTargetId = matchedInit?.id || linkedKpiId || matchedGoal?.id || b.targetId;
          const nextTargetType = matchedInit ? 'initiative' : linkedKpiId ? 'kpi' : 'goal';
          batch.update(doc(db, 'workspaces', activeWorkspaceId, 'blockers', b.id), {
            summary: cleanTitle.slice(0, 1000),
            targetType: nextTargetType,
            targetId: nextTargetId,
            updatedAt: serverTimestamp(),
          });
        }
      }

      try {
        await batch.commit();
        toast(`Saved ${c.id} details`, 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/pulseCards/${cardId}`, 'Could not save card details');
      }
    },
    [activeWorkspaceId, activeRole, pulseCards, goals, initiatives, relations, projects, blockers, toast, failMutation]
  );

  const realPulseActorLabel = useMemo(
    () => (user?.displayName || userProfile?.displayName || actualRole).slice(0, 120),
    [user?.displayName, userProfile?.displayName, actualRole]
  );

  const togglePulseCardDone = useCallback(
    async (cardId: string) => {
      if (!activeWorkspaceId || activeRole === 'Auditor') return;
      const c = pulseCards.find((x) => x.id === cardId);
      if (!c) return;
      const nextDone = c.status !== 'Done';
      const nextStatus: PulseCard['status'] = nextDone ? 'Done' : c.blockerId ? (c.delegatedBy ? 'Team action' : 'Escalated') : 'Team action';
      const guarded = appendLegacyCommentSafe(c.comments, {
        by: realPulseActorLabel,
        at: today,
        text: nextDone ? '✓ Marked Done' : 'Reopened card',
      });
      if (!guarded.ok || !guarded.comments) {
        toast(
          `${c.id} reached the legacy ${LEGACY_PULSE_COMMENTS_CAP}-entry history limit. Blocked to prevent losing older entries until subcollection history rules are activated.`,
          'error'
        );
        return;
      }

      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'pulseCards', c.id), {
        status: nextStatus,
        comments: guarded.comments,
        updatedAt: serverTimestamp(),
      });

      if (c.blockerId) {
        const b = blockers.find((x) => x.id === c.blockerId);
        if (b) {
          batch.update(doc(db, 'workspaces', activeWorkspaceId, 'blockers', b.id), {
            status: nextDone ? 'Resolved' : b.reviewId ? 'In review' : 'Open',
            resolvedAt: nextDone ? today : '',
            resolutionNote: nextDone ? (b.resolutionNote || `Closed via Daily Board (${c.id})`).slice(0, 1000) : (b.resolutionNote || '').slice(0, 1000),
            updatedAt: serverTimestamp(),
          });
          if (b.reviewId && typeof b.decisionIndex === 'number') {
            const rev = reviews.find((r) => r.id === b.reviewId);
            if (rev?.decisions?.[b.decisionIndex]) {
              const decs = rev.decisions.map((d, idx) =>
                idx === b.decisionIndex ? { ...d, status: nextDone ? ('Done' as const) : ('Open' as const) } : d
              );
              batch.update(doc(db, 'workspaces', activeWorkspaceId, 'reviews', rev.id), {
                decisions: decs,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }
      }

      try {
        await batch.commit();
        toast(nextDone ? `${c.id} completed` : `${c.id} reopened`, 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/pulseCards/${c.id}`, 'Could not update card status');
      }
    },
    [activeWorkspaceId, activeRole, realPulseActorLabel, pulseCards, today, blockers, reviews, toast, failMutation]
  );

  const escalatePulseCard = useCallback(
    async (cardId: string) => {
      if (!activeWorkspaceId || activeRole === 'Auditor') return;
      const c = pulseCards.find((x) => x.id === cardId);
      if (!c) return;
      const batch = writeBatch(db);
      let blockerId = c.blockerId || '';
      let escalationText = '';

      if (!blockerId) {
        blockerId = nextCode(blockers.map((b) => b.id), 'BL');
        escalationText = `↑ Escalated to Tier 2/3 & PDCA Queue as ${blockerId}`;
      } else {
        escalationText = `↑ Re-escalated to Tier 2/3 (${blockerId})`;
      }

      const guarded = appendLegacyCommentSafe(c.comments, {
        by: realPulseActorLabel,
        at: today,
        text: escalationText,
      });
      if (!guarded.ok || !guarded.comments) {
        toast(
          `${c.id} reached the legacy ${LEGACY_PULSE_COMMENTS_CAP}-entry history limit. Escalation blocked to prevent losing older entries until subcollection history rules are activated.`,
          'error'
        );
        return;
      }

      if (!c.blockerId) {
        const targetType = c.initiative ? 'initiative' : c.kpi ? 'kpi' : 'goal';
        const targetId = c.initiative || c.kpi || goals.find((g) => g.level === c.scope)?.id || 'G-002';
        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'blockers', blockerId), {
          ...baseFields(),
          id: blockerId,
          targetType,
          targetId,
          scope: c.scope.slice(0, 120),
          category: 'Cross-functional',
          severity: 'High',
          summary: c.title.slice(0, 1000),
          neededAction: 'Escalated from Daily Tier 1 Pulse Board for Tier 2/3 leadership support.',
          owner: (c.owner || realPulseActorLabel).slice(0, 120),
          raisedBy: realPulseActorLabel,
          raisedAt: today,
          status: 'Open',
          source: 'Daily Board',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        addHistoryEntry(batch, `${blockerId} escalated from Daily Board (${c.id}): ${c.title}`);
      } else {
        const b = blockers.find((x) => x.id === blockerId);
        if (b) {
          batch.update(doc(db, 'workspaces', activeWorkspaceId, 'blockers', b.id), {
            status: b.reviewId ? 'In review' : 'Open',
            raisedBy: realPulseActorLabel,
            raisedAt: today,
            resolvedAt: '',
            updatedAt: serverTimestamp(),
          });
          if (b.reviewId && typeof b.decisionIndex === 'number') {
            const rev = reviews.find((r) => r.id === b.reviewId);
            if (rev?.decisions?.[b.decisionIndex]) {
              const decs = rev.decisions.map((d, idx) => (idx === b.decisionIndex ? { ...d, status: 'Open' as const } : d));
              batch.update(doc(db, 'workspaces', activeWorkspaceId, 'reviews', rev.id), {
                decisions: decs,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }
      }

      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'pulseCards', c.id), {
        status: 'Escalated',
        routeType: 'Escalate',
        blockerId,
        comments: guarded.comments,
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
        toast(`Escalated ${c.id} as ${blockerId}`, 'success');
      } catch (err) {
        failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/pulseCards/${c.id}`, 'Could not escalate card');
      }
    },
    [activeWorkspaceId, activeRole, realPulseActorLabel, pulseCards, blockers, goals, baseFields, today, addHistoryEntry, reviews, toast, failMutation]
  );

  const movePulseCardStatus = useCallback(
    async (cardId: string, nextStatus: PulseCard['status']) => {
      if (!activeWorkspaceId || activeRole === 'Auditor') return;
      const c = pulseCards.find((x) => x.id === cardId);
      if (!c || c.status === nextStatus) return;
      if (nextStatus === 'Escalated') {
        await escalatePulseCard(cardId);
        return;
      }
      if (nextStatus === 'Done' || c.status === 'Done') {
        await togglePulseCardDone(cardId);
        return;
      }
      const guarded = appendLegacyCommentSafe(c.comments, {
        by: realPulseActorLabel,
        at: today,
        text: `Moved to ${nextStatus}`,
      });
      if (!guarded.ok || !guarded.comments) {
        toast(
          `${c.id} reached the legacy ${LEGACY_PULSE_COMMENTS_CAP}-entry history limit. Status move blocked to prevent losing older entries.`,
          'error'
        );
        return;
      }
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'pulseCards', c.id), {
          status: nextStatus,
          comments: guarded.comments,
          updatedAt: serverTimestamp(),
        });
        toast(`${c.id} moved to ${nextStatus}`, 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/pulseCards/${c.id}`, 'Could not move card');
      }
    },
    [activeWorkspaceId, activeRole, realPulseActorLabel, pulseCards, escalatePulseCard, togglePulseCardDone, today, toast, failMutation]
  );

  const delegatePulseCard = useCallback(
    async (cardId: string, targetScope: string, targetOwner: string, note: string) => {
      if (!activeWorkspaceId || activeRole === 'Auditor') return;
      const c = pulseCards.find((x) => x.id === cardId);
      if (!c) return;
      const cleanNote = note.trim().slice(0, 500);
      const cleanOwner = (targetOwner.trim() || c.owner).slice(0, 120);
      const cleanScope = targetScope.slice(0, 120);
      const guarded = appendLegacyCommentSafe(c.comments, {
        by: realPulseActorLabel,
        at: today,
        text: `↳ Delegated to ${cleanOwner} (${cleanScope})${cleanNote ? ': ' + cleanNote : ''}`,
      });
      if (!guarded.ok || !guarded.comments) {
        toast(
          `${c.id} reached the legacy ${LEGACY_PULSE_COMMENTS_CAP}-entry history limit. Delegation blocked to prevent losing older entries.`,
          'error'
        );
        return;
      }
      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'pulseCards', c.id), {
        scope: cleanScope,
        owner: cleanOwner,
        status: 'Team action',
        delegatedBy: realPulseActorLabel,
        delegatedAt: today,
        delegationNote: cleanNote,
        comments: guarded.comments,
        updatedAt: serverTimestamp(),
      });
      if (c.blockerId) {
        const b = blockers.find((x) => x.id === c.blockerId);
        if (b) {
          batch.update(doc(db, 'workspaces', activeWorkspaceId, 'blockers', b.id), {
            scope: cleanScope,
            owner: cleanOwner,
            status: 'In review',
            resolvedAt: '',
            neededAction: (cleanNote
              ? `Delegated by ${realPulseActorLabel} to ${cleanOwner} (${cleanScope}): ${cleanNote}`
              : `Delegated by ${realPulseActorLabel} to ${cleanOwner} (${cleanScope})`
            ).slice(0, 1000),
            updatedAt: serverTimestamp(),
          });
        }
      }
      addHistoryEntry(batch, `${c.id} delegated by ${realPulseActorLabel} to ${cleanOwner} (${cleanScope})`);
      try {
        await batch.commit();
        toast(`Delegated ${c.id} to ${cleanOwner}`, 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/pulseCards/${c.id}`, 'Could not delegate card');
      }
    },
    [activeWorkspaceId, activeRole, realPulseActorLabel, pulseCards, today, blockers, addHistoryEntry, toast, failMutation]
  );

  const addPulseCardComment = useCallback(
    async (cardId: string, text: string) => {
      if (!activeWorkspaceId || activeRole === 'Auditor') return;
      const c = pulseCards.find((x) => x.id === cardId);
      if (!c || !text.trim()) return;
      const guarded = appendLegacyCommentSafe(c.comments, {
        by: realPulseActorLabel,
        at: today,
        text: text.trim().slice(0, 500),
      });
      if (!guarded.ok || !guarded.comments) {
        const msg = `${c.id} reached the legacy ${LEGACY_PULSE_COMMENTS_CAP}-entry history limit. Note was not saved so older history is not lost.`;
        toast(msg, 'error');
        throw new Error(msg);
      }
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'pulseCards', c.id), {
          comments: guarded.comments,
          updatedAt: serverTimestamp(),
        });
        toast('Stand-up note added', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/pulseCards/${c.id}`, 'Could not add stand-up note');
        throw err;
      }
    },
    [activeWorkspaceId, activeRole, realPulseActorLabel, pulseCards, today, toast, failMutation]
  );

  const toggleSafetyDay = useCallback(
    async (scopeKey: string, month: string, day: number) => {
      if (!activeWorkspaceId || activeRole === 'Auditor') {
        toast('Read-only role cannot update Safety Cross', 'error');
        return;
      }
      const docId = toValidDocId(`${scopeKey}__${month}`);
      const existing = safetyCross.find((x) => x.id === docId || (x.scope === scopeKey && x.month === month));
      const days = { ...(existing?.days || {}) };
      const cur = (days[String(day)] ?? '') as SafetyDayState | '';
      const next: SafetyDayState | '' = cur === '' ? 'green' : cur === 'green' ? 'amber' : cur === 'amber' ? 'red' : '';
      if (next) days[String(day)] = next;
      else delete days[String(day)];

      const ref = doc(db, 'workspaces', activeWorkspaceId, 'safetyCross', existing?.id || docId);
      try {
        if (existing) {
          await updateDoc(ref, { days, updatedAt: serverTimestamp() });
        } else {
          await setDoc(ref, {
            ...baseFields(),
            id: docId,
            scope: scopeKey,
            month,
            days,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/safetyCross/${docId}`, 'Could not save Safety Cross status');
      }
    },
    [activeWorkspaceId, activeRole, safetyCross, baseFields, toast, failMutation]
  );

  const escalateBlocker = useCallback(
    async (targetType: EscalatedBlocker['targetType'], targetId: string) => {
      if (!activeWorkspaceId) return;
      const info = blockerTargetInfo(targetType, targetId, { goals, kpis, initiatives, projects });
      const res = await showModal({
        type: 'escalate',
        title: 'Escalate Blocker to PDCA Review',
        message: 'Flag an implementation obstacle that requires management support, resources or cross-functional decision.',
        itemLabel: `${info.typeLabel} ${info.code} · ${info.title} (${info.scope})`,
        defaultCategory: targetType === 'kpi' ? 'Technical' : 'Resource',
        defaultSeverity: info.status === 'Off track' || info.status === 'At risk' ? 'High' : 'Medium',
      });
      if (!res) return;
      const id = nextCode(blockers.map((b) => b.id), 'BL');
      const batch = writeBatch(db);
      batch.set(doc(db, 'workspaces', activeWorkspaceId, 'blockers', id), {
        ...baseFields(),
        id,
        targetType,
        targetId,
        scope: info.scope.slice(0, 120),
        category: res.category.slice(0, 80),
        severity: res.severity,
        summary: res.summary.trim().slice(0, 1000) || 'Escalated blocker',
        neededAction: res.neededAction.trim().slice(0, 1000) || 'Action required',
        owner: info.owner.slice(0, 120),
        raisedBy: activeRole,
        raisedAt: today,
        status: 'Open',
        source: 'Manual',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addHistoryEntry(batch, `${id} escalated on ${info.code} (${info.title}): ${res.summary}`);
      try {
        await batch.commit();
        toast(`${id} escalated to PDCA Review queue`, 'success');
      } catch (err) {
        failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/blockers/${id}`, 'Could not escalate blocker');
      }
    },
    [activeWorkspaceId, goals, kpis, initiatives, projects, showModal, blockers, baseFields, activeRole, today, addHistoryEntry, toast, failMutation]
  );

  const resolveBlocker = useCallback(
    async (blockerId: string) => {
      if (!activeWorkspaceId) return;
      if (!roleCan(activeRole, 'reviewWrite', null, { goals, initiatives })) {
        toast('Review write access required to resolve blockers', 'error');
        return;
      }
      const b = blockers.find((x) => x.id === blockerId);
      if (!b) return;
      const note = await showModal({
        type: 'prompt',
        title: 'Resolve Escalated Blocker',
        message: `Resolution note for ${b.id}:`,
        defaultValue: b.resolutionNote || 'Root cause addressed and resources confirmed.',
        required: true,
      });
      if (!note) return;
      const cleanNote = String(note).trim().slice(0, 1000);

      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'blockers', b.id), {
        status: 'Resolved',
        resolvedAt: today,
        resolutionNote: cleanNote,
        updatedAt: serverTimestamp(),
      });
      if (b.reviewId && typeof b.decisionIndex === 'number') {
        const rev = reviews.find((r) => r.id === b.reviewId);
        if (rev?.decisions?.[b.decisionIndex]) {
          const decs = rev.decisions.map((d, idx) => (idx === b.decisionIndex ? { ...d, status: 'Done' as const } : d));
          batch.update(doc(db, 'workspaces', activeWorkspaceId, 'reviews', rev.id), {
            decisions: decs,
            updatedAt: serverTimestamp(),
          });
        }
      }
      for (const pc of pulseCards.filter((c) => c.blockerId === b.id && c.status !== 'Done')) {
        const guarded = appendLegacyCommentSafe(pc.comments, {
          by: 'PDCA / Blocker Sync',
          at: today,
          text: `✓ Closed via Blocker ${b.id}: ${cleanNote}`,
        });
        if (!guarded.ok || !guarded.comments) {
          toast(
            `Linked card ${pc.id} reached the legacy ${LEGACY_PULSE_COMMENTS_CAP}-entry history limit. Blocker resolution blocked to avoid clipping card history.`,
            'error'
          );
          return;
        }
        batch.update(doc(db, 'workspaces', activeWorkspaceId, 'pulseCards', pc.id), {
          status: 'Done',
          comments: guarded.comments,
          updatedAt: serverTimestamp(),
        });
      }
      addHistoryEntry(batch, `${b.id} resolved: ${cleanNote}`);
      try {
        await batch.commit();
        toast(`${b.id} marked resolved`, 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/blockers/${b.id}`, 'Could not resolve blocker');
      }
    },
    [activeWorkspaceId, activeRole, goals, initiatives, blockers, showModal, today, reviews, pulseCards, addHistoryEntry, toast, failMutation]
  );

  const reopenBlocker = useCallback(
    async (blockerId: string) => {
      if (!activeWorkspaceId) return;
      if (!roleCan(activeRole, 'reviewWrite', null, { goals, initiatives })) return;
      const b = blockers.find((x) => x.id === blockerId);
      if (!b) return;
      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'blockers', b.id), {
        status: b.reviewId ? 'In review' : 'Open',
        resolvedAt: '',
        updatedAt: serverTimestamp(),
      });
      if (b.reviewId && typeof b.decisionIndex === 'number') {
        const rev = reviews.find((r) => r.id === b.reviewId);
        if (rev?.decisions?.[b.decisionIndex]) {
          const decs = rev.decisions.map((d, idx) => (idx === b.decisionIndex ? { ...d, status: 'Open' as const } : d));
          batch.update(doc(db, 'workspaces', activeWorkspaceId, 'reviews', rev.id), {
            decisions: decs,
            updatedAt: serverTimestamp(),
          });
        }
      }
      try {
        await batch.commit();
        toast(`${b.id} reopened`, 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/blockers/${b.id}`, 'Could not reopen blocker');
      }
    },
    [activeWorkspaceId, activeRole, goals, initiatives, blockers, reviews, toast, failMutation]
  );

  const convertToPdcaDecision = useCallback(
    async (blockerId: string, targetType: string, targetId: string, fixedReviewId?: string): Promise<string | null> => {
      if (!activeWorkspaceId) return null;
      if (!roleCan(activeRole, 'reviewWrite', null, { goals, initiatives })) {
        toast('Only management or department directors can log PDCA decisions', 'error');
        return null;
      }
      const b = blockerId ? blockers.find((x) => x.id === blockerId) : undefined;
      const info = blockerTargetInfo(targetType, targetId, { goals, kpis, initiatives, projects });
      const defaultDue = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
      const defaultText = b ? b.neededAction : `Address ${info.typeLabel} ${info.code} (${info.title}) gap and verify countermeasures`;
      const scopedMatch = fixedReviewId ? reviews.find((r) => r.id === fixedReviewId) : reviews.find((r) => r.scope === info.scope) || reviews[0];
      const reviewsList = (fixedReviewId ? reviews.filter((r) => r.id === fixedReviewId) : [...reviews].reverse()).map((r) => ({
        id: r.id,
        label: `${r.id} · ${r.title} (${r.scope})`,
      }));

      const res = await showModal({
        type: 'pdcaDecision',
        title: 'Convert to PDCA Decision',
        message: 'Create a tracked management decision tied directly to this escalated blocker or red KPI signal.',
        itemLabel: b ? `${b.id} · ${info.code} (${info.title}) — ${b.summary}` : `${info.typeLabel} ${info.code} · ${info.title}`,
        reviewsList,
        defaultReviewId: scopedMatch?.id || '__new__',
        defaultValue: defaultText,
        defaultOwner: b?.owner || info.owner,
        defaultDue,
      });
      if (!res) return null;

      const batch = writeBatch(db);
      let rev = reviews.find((x) => x.id === res.reviewId);
      if (rev && rev.decisions.length >= 50) {
        toast('Selected review has reached the maximum of 50 decisions; choose "+ New Review"', 'error');
        return null;
      }
      let targetRevId = rev?.id;
      const newDecision = {
        text: String(res.text || '').trim().slice(0, 500),
        owner: String(res.owner || '').trim().slice(0, 120),
        due: String(res.due || today).slice(0, 40),
        status: 'Open' as const,
        ...(blockerId ? { blockerId } : {}),
        linkedType: targetType,
        linkedId: targetId,
      };
      let decisionIndex = 0;

      if (!rev) {
        targetRevId = nextCode(reviews.map((r) => r.id), 'R');
        decisionIndex = 0;
        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'reviews', targetRevId), {
          ...baseFields(),
          id: targetRevId,
          title: `PDCA Review · ${scope}`.slice(0, 200),
          date: today,
          scope: (info.scope || scope).slice(0, 120),
          notes: 'Created from Escalated Blocker & Exception Queue.',
          decisions: [newDecision],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        decisionIndex = rev.decisions.length;
        batch.update(doc(db, 'workspaces', activeWorkspaceId, 'reviews', rev.id), {
          decisions: [...rev.decisions, newDecision],
          updatedAt: serverTimestamp(),
        });
      }

      if (blockerId && b) {
        batch.update(doc(db, 'workspaces', activeWorkspaceId, 'blockers', b.id), {
          status: 'In review',
          reviewId: targetRevId,
          decisionIndex,
          updatedAt: serverTimestamp(),
        });
      }
      addHistoryEntry(batch, `PDCA decision added in ${targetRevId} for ${blockerId || targetId}: ${res.text}`);

      try {
        await batch.commit();
        toast(`Decision added to ${targetRevId}`, 'success');
        return targetRevId || null;
      } catch (err) {
        return failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/reviews`, 'Could not log PDCA decision');
      }
    },
    [activeWorkspaceId, activeRole, goals, initiatives, blockers, kpis, projects, reviews, showModal, baseFields, scope, today, addHistoryEntry, toast, failMutation]
  );

  const createReview = useCallback(
    async (input: { title: string; date: string; scope: string; notes: string }): Promise<string | null> => {
      if (!activeWorkspaceId) return null;
      if (!roleCan(activeRole, 'reviewWrite', null, { goals, initiatives })) {
        toast('Your role cannot create PDCA reviews', 'error');
        return null;
      }
      const cleanTitle = input.title.trim().slice(0, 200);
      if (!cleanTitle) return null;
      const id = nextCode(reviews.map((r) => r.id), 'R');
      try {
        await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'reviews', id), {
          ...baseFields(),
          id,
          title: cleanTitle,
          date: (input.date || today).slice(0, 40),
          scope: (input.scope || scope).slice(0, 120),
          notes: (input.notes || '').slice(0, 4000),
          decisions: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        toast(`Review ${id} created`, 'success');
        return id;
      } catch (err) {
        return failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/reviews/${id}`, 'Could not create PDCA review');
      }
    },
    [activeWorkspaceId, activeRole, goals, initiatives, reviews, baseFields, today, scope, toast, failMutation]
  );

  const toggleDecision = useCallback(
    async (reviewId: string, idx: number) => {
      if (!activeWorkspaceId) return;
      if (!roleCan(activeRole, 'reviewWrite', null, { goals, initiatives })) return;
      const rev = reviews.find((r) => r.id === reviewId);
      const dec = rev?.decisions?.[idx];
      if (!rev || !dec) return;
      const nextStatus = dec.status === 'Open' ? ('Done' as const) : ('Open' as const);
      const nextDecs = rev.decisions.map((d, i) => (i === idx ? { ...d, status: nextStatus } : d));

      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'reviews', rev.id), {
        decisions: nextDecs,
        updatedAt: serverTimestamp(),
      });
      if (dec.blockerId) {
        const b = blockers.find((x) => x.id === dec.blockerId);
        if (b) {
          batch.update(doc(db, 'workspaces', activeWorkspaceId, 'blockers', b.id), {
            status: nextStatus === 'Done' ? 'Resolved' : 'In review',
            resolvedAt: nextStatus === 'Done' ? today : '',
            resolutionNote: nextStatus === 'Done' ? (b.resolutionNote || `Closed via PDCA decision in ${rev.id}`).slice(0, 1000) : (b.resolutionNote || '').slice(0, 1000),
            updatedAt: serverTimestamp(),
          });
          if (nextStatus === 'Done') {
            addHistoryEntry(batch, `${b.id} auto-resolved upon completing decision in ${rev.id}`);
            for (const pc of pulseCards.filter((c) => c.blockerId === b.id && c.status !== 'Done')) {
              const guarded = appendLegacyCommentSafe(pc.comments, {
                by: 'PDCA / Blocker Sync',
                at: today,
                text: `✓ Closed via PDCA decision in ${rev.id}`,
              });
              if (!guarded.ok || !guarded.comments) {
                toast(
                  `Linked card ${pc.id} reached the legacy ${LEGACY_PULSE_COMMENTS_CAP}-entry history limit. Decision sync blocked to avoid clipping card history.`,
                  'error'
                );
                return;
              }
              batch.update(doc(db, 'workspaces', activeWorkspaceId, 'pulseCards', pc.id), {
                status: 'Done',
                comments: guarded.comments,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }
      }
      try {
        await batch.commit();
        toast(dec.blockerId && nextStatus === 'Done' ? `Decision done — blocker ${dec.blockerId} auto-resolved` : `Decision → ${nextStatus}`, 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/reviews/${reviewId}`, 'Could not update decision');
      }
    },
    [activeWorkspaceId, activeRole, goals, initiatives, reviews, blockers, today, addHistoryEntry, pulseCards, toast, failMutation]
  );

  const addDecision = useCallback(
    async (reviewId: string, decision: { text: string; owner: string; due: string }) => {
      if (!activeWorkspaceId) return;
      if (!roleCan(activeRole, 'reviewWrite', null, { goals, initiatives })) return;
      const rev = reviews.find((r) => r.id === reviewId);
      if (!rev) return;
      if (rev.decisions.length >= 50) {
        toast('Review has reached the maximum of 50 decisions', 'error');
        return;
      }
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'reviews', rev.id), {
          decisions: [
            ...rev.decisions,
            {
              text: decision.text.trim().slice(0, 500),
              owner: decision.owner.trim().slice(0, 120),
              due: decision.due.slice(0, 40),
              status: 'Open',
            },
          ],
          updatedAt: serverTimestamp(),
        });
        toast('PDCA action added', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/reviews/${reviewId}`, 'Could not add decision');
      }
    },
    [activeWorkspaceId, activeRole, goals, initiatives, reviews, toast, failMutation]
  );

  const prepareManagementReview = useCallback(async (): Promise<string | null> => {
    if (!activeWorkspaceId) return null;
    if (!roleCan(activeRole, 'reviewPrepare', null, { goals, initiatives })) {
      toast('Your role cannot create Management Review drafts', 'error');
      return null;
    }
    const m = managementSummary(domainSnapshot);
    const id = nextCode(reviews.map((r) => r.id), 'R');
    const blockerLines = m.blockers.map((b) => `- ${b.id} [${b.severity}/${b.category}]: ${b.summary} (Need: ${b.neededAction})`).join('\n');
    const notes = `SafeQMS Goal Management automated input (${today}):\nGoals on track: ${m.on.length}; at risk: ${m.risk.length}; off track: ${m.off.length}; not measured: ${m.notMeasured.length}.\nEscalated blockers (${m.blockers.length}):\n${blockerLines || 'none'}\nGoals with incomplete plans: ${m.gaps.map((g) => g.id).join(', ') || 'none'}.\nOpen actions: ${m.open.length}.`.slice(
      0,
      4000
    );

    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'reviews', id), {
        ...baseFields(),
        id,
        title: 'Strategy and Management Review — Auto Draft',
        date: today,
        scope: scope.slice(0, 120),
        notes,
        decisions: [],
        source: 'Management Review Inputs',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      toast('Draft review created with live KPI & blocker queue', 'success');
      return id;
    } catch (err) {
      return failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/reviews/${id}`, 'Could not create Management Review draft');
    }
  }, [activeWorkspaceId, activeRole, goals, initiatives, domainSnapshot, reviews, today, baseFields, scope, toast, failMutation]);

  const createCatchball = useCallback(
    async (input: { goalId: string; target: number; resources: string; due: string; reason: string; recipientScope: string }): Promise<string | null> => {
      if (!activeWorkspaceId) return null;
      const g = goalById(goals, input.goalId);
      if (!g || !roleCan(activeRole, 'goalEdit', g, { goals, initiatives })) {
        toast('Your role cannot negotiate this goal', 'error');
        return null;
      }
      if (catchballs.some((c) => c.goal === g.id && !['Approved', 'Cancelled'].includes(c.status))) {
        toast('An active Catchball thread already exists for this goal', 'error');
        return null;
      }
      const id = nextCode(catchballs.map((c) => c.id), 'CB');
      const targetNum = Number.isFinite(Number(input.target)) ? Number(input.target) : Number(g.target ?? 0);
      const cleanResources = String(input.resources || '').slice(0, 1000);
      const cleanReason = String(input.reason || '').trim().slice(0, 1000);
      const thread: Omit<CatchballThread, 'createdAt' | 'updatedAt'> = {
        ...baseFields(),
        id,
        goal: g.id,
        status: 'Draft',
        createdDate: today,
        updatedDate: today,
        origin: activeRole,
        recipientRole: leadershipRole(activeRole) ? 'Department director' : 'General director',
        recipientScope: (input.recipientScope || ASSIGNED_DEPARTMENT).slice(0, 120),
        turn: activeRole,
        proposal: {
          target: targetNum,
          resources: cleanResources,
          due: (input.due || getDefaultCatchballDueDate(g.year || year)).slice(0, 40),
          reason: cleanReason,
        },
        messages: [
          {
            id: 'M-001',
            at: today,
            by: activeRole,
            kind: 'Draft',
            text: cleanReason,
            target: targetNum,
            resources: cleanResources,
          },
        ],
      };
      try {
        await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'catchballs', id), {
          ...thread,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        toast(`Catchball thread ${id} created`, 'success');
        return id;
      } catch (err) {
        return failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspaceId}/catchballs/${id}`, 'Could not create Catchball thread');
      }
    },
    [activeWorkspaceId, goals, activeRole, initiatives, catchballs, baseFields, today, toast, failMutation]
  );

  const commentCatchball = useCallback(
    async (id: string, message: string) => {
      if (!activeWorkspaceId) return;
      const c = catchballs.find((x) => x.id === id);
      if (!c || !cbCanAct(c, 'comment', activeRole, goals, initiatives) || !message.trim()) return;
      const msg = { id: nextCode(c.messages.map((m) => m.id), 'M'), at: today, by: activeRole, kind: 'Comment', text: message.trim().slice(0, 1000) };
      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'catchballs', c.id), {
        messages: [...c.messages, msg].slice(-50),
        updatedDate: today,
        updatedAt: serverTimestamp(),
      });
      const recips = leadershipRole(activeRole) ? ['Department director'] : ['General director', 'QMS auditor'];
      for (const rec of recips) {
        const nid = `ACT-CBN-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}-${rec.slice(0, 2)}`;
        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', nid), {
          ...baseFields(),
          id: nid,
          kind: 'cbNotification',
          read: false,
          payload: { id: nid, recipient: rec, catchballId: c.id, text: `New Catchball comment on ${goalById(goals, c.goal)?.title || c.goal}`, at: today },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
        toast('Comment added', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/catchballs/${id}`, 'Could not post comment');
      }
    },
    [activeWorkspaceId, catchballs, activeRole, goals, initiatives, today, baseFields, toast, failMutation]
  );

  const sendCatchball = useCallback(
    async (id: string) => {
      if (!activeWorkspaceId) return;
      const c = catchballs.find((x) => x.id === id);
      if (!c || !cbCanAct(c, 'send', activeRole, goals, initiatives)) return;
      const nextStatus: CatchballThread['status'] = activeRole === 'Department director' ? 'Awaiting director' : 'Awaiting department';
      const nextTurn = activeRole === 'Department director' ? 'General director' : 'Department director';
      const msg = {
        id: nextCode(c.messages.map((m) => m.id), 'M'),
        at: today,
        by: activeRole,
        kind: 'Proposal submitted',
        text: 'Submitted goal and resource proposal for alignment.',
        target: c.proposal.target,
        resources: c.proposal.resources,
      };
      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'catchballs', c.id), {
        status: nextStatus,
        turn: nextTurn,
        messages: [...c.messages, msg].slice(-50),
        updatedDate: today,
        updatedAt: serverTimestamp(),
      });
      const recips = activeRole === 'Department director' ? ['General director', 'QMS auditor'] : ['Department director'];
      for (const rec of recips) {
        const nid = `ACT-CBN-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}-${rec.slice(0, 2)}`;
        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', nid), {
          ...baseFields(),
          id: nid,
          kind: 'cbNotification',
          read: false,
          payload: { id: nid, recipient: rec, catchballId: c.id, text: `Catchball proposal: ${goalById(goals, c.goal)?.title || c.goal}`, at: today },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
        toast('Proposal sent', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/catchballs/${id}`, 'Could not send proposal');
      }
    },
    [activeWorkspaceId, catchballs, activeRole, goals, initiatives, today, baseFields, toast, failMutation]
  );

  const counterCatchball = useCallback(
    async (id: string) => {
      if (!activeWorkspaceId) return;
      const c = catchballs.find((x) => x.id === id);
      if (!c || !cbCanAct(c, 'counter', activeRole, goals, initiatives)) return;
      const res = await showModal({
        type: 'counter',
        title: 'Send Counterproposal',
        message: 'Revise the proposed target, discuss resources, and provide a clear rationale.',
        counterTarget: c.proposal.target,
        counterResources: c.proposal.resources || '',
      });
      if (!res) return;
      const nextStatus: CatchballThread['status'] = leadershipRole(activeRole) ? 'Awaiting department' : 'Awaiting director';
      const nextTurn = leadershipRole(activeRole) ? 'Department director' : 'General director';
      const nextTarget = Number.isFinite(Number(res.target)) ? Number(res.target) : Number(c.proposal.target);
      const nextResources = String(res.resources || '').slice(0, 1000);
      const msg = {
        id: nextCode(c.messages.map((m) => m.id), 'M'),
        at: today,
        by: activeRole,
        kind: 'Counterproposal',
        text: String(res.reason || '').slice(0, 1000),
        target: nextTarget,
        resources: nextResources,
      };
      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'catchballs', c.id), {
        status: nextStatus,
        turn: nextTurn,
        proposal: { ...c.proposal, target: nextTarget, resources: nextResources },
        messages: [...c.messages, msg].slice(-50),
        updatedDate: today,
        updatedAt: serverTimestamp(),
      });
      const recips = leadershipRole(activeRole) ? ['Department director'] : ['General director', 'QMS auditor'];
      for (const rec of recips) {
        const nid = `ACT-CBN-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}-${rec.slice(0, 2)}`;
        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', nid), {
          ...baseFields(),
          id: nid,
          kind: 'cbNotification',
          read: false,
          payload: { id: nid, recipient: rec, catchballId: c.id, text: `Counterproposal to review: ${goalById(goals, c.goal)?.title || c.goal}`, at: today },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
        toast('Counterproposal sent', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/catchballs/${id}`, 'Could not send counterproposal');
      }
    },
    [activeWorkspaceId, catchballs, activeRole, goals, initiatives, showModal, today, baseFields, toast, failMutation]
  );

  const alignCatchball = useCallback(
    async (id: string) => {
      if (!activeWorkspaceId) return;
      const c = catchballs.find((x) => x.id === id);
      if (!c || !cbCanAct(c, 'align', activeRole, goals, initiatives)) return;
      const note = await showModal({
        type: 'prompt',
        title: 'Agree & Align',
        message: 'Alignment note:',
        defaultValue: 'Target and resources agreed for formal approval.',
        required: true,
      });
      if (!note || !String(note).trim()) return;
      const msg = {
        id: nextCode(c.messages.map((m) => m.id), 'M'),
        at: today,
        by: activeRole,
        kind: 'Alignment',
        text: String(note).trim().slice(0, 1000),
        target: c.proposal.target,
        resources: c.proposal.resources,
      };
      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'catchballs', c.id), {
        status: 'Aligned',
        turn: '',
        messages: [...c.messages, msg].slice(-50),
        updatedDate: today,
        updatedAt: serverTimestamp(),
      });
      const recips = leadershipRole(activeRole) ? ['Department director'] : ['General director', 'QMS auditor'];
      for (const rec of recips) {
        const nid = `ACT-CBN-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}-${rec.slice(0, 2)}`;
        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', nid), {
          ...baseFields(),
          id: nid,
          kind: 'cbNotification',
          read: false,
          payload: { id: nid, recipient: rec, catchballId: c.id, text: `Goal aligned, pending formal submission: ${goalById(goals, c.goal)?.title || c.goal}`, at: today },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
        toast('Catchball thread aligned', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/catchballs/${id}`, 'Could not align Catchball');
      }
    },
    [activeWorkspaceId, catchballs, activeRole, goals, initiatives, showModal, today, baseFields, toast, failMutation]
  );

  const requestChangesCatchball = useCallback(
    async (id: string) => {
      if (!activeWorkspaceId) return;
      const c = catchballs.find((x) => x.id === id);
      if (!c || !cbCanAct(c, 'changes', activeRole, goals, initiatives)) return;
      const reason = await showModal({
        type: 'prompt',
        title: 'Request Changes',
        message: 'What must be changed? (required):',
        defaultValue: '',
        required: true,
      });
      if (!reason || !String(reason).trim()) return;
      const msg = { id: nextCode(c.messages.map((m) => m.id), 'M'), at: today, by: activeRole, kind: 'Changes requested', text: String(reason).trim().slice(0, 1000) };
      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', activeWorkspaceId, 'catchballs', c.id), {
        status: 'Changes requested',
        turn: leadershipRole(activeRole) ? 'Department director' : 'General director',
        messages: [...c.messages, msg].slice(-50),
        updatedDate: today,
        updatedAt: serverTimestamp(),
      });
      const recips = leadershipRole(activeRole) ? ['Department director'] : ['General director', 'QMS auditor'];
      for (const rec of recips) {
        const nid = `ACT-CBN-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}-${rec.slice(0, 2)}`;
        batch.set(doc(db, 'workspaces', activeWorkspaceId, 'activities', nid), {
          ...baseFields(),
          id: nid,
          kind: 'cbNotification',
          read: false,
          payload: { id: nid, recipient: rec, catchballId: c.id, text: `Changes requested: ${goalById(goals, c.goal)?.title || c.goal}`, at: today },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
        toast('Changes requested', 'info');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/catchballs/${id}`, 'Could not request changes');
      }
    },
    [activeWorkspaceId, catchballs, activeRole, goals, initiatives, showModal, today, baseFields, toast, failMutation]
  );

  const markActivityRead = useCallback(
    async (activityId: string) => {
      if (!activeWorkspaceId) return;
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId, 'activities', activityId), {
          read: true,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}/activities/${activityId}`);
      }
    },
    [activeWorkspaceId]
  );

  const importIsoCatalog = useCallback(
    async (standards: IsoStandard[], sourceLabel: string) => {
      if (!activeWorkspaceId || !isActualAdmin) return;
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspaceId), {
          isoStandards: standards.slice(0, 20),
          isoCatalogSource: sourceLabel.slice(0, 300),
          updatedAt: serverTimestamp(),
        });
        toast('ISO requirement references imported', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspaceId}`, 'Could not import ISO requirement references');
      }
    },
    [activeWorkspaceId, isActualAdmin, toast, failMutation]
  );

  const restoreDemoIso = useCallback(async () => {
    await importIsoCatalog(ISO_EXAMPLE_CATALOG, 'SafeQMS ISO Standards Registry (Restored)');
  }, [importIsoCatalog]);

  const propagateMemberUids = useCallback(
    async (
      wsId: string,
      nextMemberUids: string[],
      extraOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [],
      skipMemberIds?: Set<string>
    ) => {
      const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [...extraOps];
      ops.push((b) =>
        b.update(doc(db, 'workspaces', wsId), {
          memberUids: nextMemberUids,
          updatedAt: serverTimestamp(),
        })
      );
      for (const sub of ALL_SUBCOLLECTIONS) {
        const snap = await getDocs(collection(db, 'workspaces', wsId, sub));
        snap.docs.forEach((d) => {
          if (sub === 'members' && skipMemberIds?.has(d.id)) return;
          ops.push((b) =>
            b.update(d.ref, {
              memberUids: nextMemberUids,
              updatedAt: serverTimestamp(),
            })
          );
        });
      }
      await commitBatchedOps(ops);
    },
    []
  );

  const addTeamMember = useCallback(
    async (
      uid: string,
      displayName: string,
      safeqmsRole: SafeQmsRole,
      assignedSite: string,
      assignedDepartment: string
    ) => {
      if (!activeWorkspace || !isActualAdmin) {
        toast('Only workspace administrators can add members', 'error');
        return;
      }
      const cleanUid = toValidDocId(uid.trim());
      if (!cleanUid || !displayName.trim()) {
        toast('Valid Firebase User UID and display name required', 'error');
        return;
      }
      if (activeWorkspace.memberUids.length >= 50 && !activeWorkspace.memberUids.includes(cleanUid)) {
        toast('Workspace member limit (50) reached', 'error');
        return;
      }
      const nextUids = [...new Set([...activeWorkspace.memberUids, cleanUid])];
      const existingMember = members.some((m) => m.uid === cleanUid);
      try {
        await propagateMemberUids(
          activeWorkspace.id,
          nextUids,
          [
            (b) => {
              const memberRef = doc(db, 'workspaces', activeWorkspace.id, 'members', cleanUid);
              if (existingMember) {
                b.update(memberRef, {
                  memberUids: nextUids,
                  displayName: displayName.trim().slice(0, 120),
                  safeqmsRole,
                  assignedSite: assignedSite.slice(0, 120),
                  assignedDepartment: assignedDepartment.slice(0, 120),
                  updatedAt: serverTimestamp(),
                });
              } else {
                b.set(memberRef, {
                  uid: cleanUid,
                  workspaceId: activeWorkspace.id,
                  ownerUid: activeWorkspace.ownerUid,
                  memberUids: nextUids,
                  displayName: displayName.trim().slice(0, 120),
                  safeqmsRole,
                  assignedSite: assignedSite.slice(0, 120),
                  assignedDepartment: assignedDepartment.slice(0, 120),
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
            },
          ],
          new Set([cleanUid])
        );
        toast(`Added ${displayName.trim()} (${safeqmsRole}) to workspace`, 'success');
      } catch (err) {
        failMutation(err, OperationType.WRITE, `workspaces/${activeWorkspace.id}/members/${cleanUid}`, 'Could not add team member');
      }
    },
    [activeWorkspace, isActualAdmin, members, propagateMemberUids, toast, failMutation]
  );

  const updateTeamMember = useCallback(
    async (
      uid: string,
      patch: { displayName: string; safeqmsRole: SafeQmsRole; assignedSite: string; assignedDepartment: string }
    ) => {
      if (!activeWorkspace || !isActualAdmin) return;
      try {
        await updateDoc(doc(db, 'workspaces', activeWorkspace.id, 'members', uid), {
          displayName: patch.displayName.trim().slice(0, 120),
          safeqmsRole: patch.safeqmsRole,
          assignedSite: patch.assignedSite.slice(0, 120),
          assignedDepartment: patch.assignedDepartment.slice(0, 120),
          updatedAt: serverTimestamp(),
        });
        toast('Member role updated', 'success');
      } catch (err) {
        failMutation(err, OperationType.UPDATE, `workspaces/${activeWorkspace.id}/members/${uid}`, 'Could not update team member');
      }
    },
    [activeWorkspace, isActualAdmin, toast, failMutation]
  );

  const removeTeamMember = useCallback(
    async (uid: string) => {
      if (!activeWorkspace || !isActualAdmin) return;
      if (uid === activeWorkspace.ownerUid) {
        toast('Cannot remove the workspace owner', 'error');
        return;
      }
      const nextUids = activeWorkspace.memberUids.filter((id) => id !== uid);
      try {
        await propagateMemberUids(
          activeWorkspace.id,
          nextUids,
          [(b) => b.delete(doc(db, 'workspaces', activeWorkspace.id, 'members', uid))],
          new Set([uid])
        );
        toast('Member removed from workspace', 'info');
      } catch (err) {
        failMutation(err, OperationType.DELETE, `workspaces/${activeWorkspace.id}/members/${uid}`, 'Could not remove team member');
      }
    },
    [activeWorkspace, isActualAdmin, propagateMemberUids, toast, failMutation]
  );

  const combinedWorkspaces = useMemo<WorkspaceDoc[]>(
    () => workspaces.filter((w) => !isLocalHierarchyWorkspaceId(w.id)),
    [workspaces]
  );

  const activeLocalPersona = useMemo(
    () => getLocalPersonaByUid(localPersonaUid),
    [localPersonaUid]
  );

  const localProjection = useMemo(
    () =>
      localExampleActive
        ? buildScopedLocalWorkspaceProjection(activeLocalPersona, localSessionState)
        : null,
    [localExampleActive, activeLocalPersona, localSessionState]
  );

  const localCompleteOwnTask = useCallback(
    async (taskId: string): Promise<boolean> => {
      if (!localProjection || !localProjection.canCompleteTask(taskId)) {
        toast('Endast egen tilldelad uppgift kan klarmarkeras.', 'error');
        return false;
      }
      setLocalSessionState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((tk) =>
          tk.id === taskId ? { ...tk, status: 'Done', updatedAt: today } : tk
        ),
        changeCount: prev.changeCount + 1,
      }));
      toast('Uppgift klarmarkerad i lokal exempelarbetsyta.', 'success');
      return true;
    },
    [localProjection, today, toast]
  );

  const localSaveUnitKpiActual = useCallback(
    async (seriesId: string, nextValues: (number | null)[]): Promise<boolean> => {
      if (!localProjection || !localProjection.canWriteKpiSeries(seriesId)) {
        toast('Saknar skrivbehörighet för denna KPI-serie.', 'error');
        return false;
      }
      setLocalSessionState((prev) => ({
        ...prev,
        kpiSeries: prev.kpiSeries.map((ser) =>
          ser.id === seriesId ? { ...ser, values: [...nextValues] } : ser
        ),
        changeCount: prev.changeCount + 1,
      }));
      toast('KPI-utfall sparat i lokal exempelarbetsyta.', 'success');
      return true;
    },
    [localProjection, toast]
  );

  const localResolveBlocker = useCallback(
    async (blockerId: string) => {
      if (!localProjection || !localProjection.canResolveBlocker(blockerId)) {
        toast('Saknar behörighet att lösa hindret.', 'error');
        return;
      }
      setLocalSessionState((prev) => ({
        ...prev,
        blockers: prev.blockers.map((b) =>
          b.blocker.id === blockerId
            ? { ...b, blocker: { ...b.blocker, status: 'Resolved' } }
            : b
        ),
        changeCount: prev.changeCount + 1,
      }));
      toast('Hinder markerat som löst i lokal exempelarbetsyta.', 'success');
    },
    [localProjection, toast]
  );

  const localReopenBlocker = useCallback(
    async (blockerId: string) => {
      if (!localProjection || !localProjection.canResolveBlocker(blockerId)) return;
      setLocalSessionState((prev) => ({
        ...prev,
        blockers: prev.blockers.map((b) =>
          b.blocker.id === blockerId
            ? { ...b, blocker: { ...b.blocker, status: 'Open' } }
            : b
        ),
        changeCount: prev.changeCount + 1,
      }));
      toast('Hinder återöppnat i lokal exempelarbetsyta.', 'info');
    },
    [localProjection, toast]
  );

  const localUpdateCatchball = useCallback(
    async (
      id: string,
      status: CatchballThread['status'],
      entryType: 'Comment' | 'Counterproposal' | 'Alignment' | 'Changes requested',
      message: string,
      nextTarget?: number,
      nextResources?: string
    ) => {
      if (!localProjection || !localProjection.canActOnCatchball(id)) {
        toast('Saknar behörighet att uppdatera förslaget.', 'error');
        return;
      }
      setLocalSessionState((prev) => ({
        ...prev,
        catchballs: prev.catchballs.map((item) => {
          if (item.thread.id !== id) return item;
          const nextProposal = {
            ...item.thread.proposal,
            ...(nextTarget !== undefined ? { target: nextTarget } : {}),
            ...(nextResources !== undefined ? { resources: nextResources } : {}),
          };
          return {
            ...item,
            thread: {
              ...item.thread,
              status,
              proposal: nextProposal,
              messages: [
                ...item.thread.messages,
                {
                  id: `MSG_${Date.now().toString(36)}`,
                  by: activeLocalPersona.displayName,
                  at: today,
                  kind: entryType,
                  target: nextProposal.target,
                  resources: nextProposal.resources,
                  text: message,
                },
              ],
            },
          };
        }),
        changeCount: prev.changeCount + 1,
      }));
      toast('Catchball-svar sparat i lokal exempelarbetsyta.', 'success');
    },
    [localProjection, activeLocalPersona.displayName, today, toast]
  );

  const localSetReportingMonth = useCallback((monthIndex: number) => {
    const clamped = Math.max(0, Math.min(11, Math.trunc(monthIndex)));
    setLocalSessionState((prev) => ({
      ...prev,
      reportingMonth: clamped,
    }));
  }, []);

  const localSaveHierarchyGoal = useCallback(
    async (input: Parameters<NonNullable<WorkspaceContextValue['saveLocalHierarchyGoal']>>[0]) => {
      let res = applyLocalSaveGoal(localSessionState, activeLocalPersona, input);
      if (!res.ok && res.conflict?.kind === 'pending_catchball_approval') {
        const ok = await showModal({
          type: 'confirm',
          title: 'Konkurrerande Catchball-förslag',
          message: `Det finns redan ett väntande Catchball-godkännande (mål ${res.conflict.existingTarget ?? '—'}). Vill du uttryckligen ersätta det med ditt nya ändringsutkast (mål ${res.conflict.proposedTarget ?? '—'})? Ändringarna blandas aldrig automatiskt.`,
        });
        if (!ok) {
          return { ok: false, error: res.error };
        }
        res = applyLocalSaveGoal(localSessionState, activeLocalPersona, input, {
          reconcile: 'supersede_catchball_approval',
        });
      }
      if (!res.ok) {
        toast(res.error, 'error');
        return { ok: false, error: res.error };
      }
      setLocalSessionState(res.next);
      toast(
        res.pendingApproval
          ? `Ändringsutkast (rev ${res.pendingRevision}) sparat för godkännande. Tidigare godkänt mål fortsätter gälla.`
          : 'Mål sparat i lokal exempelarbetsyta.',
        res.pendingApproval ? 'info' : 'success'
      );
      return {
        ok: true,
        id: res.id,
        pendingApproval: res.pendingApproval,
        pendingRevision: res.pendingRevision,
      };
    },
    [localSessionState, activeLocalPersona, setLocalSessionState, showModal, toast]
  );

  const localSaveInitiative = useCallback(
    async (input: Parameters<NonNullable<WorkspaceContextValue['saveLocalInitiative']>>[0]) => {
      const res = applyLocalSaveInitiative(localSessionState, activeLocalPersona, input);
      if (!res.ok) {
        toast(res.error, 'error');
        return { ok: false, error: res.error };
      }
      setLocalSessionState(res.next);
      toast('Initiativ sparat i lokal exempelarbetsyta.', 'success');
      return { ok: true, id: res.id };
    },
    [localSessionState, activeLocalPersona, toast]
  );

  const localCreateUnitKpi = useCallback(
    async (input: Parameters<NonNullable<WorkspaceContextValue['createLocalUnitKpi']>>[0]) => {
      const res = applyLocalCreateUnitKpi(localSessionState, activeLocalPersona, input);
      if (!res.ok) {
        toast(res.error, 'error');
        return null;
      }
      setLocalSessionState(res.next);
      toast('Ny enhetsbunden KPI skapad i lokal exempelarbetsyta.', 'success');
      return res.seriesId;
    },
    [localSessionState, activeLocalPersona, toast]
  );

  const localBindGoalKpi = useCallback(
    async (goalId: string, seriesId: string): Promise<boolean> => {
      const goal = localSessionState.goals.find((g) => g.id === goalId);
      if (!goal) return false;
      const res = applyLocalSaveGoal(localSessionState, activeLocalPersona, {
        id: goal.id,
        unitId: goal.unitId,
        title: goal.title,
        horizon: goal.horizon || 'annual',
        year: goal.year,
        endYear: goal.endYear,
        parentGoalId: goal.parentGoalId,
        alignedStrategyGoalId: goal.alignedStrategyGoalId,
        baseline: goal.baseline,
        target: goal.target,
        unit: goal.unit,
        ownerName: goal.ownerName,
        kpiSeriesId: seriesId || undefined,
      });
      if (!res.ok) {
        toast(res.error, 'error');
        return false;
      }
      setLocalSessionState(res.next);
      toast('KPI-koppling uppdaterad i lokal exempelarbetsyta.', 'success');
      return true;
    },
    [localSessionState, activeLocalPersona, toast]
  );

  const localUpdateKpiMonth = useCallback(
    async (kpiId: string, monthIndex: number, actual: number | null, target: number | null) => {
      const res = applyLocalUpdateKpiMonth(
        localSessionState,
        activeLocalPersona,
        kpiId,
        monthIndex,
        actual,
        target
      );
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      setLocalSessionState(res.next);
      toast('KPI-utfall sparat i lokal exempelarbetsyta.', 'success');
    },
    [localSessionState, activeLocalPersona, toast]
  );

  const localSetMatrixRelation = useCallback(
    async (from: string, to: string, strength: 0 | 0.5 | 1 | 2, note?: string) => {
      if (activeLocalPersona.safeqmsRole === 'Basic user' || activeLocalPersona.safeqmsRole === 'Auditor') {
        toast('Saknar behörighet att ändra matrisrelationer.', 'error');
        return;
      }
      setLocalSessionState((prev) => {
        const existing = prev.relations.find((r) => r.from === from && r.to === to);
        const nextRelations = upsertMatrixRelation(prev.relations, {
          id: existing?.id || `REL_${from}_${to}`,
          workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
          ownerUid: activeLocalPersona.uid,
          memberUids: [activeLocalPersona.uid],
          from,
          to,
          strength,
          note: note !== undefined ? note : existing?.note,
        });
        return { ...prev, relations: nextRelations, changeCount: prev.changeCount + 1 };
      });
      toast('Relationsstyrka uppdaterad i lokal exempelarbetsyta.', 'success');
    },
    [activeLocalPersona, toast]
  );

  const localSetKpiOwner = useCallback(
    async (kpiId: string, ownerName: string, strength: 0 | 1 | 2, note?: string) => {
      if (activeLocalPersona.safeqmsRole === 'Basic user' || activeLocalPersona.safeqmsRole === 'Auditor') {
        toast('Saknar behörighet att ändra KPI-ägarskap.', 'error');
        return;
      }
      setLocalSessionState((prev) => {
        const existing = prev.kpiOwners.find((o) => o.kpi === kpiId && o.owner === ownerName);
        const nextOwners = upsertKpiOwnerLink(prev.kpiOwners, {
          id: existing?.id || `KO_${kpiId}_${ownerName.replace(/\W+/g, '_')}`,
          workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
          ownerUid: activeLocalPersona.uid,
          memberUids: [activeLocalPersona.uid],
          kpi: kpiId,
          owner: ownerName,
          strength,
          note: note !== undefined ? note : existing?.note,
        });
        return { ...prev, kpiOwners: nextOwners, changeCount: prev.changeCount + 1 };
      });
      toast('KPI-ägarskap uppdaterat i lokal exempelarbetsyta.', 'success');
    },
    [activeLocalPersona, toast]
  );

  const localCounterCatchballWithValues = useCallback(
    async (
      id: string,
      input: { target: number; resources: string; reason: string; expectedRevision?: number }
    ) => {
      const nextStatus: CatchballThread['status'] =
        activeLocalPersona.safeqmsRole === 'Department director'
          ? 'Awaiting director'
          : 'Awaiting department';
      const res = applyLocalCatchballUpdate(localSessionState, activeLocalPersona, id, {
        status: nextStatus,
        kind: 'Counterproposal',
        text: input.reason || 'Motförslag skickat',
        target: input.target,
        resources: input.resources,
        expectedRevision: input.expectedRevision,
      });
      if (!res.ok) {
        toast(res.error, 'error');
        return { ok: false, error: res.error };
      }
      setLocalSessionState(res.next);
      toast('Motförslag sparat i lokal exempelarbetsyta.', 'success');
      return { ok: true };
    },
    [localSessionState, activeLocalPersona, toast]
  );

  const localDecideApprovalWithRevision = useCallback(
    async (
      approvalId: string,
      decision: 'Approved' | 'Changes requested',
      expectedRevision?: number,
      comment?: string
    ) => {
      const res = applyLocalDecideApproval(
        localSessionState,
        activeLocalPersona,
        approvalId,
        decision,
        expectedRevision,
        comment
      );
      if (!res.ok) {
        toast(res.error, 'error');
        return { ok: false, error: res.error };
      }
      setLocalSessionState(res.next);
      toast(
        decision === 'Approved'
          ? 'Målet formellt godkänt i lokal exempelarbetsyta.'
          : 'Ändring begärd i lokal exempelarbetsyta.',
        'success'
      );
      return { ok: true };
    },
    [localSessionState, activeLocalPersona, toast]
  );

  const localAlignKpiFutureTargets = useCallback(
    async (
      input: Parameters<NonNullable<WorkspaceContextValue['alignLocalKpiFutureTargets']>>[0]
    ) => {
      const res = applyLocalAlignKpiFutureTargets(localSessionState, activeLocalPersona, input);
      if (!res.ok) {
        toast(res.error, 'error');
        return { ok: false, error: res.error };
      }
      setLocalSessionState(res.next);
      toast(
        res.updatedMonthIndices.length > 0
          ? `Uppdaterade ${res.updatedMonthIndices.length} framtida periodmål i KPI-planen. Historiska värden och utfall bevarades.`
          : 'Inga framtida periodmål behövde ändras.',
        'success'
      );
      return {
        ok: true,
        updatedMonthIndices: res.updatedMonthIndices,
        skippedHistoricalMonthIndices: res.skippedHistoricalMonthIndices,
      };
    },
    [localSessionState, activeLocalPersona, toast]
  );

  const localNoopAsync = useCallback(async () => {}, []);
  const localNoopNullAsync = useCallback(async () => null, []);
  const localNoopFalseAsync = useCallback(async () => false, []);

  const localWorkspaceValue: WorkspaceContextValue | null = useMemo(() => {
    if (!localExampleActive || !localProjection) return null;
    const role = activeLocalPersona.safeqmsRole;
    const hierarchyData: InjectedHierarchyData = {
      enabled: true,
      source: 'workspace-id-model',
      projectId: LOCAL_HIERARCHY_PROJECT_ID,
      workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      memberUid: activeLocalPersona.uid,
      memberDisplayName: activeLocalPersona.displayName,
      assignedUnitIds: activeLocalPersona.assignedUnitIds,
      contextAncestorUnitIds: localProjection.contextAncestorUnitIds,
      units: LOCAL_ORG_UNITS,
      directGoals: localProjection.directGoals,
      parentContextGoals: localProjection.parentContextGoals,
      allGoals: localProjection.allGoals,
      tasks: localProjection.tasks,
      pulseCards: localProjection.pulseCards,
      kpiDefinitions: localProjection.kpiDefinitions,
      kpiSeries: localProjection.kpiSeries,
      catchballs: localProjection.hierarchyCatchballs,
      blockers: localProjection.hierarchyBlockers,
      completeOwnTask: localCompleteOwnTask,
      saveUnitKpiActual: localSaveUnitKpiActual,
      reload: localNoopAsync,
    };

    const syntheticUser = (user ||
      ({
        uid: activeLocalPersona.uid,
        displayName: activeLocalPersona.displayName,
        email: `${activeLocalPersona.uid}@local.safeqms`,
        emailVerified: true,
      } as User)) as User;

    return {
      hierarchyData,
      isLocalExampleWorkspace: true,
      localExampleScenario: localSessionState.scenario,
      switchLocalExampleScenario,
      localExampleChangeCount: localSessionState.changeCount,
      localExamplePersonas: LOCAL_HIERARCHY_PERSONAS,
      activeLocalPersonaUid: activeLocalPersona.uid,
      openLocalExampleWorkspace,
      exitLocalExampleWorkspace,
      resetLocalExampleWorkspace,
      selectLocalExamplePersona,
      reportingMonth: localSessionState.reportingMonth,
      setReportingMonth: localSetReportingMonth,
      matrixPlanningWriteEnabled: role !== 'Basic user' && role !== 'Auditor',
      kpiCorrectionHistory: localSessionState.kpiCorrectionHistory,
      localNotificationIntents: localSessionState.notificationIntents,
      bindLocalGoalKpi: localBindGoalKpi,
      createLocalUnitKpi: localCreateUnitKpi,
      alignLocalKpiFutureTargets: localAlignKpiFutureTargets,
      saveLocalHierarchyGoal: localSaveHierarchyGoal,
      saveLocalInitiative: localSaveInitiative,
      counterCatchballWithValues: localCounterCatchballWithValues,
      decideApprovalWithRevision: localDecideApprovalWithRevision,
      authReady: true,
      user: syntheticUser,
      userProfile: {
        uid: activeLocalPersona.uid,
        email: `${activeLocalPersona.uid}@local.safeqms`,
        displayName: activeLocalPersona.displayName,
        defaultWorkspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
      },
      loadingWorkspace: false,
      firestoreError: null,
      clearFirestoreError: () => setFirestoreError(null),
      signInWithGoogle,
      signOutUser: async () => {
        if (user) {
          await signOutUser();
        }
        exitLocalExampleWorkspace();
      },
      workspaces: combinedWorkspaces,
      activeWorkspace: {
        ...LOCAL_HIERARCHY_WORKSPACE_DOC,
        year: localSessionState.reportingYear,
      },
      enabledModules: LOCAL_HIERARCHY_ENABLED_MODULES,
      packageTier: 'enterprise',
      isModuleEnabled: () => true,
      updateWorkspaceModules: localNoopAsync,
      applyPackageTier: localNoopAsync,
      switchWorkspace,
      createWorkspace: localNoopAsync,
      createBlankWorkspace: localNoopNullAsync,
      createWorkspaceFromWizard: localNoopNullAsync,
      seedOrResetWorkspace: async () => {
        resetLocalExampleWorkspace();
      },
      retryWorkspaceSetup: localNoopAsync,
      theme,
      toggleTheme,
      uiMode,
      setUiMode,
      quickCreateOpen,
      openQuickCreate,
      closeQuickCreate,
      route: navState.route,
      routeId: navState.routeId,
      routeGroup: ROUTE_GROUP_MAP[navState.route] || 'overview',
      navigate: (nextRoute, nextId) => {
        if (nextRoute === 'daily' && nextId && nextId !== 'new' && navState.route === 'myfocus') {
          return;
        }
        navigate(nextRoute, nextId);
      },
      scope: 'Organization',
      year: localSessionState.reportingYear,
      setScope: localNoopAsync,
      setYear: localNoopAsync,
      actualRole: role,
      activeRole: role,
      isActualAdmin: false,
      setPreviewRole: () => {},
      myFocusOwner: activeLocalPersona.displayName,
      setMyFocusOwner: () => {},
      members: localProjection.legacyMembers,
      plans: localProjection.legacyPlans,
      goals: localProjection.legacyGoals,
      kpis: localProjection.legacyKpis,
      initiatives: localProjection.legacyInitiatives,
      projects: localProjection.legacyProjects,
      tasks: localProjection.legacyTasks,
      relations: localProjection.legacyRelations,
      kpiOwners: localProjection.legacyKpiOwners,
      pulseCards: localProjection.legacyPulseCards,
      safetyCross: [],
      blockers: localProjection.legacyBlockers,
      reviews: localProjection.legacyReviews,
      catchballs: localProjection.legacyCatchballs,
      approvals: localProjection.legacyApprovals,
      activities: localProjection.legacyActivities,
      isoStandards: ISO_EXAMPLE_CATALOG,
      isoCatalogSource: 'SafeQMS Synthetic ISO Catalog (local)',
      domainSnapshot: {
        scope: 'Organization',
        year: localSessionState.reportingYear,
        activeRole: role,
        goals: localProjection.legacyGoals,
        kpis: localProjection.legacyKpis,
        initiatives: localProjection.legacyInitiatives,
        projects: localProjection.legacyProjects,
        tasks: localProjection.legacyTasks,
        relations: localProjection.legacyRelations,
        kpiOwners: localProjection.legacyKpiOwners,
        blockers: localProjection.legacyBlockers,
        reviews: localProjection.legacyReviews,
        catchballs: localProjection.legacyCatchballs,
        approvals: localProjection.legacyApprovals,
        isoStandards: ISO_EXAMPLE_CATALOG,
        isoCatalogSource: 'SafeQMS Synthetic ISO Catalog (local)',
        activities: localProjection.legacyActivities,
      },
      dailyTier,
      setDailyTier,
      safetyMonth,
      setSafetyMonth,
      toasts,
      toast,
      modal,
      showModal,
      closeModal,
      saveGoal: async (id, data) => {
        const gUnitId = data.level?.startsWith('Site: Falkenberg')
          ? 'site_falkenberg'
          : data.level?.startsWith('Site: Uppsala')
            ? 'site_uppsala'
            : data.level === 'Organization'
              ? 'org_koncern'
              : activeLocalPersona.assignedUnitIds[0] || 'org_koncern';
        const res = await localSaveHierarchyGoal({
          id,
          unitId: gUnitId,
          title: data.title || 'Nytt mål',
          horizon: (data.horizon as GoalHorizon) || 'annual',
          year: data.year || localSessionState.reportingYear,
          endYear: data.endYear,
          parentGoalId: data.parent || undefined,
          alignedStrategyGoalId: data.alignedStrategyGoalId,
          baseline: data.baseline,
          target: data.target,
          unit: data.unit,
          ownerName: data.owner,
          kpiSeriesId: data.kpi || undefined,
          planWhat: data.planWhat,
          resources: data.resources,
          planDue: data.planDue,
          evaluation: data.evaluation,
        });
        return res.ok ? res.id || null : null;
      },
      submitGoal: async (id) => {
        const res = applyLocalSubmitApproval(localSessionState, activeLocalPersona, id);
        if (!res.ok) {
          toast(res.error, 'error');
          return;
        }
        setLocalSessionState(res.next);
        toast('Målet har skickats för godkännande i lokal exempelarbetsyta.', 'success');
      },
      decideApproval: async (approvalId, status) => {
        await localDecideApprovalWithRevision(approvalId, status);
      },
      revisePlan: localNoopAsync,
      recordKpiActual: async (kpiId) => {
        const ser = localSessionState.kpiSeries.find((s) => s.id === kpiId);
        if (!ser) return;
        const currVal = ser.values[localSessionState.reportingMonth];
        const raw = await showModal({
          type: 'prompt',
          title: 'Rapportera KPI-utfall',
          message: `Ange utfall för vald månad (${ser.year})`,
          defaultValue: currVal !== null && currVal !== undefined ? String(currVal) : '',
          isNumber: true,
          required: true,
        });
        if (raw === null || raw === undefined || raw === '') return;
        const num = Number(String(raw).replace(',', '.'));
        if (!Number.isFinite(num)) {
          toast('Ange ett giltigt tal.', 'error');
          return;
        }
        await localUpdateKpiMonth(kpiId, localSessionState.reportingMonth, num, ser.targets[localSessionState.reportingMonth] ?? null);
      },
      updateKpiMonth: localUpdateKpiMonth,
      createKpi: async (input) =>
        localCreateUnitKpi({
          unitId: activeLocalPersona.assignedUnitIds[0] || 'org_koncern',
          name: input.name,
          unit: input.unit,
          direction: input.direction,
          tolerance: input.tolerance,
          monthlyTarget: input.monthlyTarget,
          initialActual: input.initialActual,
        }),
      commitCsvImport: localNoopFalseAsync,
      cycleMatrixRelation: async (from, to) => {
        const curr = localSessionState.relations.find((r) => r.from === from && r.to === to)?.strength || 0;
        const next: 0 | 0.5 | 1 | 2 = curr === 0 ? 0.5 : curr === 0.5 ? 1 : curr === 1 ? 2 : 0;
        await localSetMatrixRelation(from, to, next);
      },
      setMatrixRelationStrength: localSetMatrixRelation,
      editMatrixNote: async (from, to) => {
        const existing = localSessionState.relations.find((r) => r.from === from && r.to === to);
        const note = await showModal({
          type: 'prompt',
          title: 'Motivering för koppling',
          message: `Beskriv sambandet mellan ${from} och ${to}.`,
          defaultValue: existing?.note || '',
        });
        if (note === null || note === undefined) return;
        await localSetMatrixRelation(from, to, ((existing?.strength || 1) as 0 | 0.5 | 1 | 2), String(note));
      },
      cycleKpiOwner: async (kpiId, ownerName) => {
        const curr = localSessionState.kpiOwners.find((o) => o.kpi === kpiId && o.owner === ownerName)?.strength || 0;
        const next: 0 | 1 | 2 = curr === 0 ? 2 : curr === 2 ? 1 : 0;
        await localSetKpiOwner(kpiId, ownerName, next);
      },
      setKpiOwnerStrength: localSetKpiOwner,
      editKpiOwnerNote: async (kpiId, ownerName) => {
        const existing = localSessionState.kpiOwners.find((o) => o.kpi === kpiId && o.owner === ownerName);
        const note = await showModal({
          type: 'prompt',
          title: 'Anteckning om KPI-ägarskap',
          message: `${ownerName} · ${kpiId}`,
          defaultValue: existing?.note || '',
        });
        if (note === null || note === undefined) return;
        await localSetKpiOwner(kpiId, ownerName, ((existing?.strength || 1) as 0 | 1 | 2), String(note));
      },
      createInitiative: async (data) => {
        const goal = localSessionState.goals.find((g) => g.id === data.goal);
        const res = await localSaveInitiative({
          title: data.title,
          goalId: data.goal,
          unitId: goal?.unitId || activeLocalPersona.assignedUnitIds[0] || 'org_koncern',
          owner: data.owner,
          status: data.status,
          progress: data.progress,
          description: data.description,
        });
        return res.ok ? res.id || null : null;
      },
      updateInitiativeFocus: async (id, patch) => {
        setLocalSessionState((prev) => ({
          ...prev,
          initiatives: prev.initiatives.map((item) =>
            item.initiative.id === id
              ? { ...item, initiative: { ...item.initiative, ...patch } }
              : item
          ),
          changeCount: prev.changeCount + 1,
        }));
        toast('Initiativ uppdaterat i lokal exempelarbetsyta.', 'success');
      },
      createProjectA3: async (input) => {
        const id = `PRJ_LOC_${Date.now().toString(36).toUpperCase()}`;
        const init = localSessionState.initiatives.find((x) => x.initiative.id === input.initiative);
        const unitId = init?.unitId || activeLocalPersona.assignedUnitIds[0] || 'org_koncern';
        setLocalSessionState((prev) => ({
          ...prev,
          projects: [
            ...prev.projects,
            {
              unitId,
              project: {
                id,
                workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
                ownerUid: activeLocalPersona.uid,
                memberUids: [activeLocalPersona.uid],
                title: input.title,
                initiative: input.initiative,
                owner: input.owner,
                status: 'Planned',
                progress: 0,
                escalationTier: input.escalationTier || '5-Why',
                problem: input.problem || '',
                current: input.current || '',
                target: input.target || '',
                root: input.root || '',
                fiveWhys: input.fiveWhys || [],
                counter: input.counter || '',
                learning: input.learning || '',
              },
            },
          ],
          changeCount: prev.changeCount + 1,
        }));
        toast('Projekt-A3 skapad i lokal exempelarbetsyta.', 'success');
        return id;
      },
      saveProjectA3: async (id, patch) => {
        setLocalSessionState((prev) => ({
          ...prev,
          projects: prev.projects.map((item) =>
            item.project.id === id ? { ...item, project: { ...item.project, ...patch } } : item
          ),
          changeCount: prev.changeCount + 1,
        }));
        toast('Projekt-A3 sparad i lokal exempelarbetsyta.', 'success');
      },
      addProjectTask: async (projectId, title, owner, due) => {
        if (!title?.trim()) return;
        const proj = localSessionState.projects.find((p) => p.project.id === projectId);
        const unitId = proj?.unitId || activeLocalPersona.assignedUnitIds[0] || 'dept_uppsala_prod';
        setLocalSessionState((prev) => ({
          ...prev,
          tasks: [
            ...prev.tasks,
            {
              id: `T_LOC_${Date.now().toString(36).toUpperCase()}`,
              unitId,
              assigneeUid: owner || activeLocalPersona.uid,
              title: title.trim(),
              status: 'Open',
              due: due || today,
              updatedAt: today,
            },
          ],
          changeCount: prev.changeCount + 1,
        }));
        toast('Uppgift tillagd i lokal exempelarbetsyta.', 'success');
      },
      toggleTaskStatus: async (taskId) => localCompleteOwnTask(taskId),
      createPulseCard: localNoopAsync,
      savePulseCardDetails: localNoopAsync,
      movePulseCardStatus: localNoopAsync,
      togglePulseCardDone: localNoopAsync,
      escalatePulseCard: localNoopAsync,
      delegatePulseCard: localNoopAsync,
      addPulseCardComment: localNoopAsync,
      toggleSafetyDay: localNoopAsync,
      escalateBlocker: async (targetType, targetId) => {
        const id = `BLK_LOC_${Date.now().toString(36).toUpperCase()}`;
        const goal = targetType === 'goal' ? localSessionState.goals.find((g) => g.id === targetId) : undefined;
        const ser = targetType === 'kpi' ? localSessionState.kpiSeries.find((s) => s.id === targetId) : undefined;
        const unitId = goal?.unitId || ser?.unitId || activeLocalPersona.assignedUnitIds[0] || 'org_koncern';
        setLocalSessionState((prev) => ({
          ...prev,
          blockers: [
            ...prev.blockers,
            {
              unitId,
              blocker: {
                id,
                workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
                ownerUid: activeLocalPersona.uid,
                memberUids: [activeLocalPersona.uid],
                targetType,
                targetId,
                scope: 'Department: Production',
                category: targetType === 'kpi' ? 'Off-track KPI' : 'Technical',
                severity: 'High',
                status: 'Open',
                owner: activeLocalPersona.displayName,
                summary: `Eskalerad avvikelse för ${targetId}`,
                neededAction: 'Analysera grundorsak och besluta åtgärd i PDCA-genomgång.',
                createdAt: today,
              },
            },
          ],
          changeCount: prev.changeCount + 1,
        }));
        toast('Hinder eskalerat till PDCA i lokal exempelarbetsyta.', 'success');
      },
      resolveBlocker: localResolveBlocker,
      reopenBlocker: localReopenBlocker,
      convertToPdcaDecision: async (blockerId, targetType, targetId, fixedReviewId) => {
        if (role === 'Basic user' || role === 'Auditor') {
          toast('Endast ledning eller avdelningschef kan skapa PDCA-beslut.', 'error');
          return null;
        }
        const b = blockerId ? localSessionState.blockers.find((x) => x.blocker.id === blockerId)?.blocker : undefined;
        const info = blockerTargetInfo(targetType, targetId, {
          goals: localProjection.legacyGoals,
          kpis: localProjection.legacyKpis,
          initiatives: localProjection.legacyInitiatives,
          projects: localProjection.legacyProjects,
        });
        const defaultDue = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
        const defaultText = b
          ? b.neededAction
          : `Hantera avvikelse för ${info.title} och verifiera effekt`;
        const scopedMatch = fixedReviewId
          ? localSessionState.reviews.find((r) => r.id === fixedReviewId)
          : localSessionState.reviews.find((r) => r.scope === info.scope) || localSessionState.reviews[0];
        const reviewsList = (fixedReviewId
          ? localSessionState.reviews.filter((r) => r.id === fixedReviewId)
          : [...localSessionState.reviews].reverse()
        ).map((r) => ({
          id: r.id,
          label: `${r.title} (${r.scope})`,
        }));
        const modalRes = await showModal({
          type: 'pdcaDecision',
          title: 'Omvandla till PDCA-beslut',
          message: 'Skapa ett spårbart åtgärdsbeslut kopplat till detta hinder eller denna KPI-avvikelse.',
          itemLabel: b ? `${info.title} — ${b.summary}` : info.title,
          reviewsList,
          defaultReviewId: scopedMatch?.id || '__new__',
          defaultValue: defaultText,
          defaultOwner: b?.owner || info.owner,
          defaultDue,
        });
        if (!modalRes) return null;
        const res = applyLocalConvertToPdcaDecision(localSessionState, activeLocalPersona, {
          blockerId: blockerId || undefined,
          targetType,
          targetId,
          reviewId: modalRes.reviewId,
          text: String(modalRes.text || ''),
          owner: String(modalRes.owner || activeLocalPersona.displayName),
          due: String(modalRes.due || defaultDue),
        });
        if (!res.ok) {
          toast(res.error, 'error');
          return null;
        }
        setLocalSessionState(res.next);
        toast('PDCA-beslut skapat i lokal exempelarbetsyta.', 'success');
        return res.reviewId;
      },
      createReview: async (input) => {
        const res = applyLocalCreateReview(localSessionState, activeLocalPersona, input);
        if (!res.ok) {
          toast(res.error, 'error');
          return null;
        }
        setLocalSessionState(res.next);
        toast('PDCA-genomgång skapad i lokal exempelarbetsyta.', 'success');
        return res.id;
      },
      toggleDecision: async (reviewId, idx) => {
        setLocalSessionState((prev) => ({
          ...prev,
          reviews: prev.reviews.map((r) =>
            r.id !== reviewId
              ? r
              : {
                  ...r,
                  decisions: r.decisions.map((d, i) =>
                    i === idx ? { ...d, status: d.status === 'Done' ? 'Open' : 'Done' } : d
                  ),
                }
          ),
          changeCount: prev.changeCount + 1,
        }));
      },
      addDecision: async (reviewId, decision) => {
        setLocalSessionState((prev) => ({
          ...prev,
          reviews: prev.reviews.map((r) =>
            r.id !== reviewId
              ? r
              : { ...r, decisions: [...r.decisions, { ...decision, status: 'Open' }] }
          ),
          changeCount: prev.changeCount + 1,
        }));
        toast('Beslut tillagt i PDCA-genomgång.', 'success');
      },
      prepareManagementReview: async () => {
        const tempSnap: DomainSnapshot = {
          scope: 'Organization',
          year: localSessionState.reportingYear,
          activeRole: role,
          goals: localProjection.legacyGoals,
          kpis: localProjection.legacyKpis,
          initiatives: localProjection.legacyInitiatives,
          projects: localProjection.legacyProjects,
          tasks: localProjection.legacyTasks,
          relations: localProjection.legacyRelations,
          kpiOwners: localProjection.legacyKpiOwners,
          blockers: localProjection.legacyBlockers,
          reviews: localProjection.legacyReviews,
          catchballs: localProjection.legacyCatchballs,
          approvals: localProjection.legacyApprovals,
          isoStandards: ISO_EXAMPLE_CATALOG,
          isoCatalogSource: 'SafeQMS Synthetic ISO Catalog (local)',
          activities: localProjection.legacyActivities,
        };
        const m = managementSummary(tempSnap);
        const res = applyLocalPrepareManagementReview(localSessionState, activeLocalPersona, {
          scope: 'Organization',
          onTrackCount: m.on.length,
          atRiskCount: m.risk.length,
          offTrackCount: m.off.length,
          notMeasuredCount: m.notMeasured.length,
          openBlockers: m.blockers,
          incompleteGoalTitles: m.gaps.map((g) => g.title),
          openDecisionCount: m.open.length,
        });
        if (!res.ok) {
          toast(res.error, 'error');
          return null;
        }
        setLocalSessionState(res.next);
        toast('Utkast till ledningens genomgång skapat i lokal exempelarbetsyta.', 'success');
        return res.id;
      },
      createCatchball: async (input) => {
        if (role === 'Basic user' || role === 'Auditor') return null;
        const goal = localSessionState.goals.find((g) => g.id === input.goalId);
        if (!goal) {
          toast('Valt mål hittades inte.', 'error');
          return null;
        }
        const cbId = `CB_LOC_${Date.now().toString(36).toUpperCase()}`;
        const isLeader = role === 'General director' || role === 'QMS auditor';
        const status: CatchballThread['status'] = isLeader ? 'Awaiting department' : 'Awaiting director';
        const turn = isLeader ? 'Department director' : 'General director';
        setLocalSessionState((prev) => ({
          ...prev,
          catchballs: [
            ...prev.catchballs,
            {
              unitId: goal.unitId,
              promptLabel: `${goal.title} · Förslag ${input.target} ${goal.unit || ''}`,
              thread: {
                id: cbId,
                workspaceId: LOCAL_HIERARCHY_WORKSPACE_ID,
                ownerUid: activeLocalPersona.uid,
                memberUids: [activeLocalPersona.uid, 'uid_ceo', 'uid_upp_dir'],
                goal: goal.id,
                origin: role,
                recipientScope: input.recipientScope || 'Department: Production',
                recipientRole: turn,
                status,
                revision: 1,
                turn,
                proposal: {
                  target: input.target,
                  resources: input.resources,
                  due: input.due,
                  reason: input.reason,
                },
                messages: [
                  {
                    id: `MSG_${Date.now().toString(36)}`,
                    by: role,
                    at: today,
                    kind: 'Proposal',
                    target: input.target,
                    resources: input.resources,
                    text: input.reason || `Förslag på målvärde ${input.target}`,
                  },
                ],
              },
            },
          ],
          notificationIntents: [
            {
              id: `NTF_${Date.now().toString(36)}`,
              at: new Date().toISOString(),
              channel: 'local-only',
              recipient: turn,
              summary: `Ny Catchball ${cbId} för ${goal.id}`,
            },
            ...prev.notificationIntents,
          ],
          changeCount: prev.changeCount + 1,
        }));
        toast('Catchball-förslag skapat i lokal exempelarbetsyta.', 'success');
        return cbId;
      },
      commentCatchball: async (id, message) => {
        const current = localSessionState.catchballs.find((c) => c.thread.id === id);
        if (!current) return;
        await localUpdateCatchball(id, current.thread.status, 'Comment', message);
      },
      sendCatchball: async (id) => {
        const current = localSessionState.catchballs.find((c) => c.thread.id === id);
        if (!current) return;
        const nextStatus: CatchballThread['status'] =
          role === 'Department director' ? 'Awaiting director' : 'Awaiting department';
        await localUpdateCatchball(id, nextStatus, 'Comment', 'Förslag skickat för återkoppling.');
      },
      counterCatchball: async (id) => {
        const current = localSessionState.catchballs.find((c) => c.thread.id === id);
        if (!current) return;
        const res = await showModal({
          type: 'counter',
          title: 'Lämna motförslag',
          message: 'Föreslå justerat målvärde och resurser (sparas endast i lokal exempelarbetsyta).',
          counterTarget: current.thread.proposal.target,
          counterResources: current.thread.proposal.resources,
        });
        if (!res) return;
        await localCounterCatchballWithValues(id, {
          target: Number(res.target),
          resources: res.resources || current.thread.proposal.resources,
          reason: res.reason || 'Motförslag skickat',
          expectedRevision: current.thread.revision,
        });
      },
      alignCatchball: async (id) => {
        await localUpdateCatchball(id, 'Aligned', 'Alignment', 'Enades om föreslaget målvärde.');
      },
      requestChangesCatchball: async (id) => {
        const reason = await showModal({
          type: 'prompt',
          title: 'Begär ändringar',
          message: 'Beskriv vad som behöver justeras innan ni kan enas.',
          required: true,
        });
        if (!reason) return;
        await localUpdateCatchball(id, 'Changes requested', 'Changes requested', String(reason));
      },
      submitCatchballForApproval: async (id) => {
        const cb = localSessionState.catchballs.find((c) => c.thread.id === id);
        if (!cb) return;
        let res = applyLocalSubmitApproval(localSessionState, activeLocalPersona, cb.thread.goal, id);
        if (!res.ok && res.conflict?.kind === 'pending_draft') {
          const ok = await showModal({
            type: 'confirm',
            title: 'Konkurrerande ändringsutkast',
            message: `Det finns ett konkurrerande utkast (rev ${res.conflict.existingRevision ?? '—'}, mål ${res.conflict.existingTarget ?? '—'}). Vill du uttryckligen ersätta utkastet med Catchball-förslaget (mål ${res.conflict.proposedTarget ?? '—'}) och skicka det till formellt godkännande?`,
          });
          if (!ok) return;
          res = applyLocalSubmitApproval(localSessionState, activeLocalPersona, cb.thread.goal, id, {
            reconcile: 'supersede_pending_draft',
          });
        }
        if (!res.ok) {
          toast(res.error, 'error');
          return;
        }
        setLocalSessionState(res.next);
        toast('Skickat till formellt godkännande (förhandlingsmål ändras ej automatiskt).', 'success');
      },
      decideCatchballApproval: async (approvalId, decision) => {
        await localDecideApprovalWithRevision(approvalId, decision);
      },
      markActivityRead: localNoopAsync,
      importIsoCatalog: localNoopAsync,
      restoreDemoIso: localNoopAsync,
      addTeamMember: localNoopAsync,
      updateTeamMember: localNoopAsync,
      removeTeamMember: localNoopAsync,
    };
  }, [
    localExampleActive,
    localProjection,
    activeLocalPersona,
    localSessionState,
    openLocalExampleWorkspace,
    exitLocalExampleWorkspace,
    resetLocalExampleWorkspace,
    switchLocalExampleScenario,
    selectLocalExamplePersona,
    localSetReportingMonth,
    localBindGoalKpi,
    localCreateUnitKpi,
    localSaveHierarchyGoal,
    localSaveInitiative,
    localUpdateKpiMonth,
    localSetMatrixRelation,
    localSetKpiOwner,
    localCounterCatchballWithValues,
    localDecideApprovalWithRevision,
    user,
    signInWithGoogle,
    signOutUser,
    combinedWorkspaces,
    switchWorkspace,
    theme,
    toggleTheme,
    uiMode,
    setUiMode,
    quickCreateOpen,
    openQuickCreate,
    closeQuickCreate,
    navState.route,
    navState.routeId,
    navigate,
    dailyTier,
    safetyMonth,
    toasts,
    toast,
    modal,
    showModal,
    closeModal,
    localCompleteOwnTask,
    localSaveUnitKpiActual,
    localResolveBlocker,
    localReopenBlocker,
    localUpdateCatchball,
    localNoopAsync,
    localNoopNullAsync,
    localNoopFalseAsync,
    today,
  ]);

  const value: WorkspaceContextValue = {
    isLocalExampleWorkspace: false,
    authReady,
    user,
    userProfile,
    loadingWorkspace,
    firestoreError,
    clearFirestoreError: () => setFirestoreError(null),
    signInWithGoogle,
    signOutUser,
    workspaces: combinedWorkspaces,
    activeWorkspace,
    enabledModules,
    packageTier,
    isModuleEnabled,
    updateWorkspaceModules,
    applyPackageTier,
    switchWorkspace,
    createWorkspace,
    createBlankWorkspace,
    createWorkspaceFromWizard,
    seedOrResetWorkspace,
    retryWorkspaceSetup,
    theme,
    toggleTheme,
    uiMode,
    setUiMode,
    quickCreateOpen,
    openQuickCreate,
    closeQuickCreate,
    route: navState.route,
    routeId: navState.routeId,
    routeGroup: ROUTE_GROUP_MAP[navState.route] || 'overview',
    navigate,
    scope,
    year,
    setScope,
    setYear,
    actualRole,
    activeRole,
    isActualAdmin,
    setPreviewRole,
    myFocusOwner,
    setMyFocusOwner,
    members,
    plans,
    goals,
    kpis: effectiveKpis,
    kpiAnnualSeries: kpiAnnualSeriesCapability,
    initiatives,
    projects,
    tasks,
    relations,
    kpiOwners,
    pulseCards,
    safetyCross,
    blockers,
    reviews,
    catchballs,
    approvals,
    activities,
    isoStandards,
    isoCatalogSource,
    domainSnapshot,
    dailyTier,
    setDailyTier,
    safetyMonth,
    setSafetyMonth,
    reportingMonth: sharedReportingMonth,
    setReportingMonth: setSharedReportingMonth,
    matrixPlanningWriteEnabled: false,
    toasts,
    toast,
    modal,
    showModal,
    closeModal,
    saveGoal,
    submitGoal,
    decideApproval,
    revisePlan,
    recordKpiActual,
    updateKpiMonth,
    createKpi,
    commitCsvImport,
    cycleMatrixRelation,
    setMatrixRelationStrength,
    editMatrixNote,
    cycleKpiOwner,
    setKpiOwnerStrength,
    editKpiOwnerNote,
    createInitiative,
    updateInitiativeFocus,
    createProjectA3,
    saveProjectA3,
    addProjectTask,
    toggleTaskStatus,
    createPulseCard,
    savePulseCardDetails,
    movePulseCardStatus,
    togglePulseCardDone,
    escalatePulseCard,
    delegatePulseCard,
    addPulseCardComment,
    toggleSafetyDay,
    escalateBlocker,
    resolveBlocker,
    reopenBlocker,
    convertToPdcaDecision,
    createReview,
    toggleDecision,
    addDecision,
    prepareManagementReview,
    createCatchball,
    commentCatchball,
    sendCatchball,
    counterCatchball,
    alignCatchball,
    requestChangesCatchball,
    submitCatchballForApproval,
    decideCatchballApproval,
    markActivityRead,
    importIsoCatalog,
    restoreDemoIso,
    addTeamMember,
    updateTeamMember,
    removeTeamMember,
  };

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
};
