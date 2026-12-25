// Shared explicit reporting period & KPI measurement service.
// Reused by MyFocusPage, GoalsKpisHubPage, XMatrixPage, and KpisPage so every view
// displays identical period, target, actual, and status values without hardcoded months.

import type { KpiMetric } from '../types/safeqms';
import type { AppLanguage } from '../context/LanguageContext';

export interface ReportingPeriod {
  year: string;
  monthIndex: number; // 0 = Jan ... 11 = Dec
}

/** Initial explicit reporting period for the local 2027 example workspace (Feb 2027). */
export const DEFAULT_EXAMPLE_PERIOD: ReportingPeriod = {
  year: '2027',
  monthIndex: 1,
};

const MIN_DYNAMIC_YEAR = 1900;
const MAX_DYNAMIC_YEAR = 2200;
const MAX_EXPANDED_SPAN = 50;

export function getCurrentCalendarYear(now?: Date): string {
  return String((now ?? new Date()).getFullYear());
}

export function getCurrentYearMonth(now?: Date): string {
  const d = now ?? new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function isReasonableFourDigitYear(raw: string): boolean {
  if (!/^\d{4}$/.test(raw)) return false;
  const n = Number(raw);
  return n >= MIN_DYNAMIC_YEAR && n <= MAX_DYNAMIC_YEAR;
}

export function expandYearRange(startYear: number, endYear: number): string[] {
  if (
    !Number.isInteger(startYear) ||
    !Number.isInteger(endYear) ||
    startYear < MIN_DYNAMIC_YEAR ||
    endYear > MAX_DYNAMIC_YEAR ||
    endYear < startYear
  ) {
    return [];
  }
  const cappedEnd = Math.min(endYear, startYear + MAX_EXPANDED_SPAN);
  const out: string[] = [];
  for (let y = startYear; y <= cappedEnd; y++) {
    out.push(String(y));
  }
  return out;
}

/**
 * Extracts all 4-digit years represented by a year or multi-year period string
 * (e.g. "2027" -> ["2027"], "2027–2030" -> ["2027", "2028", "2029", "2030"]).
 */
export function extractYearsFromPeriodString(raw?: string | null): string[] {
  const s = (raw || '').trim();
  if (!s) return [];
  const rangeMatch = s.match(/(\d{4})\s*[–\-]\s*(\d{4})/);
  if (rangeMatch) {
    const start = Number(rangeMatch[1]);
    const end = Number(rangeMatch[2]);
    if (end >= start) return expandYearRange(start, end);
    return [rangeMatch[1], rangeMatch[2]].filter(isReasonableFourDigitYear);
  }
  const matches = s.match(/\d{4}/g);
  if (!matches) return [];
  return Array.from(new Set(matches.filter(isReasonableFourDigitYear)));
}

export function isFutureYear(targetYear: string | null | undefined, now?: Date): boolean {
  const clean = (targetYear || '').trim();
  if (!isReasonableFourDigitYear(clean)) return false;
  return Number(clean) > Number(getCurrentCalendarYear(now));
}

export function resolveFourDigitYearOrCurrent(
  rawYear?: string | null,
  fallbackYear?: string | null,
  now?: Date
): string {
  const fromRaw = extractYearsFromPeriodString(rawYear);
  if (fromRaw.length > 0) return fromRaw[0];
  const fromFallback = extractYearsFromPeriodString(fallbackYear);
  if (fromFallback.length > 0) return fromFallback[0];
  return getCurrentCalendarYear(now);
}

/**
 * Default plan end-date (`YYYY-12-31`) derived from the last year in the given
 * year/period string (e.g. "2027–2029" -> "2029-12-31", "2035" -> "2035-12-31").
 */
export function getDefaultPlanDueDate(
  periodOrYear?: string | null,
  fallbackYear?: string | null,
  now?: Date
): string {
  const extracted = extractYearsFromPeriodString(periodOrYear);
  if (extracted.length > 0) {
    return `${extracted[extracted.length - 1]}-12-31`;
  }
  const fallback = resolveFourDigitYearOrCurrent(fallbackYear, null, now);
  return `${fallback}-12-31`;
}

/**
 * Default Catchball deadline derived from the target year or current date:
 * - For the current calendar year (or unspecified): today + 14 days (YYYY-MM-DD).
 * - For any other explicit year (e.g. 2027 or 2035): `${year}-03-15`.
 */
export function getDefaultCatchballDueDate(
  targetYear?: string | null,
  now?: Date
): string {
  const ref = now ?? new Date();
  const currentYear = String(ref.getFullYear());
  const extracted = extractYearsFromPeriodString(targetYear);
  const chosenYear = extracted[0] || currentYear;
  if (chosenYear === currentYear) {
    return new Date(ref.getTime() + 14 * 86400000).toISOString().slice(0, 10);
  }
  return `${chosenYear}-03-15`;
}

export interface BuildAvailableYearsParams {
  now?: Date;
  selectedYear?: string | null;
  workspaceYear?: string | null;
  goals?: ReadonlyArray<{ year?: string | null; endYear?: string | null; planDue?: string | null }>;
  kpis?: ReadonlyArray<{
    year?: string | null;
    availableSeriesYears?: ReadonlyArray<string> | null;
    values?: ReadonlyArray<number | null | undefined>;
  }>;
  plans?: ReadonlyArray<{ period?: string | null }>;
  safetyCross?: ReadonlyArray<{ month?: string | null }>;
  extraYears?: ReadonlyArray<string | null | undefined>;
  futureHorizonYears?: number;
}

/**
 * Builds the sorted, deduplicated dynamic list of selectable years across the goal module:
 * - Current calendar year + short rolling planning horizon (`futureHorizonYears`, default 2)
 * - Selected year and workspace year
 * - Every year covered by goal periods (`year` + `endYear`, expanding multi-year ranges) and `planDue`
 * - Every year with actual KPI history (`year`, `availableSeriesYears`) or Safety Cross entries
 * - Any years inside strategy plans (`period`) and caller-provided custom planning years (e.g. 2035)
 */
export function buildAvailableYears(params: BuildAvailableYearsParams): string[] {
  const yearSet = new Set<string>();
  const currentNum = Number(getCurrentCalendarYear(params.now));
  const horizon = Math.max(0, Math.min(20, Math.trunc(params.futureHorizonYears ?? 2)));
  for (let offset = 0; offset <= horizon; offset++) {
    yearSet.add(String(currentNum + offset));
  }

  const addRaw = (raw?: string | null) => {
    for (const y of extractYearsFromPeriodString(raw)) yearSet.add(y);
  };

  addRaw(params.selectedYear);
  addRaw(params.workspaceYear);
  const wsYears = extractYearsFromPeriodString(params.workspaceYear);
  if (wsYears.length === 1) {
    const wsNum = Number(wsYears[0]);
    for (let offset = 1; offset <= horizon; offset++) {
      const next = String(wsNum + offset);
      if (isReasonableFourDigitYear(next)) yearSet.add(next);
    }
  }

  if (params.goals) {
    for (const g of params.goals) {
      const startYears = extractYearsFromPeriodString(g.year);
      const endYears = extractYearsFromPeriodString(g.endYear);
      for (const y of startYears) yearSet.add(y);
      for (const y of endYears) yearSet.add(y);
      if (startYears.length > 0 && endYears.length > 0) {
        const startNum = Number(startYears[0]);
        const endNum = Number(endYears[endYears.length - 1]);
        if (endNum >= startNum) {
          for (const y of expandYearRange(startNum, endNum)) yearSet.add(y);
        }
      }
      if (g.planDue && /^\d{4}-\d{2}-\d{2}$/.test(g.planDue.trim())) {
        const dueYr = g.planDue.trim().slice(0, 4);
        if (isReasonableFourDigitYear(dueYr)) yearSet.add(dueYr);
      }
    }
  }

  if (params.kpis) {
    for (const k of params.kpis) {
      const hasValues =
        Array.isArray(k.values) &&
        k.values.some((v) => v !== null && v !== undefined && Number.isFinite(Number(v)));
      if (k.year && (hasValues || isReasonableFourDigitYear(k.year.trim()))) {
        addRaw(k.year);
      }
      if (Array.isArray(k.availableSeriesYears)) {
        for (const sy of k.availableSeriesYears) addRaw(sy);
      }
    }
  }

  if (params.plans) {
    for (const p of params.plans) addRaw(p.period);
  }

  if (params.safetyCross) {
    for (const s of params.safetyCross) {
      const m = (s.month || '').trim();
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) {
        const yr = m.slice(0, 4);
        if (isReasonableFourDigitYear(yr)) yearSet.add(yr);
      }
    }
  }

  if (params.extraYears) {
    for (const y of params.extraYears) addRaw(y);
  }

  return Array.from(yearSet).sort();
}

