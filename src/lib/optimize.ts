import { mediaPriceBook, type MediaPriceBook } from "./media";
import { CATEGORY_LABELS, WORK_CLASS, roundsFor, stepTypeOf, tipsFor, type MediaUnits } from "./steptypes";
import { toolsFor, type ToolEntry } from "./tools";
import {
  defaultWeeklyLimit,
  deriveRates,
  emptyCalibration,
  meterShare,
  planUsage,
  type Meter,
  type MeterRow,
  type PlanRates,
  type PlanUsage,
  type UsageCalibration,
  type WeeklyLimit,
} from "./usage";
import { baseSeconds, redoRounds, resolveVideo, techniqueSeconds, videoBasis, type ResolvedVideo } from "./video";
import { estimateUnits, redoRateFrom, type RedoModel, type UnitEstimate } from "./units";
import type { ActivityPlan, Category, PricedStep } from "./types";

export type Pair = { p50: number; p90: number };

export type ToolOption = {
  tool: ToolEntry;
  fits: boolean;
  after: {
    tokens: Pair;
    tokenUsd: Pair;
    mediaUsd: Pair;
    total: Pair;
    /** Media units of the step's own type after the swap (for display). */
    planUnits: Pair;
    /** Every metered unit after the swap: tokens, the step's media unit, and paid tools billed in dollars. */
    meterRows: MeterRow[];
    /** Share of the weekly limit per run (0–1) after the swap. */
    planShare: Pair;
  };
  savings: Pair;
  savingsPct: number;
  /** Weekly-limit share saved per run (0–1). */
  planSavings: Pair;
};

export type StepAnalysis = {
  id: string;
  name: string;
  type: Category;
  typeLabel: string;
  workClass: string;
  model: string | null;
  rounds: Pair;
  roundsInTokens: boolean;
  tokens: Pair;
  inputTokens: Pair;
  outputTokens: Pair;
  tokenUsd: Pair;
  media: MediaUnits;
  mediaUnits: Pair;
  mediaUsd: Pair;
  mediaProvider: string | null;
  total: Pair;
  /** Share of the weekly limit per run (0–1), tokens + media. */
  planShare: Pair;
  /** Set for image-to-video steps: the seconds model behind the media units. */
  video: ResolvedVideo | null;
  /** Where the media quantity and redo rate came from (description, plan override or default). */
  unitEstimate: { quantitySource: UnitEstimate["quantitySource"]; redo: RedoModel } | null;
  /** Every metered unit this step uses per run. */
  meterRows: MeterRow[];
  options: ToolOption[];
  recommended: ToolOption | null;
  rework: {
    pFix: number;
    extraTokens: Pair;
    extraUsd: Pair;
    pFixAfter: number | null;
    tips: string[];
  };
};

export type Totals = {
  inputTokens: Pair;
  outputTokens: Pair;
  tokens: Pair;
  tokenUsd: Pair;
  mediaUsd: Pair;
  total: Pair;
};

export type PlanAnalysis = {
  steps: StepAnalysis[];
  before: Totals;
  after: Totals;
  monthly: { before: Totals; after: Totals };
  savings: { perRun: Pair; monthly: Pair; tokensPct: Pair; totalPct: Pair };
  driver: { before: StepAnalysis | null; after: StepAnalysis | null; beforeShare: number };
  loopShare: number;
  weekly: { limit: WeeklyLimit; rates: PlanRates; before: PlanUsage; after: PlanUsage };
  video: ResolvedVideo | null;
  media: { book: MediaPriceBook; budget: number | null; monthlyBefore: Pair; monthlyAfter: Pair; overBefore: boolean; overAfter: boolean };
  hasMedia: boolean;
  hasRecommendations: boolean;
};

const zero = (): Pair => ({ p50: 0, p90: 0 });
const add = (a: Pair, b: Pair): Pair => ({ p50: a.p50 + b.p50, p90: a.p90 + b.p90 });
const scale = (a: Pair, k: number): Pair => ({ p50: a.p50 * k, p90: a.p90 * k });

