import {
  ASSIGNED_DEPARTMENT,
  ASSIGNED_SITE,
  Initiative,
  KpiMetric,
  ProjectA3,
  ProjectTask,
  PulseCard,
  StrategicGoal,
} from '../types/safeqms';
import { roleCan, visibleProject, visibleToRole } from './syncEngine';
import {
  evaluateGoalKpiComparison,
  formatMonthName,
  formatPeriodLabel,
  getKpiPeriodSummary,
  GoalKpiComparisonIssue,
} from './reportingPeriod';

export type BasicWorkItemKind = 'task' | 'pulseCard';
export type BasicWorkActionKind = 'completeTask' | 'openPulseCard';
export type BasicStatusTone = 'overdue' | 'active' | 'neutral' | 'escalated';

export interface BasicWorkItem {
  kind: BasicWorkItemKind;
  id: string;
  title: string;
  contextLabel: string;
  due: string;
  isOverdue: boolean;
  statusText: string;
  statusTone: BasicStatusTone;
  actionKind: BasicWorkActionKind;
  targetRoute: 'project' | 'daily';
  targetId: string;
  rawStatus: string;
}

export interface BasicGoalContextItem {
  id: string;
  title: string;
  level: string;
  statusText: string;
  statusTone: 'ok' | 'warn' | 'bad' | 'neutral';
  comparable: boolean;
  comparisonIssue: GoalKpiComparisonIssue | null;
  comparisonDetail: string | null;
  kpiId?: string;
  kpiName?: string;
  unit: string;
  actual: number | null;
  target: number | null;
  selectedMonthIndex: number;
  periodLabel: string;
  canReportKpi: boolean;
  reportActionLabel: string | null;
}

export function formatGoalPerformanceText(
  perf: 'On track' | 'At risk' | 'Off track' | 'Not measured',
  lang: 'sv' | 'en' = 'sv'
): { text: string; tone: 'ok' | 'warn' | 'bad' | 'neutral' } {
  if (perf === 'On track') {
    return { text: lang === 'sv' ? 'Enligt plan' : 'On track', tone: 'ok' };
  }
  if (perf === 'At risk') {
    return { text: lang === 'sv' ? 'Behöver fokus' : 'Needs focus', tone: 'warn' };
  }
  if (perf === 'Off track') {
    return { text: lang === 'sv' ? 'Efter plan' : 'Off track', tone: 'bad' };
  }
  return { text: lang === 'sv' ? 'Ej mätt' : 'Not measured', tone: 'neutral' };
}

export function buildBasicWorkItems(params: {
  tasks: ProjectTask[];
  pulseCards: PulseCard[];
  projects: ProjectA3[];
  goals: StrategicGoal[];
  initiatives: Initiative[];
  dailyBoardEnabled: boolean;
  today: string;
  lang?: 'sv' | 'en';
}): BasicWorkItem[] {
  const {
    tasks,
    pulseCards,
    projects,
    goals,
    initiatives,
    dailyBoardEnabled,
    today,
    lang = 'sv',
  } = params;

  const projectMap = new Map<string, ProjectA3>();
  for (const p of projects) {
    projectMap.set(p.id, p);
  }

  const items: BasicWorkItem[] = [];

  for (const tk of tasks) {
    if (tk.status === 'Done') continue;
    if (!roleCan('Basic user', 'taskOwn', tk, { goals, initiatives })) continue;
    const proj = projectMap.get(tk.project);
    if (!proj) continue;
    if (!visibleProject(proj, initiatives, goals, 'Basic user')) continue;

    const due = (tk.due || '').trim();
    const isOverdue = Boolean(due && due < today);
    const statusText = isOverdue
      ? lang === 'sv'
        ? 'Försenad'
        : 'Overdue'
      : tk.status === 'In progress'
        ? lang === 'sv'
          ? 'Pågår'
          : 'In progress'
        : lang === 'sv'
          ? 'Att göra'
          : 'To do';

    items.push({
      kind: 'task',
      id: tk.id,
      title: tk.title,
      contextLabel: proj.title,
      due,
      isOverdue,
      statusText,
      statusTone: isOverdue ? 'overdue' : tk.status === 'In progress' ? 'active' : 'neutral',
      actionKind: 'completeTask',
      targetRoute: 'project',
      targetId: proj.id,
      rawStatus: tk.status,
    });
  }

  if (dailyBoardEnabled) {
    for (const card of pulseCards) {
      if (card.status === 'Done') continue;
      const relevant =
        card.owner === 'Team Leader' ||
        card.scope === ASSIGNED_DEPARTMENT ||
        card.scope === ASSIGNED_SITE;
      if (!relevant) continue;

      const due = (card.due || '').trim();
      const isOverdue = Boolean(due && due < today);
      const statusText = isOverdue
        ? lang === 'sv'
          ? 'Försenad'
          : 'Overdue'
        : card.status === 'Escalated'
          ? lang === 'sv'
            ? 'Eskalerad'
            : 'Escalated'
          : lang === 'sv'
            ? 'Pågår'
            : 'Team action';

      items.push({
        kind: 'pulseCard',
        id: card.id,
        title: card.title,
        contextLabel: lang === 'sv' ? 'Pulskort' : 'Pulse card',
        due,
        isOverdue,
        statusText,
        statusTone: isOverdue ? 'overdue' : card.status === 'Escalated' ? 'escalated' : 'active',
        // Pulse cards are ALWAYS opened in their detail view, never closed directly from this list.
        actionKind: 'openPulseCard',
        targetRoute: 'daily',
        targetId: card.id,
        rawStatus: card.status,
      });
    }
  }

  // Deterministic ordering:
  // 1) Overdue first (oldest due date first)
  // 2) Upcoming next (nearest due date first)
  // 3) Undated last
  // 4) Stable tie-breaker: task before pulse card, then title/id
  items.sort((a, b) => {
    const bucket = (x: BasicWorkItem) => {
      if (x.isOverdue) return 0;
      if (x.due) return 1;
      return 2;
    };
    const ba = bucket(a);
    const bb = bucket(b);
    if (ba !== bb) return ba - bb;
    if (a.due && b.due && a.due !== b.due) {
      return a.due.localeCompare(b.due);
    }
    if (a.kind !== b.kind) return a.kind === 'task' ? -1 : 1;
    return a.id.localeCompare(b.id);
  });

  return items;
}

