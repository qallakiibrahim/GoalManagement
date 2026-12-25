import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Lock,
  MessageSquareMore,
  Plus,
  Send,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  InjectedHierarchyGoal,
  InjectedHierarchyKpiSeries,
  useWorkspace,
} from '../../context/WorkspaceDataContext';
import type {
  ApprovedGoalSnapshot,
  CatchballThread,
  GoalApproval,
  GoalHorizon,
  GoalProposedSnapshot,
  Initiative,
} from '../../types/safeqms';
import {
  buildOrgHierarchyIndex,
  getUnitAncestors,
  getUnitBreadcrumb,
  isOrgWideRole,
} from '../../domain/orgHierarchy';
import {
  type MatrixCompletenessCheck,
  type MatrixEditorStep,
  validateExplicitKpiBinding,
  validateGoalParentLink,
  validateStrategicAlignmentLink,
} from '../../domain/planningModel';
import {
  analyzeGoalKpiTargetAlignment,
  formatGoalPeriodLabel,
  formatMonthName,
  formatPeriodLabel,
  getDefaultCatchballDueDate,
  getDefaultPlanDueDate,
  hasStrictUnitMismatch,
  hasUnitLabelVariance,
  isStrategicOrMultiYearGoal,
  parseDecimalInput,
  resolveFirstEditableFutureMonth,
  resolveFourDigitYearOrCurrent,
} from '../../domain/reportingPeriod';
import { parseLegacyGoalHorizon } from '../../domain/sharedHierarchyBridge';
import { cbCanAct, cbCanRead, cbTurn, visibleInitiative, xm3Data } from '../../domain/syncEngine';
import { StatusBadge } from './Badge';

export type XMatrixEditorMode = 'guided' | 'direct';

export interface XMatrixEditorPanelProps {
  open: boolean;
  onClose: () => void;
  initialStep?: MatrixEditorStep;
  initialGoalId?: string;
  initialSeriesId?: string;
  initialInitiativeId?: string;
  initialTab?: 'editor' | 'catchball';
  activeChecks?: MatrixCompletenessCheck[];
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

const STEP_LABELS: Record<MatrixEditorStep, { en: string; sv: string }> = {
  1: { en: 'Strategy', sv: 'Strategi' },
  2: { en: 'Annual Goal', sv: 'Årsmål' },
  3: { en: 'Initiative', sv: 'Initiativ' },
  4: { en: 'KPI', sv: 'KPI' },
  5: { en: 'Owner & Review', sv: 'Ägare & Granskning' },
};

const CONTROLLED_FIELD_META: ReadonlyArray<{
  key: keyof GoalProposedSnapshot;
  en: string;
  sv: string;
}> = [
  { key: 'title', en: 'Title', sv: 'Titel' },
  { key: 'target', en: 'Target', sv: 'Målvärde' },
  { key: 'baseline', en: 'Baseline', sv: 'Baslinje' },
  { key: 'unit', en: 'Unit', sv: 'Enhet' },
  { key: 'ownerName', en: 'Owner', sv: 'Ägare' },
  { key: 'resources', en: 'Resources', sv: 'Resurser' },
  { key: 'planWhat', en: 'Implementation plan', sv: 'Genomförandeplan' },
  { key: 'planDue', en: 'Due date', sv: 'Måldatum' },
  { key: 'evaluation', en: 'Evaluation method', sv: 'Utvärderingsmetod' },
  { key: 'horizon', en: 'Horizon', sv: 'Tidshorisont' },
  { key: 'year', en: 'Year', sv: 'Planår' },
  { key: 'endYear', en: 'End year', sv: 'Slutår' },
  { key: 'parentGoalId', en: 'Parent goal', sv: 'Överordnat mål' },
  { key: 'alignedStrategyGoalId', en: 'Aligned strategy', sv: 'Strategiskt mål' },
  { key: 'kpiSeriesId', en: 'Linked KPI', sv: 'Kopplad KPI' },
  { key: 'kpiDefinitionId', en: 'KPI definition', sv: 'KPI-definition' },
  { key: 'isPrivate', en: 'Private goal', sv: 'Privat mål' },
];

function isEmptyControlled(val: unknown): boolean {
  return val === undefined || val === null || val === '';
}

export const HistoricalApprovalMeta: React.FC<{
  snapshot?: ApprovedGoalSnapshot | GoalApproval['approvedSnapshot'] | null;
  testId?: string;
}> = ({ snapshot, testId }) => {
  const { t } = useLanguage();
  const approvedBy = snapshot?.approvedBy?.trim() || undefined;
  const approvedAt = snapshot?.approvedAt?.trim() || undefined;
  const isVerified =
    snapshot?.provenance === 'verified_approval' && Boolean(approvedBy) && Boolean(approvedAt);
  const isImported = snapshot?.provenance === 'imported';
  const notRecorded = t('Not recorded', 'Ej dokumenterat');

  return (
    <div
      data-testid={testId}
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] leading-snug"
    >
      <span
        className={`inline-flex items-center rounded px-1.5 py-0.5 font-semibold border ${
          isVerified
            ? 'border-emerald-600/30 bg-emerald-600/10 text-emerald-900 dark:text-emerald-200'
            : 'border-amber-600/35 bg-amber-500/10 text-amber-950 dark:text-amber-200'
        }`}
      >
        {isVerified
          ? t('Verified formal approval', 'Verifierat formellt godkännande')
          : isImported
            ? t('Imported historical record', 'Importerad historisk post')
            : t('Reconstructed historical record', 'Rekonstruerad historisk post')}
      </span>
      <span className="opacity-85">
        {t('Approved by', 'Godkänd av')}: <strong>{approvedBy || notRecorded}</strong>
      </span>
      <span className="opacity-85">
        {t('Approved date', 'Godkänd datum')}: <strong>{approvedAt || notRecorded}</strong>
      </span>
    </div>
  );
};

export interface ApprovalSnapshotDiffProps {
  current?: Partial<GoalProposedSnapshot> | null;
  proposed?: Partial<GoalProposedSnapshot> | null;
  isCurrentComplete?: boolean;
  isProposedComplete?: boolean;
  fallbackUnit?: string;
  goalTitlesById?: Record<string, string>;
  kpiLabelsById?: Record<string, string>;
  testId?: string;
}

