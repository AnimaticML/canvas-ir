export const CHART_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const DEFAULT_VISITS: readonly number[] = [42, 51, 48, 63, 72, 69, 81, 77, 90, 86, 98, 104];

export const MAX_VISITS = 110;

export function validateChartVisits(values: unknown): readonly number[] {
  if (!Array.isArray(values) || values.length !== CHART_MONTHS.length) {
    throw new Error("A D3 chart needs 12 monthly visit counts");
  }
  return Array.from(values, (value: unknown) => {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > MAX_VISITS) {
      throw new Error(`Monthly visits must be integers from 0 to ${String(MAX_VISITS)}`);
    }
    return value;
  });
}