function emptyTotals(): Totals {
  return { inputTokens: zero(), outputTokens: zero(), tokens: zero(), tokenUsd: zero(), mediaUsd: zero(), total: zero() };
}

type Ctx = { planText: string; book: MediaPriceBook; rates: PlanRates; limit: WeeklyLimit };

type BaseStep = Omit<StepAnalysis, "options" | "recommended" | "rework">;

function rowsShare(rows: MeterRow[], ctx: Ctx): Pair {
  const share = (k: "p50" | "p90") => rows.reduce((sum, row) => sum + meterShare(row.meter, row.units[k], row.usd[k], ctx.rates, ctx.limit).share, 0);
  return { p50: share("p50"), p90: share("p90") };
}

function evaluate(tool: ToolEntry, base: BaseStep, ctx: Ctx): ToolOption {
  const keep = 1 - Math.min(1, Math.max(0, tool.tokenCut));
  const tokens = scale(base.tokens, keep);
  const tokenUsd = scale(base.tokenUsd, keep);
  const rounds: Pair = {
    p50: tool.roundsP50 ?? base.rounds.p50,
    p90: Math.max(tool.roundsP50 ?? base.rounds.p50, tool.roundsP90 ?? base.rounds.p90),
  };
  const meter = base.media?.unit ?? null;
  const basePrice = meter ? ctx.book[meter].price : 0;
  const rows: MeterRow[] = [{ meter: "tokens", units: tokens, usd: tokenUsd }];
  const baseMediaRow = base.meterRows.find((row) => row.meter !== "tokens");
  let mediaUsd = base.mediaUsd;
  let planUnits = base.mediaUnits;
  if (tool.videoSwap && base.video && meter) {
    const seconds = techniqueSeconds(base.video, tool.videoSwap);
    mediaUsd = scale(seconds, basePrice);
    planUnits = seconds;
    rows.push({ meter, units: seconds, usd: mediaUsd });
  } else if (tool.unit) {
    const units = base.media?.perRun ?? 0;
    const toolUnits: Pair = { p50: units * rounds.p50, p90: units * rounds.p90 };
    const toolUsd = scale(toolUnits, tool.unitPrice);
    // Same unit type with a known base price: count it as price-scaled units of that type (estimate).
    // Otherwise (the step had no media price, e.g. lip sync done in code) it is a paid API billed in dollars.
    const toolRow: MeterRow = meter && basePrice > 0
      ? { meter, units: scale(toolUnits, tool.unitPrice / basePrice), usd: toolUsd, source: tool.name }
      : { meter: "api_usd", units: toolUsd, usd: toolUsd, source: tool.name };
    if (tool.replacesMedia) {
      mediaUsd = toolUsd;
      planUnits = toolUnits;
      rows.push(toolRow);
    } else {
      mediaUsd = add(base.mediaUsd, toolUsd);
      if (baseMediaRow) rows.push(baseMediaRow);
      rows.push(toolRow);
    }
  } else if (tool.replacesMedia) {
    mediaUsd = zero();
    planUnits = zero();
  } else if (baseMediaRow) {
    rows.push(baseMediaRow);
  }
  const total = add(tokenUsd, mediaUsd);
  const savings = { p50: base.total.p50 - total.p50, p90: base.total.p90 - total.p90 };
  const planShare = rowsShare(rows, ctx);
  return {
    tool,
    fits: !tool.fit || tool.fit.test(ctx.planText),
    after: { tokens, tokenUsd, mediaUsd, total, planUnits, meterRows: rows, planShare },
    savings,
    savingsPct: base.total.p50 > 0 ? savings.p50 / base.total.p50 : 0,
    planSavings: { p50: base.planShare.p50 - planShare.p50, p90: base.planShare.p90 - planShare.p90 },
  };
}

export type StepContext = { rates?: PlanRates; limit?: WeeklyLimit };

