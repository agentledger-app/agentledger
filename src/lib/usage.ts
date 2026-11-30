/**
 * Subscription weekly usage. Vendors do not publish weekly caps in tokens or dollars, so every preset is a
 * placeholder the user should confirm or replace with the figure on their usage page.
 */
export type WeeklyLimitUnit = "usd" | "tokens";

export type WeeklyLimit = {
  presetId: string;
  label: string;
  unit: WeeklyLimitUnit;
  amount: number;
  confirmed: boolean;
};

export type UsagePreset = {
  id: string;
  label: string;
  unit: WeeklyLimitUnit;
  amount: number;
  note: string;
};

const WEEKS_PER_MONTH = 52 / 12;
const PLUS_MONTHLY = 8;
const PRICING_URL = "https://cursor.com/pricing";

function placeholder(multiple: number): number {
  return Math.round(((PLUS_MONTHLY * multiple) / WEEKS_PER_MONTH) * 100) / 100;
}

/**
 * The 4× / 15× / 50× multiples and the $8 Plus price are from cursor.com/pricing (checked 2026-11-29).
 * The dollar amount is a placeholder: it assumes Plus includes about its own price in API-equivalent usage.
 */
export const USAGE_PRESETS: UsagePreset[] = [
  { id: "plus", label: "Grok / Cursor Plus", unit: "usd", amount: placeholder(1), note: "Placeholder, unverified. Basic usage tier." },
  { id: "premium", label: "Grok / Cursor Premium", unit: "usd", amount: placeholder(4), note: "Placeholder, unverified. 4× Plus usage per the pricing page." },
  { id: "super", label: "Grok / Cursor Super", unit: "usd", amount: placeholder(15), note: "Placeholder, unverified. 15× Plus usage per the pricing page." },
  { id: "ultra", label: "Grok / Cursor Ultra", unit: "usd", amount: placeholder(50), note: "Placeholder, unverified. 50× Plus usage per the pricing page." },
  { id: "custom_usd", label: "Custom (API-equivalent $ / week)", unit: "usd", amount: 25, note: "Enter your own weekly limit." },
  { id: "custom_tokens", label: "Custom (tokens / week)", unit: "tokens", amount: 5_000_000, note: "Enter your own weekly token limit." },
];

export const USAGE_SOURCE = { label: "cursor.com/pricing", url: PRICING_URL, checked: "2026-11-29" };

export function defaultWeeklyLimit(): WeeklyLimit {
  const preset = USAGE_PRESETS.find((item) => item.id === "super") as UsagePreset;
  return { presetId: preset.id, label: preset.label, unit: preset.unit, amount: preset.amount, confirmed: false };
}

export function parseWeeklyLimit(raw: string | null | undefined): WeeklyLimit {
  if (!raw) return defaultWeeklyLimit();
  try {
    const parsed = JSON.parse(raw) as Partial<WeeklyLimit>;
    const preset = USAGE_PRESETS.find((item) => item.id === parsed.presetId);
    const unit: WeeklyLimitUnit = parsed.unit === "tokens" ? "tokens" : "usd";
    const amount = Number(parsed.amount);
    if (!Number.isFinite(amount) || amount <= 0) return defaultWeeklyLimit();
    return { presetId: preset?.id ?? "custom_usd", label: preset?.label ?? "Custom", unit, amount, confirmed: Boolean(parsed.confirmed) };
  } catch {
    return defaultWeeklyLimit();
  }
}

export function runsPerWeek(volumePerMonth: number): number {
  return Math.max(0, volumePerMonth) / WEEKS_PER_MONTH;
}

export type WeeklyUsage = {
  runsPerWeek: number;
  usedP50: number;
  usedP90: number;
  pctP50: number;
  pctP90: number;
  overP90: boolean;
  overP50: boolean;
};

/** Weekly share of the limit for a per-run usage (tokens or token dollars). */
export function weeklyUsage(perRunP50: number, perRunP90: number, volumePerMonth: number, limit: WeeklyLimit): WeeklyUsage {
  const runs = runsPerWeek(volumePerMonth);
  const usedP50 = perRunP50 * runs;
  const usedP90 = perRunP90 * runs;
  const pctP50 = limit.amount > 0 ? usedP50 / limit.amount : 0;
  const pctP90 = limit.amount > 0 ? usedP90 / limit.amount : 0;
  return { runsPerWeek: runs, usedP50, usedP90, pctP50, pctP90, overP50: pctP50 > 1, overP90: pctP90 > 1 };
}

/* ------------------------------------------------------------------------------------------------
 * Calibration from measured usage. The user enters what a real run used (for example 7.3% of the
 * weekly limit for 175 s of 720p video) and the app derives a plan-% rate per unit. Calibrated rates
 * replace the placeholder dollar limit for that meter. Other meters are scaled from the implied
 * API-equivalent weekly dollars of the media observations, and labelled that way.
 * ---------------------------------------------------------------------------------------------- */

