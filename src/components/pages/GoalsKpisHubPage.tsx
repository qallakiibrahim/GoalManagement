import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Check,
  Eye,
  GitBranch,
  Lock,
  Plus,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  InjectedHierarchyData,
  InjectedHierarchyKpiDefinition,
  InjectedHierarchyKpiSeries,
  useWorkspace,
} from '../../context/WorkspaceDataContext';
import {
  computeKpiMonthStatus,
  computeKpiStatus,
  isLimitedRole,
  roleCan,
  visibleToRole,
  xm4Ancestors,
} from '../../domain/syncEngine';
import { Card, SectionHeader, StatusBadge } from '../ui/Badge';
import { ScopeBar } from '../ui/ScopeBar';
import { KpisPage } from './PerformancePages';
import { CascadePage } from './StrategyPages';
import { ASSIGNED_DEPARTMENT, ASSIGNED_SITE, KpiMetric, SafeQmsRole } from '../../types/safeqms';
import { buildBasicGoalContext, formatGoalPerformanceText } from '../../domain/basicWorkView';
import { isInjectedHierarchyDataActive } from '../../domain/hierarchyDevFlag';
import {
  buildExecutiveOrgSummary,
  buildOrgHierarchyIndex,
  getUnitBreadcrumb,
  isOrgWideRole,
  selectSeparatedUnitGoals,
} from '../../domain/orgHierarchy';
import { BackToBasicWorkLink } from './BasicWorkPage';
import {
  analyzeGoalKpiTargetAlignment,
  formatGoalPeriodLabel,
  formatMonthName,
  getKpiPeriodSummary,
  isGoalActiveInYear,
  isKpiActiveInYear,
  resolveKpiSeriesYearContext,
  resolveSeriesAnnualTargetContext,
  summarizeWorkspaceKpiProvenance,
  parseDecimalInput,
} from '../../domain/reportingPeriod';

