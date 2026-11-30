import type { VideoSettings } from "./types";

/**
 * Generated-video seconds per episode: episode length × share of the runtime that is generated video
 * × (1 + redo rate). Defaults are planning estimates; every input is editable on the plan page.
 */
export const VIDEO_DEFAULTS = {
  episodeSeconds: 60,
  generatedShare: 1,
  redoRate: 0.1,
  panShare: 0.25,
  loopShare: 0.15,
  characters: 2,
  loopSeconds: 5,
  trimSaving: 0.1,
} as const;

export type ResolvedVideo = {
  episodeSeconds: number;
  episodeSource: "plan" | "step" | "description" | "default";
  generatedShare: number;
  redoRate: number;
  /** Bad-run redo share used for p90. */
  redoRateP90: number;
  panShare: number;
  loopShare: number;
  characters: number;
  charactersSource: "plan" | "description" | "default";
  loopSeconds: number;
  trimSaving: number;
};

export type SecondsPair = { p50: number; p90: number };

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/**
 * The episode length from free text. Takes the longest stated duration, ignoring ranges ("4–12 s")
 * and per-clip figures ("8 s each", "5 s per shot"). Handles "2 min 41 s", "2.5 minutes", "161 s", "161-second".
 */
export function episodeSecondsFrom(text: string): number | null {
  if (!text) return null;
  const found: number[] = [];
  const re = /(\d+(?:\.\d+)?)\s*(?:-\s*)?(min(?:ute)?s?)\b(?:\s*(?:and\s*)?(\d+(?:\.\d+)?)\s*(?:-\s*)?(?:s|secs?|seconds?)\b)?|(\d+(?:\.\d+)?)\s*(?:-\s*)?(?:s|secs?|seconds?)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 3), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 16);
    if (/[–—-]\s*$|\bto\s*$/.test(before) && /\d/.test(before)) continue; // upper end of a range
    if (/^\s*(?:[–—-]|to)\s*\d/.test(after)) continue; // lower end of a range
    if (/^\s*(?:each|per\s+(?:clip|shot|scene|line|still)|clips?\b|shots?\b|loops?\b)/i.test(after)) continue;
    const value = m[1] ? Number(m[1]) * 60 + (m[3] ? Number(m[3]) : 0) : Number(m[4]);
    if (value > 0) found.push(value);
  }
  return found.length ? Math.max(...found) : null;
}

export function charactersFrom(text: string): number | null {
  const m = /\b(\d+|one|two|three|four|five|six|seven|eight)\s+(?:main\s+|recurring\s+|speaking\s+)?characters?\b/i.exec(text ?? "");
  if (!m) return null;
  const n = WORDS[m[1].toLowerCase()] ?? Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Plan settings first, then a duration in the video step's own text, then the description, then 60 s. */
export function resolveVideo(settings: VideoSettings | undefined, stepText: string, description: string): ResolvedVideo {
  const s = settings ?? {};
  const fromPlan = s.episodeSeconds != null && Number(s.episodeSeconds) > 0 ? Number(s.episodeSeconds) : null;
  const fromStep = fromPlan == null ? episodeSecondsFrom(stepText) : null;
  const fromText = fromPlan == null && fromStep == null ? episodeSecondsFrom(description) : null;
  const episodeSeconds = fromPlan ?? fromStep ?? fromText ?? VIDEO_DEFAULTS.episodeSeconds;
  const episodeSource = fromPlan != null ? "plan" : fromStep != null ? "step" : fromText != null ? "description" : "default";
  const redoRate = clamp(s.redoRate, 0, 3, VIDEO_DEFAULTS.redoRate);
  const parsedChars = charactersFrom(`${description} ${stepText}`);
  const characters = s.characters != null && Number(s.characters) > 0 ? Math.round(Number(s.characters)) : parsedChars ?? VIDEO_DEFAULTS.characters;
  const panShare = clamp(s.panShare, 0, 1, VIDEO_DEFAULTS.panShare);
  const loopShare = clamp(s.loopShare, 0, 1 - panShare, Math.min(VIDEO_DEFAULTS.loopShare, 1 - panShare));
  return {
    episodeSeconds,
    episodeSource,
    generatedShare: clamp(s.generatedShare, 0, 1, VIDEO_DEFAULTS.generatedShare),
    redoRate,
    // A bad run redoes about three times as many shots, plus a few long ones (estimate).
    redoRateP90: Math.min(3, Math.max(redoRate, redoRate * 3 + 0.2)),
    panShare,
    loopShare,
    characters,
    charactersSource: s.characters != null && Number(s.characters) > 0 ? "plan" : parsedChars != null ? "description" : "default",
    loopSeconds: clamp(s.loopSeconds, 1, 30, VIDEO_DEFAULTS.loopSeconds),
    trimSaving: clamp(s.trimSaving, 0, 0.9, VIDEO_DEFAULTS.trimSaving),
  };
}

/** Generated seconds before redos. */
export function baseSeconds(v: ResolvedVideo): number {
  return v.episodeSeconds * v.generatedShare;
}

/** Redo multipliers at p50 / p90. */
export function redoRounds(v: ResolvedVideo): SecondsPair {
  return { p50: 1 + v.redoRate, p90: 1 + v.redoRateP90 };
}

export function videoSeconds(v: ResolvedVideo): SecondsPair {
  const base = baseSeconds(v);
  const r = redoRounds(v);
  return { p50: base * r.p50, p90: base * r.p90 };
}

export type VideoTechnique = "pans" | "idle_loop" | "trim" | "combo";

/**
 * Generated seconds after a technique swap. Pans and reused loops take their share of the runtime off
 * generation; each character gets one idle / blink loop (generated once, with redos); trims cut the
 * remaining generated seconds by the trim saving.
 */
export function techniqueSeconds(v: ResolvedVideo, technique: VideoTechnique): SecondsPair {
  const r = redoRounds(v);
  const runtime = v.episodeSeconds * v.generatedShare;
  const loops = v.characters * v.loopSeconds;
  const pans = technique === "pans" || technique === "combo" ? v.panShare : 0;
  const reuse = technique === "idle_loop" || technique === "combo" ? v.loopShare : 0;
  const trim = technique === "trim" || technique === "combo" ? v.trimSaving : 0;
  const generated = runtime * Math.max(0, 1 - pans - reuse) * (1 - trim);
  const loopSeconds = reuse > 0 ? Math.min(loops, runtime * reuse) : 0;
  return { p50: (generated + loopSeconds) * r.p50, p90: (generated + loopSeconds) * r.p90 };
}

export function videoBasis(v: ResolvedVideo): string {
  const source = { plan: "set on this plan", step: "from the step", description: "from the description", default: "default; set the episode length" }[v.episodeSource];
  return `${Math.round(v.episodeSeconds)} s episode (${source}) × ${Math.round(v.generatedShare * 100)}% generated video`;
}
