import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Check,
  Compass,
  Loader2,
  MessageSquareMore,
  Plus,
  Rocket,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  InjectedHierarchyData,
  useWorkspace,
} from '../../context/WorkspaceDataContext';
import { isInjectedHierarchyDataActive } from '../../domain/hierarchyDevFlag';
import {
  buildOrgHierarchyIndex,
  getUnitBreadcrumb,
  isOrgWideRole,
  selectSeparatedUnitGoals,
} from '../../domain/orgHierarchy';
import {
  computeKpiStatus,
  pdcaExceptionQueue,
  roleCan,
  visibleInitiative,
  visibleToRole,
  xm3Data,
  xm3Influence,
} from '../../domain/syncEngine';
import {
  analyzeGoalKpiTargetAlignment,
  formatGoalPeriodLabel,
  formatMonthName,
  formatPeriodLabel,
  getKpiPeriodSummary,
  makeKpiDraftKey,
  parseDecimalInput,
  resolveSeriesAnnualTargetContext,
} from '../../domain/reportingPeriod';
import { Card, SectionHeader, SqdcStrip, StatusBadge } from '../ui/Badge';
import { BlockerBox } from '../ui/BlockerPanel';
import { BasicWorkPage } from './BasicWorkPage';
import { GoalsKpisHubPage } from './GoalsKpisHubPage';
import { OverviewPage } from './OverviewPage';

export const MyFocusPage: React.FC = () => {
  const { activeRole, hierarchyData } = useWorkspace();
  if (activeRole === 'Basic user') {
    return <BasicWorkPage />;
  }
  if (hierarchyData && isInjectedHierarchyDataActive(hierarchyData)) {
    if (activeRole === 'Department director') {
      return <HierarchyDepartmentFocusView data={hierarchyData} />;
    }
    if (isOrgWideRole(activeRole)) {
      return <OverviewPage />;
    }
    if (activeRole === 'Auditor') {
      return <GoalsKpisHubPage />;
    }
  }
  return <LeadershipFocusPage />;
};

