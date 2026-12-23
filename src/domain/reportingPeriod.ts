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
