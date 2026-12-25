import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  GitBranch,
  Lock,
  MessageSquareMore,
  Plus,
  ShieldAlert,
  Target,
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
  cbCanAct,
  computeKpiStatus,
  goalById,
  goalPlanCheck,
  initiativeLinkedToGoal,
  isoShort,
  kpiById,
  managementSummary,
  pdcaExceptionQueue,
  roleCan,
  roleVisibleGoals,
  visibleInitiative,
  visibleToRole,
  xm4OrgParent,
  xm4ScopeIncludes,
} from '../../domain/syncEngine';
import { Card, SectionHeader, StatusBadge } from '../ui/Badge';
import { ScopeBar } from '../ui/ScopeBar';
import { BlockerBox } from '../ui/BlockerPanel';

import {
  evaluateGoalKpiComparison,
  formatGoalPeriodLabel,
  formatMonthName,
  isGoalActiveInYear,
  isInitiativeActiveInYear,
  resolveKpiSeriesYearContext,
} from '../../domain/reportingPeriod';

export const OverviewPage: React.FC = () => {
  const { hierarchyData } = useWorkspace();
  if (hierarchyData && isInjectedHierarchyDataActive(hierarchyData)) {
    return <HierarchyOverviewView data={hierarchyData} />;
  }
  return <LegacyOverviewPage />;
};

