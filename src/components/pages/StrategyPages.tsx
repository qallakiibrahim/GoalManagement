import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  MessageSquareMore,
  Plus,
  Printer,
  Save,
  Send,
} from 'lucide-react';
import { ALL_SCOPES, ASSIGNED_DEPARTMENT, StrategicGoal } from '../../types/safeqms';
import { useWorkspace } from '../../context/WorkspaceDataContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  computeKpiStatus,
  goalById,
  goalPlanCheck,
  initiativeLinkedToGoal,
  isoShort,
  kpiById,
  permittedParents,
  roleCan,
  roleVisibleGoals,
  visibleInitiative,
  visibleToRole,
} from '../../domain/syncEngine';
import { Card, SectionHeader, StatusBadge } from '../ui/Badge';
import { ScopeBar } from '../ui/ScopeBar';
import {
  evaluateGoalKpiComparison,
  formatGoalPeriodLabel,
  isGoalActiveInYear,
  isInitiativeActiveInYear,
} from '../../domain/reportingPeriod';
import { BlockerSection } from '../ui/BlockerPanel';
import { HelpTip } from '../ui/HelpTip';
import { canActorWriteGoalByUnit, resolveGoalUnitOptions } from '../../domain/scopeNavigation';
import { KPI_UNIT_SCOPE_PREFIX } from '../../domain/kpiAnnualSeries';