export const ApprovalSnapshotDiff: React.FC<ApprovalSnapshotDiffProps> = ({
  current,
  proposed,
  isCurrentComplete = true,
  isProposedComplete = true,
  fallbackUnit = '',
  goalTitlesById = {},
  kpiLabelsById = {},
  testId,
}) => {
  const { lang, t } = useLanguage();
  const notRecorded = t('Not recorded', 'Ej dokumenterat');

  const formatFieldVal = (
    key: keyof GoalProposedSnapshot,
    val: unknown,
    side: 'current' | 'proposed'
  ): string => {
    if (isEmptyControlled(val)) return '';
    if (key === 'horizon') {
      return val === 'strategic'
        ? t('Strategic', 'Strategiskt')
        : t('Annual goal', 'Årsmål');
    }
    if (key === 'isPrivate') {
      return val ? t('Yes', 'Ja') : t('No', 'Nej');
    }
    if (key === 'target' || key === 'baseline') {
      // STRICT UNIT ISOLATION: always display each value with its own snapshot's unit.
      // Never borrow the other snapshot's unit, and never apply a fallback unit to an incomplete snapshot.
      const ownUnit = side === 'current' ? current?.unit : proposed?.unit;
      const isSideComplete = side === 'current' ? isCurrentComplete : isProposedComplete;
      const unitLabel = ownUnit || (isSideComplete ? fallbackUnit : '');
      if (unitLabel) return `${String(val)} ${unitLabel}`;
      if (!isSideComplete) {
        return `${String(val)} (${t('unit not recorded', 'enhet ej dokumenterad')})`;
      }
      return String(val);
    }
    if (key === 'parentGoalId' || key === 'alignedStrategyGoalId') {
      return goalTitlesById[String(val)] || String(val);
    }
    if (key === 'kpiSeriesId') {
      return kpiLabelsById[String(val)] || String(val);
    }
    return String(val);
  };

  const rows = CONTROLLED_FIELD_META.map((meta) => {
    const rawCurr = current?.[meta.key];
    const rawProp = proposed?.[meta.key];
    const hasCurr = !isEmptyControlled(rawCurr);
    const hasProp = !isEmptyControlled(rawProp);
    if (!hasCurr && !hasProp) return null;

    let status: 'unchanged' | 'changed' | 'added' | 'removed' | 'not_recorded';
    if (hasCurr && !hasProp) {
      status = isProposedComplete ? 'removed' : 'not_recorded';
    } else if (!hasCurr && hasProp) {
      status = isCurrentComplete ? 'added' : 'not_recorded';
    } else if (rawCurr !== rawProp) {
      status = 'changed';
    } else {
      status = 'unchanged';
    }

    return {
      ...meta,
      status,
      hasCurr,
      hasProp,
      currText: hasCurr ? formatFieldVal(meta.key, rawCurr, 'current') : '',
      propText: hasProp ? formatFieldVal(meta.key, rawProp, 'proposed') : '',
    };
  }).filter((r): r is NonNullable<typeof r> => r !== null);

  if (rows.length === 0 && isProposedComplete) return null;

  const changedCount = rows.filter((r) => r.status === 'changed').length;
  const addedCount = rows.filter((r) => r.status === 'added').length;
  const removedCount = rows.filter((r) => r.status === 'removed').length;
  const notRecordedCount = rows.filter((r) => r.status === 'not_recorded').length;
  const unchangedCount = rows.filter((r) => r.status === 'unchanged').length;

  return (
    <div data-testid={testId} className="space-y-1.5 w-full min-w-0">
      {!isProposedComplete && (
        <div
          data-testid={testId ? `${testId}-legacy-notice` : undefined}
          className="rounded border border-amber-600/35 bg-amber-500/10 px-2.5 py-1.5 text-[10px] font-medium text-amber-950 dark:text-amber-200"
        >
          {t(
            'Legacy approval record without a complete snapshot — missing fields are shown as "Not recorded" (not as removed).',
            'Äldre godkännandepost utan fullständig snapshot — saknade fält visas som "Ej dokumenterat" (inte som borttagna).'
          )}
        </div>
      )}

      {rows.length > 0 && (
        <>
          <div className="text-[10px] font-medium text-[var(--muted)] flex flex-wrap gap-x-2 gap-y-0.5">
            {changedCount > 0 && (
              <span className="text-amber-800 dark:text-amber-300 font-semibold">
                {changedCount} {t('changed', 'ändrade')}
              </span>
            )}
            {addedCount > 0 && (
              <span className="text-emerald-800 dark:text-emerald-300 font-semibold">
                {addedCount} {t('added', 'tillagda')}
              </span>
            )}
            {removedCount > 0 && (
              <span className="text-rose-800 dark:text-rose-300 font-semibold">
                {removedCount} {t('removed', 'borttagna')}
              </span>
            )}
            {notRecordedCount > 0 && (
              <span className="text-slate-700 dark:text-slate-300 font-semibold">
                {notRecordedCount} {t('not recorded', 'ej dokumenterat')}
              </span>
            )}
            {unchangedCount > 0 && (
              <span>
                {unchangedCount} {t('unchanged', 'oförändrade')}
              </span>
            )}
          </div>

          <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)] overflow-hidden text-[11px]">
            {rows.map((row) => {
              const isModified = row.status !== 'unchanged';
              const badgeTone =
                row.status === 'removed'
                  ? 'bg-rose-600/12 text-rose-800 dark:text-rose-200 border-rose-600/30'
                  : row.status === 'added'
                    ? 'bg-emerald-600/12 text-emerald-800 dark:text-emerald-200 border-emerald-600/30'
                    : row.status === 'changed'
                      ? 'bg-amber-500/15 text-amber-900 dark:text-amber-200 border-amber-600/35'
                      : row.status === 'not_recorded'
                        ? 'bg-slate-500/12 text-slate-800 dark:text-slate-200 border-slate-500/30'
                        : 'bg-[var(--surface-subtle)] text-[var(--muted)] border-[var(--border)]';
              const statusLabel =
                row.status === 'removed'
                  ? t('Removed', 'Borttagen')
                  : row.status === 'added'
                    ? t('Added', 'Tillagd')
                    : row.status === 'changed'
                      ? t('Changed', 'Ändrad')
                      : row.status === 'not_recorded'
                        ? notRecorded
                        : t('Unchanged', 'Oförändrad');
              const rowBg =
                row.status === 'removed'
                  ? 'bg-rose-600/6'
                  : row.status === 'added'
                    ? 'bg-emerald-600/6'
                    : row.status === 'changed'
                      ? 'bg-amber-500/8'
                      : row.status === 'not_recorded'
                        ? 'bg-slate-500/6'
                        : 'bg-[var(--surface)]';

              return (
                <div
                  key={row.key}
                  data-diff-field={row.key}
                  data-diff-status={row.status}
                  className={`p-2 space-y-1 min-w-0 ${rowBg}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className={`font-semibold ${isModified ? 'text-[var(--ink)]' : 'text-[var(--muted)]'}`}>
                      {lang === 'en' ? row.en : row.sv}
                    </span>
                    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badgeTone}`}>
                      {statusLabel}
                    </span>
                  </div>
                  {isModified ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 min-w-0">
                      <div className="min-w-0 rounded border border-[var(--border)] bg-[var(--bg)]/70 px-2 py-1">
                        <div className="text-[10px] uppercase tracking-wide text-[var(--muted)]">
                          {t('Current', 'Nuvarande')}
                        </div>
                        <div
                          className={`break-words whitespace-pre-wrap ${
                            row.status === 'removed'
                              ? 'line-through text-rose-800 dark:text-rose-200'
                              : row.status === 'not_recorded' && !row.hasCurr
                                ? 'italic text-[var(--muted)]'
                                : 'text-[var(--muted)]'
                          }`}
                        >
                          {row.hasCurr
                            ? row.currText
                            : isCurrentComplete
                              ? t('— Empty —', '— Tomt —')
                              : notRecorded}
                        </div>
                      </div>
                      <div className="min-w-0 rounded border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1">
                        <div className="text-[10px] uppercase tracking-wide text-[var(--muted)]">
                          {t('Proposed', 'Föreslaget')}
                        </div>
                        <div
                          className={`break-words whitespace-pre-wrap font-semibold ${
                            row.status === 'removed'
                              ? 'text-rose-800 dark:text-rose-200 italic'
                              : row.status === 'not_recorded' && !row.hasProp
                                ? 'text-[var(--muted)] italic font-normal'
                                : 'text-[var(--ink)]'
                          }`}
                        >
                          {row.status === 'removed'
                            ? t('Removed', 'Borttagen')
                            : row.hasProp
                              ? row.propText
                              : isProposedComplete
                                ? t('— Empty —', '— Tomt —')
                                : notRecorded}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[var(--muted)] break-words whitespace-pre-wrap">
                      {row.propText || row.currText}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

export const XMatrixEditorPanel: React.FC<XMatrixEditorPanelProps> = ({
  open,
  onClose,
  initialStep = 2,
  initialGoalId,
  initialSeriesId,
  initialInitiativeId,
  initialTab = 'editor',
  activeChecks = [],
  returnFocusRef,
}) => {
  const { lang, t, tScope, tStatus } = useLanguage();
  const {
    activeRole,
    hierarchyData,
    matrixPlanningWriteEnabled,
    scope,
    year,
    reportingMonth = 1,
    goals,
    initiatives,
    relations,
    kpiOwners,
    catchballs,
    approvals,
    domainSnapshot,
    saveLocalHierarchyGoal,
    saveLocalInitiative,
    createLocalUnitKpi,
    bindLocalGoalKpi,
    alignLocalKpiFutureTargets,
    setKpiOwnerStrength,
    createCatchball,
    counterCatchballWithValues,
    alignCatchball,
    submitCatchballForApproval,
    submitGoal,
    decideApprovalWithRevision,
    toast,
  } = useWorkspace();

  const [mode, setMode] = useState<XMatrixEditorMode>('guided');
  const [tab, setTab] = useState<'editor' | 'catchball'>(initialTab);
  const [step, setStep] = useState<MatrixEditorStep>(initialStep);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Goal fields
  const [goalId, setGoalId] = useState<string>('');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalUnitId, setGoalUnitId] = useState('org_koncern');
  const [goalHorizon, setGoalHorizon] = useState<GoalHorizon>('annual');
  const defaultYear = resolveFourDigitYearOrCurrent(year);
  const defaultEndYear = String(Number(defaultYear) + 2);
  const [goalYear, setGoalYear] = useState(defaultYear);
  const [goalEndYear, setGoalEndYear] = useState(defaultEndYear);
  const [goalParentId, setGoalParentId] = useState('');
  const [goalAlignedStrategyId, setGoalAlignedStrategyId] = useState('');
  const [goalBaseline, setGoalBaseline] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalUnitLabel, setGoalUnitLabel] = useState('%');
  const [goalOwnerName, setGoalOwnerName] = useState('');
  const [goalPlanWhat, setGoalPlanWhat] = useState('');
  const [goalResources, setGoalResources] = useState('');
  const [goalPlanDue, setGoalPlanDue] = useState('');

  // Initiative fields
  const [initId, setInitId] = useState('');
  const [initTitle, setInitTitle] = useState('');
  const [initOwner, setInitOwner] = useState('');
  const [initStrength, setInitStrength] = useState<0 | 0.5 | 1 | 2>(2);
  const [initDesc, setInitDesc] = useState('');

  // KPI fields
  const [kpiMode, setKpiMode] = useState<'existing' | 'new'>('existing');
  const [selectedSeriesId, setSelectedSeriesId] = useState('');
  const [newKpiCode, setNewKpiCode] = useState('');
  const [newKpiName, setNewKpiName] = useState('');
  const [newKpiUnit, setNewKpiUnit] = useState('%');
  const [newKpiDirection, setNewKpiDirection] = useState<'higher' | 'lower' | 'range'>('higher');
  const [newKpiTarget, setNewKpiTarget] = useState('');
  const [newKpiTolerance, setNewKpiTolerance] = useState('2');
  const [newKpiInitialActual, setNewKpiInitialActual] = useState('');
  const [alignFromMonth, setAlignFromMonth] = useState<number>(Math.min(11, Math.max(0, reportingMonth)));
  const [allowSharedConfirm, setAllowSharedConfirm] = useState(false);
  const [selectedAlignMonths, setSelectedAlignMonths] = useState<number[]>([]);
  const [periodTargetDrafts, setPeriodTargetDrafts] = useState<Record<number, string>>({});

  // Owner fields
  const [primaryOwnerName, setPrimaryOwnerName] = useState('');
  const [supportOwnerName, setSupportOwnerName] = useState('');

  // Catchball fields
  const [cbTarget, setCbTarget] = useState('');
  const [cbResources, setCbResources] = useState('');
  const [cbDue, setCbDue] = useState(() => getDefaultCatchballDueDate(defaultYear));
  const [cbReason, setCbReason] = useState('');
  const [counterTarget, setCounterTarget] = useState('');
  const [counterResources, setCounterResources] = useState('');
  const [counterReason, setCounterReason] = useState('');

  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const units = hierarchyData?.units || [];
  const index = useMemo(() => buildOrgHierarchyIndex(units), [units]);
  const isLegacyReadOnlyBridge = !hierarchyData;

  // Backward-compatible read-only projection for real shared workspaces (hierarchyData === undefined)
  const legacyBridge = useMemo(() => {
    if (hierarchyData || !domainSnapshot) {
      return {
        goals: [] as InjectedHierarchyGoal[],
        kpiDefs: [] as NonNullable<typeof hierarchyData>['kpiDefinitions'],
        kpiSeries: [] as InjectedHierarchyKpiSeries[],
        scopeByGoalId: new Map<string, string>(),
      };
    }
    const xData = xm3Data(domainSnapshot);
    const seenGoalIds = new Set<string>();
    const visibleLegacyGoals = [...xData.org, ...xData.annual].filter((g) => {
      if (seenGoalIds.has(g.id)) return false;
      seenGoalIds.add(g.id);
      return true;
    });
    const scopeByGoalId = new Map<string, string>();
    const projectedGoals: InjectedHierarchyGoal[] = visibleLegacyGoals.map((g) => {
      const parsed = parseLegacyGoalHorizon(g.year, g.horizon, g.endYear);
      scopeByGoalId.set(g.id, g.level || '');
      const rawUnitId = (g as typeof g & { unitId?: string }).unitId || '';
      return {
        id: g.id,
        unitId: rawUnitId,
        title: g.title,
        approval: g.approval,
        horizon: parsed.horizon,
        year: parsed.year || year || '',
        endYear: parsed.endYear,
        parentGoalId: g.parent || '',
        alignedStrategyGoalId: g.alignedStrategyGoalId,
        baseline: g.baseline,
        target: g.target,
        unit: g.unit,
        ownerName: g.owner,
        kpiSeriesId: g.kpi,
        planWhat: g.planWhat,
        resources: g.resources,
        planDue: g.planDue,
        evaluation: g.evaluation,
        revision: g.revision,
        approvedSnapshot: g.approvedSnapshot,
        pendingRevision: g.pendingRevision,
      };
    });

    const projectedDefs = xData.kpis.map((k) => ({
      id: k.id,
      code: k.id,
      name: k.name,
      unit: k.unit || '',
      direction: k.direction || 'higher',
      tolerance: Number(k.tolerance ?? 0),
    }));

    // Preserve exact stored values and pad missing months (< 12) with null in memory only (never 0)
    const projectedSeries: InjectedHierarchyKpiSeries[] = xData.kpis.map((k) => ({
      id: k.id,
      workspaceId: k.workspaceId || 'shared',
      definitionId: k.id,
      unitId: '',
      year: resolveFourDigitYearOrCurrent(year),
      targets: Array.from({ length: 12 }, (_, idx) => (idx < (k.targets?.length || 0) ? k.targets[idx] ?? null : null)),
      values: Array.from({ length: 12 }, (_, idx) => (idx < (k.values?.length || 0) ? k.values[idx] ?? null : null)),
    }));

    return {
      goals: projectedGoals,
      kpiDefs: projectedDefs,
      kpiSeries: projectedSeries,
      scopeByGoalId,
    };
  }, [hierarchyData, domainSnapshot, year]);

  const allHierarchyGoals: InjectedHierarchyGoal[] = hierarchyData?.allGoals || legacyBridge.goals;
  const kpiDefs = hierarchyData?.kpiDefinitions || legacyBridge.kpiDefs;
  const kpiSeries: InjectedHierarchyKpiSeries[] = hierarchyData?.kpiSeries || legacyBridge.kpiSeries;
  const canWrite = Boolean(matrixPlanningWriteEnabled) && activeRole !== 'Basic user' && activeRole !== 'Auditor';

  const writableUnits = useMemo(() => {
    if (!hierarchyData) return [];
    if (isOrgWideRole(activeRole)) return units;
    return units.filter((u) => hierarchyData.assignedUnitIds.includes(u.id));
  }, [hierarchyData, activeRole, units]);

  const knownOwners = useMemo(() => {
    const names = new Set<string>();
    for (const g of goals) if (g.owner) names.add(g.owner);
    for (const i of initiatives) if (i.owner) names.add(i.owner);
    for (const o of kpiOwners) if (o.owner) names.add(o.owner);
    if (hierarchyData?.memberDisplayName) names.add(hierarchyData.memberDisplayName);
    return Array.from(names).sort();
  }, [goals, initiatives, kpiOwners, hierarchyData?.memberDisplayName]);

  const hydrateGoalFields = (
    existingGoal: InjectedHierarchyGoal | undefined,
    preferredSeriesId?: string,
    preferredInitId?: string,
    fallbackStep: MatrixEditorStep = 2
  ) => {
    if (existingGoal) {
      setGoalId(existingGoal.id);
      setGoalTitle(existingGoal.title);
      setGoalUnitId(existingGoal.unitId);
      setGoalHorizon(
        existingGoal.horizon ||
          (isStrategicOrMultiYearGoal(existingGoal) || (existingGoal.unitId === 'org_koncern' && !existingGoal.parentGoalId)
            ? 'strategic'
            : 'annual')
      );
      const resolvedStart = existingGoal.year || defaultYear;
      const resolvedStartNum = Number(resolveFourDigitYearOrCurrent(resolvedStart, defaultYear));
      setGoalYear(resolvedStart);
      setGoalEndYear(existingGoal.endYear || String(resolvedStartNum + 2));
      setGoalParentId(existingGoal.parentGoalId || '');
      setGoalAlignedStrategyId(existingGoal.alignedStrategyGoalId || '');
      setGoalBaseline(existingGoal.baseline !== undefined ? String(existingGoal.baseline) : '');
      setGoalTarget(existingGoal.target !== undefined ? String(existingGoal.target) : '');
      setGoalUnitLabel(existingGoal.unit || '');
      setGoalOwnerName(existingGoal.ownerName || hierarchyData?.memberDisplayName || '');
      setGoalPlanWhat(existingGoal.planWhat || '');
      setGoalResources(existingGoal.resources || '');
      setGoalPlanDue(existingGoal.planDue || '');
      setSelectedSeriesId(preferredSeriesId || existingGoal.kpiSeriesId || '');
      setCbTarget(existingGoal.target !== undefined ? String(existingGoal.target) : '');
      setCbResources(existingGoal.resources || '');
      setCbDue(existingGoal.planDue || getDefaultCatchballDueDate(resolvedStart));
    } else {
      setGoalId('');
      setGoalTitle('');
      setGoalUnitId(writableUnits[0]?.id || (hierarchyData ? 'org_koncern' : ''));
      setGoalHorizon(fallbackStep === 1 ? 'strategic' : 'annual');
      setGoalYear(defaultYear);
      setGoalEndYear(defaultEndYear);
      setGoalParentId('');
      setGoalAlignedStrategyId('');
      setGoalBaseline('');
      setGoalTarget('');
      setGoalUnitLabel('%');
      setGoalOwnerName(hierarchyData?.memberDisplayName || '');
      setGoalPlanWhat('');
      setGoalResources('');
      setGoalPlanDue(getDefaultPlanDueDate(defaultYear));
      setSelectedSeriesId(preferredSeriesId || '');
      setCbTarget('');
      setCbResources('');
      setCbDue(getDefaultCatchballDueDate(defaultYear));
    }

    const visibleInits = initiatives.filter((i) => visibleInitiative(i, goals, activeRole));
    const existingInit = preferredInitId
      ? visibleInits.find((i) => i.id === preferredInitId)
      : existingGoal
        ? visibleInits.find(
            (i) =>
              i.goal === existingGoal.id ||
              relations.some((r) => r.from === existingGoal.id && r.to === i.id && r.strength > 0)
          )
        : undefined;
    if (existingInit) {
      setInitId(existingInit.id);
      setInitTitle(existingInit.title);
      setInitOwner(existingInit.owner);
      setInitDesc(existingInit.description || '');
      setInitStrength(2);
    } else {
      setInitId('');
      setInitTitle('');
      setInitOwner(hierarchyData?.memberDisplayName || '');
      setInitDesc('');
      setInitStrength(2);
    }

    const targetSer = preferredSeriesId || existingGoal?.kpiSeriesId || '';
    if (targetSer) {
      const prim = kpiOwners.find((o) => o.kpi === targetSer && o.strength === 2);
      const supp = kpiOwners.find((o) => o.kpi === targetSer && o.strength === 1);
      setPrimaryOwnerName(prim?.owner || existingGoal?.ownerName || '');
      setSupportOwnerName(supp?.owner || '');
    } else {
      setPrimaryOwnerName(existingGoal?.ownerName || hierarchyData?.memberDisplayName || '');
      setSupportOwnerName('');
    }
  };

  // Hydrate form when opened or target entity changes
  useEffect(() => {
    if (!open) return;
    setStep(initialStep);
    setTab(initialTab);
    setDirty(false);
    setConfirmDiscard(false);
    setFeedback(null);

    // Never arbitrarily pick the first goal when inspecting a shared KPI (multiple linked goals)
    const matchingBySeries = initialSeriesId
      ? allHierarchyGoals.filter((g) => g.kpiSeriesId === initialSeriesId)
      : [];
    const matchingByInit = initialInitiativeId
      ? (() => {
          const init = initiatives.find((i) => i.id === initialInitiativeId);
          return init?.goal ? allHierarchyGoals.find((g) => g.id === init.goal) : undefined;
        })()
      : undefined;
    const existingGoal = initialGoalId
      ? allHierarchyGoals.find((g) => g.id === initialGoalId)
      : matchingByInit
        ? matchingByInit
        : matchingBySeries.length === 1
          ? matchingBySeries[0]
          : undefined;

    hydrateGoalFields(existingGoal, initialSeriesId, initialInitiativeId, initialStep);

    setKpiMode('existing');
    setNewKpiCode('');
    setNewKpiName('');
    setNewKpiUnit('%');
    setNewKpiDirection('higher');
    setNewKpiTarget('');
    setNewKpiTolerance('2');
    setNewKpiInitialActual('');
    setCbReason('');
    setCounterTarget('');
    setCounterResources('');
    setCounterReason('');

    setTimeout(() => closeBtnRef.current?.focus(), 0);
  }, [open, initialStep, initialTab, initialGoalId, initialSeriesId, initialInitiativeId]);

  const requestClose = () => {
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    setDirty(false);
    onClose();
    setTimeout(() => returnFocusRef?.current?.focus(), 0);
  };

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  });

  const activeGoal = goalId ? allHierarchyGoals.find((g) => g.id === goalId) : undefined;
  const activeGoalSeries = activeGoal?.kpiSeriesId
    ? kpiSeries.find((s) => s.id === activeGoal.kpiSeriesId)
    : undefined;
  const activeGoalKpiDef = activeGoalSeries
    ? kpiDefs.find((d) => d.id === activeGoalSeries.definitionId)
    : undefined;
  const activeGoalSharing = activeGoalSeries
    ? allHierarchyGoals.filter((g) => g.kpiSeriesId === activeGoalSeries.id)
    : [];
  const kpiPlanAlignment =
    activeGoal && activeGoalSeries && activeGoalKpiDef
      ? analyzeGoalKpiTargetAlignment({
          goal: {
            id: activeGoal.id,
            title: activeGoal.title,
            approval: activeGoal.approval,
            target: activeGoal.target,
            unit: activeGoal.unit,
            horizon: activeGoal.horizon,
            year: activeGoal.year,
            endYear: activeGoal.endYear,
          },
          kpi: {
            values: activeGoalSeries.values,
            targets: activeGoalSeries.targets,
            direction: activeGoalKpiDef.direction,
            tolerance: activeGoalKpiDef.tolerance,
            unit: activeGoalKpiDef.unit,
            year: activeGoalSeries.year,
          },
          selectedMonthIndex: reportingMonth,
          fromMonthIndex: alignFromMonth,
          sharingGoals: activeGoalSharing.map((g) => ({
            id: g.id,
            title: g.title,
            approval: g.approval,
            target: g.target,
            unit: g.unit,
            horizon: g.horizon,
            year: g.year,
            endYear: g.endYear,
            parentGoalId: g.parentGoalId,
            alignedStrategyGoalId: g.alignedStrategyGoalId,
          })),
          allGoals: allHierarchyGoals.map((g) => ({
            id: g.id,
            title: g.title,
            approval: g.approval,
            target: g.target,
            unit: g.unit,
            horizon: g.horizon,
            year: g.year,
            endYear: g.endYear,
            parentGoalId: g.parentGoalId,
            alignedStrategyGoalId: g.alignedStrategyGoalId,
          })),
        })
      : null;

  useEffect(() => {
    if (!activeGoalSeries) return;
    const firstOpen = resolveFirstEditableFutureMonth(activeGoalSeries.values, reportingMonth);
    setAlignFromMonth(firstOpen < 12 ? firstOpen : Math.min(11, Math.max(0, reportingMonth)));
    setAllowSharedConfirm(false);
  }, [activeGoal?.id, activeGoalSeries?.id, reportingMonth]);

  useEffect(() => {
    if (!kpiPlanAlignment || !kpiPlanAlignment.needsReview) {
      setSelectedAlignMonths([]);
      setPeriodTargetDrafts({});
      return;
    }
    const defaultMonths = kpiPlanAlignment.futureMismatchMonthIndices;
    setSelectedAlignMonths(defaultMonths);
    const drafts: Record<number, string> = {};
    for (const mIdx of kpiPlanAlignment.editableFutureMonthIndices) {
      const val =
        kpiPlanAlignment.suggestedTargets[mIdx] ??
        activeGoalSeries?.targets[mIdx] ??
        kpiPlanAlignment.approvedGoalTarget;
      drafts[mIdx] = val !== null && val !== undefined ? String(val) : '';
    }
    setPeriodTargetDrafts(drafts);
  }, [
    activeGoal?.id,
    activeGoalSeries?.id,
    alignFromMonth,
    kpiPlanAlignment?.needsReview,
    kpiPlanAlignment?.approvedGoalTarget,
    kpiPlanAlignment?.kpiEndOfYearTarget,
  ]);

  if (!open) return null;

  const sameUnitSeries = hierarchyData ? kpiSeries.filter((s) => s.unitId === goalUnitId) : kpiSeries;
  const inspectedSeries =
    activeGoalSeries || (selectedSeriesId ? kpiSeries.find((s) => s.id === selectedSeriesId) : undefined);
  const inspectedKpiDef = inspectedSeries
    ? kpiDefs.find((d) => d.id === inspectedSeries.definitionId)
    : undefined;
  const inspectedSharingGoals = inspectedSeries
    ? allHierarchyGoals.filter((g) => g.kpiSeriesId === inspectedSeries.id)
    : [];
  const strictUnitConflict = Boolean(
    activeGoal && inspectedKpiDef && hasStrictUnitMismatch(activeGoal.unit, inspectedKpiDef.unit)
  );
  const labelVarianceNotice = Boolean(
    activeGoal && inspectedKpiDef && hasUnitLabelVariance(activeGoal.unit, inspectedKpiDef.unit)
  );
  const linkedVisibleInitiatives: Initiative[] = goalId
    ? initiatives.filter(
        (i) =>
          visibleInitiative(i, goals, activeRole) &&
          (i.goal === goalId || relations.some((r) => r.from === goalId && r.to === i.id && r.strength > 0))
      )
    : [];
  const strategyCandidates = allHierarchyGoals.filter(
    (g) => g.id !== goalId && (g.horizon === 'strategic' || g.unitId === 'org_koncern' || !g.parentGoalId)
  );
  const parentCandidates = allHierarchyGoals.filter((g) => g.id !== goalId);

  const activeGoalCatchballs: CatchballThread[] = goalId
    ? catchballs.filter((c) => c.goal === goalId && cbCanRead(c, goals, activeRole))
    : [];
  const activeGoalApprovals = goalId ? approvals.filter((a) => a.goal === goalId) : [];

  const handleSaveGoal = async (forceHorizon?: GoalHorizon) => {
    if (!canWrite || saving) return;
    if (!saveLocalHierarchyGoal) {
      setFeedback({
        kind: 'err',
        text: t(
          'New X-Matrix planning edits are not yet enabled in shared workspaces.',
          'Nya planeringsändringar i X-matrisen är ännu inte aktiverade i delade arbetsytor.'
        ),
      });
      return;
    }
    const trimmedTitle = goalTitle.trim();
    if (!trimmedTitle) {
      setFeedback({ kind: 'err', text: t('Enter a goal title.', 'Ange en måltitel.') });
      return;
    }

    const allowedReadableUnitIds = hierarchyData
      ? new Set<string>([
          ...hierarchyData.assignedUnitIds,
          ...(hierarchyData.contextAncestorUnitIds || []),
          ...hierarchyData.assignedUnitIds.flatMap((uid) =>
            getUnitAncestors(index, uid).map((a) => a.id)
          ),
        ])
      : undefined;

    const parentCheck = validateGoalParentLink({
      goalId: goalId || '__new__',
      parentGoalId: goalParentId || undefined,
      allGoals: allHierarchyGoals,
      authorizedReadableUnitIds: allowedReadableUnitIds,
      hasOrgWideAccess: isOrgWideRole(activeRole),
    });
    if (!parentCheck.ok) {
      setFeedback({ kind: 'err', text: lang === 'en' ? parentCheck.messageEn || 'Invalid parent link' : parentCheck.messageSv || 'Ogiltig överordnad koppling' });
      return;
    }

    const stratCheck = validateStrategicAlignmentLink({
      goalId: goalId || '__new__',
      alignedStrategyGoalId: goalAlignedStrategyId || undefined,
      allGoals: allHierarchyGoals,
    });
    if (!stratCheck.ok) {
      setFeedback({ kind: 'err', text: lang === 'en' ? stratCheck.messageEn || 'Invalid strategy link' : stratCheck.messageSv || 'Ogiltig strategikoppling' });
      return;
    }

    if (selectedSeriesId) {
      const kpiCheck = validateExplicitKpiBinding({
        goalUnitId,
        goalYear,
        kpiSeriesId: selectedSeriesId,
        definitions: kpiDefs,
        series: kpiSeries,
      });
      if (!kpiCheck.ok) {
        setFeedback({ kind: 'err', text: lang === 'en' ? kpiCheck.messageEn || 'KPI mismatch' : kpiCheck.messageSv || 'KPI matchar inte enheten' });
        return;
      }
    }

    const baselineParsed = goalBaseline.trim() ? parseDecimalInput(goalBaseline) : null;
    if (baselineParsed && !baselineParsed.ok) {
      setFeedback({ kind: 'err', text: t('Enter a valid baseline number.', 'Ange ett giltigt baslinjevärde.') });
      return;
    }
    const targetParsed = goalTarget.trim() ? parseDecimalInput(goalTarget) : null;
    if (targetParsed && !targetParsed.ok) {
      setFeedback({ kind: 'err', text: t('Enter a valid target number.', 'Ange ett giltigt målvärde.') });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const res = await saveLocalHierarchyGoal({
        id: goalId || undefined,
        unitId: goalUnitId,
        title: trimmedTitle,
        horizon: forceHorizon || goalHorizon,
        year: goalYear,
        endYear: (forceHorizon || goalHorizon) === 'strategic' ? goalEndYear : undefined,
        parentGoalId: goalParentId || undefined,
        alignedStrategyGoalId: goalAlignedStrategyId || undefined,
        baseline: baselineParsed?.ok ? baselineParsed.value : undefined,
        target: targetParsed?.ok ? targetParsed.value : undefined,
        unit: goalUnitLabel.trim() || '%',
        ownerName: goalOwnerName.trim() || undefined,
        kpiSeriesId: selectedSeriesId || undefined,
        planWhat: goalPlanWhat.trim() || undefined,
        resources: goalResources.trim() || undefined,
        planDue: goalPlanDue || undefined,
      });
      if (res.ok && res.id) {
        setGoalId(res.id);
        setDirty(false);
        setFeedback({
          kind: 'ok',
          text: res.pendingApproval
            ? t(
                `Change saved as pending draft (Rev ${res.pendingRevision}). The previously approved goal stays active until formally approved.`,
                `Ändringen sparades som utkast (rev ${res.pendingRevision}) för godkännande. Tidigare godkänt mål fortsätter gälla tills den nya revisionen godkänns.`
              )
            : t('Goal saved.', 'Målet har sparats.'),
        });
      } else {
        setFeedback({ kind: 'err', text: res.error || t('Could not save goal.', 'Kunde inte spara målet.') });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInitiative = async () => {
    if (!canWrite || saving || !saveLocalInitiative) return;
    if (!goalId) {
      setFeedback({ kind: 'err', text: t('Save the goal first before adding an initiative.', 'Spara målet först innan du kopplar ett initiativ.') });
      return;
    }
    if (!initTitle.trim()) {
      setFeedback({ kind: 'err', text: t('Enter an initiative title.', 'Ange en titel för initiativet.') });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await saveLocalInitiative({
        id: initId || undefined,
        title: initTitle.trim(),
        goalId,
        unitId: goalUnitId,
        owner: initOwner.trim() || hierarchyData?.memberDisplayName || 'Ansvarig',
        description: initDesc.trim() || undefined,
        strength: initStrength,
      });
      if (res.ok && res.id) {
        setInitId(res.id);
        setDirty(false);
        setFeedback({ kind: 'ok', text: t('Initiative saved and linked to the goal.', 'Initiativet har sparats och kopplats till målet.') });
      } else {
        setFeedback({ kind: 'err', text: res.error || t('Could not save initiative.', 'Kunde inte spara initiativ.') });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveKpiBinding = async () => {
    if (!canWrite || saving) return;
    if (!goalId) {
      setFeedback({ kind: 'err', text: t('Save the goal first before linking a KPI.', 'Spara målet först innan du kopplar en KPI.') });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      if (kpiMode === 'existing') {
        if (!selectedSeriesId) {
          setFeedback({ kind: 'err', text: t('Select a KPI series for this unit.', 'Välj en KPI-serie för denna enhet.') });
          return;
        }
        const check = validateExplicitKpiBinding({
          goalUnitId,
          goalYear,
          kpiSeriesId: selectedSeriesId,
          definitions: kpiDefs,
          series: kpiSeries,
        });
        if (!check.ok) {
          setFeedback({ kind: 'err', text: lang === 'en' ? check.messageEn || 'KPI mismatch' : check.messageSv || 'KPI matchar inte enheten' });
          return;
        }
        const ok = await bindLocalGoalKpi?.(goalId, selectedSeriesId);
        if (ok) {
          setDirty(false);
          setFeedback({ kind: 'ok', text: t('KPI bound to goal for this unit.', 'KPI kopplad till målet för denna enhet.') });
        }
      } else {
        if (!newKpiName.trim()) {
          setFeedback({ kind: 'err', text: t('Enter a KPI name.', 'Ange ett KPI-namn.') });
          return;
        }
        const tgt = parseDecimalInput(newKpiTarget);
        if (!tgt.ok) {
          setFeedback({ kind: 'err', text: t('Enter a valid monthly target.', 'Ange ett giltigt månadsmål.') });
          return;
        }
        const tol = newKpiTolerance.trim() ? parseDecimalInput(newKpiTolerance) : { ok: true as const, value: 0 };
        if (!tol.ok || tol.value < 0) {
          setFeedback({ kind: 'err', text: t('Enter a non-negative tolerance.', 'Ange en giltig tolerans (>= 0).') });
          return;
        }
        const act = newKpiInitialActual.trim() ? parseDecimalInput(newKpiInitialActual) : null;
        if (act && !act.ok) {
          setFeedback({ kind: 'err', text: t('Enter a valid initial actual.', 'Ange ett giltigt utfall.') });
          return;
        }
        const created = await createLocalUnitKpi?.({
          goalId,
          unitId: goalUnitId,
          code: newKpiCode.trim() || undefined,
          name: newKpiName.trim(),
          unit: newKpiUnit.trim() || '%',
          direction: newKpiDirection,
          tolerance: tol.value,
          monthlyTarget: tgt.value,
          initialActual: act?.ok ? act.value : null,
          year: goalYear,
        });
        if (created) {
          setSelectedSeriesId(created);
          setKpiMode('existing');
          setDirty(false);
          setFeedback({ kind: 'ok', text: t('KPI created and bound to this unit goal.', 'KPI har skapats och kopplats till enhetens mål.') });
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAlignKpiPlan = async () => {
    if (!canWrite || saving || !activeGoal || !activeGoalSeries || !kpiPlanAlignment) return;
    if (!alignLocalKpiFutureTargets) {
      setFeedback({
        kind: 'err',
        text: t(
          'KPI plan alignment is not yet enabled in shared workspaces.',
          'Justering av KPI-plan är ännu inte aktiverad i delade arbetsytor.'
        ),
      });
      return;
    }
    const periodTargets: Record<number, number> = {};
    for (const mIdx of selectedAlignMonths) {
      const parsed = parseDecimalInput(periodTargetDrafts[mIdx] ?? '');
      if (!parsed.ok) {
        setFeedback({
          kind: 'err',
          text: t(
            `Enter a valid target value for ${formatMonthName(mIdx, lang, true)}.`,
            `Ange ett giltigt målvärde för ${formatMonthName(mIdx, lang, true)}.`
          ),
        });
        return;
      }
      periodTargets[mIdx] = parsed.value;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await alignLocalKpiFutureTargets({
        goalId: activeGoal.id,
        seriesId: activeGoalSeries.id,
        fromMonthIndex: alignFromMonth,
        targetMonthIndices: selectedAlignMonths,
        periodTargets: selectedAlignMonths.length > 0 ? periodTargets : undefined,
        allowSharedSeries: kpiPlanAlignment.isSharedSeries ? allowSharedConfirm : undefined,
      });
      if (!res.ok) {
        setFeedback({ kind: 'err', text: res.error || t('Could not update KPI plan.', 'Kunde inte uppdatera KPI-planen.') });
      } else {
        const count = res.updatedMonthIndices?.length || 0;
        setFeedback({
          kind: 'ok',
          text:
            count > 0
              ? t(
                  `Updated ${count} future KPI period target(s). Historical targets, actuals, and other goals were preserved.`,
                  `Uppdaterade ${count} framtida periodmål i KPI-planen. Historiska mål, utfall och andra mål bevarades.`
                )
              : t(
                  'No future unmeasured periods needed updating.',
                  'Inga framtida omätta perioder behövde uppdateras.'
                ),
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOwners = async () => {
    if (!canWrite || saving) return;
    if (!selectedSeriesId) {
      setFeedback({ kind: 'err', text: t('Bind a KPI in Step 4 first.', 'Koppla en KPI i steg 4 först.') });
      return;
    }
    if (!primaryOwnerName.trim()) {
      setFeedback({ kind: 'err', text: t('Choose a primary accountable owner.', 'Välj en primär ansvarig ägare.') });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      // Demote any previous primary owner if changed
      for (const link of kpiOwners.filter((o) => o.kpi === selectedSeriesId && o.strength === 2 && o.owner !== primaryOwnerName.trim())) {
        await setKpiOwnerStrength(selectedSeriesId, link.owner, 1);
      }
      await setKpiOwnerStrength(selectedSeriesId, primaryOwnerName.trim(), 2);
      if (supportOwnerName.trim() && supportOwnerName.trim() !== primaryOwnerName.trim()) {
        await setKpiOwnerStrength(selectedSeriesId, supportOwnerName.trim(), 1);
      }
      setDirty(false);
      setFeedback({ kind: 'ok', text: t('KPI accountability updated.', 'KPI-ägarskap uppdaterat.') });
    } finally {
      setSaving(false);
    }
  };

  const handleLaunchCatchball = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || saving || !goalId) return;
    const tgt = parseDecimalInput(cbTarget);
    if (!tgt.ok) {
      setFeedback({ kind: 'err', text: t('Enter a valid proposed target.', 'Ange ett giltigt föreslaget målvärde.') });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const id = await createCatchball({
        goalId,
        target: tgt.value,
        resources: cbResources.trim(),
        due: cbDue,
        reason: cbReason.trim() || t('Initial proposal from X-Matrix', 'Förslag skickat från X-Matrix'),
        recipientScope: units.find((u) => u.id === goalUnitId)?.name || 'Department: Production',
      });
      if (id) {
        setCbReason('');
        setFeedback({ kind: 'ok', text: t('Catchball proposal sent.', 'Catchball-förslag skickat.') });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitCounter = async (cb: CatchballThread) => {
    if (!canWrite || saving || !counterCatchballWithValues) return;
    const tgt = parseDecimalInput(counterTarget || String(cb.proposal.target));
    if (!tgt.ok) {
      setFeedback({ kind: 'err', text: t('Enter a valid counterproposal target.', 'Ange ett giltigt motförslag.') });
      return;
    }
    if (!counterReason.trim()) {
      setFeedback({ kind: 'err', text: t('Please state a reason for the counterproposal.', 'Ange en motivering till motförslaget.') });
      return;
    }
    setSaving(true);
    try {
      const res = await counterCatchballWithValues(cb.id, {
        target: tgt.value,
        resources: counterResources.trim() || cb.proposal.resources,
        reason: counterReason.trim(),
        expectedRevision: cb.revision,
      });
      if (res.ok) {
        setCounterReason('');
        setCounterTarget('');
        setFeedback({ kind: 'ok', text: t('Counterproposal saved (goal target remains unchanged until formal approval).', 'Motförslag sparat (målet ändras inte förrän efter formellt godkännande).') });
      } else {
        setFeedback({ kind: 'err', text: res.error || t('Could not submit counterproposal.', 'Kunde inte skicka motförslag.') });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[1px] no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('X-Matrix Goal Planning Editor', 'Redigera målplanering i X-Matrix')}
        data-testid="xmatrix-editor-panel"
        className="relative flex flex-col w-full sm:w-[480px] max-w-full h-full bg-[var(--surface)] border-l border-[var(--border-strong)] shadow-2xl"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--ink)] truncate">
              {activeGoal
                ? activeGoal.title
                : inspectedKpiDef
                  ? inspectedKpiDef.name
                  : !canWrite
                    ? t('Inspect X-Matrix Plan', 'Granska X-matrisplan')
                    : goalId
                      ? t('Plan & Edit Goal', 'Planera & redigera mål')
                      : t('Add to X-Matrix Plan', 'Lägg till i X-Matrix')}
            </h2>
            <p className="text-[11px] text-[var(--muted)] truncate">
              {units.length > 0 && goalUnitId
                ? getUnitBreadcrumb(index, goalUnitId)
                : isLegacyReadOnlyBridge
                  ? `${tScope(legacyBridge.scopeByGoalId.get(goalId) || scope)} · ${t('Read-only inspection', 'Granskning (läsläge)')}`
                  : t('Planning panel', 'Planeringspanel')}
              {' · '}
              {formatPeriodLabel(activeGoal ? formatGoalPeriodLabel(activeGoal) || goalYear : year || goalYear, reportingMonth, lang, true)}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            data-testid="xmatrix-editor-close"
            onClick={requestClose}
            aria-label={!canWrite ? t('Close inspection panel', 'Stäng granskningspanel') : t('Close editor panel', 'Stäng redigeringspanel')}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Unsaved Changes Guard */}
        {confirmDiscard && (
          <div
            role="alert"
            data-testid="xmatrix-unsaved-guard"
            className="px-4 py-3 bg-amber-500/12 border-b border-amber-600/30 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <span className="font-semibold text-amber-950 dark:text-amber-100">
              {t('Discard unsaved changes?', 'Vill du stänga utan att spara ändringarna?')}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="min-h-[36px] rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 text-xs font-semibold cursor-pointer"
              >
                {t('Keep editing', 'Fortsätt redigera')}
              </button>
              <button
                type="button"
                data-testid="xmatrix-discard-confirm"
                onClick={() => {
                  setDirty(false);
                  setConfirmDiscard(false);
                  onClose();
                  setTimeout(() => returnFocusRef?.current?.focus(), 0);
                }}
                className="min-h-[36px] rounded-md bg-rose-700 px-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                {t('Discard', 'Stäng ändå')}
              </button>
            </div>
          </div>
        )}

        {/* Read-only notice for shared workspaces */}
        {!canWrite && (
          <div
            data-testid="xmatrix-editor-readonly"
            className="mx-4 mt-3 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] p-3 text-xs text-[var(--muted)] flex items-start gap-2"
          >
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {activeRole === 'Auditor' || activeRole === 'Basic user'
                ? t('Read-only access for your role.', 'Endast läsläge för din roll.')
                : t(
                    'Shared workspace read-only inspection. Existing goals, KPIs, Catchball threads and approvals can be inspected here without making changes.',
                    'Delad arbetsyta i läsläge. Befintliga mål, KPI:er, Catchball-trådar och godkännanden kan granskas här utan att data ändras.'
                  )}
            </span>
          </div>
        )}

        {/* Read-only goal switcher so any visible goal can be inspected directly from the panel */}
        {!canWrite && allHierarchyGoals.length > 0 && (
          <div className="px-4 pt-2.5 shrink-0">
            <label className="block space-y-1 text-[11px]">
              <span className="font-semibold text-[var(--muted)]">
                {t('Inspect visible goal', 'Välj synligt mål att granska')} ({allHierarchyGoals.length})
              </span>
              <select
                data-testid="editor-readonly-goal-select"
                value={goalId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const found = allHierarchyGoals.find((g) => g.id === nextId);
                  hydrateGoalFields(found, found?.kpiSeriesId || '', undefined, step);
                }}
                className="min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
              >
                <option value="">
                  {selectedSeriesId
                    ? t(`— Inspecting KPI ${selectedSeriesId} (select a goal) —`, `— Granskar KPI ${selectedSeriesId} (välj ett mål) —`)
                    : t('— Select a goal to inspect —', '— Välj ett mål att granska —')}
                </option>
                {allHierarchyGoals.map((g) => {
                  const period = formatGoalPeriodLabel(g);
                  return (
                    <option key={g.id} value={g.id}>
                      {g.id} · {g.title} ({g.horizon === 'strategic' ? t('Strategic', 'Strategiskt') : t('Annual', 'Årsmål')}
                      {period ? ` ${period}` : ''})
                    </option>
                  );
                })}
              </select>
            </label>
          </div>
        )}

        {/* Top Tabs: Editor vs Catchball */}
        <div className="px-4 pt-3 flex items-center justify-between gap-2 shrink-0">
          <div className="inline-flex rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setTab('editor')}
              className={`min-h-[36px] rounded-md px-3 transition-colors cursor-pointer ${
                tab === 'editor' ? 'bg-teal-700 text-white dark:bg-teal-600' : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t('Plan & Links', 'Plan & Kopplingar')}
            </button>
            <button
              type="button"
              data-testid="xmatrix-tab-catchball"
              onClick={() => setTab('catchball')}
              className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-md px-3 transition-colors cursor-pointer ${
                tab === 'catchball' ? 'bg-teal-700 text-white dark:bg-teal-600' : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <MessageSquareMore className="w-3.5 h-3.5" />
              <span>Catchball ({activeGoalCatchballs.length})</span>
            </button>
          </div>

          {tab === 'editor' && (
            <button
              type="button"
              data-testid="xmatrix-panel-mode-toggle"
              onClick={() => setMode((m) => (m === 'guided' ? 'direct' : 'guided'))}
              className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              {canWrite
                ? mode === 'guided'
                  ? t('Direct edit', 'Direktredigera')
                  : t('5-step guide', '5-stegsguide')
                : mode === 'guided'
                  ? t('View all steps', 'Visa alla steg')
                  : t('Step-by-step', 'Steg för steg')}
            </button>
          )}
        </div>

        {/* Stepper (Guided Mode) */}
        {tab === 'editor' && mode === 'guided' && (
          <div className="px-4 pt-3 pb-2 border-b border-[var(--border)] flex gap-1 overflow-x-auto shrink-0">
            {([1, 2, 3, 4, 5] as MatrixEditorStep[]).map((s) => (
              <button
                key={s}
                type="button"
                data-testid={`xmatrix-step-${s}`}
                onClick={() => setStep(s)}
                className={`min-h-[36px] shrink-0 rounded-md px-2.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  step === s
                    ? 'bg-teal-700/12 text-teal-900 ring-1 ring-inset ring-teal-700/25 dark:bg-teal-400/15 dark:text-teal-200'
                    : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                {s}. {lang === 'en' ? STEP_LABELS[s].en : STEP_LABELS[s].sv}
              </button>
            ))}
          </div>
        )}

        {/* Feedback Banner */}
        {feedback && (
          <div
            role={feedback.kind === 'err' ? 'alert' : 'status'}
            data-testid="xmatrix-editor-feedback"
            className={`mx-4 mt-3 rounded-lg px-3 py-2 text-xs font-medium flex items-start justify-between gap-2 ${
              feedback.kind === 'ok'
                ? 'bg-emerald-600/10 text-emerald-900 dark:text-emerald-200 border border-emerald-600/25'
                : 'bg-rose-600/10 text-rose-900 dark:text-rose-200 border border-rose-600/25'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-[11px] font-semibold opacity-75 hover:opacity-100 cursor-pointer"
            >
              ×
            </button>
          </div>
        )}

        {/* Active Approved Revision Protection Notice */}
        {activeGoal && activeGoal.approval === 'Approved' && (
          <div
            data-testid="xmatrix-revision-banner"
            className={`mx-4 mt-3 rounded-lg border p-3 text-xs space-y-1 ${
              activeGoal.pendingRevision?.status === 'Pending'
                ? 'border-amber-600/35 bg-amber-500/10 text-amber-950 dark:text-amber-100'
                : 'border-emerald-600/25 bg-emerald-600/8 text-emerald-950 dark:text-emerald-100'
            }`}
          >
            <div className="font-semibold flex flex-wrap items-center justify-between gap-1">
              <span>
                {t('Active approved goal', 'Aktivt godkänt mål')} · Rev {activeGoal.revision || 1}
              </span>
              {activeGoal.target !== undefined && (
                <span className="font-mono tabular-nums">
                  {activeGoal.target} {activeGoal.unit || ''}
                </span>
              )}
            </div>
            <HistoricalApprovalMeta
              snapshot={activeGoal.approvedSnapshot}
              testId="xmatrix-active-approval-meta"
            />
            {activeGoal.pendingRevision?.status === 'Pending' ? (
              <div className="text-[11px] opacity-90">
                {t('Pending change draft', 'Begärd ändring (utkast)')} · Rev {activeGoal.pendingRevision.revision}:{' '}
                <strong>
                  {activeGoal.pendingRevision.changes.target ?? '—'}{' '}
                  {activeGoal.pendingRevision.changes.unit || activeGoal.unit || ''}
                </strong>{' '}
                — {t('awaiting formal approval. Previous approved target stays active.', 'inväntar formellt godkännande. Tidigare godkänt mål fortsätter gälla.')}
              </div>
            ) : canWrite ? (
              <div className="text-[11px] opacity-85">
                {t(
                  'Saving edits to an approved goal creates a new draft revision for formal approval.',
                  'Om du ändrar ett godkänt mål skapas ett nytt utkast (nästa revision) som kräver godkännande.'
                )}
              </div>
            ) : (
              <div className="text-[11px] opacity-85">
                {t(
                  'Read-only inspection of the active approved goal.',
                  'Skrivskyddad granskning av aktivt godkänt mål.'
                )}
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-5 text-xs">
          {tab === 'editor' ? (
            <>
              {/* Step 1: Strategy & Horizon */}
              {(mode === 'direct' || step === 1) && (
                <section className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                    {t('1. Strategy & Horizon', '1. Strategi & tidshorisont')}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {units.length > 0 ? (
                      <label className="space-y-1">
                        <span className="font-semibold text-[var(--ink)]">{t('Owning unit', 'Ansvarig enhet')}</span>
                        <select
                          disabled={!canWrite}
                          data-testid="editor-unit-select"
                          value={goalUnitId}
                          onChange={(e) => {
                            setGoalUnitId(e.target.value);
                            setSelectedSeriesId('');
                            setDirty(true);
                          }}
                          className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                        >
                          {(writableUnits.length ? writableUnits : units).map((u) => (
                            <option key={u.id} value={u.id}>
                              {getUnitBreadcrumb(index, u.id)}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <div className="space-y-1" data-testid="editor-legacy-scope-box">
                        <span className="font-semibold text-[var(--ink)]">{t('Stored scope', 'Lagrad nivå / scope')}</span>
                        <div className="min-h-[38px] rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs text-[var(--ink)]">
                          <div>{tScope(legacyBridge.scopeByGoalId.get(goalId) || scope) || t('Not recorded', 'Ej dokumenterat')}</div>
                          <div className="text-[10px] text-[var(--muted)]">
                            {t('Unit ID not assigned yet (legacy text scope)', 'Enhets-ID ej tilldelat ännu (äldre text-scope)')}
                          </div>
                        </div>
                      </div>
                    )}

                    <label className="space-y-1">
                      <span className="font-semibold text-[var(--ink)]">{t('Horizon', 'Tidshorisont')}</span>
                      <select
                        disabled={!canWrite}
                        data-testid="editor-horizon-select"
                        value={goalHorizon}
                        onChange={(e) => {
                          setGoalHorizon(e.target.value as GoalHorizon);
                          setDirty(true);
                        }}
                        className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                      >
                        <option value="strategic">{t('Strategic (multi-year)', 'Strategiskt (flerårigt)')}</option>
                        <option value="annual">{t('Annual goal', 'Årsmål')}</option>
                      </select>
                    </label>
                  </div>

                  {goalHorizon === 'strategic' && (
                    <div
                      data-testid="editor-strategic-horizon-badge"
                      className="rounded-lg border border-teal-700/25 bg-teal-700/8 px-2.5 py-1.5 text-[11px] text-teal-900 dark:text-teal-200"
                    >
                      {t(
                        `Multi-year strategic goal (${goalYear}${goalEndYear && goalEndYear !== goalYear ? `–${goalEndYear}` : ''}) — kept distinct from annual goals and stepped KPI plans.`,
                        `Flerårigt strategiskt mål (${goalYear}${goalEndYear && goalEndYear !== goalYear ? `–${goalEndYear}` : ''}) — hålls åtskilt från årsmål och stegvis KPI-plan.`
                      )}
                    </div>
                  )}

                  <label className="block space-y-1">
                    <span className="font-semibold text-[var(--ink)]">
                      {t('Aligned strategic goal (optional)', 'Kopplat strategiskt mål (valfritt)')}
                    </span>
                    <select
                      disabled={!canWrite}
                      data-testid="editor-aligned-strategy-select"
                      value={goalAlignedStrategyId}
                      onChange={(e) => {
                        setGoalAlignedStrategyId(e.target.value);
                        setDirty(true);
                      }}
                      className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                    >
                      <option value="">{t('— None selected —', '— Ingen vald —')}</option>
                      {strategyCandidates.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.title} ({units.length && g.unitId ? getUnitBreadcrumb(index, g.unitId) : tScope(legacyBridge.scopeByGoalId.get(g.id) || g.unitId || '')})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="font-semibold text-[var(--ink)]">
                      {t('Parent goal in hierarchy (optional)', 'Överordnat mål i hierarkin (valfritt)')}
                    </span>
                    <select
                      disabled={!canWrite}
                      data-testid="editor-parent-goal-select"
                      value={goalParentId}
                      onChange={(e) => {
                        setGoalParentId(e.target.value);
                        setDirty(true);
                      }}
                      className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                    >
                      <option value="">{t('— Top level (no parent) —', '— Toppnivå (inget överordnat mål) —')}</option>
                      {parentCandidates.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.title} ({units.length && g.unitId ? getUnitBreadcrumb(index, g.unitId) : tScope(legacyBridge.scopeByGoalId.get(g.id) || g.unitId || '')})
                        </option>
                      ))}
                    </select>
                  </label>
                </section>
              )}

              {/* Step 2: Annual / Strategic Goal Details */}
              {(mode === 'direct' || step === 2) && (
                <section className="space-y-3 pt-1">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                    {t('2. Goal Details & Target', '2. Mål & målvärde')}
                  </h3>
                  <label className="block space-y-1">
                    <span className="font-semibold text-[var(--ink)]">{t('Goal title', 'Måltitel')}</span>
                    <input
                      type="text"
                      disabled={!canWrite}
                      data-testid="editor-goal-title"
                      value={goalTitle}
                      onChange={(e) => {
                        setGoalTitle(e.target.value);
                        setDirty(true);
                      }}
                      placeholder={t('e.g. Reach 75% OEE in Production', 't.ex. Nå 75% OEE i Produktion')}
                      className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                    />
                  </label>

                  <div className="grid grid-cols-3 gap-2.5">
                    <label className="space-y-1">
                      <span className="font-semibold text-[var(--ink)]">{t('Baseline', 'Baslinje')}</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={!canWrite}
                        data-testid="editor-goal-baseline"
                        value={goalBaseline}
                        onChange={(e) => {
                          setGoalBaseline(e.target.value);
                          setDirty(true);
                        }}
                        placeholder="65"
                        className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 font-mono tabular-nums text-xs text-[var(--ink)]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-[var(--ink)]">{t('Target', 'Målvärde')}</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={!canWrite}
                        data-testid="editor-goal-target"
                        value={goalTarget}
                        onChange={(e) => {
                          setGoalTarget(e.target.value);
                          setDirty(true);
                        }}
                        placeholder="75"
                        className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 font-mono tabular-nums text-xs text-[var(--ink)]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-[var(--ink)]">{t('Unit', 'Enhet')}</span>
                      <input
                        type="text"
                        disabled={!canWrite}
                        value={goalUnitLabel}
                        onChange={(e) => {
                          setGoalUnitLabel(e.target.value);
                          setDirty(true);
                        }}
                        placeholder="%"
                        className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1">
                      <span className="font-semibold text-[var(--ink)]">{t('Year', 'Planår')}</span>
                      <input
                        type="text"
                        disabled={!canWrite}
                        value={goalYear}
                        onChange={(e) => {
                          setGoalYear(e.target.value);
                          setDirty(true);
                        }}
                        className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 font-mono text-xs text-[var(--ink)]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-[var(--ink)]">{t('Owner', 'Ägare')}</span>
                      <input
                        type="text"
                        disabled={!canWrite}
                        value={goalOwnerName}
                        onChange={(e) => {
                          setGoalOwnerName(e.target.value);
                          setDirty(true);
                        }}
                        list="safeqms-known-owners"
                        className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                      />
                    </label>
                  </div>

                  {goalHorizon === 'strategic' && (
                    <label className="block space-y-1">
                      <span className="font-semibold text-[var(--ink)]">{t('End year (multi-year)', 'Slutår (flerårigt)')}</span>
                      <input
                        type="text"
                        disabled={!canWrite}
                        value={goalEndYear}
                        onChange={(e) => {
                          setGoalEndYear(e.target.value);
                          setDirty(true);
                        }}
                        placeholder={String(Number(resolveFourDigitYearOrCurrent(goalYear, defaultYear)) + 2)}
                        className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 font-mono text-xs text-[var(--ink)]"
                      />
                    </label>
                  )}

                  <label className="block space-y-1">
                    <span className="font-semibold text-[var(--ink)]">{t('How it will be achieved', 'Hur målet ska nås (plan)')}</span>
                    <textarea
                      rows={2}
                      disabled={!canWrite}
                      value={goalPlanWhat}
                      onChange={(e) => {
                        setGoalPlanWhat(e.target.value);
                        setDirty(true);
                      }}
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-2 text-xs text-[var(--ink)]"
                    />
                  </label>

                  {canWrite && (
                    <button
                      type="button"
                      data-testid="editor-save-goal-btn"
                      disabled={saving}
                      onClick={() => void handleSaveGoal()}
                      className="min-h-[44px] sm:min-h-[38px] w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{saving ? t('Saving...', 'Sparar...') : goalId ? t('Save goal changes', 'Spara måländringar') : t('Create goal', 'Skapa mål')}</span>
                    </button>
                  )}
                </section>
              )}

              {/* Step 3: Initiative */}
              {(mode === 'direct' || step === 3) && (
                <section className="space-y-3 pt-1">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                    {t('3. Linked Initiative', '3. Kopplat initiativ')}
                  </h3>
                  {!canWrite && goalId && (
                    <div data-testid="editor-readonly-initiatives" className="space-y-1.5">
                      {linkedVisibleInitiatives.length > 0 ? (
                        linkedVisibleInitiatives.map((init) => (
                          <div
                            key={init.id}
                            className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/50 px-3 py-2 space-y-0.5"
                          >
                            <div className="font-semibold text-[var(--ink)] flex items-center justify-between gap-2">
                              <span>{init.title}</span>
                              <StatusBadge label={tStatus(init.status)} />
                            </div>
                            <div className="text-[11px] text-[var(--muted)]">
                              {t('Owner', 'Ansvarig')}: <span className="text-[var(--ink)]">{init.owner || t('Not recorded', 'Ej dokumenterat')}</span>
                            </div>
                            {init.description && (
                              <div className="text-[11px] text-[var(--muted)]">{init.description}</div>
                            )}
                          </div>
                        ))
                      ) : (
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/40 px-3 py-2 text-[11px] text-[var(--muted)]">
                          {t('No linked initiatives recorded for this goal.', 'Inga kopplade initiativ dokumenterade för detta mål.')}
                        </div>
                      )}
                    </div>
                  )}
                  {(canWrite || !goalId) && (
                    <>
                      <label className="block space-y-1">
                        <span className="font-semibold text-[var(--ink)]">{t('Initiative title', 'Initiativtitel')}</span>
                        <input
                          type="text"
                          disabled={!canWrite}
                          data-testid="editor-init-title"
                          value={initTitle}
                          onChange={(e) => {
                            setInitTitle(e.target.value);
                            setDirty(true);
                          }}
                          placeholder={t('e.g. SMED changeover workshop Line 2', 't.ex. SMED-projekt för omställning Linje 2')}
                          className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                        />
                      </label>
                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="space-y-1">
                          <span className="font-semibold text-[var(--ink)]">{t('Owner', 'Ansvarig')}</span>
                          <input
                            type="text"
                            disabled={!canWrite}
                            value={initOwner}
                            onChange={(e) => {
                              setInitOwner(e.target.value);
                              setDirty(true);
                            }}
                            list="safeqms-known-owners"
                            className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold text-[var(--ink)]">{t('Influence strength', 'Påverkansstyrka')}</span>
                          <select
                            disabled={!canWrite}
                            value={initStrength}
                            onChange={(e) => setInitStrength(Number(e.target.value) as 0 | 0.5 | 1 | 2)}
                            className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                          >
                            <option value={2}>{t('Strong ●', 'Stark ●')}</option>
                            <option value={1}>{t('Medium ◐', 'Medel ◐')}</option>
                            <option value={0.5}>{t('Weak ○', 'Svag ○')}</option>
                          </select>
                        </label>
                      </div>
                      <label className="block space-y-1">
                        <span className="font-semibold text-[var(--ink)]">{t('Description', 'Beskrivning')}</span>
                        <textarea
                          rows={2}
                          disabled={!canWrite}
                          value={initDesc}
                          onChange={(e) => {
                            setInitDesc(e.target.value);
                            setDirty(true);
                          }}
                          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-2 text-xs text-[var(--ink)]"
                        />
                      </label>
                    </>
                  )}
                  {canWrite && (
                    <button
                      type="button"
                      data-testid="editor-save-init-btn"
                      disabled={saving}
                      onClick={() => void handleSaveInitiative()}
                      className="min-h-[44px] sm:min-h-[38px] w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-teal-700 bg-teal-700/10 px-3 py-2 text-xs font-semibold text-teal-900 dark:text-teal-200 hover:bg-teal-700/20 disabled:opacity-50 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{initId ? t('Update initiative', 'Uppdatera initiativ') : t('Save & link initiative', 'Spara & koppla initiativ')}</span>
                    </button>
                  )}
                </section>
              )}

              {/* Step 4: KPI Binding or Creation */}
              {(mode === 'direct' || step === 4) && (
                <section className="space-y-3 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                      {t('4. Unit-bound KPI', '4. Enhetskopplad KPI')}
                    </h3>
                    {canWrite && (
                      <div className="inline-flex rounded-md border border-[var(--border-strong)] bg-[var(--bg)] p-0.5 text-[11px] font-semibold">
                        <button
                          type="button"
                          onClick={() => setKpiMode('existing')}
                          className={`px-2 py-1 rounded cursor-pointer ${kpiMode === 'existing' ? 'bg-teal-700 text-white' : 'text-[var(--muted)]'}`}
                        >
                          {t('Select', 'Välj')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setKpiMode('new')}
                          className={`px-2 py-1 rounded cursor-pointer ${kpiMode === 'new' ? 'bg-teal-700 text-white' : 'text-[var(--muted)]'}`}
                        >
                          {t('Create new', 'Skapa ny')}
                        </button>
                      </div>
                    )}
                  </div>

                  {kpiMode === 'existing' ? (
                    <label className="block space-y-1">
                      <span className="font-semibold text-[var(--ink)]">
                        {units.length && goalUnitId
                          ? `${t('KPI series for', 'KPI-serie för')} ${getUnitBreadcrumb(index, goalUnitId)}`
                          : t('Linked KPI series', 'Kopplad KPI-serie')}
                      </span>
                      <select
                        disabled={!canWrite}
                        data-testid="editor-kpi-series-select"
                        value={selectedSeriesId}
                        onChange={(e) => {
                          setSelectedSeriesId(e.target.value);
                          setDirty(true);
                        }}
                        className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                      >
                        <option value="">{t('— No KPI bound —', '— Ingen KPI kopplad —')}</option>
                        {sameUnitSeries.map((s) => {
                          const def = kpiDefs.find((d) => d.id === s.definitionId);
                          return (
                            <option key={s.id} value={s.id}>
                              {def?.name || def?.code || t('Unit KPI', 'Enhets-KPI')} ({def?.unit || ''}{hierarchyData ? `, ${s.year}` : ''})
                            </option>
                          );
                        })}
                      </select>
                      {sameUnitSeries.length === 0 && (
                        <p className="text-[11px] text-[var(--muted)]">
                          {canWrite
                            ? t('No KPI series exist for this unit yet. Switch to "Create new".', 'Ingen KPI-serie finns för denna enhet ännu. Välj "Skapa ny".')
                            : t('No KPI series linked.', 'Ingen KPI-serie kopplad.')}
                        </p>
                      )}
                    </label>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-3 gap-2">
                        <label className="space-y-1">
                          <span className="font-semibold">{t('Code', 'Kod')}</span>
                          <input
                            type="text"
                            value={newKpiCode}
                            onChange={(e) => setNewKpiCode(e.target.value)}
                            placeholder="OEE"
                            className="min-h-[40px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 font-mono text-xs"
                          />
                        </label>
                        <label className="col-span-2 space-y-1">
                          <span className="font-semibold">{t('KPI name', 'KPI-namn')}</span>
                          <input
                            type="text"
                            data-testid="editor-new-kpi-name"
                            value={newKpiName}
                            onChange={(e) => setNewKpiName(e.target.value)}
                            placeholder={t('Changeover time', 'Omställningstid')}
                            className="min-h-[40px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs"
                          />
                        </label>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <label className="space-y-1">
                          <span className="font-semibold">{t('Unit', 'Enhet')}</span>
                          <input
                            type="text"
                            value={newKpiUnit}
                            onChange={(e) => setNewKpiUnit(e.target.value)}
                            placeholder="min"
                            className="min-h-[40px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs"
                          />
                        </label>
                        <label className="col-span-2 space-y-1">
                          <span className="font-semibold">{t('Direction', 'Riktning')}</span>
                          <select
                            value={newKpiDirection}
                            onChange={(e) => setNewKpiDirection(e.target.value as 'higher' | 'lower' | 'range')}
                            className="min-h-[40px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs"
                          >
                            <option value="higher">{t('Higher is better', 'Högre är bättre')}</option>
                            <option value="lower">{t('Lower is better', 'Lägre är bättre')}</option>
                            <option value="range">{t('Target range', 'Målintervall')}</option>
                          </select>
                        </label>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <label className="space-y-1">
                          <span className="font-semibold">{t('Monthly target', 'Månadsmål')}</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={newKpiTarget}
                            onChange={(e) => setNewKpiTarget(e.target.value)}
                            placeholder="30"
                            className="min-h-[40px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 font-mono text-xs"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold">Tol ±</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={newKpiTolerance}
                            onChange={(e) => setNewKpiTolerance(e.target.value)}
                            placeholder="2"
                            className="min-h-[40px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 font-mono text-xs"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold">{t('Initial actual', 'Startutfall')}</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={newKpiInitialActual}
                            onChange={(e) => setNewKpiInitialActual(e.target.value)}
                            placeholder="—"
                            className="min-h-[40px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 font-mono text-xs"
                          />
                        </label>
                      </div>
                    </div>
                  )}

                  {canWrite && (
                    <button
                      type="button"
                      data-testid="editor-save-kpi-btn"
                      disabled={saving}
                      onClick={() => void handleSaveKpiBinding()}
                      className="min-h-[44px] sm:min-h-[38px] w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-teal-700 bg-teal-700/10 px-3 py-2 text-xs font-semibold text-teal-900 dark:text-teal-200 hover:bg-teal-700/20 disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{kpiMode === 'new' ? t('Create & bind KPI', 'Skapa & koppla KPI') : t('Bind selected KPI', 'Koppla vald KPI')}</span>
                    </button>
                  )}

                  {/* Transparent unit-mismatch block (e.g. K-003 "h" vs G-012 "stops/wk") — NEVER compared */}
                  {strictUnitConflict && activeGoal && inspectedSeries && inspectedKpiDef && (
                    <div
                      data-testid="editor-kpi-unit-mismatch"
                      className="rounded-lg border border-rose-600/40 bg-rose-600/10 p-3 text-[11px] text-rose-950 dark:text-rose-200 space-y-1"
                    >
                      <div className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{t('Unit mismatch — goal and KPI are not compared', 'Enhetskonflikt — mål och KPI jämförs ej')}</span>
                      </div>
                      <div>
                        {t(
                          `Goal "${activeGoal.title}" uses unit "${activeGoal.unit}", while linked KPI "${inspectedKpiDef.name}" (${inspectedSeries.id}) uses "${inspectedKpiDef.unit}". Targets and actuals are kept strictly separated until resolved by owner decision.`,
                          `Målet "${activeGoal.title}" använder enheten "${activeGoal.unit}", medan kopplad KPI "${inspectedKpiDef.name}" (${inspectedSeries.id}) mäts i "${inspectedKpiDef.unit}". Målvärden och utfall jämförs inte förrän ägarbeslut fattats.`
                        )}
                      </div>
                    </div>
                  )}

                  {labelVarianceNotice && activeGoal && inspectedKpiDef && !strictUnitConflict && (
                    <div className="rounded-lg border border-amber-600/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-950 dark:text-amber-200">
                      {t(
                        `Unit label variance: goal specifies "${activeGoal.unit}", KPI specifies "${inspectedKpiDef.unit}".`,
                        `Enhetsetikett skiljer sig: målet anger "${activeGoal.unit}", KPI:n anger "${inspectedKpiDef.unit}".`
                      )}
                    </div>
                  )}

                  {/* Transparent shared KPI disclosure (never picks first goal or attributes shared actuals to one unit) */}
                  {inspectedSeries && inspectedKpiDef && inspectedSharingGoals.length > 1 && (
                    <div
                      data-testid="editor-shared-kpi-disclosure"
                      className="rounded-lg border border-amber-600/35 bg-amber-500/10 p-3 text-[11px] text-amber-950 dark:text-amber-200 space-y-1.5"
                    >
                      <div className="font-bold">
                        {t(
                          `Shared KPI series (${inspectedSharingGoals.length} visible goals) — historical actuals are shared, not split per unit`,
                          `Delad KPI-serie (${inspectedSharingGoals.length} synliga mål) — historiska utfall är gemensamma, inte uppdelade per enhet`
                        )}
                      </div>
                      <div className="space-y-1">
                        {inspectedSharingGoals.map((sg) => {
                          const sgPeriod = formatGoalPeriodLabel(sg);
                          const sgMismatch = hasStrictUnitMismatch(sg.unit, inspectedKpiDef.unit);
                          return (
                            <div key={sg.id} className="flex flex-wrap items-center justify-between gap-1 rounded border border-amber-600/20 bg-[var(--surface)]/70 px-2 py-1 text-[var(--ink)]">
                              <span className="truncate">
                                <strong>{sg.id}</strong> · {sg.title}{' '}
                                <span className="text-[var(--muted)]">
                                  ({sg.horizon === 'strategic' ? t('Strategic', 'Strategiskt') : t('Annual', 'Årsmål')}
                                  {sgPeriod ? ` ${sgPeriod}` : ''})
                                </span>
                              </span>
                              <span className="font-mono font-semibold shrink-0">
                                {sg.target ?? '—'} {sg.unit || inspectedKpiDef.unit}
                                {sgMismatch && (
                                  <span className="ml-1 text-rose-700 dark:text-rose-300">
                                    ({t('unit mismatch', 'enhetskonflikt')})
                                  </span>
                                )}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Explicit review & alignment of future KPI monthly targets vs approved goal (horizon-aware Hoshin rule) */}
                  {!strictUnitConflict && activeGoal && activeGoalSeries && activeGoalKpiDef && kpiPlanAlignment && activeGoal.approval === 'Approved' && (
                    <div
                      data-testid="editor-kpi-plan-review"
                      className={`rounded-lg border p-3 space-y-2.5 text-[11px] ${
                        kpiPlanAlignment.horizonMismatch || kpiPlanAlignment.yearMismatch
                          ? 'border-[var(--border-strong)] bg-[var(--surface)]'
                          : kpiPlanAlignment.needsReview
                            ? 'border-amber-600/40 bg-amber-500/8'
                            : 'border-emerald-600/30 bg-emerald-600/6'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-bold text-[var(--ink)] flex items-center gap-1.5">
                          {kpiPlanAlignment.horizonMismatch || kpiPlanAlignment.yearMismatch ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-300 shrink-0" />
                          ) : kpiPlanAlignment.needsReview ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300 shrink-0" />
                          )}
                          {kpiPlanAlignment.horizonMismatch
                            ? t('Strategic goal vs. annual KPI plan', 'Strategiskt mål mot KPI-årsplan')
                            : kpiPlanAlignment.yearMismatch
                              ? t('Goal year vs. KPI series year', 'Målår mot KPI-seriens år')
                              : t('Approved year target vs. KPI monthly plan', 'Godkänt årsmål mot KPI-månadsplan')}
                        </span>
                        <span className="text-[10px] font-semibold text-[var(--muted)]">
                          {kpiPlanAlignment.horizonMismatch
                            ? t('Different time horizons', 'Olika tidshorisonter')
                            : kpiPlanAlignment.yearMismatch
                              ? t('Different years', 'Olika år')
                              : kpiPlanAlignment.needsReview
                                ? t('Review needed', 'Behöver granskas')
                                : t('Aligned', 'I synk')}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 tabular-nums">
                        <div className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
                          <div className="text-[10px] uppercase tracking-wide text-[var(--muted)]">
                            {kpiPlanAlignment.horizonMismatch
                              ? t(
                                  `Strategic goal${kpiPlanAlignment.goalPeriodLabel ? ` (${kpiPlanAlignment.goalPeriodLabel})` : ''}`,
                                  `Strategiskt mål${kpiPlanAlignment.goalPeriodLabel ? ` (${kpiPlanAlignment.goalPeriodLabel})` : ''}`
                                )
                              : `${t('Approved year target', 'Godkänt årsmål')}${kpiPlanAlignment.goalPeriodLabel ? ` ${kpiPlanAlignment.goalPeriodLabel}` : ''} (Rev ${activeGoal.revision || 1})`}
                          </div>
                          <div className="font-bold text-[var(--ink)]">
                            {kpiPlanAlignment.approvedGoalTarget ?? '—'} {kpiPlanAlignment.approvedGoalUnit}
                          </div>
                        </div>
                        <div className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
                          <div className="text-[10px] uppercase tracking-wide text-[var(--muted)]">
                            {t(
                              `KPI plan ${activeGoalSeries.year} (year-end)`,
                              `KPI-plan ${activeGoalSeries.year} (årsslut)`
                            )}
                          </div>
                          <div className="font-bold text-[var(--ink)]">
                            {kpiPlanAlignment.kpiEndOfYearTarget ?? '—'} {kpiPlanAlignment.kpiUnit}
                            <span className="font-normal text-[var(--muted)]">
                              {' '}({t('selected month', 'vald månad')}: {kpiPlanAlignment.kpiSelectedMonthTarget ?? '—'} {kpiPlanAlignment.kpiUnit})
                            </span>
                          </div>
                        </div>
                      </div>

                      {kpiPlanAlignment.horizonMismatch && (
                        <div
                          data-testid="editor-kpi-horizon-notice"
                          className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-[var(--muted)] space-y-1"
                        >
                          <div>
                            {t(
                              `A multi-year strategic goal (${kpiPlanAlignment.goalPeriodLabel}) is not compared directly against the ${activeGoalSeries.year} KPI plan and cannot mass-update monthly targets.`,
                              `Ett flerårigt strategiskt mål (${kpiPlanAlignment.goalPeriodLabel}) jämförs inte direkt med ${activeGoalSeries.year} års KPI-plan och kan inte massuppdatera månadsmål.`
                            )}
                          </div>
                          {kpiPlanAlignment.linkedAnnualGoals.length > 0 && (
                            <div className="text-[var(--ink)] font-medium">
                              {t(`Linked ${activeGoalSeries.year} annual goal`, `Kopplat årsmål ${activeGoalSeries.year}`)}:{' '}
                              {kpiPlanAlignment.linkedAnnualGoals
                                .map((ag) => `${ag.title} (${ag.target} ${ag.unit || kpiPlanAlignment.kpiUnit})`)
                                .join(' · ')}
                            </div>
                          )}
                        </div>
                      )}

                      {kpiPlanAlignment.yearMismatch && (
                        <div className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-[var(--muted)]">
                          {t(
                            `Goal year (${kpiPlanAlignment.goalPeriodLabel}) differs from KPI series year (${activeGoalSeries.year}). No direct comparison or mass update is allowed.`,
                            `Målets år (${kpiPlanAlignment.goalPeriodLabel}) skiljer sig från KPI-seriens år (${activeGoalSeries.year}). Direkt jämförelse och massuppdatering är blockerad.`
                          )}
                        </div>
                      )}

                      {!kpiPlanAlignment.horizonMismatch && !kpiPlanAlignment.yearMismatch && kpiPlanAlignment.aligned && (
                        <div
                          data-testid="editor-kpi-plan-aligned-note"
                          className="text-[var(--ink)]"
                        >
                          {kpiPlanAlignment.isSteppedPlan
                            ? t(
                                `Stepped monthly plan reaches the approved year-end target (${kpiPlanAlignment.approvedGoalTarget} ${kpiPlanAlignment.approvedGoalUnit}). No deviation or mass update is needed.`,
                                `Stegvis månadsplan når det godkända årsslutsmålet (${kpiPlanAlignment.approvedGoalTarget} ${kpiPlanAlignment.approvedGoalUnit}). Ingen avvikelse eller massuppdatering behövs.`
                              )
                            : t(
                                `Year-end KPI plan matches the approved annual target (${kpiPlanAlignment.approvedGoalTarget} ${kpiPlanAlignment.approvedGoalUnit}).`,
                                `KPI-planens årsslutsmål stämmer med godkänt årsmål (${kpiPlanAlignment.approvedGoalTarget} ${kpiPlanAlignment.approvedGoalUnit}).`
                              )}
                        </div>
                      )}

                      {!kpiPlanAlignment.horizonMismatch && !kpiPlanAlignment.yearMismatch && kpiPlanAlignment.unitMismatch && (
                        <div className="rounded border border-rose-600/35 bg-rose-600/10 px-2 py-1.5 text-rose-900 dark:text-rose-200 font-medium">
                          {t(
                            `Cannot align automatically: approved goal unit (${kpiPlanAlignment.approvedGoalUnit}) differs from KPI unit (${kpiPlanAlignment.kpiUnit}).`,
                            `Kan inte justeras automatiskt: godkänt mål använder ${kpiPlanAlignment.approvedGoalUnit} medan KPI-serien använder ${kpiPlanAlignment.kpiUnit}.`
                          )}
                        </div>
                      )}

                      {!kpiPlanAlignment.horizonMismatch && !kpiPlanAlignment.yearMismatch && kpiPlanAlignment.needsReview && kpiPlanAlignment.isSharedSeries && (
                        <div className="rounded border border-amber-600/35 bg-amber-500/12 px-2 py-1.5 space-y-1.5 text-amber-950 dark:text-amber-200">
                          <div className="font-medium">
                            {t(
                              `Shared KPI series (${kpiPlanAlignment.sharedGoalCount} goals): ${kpiPlanAlignment.sharedGoalTitles.join(', ')}. Updating future KPI monthly targets never modifies other goals' own approved targets.`,
                              `Delad KPI-serie (${kpiPlanAlignment.sharedGoalCount} mål): ${kpiPlanAlignment.sharedGoalTitles.join(', ')}. Uppdatering av framtida KPI-månadsmål ändrar aldrig andra måls egna godkända årsmål.`
                            )}
                          </div>
                          {canWrite && (
                            <label className="flex items-start gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                data-testid="editor-kpi-align-shared-confirm"
                                checked={allowSharedConfirm}
                                onChange={(e) => setAllowSharedConfirm(e.target.checked)}
                                className="mt-0.5"
                              />
                              <span>
                                {t(
                                  'I confirm updating selected future unmeasured KPI periods for this shared series.',
                                  'Jag bekräftar att utvalda framtida omätta KPI-perioder i denna delade serie ska uppdateras.'
                                )}
                              </span>
                            </label>
                          )}
                        </div>
                      )}

                      {!kpiPlanAlignment.horizonMismatch && !kpiPlanAlignment.yearMismatch && kpiPlanAlignment.needsReview && !kpiPlanAlignment.unitMismatch && (
                        <>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="flex items-center gap-2 text-[11px] font-semibold text-[var(--ink)]">
                              <span>{t('From month', 'Från månad')}:</span>
                              <select
                                disabled={!canWrite}
                                data-testid="editor-kpi-align-from-month"
                                value={alignFromMonth}
                                onChange={(e) => setAlignFromMonth(Number(e.target.value))}
                                className="min-h-[34px] rounded border border-[var(--border-strong)] bg-[var(--bg)] px-2 text-xs"
                              >
                                {Array.from({ length: 12 }, (_, mIdx) => {
                                  const hasActual = activeGoalSeries.values[mIdx] !== null && activeGoalSeries.values[mIdx] !== undefined;
                                  const isPassed = mIdx < reportingMonth;
                                  return (
                                    <option key={mIdx} value={mIdx} disabled={isPassed}>
                                      {formatMonthName(mIdx, lang, true)} {activeGoalSeries.year}
                                      {isPassed
                                        ? ` (${t('passed · protected', 'passerad · skyddad')})`
                                        : hasActual
                                          ? ` (${t('measured · protected', 'mätt · skyddad')})`
                                          : ''}
                                    </option>
                                  );
                                })}
                              </select>
                            </label>
                            {kpiPlanAlignment.isSteppedPlan && (
                              <span className="text-[10px] font-medium text-teal-800 dark:text-teal-300">
                                {t('Progression preserved in suggestions', 'Progression bevaras i förslagen')}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                            {kpiPlanAlignment.editableFutureMonthIndices.map((mIdx) => {
                              const checked = selectedAlignMonths.includes(mIdx);
                              const prevVal = activeGoalSeries.targets[mIdx];
                              return (
                                <div
                                  key={mIdx}
                                  className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1 space-y-1 tabular-nums"
                                >
                                  <label className="flex items-center gap-1.5 text-[10px] font-semibold cursor-pointer">
                                    <input
                                      type="checkbox"
                                      disabled={!canWrite}
                                      data-testid={`editor-kpi-align-month-${mIdx}`}
                                      checked={checked}
                                      onChange={(e) => {
                                        setSelectedAlignMonths((prev) =>
                                          e.target.checked
                                            ? [...prev, mIdx].sort((a, b) => a - b)
                                            : prev.filter((x) => x !== mIdx)
                                        );
                                      }}
                                    />
                                    <span>{formatMonthName(mIdx, lang, true)}</span>
                                    <span className="text-[var(--muted)] font-normal">({prevVal ?? '—'})</span>
                                  </label>
                                  {checked && (
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      disabled={!canWrite}
                                      aria-label={`${formatMonthName(mIdx, lang, true)} target`}
                                      data-testid={`editor-kpi-align-target-${mIdx}`}
                                      value={periodTargetDrafts[mIdx] ?? ''}
                                      onChange={(e) =>
                                        setPeriodTargetDrafts((prev) => ({
                                          ...prev,
                                          [mIdx]: e.target.value,
                                        }))
                                      }
                                      className="w-full min-h-[28px] rounded border border-[var(--border-strong)] bg-[var(--bg)] px-1.5 font-mono text-[11px]"
                                    />
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          <div className="text-[10px] text-[var(--muted)] space-y-0.5">
                            <div>
                              <strong>{t('Protected (passed / measured)', 'Skyddade (passerade / mätta)')}:</strong>{' '}
                              {(() => {
                                const protectedMonths = Array.from({ length: 12 }, (_, i) => i).filter(
                                  (i) =>
                                    i < reportingMonth ||
                                    (activeGoalSeries.values[i] !== null && activeGoalSeries.values[i] !== undefined)
                                );
                                return protectedMonths.length > 0
                                  ? protectedMonths.map((m) => formatMonthName(m, lang, true)).join(', ')
                                  : t('None', 'Inga');
                              })()}
                            </div>
                          </div>

                          {canWrite && selectedAlignMonths.length > 0 && (
                            <button
                              type="button"
                              data-testid="editor-kpi-align-apply-btn"
                              disabled={saving || (kpiPlanAlignment.isSharedSeries && !allowSharedConfirm)}
                              onClick={() => void handleAlignKpiPlan()}
                              className="min-h-[38px] w-full rounded-md bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50 cursor-pointer"
                            >
                              {t(
                                `Update ${selectedAlignMonths.length} selected future KPI target(s)`,
                                `Uppdatera ${selectedAlignMonths.length} utvalda framtida KPI-mål`
                              )}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Transparent 12-month KPI plan & actuals read-only preview (missing months shown as "—", never 0) */}
                  {inspectedSeries && inspectedKpiDef && !strictUnitConflict && (
                    <div
                      data-testid="editor-kpi-monthly-preview"
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3 space-y-2 text-[11px]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-bold text-[var(--ink)]">
                          {t('Monthly KPI plan & recorded actuals', 'Månadsvis KPI-plan & registrerade utfall')} ({inspectedKpiDef.unit})
                        </span>
                        <span className="text-[10px] text-[var(--muted)]">
                          {t('Unrecorded months shown as —', 'Ej mätta månader visas som —')}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 tabular-nums">
                        {Array.from({ length: 12 }, (_, mIdx) => {
                          const tgt = inspectedSeries.targets[mIdx];
                          const act = inspectedSeries.values[mIdx];
                          const isSelectedMonth = mIdx === reportingMonth;
                          return (
                            <div
                              key={mIdx}
                              className={`rounded border px-2 py-1 ${
                                isSelectedMonth
                                  ? 'border-teal-700/50 bg-teal-700/10'
                                  : 'border-[var(--border)] bg-[var(--surface)]'
                              }`}
                            >
                              <div className="text-[10px] font-semibold text-[var(--muted)]">
                                {formatMonthName(mIdx, lang, true)}
                              </div>
                              <div className="text-[11px] font-mono">
                                <strong className="text-[var(--ink)]">{act ?? '—'}</strong>
                                <span className="text-[var(--muted)]"> / {tgt ?? '—'}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Step 5: Owners, Completeness Review & Formal Submit */}
              {(mode === 'direct' || step === 5) && (
                <section className="space-y-3 pt-1">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                    {t('5. Ownership & Completeness', '5. Ägarskap & kontroll')}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="space-y-1">
                      <span className="font-semibold text-[var(--ink)]">{t('Primary owner ●', 'Primär ägare ●')}</span>
                      <input
                        type="text"
                        disabled={!canWrite}
                        data-testid="editor-primary-owner"
                        value={primaryOwnerName}
                        onChange={(e) => {
                          setPrimaryOwnerName(e.target.value);
                          setDirty(true);
                        }}
                        list="safeqms-known-owners"
                        className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-[var(--ink)]">{t('Support owner ◐', 'Stödägare ◐')}</span>
                      <input
                        type="text"
                        disabled={!canWrite}
                        value={supportOwnerName}
                        onChange={(e) => {
                          setSupportOwnerName(e.target.value);
                          setDirty(true);
                        }}
                        list="safeqms-known-owners"
                        className="min-h-[44px] sm:min-h-[38px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                      />
                    </label>
                  </div>

                  {canWrite && (
                    <button
                      type="button"
                      data-testid="editor-save-owners-btn"
                      disabled={saving || !selectedSeriesId}
                      onClick={() => void handleSaveOwners()}
                      className="min-h-[44px] sm:min-h-[38px] w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-teal-700 bg-teal-700/10 px-3 py-2 text-xs font-semibold text-teal-900 dark:text-teal-200 hover:bg-teal-700/20 disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{t('Save KPI owners', 'Spara KPI-ägare')}</span>
                    </button>
                  )}

                  {/* Relevant checks */}
                  {activeChecks.length > 0 && (
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/50 p-3 space-y-1.5">
                      <div className="text-[11px] font-bold text-[var(--ink)]">
                        {t('Completeness checks for visible plan', 'Kontroller för synlig plan')}
                      </div>
                      {activeChecks.slice(0, 6).map((chk) => (
                        <button
                          key={chk.id}
                          type="button"
                          onClick={() => {
                            if (chk.entityType === 'goal') {
                              const found = allHierarchyGoals.find((g) => g.id === chk.entityId);
                              if (found) hydrateGoalFields(found, found.kpiSeriesId || '', undefined, chk.targetStep);
                            } else if (chk.entityType === 'kpi') {
                              const matching = allHierarchyGoals.filter((g) => g.kpiSeriesId === chk.entityId);
                              hydrateGoalFields(matching.length === 1 ? matching[0] : undefined, chk.entityId, undefined, chk.targetStep);
                            }
                            if (chk.code === 'LEGACY_APPROVAL_SNAPSHOTS') {
                              setTab('catchball');
                            } else {
                              setStep(chk.targetStep);
                            }
                          }}
                          className="w-full text-left flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-[var(--surface)] text-[11px] cursor-pointer"
                        >
                          <AlertTriangle className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${chk.severity === 'error' ? 'text-rose-600' : 'text-amber-600'}`} />
                          <span>{lang === 'en' ? chk.messageEn : chk.messageSv}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Actions: Catchball vs Formal Approval */}
                  {goalId && canWrite && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border)]">
                      <button
                        type="button"
                        onClick={() => setTab('catchball')}
                        className="min-h-[40px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                      >
                        <MessageSquareMore className="w-3.5 h-3.5" />
                        <span>{t('Negotiate (Catchball)', 'Förhandla (Catchball)')}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="editor-submit-approval-btn"
                        onClick={async () => {
                          await submitGoal(goalId);
                          toast(t('Submitted for formal approval.', 'Skickat till formellt godkännande.'), 'info');
                        }}
                        className="min-h-[40px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{t('Submit for approval', 'Skicka för godkännande')}</span>
                      </button>
                    </div>
                  )}
                </section>
              )}
            </>
          ) : (
            /* Catchball Tab */
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/50 p-3 text-[11px] text-[var(--muted)]">
                {t(
                  'Negotiation and formal approval are strictly separated. Counterproposals never silently overwrite an approved goal target.',
                  'Förhandling och formellt godkännande är separerade. Motförslag skriver aldrig tyst över ett godkänt målvärde.'
                )}
              </div>

              {!goalId ? (
                <p className="text-xs text-[var(--muted)]">
                  {canWrite
                    ? t('Select or save a goal in the Plan tab first.', 'Välj eller spara ett mål under Plan-fliken först.')
                    : t('Select a goal above to inspect its Catchball threads and approvals.', 'Välj ett mål ovan för att granska dess Catchball-trådar och godkännanden.')}
                </p>
              ) : (
                <>
                  {/* Existing Catchball Threads */}
                  {activeGoalCatchballs.map((cb) => {
                    const turnRole = cbTurn(cb);
                    const canCounter = canWrite && cbCanAct(cb, 'counter', activeRole, goals, initiatives);
                    const canAlign = canWrite && cbCanAct(cb, 'align', activeRole, goals, initiatives);
                    const canSubmitApproval = canWrite && cbCanAct(cb, 'approval', activeRole, goals, initiatives);

                    return (
                      <div key={cb.id} className="rounded-lg border border-[var(--border-strong)] p-3.5 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-[11px] font-bold text-teal-700 dark:text-teal-400">
                              {t('Negotiation', 'Förhandling')} · Rev {cb.revision ?? 1}
                            </div>
                            <div className="font-semibold text-[var(--ink)]">
                              {turnRole
                                ? `${t('Waiting for', 'Väntar på')}: ${turnRole}`
                                : t('No active turn', 'Ingen aktiv åtgärd')}
                            </div>
                          </div>
                          <StatusBadge label={tStatus(cb.status)} />
                        </div>
                        <div className="text-xs tabular-nums">
                          {t('Current proposal', 'Aktuellt förslag')}: <strong>{cb.proposal.target}</strong> · {cb.proposal.resources || '—'}
                        </div>
                        <div className="space-y-1.5 border-t border-[var(--border)] pt-2">
                          {cb.messages.map((m) => (
                            <div key={m.id} className="text-[11px]">
                              <span className="font-semibold">{m.by}</span>{' '}
                              <span className="text-[var(--muted)]">({m.kind}, {m.at}):</span> {m.text}
                            </div>
                          ))}
                        </div>
                        {canCounter && (
                          <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="text"
                                inputMode="decimal"
                                data-testid={`editor-cb-counter-target-${cb.id}`}
                                value={counterTarget}
                                onChange={(e) => setCounterTarget(e.target.value)}
                                placeholder={String(cb.proposal.target)}
                                className="min-h-[38px] rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-2 font-mono text-xs"
                              />
                              <input
                                type="text"
                                value={counterResources}
                                onChange={(e) => setCounterResources(e.target.value)}
                                placeholder={t('Resources', 'Resurser')}
                                className="min-h-[38px] rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-2 text-xs"
                              />
                            </div>
                            <input
                              type="text"
                              data-testid={`editor-cb-counter-reason-${cb.id}`}
                              value={counterReason}
                              onChange={(e) => setCounterReason(e.target.value)}
                              placeholder={t('Reason for counterproposal (required)', 'Motivering till motförslag (obligatorisk)')}
                              className="min-h-[38px] w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-2 text-xs"
                            />
                            <button
                              type="button"
                              data-testid={`editor-cb-counter-submit-${cb.id}`}
                              disabled={saving}
                              onClick={() => void handleSubmitCounter(cb)}
                              className="min-h-[38px] w-full rounded-md border border-teal-700 bg-teal-700/10 px-3 text-xs font-semibold text-teal-900 dark:text-teal-200 cursor-pointer"
                            >
                              {t('Send counterproposal', 'Skicka motförslag')}
                            </button>
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {canAlign && (
                            <button
                              type="button"
                              data-testid={`editor-cb-align-${cb.id}`}
                              onClick={() => void alignCatchball(cb.id)}
                              className="min-h-[36px] flex-1 rounded-md bg-emerald-700 px-3 text-xs font-semibold text-white cursor-pointer"
                            >
                              {t('Align', 'Enas')}
                            </button>
                          )}
                          {canSubmitApproval && (
                            <button
                              type="button"
                              data-testid={`editor-cb-approval-${cb.id}`}
                              onClick={() => void submitCatchballForApproval(cb.id)}
                              className="min-h-[36px] flex-1 rounded-md bg-teal-700 px-3 text-xs font-semibold text-white cursor-pointer"
                            >
                              {t('Send to formal approval', 'Skicka till formellt godkännande')}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Formal Approvals linked to this goal */}
                  {activeGoalApprovals.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                        {t('Formal Approvals', 'Formella godkännanden')}
                      </h4>
                      {activeGoalApprovals.map((app) => {
                        const goalTitlesById = Object.fromEntries(allHierarchyGoals.map((g) => [g.id, g.title]));
                        const defMap = new Map(kpiDefs.map((d) => [d.id, d.name]));
                        const kpiLabelsById = Object.fromEntries(
                          kpiSeries.map((s) => [s.id, defMap.get(s.definitionId) || s.definitionId])
                        );
                        const currSnap: Partial<GoalProposedSnapshot> | undefined =
                          app.currentSnapshot || (app.status === 'Pending' ? activeGoal : undefined);
                        const propSnap: Partial<GoalProposedSnapshot> | undefined =
                          app.proposedSnapshot ||
                          (app.proposedTarget !== undefined || app.proposedResources !== undefined
                            ? {
                                ...(app.proposedTarget !== undefined ? { target: app.proposedTarget } : {}),
                                ...(app.proposedResources !== undefined ? { resources: app.proposedResources } : {}),
                              }
                            : undefined);
                        return (
                          <div
                            key={app.id}
                            data-testid={`editor-approval-card-${app.id}`}
                            className="rounded-lg border border-[var(--border)] p-3 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="space-y-1 min-w-0">
                                <div className="text-[11px] font-bold flex flex-wrap items-center gap-1.5">
                                  <span>
                                    {t('Revision', 'Revision')} {app.revision ?? 1}
                                    {app.source === 'catchball'
                                      ? ' · Catchball'
                                      : app.source === 'draft'
                                        ? ` · ${t('Draft', 'Utkast')}`
                                        : ''}
                                  </span>
                                  <StatusBadge label={tStatus(app.status)} />
                                </div>
                                {app.status === 'Approved' && (
                                  <HistoricalApprovalMeta snapshot={app.approvedSnapshot} />
                                )}
                                {app.supersededReason && (
                                  <div className="text-[10px] text-amber-800 dark:text-amber-300">
                                    {app.supersededReason}
                                  </div>
                                )}
                              </div>
                              {app.status === 'Pending' && canWrite && isOrgWideRole(activeRole) && (
                                <div className="flex flex-wrap gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    data-testid={`editor-approve-btn-${app.id}`}
                                    onClick={() => void decideApprovalWithRevision?.(app.id, 'Approved', app.revision)}
                                    className="min-h-[34px] rounded-md bg-emerald-700 px-2.5 text-[11px] font-semibold text-white cursor-pointer"
                                  >
                                    {t('Approve', 'Godkänn')}
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`editor-reject-btn-${app.id}`}
                                    onClick={() => void decideApprovalWithRevision?.(app.id, 'Changes requested', app.revision)}
                                    className="min-h-[34px] rounded-md border border-[var(--border-strong)] px-2.5 text-[11px] font-semibold cursor-pointer"
                                  >
                                    {t('Request changes', 'Begär ändring')}
                                  </button>
                                </div>
                              )}
                            </div>
                            <ApprovalSnapshotDiff
                              current={currSnap}
                              proposed={propSnap}
                              isCurrentComplete={Boolean(app.currentSnapshot || (app.status === 'Pending' && activeGoal))}
                              isProposedComplete={Boolean(app.proposedSnapshot)}
                              fallbackUnit={activeGoal?.unit}
                              goalTitlesById={goalTitlesById}
                              kpiLabelsById={kpiLabelsById}
                              testId={`editor-approval-diff-${app.id}`}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {!canWrite && activeGoalCatchballs.length === 0 && activeGoalApprovals.length === 0 && (
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3 text-xs text-[var(--muted)]">
                      {t(
                        'No Catchball threads or formal approval records are recorded for this goal yet.',
                        'Inga Catchball-trådar eller godkännandeposter är dokumenterade för detta mål ännu.'
                      )}
                    </div>
                  )}

                  {/* Launch new Catchball proposal */}
                  {canWrite && (
                    <form onSubmit={handleLaunchCatchball} className="rounded-lg border border-[var(--border)] p-3.5 space-y-2.5">
                      <h4 className="text-xs font-bold text-[var(--ink)]">
                        {t('New Catchball proposal', 'Nytt Catchball-förslag')}
                      </h4>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1">
                          <span className="text-[11px] font-semibold">{t('Target', 'Målvärde')}</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            data-testid="editor-cb-new-target"
                            value={cbTarget}
                            onChange={(e) => setCbTarget(e.target.value)}
                            className="min-h-[38px] w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-2 font-mono text-xs"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-semibold">{t('Due', 'Svar senast')}</span>
                          <input
                            type="date"
                            value={cbDue}
                            onChange={(e) => setCbDue(e.target.value)}
                            className="min-h-[38px] w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-2 text-xs"
                          />
                        </label>
                      </div>
                      <input
                        type="text"
                        value={cbResources}
                        onChange={(e) => setCbResources(e.target.value)}
                        placeholder={t('Resources / support needed', 'Resurser / stöd')}
                        className="min-h-[38px] w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-2 text-xs"
                      />
                      <input
                        type="text"
                        value={cbReason}
                        onChange={(e) => setCbReason(e.target.value)}
                        placeholder={t('Proposal rationale', 'Motivering')}
                        className="min-h-[38px] w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-2 text-xs"
                      />
                      <button
                        type="submit"
                        data-testid="editor-cb-launch-btn"
                        disabled={saving}
                        className="min-h-[40px] w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{t('Send proposal', 'Skicka förslag')}</span>
                      </button>
                    </form>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer Guided Navigation */}
        {tab === 'editor' && mode === 'guided' && (
          <div className="px-4 py-3 border-t border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              disabled={step === 1}
              onClick={() => setStep((s) => Math.max(1, s - 1) as MatrixEditorStep)}
              className="min-h-[40px] inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] px-3 text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t('Back', 'Tillbaka')}</span>
            </button>
            <span className="text-[11px] font-mono text-[var(--muted)]">{step} / 5</span>
            <button
              type="button"
              disabled={step === 5}
              onClick={() => setStep((s) => Math.min(5, s + 1) as MatrixEditorStep)}
              className="min-h-[40px] inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
            >
              <span>{t('Next', 'Nästa')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <datalist id="safeqms-known-owners">
          {knownOwners.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </div>
    </div>
  );
};