const HierarchyDepartmentFocusView: React.FC<{ data: InjectedHierarchyData }> = ({ data }) => {
  const { lang, t, tStatus } = useLanguage();
  const {
    activeRole,
    enabledModules,
    navigate,
    resolveBlocker,
    reopenBlocker,
    reportingMonth = 1,
    setReportingMonth,
  } = useWorkspace();
  const [kpiDrafts, setKpiDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedbackState, setFeedbackState] = useState<{
    uid: string;
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);
  const feedback = feedbackState && feedbackState.uid === data.memberUid ? feedbackState : null;

  const index = useMemo(() => buildOrgHierarchyIndex(data.units), [data.units]);
  const primaryUnitId = data.assignedUnitIds[0] || null;
  const assignedBreadcrumbs = useMemo(
    () => data.assignedUnitIds.map((id) => getUnitBreadcrumb(index, id)),
    [index, data.assignedUnitIds]
  );

  const defById = useMemo(
    () => new Map(data.kpiDefinitions.map((d) => [d.id, d])),
    [data.kpiDefinitions]
  );

  const deptSeries = useMemo(
    () => data.kpiSeries.filter((s) => data.assignedUnitIds.includes(s.unitId)),
    [data.kpiSeries, data.assignedUnitIds]
  );

  const deptCatchballs = useMemo(
    () => (data.catchballs || []).filter((c) => data.assignedUnitIds.includes(c.unitId)),
    [data.catchballs, data.assignedUnitIds]
  );

  const deptBlockers = useMemo(
    () => (data.blockers || []).filter((b) => data.assignedUnitIds.includes(b.unitId)),
    [data.blockers, data.assignedUnitIds]
  );

  const separated = useMemo(
    () =>
      primaryUnitId
        ? selectSeparatedUnitGoals({
            index,
            principal: {
              uid: data.memberUid,
              role: activeRole,
              assignedUnitIds: data.assignedUnitIds,
            },
            selectedUnitId: primaryUnitId,
            goals: data.allGoals,
          })
        : { unitId: '', breadcrumb: '', directGoals: [], parentContextGoals: [], descendantGoals: [] },
    [data.allGoals, data.memberUid, data.assignedUnitIds, activeRole, index, primaryUnitId]
  );

  const handleSaveSeries = async (seriesId: string) => {
    const ser = deptSeries.find((s) => s.id === seriesId);
    if (!ser) return;
    const def = defById.get(ser.definitionId);
    const crumb = getUnitBreadcrumb(index, ser.unitId);
    const draftKey = makeKpiDraftKey({
      workspaceId: data.workspaceId,
      principalUid: data.memberUid,
      unitId: ser.unitId,
      seriesId: ser.id,
      year: ser.year,
      monthIndex: reportingMonth,
    });
    const currentActual = ser.values[reportingMonth];
    const rawStr =
      kpiDrafts[draftKey] ??
      (currentActual === null || currentActual === undefined ? '' : String(currentActual));
    const parsed = parseDecimalInput(rawStr);
    if (!parsed.ok) {
      setFeedbackState({
        uid: data.memberUid,
        kind: 'err',
        text: t('Enter a valid number.', 'Ange ett giltigt numeriskt värde.'),
      });
      return;
    }
    const num = parsed.value;
    const monthName = formatMonthName(reportingMonth, lang, false);
    setSavingId(seriesId);
    setFeedbackState(null);
    try {
      const nextValues = [...ser.values];
      nextValues[reportingMonth] = num;
      const ok = await data.saveUnitKpiActual(seriesId, nextValues);
      if (ok) {
        setKpiDrafts((prev) => {
          const next = { ...prev };
          delete next[draftKey];
          return next;
        });
        setFeedbackState({
          uid: data.memberUid,
          kind: 'ok',
          text: `${t('Actual saved', 'Utfall sparat')}: ${num}${def?.unit ? ` ${def.unit}` : ''} ${t('for', 'för')} ${monthName} ${ser.year} (${crumb}).`,
        });
      } else {
        setFeedbackState({
          uid: data.memberUid,
          kind: 'err',
          text: t('Permission denied.', 'Du saknar behörighet att spara för denna avdelning.'),
        });
      }
    } catch (err) {
      setFeedbackState({
        uid: data.memberUid,
        kind: 'err',
        text: err instanceof Error ? err.message : t('Could not save actual.', 'Kunde inte spara utfall.'),
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleBlockerStatusChange = async (
    blockerId: string,
    summary: string,
    unitId: string,
    action: 'resolve' | 'reopen'
  ) => {
    const crumb = getUnitBreadcrumb(index, unitId);
    if (action === 'resolve') {
      await resolveBlocker(blockerId);
      setFeedbackState({
        uid: data.memberUid,
        kind: 'ok',
        text: `${t('Blocker marked resolved', 'Hinder markerat som åtgärdat')}: ${summary} (${crumb}).`,
      });
    } else {
      await reopenBlocker(blockerId);
      setFeedbackState({
        uid: data.memberUid,
        kind: 'ok',
        text: `${t('Blocker reopened', 'Hinder återöppnat')}: ${summary} (${crumb}).`,
      });
    }
  };

  if (data.assignedUnitIds.length === 0) {
    return (
      <div className="max-w-3xl space-y-6" data-testid="dept-zero-assignment">
        <SectionHeader
          title={t('My Department', 'Min avdelning')}
          subtitle={t('No assigned department', 'Ingen tilldelad avdelning')}
        />
        <Card className="p-8 text-center space-y-2 border-amber-500/40 bg-amber-500/5">
          <ShieldAlert className="w-7 h-7 mx-auto text-amber-600 dark:text-amber-400" />
          <p className="text-sm font-semibold text-[var(--ink)]">
            {t('No department assigned yet', 'Ingen tilldelad avdelning ännu')}
          </p>
          <p className="text-xs text-[var(--muted)]">
            {t(
              'Without an assigned department you have no access to KPIs, proposals, blockers, or goals.',
              'Utan tilldelad avdelning visas inga nyckeltal, förslag, hinder eller mål.'
            )}
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="dept-focus-page">
      <SectionHeader
        title={t('My Department', 'Min avdelning')}
        subtitle={assignedBreadcrumbs.join(' · ')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {setReportingMonth && (
              <select
                data-testid="dept-period-select"
                aria-label={t('Reporting period', 'Rapportperiod')}
                value={reportingMonth}
                onChange={(e) => setReportingMonth(Number(e.target.value))}
                className="min-h-[44px] sm:min-h-[36px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--ink)]"
              >
                {Array.from({ length: 12 }, (_, idx) => (
                  <option key={idx} value={idx}>
                    {formatMonthName(idx, lang, true)} {deptSeries[0]?.year || '2027'}
                  </option>
                ))}
              </select>
            )}
            {enabledModules.xMatrix && (
              <button
                type="button"
                onClick={() => navigate('matrix')}
                className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                <span>{t('X-Matrix', 'X-matris')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('goalskpis')}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>{t('Goals & KPIs', 'Mål & KPI')}</span>
            </button>
          </div>
        }
      />

      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          aria-live={feedback.kind === 'err' ? 'assertive' : 'polite'}
          data-testid="dept-kpi-feedback"
          className={`rounded-lg px-4 py-2.5 text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
            feedback.kind === 'ok'
              ? 'bg-emerald-600/10 text-emerald-900 dark:text-emerald-200 border border-emerald-600/25'
              : 'bg-rose-600/10 text-rose-900 dark:text-rose-200 border border-rose-600/25'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            data-testid="dept-feedback-dismiss"
            onClick={() => setFeedbackState(null)}
            className="min-h-[32px] px-2 rounded-md text-xs font-semibold opacity-80 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer"
          >
            {t('Dismiss', 'Stäng')}
          </button>
        </div>
      )}

      {/* Three direct next actions for Department director */}
      <section aria-labelledby="dept-next-actions-heading" className="space-y-3">
        <div>
          <h2 id="dept-next-actions-heading" className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
            {t('Next actions', 'Att göra för din avdelning')}
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* 1. Rapportera utfall */}
          <Card className="p-5 space-y-3" data-testid="dept-section-kpis">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ink)] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>{t('Report actuals', 'Rapportera utfall')}</span>
              </h3>
              <span className="font-mono tabular-nums text-xs text-[var(--muted)]">{deptSeries.length}</span>
            </div>
            <p className="text-[11px] text-[var(--muted)]">
              {t(
                'Enter this month’s actual for your department. Targets and actuals stay separate from other departments.',
                'Fyll i månadens utfall för din avdelning. Mål och utfall hålls isär från andra avdelningar.'
              )}
            </p>
            {deptSeries.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                {t('No KPIs linked to your department.', 'Inga nyckeltal kopplade till din avdelning.')}
              </p>
            ) : (
              <div className="space-y-3">
                {deptSeries.map((ser) => {
                  const def = defById.get(ser.definitionId);
                  const crumb = getUnitBreadcrumb(index, ser.unitId);
                  const monthName = formatMonthName(reportingMonth, lang, false);
                  const capMonthName = monthName ? `${monthName[0].toUpperCase()}${monthName.slice(1)}` : '';
                  const periodLabel = `${capMonthName} ${ser.year}`;
                  const summary = getKpiPeriodSummary(
                    {
                      values: ser.values,
                      targets: ser.targets,
                      direction: def?.direction || 'higher',
                      tolerance: def?.tolerance || 0,
                      unit: def?.unit || '',
                    },
                    reportingMonth
                  );
                  const mVal = summary.selectedActual;
                  const mTarget = summary.selectedTarget;
                  const draftKey = makeKpiDraftKey({
                    workspaceId: data.workspaceId,
                    principalUid: data.memberUid,
                    unitId: ser.unitId,
                    seriesId: ser.id,
                    year: ser.year,
                    monthIndex: reportingMonth,
                  });
                  const draft = kpiDrafts[draftKey] ?? (mVal === null || mVal === undefined ? '' : String(mVal));
                  const isSaving = savingId === ser.id;
                  return (
                    <div
                      key={ser.id}
                      data-testid={`dept-kpi-row-${ser.id}`}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3.5 space-y-3"
                    >
                      <div className="space-y-1">
                        <div className="text-xs font-bold text-[var(--ink)]">
                          {def?.code || ser.definitionId} · {def?.name || ser.definitionId}
                        </div>
                        <div
                          className="text-[11px] font-semibold text-teal-800 dark:text-teal-300"
                          data-testid={`dept-kpi-period-${ser.id}`}
                        >
                          {t('Period', 'Period')}: {periodLabel}
                        </div>
                        <div className="text-[11px] text-[var(--muted)]" data-testid={`dept-kpi-crumb-${ser.id}`}>
                          {crumb}
                        </div>
                        <div className="text-xs font-mono tabular-nums text-[var(--ink)] pt-0.5">
                          {t('Saved actual', 'Sparat utfall')}:{' '}
                          <strong data-testid={`dept-kpi-actual-${ser.id}`}>
                            {mVal ?? '—'} {def?.unit || ''}
                          </strong>{' '}
                          <span className="text-[var(--muted)]">
                            / {t('Target', 'Mål')} {mTarget ?? '—'} {def?.unit || ''}
                          </span>
                        </div>
                        {(() => {
                          const linkedGoals = data.allGoals.filter((g) => g.kpiSeriesId === ser.id);
                          const targetCtx = resolveSeriesAnnualTargetContext(linkedGoals, def?.unit || '', ser.year, data.allGoals);
                          const align =
                            targetCtx.mode === 'single'
                              ? analyzeGoalKpiTargetAlignment({
                                  goal: targetCtx.goal,
                                  kpi: {
                                    values: ser.values,
                                    targets: ser.targets,
                                    direction: def?.direction || 'higher',
                                    tolerance: def?.tolerance || 0,
                                    unit: def?.unit || '',
                                    year: ser.year,
                                  },
                                  selectedMonthIndex: reportingMonth,
                                  sharingGoals: linkedGoals,
                                  allGoals: data.allGoals,
                                })
                              : null;
                          const displayYearTarget =
                            targetCtx.mode === 'single' && align && !align.unitMismatch
                              ? targetCtx.goal.target
                              : summary.annualTarget;
                          if (targetCtx.mode === 'none' && targetCtx.strategicGoals.length === 0 && summary.annualTarget === null) return null;
                          return (
                            <div className="space-y-0.5 text-[11px] text-[var(--muted)] tabular-nums">
                              <div>
                                {targetCtx.mode === 'conflict' ? (
                                  <>
                                    {t('Year target', 'Årsmål')}:{' '}
                                    <strong className="text-amber-800 dark:text-amber-300">
                                      {t('Multiple approved targets', 'Olika godkända årsmål')}
                                    </strong>
                                    {summary.annualTarget !== null
                                      ? ` · ${t('KPI plan (year-end)', 'KPI-plan (årsslut)')}: ${summary.annualTarget} ${def?.unit || ''}`
                                      : ''}
                                  </>
                                ) : targetCtx.mode === 'none' && targetCtx.strategicGoals.length > 0 ? (
                                  <>
                                    {targetCtx.strategicGoals.map((sg) => `${t('Strategic goal', 'Strategiskt mål')} (${formatGoalPeriodLabel(sg)}): ${sg.target} ${sg.unit || def?.unit || ''}`).join(' · ')}
                                    {summary.annualTarget !== null
                                      ? ` · ${t(`KPI plan ${ser.year} (year-end)`, `KPI-plan ${ser.year} (årsslut)`)}: ${summary.annualTarget} ${def?.unit || ''}`
                                      : ''}
                                  </>
                                ) : (
                                  <>
                                    {t('Year target', 'Årsmål')}: <strong className="text-[var(--ink)]">{displayYearTarget} {def?.unit || ''}</strong>
                                    {align?.needsReview && summary.annualTarget !== null ? (
                                      <span className="ml-1.5 text-amber-800 dark:text-amber-300 font-semibold">
                                        · {t('KPI plan (year-end)', 'KPI-plan (årsslut)')}: {summary.annualTarget} {def?.unit || ''}
                                      </span>
                                    ) : null}
                                  </>
                                )}
                                {summary.latestMeasuredMonthIndex !== null && summary.latestMeasuredMonthIndex !== reportingMonth
                                  ? ` · ${t('Latest', 'Senast')} (${formatPeriodLabel(ser.year, summary.latestMeasuredMonthIndex, lang, true)}): ${summary.latestMeasuredActual} ${def?.unit || ''}`
                                  : ''}
                              </div>
                              {targetCtx.mode === 'none' && targetCtx.linkedAnnualGoals.length > 0 && (
                                <div>
                                  {t(`Linked ${ser.year} annual goal`, `Kopplat årsmål ${ser.year}`)}:{' '}
                                  {targetCtx.linkedAnnualGoals.map((ag) => `${ag.title} (${ag.target} ${ag.unit || def?.unit || ''})`).join(' · ')}
                                </div>
                              )}
                              {targetCtx.mode === 'conflict' && (
                                <div className="text-amber-800 dark:text-amber-300 font-medium">
                                  {targetCtx.approvedGoals.map((ag) => `${ag.title}: ${ag.target} ${ag.unit || def?.unit || ''}`).join(' · ')}
                                </div>
                              )}
                              {align?.needsReview && (
                                <div className="text-amber-800 dark:text-amber-300 font-medium">
                                  {t(
                                    'KPI plan differs from approved year target — review future periods in X-Matrix.',
                                    'KPI-plan avviker från godkänt årsmål — granska framtida perioder i X-matrisen.'
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                      <form
                        noValidate
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSaveSeries(ser.id);
                        }}
                        className="space-y-1.5"
                      >
                        <label
                          htmlFor={`dept-kpi-input-${ser.id}`}
                          className="block text-[11px] font-semibold text-[var(--ink)]"
                        >
                          {t('Actual for', 'Utfall för')} {monthName} {ser.year} ({def?.unit || '%'})
                        </label>
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <input
                            id={`dept-kpi-input-${ser.id}`}
                            type="text"
                            inputMode="decimal"
                            aria-label={`${def?.code || ser.id} ${monthName} ${ser.year} ${crumb}`}
                            data-testid={`dept-kpi-input-${ser.id}`}
                            value={draft}
                            onChange={(e) =>
                              setKpiDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))
                            }
                            className="min-h-[44px] sm:min-h-[38px] w-full sm:w-28 rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                          />
                          <button
                            type="submit"
                            data-testid={`dept-kpi-save-${ser.id}`}
                            disabled={isSaving}
                            className="min-h-[44px] sm:min-h-[38px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-md bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] cursor-pointer disabled:opacity-60 whitespace-nowrap"
                          >
                            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                            <span>{isSaving ? t('Saving...', 'Sparar...') : t('Save actual', 'Spara utfall')}</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* 2. Svara på förslag */}
          <Card className="p-5 space-y-3" data-testid="dept-section-catchball">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ink)] flex items-center gap-2">
                <MessageSquareMore className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>{t('Respond to proposals', 'Svara på förslag')}</span>
              </h3>
              <span className="font-mono tabular-nums text-xs text-[var(--muted)]">{deptCatchballs.length}</span>
            </div>
            <p className="text-[11px] text-[var(--muted)]">
              {t(
                'Goal proposals awaiting a response from your department.',
                'Förslag på mål som väntar på svar från din avdelning.'
              )}
            </p>
            {deptCatchballs.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                {t('No proposals awaiting your department.', 'Inga förslag väntar på din avdelning.')}
              </p>
            ) : (
              <div className="space-y-2.5">
                {deptCatchballs.map((cb) => {
                  const crumb = getUnitBreadcrumb(index, cb.unitId);
                  return (
                    <div
                      key={cb.id}
                      data-testid={`dept-catchball-row-${cb.id}`}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold text-[var(--ink)]">{cb.promptLabel}</div>
                        <StatusBadge label={tStatus(cb.status)} />
                      </div>
                      <div className="text-[11px] text-[var(--muted)] tabular-nums">
                        {crumb} · {t('Proposed target', 'Föreslaget målvärde')}: {cb.target} {cb.unit}
                      </div>
                      <button
                        type="button"
                        data-testid={`dept-catchball-open-${cb.id}`}
                        onClick={() => navigate('catchballitem', cb.id)}
                        className="min-h-[44px] sm:min-h-[38px] w-full sm:w-auto inline-flex items-center justify-center gap-1 rounded-md bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] cursor-pointer"
                      >
                        <span>{t('Respond to proposal', 'Svara på förslag')}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* 3. Hantera hinder */}
          <Card className="p-5 space-y-3" data-testid="dept-section-blockers">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ink)] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{t('Handle blockers', 'Hantera hinder')}</span>
              </h3>
              <span className="font-mono tabular-nums text-xs text-[var(--muted)]">{deptBlockers.length}</span>
            </div>
            <p className="text-[11px] text-[var(--muted)]">
              {t(
                'Open blockers affecting your department’s goals.',
                'Öppna hinder som bromsar din avdelnings mål.'
              )}
            </p>
            {deptBlockers.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                {t('No open blockers for your department.', 'Inga öppna hinder för din avdelning.')}
              </p>
            ) : (
              <div className="space-y-2.5">
                {deptBlockers.map((b) => {
                  const crumb = getUnitBreadcrumb(index, b.unitId);
                  return (
                    <div
                      key={b.id}
                      data-testid={`dept-blocker-row-${b.id}`}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold text-[var(--ink)]">{b.summary}</div>
                        <StatusBadge label={tStatus(b.status)} />
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">{crumb}</div>
                      <div className="flex flex-wrap items-center gap-2">
                        {b.status === 'Open' ? (
                          <button
                            type="button"
                            data-testid={`dept-blocker-resolve-${b.id}`}
                            onClick={() => void handleBlockerStatusChange(b.id, b.summary, b.unitId, 'resolve')}
                            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 rounded-md bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{t('Mark resolved', 'Markera åtgärdat')}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            data-testid={`dept-blocker-reopen-${b.id}`}
                            onClick={() => void handleBlockerStatusChange(b.id, b.summary, b.unitId, 'reopen')}
                            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] cursor-pointer"
                          >
                            <span>{t('Reopen', 'Återöppna')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => navigate('reviews')}
                          className="min-h-[44px] sm:min-h-[38px] inline-flex items-center px-2 rounded-md text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer"
                        >
                          {t('Follow-up', 'Uppföljning')} →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </section>

      {/* Clearly separated deeper reference: Own goals vs Parent goals */}
      <section aria-labelledby="dept-goals-overview-heading" className="pt-4 border-t border-[var(--border)] space-y-3">
        <div>
          <h2 id="dept-goals-overview-heading" className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
            {t('Deeper overview · Goals', 'Fördjupning · Mål')}
          </h2>
          <p className="text-xs text-[var(--muted)]">
            {t(
              'Your department’s own goals shown separately from plant and group goals.',
              'Din avdelnings egna mål visade separat från överordnade anläggnings- och koncernmål.'
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Card className="p-5 space-y-3" data-testid="dept-own-goals">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--ink)]">
                {t('Goals for your department', 'Mål för din avdelning')} ({separated.directGoals.length})
              </h3>
            </div>
            {separated.directGoals.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">{t('No own goals.', 'Inga egna mål.')}</p>
            ) : (
              <ul className="space-y-2">
                {separated.directGoals.map((g) => (
                  <li
                    key={g.id}
                    className="rounded-lg border border-[var(--border)] p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--ink)]">{g.title}</div>
                      <div className="text-[11px] text-[var(--muted)]">
                        {getUnitBreadcrumb(index, g.unitId)}
                      </div>
                    </div>
                    <StatusBadge label={tStatus(g.approval)} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5 space-y-3" data-testid="dept-parent-goals">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--ink)]">
                {t('Parent goals', 'Överordnade mål')} ({separated.parentContextGoals.length})
              </h3>
            </div>
            <p className="text-[11px] text-[var(--muted)]">
              {t(
                'Plant and group goals that show direction — group goals are never counted twice.',
                'Anläggnings- och koncernmål som visar riktningen — koncernmål räknas inte två gånger.'
              )}
            </p>
            {separated.parentContextGoals.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                {t('No parent goals.', 'Inga överordnade mål.')}
              </p>
            ) : (
              <ul className="space-y-2">
                {separated.parentContextGoals.map((g) => (
                  <li
                    key={g.id}
                    className="rounded-lg border border-dashed border-[var(--border-strong)] p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--ink)]">{g.title}</div>
                      <div className="text-[11px] text-[var(--muted)]">
                        {getUnitBreadcrumb(index, g.unitId)}
                      </div>
                    </div>
                    <StatusBadge label={tStatus(g.approval)} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </section>
    </div>
  );
};

const LeadershipFocusPage: React.FC = () => {
  const { t, tScope, tMonth } = useLanguage();
  const {
    activeWorkspace,
    activeRole,
    isActualAdmin,
    enabledModules,
    domainSnapshot,
    goals,
    kpis,
    initiatives,
    tasks,
    pulseCards,
    myFocusOwner,
    setMyFocusOwner,
    reportingMonth,
    navigate,
    toggleTaskStatus,
    togglePulseCardDone,
    updateKpiMonth,
    openQuickCreate,
    toast,
  } = useWorkspace();

  const fallbackMonthIdx = useMemo(() => new Date().getMonth(), []);
  const currentMonthIdx = reportingMonth ?? fallbackMonthIdx;
  const [kpiDrafts, setKpiDrafts] = useState<Record<string, string>>({});
  const [savingKpiId, setSavingKpiId] = useState<string | null>(null);

  const xData = useMemo(() => xm3Data(domainSnapshot), [domainSnapshot]);
  const ownerOptions = xData.owners.map((o) => o.name);
  const defaultOwner =
    activeRole === 'Department director'
      ? 'Production Manager'
      : activeRole === 'Basic user'
        ? 'Team Leader'
        : ownerOptions[0] || 'Site Manager';
  const currentOwner = ownerOptions.includes(myFocusOwner) ? myFocusOwner : defaultOwner;

  const influence = useMemo(
    () => xm3Influence(domainSnapshot, xData, 'owner', currentOwner),
    [domainSnapshot, xData, currentOwner]
  );

  const myGoals = goals.filter((g) => visibleToRole(g, activeRole) && (g.owner === currentOwner || influence.annual.has(g.id)));
  const myGoalKpiIds = new Set(myGoals.map((g) => g.kpi).filter(Boolean));
  const myKpis = kpis.filter((k) => influence.kpi.has(k.id) || myGoalKpiIds.has(k.id));
  const myInits = initiatives.filter((i) => visibleInitiative(i, goals, activeRole) && (i.owner === currentOwner || influence.initiative.has(i.id)));
  const myCards = enabledModules.dailyBoard
    ? pulseCards.filter((c) => c.status !== 'Done' && (c.owner === currentOwner || activeRole === 'Basic user'))
    : [];
  const myTasks = tasks.filter((tk) => tk.owner === currentOwner || (activeRole === 'Basic user' && tk.owner === 'Team Leader'));
  const myExceptions = enabledModules.pdca
    ? pdcaExceptionQueue(domainSnapshot, domainSnapshot.scope, false).filter(
        (b) => b.owner === currentOwner || myInits.some((i) => i.id === b.targetId)
      )
    : [];

  const isBlankWorkspace = goals.length === 0 && kpis.length === 0;
  const openTaskCount = myTasks.filter((tk) => tk.status !== 'Done').length;
  const kpisMissingThisMonth = myKpis.filter(
    (k) => k.values[currentMonthIdx] === null || k.values[currentMonthIdx] === undefined
  ).length;
  const canCreateGoal = roleCan(activeRole, 'goalCreate', null, { goals, initiatives });

  const handleInlineKpiSave = async (kpiId: string) => {
    const kpi = kpis.find((x) => x.id === kpiId);
    if (!kpi) return;
    const raw = kpiDrafts[kpiId];
    const currentActual = kpi.values[currentMonthIdx];
    const textVal =
      raw !== undefined
        ? raw
        : currentActual !== null && currentActual !== undefined
          ? String(currentActual)
          : '';
    const trimmed = textVal.trim().replace(',', '.');
    const parsed = trimmed === '' ? null : Number(trimmed);
    if (trimmed !== '' && !Number.isFinite(parsed)) {
      toast(t('Enter a valid number (e.g. 72.5)', 'Ange ett giltigt tal (t.ex. 72,5)'), 'error');
      return;
    }
    setSavingKpiId(kpiId);
    try {
      await updateKpiMonth(kpiId, currentMonthIdx, parsed, kpi.targets[currentMonthIdx] ?? null);
      setKpiDrafts((prev) => {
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
        title={t('Personal Obeya · My Focus', 'Personlig Obeya · Mitt fokus')}
        subtitle={t(
          'Accountability cockpit linking X-Matrix KPIs, owned initiatives, daily pulse actions, and open PDCA exceptions.',
          'Ansvarscockpit som samlar dina X-Matrix-KPI:er, initiativ, dagliga pulskort och öppna PDCA-avvikelser.'
        )}
        actions={
          <div data-tour="myfocus-header" className="flex flex-wrap items-center gap-2">
            <Compass className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <select
              value={currentOwner}
              onChange={(e) => setMyFocusOwner(e.target.value)}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)]"
            >
              {[...new Set([defaultOwner, ...ownerOptions])].map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
            {canCreateGoal && (
              <button
                type="button"
                onClick={openQuickCreate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('Quick Create', 'Snabbskapa')}</span>
              </button>
            )}
          </div>
        }
      />

      {/* Welcome Quick-Start Panel for Blank Workspaces */}
      {isBlankWorkspace && (
        <Card className="p-6 border-teal-600/30 bg-teal-600/6 dark:border-teal-400/25 dark:bg-teal-400/8 space-y-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-bold tracking-tight text-[var(--ink)]">
              {t('Welcome to', 'Välkommen till')} {activeWorkspace?.name || 'SafeQMS'}
            </h2>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              {t(
                'Your workspace is clean and ready. Create your first linked Goal + KPI + Initiative in 30 seconds, or follow the guided setup step by step.',
                'Din arbetsyta är ren och klar att använda. Skapa ditt första kopplade Mål + KPI + Initiativ på 30 sekunder, eller följ vår guidade uppstart steg för steg.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {canCreateGoal && (
              <button
                type="button"
                onClick={openQuickCreate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('Quick Create First Goal', 'Snabbskapa första målet')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('onboarding')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
            >
              <Rocket className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>{t('Start from Zero Guide', 'Öppna Starta från noll')}</span>
            </button>
            {isActualAdmin && (
              <button
                type="button"
                onClick={() => navigate('settings')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                <span>{t('Customize Package & Modules', 'Anpassa paket & moduler')}</span>
              </button>
            )}
          </div>
        </Card>
      )}

      {/* Action Needed Today Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[var(--muted)]">
              {enabledModules.dailyBoard
                ? t('Open Daily Actions & Tasks', 'Öppna kort & uppgifter')
                : t('Open Project Tasks', 'Öppna projektuppgifter')}
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[var(--ink)] mt-0.5">
              {myCards.length + openTaskCount}
            </div>
            <div className="text-[11px] text-[var(--muted)]">
              {enabledModules.dailyBoard
                ? `${myCards.length} ${t('pulse cards', 'pulskort')} · ${openTaskCount} ${t('tasks', 'uppgifter')}`
                : `${openTaskCount} ${t('open tasks in active initiatives', 'öppna uppgifter i aktiva initiativ')}`}
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate(enabledModules.dailyBoard ? 'daily' : 'projects')}
            className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
          >
            {enabledModules.dailyBoard ? 'Daily Board →' : `${t('Initiatives', 'Initiativ')} →`}
          </button>
        </Card>

        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[var(--muted)]">
              {t('KPIs Missing Actual', 'KPI:er saknar utfall')} ({tMonth(currentMonthIdx)})
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[var(--ink)] mt-0.5">
              {kpisMissingThisMonth}
            </div>
            <div className="text-[11px] text-[var(--muted)]">
              {t('of', 'av')} {myKpis.length} {t('owned KPIs', 'kopplade KPI:er')}
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('goalskpis')}
            className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
          >
            {t('Log KPIs →', 'Registrera →')}
          </button>
        </Card>

        {enabledModules.pdca ? (
          <Card className="p-4 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[var(--muted)]">
                {t('Active PDCA Exceptions', 'Aktiva PDCA-avvikelser')}
              </div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums mt-0.5 ${
                  myExceptions.length > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {myExceptions.length}
              </div>
              <div className="text-[11px] text-[var(--muted)]">
                {myExceptions.length > 0
                  ? t('Requires decision or follow-up', 'Kräver beslut eller uppföljning')
                  : t('No active escalations', 'Inga aktiva eskaleringar')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('reviews')}
              className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              PDCA →
            </button>
          </Card>
        ) : (
          <Card className="p-4 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[var(--muted)]">
                {t('Goals & Initiatives in Focus', 'Mål & initiativ i fokus')}
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[var(--ink)] mt-0.5">
                {myGoals.length + myInits.length}
              </div>
              <div className="text-[11px] text-[var(--muted)]">
                {myGoals.length} {t('goals', 'mål')} · {myInits.length} {t('initiatives', 'initiativ')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('goalskpis')}
              className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              {t('Goals & KPIs', 'Mål & KPI')} →
            </button>
          </Card>
        )}
      </div>

      {/* Accountability KPIs with Inline Quick-Log */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {myKpis.slice(0, 4).map((k) => {
          const st = computeKpiStatus(k);
          const canWrite = roleCan(activeRole, 'kpiWrite', k, { goals, initiatives });
          const mActual = k.values[currentMonthIdx];
          const valStr =
            kpiDrafts[k.id] !== undefined
              ? kpiDrafts[k.id]
              : mActual !== null && mActual !== undefined
                ? String(mActual)
                : '';
          const isDirty =
            kpiDrafts[k.id] !== undefined &&
            kpiDrafts[k.id] !== (mActual !== null && mActual !== undefined ? String(mActual) : '');

          return (
            <Card key={k.id} className="p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => navigate('kpis', k.id)}
                  className="font-mono text-xs font-bold text-[var(--muted)] hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
                >
                  {k.id}
                </button>
                <StatusBadge label={st.label} />
              </div>
              <button
                type="button"
                onClick={() => navigate('kpis', k.id)}
                className="block text-left text-xs font-bold text-[var(--ink)] hover:underline cursor-pointer truncate w-full"
              >
                {k.name}
              </button>
              <div className="text-lg font-bold font-mono tabular-nums text-[var(--ink)]">
                {st.actual ?? '—'} {k.unit}{' '}
                <span className="text-xs font-normal text-[var(--muted)]">/ {st.target ?? '—'}</span>
              </div>
              {canWrite && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleInlineKpiSave(k.id);
                  }}
                  className="flex items-center gap-1.5 pt-2 border-t border-[var(--border)]"
                >
                  <span className="text-[11px] font-medium text-[var(--muted)] shrink-0">
                    {tMonth(currentMonthIdx)}:
                  </span>
                  <input
                    type="number"
                    step="any"
                    value={valStr}
                    onChange={(e) => setKpiDrafts((prev) => ({ ...prev, [k.id]: e.target.value }))}
                    placeholder="—"
                    aria-label={`${k.name} ${tMonth(currentMonthIdx)}`}
                    className="w-full min-w-0 rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-2 py-1 font-mono tabular-nums text-xs text-[var(--ink)]"
                  />
                  <button
                    type="submit"
                    disabled={!isDirty || savingKpiId === k.id}
                    title={t('Save actual', 'Spara utfall')}
                    className={`h-7 px-2 inline-flex items-center justify-center rounded-md text-xs font-semibold transition-colors shrink-0 ${
                      isDirty
                        ? 'bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 cursor-pointer'
                        : 'border border-[var(--border)] text-[var(--muted)] opacity-50 cursor-default'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}
            </Card>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* My Goals */}
        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-bold text-[var(--ink)]">{t('Strategic Goals in Scope', 'Strategiska mål i fokus')} ({myGoals.length})</h2>
          {myGoals.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">{t('No goals directly owned by', 'Inga mål direkt ägda av')} {currentOwner}.</p>
          ) : (
            <div className="space-y-2">
              {myGoals.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => navigate('goal', g.id)}
                  className="w-full text-left rounded-lg border border-[var(--border)] p-3 hover:border-teal-600/50 dark:hover:border-teal-400/50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--ink)] truncate">
                      <span className="font-mono text-[var(--muted)] mr-1.5">{g.id}</span>
                      {g.title}
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">{tScope(g.level)} · {t('Target', 'Mål')} {g.target} {g.unit}</div>
                  </div>
                  <StatusBadge label={g.performance} />
                </button>
              ))}
            </div>
          )}
        </Card>

        {/* My Initiatives & SQDC */}
        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-bold text-[var(--ink)]">{t('Owned & Supporting Initiatives', 'Egna & stödjande initiativ')} ({myInits.length})</h2>
          {myInits.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">{t('No initiatives linked to', 'Inga initiativ kopplade till')} {currentOwner}.</p>
          ) : (
            <div className="space-y-2.5">
              {myInits.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => navigate('initiative', i.id)}
                  className="w-full text-left rounded-lg border border-[var(--border)] p-3 hover:border-teal-600/50 dark:hover:border-teal-400/50 transition-colors space-y-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[var(--ink)]">
                      <span className="font-mono text-[var(--muted)] mr-1.5">{i.id}</span>
                      {i.title}
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums">{i.progress}%</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <SqdcStrip initiative={i} compact />
                    <StatusBadge label={i.status} />
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        {/* Open Daily Board Kanban Cards */}
        {enabledModules.dailyBoard && (
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--ink)]">{t('Open Daily Pulse Cards', 'Öppna pulskort i Daily Board')} ({myCards.length})</h2>
              <button
                type="button"
                onClick={() => navigate('daily')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                Daily Board
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {myCards.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">{t('No open Daily Board cards assigned.', 'Inga öppna kort i Daily Board tilldelade.')}</p>
            ) : (
              <div className="space-y-2">
                {myCards.map((c) => (
                  <div key={c.id} className="rounded-lg border border-[var(--border)] p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--ink)] truncate">
                        <span className="font-mono text-[var(--muted)] mr-1.5">{c.id}</span>
                        {c.title}
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">
                        {tScope(c.scope)} · <StatusBadge label={c.status} />
                      </div>
                    </div>
                    {activeRole !== 'Auditor' && (
                      <button
                        type="button"
                        onClick={() => togglePulseCardDone(c.id)}
                        className="rounded border border-[var(--border-strong)] px-2.5 py-1 text-[11px] font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer shrink-0"
                      >
                        {t('✓ Done', '✓ Klar')}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}

        {/* My Project Tasks */}
        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-bold text-[var(--ink)]">{t('Project A3 Tasks', 'Projekt-A3 uppgifter')} ({myTasks.length})</h2>
          {myTasks.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">{t('No project tasks assigned directly to', 'Inga projektuppgifter tilldelade direkt till')} {currentOwner}.</p>
          ) : (
            <div className="space-y-2">
              {myTasks.map((tk) => (
                <div key={tk.id} className="rounded-lg border border-[var(--border)] p-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--ink)] truncate">{tk.title}</div>
                    <div className="text-[11px] text-[var(--muted)]">
                      <button
                        type="button"
                        onClick={() => navigate('project', tk.project)}
                        className="font-mono text-teal-700 dark:text-teal-400 hover:underline mr-1.5 cursor-pointer"
                      >
                        {tk.project}
                      </button>
                      {t('Due', 'Förfaller')} {tk.due || '—'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={activeRole === 'Auditor'}
                    onClick={() => toggleTaskStatus(tk.id)}
                    className="cursor-pointer shrink-0"
                  >
                    <StatusBadge label={tk.status} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {myExceptions.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-bold text-[var(--ink)]">{t('Active Blockers & Escalations', 'Aktiva hinder & eskaleringar')}</h2>
          <div className="space-y-3">
            {myExceptions.map((b) => (
              <BlockerBox key={b.id} blocker={b} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