export function analyzeStep(
  step: PricedStep,
  plan: Pick<ActivityPlan, "description"> & Partial<Pick<ActivityPlan, "video" | "units">>,
  book: MediaPriceBook,
  context: StepContext = {},
): StepAnalysis {
  const limit = context.limit ?? defaultWeeklyLimit();
  const rates = context.rates ?? deriveRates(emptyCalibration(), {});
  const type = stepTypeOf(step);
  const model = roundsFor(type);
  const roundsInTokens = step.roundsP50 != null;
  const stepText = `${step.name}. ${step.description}`;
  const isAction = step.kind === "trigger" || step.kind === "approval" || step.kind === "human" || step.kind === "handoff";
  let video: ResolvedVideo | null = null;
  if (type === "media_video" && !isAction) {
    const settings = { ...(plan.video ?? {}) };
    if (settings.redoRate == null) {
      const parsed = redoRateFrom("media_video", stepText, 0) ?? redoRateFrom("media_video", plan.description, 0);
      if (parsed != null) settings.redoRate = parsed;
    }
    video = resolveVideo(settings, stepText, plan.description);
  }
  const episode = resolveVideo(plan.video, "", plan.description);
  const estimate = !isAction && !video ? estimateUnits(type, stepText, plan.description, episode, plan.units?.[step.id]) : null;
  // Media retakes follow the redo rate from the plan, the description, or the step type's default.
  const mediaRounds: Pair = video ? redoRounds(video) : estimate ? { p50: estimate.redo.p50, p90: estimate.redo.p90 } : { p50: model.p50, p90: model.p90 };
  const rounds: Pair = video
    ? mediaRounds
    : roundsInTokens ? { p50: step.roundsP50 ?? 1, p90: step.roundsP90 ?? step.roundsP50 ?? 1 } : { p50: model.p50, p90: model.p90 };
  const inputTokens = { p50: step.pricing.engP50.input, p90: step.pricing.engP90.input };
  const outputTokens = { p50: step.pricing.engP50.output, p90: step.pricing.engP90.output };
  const tokens = add(inputTokens, outputTokens);
  const tokenUsd = { p50: step.p50, p90: step.p90 };
  const media: MediaUnits = isAction
    ? null
    : video
      ? { unit: "video_second", perRun: baseSeconds(video), basis: videoBasis(video) }
      : estimate?.media ?? null;
  const price = media ? book[media.unit] : null;
  // Media retakes are billed per attempt, so they apply even on older plans.
  const mediaUnits: Pair = media ? { p50: media.perRun * mediaRounds.p50, p90: media.perRun * mediaRounds.p90 } : zero();
  const mediaUsd: Pair = price ? scale(mediaUnits, price.price) : zero();
  const base = {
    id: step.id,
    name: step.name,
    type,
    typeLabel: CATEGORY_LABELS[type] ?? type,
    workClass: WORK_CLASS[type] ?? (step.modelId ? "llm" : "none"),
    model: step.modelLabel,
    rounds,
    roundsInTokens,
    tokens,
    inputTokens,
    outputTokens,
    tokenUsd,
    media,
    mediaUnits,
    mediaUsd,
    mediaProvider: price && price.price > 0 ? price.provider : null,
    total: add(tokenUsd, mediaUsd),
    planShare: zero(),
    video,
    unitEstimate: (video
      ? { quantitySource: video.episodeSource === "default" ? "default" : video.episodeSource === "plan" ? "plan" : "description", redo: { rate: video.redoRate, p50: mediaRounds.p50, p90: mediaRounds.p90, source: plan.video?.redoRate != null ? "plan" : "description" } }
      : estimate ? { quantitySource: estimate.quantitySource, redo: estimate.redo } : null) as StepAnalysis["unitEstimate"],
    meterRows: [] as MeterRow[],
  };
  const ctx: Ctx = { planText: `${plan.description} ${step.name} ${step.description}`, book, rates, limit };
  base.meterRows = [{ meter: "tokens", units: tokens, usd: tokenUsd }];
  if (media) base.meterRows.push({ meter: media.unit, units: mediaUnits, usd: mediaUsd });
  base.planShare = rowsShare(base.meterRows, ctx);
  const options = toolsFor(type)
    .map((tool) => evaluate(tool, base, ctx))
    .sort((a, b) => Number(b.fits) - Number(a.fits) || b.savings.p50 - a.savings.p50 || a.tool.setupHours - b.tool.setupHours);
  // Pick on an expected saving that weights the typical run but counts the bad-run tail.
  // Once the user has calibrated, rank by the share of their weekly limit saved; otherwise by dollars.
  const expected = (option: ToolOption) => rates.calibrated
    ? 0.7 * option.planSavings.p50 + 0.3 * option.planSavings.p90
    : 0.7 * option.savings.p50 + 0.3 * option.savings.p90;
  // A step the description already runs locally (an OpenCV or ffmpeg script, an offline tool) is not
  // auto-switched to a paid per-unit API; those stay listed as alternatives.
  const alreadyLocal = /\blocal(ly)?\b|opencv|\bscript\b|on-device|offline|self-hosted/i.test(stepText);
  const pickable = options.filter((option) => option.fits && !option.tool.alternativeOnly && !(alreadyLocal && option.tool.unit) && expected(option) > 1e-9);
  // Cutting generated seconds keeps the same provider, quality and account, so it is preferred over a vendor swap.
  const techniques = pickable.filter((option) => option.tool.videoSwap);
  const recommended = (techniques.length ? techniques : pickable)
    .sort((a, b) => expected(b) - expected(a) || a.tool.setupHours - b.tool.setupHours)[0] ?? null;
  const extraShare = (r: number) => (roundsInTokens && r > 1 ? 1 - 1 / r : 0);
  const extraTokens = { p50: tokens.p50 * extraShare(rounds.p50), p90: tokens.p90 * extraShare(rounds.p90) };
  const mediaExtra = { p50: mediaRounds.p50 > 1 ? mediaUsd.p50 * (1 - 1 / mediaRounds.p50) : 0, p90: mediaRounds.p90 > 1 ? mediaUsd.p90 * (1 - 1 / mediaRounds.p90) : 0 };
  const extraUsd = { p50: tokenUsd.p50 * extraShare(rounds.p50) + mediaExtra.p50, p90: tokenUsd.p90 * extraShare(rounds.p90) + mediaExtra.p90 };
  return {
    ...base,
    options,
    recommended,
    rework: {
      pFix: model.pFix,
      extraTokens,
      extraUsd,
      pFixAfter: recommended?.tool.pFix ?? null,
      tips: tipsFor(type),
    },
  };
}