export type GoalYearRelation = 'active' | 'historical' | 'future' | 'unrecorded';

/**
 * Classifies a goal relative to the explicitly selected strategy year.
 * - Multi-year / strategic goals (range in `year` like "2027–2029", or `endYear` > `year`):
 *   active when `selectedYear` falls inclusively inside `[startYear, endYear]`.
 * - Single-year annual goals: active ONLY when their explicit 4-digit year equals `selectedYear`.
 * - Goals without any valid 4-digit year (undated legacy records): `'unrecorded'` (kept visible).
 */
export function classifyGoalYearRelation(
  goal: { horizon?: string | null; year?: string | null; endYear?: string | null },
  selectedYear?: string | null
): GoalYearRelation {
  const targetClean = (selectedYear || '').trim();
  if (!isReasonableFourDigitYear(targetClean)) return 'active';
  const targetNum = Number(targetClean);

  const startYears = extractYearsFromPeriodString(goal.year);
  const endYears = extractYearsFromPeriodString(goal.endYear);
  const all = [...startYears, ...endYears].map(Number).filter(Number.isFinite);
  if (all.length === 0) return 'unrecorded';

  const isMultiYear =
    goal.horizon === 'strategic' ||
    startYears.length > 1 ||
    (startYears.length > 0 && endYears.length > 0 && endYears[endYears.length - 1] !== startYears[0]);

  if (isMultiYear) {
    const minY = Math.min(...all);
    const maxY = Math.max(...all);
    if (targetNum < minY) return 'future';
    if (targetNum > maxY) return 'historical';
    return 'active';
  }

  const singleYear = startYears.length > 0 ? Number(startYears[0]) : Number(endYears[0]);
  if (singleYear === targetNum) return 'active';
  return singleYear < targetNum ? 'historical' : 'future';
}

/**
 * Returns true when a goal belongs in the active view for `selectedYear`.
 * Annual goals match only their exact year; multi-year strategic goals match within [startYear, endYear];
 * undated legacy goals remain visible so no legacy data disappears silently.
 */
export function isGoalActiveInYear(
  goal: { horizon?: string | null; year?: string | null; endYear?: string | null },
  selectedYear?: string | null
): boolean {
  const rel = classifyGoalYearRelation(goal, selectedYear);
  return rel === 'active' || rel === 'unrecorded';
}

/**
 * Returns true when an initiative belongs in the active view for `selectedYear`.
 * Checks both primary `initiative.goal` and matrix relations linking to goals:
 * - If linked to at least one existing goal: active iff at least one linked goal is active in `selectedYear`.
 * - If unlinked (no matching goal record): remains visible so orphaned initiatives are never hidden silently.
 */
export function isInitiativeActiveInYear(
  initiative: { id: string; goal?: string | null },
  allGoals: ReadonlyArray<{ id: string; horizon?: string | null; year?: string | null; endYear?: string | null }>,
  selectedYear?: string | null,
  relations?: ReadonlyArray<{ from: string; to: string }>
): boolean {
  const targetClean = (selectedYear || '').trim();
  if (!isReasonableFourDigitYear(targetClean)) return true;

  const goalByIdMap = new Map(allGoals.map((g) => [g.id, g]));
  const linkedGoalIds = new Set<string>();
  if (initiative.goal && goalByIdMap.has(initiative.goal)) {
    linkedGoalIds.add(initiative.goal);
  }
  if (relations) {
    for (const r of relations) {
      if (r.from === initiative.id && goalByIdMap.has(r.to)) {
        linkedGoalIds.add(r.to);
      } else if (r.to === initiative.id && goalByIdMap.has(r.from)) {
        linkedGoalIds.add(r.from);
      }
    }
  }
  if (linkedGoalIds.size === 0) return true;
  for (const gId of linkedGoalIds) {
    const g = goalByIdMap.get(gId);
    if (g && isGoalActiveInYear(g, targetClean)) return true;
  }
  return false;
}

/**
 * Returns true when a KPI belongs in the active view for `selectedYear`.
 * - Active if linked to at least one goal active in `selectedYear`.
 * - Otherwise, if KPI carries an explicit 4-digit year, active iff it matches `selectedYear`.
 * - Otherwise (undated KPI), active only when not exclusively tied to out-of-year goals.
 */
export function isKpiActiveInYear(params: {
  kpi: { id: string; year?: string | null };
  activeGoals: ReadonlyArray<{ id: string; kpi?: string | null }>;
  allGoals: ReadonlyArray<{ id: string; kpi?: string | null }>;
  selectedYear?: string | null;
}): boolean {
  const { kpi, activeGoals, allGoals, selectedYear } = params;
  const targetClean = (selectedYear || '').trim();
  if (!isReasonableFourDigitYear(targetClean)) return true;

  if (activeGoals.some((g) => g.kpi === kpi.id)) return true;

  const kpiYearClean = (kpi.year || '').trim();
  if (isReasonableFourDigitYear(kpiYearClean)) {
    return kpiYearClean === targetClean;
  }

  const hasAnyLinkedGoal = allGoals.some((g) => g.kpi === kpi.id);
  return !hasAnyLinkedGoal;
}


export const MONTH_NAMES_EN = [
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
] as const;

export const MONTH_NAMES_SV = [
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
] as const;

export const MONTH_SHORT_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const MONTH_SHORT_SV = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Maj',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dec',
] as const;

export function clampMonthIndex(index: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(11, Math.trunc(index)));
}

export function formatMonthName(monthIndex: number, lang: AppLanguage, short = false): string {
  const idx = clampMonthIndex(monthIndex);
  if (lang === 'en') {
    return short ? MONTH_SHORT_EN[idx] : MONTH_NAMES_EN[idx];
  }
  return short ? MONTH_SHORT_SV[idx] : MONTH_NAMES_SV[idx];
}

export function formatPeriodLabel(year: string, monthIndex: number, lang: AppLanguage, short = false): string {
  return `${formatMonthName(monthIndex, lang, short)} ${year}`;
}

export function makeKpiDraftKey(params: {
  workspaceId: string;
  principalUid: string;
  unitId: string;
  seriesId: string;
  year: string;
  monthIndex: number;
}): string {
  const idx = clampMonthIndex(params.monthIndex);
  return [
    params.workspaceId || 'ws',
    params.principalUid || 'anon',
    params.unitId || 'unit',
    params.seriesId || 'series',
    params.year || 'year',
    String(idx),
  ].join('::');
}

export type ParseDecimalResult =
  | { ok: true; value: number }
  | { ok: false; reason: 'empty' | 'invalid' };

/**
 * Parses numeric KPI input supporting decimal comma ("73,5"), decimal point ("73.5"),
 * and zero ("0"). Never coerces empty strings to 0.
 */
export function parseDecimalInput(raw: string): ParseDecimalResult {
  const trimmed = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!trimmed) return { ok: false, reason: 'empty' };
  const normalized = trimmed.replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
    return { ok: false, reason: 'invalid' };
  }
  const num = Number(normalized);
  if (!Number.isFinite(num)) return { ok: false, reason: 'invalid' };
  return { ok: true, value: num };
}

export function isValidMeasurement(v: unknown): v is number {
  return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
}

export type KpiStatusLabel = 'On track' | 'At risk' | 'Off track' | 'Not measured';

export interface KpiPeriodStatus {
  label: KpiStatusLabel;
  gap: number | null;
  actual: number | null;
  target: number | null;
  monthIndex: number;
  unit: string;
  direction: KpiMetric['direction'];
  tolerance: number;
}

/**
 * Evaluates a KPI for an explicit month index without silently falling back to another month.
 * Distinctly treats missing (`null`/`undefined`) as "Not measured" and `0` as a real measurement.
 */