const HierarchyOverviewView: React.FC<{ data: InjectedHierarchyData }> = ({ data }) => {
  const { lang, t, tStatus } = useLanguage();
  const { activeRole, enabledModules, reportingMonth = 1, year, activeWorkspace, navigate } = useWorkspace();
  const fallbackYear = year || activeWorkspace?.year || String(new Date().getFullYear());
  const index = useMemo(() => buildOrgHierarchyIndex(data.units), [data.units]);
  const isOrgWide = isOrgWideRole(activeRole);
  const isAuditor = activeRole === 'Auditor';

  const defaultDrillUnitId = useMemo(() => {
    if (isOrgWide) {
      return data.units.find((u) => u.kind === 'organization')?.id || data.units[0]?.id || '';
    }
    return data.assignedUnitIds[0] || '';
  }, [isOrgWide, data.units, data.assignedUnitIds]);

  const [selectedUnitByUid, setSelectedUnitByUid] = useState<{ uid: string; unitId: string } | null>(
    null
  );
  const selectedUnitId =
    selectedUnitByUid && selectedUnitByUid.uid === data.memberUid
      ? selectedUnitByUid.unitId
      : defaultDrillUnitId;

  const defById = useMemo(
    () => new Map(data.kpiDefinitions.map((d) => [d.id, d])),
    [data.kpiDefinitions]
  );

  if (!isOrgWide && data.assignedUnitIds.length === 0) {
    return (
      <div className="max-w-2xl mx-auto py-8" data-testid="overview-no-assignment">
        <Card className="p-6 space-y-2 border-amber-500/40 bg-amber-500/5">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{t('No assigned department', 'Ingen tilldelad avdelning')}</span>
          </div>
          <p className="text-xs text-[var(--muted)]">
            {t(
              'Your account has no assigned departments. Zero records are shown and group-wide access is never granted automatically.',
              'Ditt konto saknar tilldelade avdelningar. Inga poster visas och ingen automatisk koncernåtkomst ges.'
            )}
          </p>
        </Card>
      </div>
    );
  }

  const orgUnit = data.units.find((u) => u.kind === 'organization');
  const siteUnits = data.units.filter((u) => u.kind === 'site');
  const orgOwnGoals = orgUnit
    ? data.allGoals.filter((g) => g.unitId === orgUnit.id)
    : [];

  const drillResult = selectedUnitId
    ? selectSeparatedUnitGoals({
        index,
        principal: {
          uid: data.memberUid,
          role: activeRole,
          assignedUnitIds: data.assignedUnitIds,
        },
        selectedUnitId,
        goals: data.allGoals,
      })
    : { unitId: '', breadcrumb: '', directGoals: [], parentContextGoals: [], descendantGoals: [] };

  const selectableUnits = isOrgWide
    ? data.units
    : data.units.filter((u) => data.assignedUnitIds.includes(u.id));

  const selectedUnit = selectedUnitId ? index.byId.get(selectedUnitId) : undefined;
  const activeSite = useMemo(() => {
    if (!selectedUnit) return null;
    if (selectedUnit.kind === 'site') return selectedUnit;
    let cursor = selectedUnit.parentId ? index.byId.get(selectedUnit.parentId) : undefined;
    while (cursor) {
      if (cursor.kind === 'site') return cursor;
      cursor = cursor.parentId ? index.byId.get(cursor.parentId) : undefined;
    }
    return null;
  }, [selectedUnit, index]);

  const activeDepartment = selectedUnit?.kind === 'department' ? selectedUnit : null;
  const activeSiteDepartments = useMemo(
    () =>
      activeSite
        ? data.units.filter((u) => u.kind === 'department' && u.parentId === activeSite.id)
        : [],
    [activeSite, data.units]
  );

  const selectUnit = (unitId: string) => {
    setSelectedUnitByUid({ uid: data.memberUid, unitId });
  };

  return (
    <div
      className="space-y-6"
      data-testid={isOrgWide ? 'vd-overview-page' : isAuditor ? 'auditor-overview-page' : 'scoped-overview-page'}
    >
      <SectionHeader
        title={
          isOrgWide
            ? t('Group Overview', 'Koncernöversikt')
            : isAuditor
              ? t('Audit Readiness Overview (Read-only)', 'Revisionsöversikt (Endast läsläge)')
              : t('Department Overview', 'Avdelningsöversikt')
        }
        subtitle={
          isOrgWide
            ? t(
                'All unique goals across Group, Plants, and Departments. Group goals are counted once and each department keeps its own KPIs.',
                'Alla unika mål över Koncern, anläggningar och avdelningar. Koncernmål räknas bara en gång och varje avdelning har egna nyckeltal.'
              )
            : isAuditor
              ? t(
                  'Auditor read-only view scoped to your assigned department.',
                  'Revisor · endast läsläge för din tilldelade avdelning.'
                )
              : t(
                  'Scoped view for your assigned departments.',
                  'Avgränsad vy för dina tilldelade avdelningar.'
                )
        }
        actions={
          !isAuditor && !isOrgWide ? (
            <button
              type="button"
              onClick={() => navigate('myfocus')}
              className="min-h-[44px] sm:min-h-[36px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] cursor-pointer"
            >
              {activeRole === 'Department director'
                ? t('My Department', 'Min avdelning')
                : t('My Work', 'Mitt arbete')}
            </button>
          ) : isAuditor ? (
            <span
              data-testid="overview-auditor-readonly-badge"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--muted)]"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{t('Auditor · read-only', 'Revisor · endast läsläge')}</span>
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {enabledModules.xMatrix && (
                <button
                  type="button"
                  data-testid="vd-open-xmatrix-btn"
                  onClick={() => navigate('matrix')}
                  className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] cursor-pointer"
                >
                  <Target className="w-3.5 h-3.5" />
                  <span>{t('X-Matrix · Goal planning', 'X-matris · Målsättning')}</span>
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
          )
        }
      />

      {/* Top KPI / Rollup Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
            {isOrgWide
              ? t('Total unique goals', 'Totalt unika mål')
              : t('Visible goals', 'Synliga mål')}
          </div>
          <div
            className="text-2xl font-bold font-mono tabular-nums text-[var(--ink)]"
            data-testid="vd-unique-goals-count"
          >
            {data.allGoals.length}
          </div>
          <div className="text-[11px] text-[var(--muted)]">
            {t(
              'Every goal is counted once — group goals are never counted twice',
              'Varje mål räknas bara en gång — koncernmål räknas aldrig två gånger'
            )}
          </div>
        </Card>

        <Card className="p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
            {t('Group-level goals', 'Egna koncernmål')}
          </div>
          <div
            className="text-2xl font-bold font-mono tabular-nums text-[var(--ink)]"
            data-testid="vd-org-goals-count"
          >
            {orgOwnGoals.length}
          </div>
          <div className="text-[11px] text-[var(--muted)]">
            {t(
              'Shown on plants and departments, counted once in group overview',
              'Visas på anläggningar och avdelningar men räknas bara en gång här'
            )}
          </div>
        </Card>

        {siteUnits.map((site) => {
          const siteSubtreeIds = new Set<string>([site.id]);
          for (const u of data.units) {
            if (u.parentId === site.id) siteSubtreeIds.add(u.id);
          }
          const siteOwnCount = data.allGoals.filter((g) => siteSubtreeIds.has(g.unitId)).length;
          const isSiteSelected = activeSite?.id === site.id;

          if (isOrgWide) {
            return (
              <button
                key={site.id}
                type="button"
                data-testid={`vd-site-card-${site.id}`}
                aria-pressed={isSiteSelected}
                onClick={() => selectUnit(site.id)}
                className={`text-left rounded-xl border p-4 space-y-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] ${
                  isSiteSelected
                    ? 'border-teal-700 bg-teal-600/8 dark:border-teal-400 dark:bg-teal-400/10'
                    : 'border-[var(--border)] bg-[var(--surface)] hover:border-teal-600/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                    {getUnitBreadcrumb(index, site.id)}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-[var(--ink)]">
                  {siteOwnCount}
                </div>
                <div className="text-[11px] text-[var(--muted)]">
                  {t('own goals', 'egna mål')} · +{orgOwnGoals.length}{' '}
                  {t('group goals (not counted twice)', 'koncernmål (räknas inte två gånger)')}
                </div>
              </button>
            );
          }

          return (
            <Card key={site.id} className="p-4 space-y-1" data-testid={`vd-site-card-${site.id}`}>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                {getUnitBreadcrumb(index, site.id)}
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[var(--ink)]">
                {siteOwnCount}
              </div>
              <div className="text-[11px] text-[var(--muted)]">
                {t('own goals', 'egna mål')} · +{orgOwnGoals.length}{' '}
                {t('group goals (not counted twice)', 'koncernmål (räknas inte två gånger)')}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Interactive Unit Drill-down */}
      <Card className="p-5 space-y-4" data-testid="vd-unit-drilldown">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[var(--ink)] flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>{t('Choose plant or department', 'Välj anläggning eller avdelning')}</span>
            </h2>
            <p className="text-[11px] text-[var(--muted)]">
              {isOrgWide
                ? t(
                    'Start with Group or a plant. Selecting a plant reveals its departments below.',
                    'Välj Koncern eller en anläggning. När du väljer en anläggning visas dess avdelningar nedanför.'
                  )
                : t(
                    'Select a plant or department to see its own goals separately from parent and sub-unit goals.',
                    'Välj en anläggning eller avdelning för att se egna mål separat från överordnade och underordnade mål.'
                  )}
            </p>
          </div>
          {selectedUnitId && (
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-testid="vd-selected-breadcrumb"
                className="font-mono text-xs font-semibold text-teal-800 dark:text-teal-300"
              >
                {getUnitBreadcrumb(index, selectedUnitId)}
              </span>
              {isOrgWide && activeDepartment && activeSite && (
                <button
                  type="button"
                  data-testid="vd-back-to-site"
                  onClick={() => selectUnit(activeSite.id)}
                  className="min-h-[44px] sm:min-h-[36px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] transition-colors cursor-pointer"
                >
                  ← {t(`Back to ${activeSite.name}`, `Tillbaka till ${activeSite.name}`)}
                </button>
              )}
              {isOrgWide && orgUnit && selectedUnitId !== orgUnit.id && (
                <button
                  type="button"
                  data-testid="vd-back-to-org"
                  onClick={() => selectUnit(orgUnit.id)}
                  className="min-h-[44px] sm:min-h-[36px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] transition-colors cursor-pointer"
                >
                  ← {orgUnit.name}
                </button>
              )}
            </div>
          )}
        </div>

        {isOrgWide ? (
          <div className="space-y-3">
            {/* Row 1: Group + Plants */}
            <div className="space-y-1.5" data-testid="vd-level-primary">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                {t('Group and plants', 'Koncern och anläggningar')}
              </div>
              <div
                role="group"
                aria-label={t('Choose group or plant', 'Välj koncern eller anläggning')}
                className="flex flex-wrap gap-2"
              >
                {orgUnit && (
                  <button
                    key={orgUnit.id}
                    type="button"
                    data-testid={`vd-drill-${orgUnit.id}`}
                    aria-pressed={selectedUnitId === orgUnit.id}
                    onClick={() => selectUnit(orgUnit.id)}
                    className={`min-h-[44px] rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] ${
                      selectedUnitId === orgUnit.id
                        ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600'
                        : 'border-[var(--border-strong)] bg-[var(--surface-subtle)]/50 text-[var(--ink)] hover:border-teal-600/50'
                    }`}
                  >
                    {orgUnit.name}
                  </button>
                )}
                {siteUnits.map((site) => {
                  const isExactSite = selectedUnitId === site.id;
                  const isSiteActiveBranch = activeSite?.id === site.id;
                  return (
                    <button
                      key={site.id}
                      type="button"
                      data-testid={`vd-drill-${site.id}`}
                      aria-pressed={isSiteActiveBranch}
                      onClick={() => selectUnit(site.id)}
                      className={`min-h-[44px] rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] ${
                        isExactSite
                          ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600'
                          : isSiteActiveBranch
                            ? 'border-teal-700/70 bg-teal-700/12 text-teal-900 dark:border-teal-400/70 dark:bg-teal-500/15 dark:text-teal-200'
                            : 'border-[var(--border-strong)] bg-[var(--surface-subtle)]/50 text-[var(--ink)] hover:border-teal-600/50'
                      }`}
                    >
                      {site.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 2: Departments of the selected plant only */}
            {activeSite && activeSiteDepartments.length > 0 && (
              <div
                className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3 space-y-2"
                data-testid="vd-level-departments"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                    {t(`Departments in ${activeSite.name}`, `Avdelningar i ${activeSite.name}`)}
                  </div>
                  <div className="text-[11px] text-[var(--muted)]">
                    {activeDepartment
                      ? t(
                          `Showing ${activeDepartment.name} — choose ${activeSite.name} above to step back`,
                          `Visar ${activeDepartment.name} — välj ${activeSite.name} ovan för att gå tillbaka`
                        )
                      : t(
                          `Showing all of ${activeSite.name} — pick a department to narrow down`,
                          `Visar hela ${activeSite.name} — välj en avdelning för att fördjupa`
                        )}
                  </div>
                </div>
                <div
                  role="group"
                  aria-label={t(`Departments in ${activeSite.name}`, `Avdelningar i ${activeSite.name}`)}
                  className="flex flex-wrap gap-2"
                >
                  {activeSiteDepartments.map((dept) => {
                    const active = dept.id === selectedUnitId;
                    return (
                      <button
                        key={dept.id}
                        type="button"
                        data-testid={`vd-drill-${dept.id}`}
                        aria-label={getUnitBreadcrumb(index, dept.id)}
                        aria-pressed={active}
                        onClick={() => selectUnit(dept.id)}
                        className={`min-h-[44px] rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] ${
                          active
                            ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600'
                            : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] hover:border-teal-600/50'
                        }`}
                      >
                        {dept.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {selectableUnits.map((u) => {
              const active = u.id === selectedUnitId;
              return (
                <button
                  key={u.id}
                  type="button"
                  data-testid={`vd-drill-${u.id}`}
                  aria-pressed={active}
                  onClick={() => selectUnit(u.id)}
                  className={`min-h-[44px] rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] ${
                    active
                      ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600'
                      : 'border-[var(--border-strong)] bg-[var(--surface-subtle)]/50 text-[var(--ink)] hover:border-teal-600/50'
                  }`}
                >
                  {getUnitBreadcrumb(index, u.id)}
                </button>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-1">
          <div className="rounded-lg border border-[var(--border)] p-4 space-y-2" data-testid="vd-drill-own-goals">
            <h3 className="text-xs font-bold text-[var(--ink)] tabular-nums">
              {t('Own goals', 'Egna mål')} ({drillResult.directGoals.length})
            </h3>
            {drillResult.directGoals.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                {t('No own goals at this level.', 'Inga egna mål på denna nivå.')}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {drillResult.directGoals.map((g) => (
                  <li key={g.id} className="text-xs rounded-md bg-[var(--surface-subtle)]/60 px-2.5 py-2">
                    <div className="font-semibold text-[var(--ink)]">{g.title}</div>
                    <div className="text-[11px] text-[var(--muted)] flex items-center justify-between gap-2 mt-0.5">
                      <span>{getUnitBreadcrumb(index, g.unitId)}</span>
                      <StatusBadge label={tStatus(g.approval)} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div
            className="rounded-lg border border-dashed border-[var(--border-strong)] p-4 space-y-2"
            data-testid="vd-drill-parent-goals"
          >
            <h3 className="text-xs font-bold text-[var(--ink)] tabular-nums">
              {t('Parent goals', 'Överordnade mål')} ({drillResult.parentContextGoals.length})
            </h3>
            {drillResult.parentContextGoals.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                {selectedUnit?.kind === 'organization'
                  ? t(
                      'Group level is the top level and has no parent goals.',
                      'Koncernnivån är överst och har inga överordnade mål.'
                    )
                  : t('No parent goals above this selection.', 'Inga överordnade mål ovanför detta val.')}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {drillResult.parentContextGoals.map((g) => (
                  <li key={g.id} className="text-xs rounded-md bg-[var(--surface-subtle)]/40 px-2.5 py-2">
                    <div className="font-semibold text-[var(--ink)]">{g.title}</div>
                    <div className="text-[11px] text-[var(--muted)]">
                      {getUnitBreadcrumb(index, g.unitId)} · {t('Not counted twice', 'Räknas inte två gånger')}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-[var(--border)] p-4 space-y-2" data-testid="vd-drill-child-goals">
            <h3 className="text-xs font-bold text-[var(--ink)] tabular-nums">
              {t('Sub-unit goals', 'Underordnade mål')} ({drillResult.descendantGoals.length})
            </h3>
            {drillResult.descendantGoals.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                {selectedUnit?.kind === 'department'
                  ? t(
                      'Departments have no sub-units below them.',
                      'Avdelningar har inga underordnade enheter.'
                    )
                  : t('No sub-unit goals under this selection.', 'Inga underordnade mål under detta val.')}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {drillResult.descendantGoals.map((g) => (
                  <li key={g.id} className="text-xs rounded-md bg-[var(--surface-subtle)]/60 px-2.5 py-2">
                    <div className="font-semibold text-[var(--ink)]">{g.title}</div>
                    <div className="text-[11px] text-[var(--muted)] flex items-center justify-between gap-2 mt-0.5">
                      <span>{getUnitBreadcrumb(index, g.unitId)}</span>
                      <StatusBadge label={tStatus(g.approval)} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>

      {/* Separate Per-Unit KPI Series */}
      <Card className="p-5 space-y-3" data-testid="vd-kpi-series">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--ink)]">
              {t('KPIs per plant and department', 'Nyckeltal per anläggning och avdelning')}
            </h2>
            <p className="text-[11px] text-[var(--muted)]">
              {t(
                'Shared KPI definition, but each department keeps its own targets and actuals with no automatic averaging.',
                'Gemensam definition, men varje avdelning har eget målvärde och eget utfall utan automatisk omräkning mellan anläggningar.'
              )}
            </p>
          </div>
        </div>

        {data.kpiSeries.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">
            {t('No KPIs reported yet.', 'Inga nyckeltal rapporterade ännu.')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-subtle)] text-[var(--muted)] border-b border-[var(--border)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">{t('KPI', 'Nyckeltal')}</th>
                  <th className="px-3 py-2 font-semibold">{t('Plant / department', 'Anläggning / avdelning')}</th>
                  <th className="px-3 py-2 font-semibold">{t('Actual', 'Utfall')} {formatMonthName(reportingMonth, lang, true)} {data.kpiSeries[0]?.year || fallbackYear}</th>
                  <th className="px-3 py-2 font-semibold">{t('Target', 'Mål')} {formatMonthName(reportingMonth, lang, true)} {data.kpiSeries[0]?.year || fallbackYear}</th>
                  <th className="px-3 py-2 font-semibold">{t('Reporting', 'Rapportering')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.kpiSeries.map((ser) => {
                  const def = defById.get(ser.definitionId);
                  return (
                    <tr key={ser.id} data-testid={`vd-kpi-row-${ser.id}`}>
                      <td className="px-3 py-2.5 font-semibold text-[var(--ink)]">
                        {def?.code || ser.definitionId} · {def?.name || ser.definitionId}
                      </td>
                      <td className="px-3 py-2.5 text-[var(--muted)]">
                        {getUnitBreadcrumb(index, ser.unitId)}
                      </td>
                      <td
                        className="px-3 py-2.5 font-mono font-bold tabular-nums text-[var(--ink)]"
                        data-testid={`vd-kpi-actual-${ser.id}`}
                      >
                        {ser.values[reportingMonth] ?? '—'} {def?.unit || ''}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-[var(--muted)]">
                        {ser.targets[reportingMonth] ?? '—'} {def?.unit || ''}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-[var(--muted)]">
                        {t('Reported per department (no auto-average)', 'Eget utfall per avdelning')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};

const LegacyOverviewPage: React.FC = () => {
  const { t, tScope } = useLanguage();
  const {
    scope,
    year,
    goals,
    kpis,
    initiatives,
    tasks,
    relations,
    catchballs,
    approvals,
    activities,
    isoStandards,
    activeRole,
    enabledModules,
    domainSnapshot,
    navigate,
    toggleTaskStatus,
    openQuickCreate,
  } = useWorkspace();

  const isBasic = activeRole === 'Basic user';
  const isAuditor = activeRole === 'Auditor';
  const visibleGoalsAllYears = roleVisibleGoals(goals, scope, activeRole);
  const visibleGoals = visibleGoalsAllYears.filter((g) => isGoalActiveInYear(g, year));
  const outsideYearGoals = visibleGoalsAllYears.filter((g) => !isGoalActiveInYear(g, year));
  const orgGoals = goals.filter(
    (g) => g.level === 'Organization' && visibleToRole(g, activeRole) && isGoalActiveInYear(g, year)
  );
  const summary = managementSummary(domainSnapshot);
  const exceptions = pdcaExceptionQueue(domainSnapshot, scope, true);

  const visibleRoleGoalsAll = useMemo(
    () => goals.filter((g) => visibleToRole(g, activeRole)),
    [goals, activeRole]
  );

  const goalComparisonById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateGoalKpiComparison>>();
    for (const g of visibleRoleGoalsAll) {
      const k = kpiById(kpis, g.kpi);
      const sharing = k ? visibleRoleGoalsAll.filter((other) => other.kpi === k.id) : [];
      map.set(
        g.id,
        evaluateGoalKpiComparison({
          goal: g,
          kpi: k,
          activePlanYear: year,
          sharingGoals: sharing,
        })
      );
    }
    return map;
  }, [visibleRoleGoalsAll, kpis, year]);

  const comparableStats = useMemo(() => {
    let onTrack = 0;
    let riskOrOff = 0;
    let notComparable = 0;
    for (const g of visibleGoals) {
      const cmp = goalComparisonById.get(g.id);
      const linkedKpi = kpiById(kpis, g.kpi);
      const kCtx = linkedKpi ? resolveKpiSeriesYearContext({ kpi: linkedKpi, selectedYear: year }) : null;
      if (!cmp || !cmp.comparable || !kCtx || kCtx.provenance !== 'explicit_match') {
        notComparable++;
        continue;
      }
      const st = computeKpiStatus(linkedKpi);
      if (st.label === 'On track') onTrack++;
      else if (st.label === 'At risk' || st.label === 'Off track') riskOrOff++;
    }
    return { onTrack, riskOrOff, notComparable };
  }, [visibleGoals, goalComparisonById, kpis, year]);

  const actionableCatchballs = catchballs.filter(
    (c) =>
      cbCanAct(c, 'counter', activeRole, goals, initiatives) ||
      cbCanAct(c, 'send', activeRole, goals, initiatives) ||
      cbCanAct(c, 'approval', activeRole, goals, initiatives)
  );

  const visibleInits = initiatives.filter(
    (i) =>
      visibleInitiative(i, goals, activeRole) &&
      isInitiativeActiveInYear(i, goals, year, relations)
  );
  const avgInitProgress = visibleInits.length
    ? Math.round(visibleInits.reduce((acc, i) => acc + Number(i.progress || 0), 0) / visibleInits.length)
    : 0;

  const directorDecisions = activities.filter((a) => a.kind === 'directorDecision');

  return (
    <div className="space-y-6">
      <SectionHeader
        title={
          isBasic
            ? t('My Team Workspace', 'Mitt teamutrymme')
            : isAuditor
              ? t('Audit Readiness Overview', 'Översikt · Revisionsberedskap')
              : t('Strategy Execution Overview', 'Strategisk översikt')
        }
        subtitle={
          isBasic
            ? t('Your assigned team tasks, active targets, and daily stand-up priorities.', 'Dina tilldelade uppgifter, aktiva mål och prioriteringar för daglig styrning.')
            : isAuditor
              ? t('Read-only ISO 9001, 14001 & 45001 goal alignment, evidence traceability, and review records.', 'Skrivskyddad vy för ISO 9001, 14001 & 45001 – måluppfyllelse, bevisspårbarhet och genomgångar.')
              : t('Hoshin Kanri alignment from multi-year strategic pillars through annual KPIs, initiatives, and daily Tier 1–3 execution.', 'Hoshin Kanri från fleråriga strategiska pelare till årsmål, KPI:er, initiativ och daglig styrning Nivå 1–3.')
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('myfocus')}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer whitespace-nowrap"
            >
              {t('My Focus', 'Mitt fokus')}
            </button>
            {enabledModules.dailyBoard && (
              <button
                type="button"
                onClick={() => navigate('daily')}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer whitespace-nowrap"
              >
                Daily Board
              </button>
            )}
            {roleCan(activeRole, 'goalCreate', null, { goals, initiatives }) ? (
              <button
                type="button"
                onClick={openQuickCreate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('Quick Create', 'Snabbskapa')}</span>
              </button>
            ) : enabledModules.xMatrix ? (
              <button
                type="button"
                onClick={() => navigate('governance', 'matrix')}
                className="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                {t('Open X-Matrix', 'Öppna X-Matrix')}
              </button>
            ) : null}
          </div>
        }
      />

      <ScopeBar />

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
            {t('Goals in Scope', 'Mål i omfattning')}
          </div>
          <div className="text-2xl font-bold tabular-nums text-[var(--ink)]">{visibleGoals.length}</div>
          <div className="text-xs text-[var(--muted)]" data-testid="overview-goals-status-summary">
            {comparableStats.onTrack} {t('on track', 'i fas')} · {comparableStats.riskOrOff} {t('risk/off', 'risk/avvikelse')}
            {comparableStats.notComparable > 0
              ? ` · ${comparableStats.notComparable} ${t('not comparable', 'ej jämförbara')}`
              : ''}
          </div>
        </Card>
        <Card className="p-4 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
            {t('ISO Planning Ready', 'ISO 6.2 Planeringsredo')}
          </div>
          <div className="text-2xl font-bold tabular-nums text-[var(--ink)]">
            {summary.complete.length}/{visibleGoals.length}
          </div>
          <div className="text-xs text-[var(--muted)]">
            {summary.gaps.length} {t('missing required fields', 'saknar obligatoriska fält')}
          </div>
        </Card>
        <Card className="p-4 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
            {t('Initiative Execution', 'Initiativgenomförande')}
          </div>
          <div className="text-2xl font-bold tabular-nums text-[var(--ink)]">{avgInitProgress}%</div>
          <div className="text-xs text-[var(--muted)]">
            {visibleInits.length} {t('active', 'aktiva')} · {summary.atRiskInits.length} {t('at risk', 'i riskzon')}
          </div>
        </Card>
        <Card className="p-4 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
            {t('Management Attention', 'Ledningsfokus')}
          </div>
          <div className="text-2xl font-bold tabular-nums text-[var(--ink)]">{exceptions.length}</div>
          <div className="text-xs text-[var(--muted)]">
            {summary.pending.length} {t('pending approvals', 'väntar på godkännande')} · {summary.open.length} {t('PDCA open', 'öppna PDCA')}
          </div>
        </Card>
      </div>

      {/* 4 Strategic Pillars Strip */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--ink)]">
            {t('Multi-Year Strategic Pillars', 'Fleråriga strategiska målpelare')}
          </h2>
          <button
            type="button"
            onClick={() => navigate('pillars')}
            className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
          >
            {t('View all pillars →', 'Visa alla målpelare →')}
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {orgGoals.map((pg) => {
            const k = kpiById(kpis, pg.kpi);
            const st = computeKpiStatus(k);
            const kCtx = k ? resolveKpiSeriesYearContext({ kpi: k, selectedYear: year }) : null;
            const isVerifiedCurrent = kCtx?.provenance === 'explicit_match';
            const cmp = goalComparisonById.get(pg.id);
            const childCount = goals.filter(
              (c) =>
                c.level !== 'Organization' &&
                visibleToRole(c, activeRole) &&
                xm4OrgParent(goals, c)?.id === pg.id &&
                (scope === 'Organization' || xm4ScopeIncludes(goals, c, scope, activeRole))
            ).length;
            return (
              <button
                key={pg.id}
                type="button"
                data-testid={`overview-pillar-card-${pg.id}`}
                onClick={() => navigate('goal', pg.id)}
                className="text-left rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--card-shadow)] p-4 hover:border-teal-600/50 dark:hover:border-teal-400/50 transition-colors space-y-2 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[var(--muted)]">{pg.id}</span>
                  <StatusBadge
                    label={
                      cmp && !cmp.comparable
                        ? t(cmp.statusLabelEn || 'Not comparable', cmp.statusLabelSv || 'Ej jämförbar')
                        : isVerifiedCurrent
                          ? st.label
                          : 'Not measured'
                    }
                  />
                </div>
                <div className="text-sm font-bold text-[var(--ink)] line-clamp-2">{pg.title}</div>
                <div className="text-xs text-[var(--muted)]">
                  {pg.iso || isoShort(isoStandards, pg)} · {childCount} {t('linked goals', 'kopplade mål')}
                </div>
                <div className="pt-1 text-xs font-semibold tabular-nums text-[var(--ink)]">
                  {cmp && !cmp.comparable ? (
                    <div className="space-y-0.5">
                      <div>
                        {t('Target', 'Mål')} {pg.target !== undefined && pg.target !== null ? `${pg.target} ${pg.unit || ''}` : '—'}
                      </div>
                      <div className="text-[11px] font-normal text-[var(--muted)]">
                        {t(cmp.detailEn || 'Not directly comparable', cmp.detailSv || 'Ej direkt jämförbar')}
                      </div>
                    </div>
                  ) : !isVerifiedCurrent && kCtx ? (
                    <div className="space-y-0.5">
                      <div className="text-[var(--muted)]">
                        {t('Not measured', 'Ej mätt')} ({year}) / {t('Target', 'Mål')}{' '}
                        {pg.target !== undefined && pg.target !== null ? `${pg.target} ${pg.unit || ''}` : '—'}
                      </div>
                      <div className="text-[11px] font-normal text-[var(--muted)]">
                        {kCtx.seriesYearLabel}
                      </div>
                    </div>
                  ) : (
                    <>
                      KPI: {st.actual !== undefined ? `${st.actual} ${pg.unit || ''}` : t('Not measured', 'Ej mätt')} / {t('Target', 'Mål')} {pg.target !== undefined && pg.target !== null ? `${pg.target} ${pg.unit || ''}` : '—'}
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Strategy-to-Execution Stepper */}
      {!isBasic && (
        <Card className="p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--muted)] mb-3">
            {t('Strategy-to-Execution Lifecycle', 'Flöde · Från strategi till genomförande')}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              { step: t('01 Define', '01 Definiera'), label: t('Pillars & Goals', 'Pelare & Mål'), route: 'pillars' as const, meta: `${orgGoals.length} ${t('pillars', 'pelare')}`, visible: true },
              { step: t('02 Align', '02 Koppla'), label: 'X-Matrix 360°', route: 'matrix' as const, meta: `${relations.length} ${t('links', 'kopplingar')}`, visible: enabledModules.xMatrix },
              { step: t('03 Negotiate', '03 Förankra'), label: 'Catchball', route: 'catchball' as const, meta: `${actionableCatchballs.length} ${t('your turn', 'din tur')}`, visible: enabledModules.catchball },
              { step: t('04 Deliver', '04 Genomför'), label: t('Initiatives & A3', 'Initiativ & A3'), route: 'projects' as const, meta: `${avgInitProgress}% ${t('avg', 'snitt')}`, visible: true },
              { step: t('05 Daily', '05 Dagligt'), label: t('Tier 1–3 Pulse', 'Puls Nivå 1–3'), route: 'daily' as const, meta: 'Safety & Kanban', visible: enabledModules.dailyBoard },
              { step: t('06 Assure', '06 Säkra'), label: 'PDCA & ISO', route: 'evidence' as const, meta: `${approvals.filter((a) => a.status === 'Pending').length} ${t('pending', 'väntar')}`, visible: enabledModules.iso },
            ]
              .filter((item) => item.visible)
              .map((item) => (
              <button
                key={item.step}
                type="button"
                onClick={() => navigate(item.route)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/60 p-3 text-left hover:border-teal-600/50 dark:hover:border-teal-400/50 transition-colors cursor-pointer"
              >
                <div className="text-[10px] font-mono font-bold text-teal-700 dark:text-teal-400">{item.step}</div>
                <div className="text-xs font-bold text-[var(--ink)] mt-0.5">{item.label}</div>
                <div className="text-[11px] text-[var(--muted)] mt-0.5">{item.meta}</div>
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* Main Split: Goals / Priorities + Exceptions or Tasks */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Card className="xl:col-span-2 overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[var(--ink)]">
                {t('Strategic Goals & Targets', 'Strategiska mål & målvärden')} ({tScope(scope)})
              </h2>
              <p className="text-xs text-[var(--muted)]">
                {t('Synced live with monthly KPI bowling chart performance', 'Synkas i realtid med månatliga KPI-utfall i Bowling Chart')}
              </p>
            </div>
            {roleCan(activeRole, 'goalCreate', null, { goals, initiatives }) && (
              <button
                type="button"
                onClick={() => navigate('newgoal')}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('Add Goal', 'Lägg till mål')}
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-subtle)] text-[var(--muted)] border-b border-[var(--border)]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">{t('Goal', 'Mål')}</th>
                  <th className="px-4 py-2.5 font-semibold">{t('Level & Owner', 'Nivå & Ägare')}</th>
                  <th className="px-4 py-2.5 font-semibold">{t('Target', 'Målvärde')}</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold">{t('Plan', 'ISO-plan')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {visibleGoals.map((g) => {
                  const linkedKpi = kpiById(kpis, g.kpi);
                  const st = computeKpiStatus(linkedKpi);
                  const kCtx = linkedKpi ? resolveKpiSeriesYearContext({ kpi: linkedKpi, selectedYear: year }) : null;
                  const isVerifiedCurrent = kCtx?.provenance === 'explicit_match';
                  const cmp = goalComparisonById.get(g.id);
                  const plan = goalPlanCheck(g, kpis);
                  const linkedCount = initiatives.filter((i) => initiativeLinkedToGoal(i, g.id, relations)).length;
                  return (
                    <tr
                      key={g.id}
                      data-testid={`overview-goal-row-${g.id}`}
                      onClick={() => navigate('goal', g.id)}
                      className="hover:bg-[var(--surface-subtle)]/50 cursor-pointer"
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[var(--ink)]">
                          <span className="font-mono text-[var(--muted)] mr-1.5">{g.id}</span>
                          {g.title}
                        </div>
                        <div className="text-[11px] text-[var(--muted)] mt-0.5">
                          {isoShort(isoStandards, g)} · {linkedCount} {t(linkedCount === 1 ? 'initiative' : 'initiatives', 'initiativ')}
                          {cmp?.goalPeriodLabel ? ` · ${cmp.goalPeriodLabel}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[var(--muted)]">
                        <div className="font-medium text-[var(--ink)]">{tScope(g.level)}</div>
                        <div>{g.owner?.trim() || t('Not specified', 'Ej angivet')}</div>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums" data-testid={`overview-goal-target-${g.id}`}>
                        {cmp && !cmp.comparable ? (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-[var(--ink)]">
                              {t('Target', 'Mål')}: {g.target} {g.unit}
                            </div>
                            <div className="font-sans text-[10px] text-amber-800 dark:text-amber-300">
                              {t(cmp.detailEn || 'Not comparable', cmp.detailSv || 'Ej jämförbar')}
                            </div>
                          </div>
                        ) : !isVerifiedCurrent && kCtx ? (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-[var(--muted)]">
                              {t('Not measured', 'Ej mätt')} ({year})
                            </div>
                            <div className="font-sans text-[10px] text-[var(--muted)]">
                              {kCtx.seriesYearLabel}:{' '}
                              {st.actual !== undefined
                                ? `${st.actual} / ${g.target} ${g.unit}`
                                : `${t('Target', 'Mål')} ${g.target} ${g.unit}`}
                            </div>
                          </div>
                        ) : (
                          <div className="font-semibold text-[var(--ink)]">
                            {st.actual !== undefined ? st.actual : '—'} / {g.target} {g.unit}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3" data-testid={`overview-goal-status-${g.id}`}>
                        <div className="flex flex-wrap gap-1">
                          <StatusBadge
                            label={
                              cmp && !cmp.comparable
                                ? t(cmp.statusLabelEn || 'Not comparable', cmp.statusLabelSv || 'Ej jämförbar')
                                : isVerifiedCurrent
                                  ? st.label
                                  : 'Not measured'
                            }
                          />
                          <StatusBadge label={g.approval} />
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`font-semibold ${plan.ready ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                          {plan.ready ? t('ISO Ready', 'ISO-redo') : t('Gaps', 'Saknar fält')}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {outsideYearGoals.length > 0 && (
            <details
              data-testid="overview-history-goals"
              className="border-t border-[var(--border)] bg-[var(--surface-subtle)]/40 px-4 py-2.5 text-xs"
            >
              <summary className="cursor-pointer font-semibold text-[var(--muted)] hover:text-[var(--ink)]">
                {t(
                  `History & other years (${outsideYearGoals.length} goals outside ${year})`,
                  `Historik & övriga år (${outsideYearGoals.length} mål utanför ${year})`
                )}
              </summary>
              <ul className="mt-2 space-y-1.5">
                {outsideYearGoals.map((g) => (
                  <li key={g.id} className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => navigate('goal', g.id)}
                      className="text-left hover:underline text-[var(--ink)] cursor-pointer"
                    >
                      <span className="font-mono text-[var(--muted)] mr-1.5">{g.id}</span>
                      {g.title}
                    </button>
                    <span className="font-mono text-[11px] text-[var(--muted)]">
                      {formatGoalPeriodLabel(g) || '—'} · {tScope(g.level)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Card>

        {/* Right column: Basic user Tasks OR Management Attention */}
        <div className="space-y-4">
          {isBasic ? (
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--ink)]">{t('My Assigned Tasks', 'Mina tilldelade uppgifter')}</h2>
                <button
                  type="button"
                  onClick={() => navigate('daily')}
                  className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  Daily Board →
                </button>
              </div>
              <div className="space-y-2">
                {tasks
                  .filter((tk) => tk.owner === 'Team Leader')
                  .map((tk) => (
                    <div key={tk.id} className="rounded-lg border border-[var(--border)] p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--ink)] truncate">{tk.title}</div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {tk.project} · {t('Due', 'Förfaller')} {tk.due || '—'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleTaskStatus(tk.id)}
                        className="shrink-0 cursor-pointer"
                      >
                        <StatusBadge label={tk.status} />
                      </button>
                    </div>
                  ))}
              </div>
            </Card>
          ) : (
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--ink)]">{t('Catchball Turn Queue', 'Catchball · Din tur')}</h2>
                <button
                  type="button"
                  onClick={() => navigate('catchball')}
                  className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  {t('All threads →', 'Alla trådar →')}
                </button>
              </div>
              {actionableCatchballs.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">
                  {t('No Catchball proposals currently awaiting your response.', 'Inga Catchball-förslag väntar på ditt svar just nu.')}
                </p>
              ) : (
                <div className="space-y-2">
                  {actionableCatchballs.map((c) => {
                    const g = goalById(goals, c.goal);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => navigate('catchballitem', c.id)}
                        className="w-full text-left rounded-lg border border-[var(--border)] p-3 hover:border-teal-600/50 dark:hover:border-teal-400/50 transition-colors cursor-pointer space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold text-[var(--muted)]">{c.id} · {c.goal}</span>
                          <StatusBadge label={c.status} />
                        </div>
                        <div className="text-xs font-semibold text-[var(--ink)]">{g?.title || c.goal}</div>
                        <div className="text-[11px] text-[var(--muted)] flex items-center gap-1">
                          <MessageSquareMore className="w-3 h-3" />
                          <span>{t('Proposed target', 'Föreslaget målvärde')}: {c.proposal.target} {g?.unit || ''}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </Card>
          )}

          {directorDecisions.length > 0 && !isBasic && (
            <Card className="p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--ink)]">{t('Formal Decision Feed', 'Senaste formella beslut')}</h2>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="space-y-2">
                {directorDecisions.slice(-3).reverse().map((act) => (
                  <div key={act.id} className="rounded-lg border border-[var(--border)] p-2.5 text-xs space-y-0.5">
                    <div className="font-semibold text-[var(--ink)]">
                      {String(act.payload?.goalId)} · {String(act.payload?.goalTitle)}
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">
                      {t('Approved by', 'Godkänt av')} {String(act.payload?.approvedBy)} · {String(act.payload?.at)}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Management Attention Exceptions */}
      {!isBasic && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[var(--ink)]">
                {t('Management Attention · Exceptions', 'Ledningsfokus · Avvikelser')} ({exceptions.length})
              </h2>
              <p className="text-xs text-[var(--muted)]">
                {t('Active escalated blockers and red/recurring KPI signals in', 'Aktiva eskalerade hinder och röda/återkommande KPI-signaler i')} {tScope(scope)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('reviews')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
            >
              {t('Open PDCA Reviews', 'Öppna PDCA-genomgångar')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {exceptions.length === 0 ? (
            <Card className="p-5 text-xs text-[var(--muted)] flex items-center gap-2">
              <Target className="w-4 h-4 text-emerald-600" />
              {t('No active blockers or off-track exceptions for', 'Inga aktiva hinder eller avvikelser för')} {tScope(scope)}.
            </Card>
          ) : (
            <div className="space-y-3">
              {exceptions.slice(0, 4).map((b) => (
                <BlockerBox key={b.id} blocker={b} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
