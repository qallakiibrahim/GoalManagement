import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Award,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ClipboardCheck,
  ExternalLink,
  Layers,
  Plus,
  Rocket,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  ALL_SCOPES,
  AppRoute,
  EscalationTier,
  PulseCard,
  SqdcMatrix,
  WorkspaceModuleKey,
} from '../../types/safeqms';
import { isRouteEnabled } from '../../domain/moduleConfig';
import { useLanguage } from '../../context/LanguageContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useWalkthrough } from '../../context/WalkthroughContext';
import {
  cbCanAct,
  computeKpiStatus,
  goalPlanCheck,
  kpiById,
  leadershipRole,
  permittedParents,
  roleCan,
} from '../../domain/syncEngine';
import {
  buildAvailableYears,
  getDefaultPlanDueDate,
  resolveFourDigitYearOrCurrent,
  resolveKpiSeriesYearContext,
} from '../../domain/reportingPeriod';
import { buildReadOnlyMatrixChecks } from '../../domain/sharedHierarchyBridge';
import { Card, SectionHeader, StatusBadge } from '../ui/Badge';
import { WorkspaceStarterModal } from '../ui/WorkspaceStarterModal';
import { ApprovalSnapshotDiff } from '../ui/XMatrixEditorPanel';

export const ONBOARDING_STEP1_CONFIRMED_KEY = 'safeqms_onboarding_step1_confirmed_v1';

function loadStep1ConfirmedMap(): Record<string, boolean> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(ONBOARDING_STEP1_CONFIRMED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const clean: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof k === 'string' && v === true) clean[k] = true;
      }
      return clean;
    }
    return {};
  } catch {
    return {};
  }
}

function saveStep1ConfirmedMap(map: Record<string, boolean>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(ONBOARDING_STEP1_CONFIRMED_KEY, JSON.stringify(map));
  } catch {
    // ignore storage failures in restricted contexts
  }
}

type OnboardingPhaseId = 1 | 2 | 3 | 4;

interface OnboardingPhaseDef {
  id: OnboardingPhaseId;
  titleEn: string;
  titleSv: string;
  subtitleEn: string;
  subtitleSv: string;
}

const ONBOARDING_PHASES: OnboardingPhaseDef[] = [
  {
    id: 1,
    titleEn: 'Get Started',
    titleSv: 'Kom igång',
    subtitleEn: 'Workspace & first KPI',
    subtitleSv: 'Grundinställningar & första KPI',
  },
  {
    id: 2,
    titleEn: 'Set Goals',
    titleSv: 'Sätt mål',
    subtitleEn: 'Strategy, cascade & approval',
    subtitleSv: 'Strategi, nedbrytning & godkännande',
  },
  {
    id: 3,
    titleEn: 'Execute',
    titleSv: 'Genomför',
    subtitleEn: 'Initiatives, matrix & daily work',
    subtitleSv: 'Initiativ, matris & dagligt arbete',
  },
  {
    id: 4,
    titleEn: 'Follow Up',
    titleSv: 'Följ upp',
    subtitleEn: 'KPI actuals, PDCA & ISO review',
    subtitleSv: 'KPI-utfall, PDCA & ledningens genomgång',
  },
];

interface OnboardingStepDef {
  step: number;
  phase: OnboardingPhaseId;
  titleEn: string;
  titleSv: string;
  shortTitleEn: string;
  shortTitleSv: string;
  moduleKeys: WorkspaceModuleKey[];
  moduleNameEn: string;
  moduleNameSv: string;
  targetRoute: AppRoute;
  sopChapter: number;
  whyNowEn: string;
  whyNowSv: string;
  responsibleEn: string;
  responsibleSv: string;
  moduleInstructionEn: string;
  moduleInstructionSv: string;
}

const ONBOARDING_STEPS: OnboardingStepDef[] = [
  {
    step: 1,
    phase: 1,
    titleEn: 'Confirm Workspace, Scope & Team',
    titleSv: 'Bekräfta arbetsyta, scope & team',
    shortTitleEn: 'Workspace & Team',
    shortTitleSv: 'Arbetsyta & Team',
    moduleKeys: ['core'],
    moduleNameEn: 'Team & Settings',
    moduleNameSv: 'Team & Inställningar',
    targetRoute: 'settings',
    sopChapter: 1,
    whyNowEn:
      'Confirm the active workspace, planning year, starting scope, and team access before creating KPIs and goals.',
    whyNowSv:
      'Bekräfta aktiv arbetsyta, planeringsår, start-scope och teamets behörigheter innan du skapar KPI:er och mål.',
    responsibleEn: 'Administrator',
    responsibleSv: 'Administratör',
    moduleInstructionEn: 'Review workspace members, roles, and ISO standards in Settings.',
    moduleInstructionSv: 'Granska arbetsytans medlemmar, roller och ISO-standarder i Inställningar.',
  },
  {
    step: 2,
    phase: 1,
    titleEn: 'Create Your First Measurable KPI',
    titleSv: 'Skapa första mätbara KPI:n',
    shortTitleEn: 'First KPI',
    shortTitleSv: 'Första KPI:n',
    moduleKeys: ['core'],
    moduleNameEn: 'KPIs & Bowling Chart',
    moduleNameSv: 'KPI & Bowling Chart',
    targetRoute: 'kpis',
    sopChapter: 8,
    whyNowEn:
      'Every goal needs a clear measurable indicator (ISO 6.2). Create your first KPI now so you can link it directly in Step 3.',
    whyNowSv:
      'Varje mål behöver ett mätbart nyckeltal (ISO 6.2). Skapa din första KPI nu så kan du koppla den direkt i Steg 3.',
    responsibleEn: 'Administrator / General director / QMS auditor',
    responsibleSv: 'Administratör / VD / Kvalitetschef',
    moduleInstructionEn: 'Review your KPI definition and monthly target plan in KPIs & Bowling Chart.',
    moduleInstructionSv: 'Granska din KPI-definition och månadsplan i KPI & Bowling Chart.',
  },
  {
    step: 3,
    phase: 2,
    titleEn: 'Set Organization Strategic Goal (ISO 6.2)',
    titleSv: 'Skapa strategiskt toppmål (ISO 6.2)',
    shortTitleEn: 'Strategic Goal',
    shortTitleSv: 'Strategiskt toppmål',
    moduleKeys: ['core'],
    moduleNameEn: 'Strategic Pillars',
    moduleNameSv: 'Strategiska pelare',
    targetRoute: 'pillars',
    sopChapter: 2,
    whyNowEn:
      'The organization-level multi-year goal anchors your entire goal tree. Complete the ISO 6.2 planning fields so it is audit-ready from day one.',
    whyNowSv:
      'Toppmålet på organisationsnivå (flerårigt) är roten i hela målträdet. Fyll i ISO 6.2-fälten så blir målet komplett från start.',
    responsibleEn: 'Administrator / General director / QMS auditor',
    responsibleSv: 'Administratör / VD / Kvalitetschef',
    moduleInstructionEn: 'Inspect your top-level goal under Strategic Pillars.',
    moduleInstructionSv: 'Inspektera ditt strategiska toppmål under Strategiska pelare.',
  },
  {
    step: 4,
    phase: 2,
    titleEn: 'Break Down Goals (Site → Department)',
    titleSv: 'Bryt ner mål (Anläggning → Avdelning)',
    shortTitleEn: 'Goal Cascade',
    shortTitleSv: 'Målnedbrytning',
    moduleKeys: ['core'],
    moduleNameEn: 'Goal Cascade',
    moduleNameSv: 'Målnedbrytning',
    targetRoute: 'cascade',
    sopChapter: 3,
    whyNowEn:
      'Turn strategy into clear annual site and department goals connected to their parent goal.',
    whyNowSv:
      'Gör strategin konkret genom att bryta ner den i årliga anläggnings- och avdelningsmål kopplade till överordnat mål.',
    responsibleEn: 'General director / Department director',
    responsibleSv: 'VD / Avdelningschef',
    moduleInstructionEn: 'Check the 3-level goal hierarchy in Goal Cascade.',
    moduleInstructionSv: 'Kontrollera 3-nivåträdet i Målnedbrytning.',
  },
  {
    step: 5,
    phase: 2,
    titleEn: 'Align via Catchball & Formal Approval',
    titleSv: 'Förankra via Catchball & formellt godkännande',
    shortTitleEn: 'Catchball & Approval',
    shortTitleSv: 'Catchball & Godkännande',
    moduleKeys: ['catchball', 'approvals'],
    moduleNameEn: 'Catchball & Approvals',
    moduleNameSv: 'Catchball & Godkännanden',
    targetRoute: 'approvals',
    sopChapter: 5,
    whyNowEn:
      'Site and department goals are aligned through two-way Catchball before formal approval. Once approved, they become official for all teams.',
    whyNowSv:
      'Anläggnings- och avdelningsmål förankras via Catchball innan formellt godkännande. Först när ett mål är godkänt blir det officiellt för teamen.',
    responsibleEn: 'Department director + General director / QMS auditor',
    responsibleSv: 'Avdelningschef + VD / Kvalitetschef',
    moduleInstructionEn: 'Review Catchball history and pending approvals in Formal Approvals.',
    moduleInstructionSv: 'Granska Catchball-historik och väntande godkännanden i Godkännanden.',
  },
  {
    step: 6,
    phase: 3,
    titleEn: 'Create Improvement Initiative & SQDC Priority',
    titleSv: 'Skapa förbättringsinitiativ & SQDC-prioritet',
    shortTitleEn: 'Initiatives & SQDC',
    shortTitleSv: 'Initiativ & SQDC',
    moduleKeys: ['core'],
    moduleNameEn: 'Initiatives & Projects',
    moduleNameSv: 'Initiativ & Projekt',
    targetRoute: 'projects',
    sopChapter: 6,
    whyNowEn:
      'Link concrete improvement actions to your goal, prioritize across Safety, Quality, Delivery, and Cost (SQDC), and flag any bottleneck.',
    whyNowSv:
      'Koppla konkreta förbättringsinitiativ till målet, prioritera enligt SQDC (Säkerhet, Kvalitet, Leverans, Kostnad) och markera ev. flaskhals.',
    responsibleEn: 'General director / Department director',
    responsibleSv: 'VD / Avdelningschef',
    moduleInstructionEn: 'Review your initiative and SQDC priority in Initiatives & Projects.',
    moduleInstructionSv: 'Se ditt initiativ och SQDC-prioritering i Initiativ & Projekt.',
  },
  {
    step: 7,
    phase: 3,
    titleEn: 'Connect X-Matrix (Initiative ↔ KPI ↔ Owner)',
    titleSv: 'Koppla X-matris (Initiativ ↔ KPI ↔ Ägare)',
    shortTitleEn: 'X-Matrix Links',
    shortTitleSv: 'X-matris-koppling',
    moduleKeys: ['xMatrix'],
    moduleNameEn: 'X-Matrix · Goal Planning',
    moduleNameSv: 'X-matris · Målsättning',
    targetRoute: 'matrix',
    sopChapter: 4,
    whyNowEn:
      'Connect each initiative to the KPIs it impacts and assign clear cross-functional KPI ownership so there are no blind spots.',
    whyNowSv:
      'Koppla varje initiativ till de KPI:er det påverkar och utse tydliga KPI-ägare så att inga strategiska glapp uppstår.',
    responsibleEn: 'Administrator / General director / QMS auditor',
    responsibleSv: 'Administratör / VD / Kvalitetschef',
    moduleInstructionEn: 'Open X-Matrix to inspect the full Strategy → Goal → Initiative → KPI chain.',
    moduleInstructionSv: 'Öppna X-matrisen för att se hela kedjan Strategi → Mål → Initiativ → KPI.',
  },
  {
    step: 8,
    phase: 3,
    titleEn: 'Plan Project A3, 5-Why & Concrete Tasks',
    titleSv: 'Planera Projekt A3, 5-Why & uppgifter',
    shortTitleEn: 'Project A3 & Tasks',
    shortTitleSv: 'Projekt A3 & Uppgifter',
    moduleKeys: ['core'],
    moduleNameEn: 'Project A3 & Tasks',
    moduleNameSv: 'Projekt A3 & Uppgifter',
    targetRoute: 'projects',
    sopChapter: 6,
    whyNowEn:
      'Document root causes with A3/5-Why and break work into concrete tasks. Completing tasks automatically rolls up progress.',
    whyNowSv:
      'Dokumentera rotorsak med A3/5-Why och bryt ner i konkreta uppgifter. När uppgifter klarmarkeras räknas framsteget upp automatiskt.',
    responsibleEn: 'Department director / Project Leader',
    responsibleSv: 'Avdelningschef / Projektledare',
    moduleInstructionEn: 'Open your Project A3 to review 5-Why analysis and project tasks.',
    moduleInstructionSv: 'Öppna Projekt A3 för att granska 5-Why och projektuppgifter.',
  },
  {
    step: 9,
    phase: 3,
    titleEn: 'Activate Daily Board (Safety Cross & Pulse Card)',
    titleSv: 'Aktivera Daglig styrning (Safety Cross & Pulskort)',
    shortTitleEn: 'Daily Board',
    shortTitleSv: 'Daglig styrning',
    moduleKeys: ['dailyBoard'],
    moduleNameEn: 'Daily Management Board',
    moduleNameSv: 'Daglig styrning',
    targetRoute: 'daily',
    sopChapter: 7,
    whyNowEn:
      'Connect strategy to daily operations by logging today’s Safety Cross status and adding your first Daily Pulse Card.',
    whyNowSv:
      'Koppla strategi till dagens skift genom att logga dagens status i Safety Cross och skapa första pulskortet.',
    responsibleEn: 'All operational roles',
    responsibleSv: 'Alla operativa roller',
    moduleInstructionEn: 'Test Safety Cross and Kanban pulse cards on Daily Board.',
    moduleInstructionSv: 'Testa Safety Cross och pulskort på Daglig styrning.',
  },
  {
    step: 10,
    phase: 4,
    titleEn: 'Log KPI Actuals in Bowling Chart',
    titleSv: 'Rapportera KPI-utfall i Bowling Chart',
    shortTitleEn: 'KPI Actuals',
    shortTitleSv: 'KPI-utfall',
    moduleKeys: ['core'],
    moduleNameEn: 'KPIs & Bowling Chart',
    moduleNameSv: 'KPI & Bowling Chart',
    targetRoute: 'kpis',
    sopChapter: 8,
    whyNowEn:
      'Task progress shows activity — monthly KPI actuals verify whether your actions delivered measurable results.',
    whyNowSv:
      'Uppgiftsprocent visar aktivitet — månadsvisa KPI-utfall visar om åtgärderna faktiskt gav önskat resultat.',
    responsibleEn: 'General director / Department director / QMS auditor',
    responsibleSv: 'VD / Avdelningschef / Kvalitetschef',
    moduleInstructionEn: 'Inspect the 12-month trend and color coding in Bowling Chart.',
    moduleInstructionSv: 'Granska 12-månaderstrenden och färgkodningen i Bowling Chart.',
  },
  {
    step: 11,
    phase: 4,
    titleEn: 'Document PDCA Review & Decisions',
    titleSv: 'Dokumentera PDCA-uppföljning & beslut',
    shortTitleEn: 'PDCA Review',
    shortTitleSv: 'PDCA-uppföljning',
    moduleKeys: ['pdca'],
    moduleNameEn: 'PDCA Reviews',
    moduleNameSv: 'PDCA-uppföljning',
    targetRoute: 'reviews',
    sopChapter: 9,
    whyNowEn:
      'When a KPI deviates or at monthly follow-up, record a PDCA review with accountable corrective decisions and due dates.',
    whyNowSv:
      'Vid KPI-avvikelse eller månadsuppföljning skapar ledningen en PDCA-genomgång med spårbara beslut, ansvarig och datum.',
    responsibleEn: 'General director / Department director / QMS auditor',
    responsibleSv: 'VD / Avdelningschef / Kvalitetschef',
    moduleInstructionEn: 'Review active exceptions and recorded PDCA decisions.',
    moduleInstructionSv: 'Granska avvikelser och dokumenterade PDCA-beslut.',
  },
  {
    step: 12,
    phase: 4,
    titleEn: 'Management Review (ISO 9.3) & Audit Pack',
    titleSv: 'Ledningens genomgång (ISO 9.3) & Revisionspaket',
    shortTitleEn: 'ISO & Audit Pack',
    shortTitleSv: 'ISO & Revision',
    moduleKeys: ['iso'],
    moduleNameEn: 'Management Review & Audit Pack',
    moduleNameSv: 'Ledningens genomgång & Revisionspaket',
    targetRoute: 'management',
    sopChapter: 10,
    whyNowEn:
      'Close the loop by generating a Management Review summary (ISO 9.3) and reviewing your exportable Audit Evidence Pack.',
    whyNowSv:
      'Slut cirkeln genom att sammanställa ledningens genomgång (ISO 9.3) och granska revisionsunderlaget i Revisionspaketet.',
    responsibleEn: 'General director / QMS auditor / Auditor',
    responsibleSv: 'VD / Kvalitetschef / Revisor',
    moduleInstructionEn: 'Review your Management Review summary and Audit Evidence Pack.',
    moduleInstructionSv: 'Granska ledningens genomgång och exportera Revisionspaketet.',
  },
];

