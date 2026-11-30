import { ROUNDS } from "./steptypes";
import type { MediaUnit, MediaUnits } from "./steptypes";
import type { Category, UnitOverride } from "./types";
import { episodeSecondsFrom, type ResolvedVideo } from "./video";

/**
 * Quantity and redo estimates for every metered unit, read from the workflow description where it says
 * so (counts, lengths, durations, redo rates) and otherwise derived from the episode length, with any
 * value the user set on the plan taking precedence. Every default is labelled where it is used.
 */

export type RedoModel = { p50: number; p90: number; rate: number; source: "plan" | "description" | "default" };

export type UnitEstimate = { media: NonNullable<MediaUnits>; redo: RedoModel; quantitySource: "plan" | "step" | "description" | "derived" | "default" };

const UNIT_FOR: Partial<Record<Category, MediaUnit>> = {
  media_image: "image",
  media_video: "video_second",
  tts: "tts_1k_chars",
  lipsync: "lipsync_second",
};

const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20 };

function numberFrom(token: string): number {
  return WORD_NUM[token.toLowerCase()] ?? Number(token);
}

/** p90 redo share: about three times as many redos plus 20 points (estimate). */
export function redoFromRate(rate: number, source: RedoModel["source"]): RedoModel {
  const r = Math.max(0, Math.min(3, rate));
  return { rate: r, p50: 1 + r, p90: 1 + Math.min(3, Math.max(r, r * 3 + 0.2)), source };
}

function defaultRedo(category: Category): RedoModel {
  if (category === "media_video") return redoFromRate(0.1, "default");
  const model = ROUNDS[category];
  if (!model) return { rate: 0, p50: 1, p90: 1, source: "default" };
  return { rate: model.p50 - 1, p50: model.p50, p90: model.p90, source: "default" };
}

const REDO_WORDS: Partial<Record<Category, string>> = {
  media_image: "(?:still|image|frame|illustration|picture)s?",
  media_video: "(?:clip|shot|video)s?",
  tts: "(?:line|voice|audio|take)s?",
  lipsync: "(?:lip[- ]?sync|mouth)s?",
};

/** A redo rate from text: "10% redos", "redo rate 15%", or "4 still redos" against the step's quantity. */
export function redoRateFrom(category: Category, text: string, quantity: number): number | null {
  const pct = /(\d+(?:\.\d+)?)\s*%\s*(?:of\s+(?:the\s+)?\w+\s+)?(?:redos?|retakes?|re-?generations?|re-?rolls?)\b|(?:redo|retake)\s+rate\s*(?:of\s*|is\s*|:\s*)?(\d+(?:\.\d+)?)\s*%/i.exec(text);
  if (pct) return Number(pct[1] ?? pct[2]) / 100;
  const words = REDO_WORDS[category];
  if (words && quantity > 0) {
    const count = new RegExp(`(\\d+|${Object.keys(WORD_NUM).join("|")})\\s+${words}\\s+(?:redos?|retakes?|re-?generated|redone)\\b|(\\d+|${Object.keys(WORD_NUM).join("|")})\\s+(?:redos?|retakes?)\\s+(?:of\\s+(?:the\\s+)?)?${words}`, "i").exec(text);
    if (count) return numberFrom(count[1] ?? count[2]) / quantity;
  }
  return null;
}

function imageCount(text: string): number | null {
  const m = /(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty)\s*(?:character |scene |background |key ?|story ?board )?(?:images?|stills?|frames?|illustrations?|pictures?|thumbnails?|keyframes?)\b/i.exec(text);
  return m ? numberFrom(m[1]) : null;
}

function sceneCount(text: string): number | null {
  const m = /(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty)\s*(?:scenes?|shots?|panels?)\b/i.exec(text);
  return m ? numberFrom(m[1]) : null;
}

