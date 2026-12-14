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
import { computeKpiStatus, roleCan, visibleProject, visibleToRole } from './syncEngine';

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
  kpiId?: string;
  kpiName?: string;
  unit: string;
  actual: number | null;
  target: number | null;
  canReportKpi: boolean;
  reportActionLabel: string | null;
}

const SV_MONTHS_LOWER = [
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

const EN_MONTHS_LOWER = [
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
  return { text: lang === 'sv' ? 'Ej mätt ännu' : 'Not measured yet', tone: 'neutral' };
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
  lang?: 'sv' | 'en';
}): BasicGoalContextItem[] {
  const { goals, kpis, initiatives, currentMonthIdx, lang = 'sv' } = params;
  const kpiMap = new Map<string, KpiMetric>();
  for (const k of kpis) {
    kpiMap.set(k.id, k);
  }

  const safeMonthIdx = Math.max(0, Math.min(11, currentMonthIdx));
  const monthLabel = lang === 'sv' ? SV_MONTHS_LOWER[safeMonthIdx] : EN_MONTHS_LOWER[safeMonthIdx];

  const visibleGoals = goals.filter((g) => visibleToRole(g, 'Basic user'));

  return visibleGoals.map((g) => {
    const kpi = g.kpi ? kpiMap.get(g.kpi) : undefined;
    const kpiStatus = kpi ? computeKpiStatus(kpi) : null;
    const perf: 'On track' | 'At risk' | 'Off track' | 'Not measured' = kpiStatus
      ? kpiStatus.label
      : g.performance || 'Not measured';
    const { text: statusText, tone: statusTone } = formatGoalPerformanceText(perf, lang);

    const actual = kpiStatus && kpiStatus.actual !== undefined ? kpiStatus.actual : null;
    const target =
      kpiStatus && kpiStatus.target !== undefined
        ? kpiStatus.target
        : g.target !== undefined
          ? g.target
          : null;
    const unit = kpi?.unit || g.unit || '';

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
      kpiId: kpi?.id,
      kpiName: kpi?.name,
      unit,
      actual,
      target,
      canReportKpi,
      reportActionLabel,
    };
  });
}
