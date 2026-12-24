import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Eye,
  Lock,
  MessageSquareMore,
  Plus,
  Printer,
  RefreshCw,
  Table2,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { buildOrgHierarchyIndex, getUnitBreadcrumb, isOrgWideRole } from '../../domain/orgHierarchy';
import {
  type MatrixCompletenessCheck,
  type MatrixEditorStep,
  runMatrixCompletenessChecks,
} from '../../domain/planningModel';
import {
  analyzeGoalKpiTargetAlignment,
  evaluateKpiAtMonth,
  formatGoalPeriodLabel,
  formatMonthName,
  formatPeriodLabel,
  getKpiPeriodSummary,
  hasStrictUnitMismatch,
  hasUnitLabelVariance,
  isStrategicOrMultiYearGoal,
  resolveSeriesAnnualTargetContext,
} from '../../domain/reportingPeriod';
import { buildReadOnlyMatrixChecks } from '../../domain/sharedHierarchyBridge';
import {
  goalById,
  initById,
  kpiById,
  roleCan,
  visibleInitiative,
  visibleToRole,
  xm3Data,
  xm3Impact,
  xm3Influence,
  xm3OwnerImpact,
  xm4HierarchyStrength,
} from '../../domain/syncEngine';
import { Card, SectionHeader, StatusBadge } from '../ui/Badge';
import { ScopeBar } from '../ui/ScopeBar';
import { HelpTip } from '../ui/HelpTip';
import { XMatrixEditorPanel } from '../ui/XMatrixEditorPanel';

type Selection =
  | { kind: 'none' }
  | { kind: 'node'; type: 'corp' | 'annual' | 'initiative' | 'kpi' | 'owner'; id: string }
  | { kind: 'cell'; sector: 'tl' | 'tr' | 'bl' | 'br'; from: string; to: string };

type PersistedXMatrixUi = {
  selection: Selection;
  strongOnly: boolean;
  viewMode: 'both' | 'matrix' | 'chain';
  showTables: boolean;
};