export function buildBasicGoalContext(params: {
  goals: StrategicGoal[];
  kpis: KpiMetric[];
  initiatives: Initiative[];
  currentMonthIdx: number;
  activePlanYear?: string;
  lang?: 'sv' | 'en';
}): BasicGoalContextItem[] {
  const { goals, kpis, initiatives, currentMonthIdx, activePlanYear = '', lang = 'sv' } = params;
  const kpiMap = new Map<string, KpiMetric>();
  for (const k of kpis) {
    kpiMap.set(k.id, k);
  }

  const safeMonthIdx = Math.max(0, Math.min(11, Math.trunc(currentMonthIdx)));
  const monthLabel = formatMonthName(safeMonthIdx, lang, false);
  const periodLabel = activePlanYear
    ? formatPeriodLabel(activePlanYear, safeMonthIdx, lang, false)
    : monthLabel;

  const visibleGoals = goals.filter((g) => visibleToRole(g, 'Basic user'));
  const goalsByKpiId = new Map<string, StrategicGoal[]>();
  for (const g of visibleGoals) {
    if (!g.kpi) continue;
    const list = goalsByKpiId.get(g.kpi) || [];
    list.push(g);
    goalsByKpiId.set(g.kpi, list);
  }

  return visibleGoals.map((g) => {
    const kpi = g.kpi ? kpiMap.get(g.kpi) : undefined;
    const sharingGoals = g.kpi ? goalsByKpiId.get(g.kpi) || [g] : [];
    const comparison = evaluateGoalKpiComparison({
      goal: g,
      kpi,
      activePlanYear,
      sharingGoals,
    });

    let statusText: string;
    let statusTone: 'ok' | 'warn' | 'bad' | 'neutral';
    let actual: number | null;
    let target: number | null;
    let unit: string;

    if (kpi && !comparison.comparable) {
      statusText =
        (lang === 'sv' ? comparison.statusLabelSv : comparison.statusLabelEn) ||
        (lang === 'sv' ? 'Ej jämförbar' : 'Not comparable');
      statusTone = comparison.unitMismatch ? 'warn' : 'neutral';
      actual = null;
      target = g.target !== undefined ? g.target : null;
      unit = g.unit || '';
    } else if (!kpi && comparison.multiYearHorizon) {
      statusText =
        lang === 'sv'
          ? `Strategiskt (${comparison.goalPeriodLabel || 'flerårigt'})`
          : `Strategic (${comparison.goalPeriodLabel || 'multi-year'})`;
      statusTone = 'neutral';
      actual = null;
      target = g.target !== undefined ? g.target : null;
      unit = g.unit || '';
    } else if (!kpi) {
      // No linked KPI: never display stale/false colored performance status from legacy goal fields.
      statusText = lang === 'sv' ? 'Ingen KPI kopplad' : 'No KPI linked';
      statusTone = 'neutral';
      actual = null;
      target = g.target !== undefined ? g.target : null;
      unit = g.unit || '';
    } else {
      // Strictly evaluate KPI at the explicit selected month — never fall back to last measured month.
      const periodSummary = getKpiPeriodSummary(kpi, safeMonthIdx);
      const formatted = formatGoalPerformanceText(periodSummary.selectedStatus.label, lang);
      statusText = formatted.text;
      statusTone = formatted.tone;
      actual = periodSummary.selectedActual;
      target =
        periodSummary.selectedTarget !== null
          ? periodSummary.selectedTarget
          : g.target !== undefined
            ? g.target
            : null;
      unit = kpi.unit || g.unit || '';
    }

    const canReportKpi = Boolean(
      kpi && roleCan('Basic user', 'kpiWrite', kpi, { goals, initiatives })
    );
    const plainKpiName = kpi ? kpi.name.trim() : '';
    const lowerKpiName = plainKpiName
      ? plainKpiName.charAt(0).toLowerCase() + plainKpiName.slice(1)
      : '';
    const reportActionLabel =
      canReportKpi && lowerKpiName
        ? lang === 'sv'
          ? `Rapportera ${lowerKpiName} för ${monthLabel}`
          : `Report ${lowerKpiName} for ${monthLabel}`
        : null;

    return {
      id: g.id,
      title: g.title,
      level: g.level,
      statusText,
      statusTone,
      comparable: comparison.comparable,
      comparisonIssue: comparison.issue,
      comparisonDetail:
        !comparison.comparable && comparison.issue !== 'no_kpi'
          ? lang === 'sv'
            ? comparison.detailSv
            : comparison.detailEn
          : null,
      kpiId: kpi?.id,
      kpiName: kpi?.name,
      unit,
      actual,
      target,
      selectedMonthIndex: safeMonthIdx,
      periodLabel,
      canReportKpi,
      reportActionLabel,
    };
  });
}