export type Meter = "tokens" | "image" | "video_second" | "tts_1k_chars" | "lipsync_second" | "api_usd";
/** Any meter can be calibrated: the observed % of the weekly limit for X units of that type. */
export type CalibratedMeter = Meter;
export const CALIBRATION_METERS: { meter: Meter; label: string; unitLabel: string; placeholderPct: string; placeholderUnits: string }[] = [
  { meter: "tokens", label: "Tokens", unitLabel: "million tokens", placeholderPct: "e.g. 0.8", placeholderUnits: "e.g. 1.5" },
  { meter: "image", label: "Images", unitLabel: "images", placeholderPct: "e.g. 0.4", placeholderUnits: "e.g. 23" },
  { meter: "video_second", label: "Video", unitLabel: "seconds of video", placeholderPct: "7.3", placeholderUnits: "175" },
  { meter: "tts_1k_chars", label: "Voice (TTS)", unitLabel: "thousand characters", placeholderPct: "e.g. 0.1", placeholderUnits: "e.g. 3" },
  { meter: "lipsync_second", label: "Lip sync", unitLabel: "seconds of lip-synced video", placeholderPct: "e.g. 0.5", placeholderUnits: "e.g. 160" },
  { meter: "api_usd", label: "Paid APIs", unitLabel: "dollars of API spend", placeholderPct: "e.g. 1", placeholderUnits: "e.g. 3.50" },
];
/** Multiplier from the form's unit to the stored unit (tokens are entered in millions, TTS in thousands of characters). */
export const CALIBRATION_INPUT_SCALE: Record<Meter, number> = { tokens: 1_000_000, image: 1, video_second: 1, tts_1k_chars: 1, lipsync_second: 1, api_usd: 1 };

export const METER_LABELS: Record<Meter, string> = {
  tokens: "Tokens (LLM work)",
  image: "Images",
  video_second: "Video seconds",
  tts_1k_chars: "Voice (TTS)",
  lipsync_second: "Lip sync",
  api_usd: "Paid APIs and tools ($)",
};

export type UsageObservation = { meter: CalibratedMeter; pct: number; units: number; note?: string };
export type UsageCalibration = { observations: UsageObservation[]; savedAt: string | null };

/** Shown as an example and as form placeholders; never applied unless the user saves it. */
export const EPISODE6_EXAMPLE: UsageObservation = {
  meter: "video_second",
  pct: 7.3,
  units: 175,
  note: "Episode 6: 19 GenerateVideo 720p clips (4–12 s each, about 175 s in all) plus 4 still redos used 7.3% of the Super weekly limit",
};

export function emptyCalibration(): UsageCalibration {
  return { observations: [], savedAt: null };
}

export function cleanObservation(meter: string, pct: unknown, units: unknown, note?: string): UsageObservation | null {
  if (!(meter in METER_LABELS)) return null;
  const p = Number(pct);
  const u = Number(units);
  if (!Number.isFinite(p) || !Number.isFinite(u) || p <= 0 || p > 100 || u <= 0) return null;
  return { meter: meter as Meter, pct: p, units: u, ...(note ? { note: note.slice(0, 200) } : {}) };
}

export function parseCalibration(raw: string | null | undefined): UsageCalibration {
  if (!raw) return emptyCalibration();
  try {
    const parsed = JSON.parse(raw) as Partial<UsageCalibration>;
    const observations = (Array.isArray(parsed.observations) ? parsed.observations : [])
      .map((item) => cleanObservation(String(item?.meter), item?.pct, item?.units, item?.note))
      .filter((item): item is UsageObservation => item != null);
    return { observations, savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : null };
  } catch {
    return emptyCalibration();
  }
}

export type PlanRates = {
  /** Share of the weekly limit (0–1) per unit, per calibrated meter. */
  perUnit: Partial<Record<Meter, number>>;
  /** API-equivalent dollars per 100% of the weekly limit, implied by the media observations. */
  impliedLimitUsd: number | null;
  calibrated: boolean;
  observations: UsageObservation[];
};

/** unitPrice: list price per unit of each media meter, used to imply a dollar scale for uncalibrated meters. */
export function deriveRates(calibration: UsageCalibration, unitPrice: Partial<Record<Meter, number>>): PlanRates {
  const perUnit: Partial<Record<Meter, number>> = {};
  const implied: number[] = [];
  let direct: number | null = null;
  for (const obs of calibration.observations) {
    perUnit[obs.meter] = obs.pct / 100 / obs.units;
    if (obs.meter === "api_usd") direct = obs.units / (obs.pct / 100);
    const price = unitPrice[obs.meter];
    if (obs.meter !== "tokens" && obs.meter !== "api_usd" && price && price > 0) implied.push((obs.units * price) / (obs.pct / 100));
  }
  return {
    perUnit,
    // A dollar observation is the most direct scale; otherwise average what the media observations imply.
    impliedLimitUsd: direct ?? (implied.length ? implied.reduce((a, b) => a + b, 0) / implied.length : null),
    calibrated: calibration.observations.length > 0,
    observations: calibration.observations,
  };
}