export const PillarsPage: React.FC = () => {
  const { goals, kpis, initiatives, relations, isoStandards, activeRole, scope, year, navigate } = useWorkspace();
  const { t, tScope } = useLanguage();
  const visibleAllYears = goals.filter((g) => visibleToRole(g, activeRole));
  const visibleAll = visibleAllYears.filter((g) => isGoalActiveInYear(g, year));
  const orgGoals = visibleAll.filter((g) => g.level === 'Organization');
  const outsideYearOrgGoals = visibleAllYears.filter(
    (g) => g.level === 'Organization' && !isGoalActiveInYear(g, year)
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t('Multi-Year Strategic Pillars (3–5 Years)', 'Fleråriga strategiska målpelare (3–5 år)')}
        subtitle={t(
          'Top-level breakthrough objectives establishing direction for Sites, Departments, and Cross-Functional X-Matrix ownership.',
          'Övergripande genombrottsmål som sätter riktningen för anläggningar, avdelningar och tvärfunktionellt ägarskap i X-Matrix.'
        )}
        actions={
          roleCan(activeRole, 'goalCreate', { level: 'Organization' }, { goals, initiatives }) && (
            <button
              type="button"
              onClick={() => navigate('newgoal')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('New Breakthrough Pillar', 'Ny strategisk målpelare')}
            </button>
          )
        }
      />

      <ScopeBar />

      <div data-tour="pillars-grid" className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {orgGoals.map((pg) => {
          const linkedKpi = kpiById(kpis, pg.kpi);
          const st = computeKpiStatus(linkedKpi);
          const cmp = evaluateGoalKpiComparison({
            goal: pg,
            kpi: linkedKpi,
            activePlanYear: year,
            sharingGoals: linkedKpi ? visibleAll.filter((other) => other.kpi === linkedKpi.id) : [],
          });
          const childGoals = goals.filter(
            (c) => c.parent === pg.id && visibleToRole(c, activeRole) && isGoalActiveInYear(c, year)
          );
          const linkedInits = initiatives.filter(
            (i) =>
              visibleInitiative(i, goals, activeRole) &&
              isInitiativeActiveInYear(i, goals, year, relations) &&
              (initiativeLinkedToGoal(i, pg.id, relations) ||
                childGoals.some((cg) => initiativeLinkedToGoal(i, cg.id, relations)))
          );
          return (
            <Card key={pg.id} className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-[var(--muted)]">{pg.id}</span>
                    <span className="text-[var(--muted)]">{pg.year}</span>
                    <StatusBadge label={pg.approval} />
                    <StatusBadge
                      label={
                        !cmp.comparable
                          ? t(cmp.statusLabelEn || 'Not comparable', cmp.statusLabelSv || 'Ej jämförbar')
                          : st.label
                      }
                    />
                  </div>
                  <h2 className="mt-1 text-base font-bold text-[var(--ink)]">{pg.title}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('goal', pg.id)}
                  className="rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer shrink-0"
                >
                  {t('Open', 'Öppna')}
                </button>
              </div>

              <p className="text-xs text-[var(--muted)]">{pg.description || pg.planWhat}</p>

              <div className="grid grid-cols-3 gap-2 rounded-lg bg-[var(--surface-subtle)]/60 p-3 text-xs">
                <div>
                  <div className="text-[10px] text-[var(--muted)] uppercase font-bold">{t('Owner', 'Ägare')}</div>
                  <div className="font-semibold text-[var(--ink)] truncate">{pg.owner}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--muted)] uppercase font-bold">{t('Target', 'Målvärde')}</div>
                  <div className="font-mono font-bold tabular-nums text-[var(--ink)]">
                    {!cmp.comparable ? `${pg.target} ${pg.unit}` : `${st.actual ?? '—'} / ${pg.target} ${pg.unit}`}
                  </div>
                  {!cmp.comparable && (
                    <div className="text-[10px] text-amber-800 dark:text-amber-300 mt-0.5">
                      {t(cmp.detailEn || 'Not comparable', cmp.detailSv || 'Ej jämförbar')}
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-[10px] text-[var(--muted)] uppercase font-bold">{t('ISO Links', 'ISO-krav')}</div>
                  <div className="font-semibold text-[var(--ink)] truncate">{isoShort(isoStandards, pg)}</div>
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-[var(--border)]">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                  {t('Annual Deployed Goals', 'Nedbrutna årsmål')} ({childGoals.length}) · {linkedInits.length}{' '}
                  {t('Initiatives', 'Initiativ')} ({tScope(scope)})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {childGoals.map((cg) => (
                    <button
                      key={cg.id}
                      type="button"
                      onClick={() => navigate('goal', cg.id)}
                      className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:border-teal-500 cursor-pointer"
                    >
                      <span className="font-mono text-[var(--muted)] mr-1">{cg.id}</span>
                      {cg.title}
                    </button>
                  ))}
                </div>
              </div>
            </Card>
          );
        })}
      </div>
      {outsideYearOrgGoals.length > 0 && (
        <details
          data-testid="pillars-history-goals"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 px-4 py-3 text-xs"
        >
          <summary className="cursor-pointer font-semibold text-[var(--muted)] hover:text-[var(--ink)]">
            {t(
              `History & other years (${outsideYearOrgGoals.length} pillars outside ${year})`,
              `Historik & övriga år (${outsideYearOrgGoals.length} målpelare utanför ${year})`
            )}
          </summary>
          <ul className="mt-2 space-y-1.5">
            {outsideYearOrgGoals.map((g) => (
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
                  {formatGoalPeriodLabel(g) || '—'}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
};

export const CascadePage: React.FC = () => {
  const { goals, kpis, initiatives, isoStandards, activeRole, scope, year, navigate } = useWorkspace();
  const { t, tScope } = useLanguage();
  const [viewMode, setViewMode] = useState<'tree' | 'table'>('tree');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());

  const visibleAllYears = roleVisibleGoals(goals, scope, activeRole);
  const visible = visibleAllYears.filter((g) => isGoalActiveInYear(g, year));
  const outsideYearGoals = visibleAllYears.filter((g) => !isGoalActiveInYear(g, year));
  const roots = visible.filter((g) => !g.parent || !visible.some((v) => v.id === g.parent));

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNode = (g: StrategicGoal): React.ReactNode => {
    const children = visible.filter((c) => c.parent === g.id);
    const isCollapsed = collapsedIds.has(g.id);
    const linkedKpi = kpiById(kpis, g.kpi);
    const st = computeKpiStatus(linkedKpi);
    const cmp = evaluateGoalKpiComparison({
      goal: g,
      kpi: linkedKpi,
      activePlanYear: year,
      sharingGoals: linkedKpi ? visible.filter((other) => other.kpi === linkedKpi.id) : [],
    });
    return (
      <div key={g.id} className="space-y-2">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            {children.length > 0 ? (
              <button
                type="button"
                onClick={() => toggleCollapse(g.id)}
                className="mt-0.5 rounded p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            ) : (
              <span className="w-6 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono font-bold text-[var(--muted)]">{g.id}</span>
                <span className="font-semibold text-teal-700 dark:text-teal-400">{tScope(g.level)}</span>
                <StatusBadge
                  label={
                    !cmp.comparable
                      ? t(cmp.statusLabelEn || 'Not comparable', cmp.statusLabelSv || 'Ej jämförbar')
                      : st.label
                  }
                />
                <StatusBadge label={g.approval} />
              </div>
              <button
                type="button"
                onClick={() => navigate('goal', g.id)}
                className="mt-1 text-left text-sm font-bold text-[var(--ink)] hover:text-teal-600 dark:hover:text-teal-400 cursor-pointer"
              >
                {g.title}
              </button>
              <div className="text-[11px] text-[var(--muted)] mt-0.5">
                {g.owner} ·{' '}
                {!cmp.comparable
                  ? `${t('Target', 'Mål')} ${g.target} ${g.unit} (${t(cmp.detailEn || 'Not comparable', cmp.detailSv || 'Ej jämförbar')})`
                  : `${st.actual ?? '—'} / ${g.target} ${g.unit}`}{' '}
                · {isoShort(isoStandards, g)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('goal', g.id)}
              className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              {t('Inspect / Edit', 'Granska / Redigera')}
            </button>
          </div>
        </div>

        {!isCollapsed && children.length > 0 && (
          <div className="tree-branch space-y-2">{children.map((c) => renderNode(c))}</div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t('Goal Cascade Hierarchy', 'Målkaskad (Goal Cascade)')}
        subtitle={t(
          'Multi-tier Hoshin deployment from Group Strategic Pillars to Sites and Functional Departments.',
          'Flernivånedbrytning enligt Hoshin Kanri från övergripande strategiska målpelare till anläggningar och avdelningar.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('tree')}
                className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  viewMode === 'tree' ? 'bg-teal-600 text-white' : 'text-[var(--muted)]'
                }`}
              >
                <GitBranch className="w-3.5 h-3.5" />
                {t('Tree', 'Trädvy')}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  viewMode === 'table' ? 'bg-teal-600 text-white' : 'text-[var(--muted)]'
                }`}
              >
                {t('Table', 'Tabell')}
              </button>
            </div>
            {roleCan(activeRole, 'goalCreate', null, { goals, initiatives }) && (
              <button
                type="button"
                onClick={() => navigate('newgoal')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('New Goal', 'Nytt mål')}
              </button>
            )}
          </div>
        }
      />

      <ScopeBar />

      <div data-tour="cascade-tree">
      {viewMode === 'tree' ? (
        <div className="space-y-3">{roots.map((r) => renderNode(r))}</div>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-subtle)] text-[var(--muted)] border-b border-[var(--border)]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">ID</th>
                  <th className="px-4 py-2.5 font-semibold">{t('Goal', 'Mål')}</th>
                  <th className="px-4 py-2.5 font-semibold">{t('Level', 'Nivå')}</th>
                  <th className="px-4 py-2.5 font-semibold">{t('Parent', 'Överordnat')}</th>
                  <th className="px-4 py-2.5 font-semibold">{t('Owner', 'Ägare')}</th>
                  <th className="px-4 py-2.5 font-semibold">{t('Target', 'Målvärde')}</th>
                  <th className="px-4 py-2.5 font-semibold">{t('Approval', 'Godkännande')}</th>
                  <th className="px-4 py-2.5 font-semibold">{t('KPI Status', 'KPI-status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {visible.map((g) => {
                  const linkedKpi = kpiById(kpis, g.kpi);
                  const cmp = evaluateGoalKpiComparison({
                    goal: g,
                    kpi: linkedKpi,
                    activePlanYear: year,
                    sharingGoals: linkedKpi ? visible.filter((other) => other.kpi === linkedKpi.id) : [],
                  });
                  return (
                  <tr
                    key={g.id}
                    onClick={() => navigate('goal', g.id)}
                    className="hover:bg-[var(--surface-subtle)]/50 cursor-pointer"
                  >
                    <td className="px-4 py-2.5 font-mono font-bold text-[var(--muted)]">{g.id}</td>
                    <td className="px-4 py-2.5 font-semibold text-[var(--ink)]">{g.title}</td>
                    <td className="px-4 py-2.5">{tScope(g.level)}</td>
                    <td className="px-4 py-2.5 font-mono text-[var(--muted)]">{g.parent || t('Root', 'Rotmål')}</td>
                    <td className="px-4 py-2.5">{g.owner}</td>
                    <td className="px-4 py-2.5 font-mono tabular-nums">
                      {g.target} {g.unit}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge label={g.approval} />
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge
                        label={
                          !cmp.comparable
                            ? t(cmp.statusLabelEn || 'Not comparable', cmp.statusLabelSv || 'Ej jämförbar')
                            : computeKpiStatus(linkedKpi).label
                        }
                      />
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {outsideYearGoals.length > 0 && (
        <details
          data-testid="cascade-history-goals"
          className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 px-4 py-3 text-xs"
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
      </div>
    </div>
  );
};

export const GoalFormPage: React.FC<{ isNew?: boolean }> = ({ isNew = false }) => {
  const {
    user,
    members,
    routeId,
    goals,
    kpis,
    catchballs,
    isoStandards,
    enabledModules,
    activeRole,
    scope,
    year,
    hierarchyData,
    kpiAnnualSeries,
    navigate,
    saveGoal,
    submitGoal,
  } = useWorkspace();
  const { t, tScope, tStatus } = useLanguage();

  const existing = isNew ? undefined : goalById(goals, routeId);
  const currentMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) || null : null),
    [user, members]
  );
  const unitOptions = useMemo(
    () =>
      resolveGoalUnitOptions({
        activeRole,
        member: currentMember,
        hierarchyUnits: hierarchyData?.units,
        allowedScopes: kpiAnnualSeries?.allowedScopes,
      }),
    [activeRole, currentMember, hierarchyData?.units, kpiAnnualSeries?.allowedScopes]
  );

  const isDeptDir = activeRole === 'Department director';
  const selectableLevels = useMemo(
    () => (isDeptDir ? ALL_SCOPES.filter((s) => s !== 'Organization') : ALL_SCOPES),
    [isDeptDir]
  );

  const [title, setTitle] = useState('');
  const [level, setLevel] = useState(isDeptDir ? ASSIGNED_DEPARTMENT : 'Site: Uppsala');
  const [unitId, setUnitId] = useState('');
  const [parent, setParent] = useState('');
  const [owner, setOwner] = useState(user?.displayName || '');
  const [goalYear, setGoalYear] = useState(year);
  const [kpi, setKpi] = useState('');
  const [baseline, setBaseline] = useState('');
  const [target, setTarget] = useState('');
  const [unit, setUnit] = useState('%');
  const [status, setStatus] = useState<StrategicGoal['status']>('Planned');
  const [description, setDescription] = useState('');
  const [planWhat, setPlanWhat] = useState('');
  const [resources, setResources] = useState('');
  const [planDue, setPlanDue] = useState('');
  const [evaluation, setEvaluation] = useState('');
  const [isoRefs, setIsoRefs] = useState<string[]>([]);
  const [riskRefs, setRiskRefs] = useState('');
  const [processRefs, setProcessRefs] = useState('');
  const [evidenceRefs, setEvidenceRefs] = useState('');
  const [isoSearch, setIsoSearch] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);

  const initializedNewKey = useRef<string>('');

  const accessCheck = useMemo(
    () =>
      canActorWriteGoalByUnit({
        activeRole,
        member: currentMember,
        mode: existing ? 'edit' : 'create',
        level,
        unitId: existing ? existing.unitId : unitId,
        existingGoal: existing || null,
      }),
    [activeRole, currentMember, existing, level, unitId]
  );
  const canEdit = existing
    ? accessCheck.allowed
    : isDeptDir
      ? unitOptions.length > 0 && accessCheck.allowed
      : activeRole === 'Administratör' || activeRole === 'General director' || activeRole === 'QMS auditor';

  useEffect(() => {
    if (existing) {
      initializedNewKey.current = '';
      setTitle(existing.title);
      setLevel(existing.level);
      setUnitId(existing.unitId || '');
      setParent(existing.parent || '');
      setOwner(existing.owner);
      setGoalYear(existing.year);
      setKpi(existing.kpi || '');
      setBaseline(existing.baseline !== undefined && existing.baseline !== null ? String(existing.baseline) : '');
      setTarget(existing.target !== undefined && existing.target !== null ? String(existing.target) : '');
      setUnit(existing.unit || '');
      setStatus(existing.status);
      setDescription(existing.description || '');
      setPlanWhat(existing.planWhat || '');
      setResources(existing.resources || '');
      setPlanDue(existing.planDue || '');
      setEvaluation(existing.evaluation || '');
      setIsoRefs(existing.isoRefs || []);
      setRiskRefs(existing.riskRefs || '');
      setProcessRefs(existing.processRefs || '');
      setEvidenceRefs(existing.evidenceRefs || '');
    } else if (isNew) {
      const hasOrgGoals = goals.some((g) => g.level === 'Organization');
      const scopeUnitId = scope.startsWith(KPI_UNIT_SCOPE_PREFIX) ? scope.slice(KPI_UNIT_SCOPE_PREFIX.length) : '';
      const preferredUnitId =
        unitOptions.find((u) => u.id === scopeUnitId)?.id || (isDeptDir ? unitOptions[0]?.id || '' : '');
      const initKey = `new:${activeRole}:${year}:${hasOrgGoals ? 'hasOrg' : 'noOrg'}:${preferredUnitId}`;
      if (initializedNewKey.current !== initKey) {
        initializedNewKey.current = initKey;
        const defLevel = isDeptDir
          ? ASSIGNED_DEPARTMENT
          : hasOrgGoals
            ? 'Site: Uppsala'
            : 'Organization';
        const parents = permittedParents(goals, defLevel);
        setLevel(defLevel);
        setUnitId(defLevel === 'Organization' ? '' : preferredUnitId);
        setParent(defLevel === 'Organization' ? '' : parents[0]?.id || '');
        setOwner(user?.displayName || '');
        setGoalYear(year);
        setKpi('');
        setPlanDue('');
        setIsoRefs(enabledModules.iso ? ['req-9001-6.2'] : []);
      }
    }
  }, [existing, isNew, activeRole, isDeptDir, scope, year, goals, unitOptions, enabledModules.iso, user?.displayName]);

  const validParents = useMemo(() => permittedParents(goals, level, existing?.id), [goals, level, existing?.id]);

  const draftGoalForCheck: StrategicGoal = {
    ...(existing || {
      id: 'NEW',
      workspaceId: '',
      ownerUid: '',
      memberUids: [],
      approval: 'Draft',
      performance: 'Not measured',
      revision: 1,
    }),
    title,
    level,
    unitId: level === 'Organization' ? undefined : (unitId || existing?.unitId),
    parent: level === 'Organization' ? '' : parent,
    owner,
    year: goalYear,
    kpi,
    baseline: Number(baseline),
    target: Number(target),
    unit,
    status,
    description,
    planWhat,
    resources,
    planDue,
    evaluation,
    isoRefs,
    riskRefs,
    processRefs,
    evidenceRefs,
  };

  const planCheck = goalPlanCheck(draftGoalForCheck, kpis);
  const linkedCatchball = existing
    ? catchballs.find((c) => c.goal === existing.id && !['Approved', 'Cancelled'].includes(c.status))
    : undefined;

  if (!isNew && !existing) {
    return (
      <Card className="p-6 text-sm text-[var(--muted)]">
        {t('Goal not found.', 'Målet hittades inte.')}{' '}
        <button type="button" onClick={() => navigate('cascade')} className="text-teal-600 underline cursor-pointer">
          {t('Return to Goal Cascade', 'Tillbaka till målkaskaden')}
        </button>
      </Card>
    );
  }

  const toggleIsoRef = (reqId: string) => {
    setIsoRefs((prev) => (prev.includes(reqId) ? prev.filter((r) => r !== reqId) : [...prev, reqId]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingGoal) return;
    setSavingGoal(true);
    try {
      const parsedBaseline = Number(String(baseline).trim().replace(',', '.'));
      const parsedTarget = Number(String(target).trim().replace(',', '.'));
      const savedUnitId =
        existing && isDeptDir
          ? existing.unitId
          : level === 'Organization'
            ? undefined
            : unitId || existing?.unitId || undefined;
      const savedId = await saveGoal(existing?.id, {
        title,
        level: existing && isDeptDir ? existing.level : level,
        unitId: savedUnitId,
        parent: level === 'Organization' ? '' : parent,
        owner,
        year: goalYear,
        kpi,
        baseline: Number.isFinite(parsedBaseline) ? parsedBaseline : 0,
        target: Number.isFinite(parsedTarget) ? parsedTarget : 0,
        unit,
        status,
        description,
        planWhat,
        resources,
        planDue,
        evaluation,
        isoRefs,
        riskRefs,
        processRefs,
        evidenceRefs,
      });
      if (savedId && isNew) {
        navigate('goal', savedId);
      }
    } catch {
      // failMutation already surfaced toast and error banner
    } finally {
      setSavingGoal(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={isNew ? t('Create Strategic Goal', 'Skapa strategiskt mål') : `${existing?.id} · ${existing?.title}`}
        subtitle={
          existing
            ? `${tScope(existing.level)} · ${t('Revision', 'Revision')} v${existing.revision} · ${t('Approval', 'Godkännande')}: ${tStatus(existing.approval)}`
            : t(
                'Define a strategic objective linked to a measurable KPI and parent goal.',
                'Definiera ett strategiskt mål kopplat till en mätbar KPI och överordnat mål.'
              )
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {existing && enabledModules.catchball && linkedCatchball && activeRole !== 'Basic user' && (
              <button
                type="button"
                onClick={() => navigate('catchballitem', linkedCatchball.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                <MessageSquareMore className="w-3.5 h-3.5" />
                Catchball {linkedCatchball.id}
              </button>
            )}
            {existing && enabledModules.approvals && canEdit && existing.approval === 'Draft' && (
              <button
                type="button"
                onClick={() => submitGoal(existing.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {t('Submit for Approval', 'Skicka för godkännande')}
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <form onSubmit={handleSave} className="xl:col-span-2 space-y-5">
          <Card className="p-5 space-y-4">
            <h2 className="text-sm font-bold text-[var(--ink)]">{t('Strategic Definition & Hierarchy', 'Strategisk definition & hierarki')}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Goal Title', 'Måltitel')}</label>
                <input
                  type="text"
                  required
                  disabled={!canEdit}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
              {!canEdit && (
                <div
                  data-testid="goal-permission-notice"
                  className="sm:col-span-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
                >
                  {t(
                    'Read-only: only authorized leadership or a verified assigned unit director can modify this goal.',
                    'Skrivskyddad: endast behörig ledning eller verifierad ansvarig enhetschef kan ändra detta mål.'
                  )}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Organizational Level', 'Organisationsnivå')}</label>
                <select
                  data-testid="goal-level-select"
                  disabled={!canEdit || Boolean(existing && isDeptDir)}
                  value={level}
                  onChange={(e) => {
                    const nextLevel = e.target.value;
                    setLevel(nextLevel);
                    if (nextLevel === 'Organization') setUnitId('');
                    const nextValid = permittedParents(goals, nextLevel, existing?.id);
                    setParent(nextLevel === 'Organization' ? '' : nextValid[0]?.id || '');
                  }}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
                >
                  {selectableLevels.map((s) => (
                    <option key={s} value={s}>
                      {tScope(s)}
                    </option>
                  ))}
                  {existing && !selectableLevels.includes(existing.level) && (
                    <option value={existing.level}>{tScope(existing.level)}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Verified Unit (ID)', 'Verifierad enhet (ID)')}</label>
                <select
                  data-testid="goal-unit-select"
                  required={isDeptDir && level !== 'Organization'}
                  disabled={!canEdit || level === 'Organization' || Boolean(existing && isDeptDir)}
                  value={level === 'Organization' ? '' : unitId}
                  onChange={(e) => setUnitId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
                >
                  <option value="">
                    {level === 'Organization'
                      ? t('— Organization (no unit) —', '— Koncern (ingen enhet) —')
                      : isDeptDir
                        ? t('— Select assigned unit —', '— Välj tilldelad enhet —')
                        : t('— No unit ID (legacy) —', '— Inget enhets-ID (äldre mål) —')}
                  </option>
                  {unitOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.label} ({u.id})
                    </option>
                  ))}
                  {existing?.unitId && !unitOptions.some((u) => u.id === existing.unitId) && (
                    <option value={existing.unitId}>{existing.unitId}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)] mb-1">
                  <span>{t('Primary Parent Goal', 'Överordnat mål')}</span>
                  <HelpTip
                    title="Målhierarki (Organization → Site → Department)"
                    body="Primary Parent Goal styr den vertikala spårbarheten i Goal Cascade. Organization-mål är rotmål utan förälder, Site-mål väljer ett Organization-mål, och Department-mål väljer ett Site-mål."
                    note="Hierarkin i Goal Cascade är separat från påverkansstyrkan (● / ◐ / ○) som du ställer in mellan mål, initiativ och KPI:er i X-Matrix."
                    chapterId={3}
                  />
                </label>
                <select
                  disabled={!canEdit || level === 'Organization'}
                  value={level === 'Organization' ? '' : parent}
                  onChange={(e) => setParent(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
                >
                  {level === 'Organization' ? (
                    <option value="">{t('Root (Multi-Year Strategic Pillar)', 'Rotmål (Flerårig strategisk målpelare)')}</option>
                  ) : (
                    validParents.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id} · {p.title} ({tScope(p.level)})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Accountable Owner', 'Ansvarig ägare')}</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Horizon / Year', 'Horisont / År')}</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={goalYear}
                  onChange={(e) => setGoalYear(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)] tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-[var(--border)]">
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Linked KPI', 'Kopplad KPI')}</label>
                <select
                  disabled={!canEdit}
                  value={kpi}
                  onChange={(e) => {
                    setKpi(e.target.value);
                    const found = kpiById(kpis, e.target.value);
                    if (found) setUnit(found.unit);
                  }}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-2 text-xs text-[var(--ink)]"
                >
                  <option value="">{t('— No linked KPI —', '— Ingen kopplad KPI —')}</option>
                  {kpis.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.id} · {k.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Baseline', 'Nuläge (Baseline)')}</label>
                <input
                  type="number"
                  step="any"
                  disabled={!canEdit}
                  value={baseline}
                  onChange={(e) => setBaseline(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Target', 'Målvärde')}</label>
                <input
                  type="number"
                  step="any"
                  disabled={!canEdit}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Unit', 'Enhet')}</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs"
                />
              </div>
            </div>
          </Card>

          {/* ISO 6.2 Planning Card */}
          <Card className="p-5 space-y-4">
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-bold text-[var(--ink)]">{t('ISO 9001 / 14001 / 45001 Clause 6.2 Planning', 'ISO 9001 / 14001 / 45001 Avsnitt 6.2 Planering')}</h2>
              <HelpTip
                title="ISO 6.2 Planeringsfält"
                body="Enligt ISO 9001/14001/45001 avsnitt 6.2 ska varje kvalitets-, miljö- och arbetsmiljömål dokumentera vad som ska göras, vilka resurser som krävs, vem som ansvarar, när det ska vara klart samt hur resultatet utvärderas."
                note="Komplettera samtliga fält här samt länka minst en ISO-klausul och en KPI för att målet ska markeras som planeringsmässigt komplett."
                chapterId={10}
              />
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Description / Intent', 'Beskrivning / Syfte')}</label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('What will be done', 'Vad som ska göras')}</label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={planWhat}
                  onChange={(e) => setPlanWhat(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Resources Required', 'Resurser som krävs')}</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={resources}
                    onChange={(e) => setResources(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Target Completion Date', 'Måldatum för färdigställande')}</label>
                  <input
                    type="date"
                    disabled={!canEdit}
                    value={planDue}
                    onChange={(e) => setPlanDue(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('How results will be evaluated', 'Hur resultatet ska utvärderas')}</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={evaluation}
                  onChange={(e) => setEvaluation(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Risk References', 'Riskreferenser')}</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={riskRefs}
                    onChange={(e) => setRiskRefs(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Process References', 'Processreferenser')}</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={processRefs}
                    onChange={(e) => setProcessRefs(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--muted)] mb-1">{t('Evidence Doc Refs', 'Bevis- / dokumentreferenser')}</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={evidenceRefs}
                    onChange={(e) => setEvidenceRefs(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs"
                  />
                </div>
              </div>
            </div>
          </Card>

          {/* ISO References Grid (when ISO module is enabled) + Save Footer */}
          <Card className="p-5 space-y-3">
            {enabledModules.iso && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[var(--ink)]">{t('Linked ISO Standard Clauses', 'Kopplade ISO-krav')} ({isoRefs.length})</h2>
                  <input
                    type="text"
                    value={isoSearch}
                    onChange={(e) => setIsoSearch(e.target.value)}
                    placeholder={t('Filter clauses...', 'Filtrera kravpunkter...')}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1 text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto">
                  {isoStandards.flatMap((std) =>
                    std.requirements
                      .filter((r) => !isoSearch.trim() || `${std.code} ${r.number} ${r.title}`.toLowerCase().includes(isoSearch.toLowerCase()))
                      .map((r) => {
                        const checked = isoRefs.includes(r.id);
                        return (
                          <label
                            key={r.id}
                            className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs cursor-pointer ${
                              checked
                                ? 'border-teal-500 bg-teal-50/50 dark:bg-teal-950/40'
                                : 'border-[var(--border)] bg-[var(--bg)]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={!canEdit}
                              checked={checked}
                              onChange={() => toggleIsoRef(r.id)}
                              className="mt-0.5"
                            />
                            <span>
                              <strong className="font-mono">{std.code} §{r.number}</strong> · {r.title}
                            </span>
                          </label>
                        );
                      })
                  )}
                </div>
              </>
            )}

            {canEdit && (
              <div className={`${enabledModules.iso ? 'pt-3 border-t border-[var(--border)]' : ''} flex justify-end gap-2`}>
                <button
                  type="submit"
                  disabled={savingGoal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingGoal
                    ? t('Saving...', 'Sparar...')
                    : existing
                      ? enabledModules.approvals
                        ? t('Save Changes (New Revision if Approved)', 'Spara ändringar (ny revision om godkänt)')
                        : t('Save Changes', 'Spara ändringar')
                      : t('Create Strategic Goal', 'Skapa strategiskt mål')}
                </button>
              </div>
            )}
          </Card>
        </form>

        {/* Right Side Checklist + Blockers */}
        <div className="space-y-4">
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <h2 className="text-sm font-bold text-[var(--ink)]">{t('ISO Readiness Checklist', 'ISO-planeringschecklista')}</h2>
                <HelpTip
                  title="ISO Ready ≠ Verifierad ISO-efterlevnad"
                  body="Checklistan kontrollerar att alla obligatoriska planeringsfält enligt avsnitt 6.2 är ifyllda (8 fält + överordnat mål för Site/Department)."
                  note="Status 'Ready' betyder komplett planeringsunderlag — faktisk ISO-efterlevnad kräver mätta KPI-utfall, dokumenterade PDCA-beslut och spårbara revisionsbevis."
                  chapterId={10}
                  align="right"
                />
              </div>
              <StatusBadge label={planCheck.ready ? 'Ready' : 'Incomplete'} tone={planCheck.ready ? 'green' : 'amber'} />
            </div>
            <div className="space-y-1.5">
              {planCheck.checks.map((c) => (
                <div key={c.key} className="flex items-center gap-2 text-xs">
                  <CheckCircle2 className={`w-4 h-4 shrink-0 ${c.ok ? 'text-emerald-600' : 'text-[var(--muted)] opacity-40'}`} />
                  <span className={c.ok ? 'text-[var(--ink)]' : 'text-[var(--muted)]'}>{c.label}</span>
                </div>
              ))}
            </div>
          </Card>

          {existing && <BlockerSection targetType="goal" targetId={existing.id} />}
        </div>
      </div>
    </div>
  );
};

export const StrategyA3Page: React.FC = () => {
  const { scope, year, goals, kpis, initiatives, relations, plans, isoStandards, activeRole, domainSnapshot, navigate } = useWorkspace();
  const { t, tScope, tStatus } = useLanguage();
  const orgGoals = goals.filter(
    (g) => g.level === 'Organization' && visibleToRole(g, activeRole) && isGoalActiveInYear(g, year)
  );
  const annualGoals = roleVisibleGoals(goals, scope, activeRole, year).filter((g) => g.level !== 'Organization');
  const activePlan = plans.find((p) => p.scope === scope) || plans[0];
  const exceptions = initiatives.filter(
    (i) =>
      visibleInitiative(i, goals, activeRole) &&
      isInitiativeActiveInYear(i, goals, year, relations) &&
      (scope === 'Organization' || annualGoals.some((g) => initiativeLinkedToGoal(i, g.id, relations)))
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t('One-Page Strategy A3 Summary', 'Strategi-A3 · Ensidessammanfattning')}
        subtitle={`${t('Printable Hoshin Kanri alignment sheet for', 'Utskrivbart Hoshin Kanri-blad för')} ${tScope(scope)} (${year}).`}
        actions={
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer no-print"
          >
            <Printer className="w-3.5 h-3.5" />
            {t('Print A3 Landscape', 'Skriv ut A3 (liggande)')}
          </button>
        }
      />

      <ScopeBar />

      <div className="a3-sheet rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border)]">
          <div>
            <div className="text-[11px] font-mono font-bold uppercase text-teal-600 dark:text-teal-400">
              SafeQMS Strategy A3 · {tScope(scope)} · {t('Horizon', 'Horisont')} {year}
            </div>
            <h2 className="text-lg font-bold text-[var(--ink)]">{activePlan?.name || t('Annual Strategy Alignment', 'Årlig strategiförankring')}</h2>
          </div>
          <div className="text-xs text-[var(--muted)]">
            {t('Owner', 'Ägare')}: <strong className="text-[var(--ink)]">{activePlan?.owner?.trim() || t('Not specified', 'Ej angivet')}</strong> · Rev v{activePlan?.revision || 1}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="a3-box rounded-xl border border-[var(--border)] p-4 space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
              01 · {t('Strategic Breakthrough Pillars', 'Strategiska genombrottsmål')}
            </div>
            {orgGoals.map((g) => (
              <div key={g.id} className="text-xs border-b border-[var(--border)] pb-2 last:border-0 last:pb-0">
                <div className="font-bold text-[var(--ink)]">
                  <span className="font-mono text-[var(--muted)] mr-1.5">{g.id}</span>
                  {g.title}
                </div>
                <div className="text-[11px] text-[var(--muted)]">
                  {isoShort(isoStandards, g)} · {t('Target', 'Mål')} {g.target} {g.unit}
                </div>
              </div>
            ))}
          </div>

          <div className="a3-box rounded-xl border border-[var(--border)] p-4 space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
              02 · {t('Deployed Annual Objectives', 'Nedbrutna årsmål')} ({annualGoals.length})
            </div>
            {annualGoals.map((g) => {
              const linkedKpi = kpiById(kpis, g.kpi);
              const st = computeKpiStatus(linkedKpi);
              const cmp = evaluateGoalKpiComparison({
                goal: g,
                kpi: linkedKpi,
                activePlanYear: year,
                sharingGoals: linkedKpi ? goals.filter((other) => visibleToRole(other, activeRole) && other.kpi === linkedKpi.id) : [],
              });
              return (
                <div key={g.id} className="flex items-center justify-between gap-2 text-xs border-b border-[var(--border)] pb-2 last:border-0 last:pb-0">
                  <div>
                    <button
                      type="button"
                      onClick={() => navigate('goal', g.id)}
                      className="font-semibold text-[var(--ink)] hover:underline text-left cursor-pointer"
                    >
                      <span className="font-mono text-[var(--muted)] mr-1">{g.id}</span>
                      {g.title}
                    </button>
                    <div className="text-[11px] text-[var(--muted)]">{tScope(g.level)} · {g.owner}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-bold">
                      {!cmp.comparable ? `${t('Target', 'Mål')} ${g.target} ${g.unit}` : `${st.actual ?? '—'} / ${g.target} ${g.unit}`}
                    </div>
                    <div className="text-[10px] text-[var(--muted)]">
                      {!cmp.comparable
                        ? t(cmp.statusLabelEn || 'Not comparable', cmp.statusLabelSv || 'Ej jämförbar')
                        : tStatus(st.label)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="a3-box rounded-xl border border-[var(--border)] p-4 space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
              03 · {t('Priority Initiatives & Bottlenecks', 'Prioriterade initiativ & flaskhalsar')}
            </div>
            {exceptions.map((i) => (
              <div key={i.id} className="flex items-center justify-between gap-2 text-xs border-b border-[var(--border)] pb-1.5 last:border-0">
                <div className="min-w-0 truncate">
                  <span className="font-mono text-[var(--muted)] mr-1">{i.id}</span>
                  <span className="font-semibold">{i.title}</span>
                </div>
                <span className="font-mono font-bold tabular-nums shrink-0">
                  {i.progress}% · {tStatus(i.status)}
                </span>
              </div>
            ))}
          </div>

          <div className="a3-box rounded-xl border border-[var(--border)] p-4 space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
              04 · {t('PDCA Governance Cadence', 'PDCA-styrningskadens')} ({domainSnapshot.reviews.length} {t('Reviews', 'genomgångar')})
            </div>
            <p className="text-xs text-[var(--muted)]">
              {t(
                'Monthly Bowling Chart deviations trigger root-cause A3 analysis and Catchball resource calibration during Site & Group PDCA Reviews.',
                'Avvikelser i månatliga Bowling Charts triggar A3-rotårsaksanalys och resurskalibrering via Catchball vid anläggnings- och koncerngemensamma PDCA-genomgångar.'
              )}
            </p>
            <div className="space-y-1.5">
              {domainSnapshot.reviews.map((r) => (
                <div key={r.id} className="text-xs">
                  <strong className="font-mono">{r.id}</strong> · {r.title} ({r.date}) ·{' '}
                  {r.decisions.filter((d) => d.status === 'Open').length} {t('open actions', 'öppna beslut')}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
