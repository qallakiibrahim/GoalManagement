// Pure, unit-testable Y-axis scaling helper for KPI 12-Month Bowling Charts.
//
// - Non-negative integer count series (e.g. 'st', 'pcs', 'antal', 'count', 'defects', 'incidents')
//   with all values & targets >= 0 (or empty): floor strictly at 0 with clean integer ticks (never -2 or decimals).
// - Non-negative non-count series (e.g. '%', 'min', 'kWh') with all values & targets >= 0: floor >= 0.
// - Series containing ANY genuine negative actual or target (< 0): NEVER clamp or clip negative values!

export interface KpiChartYAxisResult {
  yMin: number;
  yMax: number;
  ticks: number[];
  isNonNegativeCount: boolean;
  hasNegativeData: boolean;
  formatTick: (val: number) => string;
}

const COUNT_UNIT_PATTERN =
  /^(st|pcs|pc|antal|count|items?|defects?|incidents?|fel|avvikelser?|stopp|stops?(\/wk|\/w|\/m)?|cases?|ärenden?|st\/mån|st\/v)$/i;

function pickNiceIntegerStep(rawMax: number, intervals = 4): number {
  if (rawMax <= intervals) return 1;
  const rough = rawMax / intervals;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const residual = rough / magnitude;
  if (residual <= 1) return Math.ceil(magnitude);
  if (residual <= 2) return Math.ceil(2 * magnitude);
  if (residual <= 2.5 && magnitude >= 10) return Math.ceil(2.5 * magnitude);
  if (residual <= 5) return Math.ceil(5 * magnitude);
  return Math.ceil(10 * magnitude);
}

export function isNonNegativeCountUnit(unit: string | undefined | null): boolean {
  const normalized = (unit || '').trim();
  if (!normalized) return false;
  return COUNT_UNIT_PATTERN.test(normalized);
}

export function computeKpiChartYAxis(
  values: ReadonlyArray<number | null | undefined>,
  targets: ReadonlyArray<number | null | undefined>,
  unit?: string | null
): KpiChartYAxisResult {
  const numericVals: number[] = [];
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) numericVals.push(v);
  }
  for (const t of targets) {
    if (typeof t === 'number' && Number.isFinite(t)) numericVals.push(t);
  }

  const hasNegativeData = numericVals.some((v) => v < 0);
  const countUnit = isNonNegativeCountUnit(unit);
  const allIntegers = numericVals.every((v) => Number.isInteger(v));
  const isNonNegativeCount = !hasNegativeData && countUnit && allIntegers;

  // 1) Non-negative integer count series (empty, all-0, or positive integers): floor at 0 + exact integer ticks
  if (isNonNegativeCount) {
    const rawMax = numericVals.length ? Math.max(...numericVals) : 0;
    const step = pickNiceIntegerStep(Math.max(4, rawMax), 4);
    const yMin = 0;
    const yMax = step * 4;
    const ticks = [0, step, step * 2, step * 3, step * 4];
    return {
      yMin,
      yMax,
      ticks,
      isNonNegativeCount: true,
      hasNegativeData: false,
      formatTick: (val: number) => String(Math.round(val)),
    };
  }

  // 2) Genuine negative data present: preserve negative range faithfully without clamping/clipping
  if (hasNegativeData) {
    const rawMin = Math.min(...numericVals);
    const rawMax = Math.max(...numericVals);
    const pad = Math.max(2, (rawMax - rawMin) * 0.15);
    const yMin = rawMin - pad;
    const yMax = rawMax + pad;
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((frac) => yMin + (yMax - yMin) * frac);
    const useDecimal = yMax - yMin < 8;
    return {
      yMin,
      yMax,
      ticks,
      isNonNegativeCount: false,
      hasNegativeData: true,
      formatTick: (val: number) => (useDecimal ? Number(val.toFixed(1)).toString() : String(Math.round(val))),
    };
  }

  // 3) Non-negative continuous/percentage/time series (no negative values)
  const rawMin = numericVals.length ? Math.min(...numericVals) : 0;
  const rawMax = numericVals.length ? Math.max(...numericVals) : 100;
  const pad = Math.max(2, (rawMax - rawMin) * 0.15);
  const yMin = Math.max(0, rawMin - pad);
  const yMax = Math.max(yMin + 4, rawMax + pad);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((frac) => yMin + (yMax - yMin) * frac);
  return {
    yMin,
    yMax,
    ticks,
    isNonNegativeCount: false,
    hasNegativeData: false,
    formatTick: (val: number) => String(Math.round(val)),
  };
}