export type MeterBasis = "calibrated" | "scaled" | "placeholder" | "not_counted" | "free";

export const BASIS_LABELS: Record<MeterBasis, string> = {
  calibrated: "calibrated from your usage",
  scaled: "scaled from your calibration (estimate)",
  placeholder: "placeholder",
  not_counted: "not counted (calibrate it)",
  free: "no plan usage",
};

/** Share of the weekly limit (0–1) for one meter's per-run usage. */
export function meterShare(meter: Meter, units: number, usd: number, rates: PlanRates, limit: WeeklyLimit): { share: number; basis: MeterBasis } {
  const rate = rates.perUnit[meter];
  if (rate != null) return { share: (meter === "api_usd" ? usd : units) * rate, basis: "calibrated" };
  if (meter !== "tokens" && usd <= 0) return { share: 0, basis: "free" };
  if (rates.impliedLimitUsd) return { share: usd / rates.impliedLimitUsd, basis: "scaled" };
  if (limit.amount <= 0) return { share: 0, basis: "not_counted" };
  if (limit.unit === "usd") return { share: usd / limit.amount, basis: "placeholder" };
  if (meter === "tokens") return { share: units / limit.amount, basis: "placeholder" };
  return { share: 0, basis: "not_counted" };
}

export type MeterRow = { meter: Meter; units: { p50: number; p90: number }; usd: { p50: number; p90: number }; source?: string };

export type MeterSplit = {
  meter: Meter;
  label: string;
  basis: MeterBasis;
  perRun: { p50: number; p90: number };
  units: { p50: number; p90: number };
  usd: { p50: number; p90: number };
  source?: string;
};

export type PlanUsage = WeeklyUsage & {
  perRunP50: number;
  perRunP90: number;
  split: MeterSplit[];
  tokensShareP50: number;
  mediaShareP50: number;
  driver: "tokens" | "media" | null;
};

export function sumMeters(rows: MeterRow[]): MeterRow[] {
  const by = new Map<Meter, MeterRow>();
  for (const row of rows) {
    const cur = by.get(row.meter) ?? { meter: row.meter, units: { p50: 0, p90: 0 }, usd: { p50: 0, p90: 0 } };
    if (row.source) cur.source = cur.source ? (cur.source.includes(row.source) ? cur.source : `${cur.source}, ${row.source}`) : row.source;
    cur.units = { p50: cur.units.p50 + row.units.p50, p90: cur.units.p90 + row.units.p90 };
    cur.usd = { p50: cur.usd.p50 + row.usd.p50, p90: cur.usd.p90 + row.usd.p90 };
    by.set(row.meter, cur);
  }
  return [...by.values()];
}

/** Per-run and weekly share of the limit, counting tokens and every media meter, with the split. */
export function planUsage(rows: MeterRow[], volumePerMonth: number, limit: WeeklyLimit, rates: PlanRates): PlanUsage {
  const order: Meter[] = ["tokens", "video_second", "image", "tts_1k_chars", "lipsync_second", "api_usd"];
  const split = sumMeters(rows)
    .sort((a, b) => order.indexOf(a.meter) - order.indexOf(b.meter))
    .map((row) => {
      const p50 = meterShare(row.meter, row.units.p50, row.usd.p50, rates, limit);
      const p90 = meterShare(row.meter, row.units.p90, row.usd.p90, rates, limit);
      return { meter: row.meter, label: METER_LABELS[row.meter], basis: p50.basis, perRun: { p50: p50.share, p90: p90.share }, units: row.units, usd: row.usd, source: row.source };
    });
  const perRunP50 = split.reduce((sum, row) => sum + row.perRun.p50, 0);
  const perRunP90 = split.reduce((sum, row) => sum + row.perRun.p90, 0);
  const tokensP50 = split.filter((row) => row.meter === "tokens").reduce((sum, row) => sum + row.perRun.p50, 0);
  const runs = runsPerWeek(volumePerMonth);
  const pctP50 = perRunP50 * runs;
  const pctP90 = perRunP90 * runs;
  return {
    runsPerWeek: runs,
    usedP50: pctP50 * limit.amount,
    usedP90: pctP90 * limit.amount,
    pctP50,
    pctP90,
    overP50: pctP50 > 1,
    overP90: pctP90 > 1,
    perRunP50,
    perRunP90,
    split,
    tokensShareP50: perRunP50 > 0 ? tokensP50 / perRunP50 : 0,
    mediaShareP50: perRunP50 > 0 ? 1 - tokensP50 / perRunP50 : 0,
    driver: perRunP50 > 0 ? (tokensP50 / perRunP50 >= 0.5 ? "tokens" : "media") : null,
  };
}
