export interface DepreciationInput {
  acquisitionDate: Date | string;
  acquisitionCost: number;
  usefulLifeYears: number;
  residualValue?: number;
  asOfDate?: Date | string;
  disposedAt?: Date | string | null;
}

export interface DepreciationResult {
  acquisitionCost: number;
  residualValue: number;
  depreciableBase: number;
  usefulLifeYears: number;
  totalMonths: number;
  elapsedMonths: number;
  remainingMonths: number;
  annualDepreciation: number;
  monthlyDepreciation: number;
  accumulatedDepreciation: number;
  netBookValue: number;
  effectiveAsOfDate: string;
}

interface CalendarDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

function toCalendarDate(value: Date | string): CalendarDate {
  if (typeof value === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
    if (match) {
      return {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3]),
      };
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Invalid date value: ${value}`);
    }
    return {
      year: parsed.getUTCFullYear(),
      month: parsed.getUTCMonth() + 1,
      day: parsed.getUTCDate(),
    };
  }
  if (Number.isNaN(value.getTime())) {
    throw new Error("Invalid Date object");
  }
  return {
    year: value.getUTCFullYear(),
    month: value.getUTCMonth() + 1,
    day: value.getUTCDate(),
  };
}

function compareCalendarDate(a: CalendarDate, b: CalendarDate): number {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

function formatCalendarDate(d: CalendarDate): string {
  return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Straight-line depreciation using anniversary-based full calendar months:
 * rawMonths = (end.year - start.year) * 12 + (end.month - start.month) - (end.day < start.day ? 1 : 0)
 * Clamped to [0, usefulLifeYears * 12]. Stops at disposedAt if disposed before asOfDate.
 */
export function calculateStraightLineDepreciation(
  input: DepreciationInput
): DepreciationResult {
  const acquisitionCost = Math.max(0, Number(input.acquisitionCost) || 0);
  const residualValue = Math.max(0, Math.min(acquisitionCost, Number(input.residualValue ?? 0) || 0));
  const usefulLifeYears = Math.max(1, Math.floor(Number(input.usefulLifeYears) || 1));
  const totalMonths = usefulLifeYears * 12;

  const start = toCalendarDate(input.acquisitionDate);
  const requestedEnd = toCalendarDate(input.asOfDate ?? new Date());
  const end =
    input.disposedAt != null && compareCalendarDate(toCalendarDate(input.disposedAt), requestedEnd) < 0
      ? toCalendarDate(input.disposedAt)
      : requestedEnd;

  const rawMonths =
    (end.year - start.year) * 12 +
    (end.month - start.month) -
    (end.day < start.day ? 1 : 0);

  const elapsedMonths = Math.max(0, Math.min(totalMonths, rawMonths));
  const remainingMonths = Math.max(0, totalMonths - elapsedMonths);

  const depreciableBase = round2(Math.max(0, acquisitionCost - residualValue));
  const annualDepreciation = round2(depreciableBase / usefulLifeYears);
  const monthlyDepreciation = round2(depreciableBase / totalMonths);

  const rawAccumulated =
    elapsedMonths === totalMonths
      ? depreciableBase
      : round2((depreciableBase * elapsedMonths) / totalMonths);
  const accumulatedDepreciation = Math.min(depreciableBase, rawAccumulated);
  const netBookValue = round2(Math.max(residualValue, acquisitionCost - accumulatedDepreciation));

  return {
    acquisitionCost: round2(acquisitionCost),
    residualValue: round2(residualValue),
    depreciableBase,
    usefulLifeYears,
    totalMonths,
    elapsedMonths,
    remainingMonths,
    annualDepreciation,
    monthlyDepreciation,
    accumulatedDepreciation,
    netBookValue,
    effectiveAsOfDate: formatCalendarDate(end),
  };
}