const BasicGoalsPage: React.FC = () => {
  const { lang, t, tScope } = useLanguage();
  const { goals, kpis, initiatives, navigate } = useWorkspace();
  const currentMonthIdx = useMemo(() => new Date().getMonth(), []);

  const goalItems = useMemo(
    () =>
      buildBasicGoalContext({
        goals,
        kpis,
        initiatives,
        currentMonthIdx,
        lang,
      }),
    [goals, kpis, initiatives, currentMonthIdx, lang]
  );

  const toneClass = (tone: 'ok' | 'warn' | 'bad' | 'neutral') => {
    if (tone === 'ok') return 'text-emerald-700 dark:text-emerald-400 font-semibold';
    if (tone === 'warn') return 'text-amber-700 dark:text-amber-400 font-semibold';
    if (tone === 'bad') return 'text-rose-700 dark:text-rose-400 font-semibold';
    return 'text-[var(--muted)] font-medium';
  };

  return (
    <div className="max-w-4xl space-y-6">
      <BackToBasicWorkLink />
      <div className="border-b border-[var(--border)] pb-5 space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">
          {t('My Goals', 'Mina mål')}
        </h1>
        <p className="text-sm text-[var(--muted)]">
          {t(
            'Approved goals that apply to your department and site.',
            'Godkända mål som gäller för din avdelning och anläggning.'
          )}{' '}
          · {tScope(ASSIGNED_DEPARTMENT)} · {tScope(ASSIGNED_SITE)}
        </p>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
        {goalItems.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-[var(--muted)]">
            {t('No approved goals assigned right now.', 'Inga godkända mål tilldelade just nu.')}
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {goalItems.map((g) => (
              <li
                key={g.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-sm font-semibold text-[var(--ink)] leading-snug">
                    {g.title}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)]">
                    <span>{tScope(g.level)}</span>
                    {g.kpiName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{g.kpiName}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 shrink-0 text-xs">
                  {(g.actual !== null || g.target !== null) && (
                    <span className="tabular-nums text-[var(--muted)]">
                      {g.actual !== null
                        ? `${t('Actual', 'Utfall')} ${g.actual}${g.unit ? ` ${g.unit}` : ''}`
                        : t('No result yet', 'Inget utfall ännu')}
                      {g.target !== null
                        ? ` / ${t('Target', 'Mål')} ${g.target}${g.unit ? ` ${g.unit}` : ''}`
                        : ''}
                    </span>
                  )}
                  <span className={toneClass(g.statusTone)}>
                    {t('Status', 'Status')}: {g.statusText}
                  </span>
                  {g.canReportKpi && g.reportActionLabel && (
                    <button
                      type="button"
                      onClick={() => navigate('kpis')}
                      className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-[var(--surface-subtle)] cursor-pointer"
                    >
                      {g.reportActionLabel}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

function seriesToMetric(
  def: InjectedHierarchyKpiDefinition,
  ser: InjectedHierarchyKpiSeries
): KpiMetric {
  return {
    id: ser.id,
    workspaceId: ser.workspaceId,
    ownerUid: '',
    memberUids: [],
    name: def.name,
    unit: def.unit,
    direction: def.direction,
    tolerance: def.tolerance,
    year: ser.year,
    targets: ser.targets,
    values: ser.values,
  };
}

const MONTH_NAMES_SV = [
  'januari',
  'februari',
  'mars',
  'april',
  'maj',
  'juni',
  'juli',
  'augusti',
  'september',
  'oktober',
  'november',
  'december',
];
const MONTH_NAMES_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const HierarchyGoalsKpisView: React.FC<{
  data: InjectedHierarchyData;
  activeRole: SafeQmsRole;
}> = ({ data, activeRole }) => {
  const { lang, t, tStatus } = useLanguage();
  const { reportingMonth = 1, setReportingMonth, year, activeWorkspace, enabledModules, navigate } = useWorkspace();
  const [kpiDrafts, setKpiDrafts] = useState<Record<string, string>>({});
  const [savingSeriesId, setSavingSeriesId] = useState<string | null>(null);
  const [feedbackState, setFeedbackState] = useState<{
    uid: string;
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);
  const feedback =
    feedbackState && feedbackState.uid === data.memberUid ? feedbackState : null;
  const draftKey = (seriesId: string) => `${data.memberUid}:${seriesId}:${reportingMonth}`;

  const index = useMemo(() => buildOrgHierarchyIndex(data.units), [data.units]);
  const principal = useMemo(
    () => ({
      uid: data.memberUid,
      role: activeRole,
      assignedUnitIds: data.assignedUnitIds,
    }),
    [data.memberUid, activeRole, data.assignedUnitIds]
  );

  const defMap = useMemo(() => {
    const map = new Map<string, InjectedHierarchyKpiDefinition>();
    for (const d of data.kpiDefinitions) map.set(d.id, d);
    return map;
  }, [data.kpiDefinitions]);

  const isExecutive = isOrgWideRole(activeRole);
  const isAuditor = activeRole === 'Auditor';
  const isBasic = activeRole === 'Basic user';
  const isDirector = activeRole === 'Department director';
  const hasZeroAssignment = !isExecutive && data.assignedUnitIds.length === 0;

  const assignedBreadcrumbs = useMemo(
    () =>
      data.assignedUnitIds
        .map((id) => getUnitBreadcrumb(index, id))
        .filter((label): label is string => Boolean(label)),
    [data.assignedUnitIds, index]
  );

  const primaryUnitId = data.assignedUnitIds[0] || '';
  const directorSeparated = useMemo(() => {
    if (!isDirector || !primaryUnitId) return null;
    return selectSeparatedUnitGoals({
      index,
      principal,
      selectedUnitId: primaryUnitId,
      goals: data.allGoals,
    });
  }, [isDirector, primaryUnitId, index, principal, data.allGoals]);

  const executiveSummary = useMemo(() => {
    if (!isExecutive) return null;
    return buildExecutiveOrgSummary({
      index,
      principal,
      goals: data.allGoals,
    });
  }, [isExecutive, index, principal, data.allGoals]);

  const getNextPeriodIndex = (values: (number | null)[]) => {
    const emptyIdx = values.findIndex((v) => v === null || v === undefined);
    return emptyIdx >= 0 ? emptyIdx : Math.max(0, values.length - 1);
  };

  const formatPeriodLabel = (monthIdx: number, year: string, capitalize = false) => {
    const name = (lang === 'en' ? MONTH_NAMES_EN : MONTH_NAMES_SV)[monthIdx] || '';
    const formatted = capitalize && name ? `${name[0].toUpperCase()}${name.slice(1)}` : name;
    return `${formatted} ${year}`.trim();
  };

  const handleSaveKpiActual = async (ser: InjectedHierarchyKpiSeries) => {
    if (savingSeriesId) return;
    const key = draftKey(ser.id);
    const parsed = parseDecimalInput(kpiDrafts[key] || '');
    if (!parsed.ok) {
      setFeedbackState({
        uid: data.memberUid,
        tone: 'err',
        text: t('Enter a valid number.', 'Ange ett giltigt numeriskt värde.'),
      });
      return;
    }
    const numeric = parsed.value;
    setSavingSeriesId(ser.id);
    setFeedbackState(null);
    try {
      const nextValues = [...ser.values];
      const writeIdx = getNextPeriodIndex(nextValues);
      nextValues[writeIdx] = numeric;
      const ok = await data.saveUnitKpiActual(ser.id, nextValues);
      if (ok) {
        const def = defMap.get(ser.definitionId);
        const crumb = getUnitBreadcrumb(index, ser.unitId);
        const periodText = formatPeriodLabel(writeIdx, ser.year, false);
        setKpiDrafts((prev) => ({ ...prev, [key]: '' }));
        setFeedbackState({
          uid: data.memberUid,
          tone: 'ok',
          text: `${t('Actual saved', 'Utfall sparat')}: ${numeric}${def?.unit ? ` ${def.unit}` : ''} ${t('for', 'för')} ${periodText} (${crumb}).`,
        });
      } else {
        setFeedbackState({
          uid: data.memberUid,
          tone: 'err',
          text: t('Could not save KPI actual.', 'Kunde inte spara utfall.'),
        });
      }
    } finally {
      setSavingSeriesId(null);
    }
  };

  if (hasZeroAssignment) {
    return (
      <div className="max-w-4xl space-y-6" data-testid="gk-zero-assignment">
        <div className="border-b border-[var(--border)] pb-5 space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">
            {isBasic ? t('My Goals', 'Mina mål') : t('Goals & KPIs', 'Mål & KPI')}
          </h1>
          <p className="text-sm text-[var(--muted)]">
            {t('No assigned department', 'Ingen tilldelad avdelning')}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center space-y-2">
          <ShieldAlert className="w-7 h-7 mx-auto text-amber-600 dark:text-amber-400" />
          <p className="text-sm font-semibold text-[var(--ink)]">
            {t('No department assigned yet', 'Ingen tilldelad avdelning ännu')}
          </p>
          <p className="text-xs text-[var(--muted)]">
            {t(
              'You have no access to goals or KPIs until a department is assigned.',
              'Du saknar åtkomst till mål och nyckeltal tills en avdelning har tilldelats.'
            )}
          </p>
        </div>
      </div>
    );
  }

  if (isBasic) {
    return (
      <div className="max-w-4xl space-y-6" data-testid="gk-basic-hierarchy">
        <BackToBasicWorkLink />
        <div className="border-b border-[var(--border)] pb-5 space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">
            {t('My Goals', 'Mina mål')}
          </h1>
          <p className="text-sm text-[var(--muted)]" data-testid="gk-basic-breadcrumbs">
            {assignedBreadcrumbs.join(' · ')}
          </p>
        </div>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-[var(--ink)] tabular-nums">
            {t('Goals for your department', 'Mål för din avdelning')} ({data.directGoals.length})
          </h2>
          {data.directGoals.length === 0 ? (
            <div
              data-testid="gk-basic-direct-empty"
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-6 text-xs text-[var(--muted)]"
            >
              {t('No approved department goals right now.', 'Inga godkända mål för din avdelning just nu.')}
            </div>
          ) : (
            <ul
              data-testid="gk-basic-direct-goals"
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]"
            >
              {data.directGoals.map((g) => (
                <li
                  key={g.id}
                  data-testid={`gk-basic-direct-${g.id}`}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-sm font-semibold text-[var(--ink)]">{g.title}</div>
                    <div className="text-xs text-[var(--muted)]">{getUnitBreadcrumb(index, g.unitId)}</div>
                  </div>
                  <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold shrink-0">
                    {tStatus(g.approval)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-[var(--ink)] tabular-nums">
            {t('Parent goals', 'Överordnade mål')} ({data.parentContextGoals.length})
          </h2>
          {data.parentContextGoals.length === 0 ? (
            <div
              data-testid="gk-basic-parent-empty"
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-6 text-xs text-[var(--muted)]"
            >
              {t('No parent goals above your department.', 'Inga överordnade mål ovanför din avdelning.')}
            </div>
          ) : (
            <ul
              data-testid="gk-basic-parent-goals"
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]"
            >
              {data.parentContextGoals.map((g) => (
                <li
                  key={g.id}
                  data-testid={`gk-basic-parent-${g.id}`}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-sm font-medium text-[var(--ink)]">{g.title}</div>
                    <div className="text-xs text-[var(--muted)]">{getUnitBreadcrumb(index, g.unitId)}</div>
                  </div>
                  <span className="text-xs text-[var(--muted)] shrink-0">
                    {t('Parent goal', 'Överordnat mål')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  if (isDirector) {
    const unitKpiSeries = data.kpiSeries.filter((s) => data.assignedUnitIds.includes(s.unitId));
    return (
      <div className="max-w-5xl space-y-6" data-testid="gk-director-hierarchy">
        <div className="border-b border-[var(--border)] pb-5 space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">
            {t('My Department · Goals & KPIs', 'Min avdelning · Mål & KPI')}
          </h1>
          <p className="text-sm text-[var(--muted)]" data-testid="gk-director-breadcrumb">
            {getUnitBreadcrumb(index, primaryUnitId)}
          </p>
        </div>

        {feedback && (
          <div
            role={feedback.tone === 'err' ? 'alert' : 'status'}
            aria-live={feedback.tone === 'err' ? 'assertive' : 'polite'}
            data-testid="gk-director-feedback"
            className={`rounded-lg border px-4 py-2.5 text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
              feedback.tone === 'ok'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-100'
                : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-100'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedbackState(null)}
              className="min-h-[32px] px-2 rounded-md text-xs font-semibold opacity-80 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer"
            >
              {t('Dismiss', 'Stäng')}
            </button>
          </div>
        )}

        <section className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink)]">
              {t('Report actuals', 'Rapportera utfall')}
            </h2>
            <p className="text-xs text-[var(--muted)]">
              {t(
                'Enter the next monthly actual for your department. Each department keeps its own targets and results.',
                'Fyll i nästa månads utfall för din avdelning. Mål och utfall hålls isär från andra avdelningar.'
              )}
            </p>
          </div>
          <div
            data-testid="gk-director-kpi-list"
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]"
          >
            {unitKpiSeries.length === 0 ? (
              <div className="px-5 py-6 text-xs text-[var(--muted)]">
                {t('No KPIs linked to your department yet.', 'Inga nyckeltal kopplade till din avdelning ännu.')}
              </div>
            ) : (
              unitKpiSeries.map((ser) => {
                const def = defMap.get(ser.definitionId);
                if (!def) return null;
                const status = computeKpiStatus(seriesToMetric(def, ser));
                const perf = formatGoalPerformanceText(status.label, lang);
                const yearEndTarget = ser.targets[ser.targets.length - 1];
                const nextPeriodIdx = getNextPeriodIndex(ser.values);
                const periodLabel = formatPeriodLabel(nextPeriodIdx, ser.year, true);
                const crumb = getUnitBreadcrumb(index, ser.unitId);
                const isSaving = savingSeriesId === ser.id;

                const linkedGoals = data.allGoals.filter((g) => g.kpiSeriesId === ser.id);
                const targetCtx = resolveSeriesAnnualTargetContext(linkedGoals, def.unit, ser.year, data.allGoals);
                const align =
                  targetCtx.mode === 'single'
                    ? analyzeGoalKpiTargetAlignment({
                        goal: targetCtx.goal,
                        kpi: { ...seriesToMetric(def, ser), year: ser.year },
                        selectedMonthIndex: reportingMonth,
                        sharingGoals: linkedGoals,
                        allGoals: data.allGoals,
                      })
                    : null;
                const displayAnnualTarget =
                  targetCtx.mode === 'single' && align && !align.unitMismatch
                    ? targetCtx.goal.target
                    : yearEndTarget;

                return (
                  <div
                    key={ser.id}
                    data-testid={`gk-kpi-series-${ser.id}`}
                    className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-[var(--ink)]">
                        {def.code} · {def.name}
                      </div>
                      <div className="text-xs font-medium text-teal-800 dark:text-teal-300">
                        {t('Period', 'Period')}: {periodLabel} · {crumb}
                      </div>
                      <div className="text-xs text-[var(--muted)] tabular-nums">
                        {t('Latest actual', 'Senaste utfall')}:{' '}
                        <strong data-testid={`gk-kpi-actual-${ser.id}`}>
                          {status.actual ?? '-'} {def.unit}
                        </strong>{' '}
                        · {t('Period target', 'Periodmål')}: {status.target ?? '-'} {def.unit} ·{' '}
                        {targetCtx.mode === 'conflict' ? (
                          <>
                            {t('Year target', 'Årsmål')}:{' '}
                            <strong className="text-amber-800 dark:text-amber-300">
                              {t('Multiple approved targets', 'Olika godkända årsmål')}
                            </strong>
                            {' · '}
                            {t('KPI plan (year-end)', 'KPI-plan (årsslut)')}: {yearEndTarget ?? '-'} {def.unit}
                          </>
                        ) : targetCtx.mode === 'none' && targetCtx.strategicGoals.length > 0 ? (
                          <>
                            {targetCtx.strategicGoals.map((sg) => `${t('Strategic goal', 'Strategiskt mål')} (${formatGoalPeriodLabel(sg)}): ${sg.target} ${sg.unit || def.unit}`).join(' · ')}
                            {' · '}
                            {t(`KPI plan ${ser.year} (year-end)`, `KPI-plan ${ser.year} (årsslut)`)}: {yearEndTarget ?? '-'} {def.unit}
                          </>
                        ) : (
                          <>
                            {t('Year target', 'Årsmål')}: {displayAnnualTarget ?? '-'} {def.unit}
                            {align?.needsReview ? (
                              <>
                                {' · '}
                                <span className="text-amber-800 dark:text-amber-300 font-semibold">
                                  {t('KPI plan (year-end)', 'KPI-plan (årsslut)')}: {yearEndTarget ?? '-'} {def.unit}
                                </span>
                              </>
                            ) : null}
                          </>
                        )}{' '}
                        · {perf.text}
                      </div>
                      {targetCtx.mode === 'none' && targetCtx.linkedAnnualGoals.length > 0 && (
                        <div className="text-[11px] text-[var(--muted)]">
                          {t(`Linked ${ser.year} annual goal`, `Kopplat årsmål ${ser.year}`)}:{' '}
                          {targetCtx.linkedAnnualGoals.map((ag) => `${ag.title} (${ag.target} ${ag.unit || def.unit})`).join(' · ')}
                        </div>
                      )}
                      {targetCtx.mode === 'conflict' && (
                        <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                          {targetCtx.approvedGoals.map((ag) => `${ag.title}: ${ag.target} ${ag.unit || def.unit}`).join(' · ')}
                        </div>
                      )}
                      {align?.needsReview && (
                        <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                          {t(
                            'KPI plan differs from approved year target — review future periods in X-Matrix.',
                            'KPI-plan avviker från godkänt årsmål — granska framtida perioder i X-matrisen.'
                          )}
                        </div>
                      )}
                    </div>
                    <form
                      noValidate
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleSaveKpiActual(ser);
                      }}
                      className="flex flex-col sm:flex-row sm:items-center gap-2"
                    >
                      <label htmlFor={`gk-kpi-input-${ser.id}`} className="text-xs font-medium text-[var(--muted)]">
                        {t('Actual', 'Utfall')} ({periodLabel}, {def.unit})
                      </label>
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <input
                          id={`gk-kpi-input-${ser.id}`}
                          type="number"
                          step="any"
                          aria-label={`${t('Actual', 'Utfall')} ${def.code} ${periodLabel}`}
                          data-testid={`gk-kpi-input-${ser.id}`}
                          value={kpiDrafts[draftKey(ser.id)] ?? ''}
                          onChange={(e) =>
                            setKpiDrafts((prev) => ({ ...prev, [draftKey(ser.id)]: e.target.value }))
                          }
                          placeholder={t('New value', 'Nytt värde')}
                          className="min-h-[44px] sm:min-h-[38px] w-full sm:w-28 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                        />
                        <button
                          type="submit"
                          data-testid={`gk-kpi-save-${ser.id}`}
                          disabled={Boolean(savingSeriesId)}
                          className="min-h-[44px] sm:min-h-[38px] w-full sm:w-auto rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] cursor-pointer whitespace-nowrap"
                        >
                          {isSaving ? t('Saving...', 'Sparar...') : t('Save actual', 'Spara utfall')}
                        </button>
                      </div>
                    </form>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {directorSeparated && (
          <section className="space-y-3 pt-2 border-t border-[var(--border)]">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              {t('Goals for reference', 'Mål i översikt')}
            </h2>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
                <h3 className="text-sm font-semibold text-[var(--ink)] tabular-nums">
                  {t('Goals for your department', 'Mål för din avdelning')} ({directorSeparated.directGoals.length})
                </h3>
                {directorSeparated.directGoals.length === 0 ? (
                  <p className="text-xs text-[var(--muted)]">
                    {t('No own goals for your department right now.', 'Inga egna mål för din avdelning just nu.')}
                  </p>
                ) : (
                  <ul data-testid="gk-director-direct-goals" className="divide-y divide-[var(--border)] text-xs">
                    {directorSeparated.directGoals.map((g) => (
                      <li key={g.id} data-testid={`gk-dir-direct-${g.id}`} className="py-2 flex justify-between gap-2">
                        <span>{g.title}</span>
                        <span className="font-mono text-[var(--muted)] shrink-0">{tStatus(g.approval)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
                <h3 className="text-sm font-semibold text-[var(--ink)] tabular-nums">
                  {t('Parent goals', 'Överordnade mål')} ({directorSeparated.parentContextGoals.length})
                </h3>
                {directorSeparated.parentContextGoals.length === 0 ? (
                  <p className="text-xs text-[var(--muted)]">
                    {t('No parent goals above your department.', 'Inga överordnade mål ovanför din avdelning.')}
                  </p>
                ) : (
                  <ul data-testid="gk-director-parent-goals" className="divide-y divide-[var(--border)] text-xs">
                    {directorSeparated.parentContextGoals.map((g) => (
                      <li key={g.id} data-testid={`gk-dir-parent-${g.id}`} className="py-2 flex justify-between gap-2">
                        <span>{g.title}</span>
                        <span className="text-[var(--muted)] shrink-0">{getUnitBreadcrumb(index, g.unitId)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        )}
      </div>
    );
  }

  if (isAuditor) {
    return (
      <div className="max-w-5xl space-y-6" data-testid="gk-auditor-hierarchy">
        <div className="border-b border-[var(--border)] pb-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">
              {t('Audit Overview · Goals & KPIs', 'Revisionsöversikt · Mål & KPI')}
            </h1>
            <p className="text-sm text-[var(--muted)]" data-testid="gk-auditor-breadcrumbs">
              {assignedBreadcrumbs.join(' · ')}
            </p>
            <p className="text-xs text-[var(--muted)]">
              {t(
                'Strict read-only audit view scoped to your assigned department and its parent goals.',
                'Strikt läsläge för revision inom din tilldelade avdelning och dess överordnade mål.'
              )}
            </p>
          </div>
          <div
            data-testid="gk-auditor-readonly-badge"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--muted)]"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>{t('Auditor · read-only', 'Revisor · endast läsläge')}</span>
          </div>
        </div>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--ink)] flex items-center gap-1.5 tabular-nums">
            <Eye className="w-4 h-4" />
            <span>{t('Department goals', 'Mål för avdelningen')} ({data.directGoals.length})</span>
          </h2>
          {data.directGoals.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">
              {t('No goals recorded for this department.', 'Inga registrerade mål för denna avdelning.')}
            </p>
          ) : (
            <ul data-testid="gk-auditor-direct-goals" className="divide-y divide-[var(--border)] text-xs">
              {data.directGoals.map((g) => (
                <li key={g.id} data-testid={`gk-auditor-goal-${g.id}`} className="py-2 flex flex-wrap justify-between gap-2">
                  <span>{g.title} · {getUnitBreadcrumb(index, g.unitId)}</span>
                  <span className="font-mono shrink-0">{tStatus(g.approval)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--ink)] tabular-nums">
            {t('Parent goals', 'Överordnade mål')} ({data.parentContextGoals.length})
          </h2>
          {data.parentContextGoals.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">
              {t('No parent goals above this department.', 'Inga överordnade mål ovanför denna avdelning.')}
            </p>
          ) : (
            <ul data-testid="gk-auditor-parent-goals" className="divide-y divide-[var(--border)] text-xs">
              {data.parentContextGoals.map((g) => (
                <li key={g.id} className="py-2 flex flex-wrap justify-between gap-2">
                  <span>{g.title}</span>
                  <span className="text-[var(--muted)] shrink-0">{getUnitBreadcrumb(index, g.unitId)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--ink)]">
            {t('KPI actuals (read-only)', 'Nyckeltal och utfall (endast läsläge)')}
          </h2>
          {data.kpiSeries.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">
              {t('No KPIs recorded for this department.', 'Inga nyckeltal registrerade för denna avdelning.')}
            </p>
          ) : (
            <ul data-testid="gk-auditor-kpis" className="divide-y divide-[var(--border)] text-xs">
              {data.kpiSeries.map((ser) => {
                const def = defMap.get(ser.definitionId);
                if (!def) return null;
                const status = computeKpiStatus(seriesToMetric(def, ser));
                const yearEndTarget = ser.targets[ser.targets.length - 1];
                const linkedGoals = data.allGoals.filter((g) => g.kpiSeriesId === ser.id);
                const targetCtx = resolveSeriesAnnualTargetContext(linkedGoals, def.unit, ser.year, data.allGoals);
                const align =
                  targetCtx.mode === 'single'
                    ? analyzeGoalKpiTargetAlignment({
                        goal: targetCtx.goal,
                        kpi: { ...seriesToMetric(def, ser), year: ser.year },
                        selectedMonthIndex: reportingMonth,
                        sharingGoals: linkedGoals,
                        allGoals: data.allGoals,
                      })
                    : null;
                const displayAnnualTarget =
                  targetCtx.mode === 'single' && align && !align.unitMismatch
                    ? targetCtx.goal.target
                    : yearEndTarget;
                return (
                  <li key={ser.id} className="py-2 flex flex-col gap-1">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-semibold text-[var(--ink)]">
                        {def.code} · {getUnitBreadcrumb(index, ser.unitId)}
                      </span>
                      <span className="tabular-nums text-[var(--muted)]">
                        {t('Actual', 'Utfall')}: <strong>{status.actual ?? '-'} {def.unit}</strong> ·{' '}
                        {t('Period target', 'Periodmål')}: <strong>{status.target ?? '-'} {def.unit}</strong> ·{' '}
                        {targetCtx.mode === 'conflict' ? (
                          <>
                            {t('Year target', 'Årsmål')}:{' '}
                            <strong className="text-amber-800 dark:text-amber-300">
                              {t('Multiple approved targets', 'Olika godkända årsmål')}
                            </strong>{' '}
                            · {t('KPI plan (year-end)', 'KPI-plan (årsslut)')}: {yearEndTarget ?? '-'} {def.unit}
                          </>
                        ) : targetCtx.mode === 'none' && targetCtx.strategicGoals.length > 0 ? (
                          <>
                            {targetCtx.strategicGoals.map((sg) => `${t('Strategic goal', 'Strategiskt mål')} (${formatGoalPeriodLabel(sg)}): ${sg.target} ${sg.unit || def.unit}`).join(' · ')}
                            {' · '}
                            {t(`KPI plan ${ser.year} (year-end)`, `KPI-plan ${ser.year} (årsslut)`)}: {yearEndTarget ?? '-'} {def.unit}
                          </>
                        ) : (
                          <>
                            {t('Year target', 'Årsmål')}: <strong>{displayAnnualTarget ?? '-'} {def.unit}</strong>
                            {align?.needsReview ? (
                              <>
                                {' · '}
                                <span className="text-amber-800 dark:text-amber-300 font-semibold">
                                  {t('KPI plan (year-end)', 'KPI-plan (årsslut)')}: {yearEndTarget ?? '-'} {def.unit}
                                </span>
                              </>
                            ) : null}
                          </>
                        )}
                      </span>
                    </div>
                    {targetCtx.mode === 'none' && targetCtx.linkedAnnualGoals.length > 0 && (
                      <div className="text-[11px] text-[var(--muted)]">
                        {t(`Linked ${ser.year} annual goal`, `Kopplat årsmål ${ser.year}`)}:{' '}
                        {targetCtx.linkedAnnualGoals.map((ag) => `${ag.title} (${ag.target} ${ag.unit || def.unit})`).join(' · ')}
                      </div>
                    )}
                    {targetCtx.mode === 'conflict' && (
                      <div className="text-[11px] text-amber-800 dark:text-amber-300 tabular-nums">
                        {targetCtx.approvedGoals.map((ag) => `${ag.title}: ${ag.target} ${ag.unit || def.unit}`).join(' · ')}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    );
  }

  // Executive / VD / QMS auditor / Admin: Koncernöversikt without double-counting
  const orgGoalsList = executiveSummary
    ? data.allGoals.filter((g) => g.unitId === executiveSummary.orgUnitId)
    : [];
  const unitGoalsList = executiveSummary
    ? data.allGoals.filter((g) => g.unitId !== executiveSummary.orgUnitId)
    : [];

  return (
    <div className="max-w-5xl space-y-6" data-testid="gk-executive-hierarchy">
      <div className="border-b border-[var(--border)] pb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">
            {t('Group Overview · Goals & KPIs', 'Koncernöversikt · Mål & KPI')}
          </h1>
          <p className="text-sm text-[var(--muted)]">
            {t(
              'Own goals and shared group goals are shown separately — every goal is counted once.',
              'Egna mål och gemensamma koncernmål visas separat — koncernmål räknas aldrig två gånger.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {setReportingMonth && (
            <select
              data-testid="gk-exec-period-select"
              aria-label={t('Reporting period', 'Rapportperiod')}
              value={reportingMonth}
              onChange={(e) => setReportingMonth(Number(e.target.value))}
              className="min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--ink)]"
            >
              {Array.from({ length: 12 }, (_, idx) => (
                <option key={idx} value={idx}>
                  {formatMonthName(idx, lang, true)} {data.kpiSeries[0]?.year || year || activeWorkspace?.year || String(new Date().getFullYear())}
                </option>
              ))}
            </select>
          )}
          {enabledModules.xMatrix && (
            <button
              type="button"
              onClick={() => navigate('matrix')}
              className="min-h-[38px] rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 cursor-pointer"
            >
              {t('Open X-Matrix', 'Öppna X-matris')}
            </button>
          )}
        </div>
      </div>

      {executiveSummary && (
        <>
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="text-xs text-[var(--muted)]">{t('Total unique goals', 'Totalt unika mål')}</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[var(--ink)]" data-testid="gk-exec-total-unique">
                {executiveSummary.totalUniqueGoals}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="text-xs text-[var(--muted)]">
                {t('Direct group goals', 'Egna koncernmål')} ({executiveSummary.breadcrumb})
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[var(--ink)]" data-testid="gk-exec-org-direct">
                {executiveSummary.orgDirectGoalCount}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="text-xs text-[var(--muted)]">{t('Plants', 'Anläggningar')}</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[var(--ink)]">{executiveSummary.sites.length}</div>
            </div>
          </div>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--border)] text-sm font-semibold text-[var(--ink)]">
              {t('Goals per plant (no double-counting)', 'Mål per anläggning (utan dubbelräkning)')}
            </div>
            {executiveSummary.sites.length === 0 ? (
              <div className="px-5 py-4 text-xs text-[var(--muted)]">
                {t('No plants configured yet.', 'Inga anläggningar registrerade ännu.')}
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {executiveSummary.sites.map((row) => (
                  <li
                    key={row.siteId}
                    data-testid={`gk-exec-site-${row.siteId}`}
                    className="px-5 py-3.5 flex flex-wrap justify-between gap-2 text-xs"
                  >
                    <span className="font-semibold text-[var(--ink)]">{row.breadcrumb}</span>
                    <span className="tabular-nums text-[var(--muted)]">
                      {t('Own goals', 'Egna mål')}:{' '}
                      <strong data-testid={`gk-exec-site-own-${row.siteId}`}>{row.siteOwnTotalCount}</strong> ·{' '}
                      {t('Shared group goals (not counted twice)', 'Gemensamma koncernmål (räknas inte två gånger)')}:{' '}
                      <strong data-testid={`gk-exec-site-shared-${row.siteId}`}>{row.sharedOrgContextCount}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="grid md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
              <h2 className="text-sm font-semibold text-[var(--ink)] tabular-nums">
                {t('Parent group goals', 'Överordnade koncernmål')} ({executiveSummary.orgDirectGoalCount})
              </h2>
              {orgGoalsList.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">
                  {t('No group-level goals yet.', 'Inga koncernmål registrerade ännu.')}
                </p>
              ) : (
                <ul data-testid="gk-exec-org-goals-list" className="divide-y divide-[var(--border)] text-xs">
                  {orgGoalsList.map((g) => (
                    <li key={g.id} className="py-2 flex flex-wrap justify-between gap-2">
                      <span className="font-medium text-[var(--ink)]">{g.title}</span>
                      <span className="text-[var(--muted)] shrink-0">{getUnitBreadcrumb(index, g.unitId)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
              <h2 className="text-sm font-semibold text-[var(--ink)] tabular-nums">
                {t('Own plant & department goals', 'Egna anläggnings- och avdelningsmål')} (
                {executiveSummary.totalUniqueGoals - executiveSummary.orgDirectGoalCount})
              </h2>
              {unitGoalsList.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">
                  {t('No plant or department goals yet.', 'Inga anläggnings- eller avdelningsmål ännu.')}
                </p>
              ) : (
                <ul data-testid="gk-exec-unit-goals-list" className="divide-y divide-[var(--border)] text-xs">
                  {unitGoalsList.map((g) => (
                    <li key={g.id} className="py-2 flex flex-wrap justify-between gap-2">
                      <span className="font-medium text-[var(--ink)]">{g.title}</span>
                      <span className="text-[var(--muted)] shrink-0">{getUnitBreadcrumb(index, g.unitId)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}

      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
        <div className="px-5 py-3 border-b border-[var(--border)] text-sm font-semibold text-[var(--ink)]">
          {t('KPIs per plant and department', 'Nyckeltal per anläggning och avdelning')}
        </div>
        {data.kpiSeries.length === 0 ? (
          <div className="px-5 py-4 text-xs text-[var(--muted)]">
            {t('No KPIs reported yet.', 'Inga nyckeltal rapporterade ännu.')}
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {data.kpiSeries.map((ser) => {
              const def = defMap.get(ser.definitionId);
              if (!def) return null;
              const sum = getKpiPeriodSummary(seriesToMetric(def, ser), reportingMonth);
              const crumb = getUnitBreadcrumb(index, ser.unitId);
              const linkedGoals = data.allGoals.filter((g) => g.kpiSeriesId === ser.id);
              const targetCtx = resolveSeriesAnnualTargetContext(linkedGoals, def.unit, ser.year, data.allGoals);
              const align =
                targetCtx.mode === 'single'
                  ? analyzeGoalKpiTargetAlignment({
                      goal: targetCtx.goal,
                      kpi: { ...seriesToMetric(def, ser), year: ser.year },
                      selectedMonthIndex: reportingMonth,
                      sharingGoals: linkedGoals,
                      allGoals: data.allGoals,
                    })
                  : null;
              const displayAnnualTarget =
                targetCtx.mode === 'single' && align && !align.unitMismatch
                  ? targetCtx.goal.target
                  : sum.annualTarget;
              return (
                <li
                  key={ser.id}
                  data-testid={`gk-exec-kpi-${ser.id}`}
                  className="px-5 py-3.5 flex flex-col gap-1 text-xs"
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-semibold text-[var(--ink)]">
                      {def.code} · {crumb}
                    </span>
                    <span className="tabular-nums text-[var(--muted)]">
                      {formatMonthName(reportingMonth, lang, true)} {ser.year} ·{' '}
                      {t('Actual', 'Utfall')}:{' '}
                      <strong>{sum.selectedActual ?? '-'} {def.unit}</strong> ·{' '}
                      {t('Period target', 'Periodmål')}: <strong>{sum.selectedTarget ?? '-'} {def.unit}</strong> ·{' '}
                      {targetCtx.mode === 'conflict' ? (
                        <>
                          {t('Year target', 'Årsmål')}:{' '}
                          <strong className="text-amber-800 dark:text-amber-300">
                            {t('Multiple approved targets', 'Olika godkända årsmål')}
                          </strong>{' '}
                          · {t('KPI plan (year-end)', 'KPI-plan (årsslut)')}: {sum.annualTarget ?? '-'} {def.unit}
                        </>
                      ) : targetCtx.mode === 'none' && targetCtx.strategicGoals.length > 0 ? (
                        <>
                          {targetCtx.strategicGoals.map((sg) => `${t('Strategic goal', 'Strategiskt mål')} (${formatGoalPeriodLabel(sg)}): ${sg.target} ${sg.unit || def.unit}`).join(' · ')}
                          {' · '}
                          {t(`KPI plan ${ser.year} (year-end)`, `KPI-plan ${ser.year} (årsslut)`)}: <strong>{sum.annualTarget ?? '-'} {def.unit}</strong>
                        </>
                      ) : (
                        <>
                          {t('Year target', 'Årsmål')}: <strong>{displayAnnualTarget ?? '-'} {def.unit}</strong>
                          {align?.needsReview ? (
                            <>
                              {' · '}
                              <span className="text-amber-800 dark:text-amber-300 font-semibold">
                                {t('KPI plan (year-end)', 'KPI-plan (årsslut)')}: {sum.annualTarget ?? '-'} {def.unit}
                              </span>
                            </>
                          ) : null}
                        </>
                      )}
                    </span>
                  </div>
                  {targetCtx.mode === 'none' && targetCtx.linkedAnnualGoals.length > 0 && (
                    <div className="text-[11px] text-[var(--muted)]">
                      {t(`Linked ${ser.year} annual goal`, `Kopplat årsmål ${ser.year}`)}:{' '}
                      {targetCtx.linkedAnnualGoals.map((ag) => `${ag.title} (${ag.target} ${ag.unit || def.unit})`).join(' · ')}
                    </div>
                  )}
                  {targetCtx.mode === 'conflict' && (
                    <div
                      data-testid={`gk-exec-kpi-conflict-${ser.id}`}
                      className="text-[11px] font-medium text-amber-800 dark:text-amber-300 tabular-nums"
                    >
                      {targetCtx.approvedGoals.map((ag) => `${ag.title}: ${ag.target} ${ag.unit || def.unit}`).join(' · ')}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};

type GoalsKpisView = 'quick' | 'bowling' | 'goals';

export const GoalsKpisHubPage: React.FC = () => {
  const { activeRole, hierarchyData } = useWorkspace();
  if (isInjectedHierarchyDataActive(hierarchyData) && hierarchyData) {
    return <HierarchyGoalsKpisView data={hierarchyData} activeRole={activeRole} />;
  }
  if (activeRole === 'Basic user') {
    return <BasicGoalsPage />;
  }
  return <FullGoalsKpisHubPage />;
};

const FullGoalsKpisHubPage: React.FC = () => {
  const { lang, t, tScope, tMonth } = useLanguage();
  const {
    scope,
    year,
    activeWorkspace,
    plans,
    kpis,
    goals,
    initiatives,
    activeRole,
    routeId,
    navigate,
    updateKpiMonth,
    openQuickCreate,
    reportingMonth,
    setReportingMonth,
    kpiAnnualSeries,
    toast,
  } = useWorkspace();

  const initialView: GoalsKpisView =
    routeId === 'bowling' || routeId === 'goals' ? routeId : 'quick';
  const [view, setView] = useState<GoalsKpisView>(initialView);

  // Shared explicit reporting month selector (fallback to local state if context unset)
  const [fallbackMonth, setFallbackMonth] = useState<number>(() => new Date().getMonth());
  const selectedMonth = reportingMonth ?? fallbackMonth;
  const setSelectedMonth = setReportingMonth ?? setFallbackMonth;
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [savingKpiId, setSavingKpiId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const canCreateGoal = roleCan(activeRole, 'goalCreate', null, { goals, initiatives });
  const canWriteCsv = roleCan(activeRole, 'kpiWrite', { id: 'K-002' }, { goals, initiatives });

  const scopedGoals = useMemo(() => {
    const visible = goals.filter((g) => visibleToRole(g, activeRole) && isGoalActiveInYear(g, year));
    if (scope === 'Organization') return visible;
    if (scope.startsWith('unit:')) {
      const targetUnitId = scope.slice(5);
      return visible.filter((g) => g.unitId === targetUnitId);
    }
    return visible.filter(
      (g) =>
        g.level === scope ||
        (scope.startsWith('Site:') && xm4Ancestors(goals, g).some((a) => a.level === scope))
    );
  }, [goals, scope, activeRole, year]);

  const scopedGoalsAllYears = useMemo(() => {
    const visible = goals.filter((g) => visibleToRole(g, activeRole));
    if (scope === 'Organization') return visible;
    if (scope.startsWith('unit:')) {
      const targetUnitId = scope.slice(5);
      return visible.filter((g) => g.unitId === targetUnitId);
    }
    return visible.filter(
      (g) =>
        g.level === scope ||
        (scope.startsWith('Site:') && xm4Ancestors(goals, g).some((a) => a.level === scope))
    );
  }, [goals, scope, activeRole]);

  const { scopedKpis, outsideYearKpis } = useMemo(() => {
    let list = kpis;
    if (scope !== 'Organization') {
      const ids = new Set(scopedGoalsAllYears.map((g) => g.kpi).filter(Boolean));
      if (scope.startsWith('unit:')) {
        const targetUnitId = scope.slice(5);
        for (const k of kpis) {
          if (k.ownerUnitId === targetUnitId) ids.add(k.id);
        }
      }
      list = kpis.filter((k) => ids.has(k.id));
    } else if (activeRole === 'Department director' || activeRole === 'Basic user' || activeRole === 'Auditor') {
      const ids = new Set(scopedGoalsAllYears.map((g) => g.kpi).filter(Boolean));
      const filtered = kpis.filter((k) => ids.has(k.id));
      list = filtered.length ? filtered : kpis;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (k) =>
          k.id.toLowerCase().includes(q) ||
          k.name.toLowerCase().includes(q) ||
          (k.source || '').toLowerCase().includes(q)
      );
    }

    const active: KpiMetric[] = [];
    const outside: KpiMetric[] = [];
    for (const k of list) {
      if (
        isKpiActiveInYear({
          kpi: k,
          activeGoals: scopedGoals,
          allGoals: scopedGoalsAllYears,
          selectedYear: year,
        })
      ) {
        active.push(k);
      } else {
        outside.push(k);
      }
    }
    return { scopedKpis: active, outsideYearKpis: outside };
  }, [kpis, scopedGoals, scopedGoalsAllYears, scope, activeRole, searchQuery, year]);

  const stats = useMemo(() => {
    let onTrack = 0;
    let attention = 0;
    let missingSelectedMonth = 0;
    for (const k of scopedKpis) {
      const kCtx = resolveKpiSeriesYearContext({
        kpi: k,
        selectedYear: year,
        workspaceBaseYear: activeWorkspace?.year,
        linkedGoals: goals.filter((g) => g.kpi === k.id),
        plans,
        lang,
      });
      if (kCtx.provenance !== 'explicit_match') {
        missingSelectedMonth++;
        continue;
      }
      const monthSt = computeKpiMonthStatus(k, selectedMonth);
      if (monthSt.label === 'On track') onTrack++;
      else if (monthSt.label === 'At risk' || monthSt.label === 'Off track') attention++;
      const mVal = k.values[selectedMonth];
      if (mVal === null || mVal === undefined) missingSelectedMonth++;
    }
    return { onTrack, attention, missingSelectedMonth };
  }, [scopedKpis, selectedMonth, year, activeWorkspace?.year, goals, plans, lang]);

  const kpiProvenanceSummary = useMemo(
    () =>
      summarizeWorkspaceKpiProvenance({
        kpis: scopedKpis,
        selectedYear: year,
        workspaceBaseYear: activeWorkspace?.year,
        lang,
      }),
    [scopedKpis, year, activeWorkspace?.year, lang]
  );

  const handleQuickSave = async (kpiId: string) => {
    const kpi = kpis.find((k) => k.id === kpiId);
    if (!kpi) return;
    const kCtx = resolveKpiSeriesYearContext({
      kpi,
      selectedYear: year,
      workspaceBaseYear: activeWorkspace?.year,
      linkedGoals: goals.filter((g) => g.kpi === kpi.id),
      plans,
      lang,
    });
    if (kCtx.editBlocked) {
      toast(kCtx.editBlockedReason || t('Editing blocked for selected strategy year', 'Redigering blockerad för valt strategiår'), 'error');
      return;
    }
    if (kpiAnnualSeries?.enabled) {
      const check = kpiAnnualSeries.canWriteKpi(kpi.id);
      if (!check.allowed) {
        toast(check.reason || t('Editing not allowed for this KPI', 'Redigering ej tillåten för denna KPI'), 'error');
        return;
      }
    }
    const raw = draftValues[kpiId];
    const currentActual = kpi.values[selectedMonth];
    const textVal = raw !== undefined ? raw : currentActual !== null && currentActual !== undefined ? String(currentActual) : '';
    const trimmed = textVal.trim().replace(',', '.');
    const parsed = trimmed === '' ? null : Number(trimmed);
    if (trimmed !== '' && !Number.isFinite(parsed)) {
      toast(t('Enter a valid number (e.g. 72.5)', 'Ange ett giltigt tal (t.ex. 72,5)'), 'error');
      return;
    }

    setSavingKpiId(kpiId);
    try {
      await updateKpiMonth(kpiId, selectedMonth, parsed, kpi.targets[selectedMonth] ?? null);
      setDraftValues((prev) => {
        const next = { ...prev };
        delete next[kpiId];
        return next;
      });
    } catch {
      // failMutation already surfaced toast and error banner
    } finally {
      setSavingKpiId(null);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t('Goals & KPIs', 'Mål & KPI')}
        subtitle={t(
          'Fast monthly KPI entry, target tracking, and goal hierarchy in one unified workspace.',
          'Snabb månatlig KPI-inmatning, måluppföljning och målkaskad på ett och samma ställe.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* View Segmented Switch */}
            <div className="inline-flex rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setView('quick')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  view === 'quick'
                    ? 'bg-teal-700 text-white dark:bg-teal-600'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>{t('Quick Entry', 'Snabbinmatning')}</span>
              </button>
              <button
                type="button"
                onClick={() => setView('bowling')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  view === 'bowling'
                    ? 'bg-teal-700 text-white dark:bg-teal-600'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Bowling Chart</span>
              </button>
              <button
                type="button"
                onClick={() => setView('goals')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  view === 'goals'
                    ? 'bg-teal-700 text-white dark:bg-teal-600'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>
                  {t('Goals', 'Mål')} ({scopedGoals.length})
                </span>
              </button>
            </div>

            {canCreateGoal && (
              <button
                type="button"
                onClick={openQuickCreate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t('Quick Create', 'Snabbskapa')}</span>
              </button>
            )}
          </div>
        }
      />

      {view === 'quick' && (
        <div className="space-y-5">
          <ScopeBar
            showYear={true}
            rightContent={
              <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--muted)]">
                <span>
                  {t('On track', 'I fas')}:{' '}
                  <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {stats.onTrack}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {t('Attention', 'Kräver åtgärd')}:{' '}
                  <strong className="font-mono tabular-nums text-rose-700 dark:text-rose-400">
                    {stats.attention}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {t('Missing', 'Saknar utfall')} ({tMonth(selectedMonth)}):{' '}
                  <strong className="font-mono tabular-nums text-[var(--ink)]">
                    {stats.missingSelectedMonth}
                  </strong>
                </span>
              </div>
            }
          />

          {/* Compact Month & Search Toolbar */}
          <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--muted)]">
                {t('Log actuals for:', 'Registrera utfall för:')}
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {Array.from({ length: 12 }, (_, mIdx) => (
                  <button
                    key={mIdx}
                    type="button"
                    onClick={() => {
                      setSelectedMonth(mIdx);
                      setDraftValues({});
                    }}
                    className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      selectedMonth === mIdx
                        ? 'bg-teal-700 text-white dark:bg-teal-600'
                        : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {tMonth(mIdx)}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('Filter KPIs...', 'Filtrera KPI:er...')}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] w-44"
              />
              {(canWriteCsv || !isLimitedRole(activeRole)) && (
                <button
                  type="button"
                  onClick={() => navigate('import')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
              )}
            </div>
          </Card>

          {kpiProvenanceSummary.bannerNoticeEn && kpiProvenanceSummary.bannerNoticeSv && (
            <div
              data-testid="goalskpis-year-provenance-notice"
              className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-950 dark:text-amber-200 leading-relaxed"
            >
              {t(kpiProvenanceSummary.bannerNoticeEn, kpiProvenanceSummary.bannerNoticeSv)}
            </div>
          )}

          {/* Fast Inline KPI Table */}
          {scopedKpis.length === 0 ? (
            <Card className="p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-[var(--ink)]">
                {outsideYearKpis.length > 0
                  ? t(
                      `No active KPIs for ${year} in this scope.`,
                      `Inga aktiva KPI:er för ${year} i vald omfattning.`
                    )
                  : t('No KPIs found in this scope.', 'Inga KPI:er hittades för vald omfattning.')}
              </p>
              <p className="text-xs text-[var(--muted)]">
                {outsideYearKpis.length > 0
                  ? t(
                      `Other-year KPIs are shown read-only below under History.`,
                      `KPI:er från övriga år visas skrivskyddade nedan under Historik.`
                    )
                  : t(
                      'Create a Goal + KPI package in one step to start tracking monthly results.',
                      'Skapa ett Mål + KPI-paket i ett enda steg för att börja följa månadsresultat.'
                    )}
              </p>
              {canCreateGoal && outsideYearKpis.length === 0 && (
                <button
                  type="button"
                  onClick={openQuickCreate}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('Create First Goal & KPI', 'Skapa ditt första Mål & KPI')}</span>
                </button>
              )}
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--surface-subtle)] text-[var(--muted)] border-b border-[var(--border)]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">{t('KPI & Linked Goal', 'KPI & kopplat mål')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">
                        {t('Target', 'Mål')} ({tMonth(selectedMonth)})
                      </th>
                      <th className="px-4 py-2.5 font-semibold">
                        {t('Actual', 'Utfall')} ({tMonth(selectedMonth)})
                      </th>
                      <th className="px-4 py-2.5 font-semibold">
                        {t('Status', 'Status')} ({tMonth(selectedMonth)})
                      </th>
                      <th className="px-4 py-2.5 font-semibold text-right">{t('Details', 'Detaljer')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {scopedKpis.map((k) => {
                      const latestSt = computeKpiStatus(k);
                      const monthSt = computeKpiMonthStatus(k, selectedMonth);
                      const kCtx = resolveKpiSeriesYearContext({
                        kpi: k,
                        selectedYear: year,
                        workspaceBaseYear: activeWorkspace?.year,
                        linkedGoals: goals.filter((g) => g.kpi === k.id),
                        plans,
                        lang,
                      });
                      const isOtherExplicitYear = kCtx.provenance === 'explicit_other_year';
                      const seriesWriteCheck = kpiAnnualSeries?.enabled ? kpiAnnualSeries.canWriteKpi(k.id) : null;
                      const canWrite =
                        roleCan(activeRole, 'kpiWrite', k, { goals, initiatives }) &&
                        !kCtx.editBlocked &&
                        (seriesWriteCheck ? seriesWriteCheck.allowed : true);
                      const linkedGoals = scopedGoals.filter((g) => g.kpi === k.id);
                      const mTarget = k.targets[selectedMonth];
                      const mActual = k.values[selectedMonth];
                      const inputVal =
                        draftValues[k.id] !== undefined
                          ? draftValues[k.id]
                          : mActual !== null && mActual !== undefined
                            ? String(mActual)
                            : '';
                      const isDirty =
                        draftValues[k.id] !== undefined &&
                        draftValues[k.id] !== (mActual !== null && mActual !== undefined ? String(mActual) : '');

                      return (
                        <tr key={k.id} className="hover:bg-[var(--surface-subtle)]/40 transition-colors">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[var(--ink)]">
                              <span className="font-mono text-[var(--muted)] mr-1.5">{k.id}</span>
                              {k.name}
                            </div>
                            <div className="text-[11px] text-[var(--muted)] mt-0.5">
                              {linkedGoals.length > 0
                                ? linkedGoals.map((g) => `${g.id} · ${tScope(g.level)}`).join(' / ')
                                : k.source || t('Workspace KPI', 'Arbetsyte-KPI')}{' '}
                              · <span className="font-mono">{kCtx.seriesYearLabel}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--muted)] whitespace-nowrap">
                            {mTarget !== null && mTarget !== undefined ? `${mTarget} ${k.unit}` : '—'}
                          </td>
                          <td className="px-4 py-3">
                            {canWrite ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  handleQuickSave(k.id);
                                }}
                                className="flex items-center gap-1.5"
                              >
                                <input
                                  type="number"
                                  step="any"
                                  value={inputVal}
                                  onChange={(e) =>
                                    setDraftValues((prev) => ({ ...prev, [k.id]: e.target.value }))
                                  }
                                  placeholder="—"
                                  aria-label={`${k.name} ${kCtx.formatMonthPeriod(selectedMonth, true)}`}
                                  className="w-24 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 font-mono tabular-nums text-xs text-[var(--ink)]"
                                />
                                <span className="text-[11px] text-[var(--muted)] shrink-0">{k.unit}</span>
                                <button
                                  type="submit"
                                  disabled={savingKpiId === k.id || !isDirty}
                                  className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                    isDirty
                                      ? 'bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500'
                                      : 'border border-[var(--border)] text-[var(--muted)] opacity-50 cursor-default'
                                  }`}
                                >
                                  {savingKpiId === k.id ? '...' : t('Save', 'Spara')}
                                </button>
                              </form>
                            ) : isOtherExplicitYear || kCtx.provenance === 'unrecorded' ? (
                              <div className="space-y-0.5 font-mono tabular-nums">
                                <span className="text-[var(--muted)]">
                                  {t('Not measured', 'Ej mätt')} ({year})
                                </span>
                                {mActual !== null && mActual !== undefined && (
                                  <div className="text-[11px] text-[var(--muted)]">
                                    {isOtherExplicitYear
                                      ? `${kCtx.sourceYear}: ${mActual} ${k.unit}`
                                      : `${t('Preserved', 'Bevarat')}: ${mActual} ${k.unit}`}
                                  </div>
                                )}
                                {kCtx.editBlocked && (
                                  <div className="font-sans text-[10px] text-amber-800 dark:text-amber-300">
                                    {t('Read-only for selected year', 'Skrivskyddad för valt år')}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                <span className="font-mono font-bold tabular-nums text-[var(--ink)]">
                                  {mActual !== null && mActual !== undefined ? `${mActual} ${k.unit}` : '—'}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap" data-testid={`quick-entry-status-${k.id}`}>
                            <div className="space-y-0.5">
                              <StatusBadge label={kCtx.provenance !== 'explicit_match' ? 'Not measured' : monthSt.label} />
                              {kCtx.provenance === 'explicit_match' && monthSt.missingReason === 'no_target' && (
                                <div className="text-[10px] text-[var(--muted)]">
                                  {t('Target missing', 'Mål saknas')} ({tMonth(selectedMonth)} {kCtx.sourceYear || year})
                                </div>
                              )}
                              {kCtx.provenance === 'explicit_match' &&
                                monthSt.label === 'Not measured' &&
                                latestSt.month !== undefined &&
                                latestSt.month !== selectedMonth &&
                                latestSt.actual !== undefined &&
                                latestSt.target !== undefined && (
                                  <div className="text-[10px] text-[var(--muted)]">
                                    {t('Latest evaluated', 'Senast bedömd')}: {tMonth(latestSt.month)} {kCtx.sourceYear || year}
                                  </div>
                                )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => navigate('kpis', k.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                            >
                              <span>{t('Chart', 'Graf')}</span>
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {outsideYearKpis.length > 0 && (
            <Card data-testid="quick-entry-history-kpis" className="overflow-hidden border-[var(--border)]">
              <div className="bg-[var(--surface-subtle)]/60 border-b border-[var(--border)] px-4 py-2.5 text-xs font-semibold text-[var(--muted)]">
                {t(
                  `History & other years (${outsideYearKpis.length} KPIs not active in ${year})`,
                  `Historik & övriga år (${outsideYearKpis.length} KPI:er ej aktiva i ${year})`
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <tbody className="divide-y divide-[var(--border)]">
                    {outsideYearKpis.map((k) => {
                      const kCtx = resolveKpiSeriesYearContext({
                        kpi: k,
                        selectedYear: year,
                        workspaceBaseYear: activeWorkspace?.year,
                        linkedGoals: goals.filter((g) => g.kpi === k.id),
                        plans,
                        lang,
                      });
                      const mActual = k.values[selectedMonth];
                      return (
                        <tr key={k.id} className="bg-[var(--surface)]/60">
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-[var(--ink)]">
                              <span className="font-mono text-[var(--muted)] mr-1.5">{k.id}</span>
                              {k.name}
                            </div>
                            <div className="text-[11px] text-[var(--muted)]">
                              <span className="font-mono">{kCtx.seriesYearLabel}</span>
                            </div>
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-[var(--muted)]">
                            {t('Not measured', 'Ej mätt')} ({year})
                            {mActual !== null && mActual !== undefined && (
                              <span className="ml-2 text-[11px]">
                                ({kCtx.seriesYearLabel}: {mActual} {k.unit})
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => navigate('kpis', k.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                            >
                              <span>{t('View', 'Visa')}</span>
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {view === 'bowling' && <KpisPage />}
      {view === 'goals' && <CascadePage />}
    </div>
  );
};