function totalsOf(rows: { inputTokens: Pair; outputTokens: Pair; tokenUsd: Pair; mediaUsd: Pair }[]): Totals {
  const totals = emptyTotals();
  for (const row of rows) {
    totals.inputTokens = add(totals.inputTokens, row.inputTokens);
    totals.outputTokens = add(totals.outputTokens, row.outputTokens);
    totals.tokenUsd = add(totals.tokenUsd, row.tokenUsd);
    totals.mediaUsd = add(totals.mediaUsd, row.mediaUsd);
  }
  totals.tokens = add(totals.inputTokens, totals.outputTokens);
  totals.total = add(totals.tokenUsd, totals.mediaUsd);
  return totals;
}

function afterRow(step: StepAnalysis) {
  const option = step.recommended;
  if (!option) return { inputTokens: step.inputTokens, outputTokens: step.outputTokens, tokenUsd: step.tokenUsd, mediaUsd: step.mediaUsd };
  const keep = 1 - Math.min(1, Math.max(0, option.tool.tokenCut));
  return {
    inputTokens: scale(step.inputTokens, keep),
    outputTokens: scale(step.outputTokens, keep),
    tokenUsd: option.after.tokenUsd,
    mediaUsd: option.after.mediaUsd,
  };
}

function meterRows(step: StepAnalysis, after: boolean): MeterRow[] {
  return after && step.recommended ? step.recommended.after.meterRows : step.meterRows;
}