export const XMatrixPage: React.FC = () => {
  const { lang, t, tScope, tRole, tStatus } = useLanguage();
  const {
    activeWorkspace,
    activeLocalPersonaUid,
    localExampleScenario,
    hierarchyData,
    isLocalExampleWorkspace,
    matrixPlanningWriteEnabled,
    scope,
    year,
    reportingMonth = 1,
    setReportingMonth,
    uiMode,
    activeRole,
    goals,
    initiatives,
    relations,
    kpiOwners,
    approvals = [],
    reviews = [],
    kpiCorrectionHistory = [],
    localNotificationIntents = [],
    domainSnapshot,
    navigate,
    cycleMatrixRelation,
    setMatrixRelationStrength,
    editMatrixNote,
    cycleKpiOwner,
    setKpiOwnerStrength,
    editKpiOwnerNote,
  } = useWorkspace();

  const isFocusMode = uiMode === 'focus';
  const storageKey = `safeqms_xmatrix_ui_${activeWorkspace?.id || 'default'}_${activeLocalPersonaUid || activeRole}_${localExampleScenario || 'base'}`;

  const [strongOnly, setStrongOnly] = useState(false);
  const [showTables, setShowTables] = useState(false);
  const [showAllChecks, setShowAllChecks] = useState(false);
  const [viewMode, setViewMode] = useState<'both' | 'matrix' | 'chain'>(isFocusMode ? 'chain' : 'both');
  const [selection, setSelection] = useState<Selection>({ kind: 'none' });
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorConfig, setEditorConfig] = useState<{
    step: MatrixEditorStep;
    tab: 'editor' | 'catchball';
    goalId?: string;
    seriesId?: string;
    initiativeId?: string;
  }>({ step: 2, tab: 'editor' });

  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  const isAuditor = activeRole === 'Auditor';
  const isBasic = activeRole === 'Basic user';
  const canPlan = Boolean(matrixPlanningWriteEnabled) && !isAuditor && !isBasic;
  const directGoalIdSet = useMemo(() => {
    if (!hierarchyData || isOrgWideRole(activeRole)) return null;
    return new Set(hierarchyData.directGoals.map((g) => g.id));
  }, [hierarchyData, activeRole]);
  const canEditGoal = (id: string) => canPlan && (directGoalIdSet === null || directGoalIdSet.has(id));

  // Restore session UI state per workspace+persona+scenario
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (!raw) {
        setSelection({ kind: 'none' });
        return;
      }
      const parsed = JSON.parse(raw) as Partial<PersistedXMatrixUi>;
      if (parsed.selection) setSelection(parsed.selection);
      else setSelection({ kind: 'none' });
      if (typeof parsed.strongOnly === 'boolean') setStrongOnly(parsed.strongOnly);
      if (parsed.viewMode === 'both' || parsed.viewMode === 'matrix' || parsed.viewMode === 'chain') {
        setViewMode(parsed.viewMode);
      }
      if (typeof parsed.showTables === 'boolean') setShowTables(parsed.showTables);
    } catch {
      setSelection({ kind: 'none' });
    }
  }, [storageKey]);

  // Persist session UI state
  useEffect(() => {
    try {
      const payload: PersistedXMatrixUi = { selection, strongOnly, viewMode, showTables };
      sessionStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [storageKey, selection, strongOnly, viewMode, showTables]);

  const xData = useMemo(() => xm3Data(domainSnapshot), [domainSnapshot]);

  // Clear inaccessible selection immediately on role/workspace/scope/scenario changes
  useEffect(() => {
    if (selection.kind === 'none') return;
    const validGoalIds = new Set([...xData.org.map((g) => g.id), ...xData.annual.map((g) => g.id)]);
    const validInitIds = new Set(xData.initiatives.map((i) => i.id));
    const validKpiIds = new Set(xData.kpis.map((k) => k.id));
    const validOwnerIds = new Set(xData.owners.map((o) => o.id));

    if (selection.kind === 'node') {
      const ok =
        ((selection.type === 'corp' || selection.type === 'annual') && validGoalIds.has(selection.id)) ||
        (selection.type === 'initiative' && validInitIds.has(selection.id)) ||
        (selection.type === 'kpi' && validKpiIds.has(selection.id)) ||
        (selection.type === 'owner' && validOwnerIds.has(selection.id));
      if (!ok) setSelection({ kind: 'none' });
    } else if (selection.kind === 'cell') {
      const allValid = new Set([...validGoalIds, ...validInitIds, ...validKpiIds, ...validOwnerIds]);
      if (!allValid.has(selection.from) || !allValid.has(selection.to)) {
        setSelection({ kind: 'none' });
      }
    }
  }, [xData, selection]);

  const units = hierarchyData?.units || [];
  const unitIndex = useMemo(() => buildOrgHierarchyIndex(units), [units]);

  // Completeness & discrepancy checks strictly over already-visible, role- and scope-filtered records
  const completenessChecks: MatrixCompletenessCheck[] = useMemo(() => {
    if (hierarchyData) {
      const visibleGoals = hierarchyData.allGoals;
      const visibleInits = initiatives.filter((i) => visibleInitiative(i, goals, activeRole));
      return runMatrixCompletenessChecks({
        visibleGoals,
        visibleInitiatives: visibleInits,
        visibleSeries: hierarchyData.kpiSeries,
        kpiDefinitions: hierarchyData.kpiDefinitions,
        relations,
        kpiOwners,
        activeMonthIndex: reportingMonth,
        index: unitIndex,
      });
    }

    // Real shared workspace read-only bridge (reusing sharedHierarchyBridge strictly on visible records)
    const visibleGoalMap = new Map<string, (typeof goals)[number]>();
    for (const g of [...xData.org, ...xData.annual]) {
      if (visibleToRole(g, activeRole) && !visibleGoalMap.has(g.id)) {
        visibleGoalMap.set(g.id, g);
      }
    }
    const visibleGoals = Array.from(visibleGoalMap.values());
    const visibleGoalIds = new Set(visibleGoals.map((g) => g.id));
    const visibleInits = xData.initiatives;
    const visibleInitIds = new Set(visibleInits.map((i) => i.id));
    const visibleKpis = xData.kpis;
    const visibleKpiIds = new Set(visibleKpis.map((k) => k.id));
    const visibleEntityIds = new Set([...visibleGoalIds, ...visibleInitIds, ...visibleKpiIds]);

    const visibleRelations = relations.filter(
      (r) => visibleEntityIds.has(r.from) && visibleEntityIds.has(r.to)
    );
    const visibleKpiOwners = kpiOwners.filter((o) => visibleKpiIds.has(o.kpi));
    const visibleApprovals = approvals.filter((a) => visibleGoalIds.has(a.goal));
    const visibleReviews = reviews.filter((rev) =>
      scope === 'Organization' ? true : rev.scope === scope
    );

    return buildReadOnlyMatrixChecks({
      workspaceId: activeWorkspace?.id,
      workspaceName: activeWorkspace?.name,
      visibleGoals,
      visibleInitiatives: visibleInits,
      visibleKpis,
      visibleRelations,
      visibleKpiOwners,
      visibleApprovals,
      visibleReviews,
      activeMonthIndex: reportingMonth,
      units,
    }).checks;
  }, [
    hierarchyData,
    initiatives,
    goals,
    activeRole,
    relations,
    kpiOwners,
    approvals,
    reviews,
    reportingMonth,
    unitIndex,
    xData,
    scope,
    activeWorkspace?.id,
    activeWorkspace?.name,
    units,
  ]);

  const activeInfluence = useMemo(() => {
    if (selection.kind === 'node') {
      return xm3Influence(domainSnapshot, xData, selection.type, selection.id);
    }
    if (selection.kind === 'cell') {
      const fromType =
        selection.sector === 'br'
          ? 'kpi'
          : selection.sector === 'bl'
            ? 'annual'
            : selection.sector === 'tl'
              ? 'annual'
              : 'initiative';
      return xm3Influence(domainSnapshot, xData, fromType, selection.from);
    }
    return null;
  }, [selection, domainSnapshot, xData]);

  const openEditor = (cfg: {
    step: MatrixEditorStep;
    tab?: 'editor' | 'catchball';
    goalId?: string;
    seriesId?: string;
    initiativeId?: string;
  }) => {
    setEditorConfig({
      step: cfg.step,
      tab: cfg.tab || 'editor',
      goalId: cfg.goalId,
      seriesId: cfg.seriesId,
      initiativeId: cfg.initiativeId,
    });
    setEditorOpen(true);
  };

  const handleCheckClick = (chk: MatrixCompletenessCheck) => {
    const tab: 'editor' | 'catchball' =
      chk.code === 'LEGACY_APPROVAL_SNAPSHOTS' ? 'catchball' : 'editor';
    if (chk.entityType === 'goal') {
      openEditor({ step: chk.targetStep, tab, goalId: chk.entityId });
    } else if (chk.entityType === 'kpi') {
      openEditor({ step: chk.targetStep, tab, seriesId: chk.entityId });
    } else {
      openEditor({ step: chk.targetStep, tab, initiativeId: chk.entityId });
    }
  };

  const dotClass = (strength: number, variant: '' | 'blue' | 'owner' = '') => {
    const level = strength >= 2 ? 'strong' : strength >= 1 ? 'medium' : strength > 0 ? 'weak' : 'none';
    return `xm3-dot ${variant} ${level}`.trim();
  };

  const labelClass = (type: 'corp' | 'annual' | 'initiative' | 'kpi' | 'owner', id: string, base: string) => {
    if (!activeInfluence) return base;
    if (selection.kind === 'node' && selection.type === type && selection.id === id) return `${base} xm3-selected`;
    if (activeInfluence[type].has(id)) return `${base} xm3-related`;
    return `${base} xm3-muted`;
  };

  const boardStyle = {
    '--xm-a': Math.max(1, xData.annual.length),
    '--xm-k': Math.max(1, xData.kpis.length),
    '--xm-i': Math.max(1, xData.initiatives.length),
    '--xm-c': Math.max(1, xData.org.length),
    '--xm-o': Math.max(1, xData.owners.length),
    '--xm-top': `${Math.max(190, xData.initiatives.length * 48)}px`,
    '--xm-bottom': `${Math.max(190, Math.max(xData.org.length, xData.owners.length) * 48)}px`,
    '--xm-left': `${Math.max(260, xData.annual.length * 56)}px`,
    '--xm-right': `${Math.max(260, xData.kpis.length * 56)}px`,
  } as React.CSSProperties;

  const canEditCell = (from: string, to: string) =>
    canPlan && roleCan(activeRole, 'matrixEdit', { from, to }, { goals, initiatives });
  const canEditOwner =
    canPlan &&
    (activeRole === 'Administratör' ||
      activeRole === 'General director' ||
      activeRole === 'QMS auditor' ||
      activeRole === 'Department director');

  const resolveEntityTitle = (id: string) => {
    const g = goalById(goals, id);
    if (g) return g.title;
    const i = initById(initiatives, id);
    if (i) return i.title;
    const k = kpiById(domainSnapshot.kpis, id);
    if (k) return k.name;
    return id;
  };

  const activePeriodText = formatPeriodLabel(year, reportingMonth, lang, false);
  const unitBreadcrumbText = hierarchyData
    ? hierarchyData.assignedUnitIds.length > 0
      ? hierarchyData.assignedUnitIds.map((uid) => getUnitBreadcrumb(unitIndex, uid)).join(' · ')
      : getUnitBreadcrumb(unitIndex, units[0]?.id || '')
    : tScope(scope);

  // Readable chains for mobile / accessible view
  const chainGoals = useMemo(() => {
    const list = [...xData.annual, ...xData.org];
    const seen = new Set<string>();
    return list.filter((g) => {
      if (seen.has(g.id)) return false;
      seen.add(g.id);
      return visibleToRole(g, activeRole);
    });
  }, [xData.annual, xData.org, activeRole]);

  return (
    <div className="space-y-5 min-w-0 max-w-full overflow-x-clip" data-testid="xmatrix-page">
      <SectionHeader
        title={t('X-Matrix · Goal planning', 'X-matris · Målsättning')}
        subtitle={t(
          'Plan and trace Strategy → Annual Goals → Initiatives → Unit KPIs → Accountable Owners.',
          'Planera och spåra Strategi → Årsmål → Initiativ → Enhets-KPI → Ansvariga ägare.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full no-print">
            {canPlan && (
              <button
                ref={addButtonRef}
                type="button"
                data-testid="xmatrix-open-editor-btn"
                onClick={() => openEditor({ step: 2, tab: 'editor' })}
                className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('Add / Edit Plan', 'Lägg till / redigera')}</span>
              </button>
            )}
            {!canPlan && !isBasic && (
              <button
                ref={addButtonRef}
                type="button"
                data-testid="xmatrix-inspect-panel-btn"
                onClick={() => {
                  const defaultGoalId =
                    selection.kind === 'node' && (selection.type === 'annual' || selection.type === 'corp')
                      ? selection.id
                      : chainGoals[0]?.id;
                  const defaultSeriesId =
                    selection.kind === 'node' && selection.type === 'kpi' ? selection.id : undefined;
                  const defaultInitId =
                    selection.kind === 'node' && selection.type === 'initiative' ? selection.id : undefined;
                  openEditor({
                    step: defaultSeriesId ? 4 : defaultInitId ? 3 : 2,
                    tab: 'editor',
                    goalId: defaultGoalId,
                    seriesId: defaultSeriesId,
                    initiativeId: defaultInitId,
                  });
                }}
                className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{t('Plan Panel (Read-only)', 'Planeringspanel (läsläge)')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('goalskpis')}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>{t('Log KPI Result', 'Rapportera KPI')}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowTables((v) => !v)}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>{showTables ? t('Hide Tables', 'Dölj tabeller') : t('Tables', 'Tabeller')}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t('Print', 'Skriv ut')}</span>
            </button>
          </div>
        }
      />

      {/* Context strip: Unit path, Year, Shared Reporting Period, Role, Scenario */}
      <Card className="px-3 sm:px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs min-w-0 max-w-full no-print" data-testid="xmatrix-context-bar">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 min-w-0 max-w-full">
          <div className="min-w-0 break-words">
            <span className="text-[var(--muted)]">{t('Scope', 'Omfattning')}: </span>
            <strong className="text-[var(--ink)]">{unitBreadcrumbText}</strong>
          </div>
          <div>
            <span className="text-[var(--muted)]">{t('Role', 'Roll')}: </span>
            <strong className="text-[var(--ink)]">{tRole(activeRole)}</strong>
          </div>
          <div>
            <span className="text-[var(--muted)]">{t('Year', 'Planår')}: </span>
            <strong className="font-mono text-[var(--ink)]">{year}</strong>
          </div>
          {isLocalExampleWorkspace && (
            <div className="text-teal-800 dark:text-teal-300 font-semibold">
              {localExampleScenario === 'oee_smed'
                ? t('Scenario: OEE & SMED', 'Scenario: OEE & SMED')
                : t('Scenario: 9-goal example', 'Scenario: 9-målsexempel')}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0 max-w-full">
          <label className="flex sm:inline-flex items-center gap-1.5 font-semibold text-[var(--ink)] w-full sm:w-auto min-w-0 max-w-full">
            <span className="text-[var(--muted)] shrink-0">{t('Reporting period', 'Rapportperiod')}:</span>
            <select
              data-testid="xmatrix-period-select"
              aria-label={t('Reporting period', 'Rapportperiod')}
              value={reportingMonth}
              onChange={(e) => setReportingMonth?.(Number(e.target.value))}
              className="flex-1 sm:flex-initial min-w-0 max-w-full min-h-[40px] sm:min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-xs font-semibold text-[var(--ink)]"
            >
              {Array.from({ length: 12 }, (_, idx) => (
                <option key={idx} value={idx}>
                  {formatMonthName(idx, lang, false)} {year}
                </option>
              ))}
            </select>
          </label>
          <div
            role="group"
            aria-label={t('Display mode', 'Visningsläge')}
            className="inline-flex max-w-full overflow-x-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] p-0.5 font-semibold"
          >
            {(
              [
                { id: 'chain', label: t('Goal chain', 'Målkedja') },
                { id: 'matrix', label: t('X-Matrix', 'X-matris') },
                { id: 'both', label: t('Both', 'Båda') },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`xmatrix-view-mode-${opt.id}`}
                onClick={() => setViewMode(opt.id)}
                className={`min-h-[32px] rounded-md px-2.5 text-[11px] cursor-pointer ${
                  viewMode === opt.id ? 'bg-teal-700 text-white dark:bg-teal-600' : 'text-[var(--muted)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {isFocusMode && (
            <button
              type="button"
              data-testid="xmatrix-focus-toggle-board"
              onClick={() => setViewMode((prev) => (prev === 'chain' ? 'matrix' : 'chain'))}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-teal-700/35 bg-teal-600/10 px-3 text-xs font-semibold text-teal-900 hover:bg-teal-600/15 dark:border-teal-400/35 dark:bg-teal-400/10 dark:text-teal-200 cursor-pointer"
            >
              <span>
                {viewMode === 'chain'
                  ? t('Show X-Matrix', 'Visa X-matris')
                  : t('Show Goal Chain', 'Visa målkedja')}
              </span>
            </button>
          )}
        </div>
      </Card>

      {/* Honest read-only banner for shared workspaces or Auditor */}
      {!matrixPlanningWriteEnabled && !isBasic && (
        <div
          data-testid="xmatrix-readonly-notice"
          className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-4 py-2.5 text-xs text-[var(--muted)] flex items-center gap-2 no-print"
        >
          <Lock className="w-4 h-4 shrink-0" />
          <span>
            {isAuditor
              ? t('Auditor read-only mode. No edits can be made here.', 'Revisor · strikt läsläge. Inga ändringar kan göras.')
              : t(
                  'Viewing shared workspace in read-only mode for new X-Matrix planning writes.',
                  'Delad arbetsyta är skrivskyddad för nya planeringsändringar i X-matrisen.'
                )}
          </span>
        </div>
      )}

      {/* Compact Data Quality & Exception Summary Bar (strictly over visible records) */}
      {completenessChecks.length > 0 && !isBasic && (() => {
        const errorCount = completenessChecks.filter((c) => c.severity === 'error').length;
        const warnCount = completenessChecks.length - errorCount;
        const visibleChecks = showAllChecks
          ? completenessChecks
          : isFocusMode
            ? []
            : completenessChecks.slice(0, 2);
        return (
          <Card className="px-4 py-3 space-y-2.5 no-print" data-testid="xmatrix-checks-strip">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h2 className="text-xs font-bold tracking-tight text-[var(--ink)] flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    {t('Completeness & Exception Checks', 'Kontroller & avvikelser')} ({completenessChecks.length})
                  </span>
                </h2>
                <span className="text-[11px] text-[var(--muted)]">
                  {errorCount > 0 && (
                    <strong className="text-rose-700 dark:text-rose-400 mr-1.5">
                      {errorCount} {t('critical', 'kritiska')}
                    </strong>
                  )}
                  {warnCount > 0 && (
                    <span>
                      {warnCount} {t('to review', 'att granska')}
                    </span>
                  )}
                  <span className="mx-1.5">·</span>
                  <span>
                    {t('Period', 'Period')}: {activePeriodText}
                  </span>
                </span>
              </div>
              <button
                type="button"
                data-testid="xmatrix-checks-toggle"
                aria-expanded={showAllChecks}
                onClick={() => setShowAllChecks((v) => !v)}
                className="min-h-[32px] inline-flex items-center rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                {showAllChecks
                  ? t('Hide details', 'Dölj detaljer')
                  : t(`Review details (${completenessChecks.length})`, `Granska detaljer (${completenessChecks.length})`)}
              </button>
            </div>
            {visibleChecks.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1 border-t border-[var(--border)]">
                {visibleChecks.map((chk) => (
                  <button
                    key={chk.id}
                    type="button"
                    data-testid={`xmatrix-check-${chk.code}-${chk.entityId}`}
                    onClick={() => handleCheckClick(chk)}
                    className="text-left rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/40 hover:border-teal-600/50 px-3 py-2 text-xs flex items-start gap-2 transition-colors cursor-pointer"
                  >
                    <span
                      className={`mt-0.5 shrink-0 font-bold ${
                        chk.severity === 'error' ? 'text-rose-700 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {chk.severity === 'error' ? '!' : '▲'}
                    </span>
                    <span className="text-[var(--ink)]">{lang === 'en' ? chk.messageEn : chk.messageSv}</span>
                  </button>
                ))}
              </div>
            )}
          </Card>
        );
      })()}

      {!hierarchyData && (
        <ScopeBar
          rightContent={
            selection.kind !== 'none' && (
              <button
                type="button"
                onClick={() => setSelection({ kind: 'none' })}
                className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                {t('Clear X-Matrix Highlight', 'Rensa markering')}
              </button>
            )
          }
        />
      )}

      {/* Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs no-print">
        <label className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 font-semibold cursor-pointer min-h-[40px]">
          <input
            type="checkbox"
            checked={strongOnly}
            onChange={(e) => setStrongOnly(e.target.checked)}
          />
          <span>{t('Strong / Primary Only', 'Endast starka / primära')}</span>
        </label>
        {selection.kind !== 'none' && (
          <button
            type="button"
            data-testid="xmatrix-clear-selection"
            onClick={() => setSelection({ kind: 'none' })}
            className="min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] font-semibold text-teal-700 dark:text-teal-400 hover:bg-[var(--surface-subtle)] cursor-pointer"
          >
            {t('Clear Highlight', 'Rensa markering')}
          </button>
        )}
      </div>

      {/* Interactive 360° Board */}
      {viewMode !== 'chain' && (
        <div data-tour="xmatrix-board" className={`xm3-scroller w-full max-w-full overflow-x-auto ${viewMode === 'both' ? 'hidden md:block' : 'block'}`}>
          <div className="xm3-board" style={boardStyle}>
            {/* NW: Annual Goals x Initiatives */}
            <div className="xm3-grid xm3-tl">
              {xData.initiatives.map((init) =>
                xData.annual.map((g) => {
                  const s = xm3Impact(relations, g.id, init.id);
                  const shown = strongOnly && s < 2 ? 0 : s;
                  const isChosen =
                    selection.kind === 'cell' && selection.sector === 'tl' && selection.from === g.id && selection.to === init.id;
                  const isRelated = Boolean(
                    activeInfluence && activeInfluence.annual.has(g.id) && activeInfluence.initiative.has(init.id)
                  );
                  const isMuted = Boolean(activeInfluence && !isRelated);
                  return (
                    <button
                      key={`${g.id}-${init.id}`}
                      type="button"
                      data-testid={`xm-cell-tl-${g.id}-${init.id}`}
                      aria-label={`${g.title} → ${init.title}: ${s === 2 ? 'Strong' : s === 1 ? 'Medium' : s === 0.5 ? 'Weak' : 'None'}`}
                      onClick={() => setSelection({ kind: 'cell', sector: 'tl', from: g.id, to: init.id })}
                      onDoubleClick={() => canEditCell(g.id, init.id) && cycleMatrixRelation(g.id, init.id)}
                      className={`xm3-cell ${isChosen ? 'xm3-chosen' : isRelated ? 'xm3-related' : isMuted ? 'xm3-muted' : ''}`}
                    >
                      <span className={dotClass(shown)} />
                    </button>
                  );
                })
              )}
            </div>

            {/* N: Initiatives List */}
            <div className="xm3-toplist">
              {xData.initiatives.map((init) => (
                <button
                  key={init.id}
                  type="button"
                  onClick={() => setSelection({ kind: 'node', type: 'initiative', id: init.id })}
                  className={labelClass('initiative', init.id, 'xm3-label')}
                >
                  <span className="xm3-name">{init.title}</span>
                  <span className="xm3-person">{init.owner}</span>
                </button>
              ))}
            </div>

            {/* NE: Initiatives x KPIs */}
            <div className="xm3-grid xm3-tr">
              {xData.initiatives.map((init) =>
                xData.kpis.map((k) => {
                  const s = xm3Impact(relations, init.id, k.id);
                  const shown = strongOnly && s < 2 ? 0 : s;
                  const isChosen =
                    selection.kind === 'cell' && selection.sector === 'tr' && selection.from === init.id && selection.to === k.id;
                  const isRelated = Boolean(
                    activeInfluence && activeInfluence.initiative.has(init.id) && activeInfluence.kpi.has(k.id)
                  );
                  const isMuted = Boolean(activeInfluence && !isRelated);
                  return (
                    <button
                      key={`${init.id}-${k.id}`}
                      type="button"
                      data-testid={`xm-cell-tr-${init.id}-${k.id}`}
                      aria-label={`${init.title} → ${k.name}: ${s === 2 ? 'Strong' : s === 1 ? 'Medium' : s === 0.5 ? 'Weak' : 'None'}`}
                      onClick={() => setSelection({ kind: 'cell', sector: 'tr', from: init.id, to: k.id })}
                      onDoubleClick={() => canEditCell(init.id, k.id) && cycleMatrixRelation(init.id, k.id)}
                      className={`xm3-cell ${isChosen ? 'xm3-chosen' : isRelated ? 'xm3-related' : isMuted ? 'xm3-muted' : ''}`}
                    >
                      <span className={dotClass(shown)} />
                    </button>
                  );
                })
              )}
            </div>

            {/* Top-right Legend */}
            <div className="xm3-legendpanel text-[11px]">
              <div className="flex items-center gap-1.5 font-bold text-[var(--ink)] mb-1">
                <span>{t('Matrix Legend', 'Teckenförklaring')}</span>
                <HelpTip
                  title={t('How to use X-Matrix', 'Så använder du X-matrisen')}
                  body={
                    canPlan
                      ? t(
                          'Click any node or cell to highlight the entire chain. Authorized roles can change strength in one click inside the inspector panel below.',
                          'Klicka på en nod eller ruta för att lysa upp hela kedjan. Behöriga roller ändrar styrkan med ett klick i panelen under matrisen.'
                        )
                      : t(
                          'Click any node or cell to highlight and inspect the entire chain in read-only mode.',
                          'Klicka på en nod eller ruta för att lysa upp och granska hela kedjan i läsläge.'
                        )
                  }
                  note={t(
                    'SW blue marks come from goal cascade & strategic alignment links.',
                    'Blå symboler i sydväst (SW) visar hierarki och strategisk koppling.'
                  )}
                  chapterId={4}
                  align="right"
                />
              </div>
              <div className="flex items-center gap-2"><span className="xm3-dot strong" /> <span>{t('Strong / Primary (●)', 'Stark / Primär (●)')}</span></div>
              <div className="flex items-center gap-2"><span className="xm3-dot medium" /> <span>{t('Medium / Support (◐)', 'Medel / Stöd (◐)')}</span></div>
              <div className="flex items-center gap-2"><span className="xm3-dot weak" /> <span>{t('Weak link (○)', 'Svag koppling (○)')}</span></div>
              <div className="flex items-center gap-2"><span className="xm3-dot blue strong" /> <span>{t('Hierarchy / strategy (SW)', 'Hierarki / strategi (SW)')}</span></div>
              <div className="flex items-center gap-2"><span className="xm3-dot owner strong" /> <span>{t('SE KPI Owner', 'SE KPI-ägare')}</span></div>
            </div>

            {/* W: Annual Goals Axis */}
            <div className="xm3-leftaxis">
              {xData.annual.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  data-testid={`xm-node-annual-${g.id}`}
                  onClick={() => setSelection({ kind: 'node', type: 'annual', id: g.id })}
                  className={labelClass('annual', g.id, 'xm3-axis')}
                >
                  <span className="xm3-vertical">{g.title}</span>
                </button>
              ))}
            </div>

            {/* Core Compass */}
            <div className="xm3-core">
              <div className="xm3-quadrant xm3-qtop"><span>{t('Initiatives (How)', 'Initiativ (Hur)')}</span></div>
              <div className="xm3-quadrant xm3-qleft"><span>{t('Annual Goals', 'Årsmål')}</span></div>
              <div className="xm3-quadrant xm3-qright"><span>{t('KPIs (Metrics)', 'KPI:er (Mätetal)')}</span></div>
              <div className="xm3-quadrant xm3-qbottom"><span>{t('Strategic Goals', 'Strategiska mål')}</span></div>
              <div className="xm3-inner">
                <div className="text-[10px] font-mono font-bold uppercase text-teal-600 dark:text-teal-400">Hoshin 360°</div>
                <div className="text-xs font-bold leading-tight mt-0.5">{tScope(scope)}</div>
                <div className="text-[11px] text-[var(--muted)] tabular-nums">{activePeriodText}</div>
              </div>
            </div>

            {/* E: KPI Axis */}
            <div className="xm3-rightaxis">
              {xData.kpis.map((k) => {
                const st = evaluateKpiAtMonth(k, reportingMonth);
                return (
                  <button
                    key={k.id}
                    type="button"
                    data-testid={`xm-node-kpi-${k.id}`}
                    onClick={() => setSelection({ kind: 'node', type: 'kpi', id: k.id })}
                    className={labelClass('kpi', k.id, 'xm3-axis')}
                  >
                    <span className="xm3-vertical">{k.name}</span>
                    <span
                      className={`text-[10px] font-bold font-mono tabular-nums ${
                        st.label === 'On track'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : st.label === 'At risk'
                            ? 'text-amber-700 dark:text-amber-400'
                            : st.label === 'Off track'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-[var(--muted)]'
                      }`}
                    >
                      {st.actual ?? '—'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* SE Header */}
            <div className="xm3-ownerwinghead">
              <div className="text-xs font-bold text-[var(--owner)]">{t('Accountable Owners', 'Ansvariga ägare')}</div>
              <div className="text-[11px] text-[var(--muted)]">{t('Primary ● & Support ◐', 'Primär ● & Stöd ◐')}</div>
            </div>

            {/* SW: Annual Goals x Multi-Year Pillars */}
            <div className="xm3-grid xm3-bl">
              {xData.org.map((pillar) =>
                xData.annual.map((g) => {
                  const hs = xm4HierarchyStrength(goals, g.id, pillar.id);
                  const shown = strongOnly && hs < 2 ? 0 : hs;
                  const isChosen =
                    selection.kind === 'cell' && selection.sector === 'bl' && selection.from === g.id && selection.to === pillar.id;
                  const isRelated = Boolean(
                    activeInfluence && activeInfluence.annual.has(g.id) && activeInfluence.corp.has(pillar.id)
                  );
                  const isMuted = Boolean(activeInfluence && !isRelated);
                  return (
                    <button
                      key={`${pillar.id}-${g.id}`}
                      type="button"
                      onClick={() => setSelection({ kind: 'cell', sector: 'bl', from: g.id, to: pillar.id })}
                      className={`xm3-cell ${hs === 1 ? 'xm4-indirect' : ''} ${isChosen ? 'xm3-chosen' : isRelated ? 'xm3-related' : isMuted ? 'xm3-muted' : ''}`}
                      aria-label={`${g.title} → ${pillar.title}`}
                    >
                      <span className={dotClass(shown, 'blue')} />
                    </button>
                  );
                })
              )}
            </div>

            {/* S: Strategic Pillars List */}
            <div className="xm3-bottomlist">
              {xData.org.map((pillar) => (
                <button
                  key={pillar.id}
                  type="button"
                  data-testid={`xm-node-corp-${pillar.id}`}
                  onClick={() => setSelection({ kind: 'node', type: 'corp', id: pillar.id })}
                  className={labelClass('corp', pillar.id, 'xm3-label')}
                >
                  <span className="xm3-name">{pillar.title}</span>
                </button>
              ))}
            </div>

            {/* SE: KPIs x Accountable Owners */}
            <div className="xm3-br-grid">
              {xData.owners.map((owner) =>
                xData.kpis.map((k) => {
                  const os = xm3OwnerImpact(kpiOwners, k.id, owner.id);
                  const shown = strongOnly && os < 2 ? 0 : os;
                  const isChosen =
                    selection.kind === 'cell' && selection.sector === 'br' && selection.from === k.id && selection.to === owner.id;
                  const isRelated = Boolean(
                    activeInfluence && activeInfluence.kpi.has(k.id) && activeInfluence.owner.has(owner.id)
                  );
                  const isMuted = Boolean(activeInfluence && !isRelated);
                  return (
                    <button
                      key={`${owner.id}-${k.id}`}
                      type="button"
                      onClick={() => setSelection({ kind: 'cell', sector: 'br', from: k.id, to: owner.id })}
                      onDoubleClick={() => canEditOwner && cycleKpiOwner(k.id, owner.id)}
                      aria-label={`${owner.name} → ${k.name}`}
                      className={`xm3-cell ${isChosen ? 'xm3-chosen' : isRelated ? 'xm3-related' : isMuted ? 'xm3-muted' : ''}`}
                    >
                      <span className={dotClass(shown, 'owner')} />
                    </button>
                  );
                })
              )}
            </div>

            {/* Far Right: Owners List */}
            <div className="xm3-ownerslist">
              {xData.owners.map((owner) => (
                <button
                  key={owner.id}
                  type="button"
                  onClick={() => setSelection({ kind: 'node', type: 'owner', id: owner.id })}
                  className={labelClass('owner', owner.id, 'xm3-label')}
                >
                  <span className="xm3-name">{owner.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Rich Selection Inspector with single-click strength controls */}
      <Card className="p-5 space-y-3" data-testid="xmatrix-inspector">
        {selection.kind === 'none' && (
          <div className="text-xs text-[var(--muted)]" data-testid="xmatrix-inspector-hint">
            <strong className="text-[var(--ink)]">{t('Interactive Inspector:', 'Interaktiv inspektör:')}</strong>{' '}
            {canPlan
              ? t(
                  'Select any goal, initiative, KPI, owner, or matrix cell to trace its chain and adjust strength with one click.',
                  'Välj ett mål, initiativ, KPI, ägare eller matrisruta för att spåra kedjan och ändra styrka med ett klick.'
                )
              : t(
                  'Select any goal, initiative, KPI, owner, or matrix cell to trace and inspect its chain (read-only).',
                  'Välj ett mål, initiativ, KPI, ägare eller matrisruta för att spåra och granska kedjan (läsläge).'
                )}
          </div>
        )}

        {selection.kind === 'node' && (() => {
          const isGoalNode = selection.type === 'corp' || selection.type === 'annual';
          const selectedKpi = selection.type === 'kpi' ? kpiById(domainSnapshot.kpis, selection.id) : undefined;
          const periodSummary = selectedKpi ? getKpiPeriodSummary(selectedKpi, reportingMonth) : null;
          return (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                  {selection.type === 'corp'
                    ? t('Strategic Goal', 'Strategiskt mål')
                    : selection.type === 'annual'
                      ? t('Annual Goal', 'Årsmål')
                      : selection.type === 'initiative'
                        ? t('Initiative', 'Initiativ')
                        : selection.type === 'kpi'
                          ? t('Unit KPI', 'Enhets-KPI')
                          : t('Accountable Owner', 'Ansvarig ägare')}
                </div>
                <div className="text-sm font-bold text-[var(--ink)]">
                  {isGoalNode
                    ? goalById(goals, selection.id)?.title
                    : selection.type === 'initiative'
                      ? initById(initiatives, selection.id)?.title
                      : selection.type === 'kpi'
                        ? selectedKpi?.name
                        : selection.id}
                </div>
                {isGoalNode && (() => {
                  const selGoal = goalById(chainGoals, selection.id) || goalById(goals, selection.id);
                  const selGoalKpi = selGoal?.kpi ? kpiById(domainSnapshot.kpis, selGoal.kpi) : undefined;
                  if (!selGoal) return null;
                  const isStratGoal = isStrategicOrMultiYearGoal(selGoal);
                  const goalPeriod = formatGoalPeriodLabel(selGoal);
                  const strictUnitConflict = Boolean(selGoalKpi && hasStrictUnitMismatch(selGoal.unit, selGoalKpi.unit));
                  const labelVariance = Boolean(selGoalKpi && hasUnitLabelVariance(selGoal.unit, selGoalKpi.unit));
                  const visibleSharingGoals = selGoalKpi
                    ? chainGoals.filter((other) => other.kpi === selGoalKpi.id)
                    : [];
                  const align = selGoalKpi
                    ? analyzeGoalKpiTargetAlignment({
                        goal: selGoal,
                        kpi: { ...selGoalKpi, year },
                        selectedMonthIndex: reportingMonth,
                        sharingGoals: visibleSharingGoals,
                        allGoals: chainGoals,
                      })
                    : null;
                  const isLegacySharedSeries = Boolean(
                    !hierarchyData && selGoalKpi && visibleSharingGoals.length > 1
                  );
                  const isHistoricalYear = Boolean(align?.yearMismatch);
                  return (
                    <div className="space-y-1 text-xs tabular-nums text-[var(--muted)]">
                      <div>
                        {isStratGoal
                          ? t(
                              `Strategic goal${goalPeriod ? ` (${goalPeriod})` : ''}`,
                              `Strategiskt mål${goalPeriod ? ` (${goalPeriod})` : ''}`
                            )
                          : selGoal.approval === 'Approved'
                            ? t(
                                `Approved year target${goalPeriod ? ` (${goalPeriod})` : ''}`,
                                `Godkänt årsmål${goalPeriod ? ` (${goalPeriod})` : ''}`
                              )
                            : t(
                                `Goal year target${goalPeriod ? ` (${goalPeriod})` : ''}`,
                                `Målvärde${goalPeriod ? ` (${goalPeriod})` : ''}`
                              )}:{' '}
                        <strong className="text-[var(--ink)]">
                          {selGoal.target ?? '—'} {selGoal.unit || selGoalKpi?.unit || ''}
                        </strong>
                        {selGoalKpi && align && !strictUnitConflict && !isLegacySharedSeries && !isHistoricalYear && (
                          <>
                            {' · '}
                            {t('KPI plan', 'KPI-plan')} ({activePeriodText}):{' '}
                            <strong className="text-[var(--ink)]">
                              {align.kpiSelectedMonthTarget ?? '—'} {selGoalKpi.unit}
                            </strong>
                            {' · '}
                            {t(
                              `KPI plan ${year} (year-end)`,
                              `KPI-plan ${year} (årsslut)`
                            )}: {align.kpiEndOfYearTarget ?? '—'} {selGoalKpi.unit}
                          </>
                        )}
                      </div>
                      {selGoalKpi && align && !strictUnitConflict && isLegacySharedSeries && (
                        <div
                          data-testid={`xmatrix-inspector-shared-kpi-series-${selGoal.id}`}
                          className="rounded border border-[var(--line)] bg-[var(--surface-2)] px-2 py-1 text-[11px] text-[var(--muted)]"
                        >
                          <span className="font-medium text-[var(--ink)]">
                            {t(
                              `Shared KPI series (not unit-specific · ${visibleSharingGoals.length} goals)`,
                              `Gemensam KPI-serie (ej enhetsspecifik · ${visibleSharingGoals.length} mål)`
                            )}
                          </span>
                          {' · '}
                          {t('Series plan', 'Gemensam serieplan')} ({activePeriodText}):{' '}
                          <strong className="text-[var(--ink)]">
                            {align.kpiSelectedMonthTarget ?? '—'} {selGoalKpi.unit}
                          </strong>
                          {' · '}
                          {t(`Series year-end (${year})`, `Gemensamt årsslut (${year})`)}:{' '}
                          {align.kpiEndOfYearTarget ?? '—'} {selGoalKpi.unit}
                        </div>
                      )}
                      {isHistoricalYear && (
                        <div
                          data-testid={`xmatrix-inspector-historical-year-${selGoal.id}`}
                          className="text-[11px] text-[var(--muted)]"
                        >
                          {t(
                            `Historical annual goal (${goalPeriod || 'previous year'}) — kept traceable and not evaluated as a ${year} annual goal.`,
                            `Historiskt årsmål (${goalPeriod || 'tidigare år'}) — behålls spårbart och bedöms inte som ${year}-årsmål.`
                          )}
                        </div>
                      )}
                      {strictUnitConflict && selGoalKpi && (
                        <div
                          data-testid={`xmatrix-inspector-unit-mismatch-${selGoal.id}`}
                          className="rounded border border-rose-600/35 bg-rose-600/10 px-2 py-1 text-[11px] font-medium text-rose-900 dark:text-rose-200"
                        >
                          {t(
                            `Unit mismatch — not compared: goal uses "${selGoal.unit}", linked KPI "${selGoalKpi.name}" uses "${selGoalKpi.unit}".`,
                            `Enhetskonflikt — jämförs ej: målet anges i "${selGoal.unit}", kopplad KPI "${selGoalKpi.name}" mäts i "${selGoalKpi.unit}".`
                          )}
                        </div>
                      )}
                      {labelVariance && selGoalKpi && (
                        <div className="text-[11px] text-amber-800 dark:text-amber-300">
                          {t(
                            `Unit label differs: goal "${selGoal.unit}" vs KPI "${selGoalKpi.unit}".`,
                            `Enhetsetikett skiljer sig: mål "${selGoal.unit}" mot KPI "${selGoalKpi.unit}".`
                          )}
                        </div>
                      )}
                      {selGoalKpi && visibleSharingGoals.length > 1 && !strictUnitConflict && !isLegacySharedSeries && (
                        <div className="text-[11px] text-amber-800 dark:text-amber-300">
                          {t(
                            `Shared KPI (${visibleSharingGoals.length} goals) — historical actuals are shared, not split per unit.`,
                            `Delad KPI (${visibleSharingGoals.length} mål) — historiska utfall är gemensamma, inte uppdelade per enhet.`
                          )}
                        </div>
                      )}
                      {isStratGoal && align && align.linkedAnnualGoals.length > 0 && (
                        <div className="text-[11px] text-[var(--ink)]">
                          {t(`Linked ${year} annual goal`, `Kopplat årsmål ${year}`)}:{' '}
                          {align.linkedAnnualGoals
                            .map((ag) => `${ag.title} (${ag.target} ${ag.unit || selGoalKpi?.unit || ''})`)
                            .join(' · ')}
                        </div>
                      )}
                      {!strictUnitConflict && !isLegacySharedSeries && !isHistoricalYear && align?.needsReview && (
                        <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                          {align.unitMismatch
                            ? t(
                                `Unit mismatch: approved goal uses ${align.approvedGoalUnit}, KPI plan uses ${align.kpiUnit}.`,
                                `Enhetsavvikelse: godkänt mål använder ${align.approvedGoalUnit}, KPI-plan använder ${align.kpiUnit}.`
                              )
                            : t(
                                `KPI plan differs from approved year target (${align.approvedGoalTarget} ${align.approvedGoalUnit} vs KPI plan year-end ${align.kpiEndOfYearTarget ?? '—'} ${align.kpiUnit}).`,
                                `KPI-plan avviker från godkänt årsmål (${align.approvedGoalTarget} ${align.approvedGoalUnit} mot KPI-plan årsslut ${align.kpiEndOfYearTarget ?? '—'} ${align.kpiUnit}).`
                              )}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {periodSummary && selectedKpi && (() => {
                  const linkedGoals = chainGoals.filter((other) => other.kpi === selectedKpi.id);
                  const targetCtx = resolveSeriesAnnualTargetContext(linkedGoals, selectedKpi.unit, year, chainGoals);
                  const align =
                    targetCtx.mode === 'single'
                      ? analyzeGoalKpiTargetAlignment({
                          goal: targetCtx.goal,
                          kpi: { ...selectedKpi, year },
                          selectedMonthIndex: reportingMonth,
                          sharingGoals: linkedGoals,
                          allGoals: chainGoals,
                        })
                      : null;
                  return (
                    <div className="space-y-1 text-xs tabular-nums text-[var(--muted)]">
                      <div>
                        {activePeriodText}:{' '}
                        <strong className="text-[var(--ink)]">
                          {periodSummary.selectedActual ?? '—'} {selectedKpi.unit}
                        </strong>{' '}
                        / {t('Period target', 'Periodmål')} {periodSummary.selectedTarget ?? '—'} {selectedKpi.unit} ·{' '}
                        {t(
                          `KPI plan ${year} (year-end)`,
                          `KPI-plan ${year} (årsslut)`
                        )}: {periodSummary.annualTarget ?? '—'} {selectedKpi.unit}
                      </div>
                      {targetCtx.mode === 'none' && targetCtx.strategicGoals.length > 0 && linkedGoals.length <= 1 && (
                        <div data-testid={`xmatrix-inspector-strategic-${selectedKpi.id}`} className="space-y-0.5">
                          {targetCtx.strategicGoals.map((sg) => {
                            const sgPeriod = formatGoalPeriodLabel(sg);
                            return (
                              <div key={sg.id}>
                                {t(
                                  `Strategic goal${sgPeriod ? ` (${sgPeriod})` : ''}`,
                                  `Strategiskt mål${sgPeriod ? ` (${sgPeriod})` : ''}`
                                )}:{' '}
                                <strong className="text-[var(--ink)]">
                                  {sg.target ?? '—'} {sg.unit || selectedKpi.unit}
                                </strong>
                              </div>
                            );
                          })}
                          {targetCtx.linkedAnnualGoals.length > 0 && (
                            <div>
                              {t(`Linked ${year} annual goal`, `Kopplat årsmål ${year}`)}:{' '}
                              <strong className="text-[var(--ink)]">
                                {targetCtx.linkedAnnualGoals
                                  .map((ag) => `${ag.title} (${ag.target} ${ag.unit || selectedKpi.unit})`)
                                  .join(' · ')}
                              </strong>
                            </div>
                          )}
                        </div>
                      )}
                      {targetCtx.mode === 'single' && linkedGoals.length <= 1 && (
                        <div>
                          {t('Approved year target', 'Godkänt årsmål')}:{' '}
                          <strong className="text-[var(--ink)]">
                            {targetCtx.goal.target ?? '—'} {targetCtx.goal.unit || selectedKpi.unit}
                          </strong>
                        </div>
                      )}
                      {targetCtx.mode === 'conflict' && (
                        <div
                          data-testid={`xmatrix-inspector-shared-conflict-${selectedKpi.id}`}
                          className="rounded border border-amber-600/35 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-950 dark:text-amber-200 space-y-0.5"
                        >
                          <div className="font-semibold">
                            {t(
                              'Shared KPI with different approved year targets (shown per goal):',
                              'Delad KPI med olika godkända årsmål (visas per mål):'
                            )}
                          </div>
                          {targetCtx.approvedGoals.map((ag) => (
                            <div key={ag.id}>
                              {ag.title}: <strong>{ag.target} {ag.unit || selectedKpi.unit}</strong>
                            </div>
                          ))}
                        </div>
                      )}
                      {linkedGoals.length > 1 && (
                        <div
                          data-testid={`xmatrix-inspector-shared-kpi-${selectedKpi.id}`}
                          className="rounded border border-amber-600/35 bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-950 dark:text-amber-200 space-y-1"
                        >
                          <div className="font-semibold">
                            {t(
                              `Shared KPI series (${linkedGoals.length} linked goals) — historical actuals are shared, not split per unit:`,
                              `Delad KPI-serie (${linkedGoals.length} kopplade mål) — historiska utfall är gemensamma, inte uppdelade per enhet:`
                            )}
                          </div>
                          {linkedGoals.map((lg) => {
                            const lgPeriod = formatGoalPeriodLabel(lg);
                            const lgStrat = isStrategicOrMultiYearGoal(lg);
                            const lgMismatch = hasStrictUnitMismatch(lg.unit, selectedKpi.unit);
                            return (
                              <div key={lg.id} className="flex flex-wrap items-center gap-x-1.5">
                                <span>{lg.title}</span>
                                <span className="opacity-75">
                                  ({lgStrat ? t('Strategic', 'Strategiskt') : t('Annual', 'Årsmål')}
                                  {lgPeriod ? ` ${lgPeriod}` : ''})
                                </span>
                                <strong>
                                  {lg.target ?? '—'} {lg.unit || selectedKpi.unit}
                                </strong>
                                {lgMismatch && (
                                  <span className="font-semibold text-rose-800 dark:text-rose-300">
                                    · {t('Unit mismatch — not compared', 'Enhetskonflikt — jämförs ej')}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {align?.needsReview && !align.unitMismatch && (
                        <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                          {t(
                            'KPI plan differs from approved year target — review future periods in the editor.',
                            'KPI-plan avviker från godkänt årsmål — granska framtida perioder i panelen.'
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {activeInfluence && (
                  <div className="text-xs text-[var(--muted)]">
                    {t('Trace:', 'Kedja:')} {activeInfluence.corp.size} {t('strategic', 'strategiska')} · {activeInfluence.annual.size} {t('annual', 'årsmål')} · {activeInfluence.initiative.size} {t('initiatives', 'initiativ')} · {activeInfluence.kpi.size} KPI · {activeInfluence.owner.size} {t('owners', 'ägare')}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {canPlan && isGoalNode && (
                  canEditGoal(selection.id) ? (
                    <>
                      <button
                        type="button"
                        data-testid="inspector-edit-goal-btn"
                        onClick={() => openEditor({ step: 2, tab: 'editor', goalId: selection.id })}
                        className="min-h-[40px] rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 cursor-pointer"
                      >
                        {t('Edit in Panel', 'Redigera i panel')}
                      </button>
                      <button
                        type="button"
                        data-testid="inspector-catchball-btn"
                        onClick={() => openEditor({ step: 5, tab: 'catchball', goalId: selection.id })}
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                      >
                        <MessageSquareMore className="w-3.5 h-3.5" />
                        <span>Catchball</span>
                      </button>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 min-h-[36px] text-xs font-medium text-[var(--muted)]">
                      <Lock className="w-3.5 h-3.5" />
                      {t('Parent goal (read-only)', 'Överordnat mål (skrivskyddat)')}
                    </span>
                  )
                )}
                {!canPlan && !isBasic && (isGoalNode || selection.type === 'kpi' || selection.type === 'initiative') && (
                  <>
                    <button
                      type="button"
                      data-testid="inspector-inspect-panel-btn"
                      onClick={() =>
                        openEditor({
                          step: selection.type === 'kpi' ? 4 : selection.type === 'initiative' ? 3 : 2,
                          tab: 'editor',
                          goalId: isGoalNode ? selection.id : undefined,
                          seriesId: selection.type === 'kpi' ? selection.id : undefined,
                          initiativeId: selection.type === 'initiative' ? selection.id : undefined,
                        })
                      }
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{t('Inspect in Panel', 'Granska i panel')}</span>
                    </button>
                    {isGoalNode && (
                      <button
                        type="button"
                        data-testid="inspector-catchball-btn"
                        onClick={() => openEditor({ step: 5, tab: 'catchball', goalId: selection.id })}
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                      >
                        <MessageSquareMore className="w-3.5 h-3.5" />
                        <span>Catchball</span>
                      </button>
                    )}
                  </>
                )}
                {selection.type === 'kpi' && (
                  <button
                    type="button"
                    onClick={() => navigate('goalskpis')}
                    className="min-h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                  >
                    {t('Log KPI Result', 'Rapportera utfall')}
                  </button>
                )}
                {selection.type === 'initiative' && (
                  <button
                    type="button"
                    onClick={() => navigate('projects')}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span>{t('Open A3 / PDCA', 'Öppna A3 / PDCA')}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {selection.kind === 'cell' && (() => {
          const isOwnerSector = selection.sector === 'br';
          const isHierarchySector = selection.sector === 'bl';
          const currentOwnerStrength = isOwnerSector ? xm3OwnerImpact(kpiOwners, selection.from, selection.to) : 0;
          const currentRelStrength = !isOwnerSector && !isHierarchySector ? xm3Impact(relations, selection.from, selection.to) : 0;
          const existingOwnerLink = isOwnerSector
            ? kpiOwners.find((x) => x.kpi === selection.from && x.owner === selection.to)
            : undefined;
          const existingRelLink = !isOwnerSector && !isHierarchySector
            ? relations.find((r) => r.from === selection.from && r.to === selection.to)
            : undefined;

          return (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <div className="text-xs font-semibold text-teal-700 dark:text-teal-400 break-words">
                  <span>{resolveEntityTitle(selection.from)}</span>
                  <span className="mx-1.5 text-[var(--muted)]">→</span>
                  <span>{resolveEntityTitle(selection.to)}</span>
                </div>
                {isHierarchySector ? (
                  <div className="text-xs text-[var(--ink)]">
                    {t('Hierarchy / strategic link', 'Hierarki / strategisk koppling')} (
                    {xm4HierarchyStrength(goals, selection.from, selection.to) === 2
                      ? t('Direct parent or aligned strategy', 'Direkt överordnat / strategiskt mål')
                      : xm4HierarchyStrength(goals, selection.from, selection.to) === 1
                        ? t('Ancestor context', 'Övergripande mål')
                        : t('No link', 'Ingen koppling')}
                    ).
                  </div>
                ) : isOwnerSector ? (
                  <div className="text-xs text-[var(--ink)]">
                    {t('Accountability:', 'Ansvar:')}{' '}
                    <strong>
                      {currentOwnerStrength === 2
                        ? t('Primary Owner ●', 'Primär ägare ●')
                        : currentOwnerStrength === 1
                          ? t('Support ◐', 'Stöd ◐')
                          : t('Unassigned', 'Ej tilldelad')}
                    </strong>
                    {existingOwnerLink?.note && <span className="text-[var(--muted)]"> — {existingOwnerLink.note}</span>}
                  </div>
                ) : (
                  <div className="text-xs text-[var(--ink)]">
                    {t('Strength:', 'Styrka:')}{' '}
                    <strong>
                      {currentRelStrength === 2
                        ? t('Strong ●', 'Stark ●')
                        : currentRelStrength === 1
                          ? t('Medium ◐', 'Medel ◐')
                          : currentRelStrength === 0.5
                            ? t('Weak ○', 'Svag ○')
                            : t('None', 'Ingen')}
                    </strong>
                    {existingRelLink?.note && <span className="text-[var(--muted)]"> — {existingRelLink.note}</span>}
                  </div>
                )}
              </div>

              {!isHierarchySector && (
                <div className="flex flex-wrap items-center gap-2">
                  {isOwnerSector ? (
                    canEditOwner && (
                      <>
                        <div className="inline-flex rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] p-0.5">
                          {(
                            [
                              { value: 0, label: t('None', 'Ingen') },
                              { value: 1, label: t('Support ◐', 'Stöd ◐') },
                              { value: 2, label: t('Primary ●', 'Primär ●') },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => void setKpiOwnerStrength(selection.from, selection.to, opt.value)}
                              className={`min-h-[36px] rounded-md px-2.5 text-xs font-semibold cursor-pointer ${
                                currentOwnerStrength === opt.value
                                  ? 'bg-teal-700 text-white dark:bg-teal-600'
                                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => void editKpiOwnerNote(selection.from, selection.to)}
                          className="min-h-[36px] rounded-lg border border-[var(--border-strong)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                        >
                          {t('Note', 'Anteckning')}
                        </button>
                      </>
                    )
                  ) : (
                    canEditCell(selection.from, selection.to) && (
                      <>
                        <div className="inline-flex rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] p-0.5">
                          {(
                            [
                              { value: 0, label: t('None', 'Ingen') },
                              { value: 0.5, label: t('Weak ○', 'Svag ○') },
                              { value: 1, label: t('Medium ◐', 'Medel ◐') },
                              { value: 2, label: t('Strong ●', 'Stark ●') },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              data-testid={`inspector-strength-${opt.value}`}
                              onClick={() => void setMatrixRelationStrength(selection.from, selection.to, opt.value)}
                              className={`min-h-[36px] rounded-md px-2.5 text-xs font-semibold cursor-pointer ${
                                currentRelStrength === opt.value
                                  ? 'bg-teal-700 text-white dark:bg-teal-600'
                                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => void editMatrixNote(selection.from, selection.to)}
                          className="min-h-[36px] rounded-lg border border-[var(--border-strong)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                        >
                          {t('Rationale', 'Motivering')}
                        </button>
                      </>
                    )
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </Card>

      {/* Readable Chain View (always visible on mobile in 'both' mode, toggleable on desktop) */}
      {viewMode !== 'matrix' && (
        <Card
          className={`p-5 space-y-3 ${viewMode === 'both' ? 'md:hidden lg:block' : 'block'}`}
          data-testid="xmatrix-chain-view"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[var(--ink)]">
                {t('Readable Goal-to-KPI Chains', 'Läsbar målkedja (Strategi → KPI)')}
              </h2>
              <p className="text-[11px] text-[var(--muted)]">
                {t(
                  'Accessible list view showing every visible goal, linked initiatives, unit KPI results, and status.',
                  'Lättläst listvy med synliga mål, kopplade initiativ, enhetsbundna KPI-utfall och status.'
                )}
              </p>
            </div>
          </div>

          {chainGoals.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">
              {t('No visible goals in this scope.', 'Inga synliga mål i denna omfattning.')}
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {chainGoals.map((g) => {
                const directInits = initiatives.filter(
                  (i) => i.goal === g.id || relations.some((r) => r.from === g.id && r.to === i.id && r.strength > 0)
                );
                // Collect descendant goal IDs so upstream goals clearly show contributing initiatives underneath
                const descendantGoalIds = new Set<string>();
                const queue = [g.id];
                while (queue.length > 0) {
                  const curr = queue.shift()!;
                  for (const child of chainGoals) {
                    if ((child.parent === curr || child.alignedStrategyGoalId === curr) && !descendantGoalIds.has(child.id) && child.id !== g.id) {
                      descendantGoalIds.add(child.id);
                      queue.push(child.id);
                    }
                  }
                }
                const childInits = initiatives.filter(
                  (i) =>
                    !directInits.some((di) => di.id === i.id) &&
                    (descendantGoalIds.has(i.goal) ||
                      relations.some((r) => descendantGoalIds.has(r.from) && r.to === i.id && r.strength > 0))
                );
                const parentGoal = g.parent ? goalById(chainGoals, g.parent) : undefined;
                const kpi = g.kpi ? kpiById(domainSnapshot.kpis, g.kpi) : undefined;
                const strictUnitConflict = Boolean(kpi && hasStrictUnitMismatch(g.unit, kpi.unit));
                const kpiSum = kpi && !strictUnitConflict ? getKpiPeriodSummary(kpi, reportingMonth) : null;
                const kpiStatus = kpiSum?.selectedStatus.label;

                const isStratRow = isStrategicOrMultiYearGoal(g);
                const gPeriod = formatGoalPeriodLabel(g);
                const sharingGoals = kpi ? chainGoals.filter((other) => other.kpi === kpi.id) : [];
                const isLegacySharedSeries = Boolean(!hierarchyData && kpi && sharingGoals.length > 1);
                const align =
                  kpi && kpiSum
                    ? analyzeGoalKpiTargetAlignment({
                        goal: g,
                        kpi: { ...kpi, year },
                        selectedMonthIndex: reportingMonth,
                        sharingGoals,
                        allGoals: chainGoals,
                      })
                    : null;
                const isHistoricalYear = Boolean(align?.yearMismatch);

                const isParentContext = directGoalIdSet !== null && !directGoalIdSet.has(g.id);
                const isEditableGoal = canEditGoal(g.id);

                const nextAction = isParentContext
                  ? t('Supports your unit goal (read-only)', 'Stödjer din enhets mål (skrivskyddat)')
                  : strictUnitConflict
                    ? t('Resolve KPI unit mismatch (owner decision)', 'Lös enhetskonflikt i KPI-koppling (ägarbeslut)')
                    : isHistoricalYear
                      ? t(
                          `Historical ${gPeriod} goal (traceable — not evaluated against ${year} plan)`,
                          `Historiskt ${gPeriod}-mål (spårbart — bedöms ej mot ${year}-plan)`
                        )
                      : isLegacySharedSeries
                        ? t(
                            'Shared non-unit-specific KPI — keep traceable until unit split decision',
                            'Gemensam KPI-serie (ej enhetsspecifik) — inväntar ägarbeslut om uppdelning'
                          )
                        : isStratRow
                          ? t('Track via linked annual goals', 'Följ upp via kopplade årsmål')
                          : g.pendingRevision?.status === 'Pending'
                            ? t(`Review pending change (Rev ${g.pendingRevision.revision})`, `Granska begärd ändring (rev ${g.pendingRevision.revision})`)
                            : kpiStatus === 'Off track'
                              ? t('Analyze deviation in A3 / PDCA', 'Analysera avvikelsen i A3 / PDCA')
                              : kpiStatus === 'At risk'
                                ? t('Follow up risk & actions', 'Följ upp risk och åtgärder')
                                : directInits.length === 0 && childInits.length === 0
                                  ? t('Link an initiative', 'Koppla ett förbättringsinitiativ')
                                  : !kpi
                                    ? t('Link a unit KPI', 'Koppla enhetsbunden KPI')
                                    : t('Monitor monthly outcome', 'Följ upp månadsutfall');

                return (
                  <div key={g.id} data-testid={`xmatrix-chain-row-${g.id}`} className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0">
                    <div className="space-y-1.5 min-w-0">
                      {parentGoal && (
                        <div className="text-[11px] text-[var(--muted)] truncate">
                          ↳ {t('Supports', 'Stödjer')}: <span className="font-medium text-[var(--ink)]">{parentGoal.title}</span>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-xs font-bold text-[var(--ink)] break-words">{g.title}</span>
                        <StatusBadge label={tStatus(g.approval)} />
                        {g.pendingRevision?.status === 'Pending' && (
                          <span className="rounded-md border border-amber-600/35 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                            {t(`Pending rev ${g.pendingRevision.revision}: ${g.pendingRevision.changes.target ?? '—'} ${g.pendingRevision.changes.unit || g.unit || ''}`, `Utkast rev ${g.pendingRevision.revision}: ${g.pendingRevision.changes.target ?? '—'} ${g.pendingRevision.changes.unit || g.unit || ''}`)}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--muted)] break-words">
                        <strong className="text-[var(--ink)]">
                          {isStratRow
                            ? t(`Strategic${gPeriod ? ` (${gPeriod})` : ''}`, `Strategiskt${gPeriod ? ` (${gPeriod})` : ''}`)
                            : t(`Annual goal${gPeriod ? ` (${gPeriod})` : ''}`, `Årsmål${gPeriod ? ` (${gPeriod})` : ''}`)}
                        </strong>
                        {' · '}
                        {t('Responsible', 'Ansvarig')}: <span className="text-[var(--ink)]">{g.owner || '—'}</span>
                        {!hierarchyData && g.level ? (
                          <>
                            {' · '}
                            <span>{tScope(g.level)}</span>
                          </>
                        ) : null}
                      </div>
                      <div className="text-[11px] text-[var(--muted)] break-words">
                        {t('Initiatives', 'Initiativ')}:{' '}
                        {directInits.length > 0 ? (
                          <span className="text-[var(--ink)]">{directInits.map((i) => i.title).join(', ')}</span>
                        ) : childInits.length > 0 ? (
                          <span className="text-teal-800 dark:text-teal-300">
                            {t('Contributing via child goals', 'Bidrag från underordnade mål')}: {childInits.map((i) => i.title).join(', ')}
                          </span>
                        ) : (
                          <span>{t('None linked yet', 'Inga kopplade ännu')}</span>
                        )}
                      </div>
                      <div className="text-[11px] tabular-nums text-[var(--ink)] break-words space-y-1">
                        <div>
                          <span className="text-[var(--muted)]">
                            {isStratRow
                              ? t(
                                  `Strategic goal${gPeriod ? ` (${gPeriod})` : ''}`,
                                  `Strategiskt mål${gPeriod ? ` (${gPeriod})` : ''}`
                                )
                              : g.approval === 'Approved'
                                ? t(
                                    isHistoricalYear ? `Approved annual goal (${gPeriod})` : 'Approved year target',
                                    isHistoricalYear ? `Godkänt årsmål (${gPeriod})` : 'Godkänt årsmål'
                                  )
                                : t(
                                    isHistoricalYear ? `Annual goal (${gPeriod})` : 'Year target',
                                    isHistoricalYear ? `Årsmål (${gPeriod})` : 'Årsmål'
                                  )}:{' '}
                          </span>
                          <strong data-testid={`xmatrix-goal-annual-target-${g.id}`}>
                            {g.target ?? '—'} {g.unit || kpi?.unit || ''}
                          </strong>
                          {g.revision ? (
                            <span className="text-[var(--muted)]"> · Rev {g.revision}</span>
                          ) : null}
                        </div>
                        {kpi && strictUnitConflict ? (
                          <div
                            data-testid={`xmatrix-unit-mismatch-${g.id}`}
                            className="inline-flex flex-wrap items-center gap-1.5 rounded-md border border-rose-600/35 bg-rose-600/10 px-2 py-1 text-[10px] font-medium text-rose-900 dark:text-rose-200"
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>
                              {t(
                                `Unit mismatch — not compared: goal uses "${g.unit}", linked KPI "${kpi.name}" uses "${kpi.unit}".`,
                                `Enhetskonflikt — jämförs ej: målet anges i "${g.unit}", kopplad KPI "${kpi.name}" mäts i "${kpi.unit}".`
                              )}
                            </span>
                          </div>
                        ) : kpi && kpiSum && align ? (
                          <>
                            {isLegacySharedSeries ? (
                              <div data-testid={`xmatrix-shared-kpi-series-${g.id}`}>
                                <span className="font-semibold text-amber-900 dark:text-amber-200">
                                  {t('Shared KPI series (not unit-specific)', 'Gemensam KPI-serie (ej enhetsspecifik)')}:
                                </span>{' '}
                                <strong>{kpi.name.split(' · ')[0]}</strong> ·{' '}
                                {t('Shared actual', 'Gemensamt utfall')} ({activePeriodText}):{' '}
                                <span className="font-mono font-bold text-[var(--ink)]">
                                  {kpiSum.selectedActual ?? '—'} {kpi.unit}
                                </span>{' '}
                                ·{' '}
                                <span className="text-[var(--muted)]">
                                  {t('Shared series plan', 'Gemensam serieplan')}: {kpiSum.annualTarget ?? '—'} {kpi.unit}
                                </span>
                              </div>
                            ) : isHistoricalYear ? (
                              <div className="text-[var(--muted)]" data-testid={`xmatrix-historical-kpi-ref-${g.id}`}>
                                {t('Linked KPI series', 'Kopplad KPI-serie')}:{' '}
                                <strong className="text-[var(--ink)]">{kpi.name.split(' · ')[0]}</strong> ·{' '}
                                {t('Latest recorded', 'Senaste registrerade')} ({activePeriodText}):{' '}
                                <span className="font-mono text-[var(--ink)]">
                                  {kpiSum.selectedActual ?? '—'} {kpi.unit}
                                </span>
                              </div>
                            ) : isStratRow ? (
                              <div>
                                <span className="text-[var(--muted)]">
                                  {t('Linked KPI series', 'Kopplad KPI-serie')}:
                                </span>{' '}
                                <strong>{kpi.name.split(' · ')[0]}</strong> ({activePeriodText}):{' '}
                                <span className="font-mono font-bold text-[var(--ink)]">
                                  {kpiSum.selectedActual ?? '—'} {kpi.unit}
                                </span>{' '}
                                / {kpiSum.selectedTarget ?? '—'} {kpi.unit} ·{' '}
                                <span className="text-[var(--muted)]">
                                  {t(`Series plan ${year} (year-end)`, `Serieplan ${year} (årsslut)`)}:{' '}
                                  {kpiSum.annualTarget ?? '—'} {kpi.unit}
                                </span>
                              </div>
                            ) : (
                              <div>
                                <strong>{kpi.name.split(' · ')[0]}</strong> ({activePeriodText}):{' '}
                                <span
                                  className={`font-mono font-bold ${
                                    kpiStatus === 'On track'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : kpiStatus === 'At risk'
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : kpiStatus === 'Off track'
                                          ? 'text-rose-700 dark:text-rose-400'
                                          : ''
                                  }`}
                                >
                                  {kpiSum.selectedActual ?? '—'} {kpi.unit}
                                </span>{' '}
                                / {kpiSum.selectedTarget ?? '—'} {kpi.unit} ·{' '}
                                <span className="text-[var(--muted)]">
                                  {t(
                                    `KPI plan ${year} (year-end)`,
                                    `KPI-plan ${year} (årsslut)`
                                  )}: {kpiSum.annualTarget ?? '—'} {kpi.unit}
                                </span>
                              </div>
                            )}
                            {sharingGoals.length > 1 && (
                              <div
                                data-testid={`xmatrix-shared-kpi-note-${g.id}`}
                                className="text-[10px] text-amber-800 dark:text-amber-300 font-medium"
                              >
                                {t(
                                  `Shared KPI (${sharingGoals.length} goals) — plan and actuals are shared (not unit-specific), not this goal's own plan or deviation.`,
                                  `Delad KPI (${sharingGoals.length} mål) — plan och utfall är gemensamma (ej enhetsspecifika), inte målets egen plan eller avvikelse.`
                                )}
                              </div>
                            )}
                            {isHistoricalYear && (
                              <div
                                data-testid={`xmatrix-historical-year-note-${g.id}`}
                                className="text-[10px] text-[var(--muted)] font-medium"
                              >
                                {t(
                                  `Historical annual goal (${gPeriod}) — kept traceable and not evaluated as a ${year} annual goal.`,
                                  `Historiskt årsmål (${gPeriod}) — behålls spårbart och bedöms inte som ${year}-årsmål.`
                                )}
                              </div>
                            )}
                            {align.horizonMismatch && align.linkedAnnualGoals.length > 0 && (
                              <div className="text-[10px] text-[var(--muted)]">
                                {t(`Linked ${year} annual goal`, `Kopplat årsmål ${year}`)}:{' '}
                                {align.linkedAnnualGoals
                                  .map((ag) => `${ag.title} (${ag.target} ${ag.unit || kpi.unit})`)
                                  .join(' · ')}
                              </div>
                            )}
                            {!align.horizonMismatch && !align.yearMismatch && !isLegacySharedSeries && align.aligned && align.isSteppedPlan && (
                              <div
                                data-testid={`xmatrix-kpi-plan-aligned-${g.id}`}
                                className="text-[10px] text-emerald-800 dark:text-emerald-300 font-medium"
                              >
                                {t(
                                  `Stepped plan reaches ${align.approvedGoalTarget} ${align.approvedGoalUnit} in Dec`,
                                  `Stegvis plan når ${align.approvedGoalTarget} ${align.approvedGoalUnit} i dec`
                                )}
                              </div>
                            )}
                            {align.needsReview && !isLegacySharedSeries && (
                              <div
                                data-testid={`xmatrix-kpi-plan-mismatch-${g.id}`}
                                className="inline-flex flex-wrap items-center gap-1.5 rounded-md border border-amber-600/35 bg-amber-500/10 px-2 py-1 text-[10px] font-medium text-amber-950 dark:text-amber-200"
                              >
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>
                                  {align.unitMismatch
                                    ? t(
                                        `KPI plan unit mismatch (${align.approvedGoalUnit} vs ${align.kpiUnit})`,
                                        `Enhetsavvikelse i KPI-plan (${align.approvedGoalUnit} mot ${align.kpiUnit})`
                                      )
                                    : t(
                                        `KPI plan differs from approved year target (${align.approvedGoalTarget} ${align.approvedGoalUnit} vs KPI plan ${align.kpiEndOfYearTarget ?? '—'} ${align.kpiUnit})`,
                                        `KPI-plan avviker från godkänt årsmål (${align.approvedGoalTarget} ${align.approvedGoalUnit} mot KPI-plan ${align.kpiEndOfYearTarget ?? '—'} ${align.kpiUnit})`
                                      )}
                                  {align.isSharedSeries
                                    ? ` · ${t(`shared by ${align.sharedGoalCount} goals`, `delas av ${align.sharedGoalCount} mål`)}`
                                    : ''}
                                </span>
                                {canPlan && isEditableGoal && (
                                  <button
                                    type="button"
                                    data-testid={`xmatrix-review-kpi-plan-btn-${g.id}`}
                                    onClick={() => openEditor({ step: 4, tab: 'editor', goalId: g.id, seriesId: kpi.id })}
                                    className="underline font-semibold text-amber-950 dark:text-amber-100 cursor-pointer"
                                  >
                                    {t('Review KPI plan', 'Granska KPI-plan')}
                                  </button>
                                )}
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400">
                            {t('Missing unit-bound KPI', 'Saknar kopplad enhets-KPI')}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-teal-800 dark:text-teal-300 font-medium">
                        {t('Next action', 'Nästa steg')}: {nextAction}
                      </div>
                    </div>

                    {canPlan ? (
                      isEditableGoal ? (
                        <div className="flex flex-wrap gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditor({ step: 2, tab: 'editor', goalId: g.id })}
                            className="min-h-[40px] sm:min-h-[34px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                          >
                            {t('Edit', 'Redigera')}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditor({ step: 5, tab: 'catchball', goalId: g.id })}
                            className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                          >
                            <MessageSquareMore className="w-3.5 h-3.5" />
                            <span>Catchball</span>
                          </button>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--muted)] shrink-0">
                          <Lock className="w-3 h-3" />
                          {t('Parent goal (read-only)', 'Överordnat mål (skrivskyddat)')}
                        </span>
                      )
                    ) : !isBasic ? (
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <button
                          type="button"
                          data-testid={`chain-inspect-goal-btn-${g.id}`}
                          onClick={() => openEditor({ step: strictUnitConflict ? 4 : 2, tab: 'editor', goalId: g.id })}
                          className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{t('Inspect', 'Granska')}</span>
                        </button>
                        <button
                          type="button"
                          data-testid={`chain-catchball-goal-btn-${g.id}`}
                          onClick={() => openEditor({ step: 5, tab: 'catchball', goalId: g.id })}
                          className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                        >
                          <MessageSquareMore className="w-3.5 h-3.5" />
                          <span>Catchball</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* Optional Relationship Tables */}
      {showTables && (
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border)]">
            <h3 className="text-sm font-bold text-[var(--ink)]">
              {t('Active Matrix Relationships', 'Aktiva matrisrelationer')} ({relations.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-subtle)] text-[var(--muted)] border-b border-[var(--border)]">
                <tr>
                  <th className="px-4 py-2 font-semibold">{t('From', 'Från')}</th>
                  <th className="px-4 py-2 font-semibold">{t('To', 'Till')}</th>
                  <th className="px-4 py-2 font-semibold">{t('Strength', 'Styrka')}</th>
                  <th className="px-4 py-2 font-semibold">{t('Rationale', 'Motivering')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {relations.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2 font-medium">{resolveEntityTitle(r.from)}</td>
                    <td className="px-4 py-2 font-medium">{resolveEntityTitle(r.to)}</td>
                    <td className="px-4 py-2">
                      <StatusBadge label={r.strength === 2 ? 'Strong' : r.strength === 1 ? 'Medium' : 'Weak'} />
                    </td>
                    <td className="px-4 py-2 text-[var(--muted)]">{r.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Local-only Audit Logs: KPI Corrections & Notification Intents */}
      {isLocalExampleWorkspace && (kpiCorrectionHistory.length > 0 || localNotificationIntents.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 no-print" data-testid="xmatrix-local-logs">
          {kpiCorrectionHistory.length > 0 && (
            <Card className="p-4 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)] flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{t('KPI Correction History (local)', 'KPI-ändringshistorik (lokal)')} ({kpiCorrectionHistory.length})</span>
              </h3>
              <ul className="space-y-1.5 text-[11px]">
                {kpiCorrectionHistory.slice(0, 5).map((entry) => (
                  <li key={entry.id} className="tabular-nums text-[var(--ink)]">
                    <span className="font-semibold">{resolveEntityTitle(entry.seriesId)}</span> ·{' '}
                    {formatPeriodLabel(entry.year, entry.monthIndex, lang, true)}:{' '}
                    {entry.previousActual ?? '—'} → <strong>{entry.newActual ?? '—'}</strong>{' '}
                    <span className="text-[var(--muted)]">({entry.changedByName})</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {localNotificationIntents.length > 0 && (
            <Card className="p-4 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{t('Notification Intents (local only, nothing sent)', 'Notifieringar (endast lokalt, inget skickas)')} ({localNotificationIntents.length})</span>
              </h3>
              <ul className="space-y-1.5 text-[11px]">
                {localNotificationIntents.slice(0, 5).map((n) => (
                  <li key={n.id} className="text-[var(--ink)]">
                    <strong>{n.recipient}:</strong> {n.summary}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <XMatrixEditorPanel
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        initialStep={editorConfig.step}
        initialTab={editorConfig.tab}
        initialGoalId={editorConfig.goalId}
        initialSeriesId={editorConfig.seriesId}
        initialInitiativeId={editorConfig.initiativeId}
        activeChecks={completenessChecks}
        returnFocusRef={addButtonRef}
      />
    </div>
  );
};