export const OnboardingWizardPage: React.FC = () => {
  const { lang, t, tMonth, tRole, tScope, tStatus } = useLanguage();
  const {
    activeWorkspace,
    workspaces,
    enabledModules,
    packageTier,
    isModuleEnabled,
    members,
    scope,
    year,
    reportingMonth,
    setScope,
    setYear,
    actualRole,
    activeRole,
    isActualAdmin,
    setPreviewRole,
    routeId,
    goals,
    kpis,
    initiatives,
    projects,
    tasks,
    relations,
    kpiOwners,
    pulseCards,
    safetyCross,
    reviews,
    catchballs,
    approvals,
    isoStandards,
    navigate,
    switchWorkspace,
    createKpi,
    saveGoal,
    submitGoal,
    createCatchball,
    sendCatchball,
    alignCatchball,
    submitCatchballForApproval,
    decideApproval,
    createInitiative,
    setMatrixRelationStrength,
    setKpiOwnerStrength,
    createProjectA3,
    addProjectTask,
    toggleTaskStatus,
    toggleSafetyDay,
    createPulseCard,
    updateKpiMonth,
    kpiAnnualSeries,
    plans,
    createReview,
    addDecision,
    prepareManagementReview,
    toast,
  } = useWorkspace();

  const { setOnboardingBanner } = useWalkthrough();

  const workspaceId = activeWorkspace?.id || '';
  const [step1ConfirmedMap, setStep1ConfirmedMap] = useState<Record<string, boolean>>(() =>
    loadStep1ConfirmedMap()
  );
  const step1ConfirmedForWorkspace = Boolean(workspaceId && step1ConfirmedMap[workspaceId]);

  const [activeStep, setActiveStep] = useState<number>(1);
  const [busy, setBusy] = useState(false);
  const [showInactiveSteps, setShowInactiveSteps] = useState(false);
  const [showAllStepsDrawer, setShowAllStepsDrawer] = useState(false);
  const [showStepDetails, setShowStepDetails] = useState(false);
  const [starterOpen, setStarterOpen] = useState(false);
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const step2KpiInputRef = useRef<HTMLInputElement | null>(null);
  const shouldFocusStepRef = useRef(false);

  // Step 2: Create KPI
  const [kpiName, setKpiName] = useState('');
  const [kpiUnit, setKpiUnit] = useState('%');
  const [kpiDir, setKpiDir] = useState<'higher' | 'lower' | 'range'>('higher');
  const [kpiTol, setKpiTol] = useState('2');
  const [kpiTarget, setKpiTarget] = useState('75');

  // Step 3: Org Goal
  const [orgTitle, setOrgTitle] = useState('');
  const [orgOwner, setOrgOwner] = useState(members[0]?.displayName || '');
  const [orgKpi, setOrgKpi] = useState('');
  const [orgBaseline, setOrgBaseline] = useState('');
  const [orgTarget, setOrgTarget] = useState('');
  const [orgWhat, setOrgWhat] = useState('');
  const [orgResources, setOrgResources] = useState('');
  const [orgDue, setOrgDue] = useState(() => {
    const baseYear = Number(resolveFourDigitYearOrCurrent(year, activeWorkspace?.year));
    return getDefaultPlanDueDate(String(baseYear + 2));
  });
  const [editingOnboardingYear, setEditingOnboardingYear] = useState(false);
  const [onboardingYearDraft, setOnboardingYearDraft] = useState('');
  const [orgEval, setOrgEval] = useState('');
  const [orgIsoRef, setOrgIsoRef] = useState('req-9001-6.2');

  // Step 4: Cascade (Site + Department)
  const [siteLevel, setSiteLevel] = useState('Site: Uppsala');
  const [siteParent, setSiteParent] = useState('');
  const [siteTitle, setSiteTitle] = useState('');
  const [siteOwner, setSiteOwner] = useState(members[0]?.displayName || '');
  const [siteTarget, setSiteTarget] = useState('');
  const [siteKpi, setSiteKpi] = useState('');

  const [deptLevel, setDeptLevel] = useState('Department: Production');
  const [deptParent, setDeptParent] = useState('');
  const [deptTitle, setDeptTitle] = useState('');
  const [deptOwner, setDeptOwner] = useState(members[0]?.displayName || '');
  const [deptTarget, setDeptTarget] = useState('');
  const [deptKpi, setDeptKpi] = useState('');

  // Step 6: Initiative
  const [initTitle, setInitTitle] = useState('');
  const [initGoal, setInitGoal] = useState('');
  const [initOwner, setInitOwner] = useState(members[0]?.displayName || '');
  const [initValueStream, setInitValueStream] = useState('');
  const [initBudget, setInitBudget] = useState('');
  const [initBottleneck, setInitBottleneck] = useState(true);
  const [initSqdc, setInitSqdc] = useState<SqdcMatrix>({ S: 1, Q: 1, D: 2, C: 1 });

  // Step 7: X-Matrix Linker
  const [mxInitId, setMxInitId] = useState('');
  const [mxKpiId, setMxKpiId] = useState('');
  const [mxStrength, setMxStrength] = useState<0.5 | 1 | 2>(2);
  const [mxOwnerName, setMxOwnerName] = useState('Production Manager');
  const [mxOwnerStrength, setMxOwnerStrength] = useState<1 | 2>(2);

  // Step 8: Project A3 + Task
  const [projInit, setProjInit] = useState('');
  const [projTitle, setProjTitle] = useState('');
  const [projOwner, setProjOwner] = useState('Process Engineer');
  const [projTier, setProjTier] = useState<EscalationTier>('Full A3');
  const [projProblem, setProjProblem] = useState('');
  const [projCurrent, setProjCurrent] = useState('');
  const [projTargetText, setProjTargetText] = useState('');
  const [projRoot, setProjRoot] = useState('');
  const [projCounter, setProjCounter] = useState('');
  const [taskProjId, setTaskProjId] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskOwner, setTaskOwner] = useState('Team Leader');

  // Step 9: Daily Board
  const [pulseTitle, setPulseTitle] = useState('');
  const [pulseRoute, setPulseRoute] = useState<PulseCard['routeType']>('Direct fix');
  const [pulseKpi, setPulseKpi] = useState('');
  const [pulseOwner, setPulseOwner] = useState('Team Leader');

  // Step 10: KPI Actuals
  const [actualKpiId, setActualKpiId] = useState('');
  const [actualMonthIdx, setActualMonthIdx] = useState(0);
  const [actualVal, setActualVal] = useState('');
  const [actualTargetVal, setActualTargetVal] = useState('');

  // Step 11: PDCA Review & Decision
  const [revTitle, setRevTitle] = useState('');
  const [revNotes, setRevNotes] = useState('');
  const [decRevId, setDecRevId] = useState('');
  const [decText, setDecText] = useState('');
  const [decOwner, setDecOwner] = useState('Production Manager');
  const [decDue, setDecDue] = useState(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));

  const confirmStep1ForWorkspace = (wsId: string) => {
    if (!wsId) return;
    setStep1ConfirmedMap((prev) => {
      if (prev[wsId]) return prev;
      const next = { ...prev, [wsId]: true };
      saveStep1ConfirmedMap(next);
      return next;
    });
  };

  // Sync deep-link #onboarding/step-N
  useEffect(() => {
    if (!routeId) return;
    const match = routeId.match(/^step-(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (n >= 1 && n <= ONBOARDING_STEPS.length) {
        setActiveStep(n);
      }
    }
  }, [routeId]);

  // Clear banner when user returns to onboarding studio
  useEffect(() => {
    setOnboardingBanner(null);
  }, [setOnboardingBanner]);

  // When switching workspaces, always return to Step 1 if the workspace is blank & unconfirmed
  const isBlankWorkspace = goals.length === 0 && kpis.length === 0 && initiatives.length === 0;
  useEffect(() => {
    if (!workspaceId || routeId) return;
    if (isBlankWorkspace && !step1ConfirmedMap[workspaceId]) {
      setActiveStep(1);
    }
  }, [workspaceId, isBlankWorkspace, step1ConfirmedMap, routeId]);

  // Derived domain slices for automatic live verification
  const orgGoals = useMemo(() => goals.filter((g) => g.level === 'Organization'), [goals]);
  const siteGoals = useMemo(() => goals.filter((g) => g.level.startsWith('Site:')), [goals]);
  const deptGoals = useMemo(() => goals.filter((g) => g.level.startsWith('Department:')), [goals]);
  const approvedGoals = useMemo(() => goals.filter((g) => g.approval === 'Approved'), [goals]);
  const initToKpiLinks = useMemo(
    () => relations.filter((r) => r.from.startsWith('I-') && r.to.startsWith('K-') && r.strength > 0),
    [relations]
  );
  const activeKpiOwners = useMemo(() => kpiOwners.filter((o) => o.strength > 0), [kpiOwners]);
  const hasSafetyEntry = useMemo(
    () => safetyCross.some((sc) => Object.keys(sc.days || {}).length > 0),
    [safetyCross]
  );
  const hasKpiActual = useMemo(
    () => kpis.some((k) => (k.values || []).some((v) => v !== null && v !== undefined)),
    [kpis]
  );
  const hasPdcaDecision = useMemo(
    () => reviews.some((r) => (r.decisions || []).length > 0),
    [reviews]
  );
  const hasMgmtReview = useMemo(
    () => reviews.some((r) => /management review/i.test(r.title) || /management/i.test(r.source || '')),
    [reviews]
  );

  // Separate data-quality & link-integrity check using the exact same bridge as X-Matrix
  const dataQualityReport = useMemo(() => {
    if (goals.length === 0 && kpis.length === 0) {
      return { checks: [], errorCount: 0, warningCount: 0, totalCount: 0 };
    }
    const res = buildReadOnlyMatrixChecks({
      workspaceId: workspaceId || 'shared',
      workspaceName: activeWorkspace?.name || 'Workspace',
      visibleGoals: goals,
      visibleInitiatives: initiatives,
      visibleKpis: kpis,
      visibleRelations: relations,
      visibleKpiOwners: kpiOwners,
      visibleApprovals: approvals,
      visibleReviews: reviews,
      activeMonthIndex: reportingMonth ?? new Date().getMonth(),
    });
    const errorCount = res.checks.filter((c) => c.severity === 'error').length;
    const warningCount = res.checks.filter((c) => c.severity === 'warning').length;
    return {
      checks: res.checks,
      errorCount,
      warningCount,
      totalCount: res.checks.length,
    };
  }, [
    workspaceId,
    activeWorkspace?.name,
    goals,
    initiatives,
    kpis,
    relations,
    kpiOwners,
    approvals,
    reviews,
  ]);

  // Sync default selectors when workspace collections grow
  useEffect(() => {
    if (kpis.length > 0) {
      if (!orgKpi || !kpis.some((k) => k.id === orgKpi)) setOrgKpi(kpis[0].id);
      if (!siteKpi || !kpis.some((k) => k.id === siteKpi)) setSiteKpi(kpis[0].id);
      if (!deptKpi || !kpis.some((k) => k.id === deptKpi)) setDeptKpi(kpis[kpis.length - 1].id);
      if (!mxKpiId || !kpis.some((k) => k.id === mxKpiId)) setMxKpiId(kpis[0].id);
      if (!pulseKpi || !kpis.some((k) => k.id === pulseKpi)) setPulseKpi(kpis[0].id);
      if (!actualKpiId || !kpis.some((k) => k.id === actualKpiId)) setActualKpiId(kpis[0].id);
    }
  }, [kpis, orgKpi, siteKpi, deptKpi, mxKpiId, pulseKpi, actualKpiId]);

  useEffect(() => {
    if (orgGoals.length > 0 && (!siteParent || !orgGoals.some((g) => g.id === siteParent))) {
      setSiteParent(orgGoals[0].id);
    }
  }, [orgGoals, siteParent]);

  useEffect(() => {
    if (siteGoals.length > 0 && (!deptParent || !siteGoals.some((g) => g.id === deptParent))) {
      setDeptParent(siteGoals[0].id);
    }
  }, [siteGoals, deptParent]);

  useEffect(() => {
    if (goals.length > 0 && (!initGoal || !goals.some((g) => g.id === initGoal))) {
      const preferred = deptGoals[0] || siteGoals[0] || orgGoals[0];
      if (preferred) setInitGoal(preferred.id);
    }
  }, [goals, deptGoals, siteGoals, orgGoals, initGoal]);

  useEffect(() => {
    if (initiatives.length > 0) {
      if (!mxInitId || !initiatives.some((i) => i.id === mxInitId)) setMxInitId(initiatives[0].id);
      if (!projInit || !initiatives.some((i) => i.id === projInit)) setProjInit(initiatives[0].id);
    }
  }, [initiatives, mxInitId, projInit]);

  useEffect(() => {
    if (projects.length > 0 && (!taskProjId || !projects.some((p) => p.id === taskProjId))) {
      setTaskProjId(projects[0].id);
    }
  }, [projects, taskProjId]);

  useEffect(() => {
    if (reviews.length > 0 && (!decRevId || !reviews.some((r) => r.id === decRevId))) {
      setDecRevId(reviews[0].id);
    }
  }, [reviews, decRevId]);

  // Honest completion map for all 12 steps:
  // Step 1 on a blank workspace is NEVER auto-completed until explicitly confirmed for that workspace ID.
  const stepDoneMap = useMemo<Record<number, boolean>>(() => {
    return {
      1: isBlankWorkspace
        ? step1ConfirmedForWorkspace
        : step1ConfirmedForWorkspace || kpis.length > 0 || goals.length > 0,
      2: kpis.length >= 1,
      3: orgGoals.some((g) => goalPlanCheck(g, kpis).ready),
      4: siteGoals.length >= 1 && deptGoals.length >= 1,
      5: approvedGoals.length >= 1,
      6: initiatives.length >= 1,
      7: initToKpiLinks.length >= 1 && activeKpiOwners.length >= 1,
      8: projects.length >= 1 && tasks.length >= 1,
      9: pulseCards.length >= 1 || hasSafetyEntry,
      10: hasKpiActual,
      11: reviews.length >= 1 && hasPdcaDecision,
      12: hasMgmtReview && approvedGoals.length >= 1 && hasKpiActual,
    };
  }, [
    isBlankWorkspace,
    step1ConfirmedForWorkspace,
    kpis,
    goals.length,
    orgGoals,
    siteGoals.length,
    deptGoals.length,
    approvedGoals.length,
    initiatives.length,
    initToKpiLinks.length,
    activeKpiOwners.length,
    projects.length,
    tasks.length,
    pulseCards.length,
    hasSafetyEntry,
    hasKpiActual,
    reviews.length,
    hasPdcaDecision,
    hasMgmtReview,
  ]);

  const isStepActive = (s: OnboardingStepDef) => s.moduleKeys.some((k) => isModuleEnabled(k));
  const activeSteps = useMemo(
    () => ONBOARDING_STEPS.filter((s) => s.moduleKeys.some((k) => isModuleEnabled(k))),
    [isModuleEnabled]
  );
  const inactiveStepCount = ONBOARDING_STEPS.length - activeSteps.length;
  const visibleSteps = showInactiveSteps ? ONBOARDING_STEPS : activeSteps;

  const tierName =
    packageTier === 'base'
      ? t('Base', 'Bas')
      : packageTier === 'hoshin'
        ? 'Hoshin'
        : packageTier === 'enterprise'
          ? 'Enterprise ISO'
          : t('Custom', 'Anpassad');

  useEffect(() => {
    if (!showInactiveSteps && !activeSteps.some((s) => s.step === activeStep) && activeSteps.length > 0) {
      setActiveStep(activeSteps[0].step);
    }
  }, [showInactiveSteps, activeSteps, activeStep]);

  const completedCount = useMemo(
    () => activeSteps.filter((s) => stepDoneMap[s.step]).length,
    [stepDoneMap, activeSteps]
  );
  const progressPct =
    activeSteps.length > 0 ? Math.round((completedCount / activeSteps.length) * 100) : 0;
  const firstIncompleteStep =
    activeSteps.find((s) => !stepDoneMap[s.step])?.step || activeSteps[activeSteps.length - 1]?.step || 1;
  const firstIncompleteDef =
    activeSteps.find((s) => s.step === firstIncompleteStep) || activeSteps[0] || ONBOARDING_STEPS[0];

  const currentStepDef =
    visibleSteps.find((s) => s.step === activeStep) ||
    ONBOARDING_STEPS.find((s) => s.step === activeStep) ||
    visibleSteps[0] ||
    ONBOARDING_STEPS[0];
  const currentVisibleIdx = visibleSteps.findIndex((s) => s.step === currentStepDef.step);
  const currentStepEnabled = isStepActive(currentStepDef);

  const canLeadWrite = activeRole === 'Administratör' || leadershipRole(activeRole);
  const canGoalCreate = roleCan(activeRole, 'goalCreate', null, { goals, initiatives });
  const canApprove = roleCan(activeRole, 'approve', null, { goals, initiatives });

  const stepTitle = (s: OnboardingStepDef) => (lang === 'en' ? s.titleEn : s.titleSv);
  const stepShort = (s: OnboardingStepDef) => (lang === 'en' ? s.shortTitleEn : s.shortTitleSv);
  const stepModuleName = (s: OnboardingStepDef) => (lang === 'en' ? s.moduleNameEn : s.moduleNameSv);
  const stepWhyNow = (s: OnboardingStepDef) => (lang === 'en' ? s.whyNowEn : s.whyNowSv);
  const stepResponsible = (s: OnboardingStepDef) => (lang === 'en' ? s.responsibleEn : s.responsibleSv);
  const stepModuleInstruction = (s: OnboardingStepDef) =>
    lang === 'en' ? s.moduleInstructionEn : s.moduleInstructionSv;
  const phaseTitle = (p: OnboardingPhaseDef) => (lang === 'en' ? p.titleEn : p.titleSv);
  const phaseSubtitle = (p: OnboardingPhaseDef) => (lang === 'en' ? p.subtitleEn : p.subtitleSv);

  const openModuleWithHandHold = (route: AppRoute, id?: string) => {
    if (!isRouteEnabled(route, enabledModules)) {
      toast(
        t(
          'This module is disabled in the workspace — enable it in Settings',
          'Den här modulen är avstängd i arbetsytan — aktivera den i Inställningar'
        ),
        'info'
      );
      return;
    }
    setOnboardingBanner({
      step: currentStepDef.step,
      total: activeSteps.length,
      title: stepTitle(currentStepDef),
      instruction: stepModuleInstruction(currentStepDef),
    });
    navigate(route, id);
  };

  // --- Handlers ---
  const parseNum = (v: string | number, fallback = 0) => {
    const n = Number(String(v ?? '').trim().replace(',', '.'));
    return Number.isFinite(n) ? n : fallback;
  };

  const moveToStepAndFocus = (nextStep: number) => {
    shouldFocusStepRef.current = true;
    setActiveStep(nextStep);
  };

  useEffect(() => {
    if (!shouldFocusStepRef.current) return;
    shouldFocusStepRef.current = false;
    const timer = window.setTimeout(() => {
      if (activeStep === 2 && step2KpiInputRef.current && !step2KpiInputRef.current.disabled) {
        step2KpiInputRef.current.focus();
      } else {
        stepHeadingRef.current?.focus();
      }
      if (typeof stepHeadingRef.current?.scrollIntoView === 'function') {
        stepHeadingRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeStep]);

  const handleConfirmStep1 = () => {
    confirmStep1ForWorkspace(workspaceId);
    toast(
      t('Workspace basics confirmed. Ready for Step 2.', 'Grundinställningar bekräftade. Klar för Steg 2.'),
      'success'
    );
    const nextStep = activeSteps.find((s) => s.step > 1)?.step || 2;
    moveToStepAndFocus(nextStep);
  };

  const handleJumpToNextStep = () => {
    if (completedCount === activeSteps.length) {
      if (dataQualityReport.totalCount > 0 && isRouteEnabled('matrix', enabledModules)) {
        navigate('matrix');
      } else {
        navigate('myfocus');
      }
      return;
    }
    moveToStepAndFocus(firstIncompleteStep);
  };

  const showHeaderJumpAction =
    completedCount === activeSteps.length || activeStep !== firstIncompleteStep;

  const headerJumpLabel =
    completedCount === activeSteps.length
      ? dataQualityReport.totalCount > 0 && isRouteEnabled('matrix', enabledModules)
        ? t(
            `Review ${dataQualityReport.totalCount} data links in X-Matrix`,
            `Granska ${dataQualityReport.totalCount} datakopplingar i X-matris`
          )
        : t('Open My Focus', 'Öppna Mitt fokus')
      : !stepDoneMap[1]
        ? t('Go to Step 1 · Confirm basics', 'Gå till Steg 1 · Bekräfta grund')
        : t(
            `Jump to Step ${firstIncompleteStep} · ${stepShort(firstIncompleteDef)}`,
            `Gå till Steg ${firstIncompleteStep} · ${stepShort(firstIncompleteDef)}`
          );

  const handleCreateKpi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kpiName.trim() || busy) return;
    setBusy(true);
    try {
      const id = await createKpi({
        name: kpiName,
        unit: kpiUnit || '%',
        direction: kpiDir,
        tolerance: parseNum(kpiTol, 0),
        monthlyTarget: parseNum(kpiTarget, 0),
        source: t('Guided Setup · SafeQMS', 'Guidad uppstart · SafeQMS'),
      });
      if (id) {
        setKpiName('');
        setOrgKpi(id);
        setSiteKpi(id);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateOrgGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgTitle.trim() || !orgKpi || busy) return;
    const kObj = kpiById(kpis, orgKpi);
    setBusy(true);
    try {
      const startYearNum = Number(resolveFourDigitYearOrCurrent(year, activeWorkspace?.year));
      const id = await saveGoal(undefined, {
        title: orgTitle.trim(),
        level: 'Organization',
        parent: '',
        owner: orgOwner.trim() || 'Executive Management',
        year: `${startYearNum}–${startYearNum + 2}`,
        kpi: orgKpi,
        baseline: parseNum(orgBaseline, 0),
        target: parseNum(orgTarget, 0),
        unit: kObj?.unit || '%',
        status: 'Active',
        description: orgWhat.trim(),
        planWhat: orgWhat.trim(),
        resources: orgResources.trim(),
        planDue: orgDue,
        evaluation: orgEval.trim(),
        isoRefs: [orgIsoRef],
        riskRefs: '',
        processRefs: '',
        evidenceRefs: '',
      });
      if (id) {
        setOrgTitle('');
        setSiteParent(id);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSiteGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteTitle.trim() || !siteParent || !siteKpi || busy) return;
    const kObj = kpiById(kpis, siteKpi);
    setBusy(true);
    try {
      const id = await saveGoal(undefined, {
        title: siteTitle.trim(),
        level: siteLevel,
        parent: siteParent,
        owner: siteOwner.trim() || 'Site Manager',
        year,
        kpi: siteKpi,
        baseline: parseNum(orgBaseline, 55),
        target: parseNum(siteTarget, 0),
        unit: kObj?.unit || '%',
        status: 'Active',
        description: t(
          `Annual site goal cascaded from ${siteParent}.`,
          `Årligt site-mål nedbrutet från ${siteParent}.`
        ),
        planWhat: t(
          `Execute local improvement initiatives to reach ${siteTarget} ${kObj?.unit || '%'} at ${siteLevel}.`,
          `Genomför lokala förbättringsinitiativ för att nå ${siteTarget} ${kObj?.unit || '%'} på ${siteLevel}.`
        ),
        resources: t(
          'Site leadership, manufacturing engineering, and maintenance team',
          'Site-ledning, produktionsteknik och underhållsteam'
        ),
        planDue: `${year}-12-31`,
        evaluation: t(
          'Monthly follow-up in Bowling Chart and Tier 2 Scorecard',
          'Månadsvis uppföljning i Bowling Chart och Tier 2 Scorecard'
        ),
        isoRefs: ['req-9001-6.2'],
        riskRefs: '',
        processRefs: '',
        evidenceRefs: '',
      });
      if (id) {
        setSiteTitle('');
        setDeptParent(id);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDeptGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptTitle.trim() || !deptParent || !deptKpi || busy) return;
    const kObj = kpiById(kpis, deptKpi);
    setBusy(true);
    try {
      const id = await saveGoal(undefined, {
        title: deptTitle.trim(),
        level: deptLevel,
        parent: deptParent,
        owner: deptOwner.trim() || 'Production Manager',
        year,
        kpi: deptKpi,
        baseline: 60,
        target: parseNum(deptTarget, 0),
        unit: kObj?.unit || '%',
        status: 'Active',
        description: t(
          `Department goal cascaded from ${deptParent}.`,
          `Avdelningsmål nedbrutet från ${deptParent}.`
        ),
        planWhat: t(
          `Daily improvements, standard work, and SMED/TPM within ${deptLevel}.`,
          `Dagliga förbättringar, standardiserat arbetssätt och SMED/TPM inom ${deptLevel}.`
        ),
        resources: t(
          'Department director, team leaders, and operators (2h/week)',
          'Avdelningschef, teamledare och operatörer (2h/vecka)'
        ),
        planDue: `${year}-11-30`,
        evaluation: t(
          'Weekly shift review and monthly KPI tracking in Bowling Chart',
          'Veckovis skiftuppföljning och månadsvis KPI i Bowling Chart'
        ),
        isoRefs: ['req-9001-6.2', 'req-9001-8.5'],
        riskRefs: '',
        processRefs: '',
        evidenceRefs: '',
      });
      if (id) {
        setDeptTitle('');
        setInitGoal(id);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateInitiative = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!initTitle.trim() || !initGoal || busy) return;
    setBusy(true);
    try {
      const id = await createInitiative({
        title: initTitle.trim(),
        owner: initOwner.trim() || members[0]?.displayName || '',
        goal: initGoal,
        status: 'On track',
        progress: 0,
        budget: initBudget.trim(),
        description: t(
          `Improvement initiative linked to ${initGoal}.`,
          `Förbättringsinitiativ kopplat till ${initGoal}.`
        ),
        sqdc: initSqdc,
        valueStream: initValueStream.trim() || t('Main value stream', 'Huvudflöde / Flaskhals'),
        isBottleneck: initBottleneck,
      });
      if (id) {
        setInitTitle('');
        setMxInitId(id);
        setProjInit(id);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLinkXMatrix = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mxInitId || !mxKpiId || busy) return;
    setBusy(true);
    try {
      await setMatrixRelationStrength(
        mxInitId,
        mxKpiId,
        mxStrength,
        t('Linked via Guided Setup', 'Kopplad via Guidad uppstart')
      );
      if (mxOwnerName.trim()) {
        await setKpiOwnerStrength(
          mxKpiId,
          mxOwnerName.trim(),
          mxOwnerStrength,
          t('Primary KPI owner', 'Huvudansvarig KPI-ägare')
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProjectA3 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projTitle.trim() || !projInit || busy) return;
    setBusy(true);
    try {
      const id = await createProjectA3({
        title: projTitle.trim(),
        initiative: projInit,
        owner: projOwner.trim() || 'Process Engineer',
        escalationTier: projTier,
        problem:
          projProblem.trim() ||
          t(
            'Long changeovers and unplanned stops reduce line availability.',
            'Långa ställtider och oplanerade stopp sänker tillgängligheten.'
          ),
        current: projCurrent.trim() || t('Average changeover 60 min/run.', 'Genomsnittlig ställtid 60 min/byte.'),
        target:
          projTargetText.trim() ||
          t('Average changeover ≤ 42 min (-30%) by Q3.', 'Genomsnittlig ställtid ≤ 42 min (-30 %) inom Q3.'),
        root:
          projRoot.trim() ||
          t(
            'Missing standardized tool cart and external setup preparation.',
            'Saknad standardiserad verktygsvagn och extern förberedelse före stopp.'
          ),
        fiveWhys: [
          {
            level: 1,
            question: t('Why does changeover take 60 minutes?', 'Varför tar omställningen 60 minuter?'),
            answer: t(
              'Operators search for tools and wait for warm-up after stop.',
              'Operatören letar verktyg och väntar på uppvärmning efter stopp.'
            ),
          },
          {
            level: 2,
            question: t('Why are tools missing at the line?', 'Varför saknas verktyg vid maskinen?'),
            answer: t(
              'Tools are shared between lines without a shadow board.',
              'Verktyg delas mellan linjer utan skuggtavla eller standardvagn.'
            ),
          },
          {
            level: 3,
            question: t('Why is there no standard cart?', 'Varför finns ingen standardvagn?'),
            answer: t(
              'No SMED standard for external setup exists today.',
              'SMED-standard för externt förberedelsearbete saknas idag.'
            ),
          },
        ],
        counter:
          projCounter.trim() ||
          t(
            'Introduce SMED cart, shadow board, and pre-stop checklist.',
            'Inför SMED-vagn, skuggtavla och standardiserad checklista före stopp.'
          ),
        learning: t(
          'Standardize work and review every shift on Daily Board.',
          'Standardisera arbetssättet och följ upp varje skift på Daglig styrning.'
        ),
      });
      if (id) {
        setProjTitle('');
        setTaskProjId(id);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskProjId || !taskTitle.trim() || busy) return;
    setBusy(true);
    try {
      await addProjectTask(taskProjId, taskTitle.trim(), taskOwner.trim() || 'Team Leader', `${year}-06-30`);
      setTaskTitle('');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePulseCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pulseTitle.trim() || busy) return;
    setBusy(true);
    try {
      await createPulseCard({
        title: pulseTitle.trim(),
        routeType: pulseRoute,
        kpi: pulseKpi || kpis[0]?.id || '',
        owner: pulseOwner.trim() || 'Team Leader',
        details: t('Created during guided setup.', 'Skapad via guidad uppstart.'),
        due: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      });
      setPulseTitle('');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveKpiMonth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actualKpiId || actualVal.trim() === '' || busy) return;
    const aNum = Number(actualVal.trim().replace(',', '.'));
    if (!Number.isFinite(aNum)) {
      toast(t('Enter a valid number', 'Ange ett giltigt numeriskt värde'), 'error');
      return;
    }
    const k = kpiById(kpis, actualKpiId);
    if (k) {
      const kCtx = resolveKpiSeriesYearContext({
        kpi: k,
        selectedYear: year,
        workspaceBaseYear: activeWorkspace?.year,
        linkedGoals: goals.filter((g) => g.kpi === k.id),
        plans,
        lang,
      });
      if (kCtx.editBlocked) {
        toast(kCtx.editBlockedReason || t('Editing blocked for selected strategy year', 'Redigering blockerad för valt strategiår'), 'error');
        return;
      }
      if (kpiAnnualSeries?.enabled) {
        const check = kpiAnnualSeries.canWriteKpi(k.id);
        if (!check.allowed) {
          toast(check.reason || t('Editing not allowed for this KPI', 'Redigering ej tillåten för denna KPI'), 'error');
          return;
        }
      }
    }
    const tTrim = actualTargetVal.trim().replace(',', '.');
    const tNum =
      tTrim !== '' && Number.isFinite(Number(tTrim)) ? Number(tTrim) : (k?.targets[actualMonthIdx] ?? null);
    setBusy(true);
    try {
      await updateKpiMonth(actualKpiId, actualMonthIdx, aNum, tNum);
      setActualVal('');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revTitle.trim() || busy) return;
    setBusy(true);
    try {
      const id = await createReview({
        title: revTitle.trim(),
        date: new Date().toISOString().slice(0, 10),
        scope,
        notes:
          revNotes.trim() ||
          t(
            'Review of KPI actuals, project progress, and corrective actions.',
            'Genomgång av KPI-utfall, projektstatus och korrigerande åtgärder.'
          ),
      });
      if (id) {
        setRevTitle('');
        setDecRevId(id);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decRevId || !decText.trim() || busy) return;
    setBusy(true);
    try {
      await addDecision(decRevId, {
        text: decText.trim(),
        owner: decOwner.trim() || 'Production Manager',
        due: decDue,
      });
      setDecText('');
    } finally {
      setBusy(false);
    }
  };

  const handlePrepareMgmt = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await prepareManagementReview();
    } finally {
      setBusy(false);
    }
  };

  // Group visible steps into the 4 intuitive customer phases
  const phaseGroups = useMemo(() => {
    return ONBOARDING_PHASES.map((phase) => {
      const items = visibleSteps.filter((s) => s.phase === phase.id);
      const activeInPhase = activeSteps.filter((s) => s.phase === phase.id);
      const doneInPhase = activeInPhase.filter((s) => stepDoneMap[s.step]).length;
      return {
        phase,
        items,
        activeCount: activeInPhase.length,
        doneCount: doneInPhase,
        isCurrent: items.some((s) => s.step === activeStep),
      };
    }).filter((g) => g.items.length > 0);
  }, [visibleSteps, activeSteps, stepDoneMap, activeStep]);

  const currentPhaseDef =
    ONBOARDING_PHASES.find((p) => p.id === currentStepDef.phase) || ONBOARDING_PHASES[0];

  const selectedActualKpi = kpiById(kpis, actualKpiId);
  const selectedActualStatus = computeKpiStatus(selectedActualKpi);

  const pageTitle = isBlankWorkspace
    ? t('Get Started · Guided Setup', 'Kom igång · Guidad uppstart')
    : t('Setup Guide · Review & Continue', 'Uppstartsguide · Granska & fortsätt');
  const pageSubtitle = isBlankWorkspace
    ? t(
        'Set up your goal management step by step — from workspace basics to approved goals, KPIs, and follow-up.',
        'Sätt upp målstyrningen steg för steg — från grundinställningar till godkända mål, KPI:er och uppföljning.'
      )
    : t(
        'Review setup progress and data links for your active workspace, or start a separate new workspace when needed.',
        'Granska uppstartssteg och datakopplingar i din aktiva arbetsyta, eller starta en ny separat arbetsyta vid behov.'
      );

  return (
    <div
      data-testid="onboarding-page"
      className="space-y-5 sm:space-y-6 min-w-0 max-w-full overflow-x-clip"
    >
      <SectionHeader
        title={pageTitle}
        subtitle={pageSubtitle}
        actions={
          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            {isActualAdmin && (
              <button
                type="button"
                data-testid="onboarding-new-workspace-btn"
                onClick={() => setStarterOpen(true)}
                className="min-h-[40px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>{t('New workspace', 'Ny arbetsyta')}</span>
              </button>
            )}
            {showHeaderJumpAction && (
              <button
                type="button"
                data-testid="onboarding-jump-next-btn"
                onClick={handleJumpToNextStep}
                className="min-h-[40px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-teal-700/35 bg-teal-600/8 px-3 py-1.5 text-xs font-semibold text-teal-900 hover:bg-teal-600/15 dark:border-teal-400/35 dark:bg-teal-400/10 dark:text-teal-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 transition-colors cursor-pointer"
              >
                <Rocket className="w-3.5 h-3.5 shrink-0" />
                <span className="text-left break-words">{headerJumpLabel}</span>
              </button>
            )}
          </div>
        }
      />

      {/* Calm Top Overview: Active Workspace + Separate Setup Progress & Data Quality + 4 Phases */}
      <Card className="p-4 sm:p-5 space-y-4 min-w-0 max-w-full">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Active workspace + Next action */}
          <div className="lg:col-span-7 space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span className="font-mono text-[11px] font-bold uppercase tracking-wide text-teal-700 dark:text-teal-300">
                {t('Active workspace', 'Aktiv arbetsyta')}
              </span>
              <span className="font-bold text-[var(--ink)] break-words">
                {activeWorkspace?.name || 'SafeQMS'}
              </span>
              <span className="text-[var(--muted)]">·</span>
              <span className="font-mono font-semibold text-[var(--ink)]">{tierName}</span>
            </div>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              {isBlankWorkspace
                ? !step1ConfirmedForWorkspace
                  ? t(
                      'Next action: Confirm workspace name, scope, and planning year in Step 1 before adding your first KPI.',
                      'Nästa steg: Bekräfta arbetsyta, scope och planeringsår i Steg 1 innan du lägger till din första KPI.'
                    )
                  : t(
                      `Next action: Step ${firstIncompleteStep} — ${stepTitle(firstIncompleteDef)}.`,
                      `Nästa steg: Steg ${firstIncompleteStep} — ${stepTitle(firstIncompleteDef)}.`
                    )
                : t(
                    `${goals.length} goals · ${kpis.length} KPIs · ${initiatives.length} initiatives in this workspace.`,
                    `${goals.length} mål · ${kpis.length} KPI:er · ${initiatives.length} initiativ i arbetsytan.`
                  )}
            </p>
          </div>

          {/* Separated Metrics: Setup Steps vs Data Quality */}
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
            <div
              data-testid="onboarding-setup-progress"
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 space-y-1 min-w-0"
            >
              <div className="text-[11px] font-semibold text-[var(--muted)]">
                {t('Setup steps', 'Uppstartssteg')}
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono text-sm font-bold tabular-nums text-[var(--ink)]">
                  {completedCount}/{activeSteps.length}
                </span>
                <span className="font-mono text-xs font-semibold tabular-nums text-teal-700 dark:text-teal-300">
                  {progressPct}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-teal-700 dark:bg-teal-500 transition-[width] duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div
              data-testid="onboarding-data-quality"
              className={`rounded-lg border px-3 py-2.5 space-y-1 min-w-0 ${
                dataQualityReport.totalCount > 0
                  ? 'border-amber-500/40 bg-amber-500/8'
                  : 'border-[var(--border)] bg-[var(--bg)]'
              }`}
            >
              <div className="text-[11px] font-semibold text-[var(--muted)]">
                {t('Data quality', 'Datakvalitet')}
              </div>
              {isBlankWorkspace ? (
                <div className="text-xs font-semibold text-[var(--ink)]">
                  {t('Clean workspace', 'Tom arbetsyta')}
                </div>
              ) : dataQualityReport.totalCount > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                    {t(
                      `${dataQualityReport.totalCount} links to review`,
                      `${dataQualityReport.totalCount} kopplingar att granska`
                    )}
                  </span>
                  {isRouteEnabled('matrix', enabledModules) && (
                    <button
                      type="button"
                      onClick={() => navigate('matrix')}
                      className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer shrink-0"
                    >
                      {t('Open', 'Öppna')} →
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  {t('No link issues', 'Inga kopplingsfel')}
                </div>
              )}
              <div className="text-[11px] text-[var(--muted)] leading-snug">
                {isBlankWorkspace
                  ? t('Checked automatically as you add goals', 'Kontrolleras löpande när mål skapas')
                  : dataQualityReport.totalCount > 0
                    ? t('Shown separately from setup progress', 'Visas separat från uppstartssteg')
                    : t('Units, horizons & KPI links aligned', 'Enheter, år och KPI-länkar stämmer')}
              </div>
            </div>
          </div>
        </div>

        {/* 4 Intuitive Phase Tabs */}
        <nav
          aria-label={t('Setup phases', 'Uppstartsfaser')}
          className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-[var(--border)]"
        >
          {phaseGroups.map((pg) => {
            const phaseComplete = pg.activeCount > 0 && pg.doneCount === pg.activeCount;
            return (
              <button
                key={pg.phase.id}
                type="button"
                data-testid={`onboarding-phase-${pg.phase.id}`}
                onClick={() => {
                  const target =
                    pg.items.find((s) => !stepDoneMap[s.step]) || pg.items[0];
                  if (target) setActiveStep(target.step);
                }}
                className={`min-h-[48px] text-left rounded-lg border px-3 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer min-w-0 ${
                  pg.isCurrent
                    ? 'border-teal-700 bg-teal-600/10 dark:border-teal-400 dark:bg-teal-400/12'
                    : 'border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-bold text-[var(--ink)] truncate">
                    {pg.phase.id}. {phaseTitle(pg.phase)}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                      phaseComplete
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-[var(--muted)]'
                    }`}
                  >
                    {pg.doneCount}/{pg.activeCount}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--muted)] truncate mt-0.5">
                  {phaseSubtitle(pg.phase)}
                </div>
              </button>
            );
          })}
        </nav>
      </Card>

      {/* Mobile collapsible toggle for full 12-step list */}
      <div className="xl:hidden flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setShowAllStepsDrawer((v) => !v)}
          aria-expanded={showAllStepsDrawer}
          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
        >
          {showAllStepsDrawer ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          <span>
            {showAllStepsDrawer
              ? t('Hide step list', 'Dölj steglista')
              : t(`Show all steps (${visibleSteps.length})`, `Visa alla steg (${visibleSteps.length})`)}
          </span>
        </button>
        {inactiveStepCount > 0 && (
          <button
            type="button"
            onClick={() => setShowInactiveSteps((prev) => !prev)}
            className="min-h-[40px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            {showInactiveSteps
              ? t(`Hide disabled (${inactiveStepCount})`, `Dölj avstängda (${inactiveStepCount})`)
              : t(`Include disabled (+${inactiveStepCount})`, `Visa avstängda (+${inactiveStepCount})`)}
          </button>
        )}
      </div>

      {/* Main 2-Column Studio */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 items-start min-w-0">
        {/* Left Phase-Grouped Step Rail (always visible on xl, collapsible on smaller viewports) */}
        <aside className={`xl:col-span-4 space-y-4 min-w-0 ${showAllStepsDrawer ? 'block' : 'hidden xl:block'}`}>
          <Card className="p-3.5 space-y-3.5">
            <div className="px-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                {t(`All steps (${visibleSteps.length})`, `Alla steg (${visibleSteps.length})`)}
              </span>
              {inactiveStepCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowInactiveSteps((prev) => !prev)}
                  className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                >
                  {showInactiveSteps
                    ? t('Hide disabled', 'Dölj avstängda')
                    : t(`+${inactiveStepCount} disabled`, `+${inactiveStepCount} avstängda`)}
                </button>
              )}
            </div>

            {phaseGroups.map((pg) => (
              <div key={pg.phase.id} className="space-y-1">
                <div className="px-2 pt-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                  <span>
                    {pg.phase.id}. {phaseTitle(pg.phase)}
                  </span>
                  <span className="font-mono tabular-nums">
                    {pg.doneCount}/{pg.activeCount}
                  </span>
                </div>
                {pg.items.map((item) => {
                  const done = stepDoneMap[item.step];
                  const isCurrent = activeStep === item.step;
                  const enabled = isStepActive(item);
                  return (
                    <button
                      key={item.step}
                      type="button"
                      data-testid={`onboarding-step-btn-${item.step}`}
                      onClick={() => {
                        setActiveStep(item.step);
                        setShowAllStepsDrawer(false);
                      }}
                      className={`w-full min-h-[40px] text-left rounded-lg px-2.5 py-2 transition-colors flex items-center gap-2.5 cursor-pointer ${
                        isCurrent
                          ? 'bg-teal-700 text-white dark:bg-teal-600'
                          : !enabled
                            ? 'hover:bg-[var(--surface-subtle)] text-[var(--muted)] opacity-75'
                            : 'hover:bg-[var(--surface-subtle)] text-[var(--ink)]'
                      }`}
                    >
                      {done ? (
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 ${
                            isCurrent ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        />
                      ) : (
                        <Circle
                          className={`w-4 h-4 shrink-0 ${
                            isCurrent ? 'text-white/80' : 'text-[var(--muted)] opacity-55'
                          }`}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold truncate">
                            {item.step}. {stepShort(item)}
                          </span>
                          <span
                            className={`font-mono text-[10px] shrink-0 ${
                              isCurrent
                                ? 'text-white/90 font-semibold'
                                : !enabled
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : !done && item.step === firstIncompleteStep
                                    ? 'text-teal-700 dark:text-teal-300 font-bold'
                                    : 'text-[var(--muted)]'
                            }`}
                          >
                            {!enabled
                              ? t('Off', 'Av')
                              : done
                                ? t('Done', 'Klar')
                                : item.step === firstIncompleteStep
                                  ? t('Next', 'Nästa')
                                  : t('Pending', 'Kvar')}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
          </Card>
        </aside>

        {/* Right Active Step Panel */}
        <section className="xl:col-span-8 space-y-5 min-w-0 max-w-full">
          <Card className="p-4 sm:p-6 space-y-5 min-w-0 max-w-full">
            {!currentStepEnabled && (
              <div className="rounded-xl border border-amber-600/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-950 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
                <span>
                  <strong>
                    {t(`Module disabled (${tierName}):`, `Modul avstängd (${tierName}):`)}
                  </strong>{' '}
                  {t(
                    'This step belongs to a module that is currently disabled in this workspace.',
                    'Det här steget hör till en modul som inte är aktiverad i denna arbetsyta.'
                  )}
                </span>
                {isActualAdmin && (
                  <button
                    type="button"
                    onClick={() => navigate('settings')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>{t('Enable in Settings', 'Aktivera i Inställningar')}</span>
                  </button>
                )}
              </div>
            )}

            {/* Step Header — Calm, Mobile-Safe, Details Tucked */}
            <div className="space-y-3 border-b border-[var(--border)] pb-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-bold text-teal-700 dark:text-teal-300">
                    {t(`STEP ${String(currentStepDef.step).padStart(2, '0')}`, `STEG ${String(currentStepDef.step).padStart(2, '0')}`)}
                  </span>
                  <span className="text-[var(--muted)]">·</span>
                  <span className="font-semibold text-[var(--muted)]">
                    {phaseTitle(currentPhaseDef)}
                  </span>
                  <span className="text-[var(--muted)]">·</span>
                  <StatusBadge
                    label={
                      !currentStepEnabled
                        ? t('Module off', 'Modul avstängd')
                        : stepDoneMap[currentStepDef.step]
                          ? t('Completed', 'Klar')
                          : t('To do now', 'Att göra nu')
                    }
                    tone={!currentStepEnabled ? 'slate' : stepDoneMap[currentStepDef.step] ? 'green' : 'amber'}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setShowStepDetails((v) => !v)}
                  aria-expanded={showStepDetails}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <span>{t('Details & SOP', 'Detaljer & SOP')}</span>
                  {showStepDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>

              <div className="space-y-1 min-w-0">
                <h2
                  ref={stepHeadingRef}
                  tabIndex={-1}
                  data-testid="onboarding-active-step-heading"
                  className="text-base sm:text-lg font-bold tracking-tight text-[var(--ink)] break-words focus:outline-none"
                >
                  {stepTitle(currentStepDef)}
                </h2>
                <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed break-words">
                  {stepWhyNow(currentStepDef)}
                </p>
              </div>

              {showStepDetails && (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[var(--muted)]">
                    <span>
                      <strong className="text-[var(--ink)]">{t('Responsible role:', 'Ansvarig roll:')}</strong>{' '}
                      {stepResponsible(currentStepDef)}
                    </span>
                    <span>·</span>
                    <span>
                      <strong className="text-[var(--ink)]">{t('Your active role:', 'Din aktiva roll:')}</strong>{' '}
                      {tRole(activeRole)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {isRouteEnabled(currentStepDef.targetRoute, enabledModules) ? (
                      <button
                        type="button"
                        onClick={() => openModuleWithHandHold(currentStepDef.targetRoute)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                      >
                        <span>
                          {t(`Open ${stepModuleName(currentStepDef)}`, `Öppna ${stepModuleName(currentStepDef)}`)}
                        </span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs text-[var(--muted)]">
                        {stepModuleName(currentStepDef)} ({t('disabled', 'avstängd')})
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate('sop', `chapter-${currentStepDef.sopChapter}`)}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span>{t(`SOP Ch. ${currentStepDef.sopChapter}`, `SOP Kap ${currentStepDef.sopChapter}`)}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* ================= STEP 1: WORKSPACE & TEAM ================= */}
            {activeStep === 1 && (
              <div className="space-y-4 min-w-0">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-bold text-[var(--ink)]">
                      <Building2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                      <span>{t('1A. Active workspace', '1A. Aktiv arbetsyta')}</span>
                    </div>
                    <p className="text-xs text-[var(--muted)] leading-relaxed">
                      {t(
                        'Verify that you are working in the right workspace, or switch below. Use "New workspace" above to start a separate customer space.',
                        'Kontrollera att du arbetar i rätt arbetsyta, eller byt nedan. Använd "Ny arbetsyta" ovan för att starta en separat kundarbetsyta.'
                      )}
                    </p>
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-[var(--muted)]">
                        {t('Active workspace', 'Aktiv arbetsyta')}
                      </label>
                      <select
                        value={activeWorkspace?.id || ''}
                        onChange={(e) => switchWorkspace(e.target.value)}
                        className="w-full min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)]"
                      >
                        {workspaces.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-bold text-[var(--ink)]">
                      <Layers className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                      <span>{t('1B. Scope, Plan Year & Team', '1B. Scope, Planeringsår & Team')}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="min-w-0">
                        <label className="block text-[11px] font-semibold text-[var(--muted)] mb-1">
                          {t('Starting scope', 'Start-scope')}
                        </label>
                        <select
                          value={scope}
                          onChange={(e) => setScope(e.target.value)}
                          className="w-full min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold"
                        >
                          {ALL_SCOPES.map((s) => (
                            <option key={s} value={s}>
                              {tScope(s)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label className="block text-[11px] font-semibold text-[var(--muted)] mb-1">
                          {t('Planning year', 'Planeringsår')}
                        </label>
                        {editingOnboardingYear ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={1900}
                              max={2200}
                              autoFocus
                              value={onboardingYearDraft}
                              onChange={(e) => setOnboardingYearDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const clean = onboardingYearDraft.trim();
                                  if (/^\d{4}$/.test(clean) && Number(clean) >= 1900 && Number(clean) <= 2200) {
                                    setYear(clean);
                                  }
                                  setEditingOnboardingYear(false);
                                  setOnboardingYearDraft('');
                                } else if (e.key === 'Escape') {
                                  setEditingOnboardingYear(false);
                                  setOnboardingYearDraft('');
                                }
                              }}
                              className="w-full min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 text-xs font-semibold tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = onboardingYearDraft.trim();
                                if (/^\d{4}$/.test(clean) && Number(clean) >= 1900 && Number(clean) <= 2200) {
                                  setYear(clean);
                                }
                                setEditingOnboardingYear(false);
                                setOnboardingYearDraft('');
                              }}
                              className="min-h-[38px] rounded-lg bg-teal-700 px-2.5 text-xs font-semibold text-white cursor-pointer"
                            >
                              OK
                            </button>
                          </div>
                        ) : (
                          <select
                            value={year}
                            onChange={(e) => {
                              if (e.target.value === '__custom_onboarding_year__') {
                                setOnboardingYearDraft(year);
                                setEditingOnboardingYear(true);
                                return;
                              }
                              setYear(e.target.value);
                            }}
                            className="w-full min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold tabular-nums"
                          >
                            {buildAvailableYears({
                              selectedYear: year,
                              workspaceYear: activeWorkspace?.year,
                              goals,
                              kpis,
                              plans,
                              safetyCross,
                            }).map((y) => (
                              <option key={y} value={y}>
                                {y}
                              </option>
                            ))}
                            <option value="__custom_onboarding_year__">
                              {t('+ Choose year…', '+ Välj år…')}
                            </option>
                          </select>
                        )}
                      </div>
                    </div>
                    <div className="text-[11px] text-[var(--muted)] break-words">
                      {t('ISO standards:', 'ISO-standarder:')}{' '}
                      <strong className="text-[var(--ink)]">
                        {isoStandards.map((s) => s.code).join(' · ') || 'ISO 9001 · 14001 · 45001'}
                      </strong>{' '}
                      · {t('Members:', 'Medlemmar:')}{' '}
                      <strong className="font-mono text-[var(--ink)]">{members.length}</strong>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => openModuleWithHandHold('settings')}
                    className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                  >
                    <span>{t('Invite team in Settings', 'Bjud in team i Inställningar')}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </button>
                  <button
                    type="button"
                    data-testid="onboarding-confirm-step1-btn"
                    onClick={handleConfirmStep1}
                    className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer"
                  >
                    <span>
                      {stepDoneMap[1]
                        ? t('Continue to Step 2', 'Fortsätt till Steg 2')
                        : t('Confirm basics & go to Step 2', 'Bekräfta grundinställningar & gå till Steg 2')}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>
              </div>
            )}

            {/* ================= STEP 2: CREATE FIRST KPI ================= */}
            {activeStep === 2 && (
              <div className="space-y-4">
                <form onSubmit={handleCreateKpi} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-[var(--ink)]">
                      {t('Create KPI definition', 'Skapa ny KPI-definition')}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setKpiName('Overall Equipment Effectiveness (OEE)');
                        setKpiUnit('%');
                        setKpiDir('higher');
                        setKpiTol('2');
                        setKpiTarget('75');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{t('Fill example (OEE %)', 'Fyll i exempel (OEE %)')}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-[var(--muted)] mb-1">
                        {t('KPI name *', 'KPI-namn *')}
                      </label>
                      <input
                        ref={step2KpiInputRef}
                        data-testid="onboarding-step2-kpi-name"
                        type="text"
                        required
                        disabled={!canLeadWrite}
                        value={kpiName}
                        onChange={(e) => setKpiName(e.target.value)}
                        placeholder={t(
                          'e.g. Overall Equipment Effectiveness (OEE) or Changeover Time Line 3',
                          't.ex. Overall Equipment Effectiveness (OEE) eller Ställtid Linje 3'
                        )}
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--muted)] mb-1">
                        {t('Unit', 'Enhet')}
                      </label>
                      <input
                        type="text"
                        disabled={!canLeadWrite}
                        value={kpiUnit}
                        onChange={(e) => setKpiUnit(e.target.value)}
                        placeholder="%, min, h, ppm, SEK"
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--muted)] mb-1">
                        {t('Direction (what is better?)', 'Riktning (vad är bra?)')}
                      </label>
                      <select
                        disabled={!canLeadWrite}
                        value={kpiDir}
                        onChange={(e) => setKpiDir(e.target.value as 'higher' | 'lower' | 'range')}
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                      >
                        <option value="higher">{t('Higher is better', 'Högre är bättre')}</option>
                        <option value="lower">{t('Lower is better', 'Lägre är bättre')}</option>
                        <option value="range">{t('Close to target', 'Nära målvärdet')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--muted)] mb-1">
                        {t('Monthly target (Jan–Dec)', 'Månadsmål (Jan–Dec)')}
                      </label>
                      <input
                        type="number"
                        step="any"
                        disabled={!canLeadWrite}
                        value={kpiTarget}
                        onChange={(e) => setKpiTarget(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--muted)] mb-1">
                        {t('Tolerance (± for At risk)', 'Tolerans (± för gul At risk)')}
                      </label>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        disabled={!canLeadWrite}
                        value={kpiTol}
                        onChange={(e) => setKpiTol(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-mono tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      disabled={!canLeadWrite || busy}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t('Create KPI', 'Skapa KPI')}</span>
                    </button>
                  </div>
                </form>

                {/* Live created KPIs */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-[var(--ink)]">
                    {t(`KPIs in workspace (${kpis.length})`, `KPI:er i arbetsytan (${kpis.length})`)}
                  </div>
                  {kpis.length === 0 ? (
                    <p className="text-xs text-[var(--muted)]">
                      {t(
                        'No KPIs created yet. Create at least one KPI above to link your first goal.',
                        'Inga KPI:er skapade ännu. Skapa minst en KPI ovan för att kunna koppla ditt första mål.'
                      )}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {kpis.map((k) => (
                        <button
                          key={k.id}
                          type="button"
                          onClick={() => openModuleWithHandHold('kpis', k.id)}
                          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs hover:border-teal-600/50 cursor-pointer flex flex-wrap items-center gap-1.5 text-left"
                        >
                          <span className="font-mono font-bold text-teal-700 dark:text-teal-300">{k.id}</span>
                          <span className="font-semibold text-[var(--ink)]">{k.name}</span>
                          <span className="text-[var(--muted)] font-mono">
                            ({k.unit})
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ================= STEP 3: ORGANIZATION STRATEGIC GOAL + ISO 6.2 ================= */}
            {activeStep === 3 && (
              <div className="space-y-4">
                {kpis.length === 0 ? (
                  <div className="rounded-xl border border-amber-600/25 bg-amber-500/8 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-start gap-2 text-[var(--ink)]">
                      <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        {t(
                          'Create at least one KPI in Step 2 first so your strategic goal can be linked and ISO 6.2 ready.',
                          'Skapa först minst en KPI i Steg 2 så att ditt strategiska mål kan kopplas och bli ISO 6.2-redo.'
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveStep(2)}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      {t('Go to Step 2', 'Gå till Steg 2')}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleCreateOrgGoal} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-[var(--ink)]">
                        {t('Create Organization Goal (ISO 6.2)', 'Skapa organisationsmål (ISO 6.2)')}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const startYr = Number(resolveFourDigitYearOrCurrent(year, activeWorkspace?.year));
                          const endYr = String(startYr + 2);
                          setOrgTitle(`Operational Excellence ${startYr}–${endYr}`);
                          setOrgOwner('Executive Management');
                          setOrgBaseline('55');
                          setOrgTarget('75');
                          setOrgWhat(
                            t(
                              'Deploy structured improvement work (SMED, TPM, and daily management) across production.',
                              'Inför strukturerat förbättringsarbete (SMED, TPM och daglig styrning) i hela produktionen.'
                            )
                          );
                          setOrgResources(
                            t(
                              'Executive leadership, site managers, and improvement teams',
                              'Ledningsgrupp, platschefer och förbättringsteam'
                            )
                          );
                          setOrgDue(getDefaultPlanDueDate(endYr));
                          setOrgEval(
                            t(
                              'Monthly KPI tracking in Bowling Chart and quarterly Management Review',
                              'Månadsvis KPI-uppföljning i Bowling Chart samt kvartalsvis Management Review'
                            )
                          );
                          setOrgIsoRef('req-9001-6.2');
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>{t('Fill example (OEE 55% → 75%)', 'Fyll i exempel (OEE 55% → 75%)')}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Strategic goal title *', 'Strategiskt mål (Titel) *')}
                        </label>
                        <input
                          type="text"
                          required
                          disabled={!canGoalCreate}
                          value={orgTitle}
                          onChange={(e) => setOrgTitle(e.target.value)}
                          placeholder={t(
                            'e.g. Operational Excellence — Raise OEE from 55% to 75%',
                            't.ex. Operational Excellence — Öka OEE från 55% till 75%'
                          )}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Owner *', 'Ansvarig ägare *')}
                        </label>
                        <input
                          type="text"
                          required
                          value={orgOwner}
                          onChange={(e) => setOrgOwner(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Linked KPI *', 'Kopplad KPI *')}
                        </label>
                        <select
                          value={orgKpi}
                          onChange={(e) => setOrgKpi(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                        >
                          {kpis.map((k) => (
                            <option key={k.id} value={k.id}>
                              {k.id} · {k.name} ({k.unit})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Baseline', 'Nuläge (Baseline)')}
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={orgBaseline}
                          onChange={(e) => setOrgBaseline(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Multi-year target', 'Långsiktigt mål')}
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={orgTarget}
                          onChange={(e) => setOrgTarget(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('ISO 6.2 · What will be done? *', 'ISO 6.2 · Vad ska göras? *')}
                        </label>
                        <input
                          type="text"
                          required
                          value={orgWhat}
                          onChange={(e) => setOrgWhat(e.target.value)}
                          placeholder={t(
                            'Describe overarching strategy and actions',
                            'Beskriv övergripande strategi och åtgärdsinriktning'
                          )}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('ISO 6.2 · Resources *', 'ISO 6.2 · Resurser *')}
                        </label>
                        <input
                          type="text"
                          required
                          value={orgResources}
                          onChange={(e) => setOrgResources(e.target.value)}
                          placeholder={t(
                            'e.g. Leadership team and improvement engineers',
                            't.ex. Ledningsgrupp och förbättringsteam'
                          )}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('ISO 6.2 · Target date *', 'ISO 6.2 · Slutdatum *')}
                        </label>
                        <input
                          type="date"
                          required
                          value={orgDue}
                          onChange={(e) => setOrgDue(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('ISO 6.2 · How will results be evaluated? *', 'ISO 6.2 · Hur utvärderas resultatet? *')}
                        </label>
                        <input
                          type="text"
                          required
                          value={orgEval}
                          onChange={(e) => setOrgEval(e.target.value)}
                          placeholder={t(
                            'e.g. Monthly Bowling Chart & Management Review',
                            't.ex. Månadsvis Bowling Chart & Management Review'
                          )}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('ISO clause *', 'ISO-krav *')}
                        </label>
                        <select
                          value={orgIsoRef}
                          onChange={(e) => setOrgIsoRef(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                        >
                          {isoStandards.flatMap((std) =>
                            std.requirements.map((r) => (
                              <option key={r.id} value={r.id}>
                                {std.code} §{r.number} · {r.title}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="submit"
                        disabled={!canGoalCreate || busy}
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('Create strategic goal', 'Skapa strategiskt toppmål')}</span>
                      </button>
                    </div>
                  </form>
                )}

                {orgGoals.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[var(--ink)]">
                      {t(`Organization goals (${orgGoals.length})`, `Organisationsmål (${orgGoals.length})`)}
                    </div>
                    <div className="space-y-1.5">
                      {orgGoals.map((g) => {
                        const ready = goalPlanCheck(g, kpis).ready;
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => openModuleWithHandHold('goal', g.id)}
                            className="w-full text-left rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 hover:border-teal-600/50 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <span className="font-mono font-bold text-teal-700 dark:text-teal-300 mr-2">{g.id}</span>
                              <span className="font-semibold text-[var(--ink)]">{g.title}</span>
                              <span className="text-[var(--muted)] ml-2">
                                {g.baseline} → {g.target} {g.unit}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <StatusBadge
                                label={ready ? t('ISO Ready', 'ISO-redo') : t('Incomplete', 'Ofullständig')}
                                tone={ready ? 'green' : 'amber'}
                              />
                              <StatusBadge label={tStatus(g.approval)} />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ================= STEP 4: GOAL CASCADE (SITE -> DEPARTMENT) ================= */}
            {activeStep === 4 && (
              <div className="space-y-4">
                {orgGoals.length === 0 ? (
                  <div className="rounded-xl border border-amber-600/25 bg-amber-500/8 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        {t(
                          'Create an Organization goal in Step 3 before cascading to Site and Department.',
                          'Skapa först ett organisationsmål i Steg 3 innan du bryter ner till anläggning och avdelning.'
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveStep(3)}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      {t('Go to Step 3', 'Gå till Steg 3')}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* 4A: Site Goal */}
                    <form onSubmit={handleCreateSiteGoal} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[var(--ink)]">
                          {t('4A. Create Site Goal (Level 2)', '4A. Skapa anläggningsmål (Nivå 2)')}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSiteTitle(t(`Reach 68% OEE in ${year}`, `Nå 68% OEE under ${year}`));
                            setSiteOwner('Site Manager');
                            setSiteTarget('68');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>{t('Example', 'Exempel')}</span>
                        </button>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Site', 'Anläggning')}
                        </label>
                        <select
                          value={siteLevel}
                          onChange={(e) => setSiteLevel(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                        >
                          {ALL_SCOPES.filter((s) => s.startsWith('Site:')).map((s) => (
                            <option key={s} value={s}>{tScope(s)}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Primary Parent (Organization)', 'Överordnat mål (Organisation)')}
                        </label>
                        <select
                          value={siteParent}
                          onChange={(e) => setSiteParent(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                        >
                          {permittedParents(goals, siteLevel).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.id} · {p.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Site goal title *', 'Anläggningsmålets titel *')}
                        </label>
                        <input
                          type="text"
                          required
                          value={siteTitle}
                          onChange={(e) => setSiteTitle(e.target.value)}
                          placeholder={t(
                            `e.g. Reach 68% OEE in Uppsala ${resolveFourDigitYearOrCurrent(year, activeWorkspace?.year)}`,
                            `t.ex. Nå 68% OEE i Uppsala ${resolveFourDigitYearOrCurrent(year, activeWorkspace?.year)}`
                          )}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block font-semibold text-[var(--muted)] mb-1">
                            {t('Target', 'Målvärde')}
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={siteTarget}
                            onChange={(e) => setSiteTarget(e.target.value)}
                            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-[var(--muted)] mb-1">KPI</label>
                          <select
                            value={siteKpi}
                            onChange={(e) => setSiteKpi(e.target.value)}
                            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 text-xs"
                          >
                            {kpis.map((k) => (
                              <option key={k.id} value={k.id}>{k.id} · {k.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={!canGoalCreate || busy}
                        className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('Create Site Goal', 'Skapa anläggningsmål')}</span>
                      </button>
                    </form>

                    {/* 4B: Department Goal */}
                    <form onSubmit={handleCreateDeptGoal} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[var(--ink)]">
                          {t('4B. Create Department Goal (Level 3)', '4B. Skapa avdelningsmål (Nivå 3)')}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setDeptTitle(
                              t('Reduce changeover losses by 30%', 'Minska omställningsförluster med 30%')
                            );
                            setDeptOwner('Production Manager');
                            setDeptTarget('42');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>{t('Example', 'Exempel')}</span>
                        </button>
                      </div>
                      {siteGoals.length === 0 ? (
                        <p className="text-xs text-[var(--muted)] py-6">
                          {t(
                            'Create a Site Goal on the left (4A) first so you can select it as the Primary Parent here.',
                            'Skapa först ett anläggningsmål till vänster (4A) så kan du välja det som överordnat mål här.'
                          )}
                        </p>
                      ) : (
                        <>
                          <div>
                            <label className="block font-semibold text-[var(--muted)] mb-1">
                              {t('Department', 'Avdelning')}
                            </label>
                            <select
                              value={deptLevel}
                              onChange={(e) => setDeptLevel(e.target.value)}
                              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                            >
                              {ALL_SCOPES.filter((s) => s.startsWith('Department:')).map((s) => (
                                <option key={s} value={s}>{tScope(s)}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block font-semibold text-[var(--muted)] mb-1">
                              {t('Primary Parent (Site)', 'Överordnat mål (Anläggning)')}
                            </label>
                            <select
                              value={deptParent}
                              onChange={(e) => setDeptParent(e.target.value)}
                              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                            >
                              {permittedParents(goals, deptLevel).map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.id} · {p.title} ({tScope(p.level)})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block font-semibold text-[var(--muted)] mb-1">
                              {t('Department goal title *', 'Avdelningsmålets titel *')}
                            </label>
                            <input
                              type="text"
                              required
                              value={deptTitle}
                              onChange={(e) => setDeptTitle(e.target.value)}
                              placeholder={t('e.g. Reduce changeover losses by 30%', 't.ex. Minska omställningsförluster med 30%')}
                              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block font-semibold text-[var(--muted)] mb-1">
                                {t('Target', 'Målvärde')}
                              </label>
                              <input
                                type="number"
                                step="any"
                                value={deptTarget}
                                onChange={(e) => setDeptTarget(e.target.value)}
                                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-mono"
                              />
                            </div>
                            <div>
                              <label className="block font-semibold text-[var(--muted)] mb-1">KPI</label>
                              <select
                                value={deptKpi}
                                onChange={(e) => setDeptKpi(e.target.value)}
                                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 text-xs"
                              >
                                {kpis.map((k) => (
                                  <option key={k.id} value={k.id}>{k.id} · {k.name}</option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <button
                            type="submit"
                            disabled={!canGoalCreate || busy}
                            className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{t('Create Department Goal', 'Skapa avdelningsmål')}</span>
                          </button>
                        </>
                      )}
                    </form>
                  </div>
                )}

                {goals.length > 0 && (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2 text-xs">
                    <div className="font-bold text-[var(--ink)]">
                      {t(`Live Goal Tree (${goals.length} goals)`, `Live-målträd (${goals.length} mål)`)}
                    </div>
                    <div className="space-y-1.5">
                      {orgGoals.map((og) => {
                        const sites = goals.filter((s) => s.parent === og.id);
                        return (
                          <div key={og.id} className="space-y-1">
                            <div className="font-semibold text-[var(--ink)]">
                              <span className="font-mono text-teal-700 dark:text-teal-300 mr-1.5">{og.id}</span>
                              {og.title}{' '}
                              <span className="text-[var(--muted)] font-normal">({tScope('Organization')})</span>
                            </div>
                            {sites.map((sg) => {
                              const depts = goals.filter((d) => d.parent === sg.id);
                              return (
                                <div key={sg.id} className="pl-4 sm:pl-5 border-l border-dashed border-[var(--border-strong)] ml-2 space-y-1">
                                  <div className="text-[var(--ink)]">
                                    <span className="font-mono text-[var(--muted)] mr-1.5">{sg.id}</span>
                                    {sg.title} <span className="text-[var(--muted)]">({tScope(sg.level)})</span>
                                  </div>
                                  {depts.map((dg) => (
                                    <div key={dg.id} className="pl-4 sm:pl-5 border-l border-dashed border-[var(--border-strong)] ml-2 text-[var(--muted)]">
                                      <span className="font-mono mr-1.5">{dg.id}</span>
                                      <span className="text-[var(--ink)]">{dg.title}</span> ({tScope(dg.level)})
                                    </div>
                                  ))}
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ================= STEP 5: CATCHBALL & FORMAL APPROVAL ================= */}
            {activeStep === 5 && (
              <div className="space-y-4">
                {goals.length === 0 ? (
                  <div className="rounded-xl border border-amber-600/25 bg-amber-500/8 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span>
                      {t(
                        'Create goals in Steps 3–4 before running Catchball and formal approval.',
                        'Skapa först mål i Steg 3–4 innan Catchball och formellt godkännande.'
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveStep(3)}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      {t('Go to Step 3', 'Gå till Steg 3')}
                    </button>
                  </div>
                ) : (
                  <>
                    {isActualAdmin && !canApprove && (
                      <div className="rounded-xl border border-amber-600/25 bg-amber-500/8 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="text-[var(--ink)]">
                          <strong>{t('ISO Separation of Duties:', 'ISO-rollseparation:')}</strong>{' '}
                          {t(
                            'Administrator configures the workspace, while formal approval requires General director or QMS auditor.',
                            'Administratör konfigurerar arbetsytan, medan formellt godkännande kräver VD eller Kvalitetschef.'
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setPreviewRole('General director')}
                          className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                        >
                          {t('Switch to General director view', 'Växla till VD-vy')}
                        </button>
                      </div>
                    )}

                    <div className="space-y-2.5">
                      {goals.map((g) => {
                        const cb = catchballs.find((c) => c.goal === g.id && !['Approved', 'Cancelled'].includes(c.status));
                        const pendingAp = approvals.find((a) => a.goal === g.id && a.status === 'Pending');
                        return (
                          <div
                            key={g.id}
                            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-bold text-[var(--muted)]">{g.id}</span>
                                <span className="font-semibold text-[var(--ink)] break-words">{g.title}</span>
                                <StatusBadge label={tStatus(g.approval)} />
                                {cb && <StatusBadge label={`Catchball: ${tStatus(cb.status)}`} tone="teal" />}
                              </div>
                              <div className="text-[11px] text-[var(--muted)]">
                                {tScope(g.level)} · {t('Target:', 'Mål:')} {g.target} {g.unit} · v{g.revision}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {g.approval === 'Approved' ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                                  <CheckCircle2 className="w-4 h-4" />
                                  {t('Formally approved', 'Officiellt godkänt')}
                                </span>
                              ) : pendingAp ? (
                                <div className="w-full space-y-2">
                                  <ApprovalSnapshotDiff
                                    current={
                                      pendingAp.currentSnapshot || {
                                        title: g.title,
                                        horizon: g.horizon,
                                        year: g.year,
                                        endYear: g.endYear,
                                        baseline: g.baseline,
                                        target: g.target,
                                        unit: g.unit,
                                        ownerName: g.owner,
                                        planWhat: g.planWhat,
                                        resources: g.resources,
                                        planDue: g.planDue,
                                        evaluation: g.evaluation,
                                      }
                                    }
                                    proposed={
                                      pendingAp.proposedSnapshot ||
                                      (pendingAp.proposedTarget !== undefined || pendingAp.proposedResources !== undefined
                                        ? {
                                            ...(pendingAp.proposedTarget !== undefined ? { target: pendingAp.proposedTarget } : {}),
                                            ...(pendingAp.proposedResources !== undefined ? { resources: pendingAp.proposedResources } : {}),
                                          }
                                        : undefined)
                                    }
                                    isCurrentComplete={true}
                                    isProposedComplete={Boolean(pendingAp.proposedSnapshot)}
                                    fallbackUnit={g.unit}
                                    goalTitlesById={Object.fromEntries(goals.map((item) => [item.id, item.title]))}
                                  />
                                  {canApprove ? (
                                    <button
                                      type="button"
                                      onClick={() => decideApproval(pendingAp.id, 'Approved')}
                                      className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                                    >
                                      {t(`Approve (${pendingAp.id})`, `Godkänn (${pendingAp.id})`)}
                                    </button>
                                  ) : (
                                    <span className="text-[11px] text-[var(--muted)]">
                                      {t('Awaiting GD / QMS auditor', 'Väntar på VD / Kvalitetschef')}
                                    </span>
                                  )}
                                </div>
                              ) : g.level === 'Organization' ? (
                                <button
                                  type="button"
                                  onClick={() => submitGoal(g.id)}
                                  className="rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700 cursor-pointer"
                                >
                                  {t('Submit for approval', 'Skicka till godkännande')}
                                </button>
                              ) : !cb ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await createCatchball({
                                      goalId: g.id,
                                      target: Number(g.target || 0),
                                      resources: g.resources || t('Regular team resources', 'Ordinarie teamresurser'),
                                      due: g.planDue || `${year}-12-31`,
                                      reason: t(
                                        `Proposed target for ${g.title} per strategic cascade.`,
                                        `Förslag på målnivå för ${g.title} enligt strategisk nedbrytning.`
                                      ),
                                      recipientScope: g.level,
                                    });
                                  }}
                                  className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800 cursor-pointer"
                                >
                                  {t('1. Start Catchball', '1. Starta Catchball')}
                                </button>
                              ) : cb.status === 'Draft' && cbCanAct(cb, 'send', activeRole, goals, initiatives) ? (
                                <button
                                  type="button"
                                  onClick={() => sendCatchball(cb.id)}
                                  className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800 cursor-pointer"
                                >
                                  {t('2. Send proposal', '2. Skicka förslag')}
                                </button>
                              ) : cbCanAct(cb, 'align', activeRole, goals, initiatives) ? (
                                <button
                                  type="button"
                                  onClick={() => alignCatchball(cb.id)}
                                  className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                                >
                                  {t('3. Agree & Align', '3. Enas & bekräfta')}
                                </button>
                              ) : cb.status === 'Aligned' ? (
                                <button
                                  type="button"
                                  onClick={() => submitCatchballForApproval(cb.id)}
                                  className="rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700 cursor-pointer"
                                >
                                  {t('4. Submit for approval', '4. Skicka till godkännande')}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openModuleWithHandHold('catchballitem', cb.id)}
                                  className="rounded-lg border border-[var(--border-strong)] px-3 py-1.5 font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                                >
                                  {t(`Open ${cb.id}`, `Öppna ${cb.id}`)}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {isActualAdmin && activeRole !== actualRole && approvedGoals.length > 0 && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setPreviewRole(actualRole)}
                          className="text-xs font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                        >
                          {t(`Return to ${tRole(actualRole)} role`, `Återgå till rollen ${tRole(actualRole)}`)}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ================= STEP 6: INITIATIVES & SQDC ================= */}
            {activeStep === 6 && (
              <div className="space-y-4">
                {goals.length === 0 ? (
                  <div className="rounded-xl border border-amber-600/25 bg-amber-500/8 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span>
                      {t(
                        'Create at least one goal in Steps 3–4 before adding an improvement initiative.',
                        'Skapa minst ett mål i Steg 3–4 innan du skapar ett förbättringsinitiativ.'
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveStep(3)}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      {t('Go to Step 3', 'Gå till Steg 3')}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleCreateInitiative} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-[var(--ink)]">
                        {t('Create improvement initiative', 'Skapa förbättringsinitiativ')}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setInitTitle(
                            t('SMED Pilot Line 3 · Faster Changeovers', 'SMED-pilot Linje 3 · Snabbare omställningar')
                          );
                          setInitOwner('Production Manager');
                          setInitValueStream(t('Line 3 Packaging · Bottleneck', 'Linje 3 Förpackning · Flaskhals'));
                          setInitBudget('120 000 kr');
                          setInitBottleneck(true);
                          setInitSqdc({ S: 1, Q: 1, D: 2, C: 2 });
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>{t('Fill example (SMED)', 'Fyll i exempel (SMED)')}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Initiative name *', 'Initiativets namn *')}
                        </label>
                        <input
                          type="text"
                          required
                          value={initTitle}
                          onChange={(e) => setInitTitle(e.target.value)}
                          placeholder={t('e.g. SMED pilot on Line 3', 't.ex. SMED-pilot på Linje 3')}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Supports goal *', 'Stöttar mål *')}
                        </label>
                        <select
                          value={initGoal}
                          onChange={(e) => setInitGoal(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-2 text-xs"
                        >
                          {goals.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.id} · {g.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Owner', 'Ansvarig')}
                        </label>
                        <input
                          type="text"
                          value={initOwner}
                          onChange={(e) => setInitOwner(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Value stream / Bottleneck', 'Värdeflöde / Flaskhals')}
                        </label>
                        <input
                          type="text"
                          value={initValueStream}
                          onChange={(e) => setInitValueStream(e.target.value)}
                          placeholder={t('e.g. Line 3 · Capacity bottleneck', 't.ex. Linje 3 · Kapacitetsflaskhals')}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Budget estimate', 'Budgetuppskattning')}
                        </label>
                        <input
                          type="text"
                          value={initBudget}
                          onChange={(e) => setInitBudget(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                      {(['S', 'Q', 'D', 'C'] as const).map((k) => (
                        <div key={k}>
                          <label className="block text-[11px] font-semibold text-[var(--muted)] mb-1">SQDC · {k}</label>
                          <select
                            value={initSqdc[k]}
                            onChange={(e) => setInitSqdc((p) => ({ ...p, [k]: Number(e.target.value) }))}
                            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 text-xs"
                          >
                            <option value={0}>{t('0 · None', '0 · Ingen')}</option>
                            <option value={1}>{t('1 · Secondary', '1 · Sekundär')}</option>
                            <option value={2}>{t('2 · Primary', '2 · Primär')}</option>
                          </select>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={initBottleneck}
                          onChange={(e) => setInitBottleneck(e.target.checked)}
                        />
                        <span>{t('Flag as system bottleneck (TOC)', 'Markera som flaskhals (TOC)')}</span>
                      </label>
                      <button
                        type="submit"
                        disabled={busy}
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('Create initiative', 'Skapa initiativ')}</span>
                      </button>
                    </div>
                  </form>
                )}

                {initiatives.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {initiatives.map((i) => (
                      <button
                        key={i.id}
                        type="button"
                        onClick={() => openModuleWithHandHold('initiative', i.id)}
                        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs hover:border-teal-600/50 cursor-pointer text-left"
                      >
                        <span className="font-mono font-bold text-teal-700 dark:text-teal-300 mr-1.5">{i.id}</span>
                        <span className="font-semibold text-[var(--ink)]">{i.title}</span>
                        <span className="text-[var(--muted)] ml-1.5">→ {i.goal}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ================= STEP 7: X-MATRIX 360° ALIGNMENT ================= */}
            {activeStep === 7 && (
              <div className="space-y-4">
                {initiatives.length === 0 || kpis.length === 0 ? (
                  <div className="rounded-xl border border-amber-600/25 bg-amber-500/8 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span>
                      {t(
                        'You need at least one KPI (Step 2) and one Initiative (Step 6) to link X-Matrix.',
                        'Du behöver minst en KPI (Steg 2) och ett initiativ (Steg 6) för att koppla ihop X-matrisen.'
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveStep(initiatives.length === 0 ? 6 : 2)}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      {t('Go to missing step', 'Gå till saknat steg')}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleLinkXMatrix} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 text-xs">
                    <div className="font-bold text-[var(--ink)]">
                      {t('Link Initiative → KPI & KPI Owner', 'Koppla Initiativ → KPI & KPI-ägare')}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Initiative', 'Initiativ')}
                        </label>
                        <select
                          value={mxInitId}
                          onChange={(e) => setMxInitId(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-2 text-xs"
                        >
                          {initiatives.map((i) => (
                            <option key={i.id} value={i.id}>{i.id} · {i.title}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Impacted KPI', 'KPI som påverkas')}
                        </label>
                        <select
                          value={mxKpiId}
                          onChange={(e) => setMxKpiId(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-2 text-xs"
                        >
                          {kpis.map((k) => (
                            <option key={k.id} value={k.id}>{k.id} · {k.name}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Impact strength', 'Påverkansstyrka')}
                        </label>
                        <select
                          value={mxStrength}
                          onChange={(e) => setMxStrength(Number(e.target.value) as 0.5 | 1 | 2)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-2 text-xs"
                        >
                          <option value={2}>{t('● Strong (Primary)', '● Stark (Primär)')}</option>
                          <option value={1}>{t('◐ Medium (Supporting)', '◐ Medel (Stödjande)')}</option>
                          <option value={0.5}>{t('○ Weak (Indirect)', '○ Svag (Indirekt)')}</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border)]">
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Cross-functional KPI owner', 'KPI-ägare')}
                        </label>
                        <input
                          type="text"
                          value={mxOwnerName}
                          onChange={(e) => setMxOwnerName(e.target.value)}
                          placeholder={t('e.g. Production Manager', 't.ex. Production Manager')}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Ownership level', 'Ägarskapsnivå')}
                        </label>
                        <select
                          value={mxOwnerStrength}
                          onChange={(e) => setMxOwnerStrength(Number(e.target.value) as 1 | 2)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-2 text-xs"
                        >
                          <option value={2}>{t('● Primary Owner', '● Huvudägare')}</option>
                          <option value={1}>{t('◐ Supporting Owner', '◐ Medansvarig')}</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-[var(--muted)]">
                        {t('Active links:', 'Aktiva kopplingar:')} <strong>{initToKpiLinks.length}</strong>{' '}
                        {t('Init→KPI', 'Initiativ→KPI')} · <strong>{activeKpiOwners.length}</strong>{' '}
                        {t('KPI owners', 'KPI-ägare')}
                      </span>
                      <button
                        type="submit"
                        disabled={busy}
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 cursor-pointer"
                      >
                        <span>{t('Save X-Matrix link', 'Spara X-matris-koppling')}</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* ================= STEP 8: PROJECT A3, 5-WHY & TASKS ================= */}
            {activeStep === 8 && (
              <div className="space-y-4">
                {initiatives.length === 0 ? (
                  <div className="rounded-xl border border-amber-600/25 bg-amber-500/8 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span>
                      {t(
                        'Create an initiative in Step 6 first so Project A3 can link directly under it.',
                        'Skapa först ett initiativ i Steg 6 så kan Projekt A3 kopplas direkt under det.'
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveStep(6)}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      {t('Go to Step 6', 'Gå till Steg 6')}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* 8A: Project A3 */}
                    <form onSubmit={handleCreateProjectA3} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[var(--ink)]">
                          {t('8A. Create Project A3 + 5-Why', '8A. Skapa Projekt A3 + 5-Why')}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setProjTitle(t('SMED Line 3 · Standardized Changeover', 'SMED Linje 3 · Standardiserad omställning'));
                            setProjOwner('Process Engineer');
                            setProjTier('Full A3');
                            setProjProblem(
                              t(
                                'Changeovers on Line 3 average 60 minutes and cause 18% lost production time.',
                                'Omställningar på Linje 3 tar i snitt 60 minuter och orsakar 18% förlorad produktionstid.'
                              )
                            );
                            setProjCurrent(t('60 min/setup · tools missing at line', '60 min/ställ · verktyg saknas vid linjen'));
                            setProjTargetText(t('≤ 42 min/setup (-30%) by Q3', '≤ 42 min/ställ (-30%) senast Q3'));
                            setProjRoot(t('External prep starts only after machine stops.', 'Externa förberedelser görs först efter maskinstopp.'));
                            setProjCounter(t('Standard tool cart + SMED pre-stop checklist.', 'Standardiserad verktygsvagn + SMED-checklista före stopp.'));
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>{t('Example', 'Exempel')}</span>
                        </button>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Initiative', 'Initiativ')}
                        </label>
                        <select
                          value={projInit}
                          onChange={(e) => setProjInit(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                        >
                          {initiatives.map((i) => (
                            <option key={i.id} value={i.id}>{i.id} · {i.title}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Project title *', 'Projekttitel *')}
                        </label>
                        <input
                          type="text"
                          required
                          value={projTitle}
                          onChange={(e) => setProjTitle(e.target.value)}
                          placeholder={t('e.g. SMED Line 3', 't.ex. SMED Linje 3')}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block font-semibold text-[var(--muted)] mb-1">
                            {t('Project leader', 'Projektledare')}
                          </label>
                          <input
                            type="text"
                            value={projOwner}
                            onChange={(e) => setProjOwner(e.target.value)}
                            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-[var(--muted)] mb-1">
                            {t('Depth (Tier)', 'Djup (Nivå)')}
                          </label>
                          <select
                            value={projTier}
                            onChange={(e) => setProjTier(e.target.value as EscalationTier)}
                            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 text-xs"
                          >
                            <option value="Full A3">Full A3</option>
                            <option value="5-Why">5-Why</option>
                            <option value="Direct Fix">Direct Fix</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Problem & Root cause', 'Problem & Rotorsak')}
                        </label>
                        <textarea
                          rows={2}
                          value={projProblem}
                          onChange={(e) => setProjProblem(e.target.value)}
                          placeholder={t('What is the problem and root cause?', 'Vad är problemet och dess rotorsak?')}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('Create Project A3', 'Skapa Projekt A3')}</span>
                      </button>
                    </form>

                    {/* 8B: Project Tasks */}
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 text-xs">
                      <div className="font-bold text-[var(--ink)]">
                        {t(`8B. Add concrete tasks (${tasks.length})`, `8B. Lägg till uppgifter (${tasks.length})`)}
                      </div>
                      {projects.length === 0 ? (
                        <p className="text-xs text-[var(--muted)] py-6">
                          {t(
                            'Create your Project A3 on the left (8A) first to add tasks and track automatic progress.',
                            'Skapa först ditt Projekt A3 till vänster (8A) för att lägga till uppgifter och se automatisk progress.'
                          )}
                        </p>
                      ) : (
                        <>
                          <form onSubmit={handleAddTask} className="space-y-2.5">
                            <div>
                              <label className="block font-semibold text-[var(--muted)] mb-1">
                                {t('Project A3', 'Projekt A3')}
                              </label>
                              <select
                                value={taskProjId}
                                onChange={(e) => setTaskProjId(e.target.value)}
                                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                              >
                                {projects.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.id} · {p.title} ({p.progress}%)
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="flex flex-wrap sm:flex-nowrap gap-2">
                              <input
                                type="text"
                                required
                                value={taskTitle}
                                onChange={(e) => setTaskTitle(e.target.value)}
                                placeholder={t('e.g. Build SMED cart & label tools', 't.ex. Bygg SMED-vagn & märk verktyg')}
                                className="min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                              />
                              <button
                                type="submit"
                                disabled={busy}
                                className="min-h-[36px] rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800 cursor-pointer shrink-0"
                              >
                                {t('+ Task', '+ Uppgift')}
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setTaskTitle(
                                  t(
                                    'Standardize external tool preparation on Line 3',
                                    'Standardisera extern verktygsförberedelse på Linje 3'
                                  )
                                )
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>{t('Fill example task', 'Fyll i exempeluppgift')}</span>
                            </button>
                          </form>

                          {tasks.length > 0 && (
                            <div className="space-y-1.5 pt-2 border-t border-[var(--border)] max-h-40 overflow-y-auto">
                              {tasks.slice(0, 6).map((tk) => (
                                <div key={tk.id} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5">
                                  <span className="truncate font-medium text-[var(--ink)]">
                                    <span className="font-mono text-[var(--muted)] mr-1">{tk.id}</span>
                                    {tk.title}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => toggleTaskStatus(tk.id)}
                                    className="cursor-pointer shrink-0"
                                  >
                                    <StatusBadge label={tStatus(tk.status)} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ================= STEP 9: DAILY BOARD TIER 1-3 ================= */}
            {activeStep === 9 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3">
                  <div className="font-bold text-[var(--ink)]">
                    {t('9A. Log today’s Safety Cross', '9A. Logga dagens Safety Cross')}
                  </div>
                  <p className="text-[var(--muted)] leading-relaxed">
                    {t(
                      'Log today’s Safety & Quality Cross status (Green = OK · Yellow = Near miss · Red = Incident).',
                      'Registrera dagens status på Safety & Quality Cross (Grön = OK · Gul = Tillbud · Röd = Olycka/Avvikelse).'
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      const day = Math.min(28, new Date().getDate());
                      await toggleSafetyDay(scope, `${year}-01`, day);
                      toast(
                        t('Today’s Safety Cross status updated', 'Dagens Safety Cross-status uppdaterad'),
                        'success'
                      );
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>{t(`Mark day (${tScope(scope)})`, `Markera dag (${tScope(scope)})`)}</span>
                  </button>
                  <div className="text-[11px] text-[var(--muted)]">
                    {t('Status:', 'Status:')}{' '}
                    {hasSafetyEntry
                      ? t('At least one day logged ✓', 'Minst en dag registrerad ✓')
                      : t('No day logged yet', 'Ingen dag registrerad ännu')}
                  </div>
                </div>

                <form onSubmit={handleCreatePulseCard} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--ink)]">
                      {t('9B. Create Daily Pulse Card', '9B. Skapa dagligt pulskort')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPulseTitle(
                          t('Label sensor drift on Line 3 — quick adjustment', 'Sensorfel vid etikettering Linje 3 — snabbjustering')
                        );
                        setPulseRoute('Direct fix');
                        setPulseOwner('Team Leader');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{t('Example', 'Exempel')}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={pulseTitle}
                    onChange={(e) => setPulseTitle(e.target.value)}
                    placeholder={t('Describe today’s deviation or task...', 'Beskriv dagens avvikelse eller uppgift...')}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={pulseRoute}
                      onChange={(e) => setPulseRoute(e.target.value as PulseCard['routeType'])}
                      className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                    >
                      <option value="Direct fix">{t('Direct fix', 'Snabbåtgärd')}</option>
                      <option value="A3">A3</option>
                      <option value="Escalate">{t('Escalate', 'Eskalera')}</option>
                    </select>
                    <input
                      type="text"
                      value={pulseOwner}
                      onChange={(e) => setPulseOwner(e.target.value)}
                      placeholder={t('Owner', 'Ansvarig')}
                      className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t('Create Pulse Card', 'Skapa pulskort')}</span>
                  </button>
                </form>
              </div>
            )}

            {/* ================= STEP 10: KPI ACTUALS & BOWLING CHART ================= */}
            {activeStep === 10 && (
              <div className="space-y-4">
                {kpis.length === 0 ? (
                  <div className="rounded-xl border border-amber-600/25 bg-amber-500/8 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span>
                      {t(
                        'Create a KPI in Step 2 first before logging monthly actuals.',
                        'Skapa först en KPI i Steg 2 innan du registrerar månadsutfall.'
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveStep(2)}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      {t('Go to Step 2', 'Gå till Steg 2')}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSaveKpiMonth} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[var(--ink)]">
                        {t('Log monthly actual in Bowling Chart', 'Mata in månadsutfall i Bowling Chart')}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setActualMonthIdx(0);
                          setActualTargetVal('56');
                          setActualVal('55');
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>{t('Fill Jan example (55 vs target 56)', 'Fyll i Jan-exempel (55 mot mål 56)')}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Select KPI', 'Välj KPI')}
                        </label>
                        <select
                          value={actualKpiId}
                          onChange={(e) => setActualKpiId(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-2 text-xs"
                        >
                          {kpis.map((k) => (
                            <option key={k.id} value={k.id}>{k.id} · {k.name} ({k.unit})</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t(`Month (${year})`, `Månad (${year})`)}
                        </label>
                        <select
                          value={actualMonthIdx}
                          onChange={(e) => setActualMonthIdx(Number(e.target.value))}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-2 text-xs"
                        >
                          {Array.from({ length: 12 }, (_, idx) => (
                            <option key={idx} value={idx}>
                              {tMonth(idx)} {year}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Monthly target', 'Månadsmål')}
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={actualTargetVal}
                          onChange={(e) => setActualTargetVal(e.target.value)}
                          placeholder={String(selectedActualKpi?.targets[actualMonthIdx] ?? '')}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-2 text-xs font-mono tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div className="w-full sm:w-48">
                        <label className="block font-semibold text-[var(--muted)] mb-1">
                          {t('Actual value *', 'Faktiskt utfall *')}
                        </label>
                        <input
                          type="number"
                          step="any"
                          required
                          value={actualVal}
                          onChange={(e) => setActualVal(e.target.value)}
                          placeholder={t('Enter measured value', 'Ange uppmätt värde')}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-mono tabular-nums"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 cursor-pointer"
                      >
                        <span>{t('Save monthly actual', 'Spara månadsutfall')}</span>
                      </button>
                    </div>

                    {selectedActualKpi && (
                      <div className="pt-2 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-[var(--muted)]">
                          {t('KPI status:', 'KPI-status:')}{' '}
                          <StatusBadge label={tStatus(selectedActualStatus.label)} />
                        </span>
                        <span className="font-mono text-[var(--ink)] tabular-nums">
                          {t('Latest:', 'Senaste:')} {selectedActualStatus.actual ?? '—'} / {t('Target:', 'Mål:')}{' '}
                          {selectedActualStatus.target ?? '—'} {selectedActualKpi.unit}
                        </span>
                      </div>
                    )}
                  </form>
                )}
              </div>
            )}

            {/* ================= STEP 11: PDCA REVIEW & DECISION ================= */}
            {activeStep === 11 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <form onSubmit={handleCreateReview} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--ink)]">
                      {t('11A. Create PDCA Review', '11A. Skapa PDCA-uppföljning')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setRevTitle(t(`Monthly PDCA Review · ${tScope(scope)}`, `Månadsuppföljning PDCA · ${tScope(scope)}`));
                        setRevNotes(
                          t(
                            'Review of KPI deviations and corrective actions to secure the OEE target.',
                            'Genomgång av KPI-avvikelser och åtgärder för att säkra OEE-målet.'
                          )
                        );
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{t('Example', 'Exempel')}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={revTitle}
                    onChange={(e) => setRevTitle(e.target.value)}
                    placeholder={t('e.g. Monthly PDCA Review Q1', 't.ex. Månadsuppföljning PDCA Q1')}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                  />
                  <textarea
                    rows={2}
                    value={revNotes}
                    onChange={(e) => setRevNotes(e.target.value)}
                    placeholder={t('Summary of deviations and causes...', 'Sammanfattning av avvikelser och orsaker...')}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t('Create PDCA Review', 'Skapa PDCA-uppföljning')}</span>
                  </button>
                </form>

                <form onSubmit={handleAddDecision} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--ink)]">
                      {t('11B. Record traceable decision', '11B. Dokumentera beslut')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDecText(
                          t(
                            'Run focused SMED workshop on Line 3 and follow up changeover time daily for 2 weeks.',
                            'Genomför extra SMED-workshop på Linje 3 och följ upp ställtid dagligen i 2 veckor.'
                          )
                        );
                        setDecOwner('Production Manager');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{t('Example', 'Exempel')}</span>
                    </button>
                  </div>
                  {reviews.length === 0 ? (
                    <p className="text-[var(--muted)] py-5">
                      {t('Create a PDCA Review on the left (11A) first.', 'Skapa först en PDCA-uppföljning till vänster (11A).')}
                    </p>
                  ) : (
                    <>
                      <select
                        value={decRevId}
                        onChange={(e) => setDecRevId(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                      >
                        {reviews.map((r) => (
                          <option key={r.id} value={r.id}>{r.id} · {r.title}</option>
                        ))}
                      </select>
                      <input
                        type="text"
                        required
                        value={decText}
                        onChange={(e) => setDecText(e.target.value)}
                        placeholder={t('Corrective decision...', 'Korrigerande beslut...')}
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={decOwner}
                          onChange={(e) => setDecOwner(e.target.value)}
                          placeholder={t('Owner', 'Ansvarig')}
                          className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="date"
                          value={decDue}
                          onChange={(e) => setDecDue(e.target.value)}
                          className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('Add PDCA decision', 'Lägg till PDCA-beslut')}</span>
                      </button>
                    </>
                  )}
                </form>
              </div>
            )}

            {/* ================= STEP 12: MANAGEMENT REVIEW & ISO EVIDENCE ================= */}
            {activeStep === 12 && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-1">
                    <div className="text-[11px] text-[var(--muted)] font-semibold uppercase">
                      {t('ISO 6.2 Planning Ready', 'ISO 6.2 Planeringskompletta')}
                    </div>
                    <div className="font-mono text-lg font-bold tabular-nums text-[var(--ink)]">
                      {goals.filter((g) => goalPlanCheck(g, kpis).ready).length} / {goals.length}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-1">
                    <div className="text-[11px] text-[var(--muted)] font-semibold uppercase">
                      {t('Approved Goals', 'Godkända mål')}
                    </div>
                    <div className="font-mono text-lg font-bold tabular-nums text-[var(--ink)]">
                      {approvedGoals.length} / {goals.length}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-1">
                    <div className="text-[11px] text-[var(--muted)] font-semibold uppercase">
                      {t('PDCA & Mgmt Reviews', 'PDCA & Genomgångar')}
                    </div>
                    <div className="font-mono text-lg font-bold tabular-nums text-[var(--ink)]">
                      {reviews.length}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3">
                  <div className="font-bold text-[var(--ink)]">
                    {t('Close the strategic loop (ISO 9.3 & Audit)', 'Slut den strategiska loopen (ISO 9.3 & Revision)')}
                  </div>
                  <p className="text-[var(--muted)] leading-relaxed">
                    {t(
                      'Generate a formal Management Review from live workspace data, then open Audit Evidence Pack to inspect or export audit documentation.',
                      'Sammanställ en formell ledningsgenomgång från arbetsytans data och öppna sedan Revisionspaketet för att granska eller exportera revisionsunderlag.'
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={busy || !canLeadWrite}
                      onClick={handlePrepareMgmt}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 cursor-pointer"
                    >
                      <Award className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('Generate Management Review (ISO 9.3)', 'Generera Ledningens genomgång (ISO 9.3)')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openModuleWithHandHold('iso')}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                    >
                      <span>{t('Open ISO Compliance', 'Öppna ISO-efterlevnad')}</span>
                      <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openModuleWithHandHold('evidence')}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('Open Audit Evidence Pack', 'Öppna Revisionspaket')}</span>
                    </button>
                  </div>
                </div>

                {completedCount === activeSteps.length && (
                  <div
                    className={`rounded-xl border p-4 flex items-start gap-3 text-xs ${
                      dataQualityReport.totalCount > 0
                        ? 'border-amber-500/40 bg-amber-500/10'
                        : 'border-emerald-600/30 bg-emerald-500/10'
                    }`}
                  >
                    {dataQualityReport.totalCount > 0 ? (
                      <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1">
                      <div className="font-bold text-[var(--ink)]">
                        {dataQualityReport.totalCount > 0
                          ? t(
                              `All ${activeSteps.length} setup steps completed — ${dataQualityReport.totalCount} data links still need review`,
                              `Alla ${activeSteps.length} uppstartssteg klara — ${dataQualityReport.totalCount} datakopplingar behöver fortfarande granskas`
                            )
                          : t(
                              `All ${activeSteps.length} setup steps completed!`,
                              `Alla ${activeSteps.length} uppstartssteg i arbetsytan är klara!`
                            )}
                      </div>
                      <p className="text-[var(--muted)] leading-relaxed">
                        {dataQualityReport.totalCount > 0
                          ? t(
                              'Review unit mismatches, shared KPI series, and goal horizons in X-Matrix before treating the workspace as fully clean.',
                              'Granska enhetskonflikter, gemensamma KPI-serier och tidshorisonter i X-matrisen innan arbetsytan bedöms som helt genomgången.'
                            )
                          : t(
                              `Workspace ${activeWorkspace?.name || ''} is configured under ${tierName} and ready for daily use.`,
                              `Arbetsytan ${activeWorkspace?.name || ''} är uppsatt enligt ${tierName} och redo för det dagliga arbetet.`
                            )}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Step Bottom Navigation */}
            <div className="pt-4 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={currentVisibleIdx <= 0}
                onClick={() =>
                  currentVisibleIdx > 0 && setActiveStep(visibleSteps[currentVisibleIdx - 1].step)
                }
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-40 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>{t('Previous', 'Föregående')}</span>
              </button>

              <span className="font-mono text-xs text-[var(--muted)] tabular-nums">
                {t(
                  `Step ${Math.max(1, currentVisibleIdx + 1)} of ${visibleSteps.length}`,
                  `Steg ${Math.max(1, currentVisibleIdx + 1)} av ${visibleSteps.length}`
                )}
              </span>

              {currentVisibleIdx >= 0 && currentVisibleIdx < visibleSteps.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setActiveStep(visibleSteps[currentVisibleIdx + 1].step)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <span>
                    {t(
                      `Next: ${stepShort(visibleSteps[currentVisibleIdx + 1])}`,
                      `Nästa: ${stepShort(visibleSteps[currentVisibleIdx + 1])}`
                    )}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate('myfocus')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('Go to My Focus', 'Gå till Mitt fokus')}</span>
                </button>
              )}
            </div>
          </Card>
        </section>
      </div>

      <WorkspaceStarterModal
        open={starterOpen}
        onClose={() => setStarterOpen(false)}
      />
    </div>
  );
};