function monthly(totals: Totals, volume: number): Totals {
  return {
    inputTokens: scale(totals.inputTokens, volume),
    outputTokens: scale(totals.outputTokens, volume),
    tokens: scale(totals.tokens, volume),
    tokenUsd: scale(totals.tokenUsd, volume),
    mediaUsd: scale(totals.mediaUsd, volume),
    total: scale(totals.total, volume),
  };
}

export function analyzePlan(
  plan: ActivityPlan,
  options: { mediaBook?: MediaPriceBook; weeklyLimit?: WeeklyLimit; calibration?: UsageCalibration } = {},
): PlanAnalysis {
  const book = options.mediaBook ?? mediaPriceBook(null);
  const limit = options.weeklyLimit ?? defaultWeeklyLimit();
  const unitPrices: Partial<Record<Meter, number>> = {
    image: book.image.price,
    video_second: book.video_second.price,
    tts_1k_chars: book.tts_1k_chars.price,
    lipsync_second: book.lipsync_second.price,
  };
  const rates = deriveRates(options.calibration ?? emptyCalibration(), unitPrices);
  const steps = plan.steps.map((step) => analyzeStep(step, plan, book, { rates, limit }));
  const before = totalsOf(steps);
  const after = totalsOf(steps.map(afterRow));
  const volume = plan.volumePerMonth;
  const monthlyBefore = monthly(before, volume);
  const monthlyAfter = monthly(after, volume);
  const byCost = (rows: { step: StepAnalysis; p90: number }[]) => rows.sort((a, b) => b.p90 - a.p90)[0]?.step ?? null;
  const driverBefore = byCost(steps.map((step) => ({ step, p90: step.total.p90 })));
  const driverAfter = byCost(steps.map((step) => ({ step, p90: afterRow(step).tokenUsd.p90 + afterRow(step).mediaUsd.p90 })));
  const loopTokens = steps.filter((step) => step.type === "lipsync" || step.type === "fixloop").reduce((sum, step) => sum + step.tokens.p50, 0);
  const budget = plan.mediaBudgetUsd ?? null;
  const pct = (from: number, to: number) => (from > 0 ? 1 - to / from : 0);
  return {
    steps,
    before,
    after,
    monthly: { before: monthlyBefore, after: monthlyAfter },
    savings: {
      perRun: { p50: before.total.p50 - after.total.p50, p90: before.total.p90 - after.total.p90 },
      monthly: { p50: monthlyBefore.total.p50 - monthlyAfter.total.p50, p90: monthlyBefore.total.p90 - monthlyAfter.total.p90 },
      tokensPct: { p50: pct(before.tokens.p50, after.tokens.p50), p90: pct(before.tokens.p90, after.tokens.p90) },
      totalPct: { p50: pct(before.total.p50, after.total.p50), p90: pct(before.total.p90, after.total.p90) },
    },
    driver: { before: driverBefore, after: driverAfter, beforeShare: driverBefore && before.total.p90 > 0 ? driverBefore.total.p90 / before.total.p90 : 0 },
    loopShare: before.tokens.p50 > 0 ? loopTokens / before.tokens.p50 : 0,
    weekly: {
      limit,
      rates,
      before: planUsage(steps.flatMap((step) => meterRows(step, false)), volume, limit, rates),
      after: planUsage(steps.flatMap((step) => meterRows(step, true)), volume, limit, rates),
    },
    video: steps.find((step) => step.video)?.video ?? null,
    media: {
      book,
      budget,
      monthlyBefore: monthlyBefore.mediaUsd,
      monthlyAfter: monthlyAfter.mediaUsd,
      overBefore: budget != null && monthlyBefore.mediaUsd.p90 > budget,
      overAfter: budget != null && monthlyAfter.mediaUsd.p90 > budget,
    },
    hasMedia: steps.some((step) => step.mediaUsd.p50 > 0 || step.media != null),
    hasRecommendations: steps.some((step) => step.recommended),
  };
}
