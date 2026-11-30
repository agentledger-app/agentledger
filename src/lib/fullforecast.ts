import { percentile, RETRY_CONTINGENCY } from "./forecast";
import { METER_LABELS, meterShare, runsPerWeek, type Meter, type MeterBasis, type PlanRates, type WeeklyLimit } from "./usage";

/**
 * Forecasts and budgets over every metered unit. Real ledger records give token costs per task (and media
 * costs when a record carries media fields). Any media or paid-tool meter the records do not cover is
 * added from the plan's per-run estimate and labelled "estimated from plan".
 */

export type Pair = { p50: number; p90: number };
export type UnitsUsd = { units: number; usd: number };

export type TaskUsage = {
  taskId: string;
  tokens: number;
  tokenUsd: number;
  media: Partial<Record<Meter, UnitsUsd>>;
};

/** One non-token meter from a plan's analysis, per run. */
export type PlanMeter = { meter: Meter; label: string; units: Pair; usd: Pair; source?: string };

export type ForecastLine = {
  meter: Meter;
  label: string;
  usd: Pair;
  origin: "measured" | "estimated from plan";
};

export type FullForecast = {
  samples: number;
  enough: boolean;
  lines: ForecastLine[];
  measured: Pair;
  estimated: Pair;
  perTask: Pair;
  monthly: Pair;
  recommendedBudget: number;
  volume: number;
  weekly: null | {
    perTask: Pair;
    week: Pair;
    split: { meter: Meter; label: string; basis: MeterBasis; origin: ForecastLine["origin"]; p50: number; p90: number }[];
  };
};

const add = (a: Pair, b: Pair): Pair => ({ p50: a.p50 + b.p50, p90: a.p90 + b.p90 });
const quant = (values: number[]): Pair => ({ p50: percentile(values, 50), p90: percentile(values, 90) });

export function fullForecast(args: {
  tasks: TaskUsage[];
  planMeters: PlanMeter[] | null;
  volume: number;
  rates?: PlanRates | null;
  limit?: WeeklyLimit | null;
  contingency?: number;
}): FullForecast {
  const { tasks, volume } = args;
  const contingency = args.contingency ?? RETRY_CONTINGENCY;
  const measuredMeters = new Set<Meter>();
  for (const task of tasks) for (const [meter, value] of Object.entries(task.media)) if (value && (value.units > 0 || value.usd > 0)) measuredMeters.add(meter as Meter);
  const lines: ForecastLine[] = [];
  lines.push({ meter: "tokens", label: METER_LABELS.tokens, usd: quant(tasks.map((task) => task.tokenUsd)), origin: "measured" });
  for (const meter of measuredMeters) {
    lines.push({ meter, label: METER_LABELS[meter], usd: quant(tasks.map((task) => task.media[meter]?.usd ?? 0)), origin: "measured" });
  }
  const estimatedMeters = (args.planMeters ?? []).filter((row) => row.meter !== "tokens" && !measuredMeters.has(row.meter) && (row.usd.p50 > 0 || row.usd.p90 > 0 || row.units.p50 > 0));
  for (const row of estimatedMeters) lines.push({ meter: row.meter, label: row.label, usd: row.usd, origin: "estimated from plan" });
  // Measured percentiles come from whole-task totals (not the sum of per-meter percentiles).
  const measured = quant(tasks.map((task) => task.tokenUsd + Object.values(task.media).reduce((sum, value) => sum + (value?.usd ?? 0), 0)));
  const estimated = estimatedMeters.reduce((sum, row) => add(sum, row.usd), { p50: 0, p90: 0 });
  const perTask = add(measured, estimated);
  const monthly = { p50: perTask.p50 * Math.max(0, volume), p90: perTask.p90 * Math.max(0, volume) };

  let weekly: FullForecast["weekly"] = null;
  if (args.rates?.calibrated && args.limit) {
    const rates = args.rates;
    const limit = args.limit;
    const taskShares = tasks.map((task) => {
      let share = meterShare("tokens", task.tokens, task.tokenUsd, rates, limit).share;
      for (const [meter, value] of Object.entries(task.media)) if (value) share += meterShare(meter as Meter, value.units, value.usd, rates, limit).share;
      return share;
    });
    const split: NonNullable<FullForecast["weekly"]>["split"] = [];
    const tokenShares = tasks.map((task) => meterShare("tokens", task.tokens, task.tokenUsd, rates, limit));
    split.push({ meter: "tokens", label: METER_LABELS.tokens, basis: tokenShares[0]?.basis ?? "placeholder", origin: "measured", ...quant(tokenShares.map((item) => item.share)) });
    for (const meter of measuredMeters) {
      const shares = tasks.map((task) => meterShare(meter, task.media[meter]?.units ?? 0, task.media[meter]?.usd ?? 0, rates, limit));
      split.push({ meter, label: METER_LABELS[meter], basis: shares.find((item) => item.basis !== "free")?.basis ?? "free", origin: "measured", ...quant(shares.map((item) => item.share)) });
    }
    let estShare = { p50: 0, p90: 0 };
    for (const row of estimatedMeters) {
      const p50 = meterShare(row.meter, row.units.p50, row.usd.p50, rates, limit);
      const p90 = meterShare(row.meter, row.units.p90, row.usd.p90, rates, limit);
      split.push({ meter: row.meter, label: row.label, basis: p50.basis, origin: "estimated from plan", p50: p50.share, p90: p90.share });
      estShare = add(estShare, { p50: p50.share, p90: p90.share });
    }
    const per = add(quant(taskShares), estShare);
    const runs = runsPerWeek(volume);
    weekly = { perTask: per, week: { p50: per.p50 * runs, p90: per.p90 * runs }, split };
  }

  return {
    samples: tasks.length,
    enough: tasks.length >= 20,
    lines,
    measured,
    estimated,
    perTask,
    monthly,
    recommendedBudget: monthly.p90 * contingency,
    volume,
    weekly,
  };
}

