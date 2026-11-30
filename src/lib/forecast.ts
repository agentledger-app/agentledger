/** Linear interpolation between sorted samples. Empty input returns 0. */
export function percentile(values: number[], p: number): number {
  const sorted = values.filter((value) => Number.isFinite(value)).slice().sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const rank = (Math.min(100, Math.max(0, p)) / 100) * (sorted.length - 1);
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  if (low === high) return sorted[low];
  const weight = rank - low;
  return sorted[low] * (1 - weight) + sorted[high] * weight;
}

export const RETRY_CONTINGENCY = 1.25;

export type Forecast = {
  samples: number;
  min: number;
  max: number;
  mean: number;
  p50: number;
  p90: number;
  monthlyP50: number;
  monthlyP90: number;
  recommendedBudget: number;
  contingency: number;
  enough: boolean;
};

export function forecastFromTaskCosts(
  taskCosts: number[],
  volume: number,
  contingency = RETRY_CONTINGENCY,
): Forecast {
  const clean = taskCosts.filter((value) => Number.isFinite(value) && value >= 0);
  const samples = clean.length;
  const p50 = percentile(clean, 50);
  const p90 = percentile(clean, 90);
  const mean = samples ? clean.reduce((sum, value) => sum + value, 0) / samples : 0;
  const safeVolume = Math.max(0, volume);
  const monthlyP50 = p50 * safeVolume;
  const monthlyP90 = p90 * safeVolume;
  return {
    samples,
    min: samples ? Math.min(...clean) : 0,
    max: samples ? Math.max(...clean) : 0,
    mean,
    p50,
    p90,
    monthlyP50,
    monthlyP90,
    recommendedBudget: monthlyP90 * contingency,
    contingency,
    enough: samples >= 20,
  };
}

export function projectMonthEnd(spendToDate: number, dayOfMonth: number, daysInMonth: number): number {
  if (dayOfMonth <= 0) return Math.max(0, spendToDate);
  return (Math.max(0, spendToDate) / dayOfMonth) * Math.max(dayOfMonth, daysInMonth);
}

export function histogram(values: number[], buckets = 8): { from: number; to: number; count: number }[] {
  const clean = values.filter((value) => Number.isFinite(value));
  if (clean.length === 0) return [];
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  if (min === max) return [{ from: min, to: max, count: clean.length }];
  const width = (max - min) / buckets;
  const bins = Array.from({ length: buckets }, (_, index) => ({
    from: min + index * width,
    to: min + (index + 1) * width,
    count: 0,
  }));
  for (const value of clean) {
    const index = Math.min(buckets - 1, Math.floor((value - min) / width));
    bins[index].count += 1;
  }
  return bins;
}