export function evaluateKpiAtMonth(
  kpi: Pick<KpiMetric, 'values' | 'targets' | 'direction' | 'tolerance' | 'unit'> | undefined,
  monthIndex: number
): KpiPeriodStatus {
  const idx = clampMonthIndex(monthIndex);
  if (!kpi) {
    return {
      label: 'Not measured',
      gap: null,
      actual: null,
      target: null,
      monthIndex: idx,
      unit: '',
      direction: 'higher',
      tolerance: 0,
    };
  }
  const rawActual = kpi.values?.[idx];
  const rawTarget = kpi.targets?.[idx];
  const actual = isValidMeasurement(rawActual) ? Number(rawActual) : null;
  const target = isValidMeasurement(rawTarget) ? Number(rawTarget) : null;
  const direction = kpi.direction || 'higher';
  const tolerance = Math.max(0, Number(kpi.tolerance) || 0);

  if (actual === null || target === null) {
    return {
      label: 'Not measured',
      gap: null,
      actual,
      target,
      monthIndex: idx,
      unit: kpi.unit || '',
      direction,
      tolerance,
    };
  }

  const gap =
    direction === 'lower'
      ? target - actual
      : direction === 'range'
        ? -Math.abs(actual - target)
        : actual - target;
  const label: KpiStatusLabel =
    gap >= 0 ? 'On track' : gap >= -tolerance ? 'At risk' : 'Off track';

  return {
    label,
    gap,
    actual,
    target,
    monthIndex: idx,
    unit: kpi.unit || '',
    direction,
    tolerance,
  };
}

export interface KpiPeriodSummary {
  selectedMonthIndex: number;
  selectedActual: number | null;
  selectedTarget: number | null;
  selectedStatus: KpiPeriodStatus;
  latestMeasuredMonthIndex: number | null;
  latestMeasuredActual: number | null;
  annualTarget: number | null;
}

/**
 * Returns selected month result, latest measured result, and annual target distinctly
 * so views never confuse them.
 */
export function getKpiPeriodSummary(
  kpi: Pick<KpiMetric, 'values' | 'targets' | 'direction' | 'tolerance' | 'unit'> | undefined,
  selectedMonthIndex: number
): KpiPeriodSummary {
  const idx = clampMonthIndex(selectedMonthIndex);
  const selectedStatus = evaluateKpiAtMonth(kpi, idx);

  let latestMeasuredMonthIndex: number | null = null;
  let latestMeasuredActual: number | null = null;
  if (kpi && Array.isArray(kpi.values)) {
    for (let i = kpi.values.length - 1; i >= 0; i--) {
      if (isValidMeasurement(kpi.values[i])) {
        latestMeasuredMonthIndex = i;
        latestMeasuredActual = Number(kpi.values[i]);
        break;
      }
    }
  }

  let annualTarget: number | null = null;
  if (kpi && Array.isArray(kpi.targets)) {
    for (let i = kpi.targets.length - 1; i >= 0; i--) {
      if (isValidMeasurement(kpi.targets[i])) {
        annualTarget = Number(kpi.targets[i]);
        break;
      }
    }
  }

  return {
    selectedMonthIndex: idx,
    selectedActual: selectedStatus.actual,
    selectedTarget: selectedStatus.target,
    selectedStatus,
    latestMeasuredMonthIndex,
    latestMeasuredActual,
    annualTarget,
  };
}

export interface KpiCorrectionEntry {
  id: string;
  seriesId: string;
  unitId: string;
  year: string;
  monthIndex: number;
  previousActual: number | null;
  newActual: number | null;
  previousTarget: number | null;
  newTarget: number | null;
  changedByUid: string;
  changedByName: string;
  changedAt: string;
  note?: string;
}

/**
 * Resolves the initial explicit reporting period for a shared (non-example) workspace.
 * Uses the configured month if provided, otherwise falls back to current calendar month
 * without mutating any data or overwriting filled months.
 */
export function resolveSharedReportingPeriod(
  workspaceYear?: string,
  configuredMonthIndex?: number | null
): ReportingPeriod {
  const year = workspaceYear && /^\d{4}$/.test(workspaceYear) ? workspaceYear : String(new Date().getFullYear());
  if (
    configuredMonthIndex !== null &&
    configuredMonthIndex !== undefined &&
    Number.isInteger(configuredMonthIndex) &&
    configuredMonthIndex >= 0 &&
    configuredMonthIndex <= 11
  ) {
    return { year, monthIndex: configuredMonthIndex };
  }
  return { year, monthIndex: clampMonthIndex(new Date().getMonth()) };
}

export interface GoalKpiTargetAlignment {
  aligned: boolean;
  needsReview: boolean;
  goalHorizon: 'strategic' | 'annual';
  goalPeriodLabel: string;
  horizonMismatch: boolean;
  yearMismatch: boolean;
  isSteppedPlan: boolean;
  endYearMismatch: boolean;
  approvedGoalTarget: number | null;
  approvedGoalUnit: string;
  kpiUnit: string;
  kpiYear: string;
  unitMismatch: boolean;
  kpiSelectedMonthTarget: number | null;
  kpiEndOfYearTarget: number | null;
  kpiDirection: KpiMetric['direction'];
  /** First month index >= effective start that has no measured actual (or 12 if all filled). */
  firstEditableMonthIndex: number;
  /** All unmeasured months >= protectedFloor (never passed, never measured). */
  editableFutureMonthIndices: number[];
  /** Future unmeasured months needing review when the annual end-of-year target does not match. Always [] for aligned stepped plans and strategic/multi-year goals. */
  futureMismatchMonthIndices: number[];
  /** Suggested reviewed targets for future editable months (preserves progression for stepped plans). */
  suggestedTargets: Record<number, number>;
  /** Months 0..11 that have measured actuals and are protected from overwrite. */
  measuredMonthIndices: number[];
  /** Months 0..11 that are strictly passed (< minEditableMonthIndex), regardless of whether an actual was recorded. */
  passedMonthIndices: number[];
  /** Linked annual goals for the KPI year when inspecting a strategic/multi-year goal. */
  linkedAnnualGoals: SharedGoalContextItem[];
  /** Whether multiple goals share this KPI series. */
  isSharedSeries: boolean;
  sharedGoalCount: number;
  sharedGoalTitles: string[];
  /** Whether another annual goal sharing this series has a different approved target. */
  hasSharedTargetConflict: boolean;
}

export interface SharedGoalContextItem {
  id: string;
  title: string;
  approval?: string;
  target?: number | null;
  unit?: string;
  revision?: number;
  horizon?: string;
  year?: string;
  endYear?: string;
  parentGoalId?: string;
  parent?: string;
  alignedStrategyGoalId?: string;
  kpiSeriesId?: string;
  kpi?: string;
}

export type SeriesAnnualTargetContext =
  | {
      mode: 'none';
      approvedGoals: [];
      strategicGoals: SharedGoalContextItem[];
      linkedAnnualGoals: SharedGoalContextItem[];
    }
  | {
      mode: 'single';
      goal: SharedGoalContextItem;
      approvedGoals: SharedGoalContextItem[];
      strategicGoals: SharedGoalContextItem[];
      linkedAnnualGoals: SharedGoalContextItem[];
    }
  | {
      mode: 'conflict';
      approvedGoals: SharedGoalContextItem[];
      strategicGoals: SharedGoalContextItem[];
      linkedAnnualGoals: SharedGoalContextItem[];
    };

/**
 * Returns true when a goal represents a strategic or multi-year horizon rather than a single annual target.
 * Also detects legacy multi-year ranges stored in `year` such as "2027–2029" or "2027-2029".
 */
export function isStrategicOrMultiYearGoal(goal: {
  horizon?: string;
  year?: string;
  endYear?: string;
}): boolean {
  if (goal.horizon === 'strategic') return true;
  const startY = goal.year?.trim();
  const endY = goal.endYear?.trim();
  if (startY && endY && endY !== startY) return true;
  if (startY) {
    const rangeMatch = startY.match(/^(\d{4})\s*[–\-]\s*(\d{4})$/);
    if (rangeMatch && Number(rangeMatch[2]) > Number(rangeMatch[1])) return true;
  }
  return false;
}