/** A plan budget: the full monthly figure (tokens + media + paid tools) at p50 / p90 with a split. */
export type PlanBudgetEstimate = {
  planId: string;
  workflowId: string;
  volume: number;
  monthly: Pair;
  recommended: number;
  contingency: number;
  split: { meter: Meter; label: string; monthly: Pair; source?: string }[];
  /** Per-run plan estimate for meters other than tokens, used to add estimated media to measured spend. */
  perRunMedia: PlanMeter[];
  createdAt: string;
};

export function planBudgetEstimate(args: {
  planId: string;
  workflowId: string;
  volume: number;
  meters: PlanMeter[];
  tokenUsdPerRun: Pair;
  contingency?: number;
  now?: string;
}): PlanBudgetEstimate {
  const contingency = args.contingency ?? RETRY_CONTINGENCY;
  const v = Math.max(0, args.volume);
  const split = [
    { meter: "tokens" as Meter, label: METER_LABELS.tokens, monthly: { p50: args.tokenUsdPerRun.p50 * v, p90: args.tokenUsdPerRun.p90 * v } },
    ...args.meters.filter((row) => row.meter !== "tokens" && (row.usd.p50 > 0 || row.usd.p90 > 0)).map((row) => ({ meter: row.meter, label: row.label, monthly: { p50: row.usd.p50 * v, p90: row.usd.p90 * v }, source: row.source })),
  ];
  const monthly = split.reduce((sum, row) => add(sum, row.monthly), { p50: 0, p90: 0 });
  return {
    planId: args.planId,
    workflowId: args.workflowId,
    volume: v,
    monthly,
    recommended: Math.max(10, Math.round(monthly.p90 * contingency)),
    contingency,
    split,
    perRunMedia: args.meters.filter((row) => row.meter !== "tokens"),
    createdAt: args.now ?? new Date().toISOString(),
  };
}

export function parseBudgetEstimate(raw: string | null | undefined): PlanBudgetEstimate | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PlanBudgetEstimate;
    return parsed && typeof parsed.recommended === "number" && Array.isArray(parsed.split) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Month-to-date spend for a plan budget: measured token and media costs from the ledger, plus the plan's
 * per-run estimate for meters the ledger does not record, times the tasks seen this month.
 */
export function budgetSpend(measuredTokenUsd: number, measuredMedia: Partial<Record<Meter, number>>, tasksThisMonth: number, estimate: PlanBudgetEstimate | null) {
  const measuredMediaUsd = Object.values(measuredMedia).reduce((sum, value) => sum + (value ?? 0), 0);
  const estimatedRows = (estimate?.perRunMedia ?? []).filter((row) => !(row.meter in measuredMedia) && row.usd.p50 > 0);
  const estimatedUsd = estimatedRows.reduce((sum, row) => sum + row.usd.p50 * tasksThisMonth, 0);
  return { tokens: measuredTokenUsd, measuredMedia: measuredMediaUsd, estimatedMedia: estimatedUsd, total: measuredTokenUsd + measuredMediaUsd + estimatedUsd, estimatedMeters: estimatedRows.map((row) => row.label) };
}