function charCount(text: string): number | null {
  const words = /([\d,]+)\s*words?\b/i.exec(text);
  if (words) return Number(words[1].replace(/,/g, "")) * 6; // about 6 characters per word with spaces
  const chars = /([\d,]+)\s*(?:characters|chars)\s+(?:of\s+)?(?:text|script|dialogue|narration)/i.exec(text);
  if (chars) return Number(chars[1].replace(/,/g, ""));
  const lines = /(\d+)\s*(?:dialogue |voice |spoken )?lines\b/i.exec(text);
  if (lines) return Number(lines[1]) * 80; // about 80 characters per spoken line
  return null;
}

/** Seconds per still when only the episode length is known: one still per ~8 s of runtime (estimate). */
export const SECONDS_PER_STILL = 8;
/** About 1,000 characters per minute of speech (ElevenLabs treats 1,000 characters as about a minute). */
export const CHARS_PER_MINUTE = 1000;

/**
 * Units per run (before redos) and the redo model for one step. `episode` is the plan's resolved video /
 * episode length model; `override` is what the user set on the plan for this step.
 */
export function estimateUnits(category: Category, stepText: string, planText: string, episode: ResolvedVideo | null, override?: UnitOverride): UnitEstimate | null {
  const unit = UNIT_FOR[category];
  if (!unit || category === "media_video") return null; // video uses the episode model in video.ts
  const length = episode && episode.episodeSource !== "default" ? episode.episodeSeconds : episodeSecondsFrom(stepText) ?? episodeSecondsFrom(planText);
  let quantity: number;
  let basis: string;
  let source: UnitEstimate["quantitySource"];
  if (override?.quantity != null && override.quantity >= 0) {
    quantity = override.quantity;
    source = "plan";
    basis = unit === "tts_1k_chars" ? `${Math.round(quantity * 1000).toLocaleString("en-US")} characters (set on this plan)` : unit === "image" ? `${quantity} images (set on this plan)` : `${quantity} s (set on this plan)`;
  } else if (unit === "image") {
    const step = imageCount(stepText);
    const plan = step == null ? imageCount(planText) : null;
    const scenes = step == null && plan == null ? sceneCount(stepText) ?? sceneCount(planText) : null;
    if (step != null || plan != null) {
      quantity = (step ?? plan)!;
      source = step != null ? "step" : "description";
      basis = `${quantity} images from the description`;
    } else if (scenes != null) {
      quantity = scenes;
      source = "derived";
      basis = `${scenes} images, one per scene / shot in the description`;
    } else if (length) {
      quantity = Math.max(1, Math.round(length / SECONDS_PER_STILL));
      source = "derived";
      basis = `${quantity} images, one per ~${SECONDS_PER_STILL} s of a ${Math.round(length)} s episode (estimate)`;
    } else {
      quantity = 8;
      source = "default";
      basis = "8 images per run (default; put a count or length in the description, or set it below)";
    }
  } else if (unit === "tts_1k_chars") {
    const chars = charCount(stepText) ?? charCount(planText);
    if (chars != null) {
      quantity = chars / 1000;
      source = "description";
      basis = `${chars.toLocaleString("en-US")} characters from the description`;
    } else {
      const seconds = length ?? 60;
      const c = Math.round((seconds / 60) * CHARS_PER_MINUTE);
      quantity = c / 1000;
      source = length ? "derived" : "default";
      basis = `${c.toLocaleString("en-US")} characters (~${Math.round(seconds)} s of speech${length ? "" : ", default 60 s"})`;
    }
  } else {
    const seconds = length ?? 60;
    quantity = seconds;
    source = length ? "derived" : "default";
    basis = `${Math.round(seconds)} s of dialogue video${length ? "" : " (default 60 s; set the length)"}`;
  }
  const parsed = override?.redoRate != null ? null : redoRateFrom(category, stepText, quantity) ?? redoRateFrom(category, planText, quantity);
  const redo = override?.redoRate != null ? redoFromRate(override.redoRate, "plan") : parsed != null ? redoFromRate(parsed, "description") : defaultRedo(category);
  return { media: { unit, perRun: quantity, basis }, redo, quantitySource: source };
}