export function formatGoalPeriodLabel(goal: {
  horizon?: string;
  year?: string;
  endYear?: string;
}): string {
  const startY = goal.year?.trim() || '';
  const endY = goal.endYear?.trim() || '';
  const rangeMatch = startY.match(/^(\d{4})\s*[–\-]\s*(\d{4})$/);
  if (rangeMatch) return `${rangeMatch[1]}–${rangeMatch[2]}`;
  if (startY && endY && endY !== startY) return `${startY}–${endY}`;
  return startY || endY || '';
}

function normalizeUnitToken(u?: string): string {
  return (u || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * True when goal and KPI units are strictly incompatible (e.g. "stops/wk" vs "h", or "min" vs "s").
 * Label variants where one contains the other (e.g. "kWh/unit index" vs "index") are NOT strict mismatches.
 */
export function hasStrictUnitMismatch(goalUnit?: string, kpiUnit?: string): boolean {
  const a = normalizeUnitToken(goalUnit);
  const b = normalizeUnitToken(kpiUnit);
  if (!a || !b || a === b) return false;
  if (a.includes(b) || b.includes(a)) return false;
  return true;
}

/**
 * True when goal and KPI unit labels differ only by descriptive qualification (e.g. "kWh/unit index" vs "index").
 */
export function hasUnitLabelVariance(goalUnit?: string, kpiUnit?: string): boolean {
  const a = normalizeUnitToken(goalUnit);
  const b = normalizeUnitToken(kpiUnit);
  if (!a || !b || a === b) return false;
  return a.includes(b) || b.includes(a);
}

/**
 * Returns true only for single-year annual goals matching the given KPI year (when both years are known).
 */
export function isAnnualGoalForYear(
  goal: { horizon?: string; year?: string; endYear?: string },
  kpiYear?: string
): boolean {
  if (isStrategicOrMultiYearGoal(goal)) return false;
  const gYear = goal.year?.trim();
  const kYear = kpiYear?.trim();
  if (gYear && kYear && gYear !== kYear) return false;
  return true;
}

/**
 * Returns true when defined target values contain at least two distinct numbers (a stepped/ramped plan).
 */
export function isSteppedTargetPlan(
  targets: ReadonlyArray<number | null | undefined>,
  startIndex = 0
): boolean {
  const start = clampMonthIndex(startIndex);
  const distinct = new Set<number>();
  for (let i = start; i < targets.length; i++) {
    if (isValidMeasurement(targets[i])) {
      distinct.add(Number(targets[i]));
      if (distinct.size >= 2) return true;
    }
  }
  return false;
}

/**
 * Computes future monthly target suggestions ending at `endTarget` while preserving progression
 * for stepped plans (instead of flattening every future month to the year-end value).
 */
export function buildProgressedPeriodTargets(params: {
  currentTargets: ReadonlyArray<number | null | undefined>;
  anchorMonthIndex: number;
  endTarget: number;
  selectedMonthIndices: ReadonlyArray<number>;
  preserveProgression: boolean;
}): Record<number, number> {
  const { currentTargets, anchorMonthIndex, endTarget, selectedMonthIndices, preserveProgression } = params;
  const sorted = [...new Set(selectedMonthIndices)]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < 12)
    .sort((a, b) => a - b);
  const result: Record<number, number> = {};
  if (sorted.length === 0) return result;

  if (!preserveProgression || sorted.length === 1) {
    for (const idx of sorted) result[idx] = endTarget;
    return result;
  }

  // Anchor from the most recent defined target strictly before the first selected month.
  const firstSel = sorted[0];
  let startValue: number | null = null;
  for (let i = Math.min(anchorMonthIndex - 1, firstSel - 1); i >= 0; i--) {
    if (isValidMeasurement(currentTargets[i])) {
      startValue = Number(currentTargets[i]);
      break;
    }
  }
  if (startValue === null) {
    for (let i = firstSel - 1; i >= 0; i--) {
      if (isValidMeasurement(currentTargets[i])) {
        startValue = Number(currentTargets[i]);
        break;
      }
    }
  }
  if (startValue === null && isValidMeasurement(currentTargets[firstSel])) {
    startValue = Number(currentTargets[firstSel]);
  }
  if (startValue === null || startValue === endTarget) {
    for (const idx of sorted) result[idx] = endTarget;
    return result;
  }

  const allIntegers =
    Number.isInteger(endTarget) &&
    Number.isInteger(startValue) &&
    sorted.every((idx) => !isValidMeasurement(currentTargets[idx]) || Number.isInteger(Number(currentTargets[idx])));

  const totalSteps = sorted.length;
  for (let pos = 0; pos < totalSteps; pos++) {
    const idx = sorted[pos];
    if (pos === totalSteps - 1) {
      result[idx] = endTarget;
      continue;
    }
    const raw = startValue + ((endTarget - startValue) * (pos + 1)) / totalSteps;
    result[idx] = allIntegers ? Math.round(raw) : Math.round(raw * 10) / 10;
  }
  return result;
}

function findLinkedAnnualGoalsForStrategic(
  strategicGoals: ReadonlyArray<SharedGoalContextItem>,
  allGoals: ReadonlyArray<SharedGoalContextItem>,
  fallbackUnit: string,
  kpiYear: string
): SharedGoalContextItem[] {
  if (strategicGoals.length === 0 || allGoals.length === 0) return [];
  const stratIds = new Set(strategicGoals.map((g) => g.id));
  const stratUnits = new Set(
    strategicGoals.map((g) => (g.unit || fallbackUnit).trim()).filter(Boolean)
  );
  return allGoals.filter((candidate) => {
    if (stratIds.has(candidate.id)) return false;
    if (candidate.approval !== 'Approved' || !isValidMeasurement(candidate.target)) return false;
    if (!isAnnualGoalForYear(candidate, kpiYear)) return false;
    const parentRef = candidate.parentGoalId || candidate.parent || '';
    const alignedRef = candidate.alignedStrategyGoalId || '';
    const isLinked = stratIds.has(parentRef) || stratIds.has(alignedRef);
    if (!isLinked) return false;
    const candUnit = (candidate.unit || '').trim();
    if (stratUnits.size > 0 && candUnit && !stratUnits.has(candUnit)) return false;
    return true;
  });
}

/**
 * Resolves the authoritative annual target context for a KPI series from its linked approved goals.
 * - Excludes strategic/multi-year goals and goals from a different year so they are never mislabeled as annual targets.
 * - Never arbitrarily selects the first goal when multiple approved annual goals have conflicting targets or units.
 */
export function resolveSeriesAnnualTargetContext(
  linkedGoals: ReadonlyArray<SharedGoalContextItem>,
  fallbackUnit = '',
  kpiYear = '',
  allGoals: ReadonlyArray<SharedGoalContextItem> = []
): SeriesAnnualTargetContext {
  const strategicGoals = linkedGoals.filter(
    (g) => g.approval === 'Approved' && isValidMeasurement(g.target) && isStrategicOrMultiYearGoal(g)
  );
  const linkedAnnualGoals = findLinkedAnnualGoalsForStrategic(
    strategicGoals,
    allGoals,
    fallbackUnit,
    kpiYear
  );
  const approvedGoals = linkedGoals.filter(
    (g) =>
      g.approval === 'Approved' &&
      isValidMeasurement(g.target) &&
      isAnnualGoalForYear(g, kpiYear)
  );
  if (approvedGoals.length === 0) {
    return { mode: 'none', approvedGoals: [], strategicGoals, linkedAnnualGoals };
  }
  const first = approvedGoals[0];
  const firstTarget = Number(first.target);
  const firstUnit = (first.unit || fallbackUnit).trim();
  const hasConflict = approvedGoals.some(
    (g) =>
      Number(g.target) !== firstTarget ||
      (g.unit || fallbackUnit).trim() !== firstUnit
  );
  if (hasConflict) {
    return { mode: 'conflict', approvedGoals, strategicGoals, linkedAnnualGoals };
  }
  return { mode: 'single', goal: first, approvedGoals, strategicGoals, linkedAnnualGoals };
}

/**
 * Finds the first month index >= startMonthIndex without a recorded actual.
 * Returns 12 if every month from startMonthIndex through December already has an actual.
 */
export function resolveFirstEditableFutureMonth(
  values: ReadonlyArray<number | null | undefined>,
  startMonthIndex: number
): number {
  const start = clampMonthIndex(startMonthIndex);
  for (let i = start; i < 12; i++) {
    if (!isValidMeasurement(values?.[i])) return i;
  }
  return 12;
}

/**
 * Compares a formally approved annual goal's year-end target against its linked KPI series monthly plan.
 * - Hoshin rule: an annual goal is the year-end target, NOT a requirement that every month be equal.
 *   A stepped monthly plan that reaches the approved target in December is aligned (no warning, no mass update).
 * - Strategic/multi-year goals are never compared directly against a single year's KPI plan.
 * - Never mutates either record; protects strictly passed months even when unmeasured.
 */
export function analyzeGoalKpiTargetAlignment(params: {
  goal: {
    id: string;
    title?: string;
    approval?: string;
    target?: number | null;
    unit?: string;
    horizon?: string;
    year?: string;
    endYear?: string;
  };
  kpi: Pick<KpiMetric, 'values' | 'targets' | 'direction' | 'tolerance' | 'unit'> & { year?: string };
  selectedMonthIndex: number;
  fromMonthIndex?: number;
  minEditableMonthIndex?: number;
  sharingGoals?: ReadonlyArray<SharedGoalContextItem>;
  allGoals?: ReadonlyArray<SharedGoalContextItem>;
}): GoalKpiTargetAlignment {
  const {
    goal,
    kpi,
    selectedMonthIndex,
    fromMonthIndex,
    minEditableMonthIndex,
    sharingGoals = [],
    allGoals = [],
  } = params;
  const horizonMismatch = isStrategicOrMultiYearGoal(goal);
  const kpiYear = (kpi.year || '').trim();
  const goalYear = (goal.year || '').trim();
  const yearMismatch = !horizonMismatch && Boolean(kpiYear && goalYear && kpiYear !== goalYear);
  const goalHorizon: 'strategic' | 'annual' = horizonMismatch ? 'strategic' : 'annual';
  const goalPeriodLabel = formatGoalPeriodLabel(goal);

  const approvedGoalTarget =
    goal.approval === 'Approved' && isValidMeasurement(goal.target) ? Number(goal.target) : null;
  const approvedGoalUnit = (goal.unit || kpi.unit || '').trim();
  const kpiUnit = (kpi.unit || '').trim();
  const strictUnitIncompatible = hasStrictUnitMismatch(goal.unit, kpiUnit);
  const unitMismatch =
    strictUnitIncompatible ||
    (!horizonMismatch &&
      !yearMismatch &&
      approvedGoalTarget !== null &&
      Boolean(goal.unit?.trim()) &&
      Boolean(kpiUnit) &&
      goal.unit!.trim() !== kpiUnit);

  const summary = getKpiPeriodSummary(kpi, selectedMonthIndex);
  const protectedFloor = clampMonthIndex(
    minEditableMonthIndex !== undefined ? minEditableMonthIndex : selectedMonthIndex
  );
  const measuredMonthIndices: number[] = [];
  const passedMonthIndices: number[] = [];
  const editableFutureMonthIndices: number[] = [];
  for (let i = 0; i < 12; i++) {
    const isMeasured = isValidMeasurement(kpi.values?.[i]);
    if (i < protectedFloor) passedMonthIndices.push(i);
    if (isMeasured) measuredMonthIndices.push(i);
    if (i >= protectedFloor && !isMeasured) editableFutureMonthIndices.push(i);
  }

  const requestedStart =
    fromMonthIndex !== undefined
      ? clampMonthIndex(fromMonthIndex)
      : resolveFirstEditableFutureMonth(kpi.values || [], protectedFloor);
  const effectiveStart = Math.max(protectedFloor, requestedStart);
  const firstEditableMonthIndex = resolveFirstEditableFutureMonth(kpi.values || [], protectedFloor);
  const isSteppedPlan = isSteppedTargetPlan(kpi.targets || [], 0);
  const isFutureStepped = isSteppedTargetPlan(kpi.targets || [], effectiveStart);

  const endYearMismatch =
    !horizonMismatch &&
    !yearMismatch &&
    approvedGoalTarget !== null &&
    !unitMismatch &&
    summary.annualTarget !== null &&
    summary.annualTarget !== approvedGoalTarget;

  const selectedUnmeasuredFromStart = editableFutureMonthIndices.filter((i) => i >= effectiveStart);
  const suggestedTargets =
    endYearMismatch && approvedGoalTarget !== null
      ? buildProgressedPeriodTargets({
          currentTargets: kpi.targets || [],
          anchorMonthIndex: effectiveStart,
          endTarget: approvedGoalTarget,
          selectedMonthIndices: selectedUnmeasuredFromStart,
          preserveProgression: isFutureStepped,
        })
      : {};

  // Hoshin rule: only flag future months for review when the annual end-of-year target itself
  // does not match the approved annual goal (or when year-end target is missing).
  const missingEndTarget =
    !horizonMismatch &&
    !yearMismatch &&
    approvedGoalTarget !== null &&
    !unitMismatch &&
    summary.annualTarget === null;

  const futureMismatchMonthIndices: number[] = [];
  if (approvedGoalTarget !== null && (endYearMismatch || missingEndTarget)) {
    for (const i of selectedUnmeasuredFromStart) {
      const rawT = kpi.targets?.[i];
      const tVal = isValidMeasurement(rawT) ? Number(rawT) : null;
      const desired = isFutureStepped ? (suggestedTargets[i] ?? approvedGoalTarget) : approvedGoalTarget;
      if (tVal === null || tVal !== desired) {
        futureMismatchMonthIndices.push(i);
      }
    }
    // Ensure the last editable month (normally Dec) is always included if end-of-year differs.
    const lastEditable = selectedUnmeasuredFromStart[selectedUnmeasuredFromStart.length - 1];
    if (
      lastEditable !== undefined &&
      !futureMismatchMonthIndices.includes(lastEditable) &&
      (kpi.targets?.[lastEditable] === null ||
        kpi.targets?.[lastEditable] === undefined ||
        Number(kpi.targets[lastEditable]) !== approvedGoalTarget)
    ) {
      futureMismatchMonthIndices.push(lastEditable);
      futureMismatchMonthIndices.sort((a, b) => a - b);
    }
  }

  const otherSharingGoals = sharingGoals.filter((g) => g.id !== goal.id);
  const isSharedSeries = otherSharingGoals.length > 0;
  const hasSharedTargetConflict =
    !horizonMismatch &&
    !yearMismatch &&
    approvedGoalTarget !== null &&
    otherSharingGoals.some(
      (other) =>
        other.approval === 'Approved' &&
        isAnnualGoalForYear(other, kpiYear) &&
        isValidMeasurement(other.target) &&
        (Number(other.target) !== approvedGoalTarget ||
          (other.unit || kpiUnit).trim() !== approvedGoalUnit)
    );

  const linkedAnnualGoals = horizonMismatch
    ? findLinkedAnnualGoalsForStrategic(
        [
          {
            id: goal.id,
            title: goal.title || '',
            approval: goal.approval,
            target: goal.target,
            unit: goal.unit,
            horizon: goal.horizon,
            year: goal.year,
            endYear: goal.endYear,
          },
        ],
        allGoals.length > 0 ? allGoals : sharingGoals,
        kpiUnit,
        kpiYear
      )
    : [];

  const needsReview =
    strictUnitIncompatible ||
    (!horizonMismatch &&
      !yearMismatch &&
      approvedGoalTarget !== null &&
      (unitMismatch || endYearMismatch || missingEndTarget));

  return {
    aligned: !strictUnitIncompatible && !horizonMismatch && !yearMismatch && approvedGoalTarget !== null && !needsReview,
    needsReview,
    goalHorizon,
    goalPeriodLabel,
    horizonMismatch,
    yearMismatch,
    isSteppedPlan,
    endYearMismatch,
    approvedGoalTarget,
    approvedGoalUnit,
    kpiUnit,
    kpiYear,
    unitMismatch,
    kpiSelectedMonthTarget: summary.selectedTarget,
    kpiEndOfYearTarget: summary.annualTarget,
    kpiDirection: kpi.direction || 'higher',
    firstEditableMonthIndex,
    editableFutureMonthIndices,
    futureMismatchMonthIndices,
    suggestedTargets,
    measuredMonthIndices,
    passedMonthIndices,
    linkedAnnualGoals,
    isSharedSeries,
    sharedGoalCount: isSharedSeries ? otherSharingGoals.length + 1 : 1,
    sharedGoalTitles: otherSharingGoals.map((g) => g.title),
    hasSharedTargetConflict,
  };
}

export type GoalKpiComparisonIssue =
  | 'no_kpi'
  | 'unit_mismatch'
  | 'multi_year_horizon'
  | 'period_mismatch'
  | 'shared_kpi';

export interface GoalKpiComparisonResult {
  /** True only when the linked KPI actual/status can be compared directly to this goal's target & plan year. */
  comparable: boolean;
  /** Primary blocking issue when comparable === false. */
  issue: GoalKpiComparisonIssue | null;
  unitMismatch: boolean;
  multiYearHorizon: boolean;
  periodMismatch: boolean;
  sharedKpi: boolean;
  sharedGoalCount: number;
  goalPeriodLabel: string;
  activePlanYear: string;
  goalUnit: string;
  kpiUnit: string;
  /** Concise localized badge label when not directly comparable. */
  statusLabelEn: string | null;
  statusLabelSv: string | null;
  /** Detailed localized explanation preserving source data without fabricating splits or status. */
  detailEn: string | null;
  detailSv: string | null;
}

/**
 * Single shared comparability guard for goal-to-KPI displays across Overview, Pillars, Cascade,
 * Strategy A3, and X-Matrix views.
 * - Blocks numeric comparison and misleading status whenever units are incompatible (e.g. stops/wk vs h),
 *   when a goal is a multi-year strategic goal (e.g. 2027–2029), when a single-year goal belongs to a
 *   different year than the active plan year (e.g. 2027 goal viewed under 2029), or when the linked KPI
 *   is a shared non-unit-specific series across multiple goals.
 * - Never mutates inputs or fabricates unit splits or actuals.
 */
export function evaluateGoalKpiComparison(params: {
  goal: {
    id: string;
    horizon?: string;
    year?: string;
    endYear?: string;
    unit?: string;
    kpi?: string;
  };
  kpi?: Pick<KpiMetric, 'id' | 'unit' | 'name' | 'year'> | null;
  activePlanYear?: string;
  sharingGoals?: ReadonlyArray<{ id: string }>;
}): GoalKpiComparisonResult {
  const { goal, kpi, activePlanYear = '', sharingGoals = [] } = params;
  const goalPeriodLabel = formatGoalPeriodLabel(goal);
  const goalUnit = (goal.unit || '').trim();
  const kpiUnit = (kpi?.unit || '').trim();
  const planYear = activePlanYear.trim();
  const sharedGoalCount = sharingGoals.length > 0 ? sharingGoals.length : 1;
  const sharedKpi = sharedGoalCount > 1;

  if (!kpi) {
    return {
      comparable: false,
      issue: 'no_kpi',
      unitMismatch: false,
      multiYearHorizon: isStrategicOrMultiYearGoal(goal),
      periodMismatch: false,
      sharedKpi: false,
      sharedGoalCount: 0,
      goalPeriodLabel,
      activePlanYear: planYear,
      goalUnit,
      kpiUnit: '',
      statusLabelEn: 'No KPI',
      statusLabelSv: 'Saknar KPI',
      detailEn: 'No KPI linked',
      detailSv: 'Ingen KPI kopplad',
    };
  }

  const unitMismatch = hasStrictUnitMismatch(goalUnit, kpiUnit);
  const multiYearHorizon = isStrategicOrMultiYearGoal(goal);
  const goalSingleYear = !multiYearHorizon ? (goal.year || '').trim() : '';
  const explicitKpiYear = parseExplicitFourDigitYear(kpi.year);
  // KPI series belongs to a DIFFERENT year than the active selected strategy year (e.g. 2027 series viewed in 2029)
  const kpiSeriesDiffersFromPlanYear = Boolean(
    explicitKpiYear && planYear && explicitKpiYear !== planYear
  );
  // Annual goal belongs to a DIFFERENT year than the active selected strategy year (e.g. 2027 annual goal viewed in 2029)
  const goalYearDiffersFromPlanYear = Boolean(
    !multiYearHorizon && planYear && goalSingleYear && goalSingleYear !== planYear
  );
  // Only when planYear matches goalSingleYear (or no planYear), check if KPI series differs from goalSingleYear
  const kpiSeriesDiffersFromGoalOnly = Boolean(
    !kpiSeriesDiffersFromPlanYear &&
      !goalYearDiffersFromPlanYear &&
      explicitKpiYear &&
      goalSingleYear &&
      explicitKpiYear !== goalSingleYear
  );
  const kpiSeriesYearMismatch = kpiSeriesDiffersFromPlanYear || kpiSeriesDiffersFromGoalOnly;
  const periodMismatch = Boolean(goalYearDiffersFromPlanYear || kpiSeriesYearMismatch);

  if (unitMismatch) {
    return {
      comparable: false,
      issue: 'unit_mismatch',
      unitMismatch: true,
      multiYearHorizon,
      periodMismatch,
      sharedKpi,
      sharedGoalCount,
      goalPeriodLabel,
      activePlanYear: planYear,
      goalUnit,
      kpiUnit,
      statusLabelEn: 'Not comparable',
      statusLabelSv: 'Ej jämförbar',
      detailEn: `Unit mismatch: goal "${goalUnit}" vs KPI "${kpiUnit}" — not compared`,
      detailSv: `Enhetskonflikt: mål "${goalUnit}" mot KPI "${kpiUnit}" — jämförs ej`,
    };
  }

  if (multiYearHorizon) {
    return {
      comparable: false,
      issue: 'multi_year_horizon',
      unitMismatch: false,
      multiYearHorizon: true,
      periodMismatch: false,
      sharedKpi,
      sharedGoalCount,
      goalPeriodLabel,
      activePlanYear: planYear,
      goalUnit,
      kpiUnit,
      statusLabelEn: `Strategic (${goalPeriodLabel || 'multi-year'})`,
      statusLabelSv: `Strategiskt (${goalPeriodLabel || 'flerårigt'})`,
      detailEn: sharedKpi
        ? `Multi-year goal (${goalPeriodLabel}) · shared KPI series (${sharedGoalCount} goals, not unit-specific)`
        : `Multi-year strategic goal (${goalPeriodLabel}) — tracked via annual goals`,
      detailSv: sharedKpi
        ? `Flerårigt mål (${goalPeriodLabel}) · gemensam KPI-serie (${sharedGoalCount} mål, ej enhetsspecifik)`
        : `Flerårigt strategiskt mål (${goalPeriodLabel}) — följs upp via årsmål`,
    };
  }

  if (periodMismatch) {
    // Case 1: Active planYear has an annual goal from a different year (e.g. 2027 goal viewed under 2029)
    // AND KPI series belongs to the active planYear (2029) -> NEVER falsely say "no measured values for 2029"!
    if (goalYearDiffersFromPlanYear && !kpiSeriesDiffersFromPlanYear) {
      const hasExplicitPlanYearSeries = Boolean(explicitKpiYear && explicitKpiYear === planYear);
      return {
        comparable: false,
        issue: 'period_mismatch',
        unitMismatch: false,
        multiYearHorizon: false,
        periodMismatch: true,
        sharedKpi,
        sharedGoalCount,
        goalPeriodLabel,
        activePlanYear: planYear,
        goalUnit,
        kpiUnit,
        statusLabelEn: `Historical (${goalSingleYear})`,
        statusLabelSv: `Historiskt (${goalSingleYear})`,
        detailEn: hasExplicitPlanYearSeries
          ? `Historical ${goalSingleYear} annual goal — not comparable in ${planYear} (${planYear} KPI measurements are shown separately)`
          : sharedKpi
            ? `${goalSingleYear} annual goal (not evaluated as ${planYear}) · shared KPI series (${sharedGoalCount} goals, not unit-specific)`
            : `${goalSingleYear} annual goal — not evaluated as a ${planYear} annual goal`,
        detailSv: hasExplicitPlanYearSeries
          ? `Historiskt årsmål ${goalSingleYear} — ej jämförbart i ${planYear} (KPI-mätningar för ${planYear} visas separat)`
          : sharedKpi
            ? `Årsmål ${goalSingleYear} (bedöms ej som ${planYear}-årsmål) · gemensam KPI-serie (${sharedGoalCount} mål, ej enhetsspecifik)`
            : `Årsmål ${goalSingleYear} — bedöms ej som ${planYear}-årsmål`,
      };
    }

    // Case 2: KPI series explicitly belongs to a different year than active planYear / goalYear
    const targetYear = planYear || goalSingleYear;
    return {
      comparable: false,
      issue: 'period_mismatch',
      unitMismatch: false,
      multiYearHorizon: false,
      periodMismatch: true,
      sharedKpi,
      sharedGoalCount,
      goalPeriodLabel,
      activePlanYear: planYear,
      goalUnit,
      kpiUnit,
      statusLabelEn: `Not measured (${targetYear})`,
      statusLabelSv: `Ej mätt (${targetYear})`,
      detailEn: `KPI series belongs to ${explicitKpiYear} — no measured values for ${targetYear}`,
      detailSv: `KPI-serien tillhör ${explicitKpiYear} — inga uppmätta värden för ${targetYear}`,
    };
  }

  if (sharedKpi) {
    return {
      comparable: false,
      issue: 'shared_kpi',
      unitMismatch: false,
      multiYearHorizon: false,
      periodMismatch: false,
      sharedKpi: true,
      sharedGoalCount,
      goalPeriodLabel,
      activePlanYear: planYear,
      goalUnit,
      kpiUnit,
      statusLabelEn: 'Shared KPI',
      statusLabelSv: 'Gemensam KPI',
      detailEn: `Shared KPI series (${sharedGoalCount} goals, not unit-specific)`,
      detailSv: `Gemensam KPI-serie (${sharedGoalCount} mål, ej enhetsspecifik)`,
    };
  }

  return {
    comparable: true,
    issue: null,
    unitMismatch: false,
    multiYearHorizon: false,
    periodMismatch: false,
    sharedKpi: false,
    sharedGoalCount,
    goalPeriodLabel,
    activePlanYear: planYear,
    goalUnit,
    kpiUnit,
    statusLabelEn: null,
    statusLabelSv: null,
    detailEn: null,
    detailSv: null,
  };
}

// ---------------------------------------------------------------------------
// Conservative KPI Series Year Provenance & Wrong-Year Edit Guard
// ---------------------------------------------------------------------------
// Single source of truth for EVERY KPI display and write surface.
// Never derives a KPI series's reporting year from the UI-selected Strategy Year
// or mutable workspace.year when the KPI document itself lacks an explicit year.

export const KPI_YEAR_UNKNOWN_SV = 'År ej dokumenterat';
export const KPI_YEAR_UNKNOWN_EN = 'Year not recorded';

export type KpiSeriesYearProvenance =
  | 'explicit_match'
  | 'explicit_other_year'
  | 'unrecorded';

export function parseExplicitFourDigitYear(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^\d{4}$/.test(trimmed) ? trimmed : null;
}

export interface KpiSeriesYearContext {
  /** Authentic persisted 4-digit year from kpi.year ONLY. Null when legacy KPI has no year field. */
  sourceYear: string | null;
  /** Normalized 4-digit selected Strategy Year (empty string if none). */
  selectedYear: string;
  /** Explicit match, explicit other year, or unrecorded legacy series. */
  provenance: KpiSeriesYearProvenance;
  /** True if at least one numeric actual (including 0) exists in kpi.values. */
  hasRecordedValues: boolean;
  /** True ONLY when provenance === 'explicit_match' and a numeric actual exists. */
  isMeasuredForSelectedYear: boolean;
  /** Localized unknown-year label ('År ej dokumenterat' / 'Year not recorded'). */
  unknownYearLabel: string;
  /** Either authentic sourceYear (e.g. '2027') or unknownYearLabel. Never selectedYear fallback. */
  seriesYearLabel: string;
  /** Safe Bowling Chart heading (e.g. '2027 Bowling Chart' or 'Bowling Chart · År ej dokumenterat'). */
  bowlingChartHeading: string;
  /** Formats a month slot honestly without ever stamping an unverified Strategy Year onto it. */
  formatMonthPeriod: (monthIndex: number, short?: boolean) => string;
  /** Formats latest measured period text for cards/lists, distinguishing 0 from null. */
  formatMeasuredLine: (monthIndex: number | undefined, hasActual: boolean, short?: boolean) => string;
  /** True when writing/editing must be blocked because selectedYear does not match the series's authentic year. */
  editBlocked: boolean;
  /** Localized reason why editing is blocked (null when editing is allowed). */
  editBlockedReason: string | null;
  editBlockedReasonEn: string | null;
  editBlockedReasonSv: string | null;
}

export function resolveKpiSeriesYearContext(params: {
  kpi?: Pick<KpiMetric, 'id' | 'values' | 'targets' | 'year'> | null;
  selectedYear?: string | null;
  /** Optional workspace base year used ONLY as a conservative write-guard reference, NEVER as a displayed KPI source year. */
  workspaceBaseYear?: string | null;
  /** Optional goals linked to this KPI (used ONLY as an additional wrong-year edit guard). */
  linkedGoals?: ReadonlyArray<{ year?: string; horizon?: string }>;
  /** Optional workspace strategy plans (used ONLY as an additional wrong-year edit guard). */
  plans?: ReadonlyArray<{ period?: string }>;
  lang?: AppLanguage;
}): KpiSeriesYearContext {
  const { kpi, linkedGoals = [], plans = [], lang = 'sv' } = params;
  const sourceYear = parseExplicitFourDigitYear(kpi?.year);
  const selectedYear = parseExplicitFourDigitYear(params.selectedYear) || '';
  const baseYear = parseExplicitFourDigitYear(params.workspaceBaseYear);

  const hasRecordedValues = Boolean(
    kpi &&
      Array.isArray(kpi.values) &&
      kpi.values.some((v) => v !== null && v !== undefined && Number.isFinite(Number(v)))
  );

  const provenance: KpiSeriesYearProvenance = sourceYear
    ? selectedYear && sourceYear === selectedYear
      ? 'explicit_match'
      : 'explicit_other_year'
    : 'unrecorded';

  const unknownYearLabel = lang === 'en' ? KPI_YEAR_UNKNOWN_EN : KPI_YEAR_UNKNOWN_SV;
  const seriesYearLabel = sourceYear ?? unknownYearLabel;
  const bowlingChartHeading = sourceYear
    ? `${sourceYear} Bowling Chart`
    : `Bowling Chart · ${unknownYearLabel}`;

  const formatMonthPeriod = (monthIndex: number, short = true): string => {
    if (sourceYear) {
      return formatPeriodLabel(sourceYear, monthIndex, lang, short);
    }
    return `${formatMonthName(monthIndex, lang, short)} (${unknownYearLabel})`;
  };

  const formatMeasuredLine = (
    monthIndex: number | undefined,
    hasActual: boolean,
    short = true
  ): string => {
    const measuredPrefix = lang === 'en' ? 'Measured' : 'Uppmätt';
    const historicalPrefix = lang === 'en' ? 'Historical' : 'Historisk';
    const notMeasuredLabel = lang === 'en' ? 'Not measured' : 'Ej mätt';

    if (!hasActual || monthIndex === undefined) {
      return sourceYear ? `${notMeasuredLabel} (${sourceYear})` : notMeasuredLabel;
    }
    if (provenance === 'explicit_match' && sourceYear) {
      return `${measuredPrefix}: ${formatPeriodLabel(sourceYear, monthIndex, lang, short)}`;
    }
    if (provenance === 'explicit_other_year' && sourceYear) {
      return `${historicalPrefix}: ${formatPeriodLabel(sourceYear, monthIndex, lang, short)}`;
    }
    return `${measuredPrefix}: ${formatMonthName(monthIndex, lang, short)} (${unknownYearLabel})`;
  };

  let editBlocked = false;
  let editBlockedReasonEn: string | null = null;
  let editBlockedReasonSv: string | null = null;

  if (provenance === 'explicit_other_year' && sourceYear) {
    editBlocked = true;
    editBlockedReasonEn = `Editing is blocked for strategy year ${selectedYear || 'selected'}: this KPI series belongs to ${sourceYear}. Switch strategy year to ${sourceYear} to edit.`;
    editBlockedReasonSv = `Redigering är blockerad för strategiår ${selectedYear || 'valt år'}: denna KPI-serie tillhör ${sourceYear}. Byt strategiår till ${sourceYear} för att redigera.`;
  } else if (provenance === 'unrecorded' && selectedYear) {
    const linkedAnnualYears = Array.from(
      new Set(
        linkedGoals
          .filter((g) => !isStrategicOrMultiYearGoal(g))
          .map((g) => parseExplicitFourDigitYear(g.year))
          .filter((y): y is string => Boolean(y))
      )
    );
    const planSingleYears = Array.from(
      new Set(
        plans
          .map((p) => parseExplicitFourDigitYear(p.period))
          .filter((y): y is string => Boolean(y))
      )
    );

    const differsFromWorkspaceBase = Boolean(baseYear && selectedYear !== baseYear);
    const differsFromLinkedGoals = Boolean(
      linkedAnnualYears.length > 0 && !linkedAnnualYears.includes(selectedYear)
    );
    const differsFromSinglePlans = Boolean(
      planSingleYears.length > 0 && !planSingleYears.includes(selectedYear)
    );
    const unverifiedHistoryWithoutBase = Boolean(
      hasRecordedValues && !baseYear && linkedAnnualYears.length === 0 && planSingleYears.length === 0
    );

    if (
      differsFromWorkspaceBase ||
      differsFromLinkedGoals ||
      differsFromSinglePlans ||
      unverifiedHistoryWithoutBase
    ) {
      editBlocked = true;
      editBlockedReasonEn = `Editing is blocked for strategy year ${selectedYear}: this legacy KPI series has no documented source year and cannot be overwritten as ${selectedYear} actuals. Existing values are preserved.`;
      editBlockedReasonSv = `Redigering är blockerad för strategiår ${selectedYear}: denna legacy KPI-serie saknar dokumenterat källår och kan inte skrivas över som utfall för ${selectedYear}. Befintliga värden bevaras.`;
    }
  }

  return {
    sourceYear,
    selectedYear,
    provenance,
    hasRecordedValues,
    isMeasuredForSelectedYear: provenance === 'explicit_match' && hasRecordedValues,
    unknownYearLabel,
    seriesYearLabel,
    bowlingChartHeading,
    formatMonthPeriod,
    formatMeasuredLine,
    editBlocked,
    editBlockedReason: lang === 'en' ? editBlockedReasonEn : editBlockedReasonSv,
    editBlockedReasonEn,
    editBlockedReasonSv,
  };
}

export interface WorkspaceKpiProvenanceSummary {
  selectedYear: string;
  allExplicitMatch: boolean;
  hasUnrecorded: boolean;
  hasOtherYear: boolean;
  explicitYears: string[];
  headerSubtitleEn: string;
  headerSubtitleSv: string;
  bannerNoticeEn: string | null;
  bannerNoticeSv: string | null;
}

export function summarizeWorkspaceKpiProvenance(params: {
  kpis: ReadonlyArray<Pick<KpiMetric, 'id' | 'values' | 'targets' | 'year'>>;
  selectedYear?: string | null;
  workspaceBaseYear?: string | null;
  lang?: AppLanguage;
}): WorkspaceKpiProvenanceSummary {
  const { kpis, workspaceBaseYear, lang = 'sv' } = params;
  const selectedYear = parseExplicitFourDigitYear(params.selectedYear) || '';

  let hasUnrecorded = false;
  let hasOtherYear = false;
  let allExplicitMatch = kpis.length > 0;
  const explicitYearSet = new Set<string>();

  for (const kpi of kpis) {
    const ctx = resolveKpiSeriesYearContext({ kpi, selectedYear, workspaceBaseYear, lang });
    if (ctx.sourceYear) explicitYearSet.add(ctx.sourceYear);
    if (ctx.provenance === 'unrecorded') {
      hasUnrecorded = true;
      allExplicitMatch = false;
    } else if (ctx.provenance === 'explicit_other_year') {
      hasOtherYear = true;
      allExplicitMatch = false;
    }
  }

  const explicitYears = Array.from(explicitYearSet).sort();

  let headerSubtitleEn: string;
  let headerSubtitleSv: string;
  let bannerNoticeEn: string | null = null;
  let bannerNoticeSv: string | null = null;

  if (allExplicitMatch && selectedYear) {
    headerSubtitleEn = `Latest measured monthly actual vs target from KPI series (${selectedYear})`;
    headerSubtitleSv = `Senaste uppmätta månadsutfall mot mål ur KPI-serien (${selectedYear})`;
  } else if (hasUnrecorded && explicitYears.length === 0) {
    headerSubtitleEn = selectedYear
      ? `Preserved legacy monthly KPI series (${KPI_YEAR_UNKNOWN_EN}) — not attributed to ${selectedYear}`
      : `Preserved legacy monthly KPI series (${KPI_YEAR_UNKNOWN_EN})`;
    headerSubtitleSv = selectedYear
      ? `Bevarad månatlig KPI-serie (${KPI_YEAR_UNKNOWN_SV}) — tillskrivs inte ${selectedYear}`
      : `Bevarad månatlig KPI-serie (${KPI_YEAR_UNKNOWN_SV})`;
    bannerNoticeEn = selectedYear
      ? `Selected strategy year is ${selectedYear}, but these legacy KPI series have no persisted source year (${KPI_YEAR_UNKNOWN_EN}). Preserved monthly values are shown without attributing them to ${selectedYear}; period tracking for ${selectedYear} is Not measured.`
      : `These legacy KPI series have no persisted source year (${KPI_YEAR_UNKNOWN_EN}). Preserved monthly values are shown without guessing a year.`;
    bannerNoticeSv = selectedYear
      ? `Valt strategiår är ${selectedYear}, men dessa legacy KPI-serier saknar dokumenterat källår (${KPI_YEAR_UNKNOWN_SV}). Bevarade månadsvärden visas utan att tillskrivas ${selectedYear}; perioduppföljning för ${selectedYear} är Ej mätt.`
      : `Dessa legacy KPI-serier saknar dokumenterat källår (${KPI_YEAR_UNKNOWN_SV}). Bevarade månadsvärden visas utan att gissa årtal.`;
  } else if (hasOtherYear && !hasUnrecorded) {
    const yrsText = explicitYears.join(', ');
    headerSubtitleEn = selectedYear
      ? `Latest historical monthly actuals (${yrsText}) — Not measured for ${selectedYear}`
      : `Latest measured monthly actual vs target from KPI series (${yrsText})`;
    headerSubtitleSv = selectedYear
      ? `Senaste historiska månadsutfall (${yrsText}) — Ej mätt för ${selectedYear}`
      : `Senaste uppmätta månadsutfall mot mål ur KPI-serien (${yrsText})`;
    bannerNoticeEn = selectedYear
      ? `Selected strategy year is ${selectedYear}, while these KPI series belong to ${yrsText}. Period tracking for ${selectedYear} is Not measured; historical latest values are kept strictly labeled with ${yrsText}.`
      : null;
    bannerNoticeSv = selectedYear
      ? `Valt strategiår är ${selectedYear}, medan dessa KPI-serier tillhör ${yrsText}. Perioduppföljning för ${selectedYear} är Ej mätt; historiska senaste utfall visas tydligt märkta med ${yrsText}.`
      : null;
  } else if (hasUnrecorded || hasOtherYear) {
    headerSubtitleEn = `Monthly KPI series — each card shows its documented measurement period`;
    headerSubtitleSv = `Månatliga KPI-serier — varje kort visar sin dokumenterade mätperiod`;
    bannerNoticeEn = selectedYear
      ? `Selected strategy year is ${selectedYear}. KPI series without a matching ${selectedYear} record are shown with their authentic year or "${KPI_YEAR_UNKNOWN_EN}" — never attributed to ${selectedYear}.`
      : null;
    bannerNoticeSv = selectedYear
      ? `Valt strategiår är ${selectedYear}. KPI-serier utan matchande ${selectedYear}-serie visas med sitt faktiska år eller "${KPI_YEAR_UNKNOWN_SV}" — aldrig tillskrivna ${selectedYear}.`
      : null;
  } else {
    headerSubtitleEn = 'Latest measured monthly actual vs target from linked KPI series';
    headerSubtitleSv = 'Senaste uppmätta månadsutfall mot mål ur kopplade KPI-serier';
  }

  return {
    selectedYear,
    allExplicitMatch,
    hasUnrecorded,
    hasOtherYear,
    explicitYears,
    headerSubtitleEn,
    headerSubtitleSv,
    bannerNoticeEn,
    bannerNoticeSv,
  };
}


