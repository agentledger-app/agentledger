import type { Category, DecomposedStep, PricedStep } from "./types";
import { episodeSecondsFrom } from "./video";

/**
 * Step types for media and build-loop work: image and video generation, voice, lip sync, render,
 * QC and fix loops. Each type has keyword rules, a rounds model (expected attempts at p50 / p90),
 * a fix-round probability, and first-time-right tips. All numbers here are planning estimates.
 */

export const MEDIA_CATEGORIES = new Set<Category>(["media_image", "media_video", "tts", "lipsync", "render", "qc", "fixloop"]);

export const CATEGORY_LABELS: Record<Category, string> = {
  triage: "Triage",
  extraction: "Extraction",
  monitoring: "Monitoring",
  rag: "Answer with sources",
  drafting: "Drafting",
  support: "Support",
  research: "Research",
  coding: "Coding",
  media_image: "Image generation",
  media_video: "Image-to-video",
  tts: "Voice (TTS)",
  lipsync: "Lip sync",
  render: "Render / encode",
  qc: "QC / review",
  fixloop: "Fix rounds",
  integration: "Integration",
  approval: "Approval",
  other: "Other",
};

/** How the planner counts the work: lip sync, render and fix rounds are coding loops; QC is monitoring. */
export const WORK_CLASS: Partial<Record<Category, "coding" | "monitoring" | "media">> = {
  lipsync: "coding",
  fixloop: "coding",
  render: "coding",
  qc: "monitoring",
  media_image: "media",
  media_video: "media",
  tts: "media",
};

type Rule = { category: Category; pattern: RegExp; loopIterations: number; toolCount: number; unknownPath: boolean };

/** Order matters: the first match wins. Fix rounds, then QC (a QC step may mention lip sync), then lip sync before voice, video before image. */
export const STEP_RULES: Rule[] = [
  { category: "fixloop", pattern: /\bfix(es|ing)? (rounds?|loops?|pass(es)?|the (failed|failing|broken))|\brework\b|\bretakes?\b|\bre-?do\b|\bre-?generate (the )?(failed|failing)|repair (the )?(shots?|frames?|clips?)|fail(ed|s)? (the )?qc/i, loopIterations: 8, toolCount: 4, unknownPath: true },
  { category: "qc", pattern: /\bqc\b|\bqa\b|quality (check|control|review|assurance)|review (every|each|all|the) (shot|frame|scene|clip)s?|inspect (the )?(shots?|frames?|clips?|render)|continuity check/i, loopIterations: 4, toolCount: 2, unknownPath: false },
  { category: "lipsync", pattern: /lip[\s-]?sync|lipsync|mouth (shapes?|movement|animation)|viseme|talking[\s-]head/i, loopIterations: 12, toolCount: 4, unknownPath: true },
  { category: "render", pattern: /\brender(ing)?\b|\bencod(e|ing)\b|transcod|ffmpeg|\bmux\b|stitch (the )?(clips?|shots?|scenes?)|composit(e|ing)|export the (final )?(video|episode|cut)/i, loopIterations: 3, toolCount: 2, unknownPath: false },
  { category: "media_video", pattern: /image[\s-]?to[\s-]?video|text[\s-]?to[\s-]?video|\banimat(e|ing)\b.*\b(image|still|character|frame|scene)s?|video (generation|gen\b)|generate (the )?(video|clips?)/i, loopIterations: 1, toolCount: 1, unknownPath: false },
  { category: "tts", pattern: /\btts\b|text[\s-]?to[\s-]?speech|voice[\s-]?over|voice (track|lines?|acting)|narrat(e|ion|or)|\bdub(bing)?\b|speech synthesis/i, loopIterations: 1, toolCount: 1, unknownPath: false },
  { category: "media_image", pattern: /image gen|generate (the )?(\d+ )?(character |scene |background )?(images?|stills?|keyframes?|art|illustrations?|thumbnails?|sprites?)|(character|scene|background) (images?|art|sheets?|design)|illustrat|text[\s-]?to[\s-]?image|concept art|storyboard (frames|images)/i, loopIterations: 1, toolCount: 1, unknownPath: false },
];

export function matchStepRule(text: string): Rule | null {
  return STEP_RULES.find((rule) => rule.pattern.test(text)) ?? null;
}

/** The step type for analysis. Plans made before the media categories existed are re-read from their names. */
export function stepTypeOf(step: Pick<PricedStep, "category" | "name" | "description" | "kind">): Category {
  if (MEDIA_CATEGORIES.has(step.category)) return step.category;
  if (step.kind === "trigger" || step.kind === "approval" || step.kind === "human" || step.kind === "handoff") return step.category;
  const rule = matchStepRule(`${step.name}. ${step.description}`);
  return rule ? rule.category : step.category;
}

export type RoundsModel = { p50: number; p90: number; pFix: number };

/**
 * Expected attempts per run. p50 rounds = 1 + pFix × typical extra rounds. p90 is the bad-run count.
 * Estimates from typical generative media pipelines, not measured on your data.
 */
export const ROUNDS: Partial<Record<Category, RoundsModel>> = {
  lipsync: { p50: 1.6, p90: 3, pFix: 0.55 },
  fixloop: { p50: 1.8, p90: 3.5, pFix: 0.65 },
  qc: { p50: 1.3, p90: 2.2, pFix: 0.3 },
  render: { p50: 1.15, p90: 1.8, pFix: 0.15 },
  media_video: { p50: 1.5, p90: 3, pFix: 0.4 },
  media_image: { p50: 1.6, p90: 3, pFix: 0.35 },
  tts: { p50: 1.15, p90: 1.6, pFix: 0.15 },
  coding: { p50: 1, p90: 1, pFix: 0.35 },
};

export function roundsFor(category: Category): RoundsModel {
  return ROUNDS[category] ?? { p50: 1, p90: 1, pFix: 0.1 };
}

export const FIRST_TIME_RIGHT: Partial<Record<Category, string[]>> = {
  lipsync: [
    "Prompt for front-facing, still characters with the mouth clearly visible. Side angles and fast motion are the usual reason lip sync needs fix rounds.",
    "Generate the voice track first and lock it. Lip sync against a final audio file, never a draft.",
    "For 2D characters, use a fixed mouth-shape set (visemes) so lip sync is a lookup, not a model loop.",
  ],
  fixloop: [
    "Write a one-page spec checklist (duration, resolution, fps, character list, framing) before any code or generation, and check outputs against it.",
    "Fix only the shots that failed, with the failure reason in the prompt. Do not regenerate the whole episode.",
    "Cap fix rounds at two per shot, then hand the shot to a person.",
  ],
  qc: [
    "Make QC a script first: ffprobe for duration, fps and audio drift, then send only flagged frames to a model.",
    "Check a few keyframes per shot, not every frame.",
  ],
  render: [
    "Render with one saved ffmpeg command and fixed settings. Do not ask an agent to rebuild the command each run.",
  ],
  media_video: [
    "Lock seeds and reuse style or character reference images so a retake matches the last one.",
    "Keep clips short (5–10 s) and the camera still; long or moving shots fail more often.",
  ],
  media_image: [
    "Build a character sheet once (front view, neutral pose) and pass it as a reference to every scene.",
    "Lock the seed and style prompt per character so retakes stay on-model.",
  ],
  tts: [
    "Lock one voice id and settings per character; regenerate single lines, not the whole track.",
  ],
  coding: [
    "Write the spec checklist and tests before the agent starts coding, so it stops when they pass.",
  ],
};

export function tipsFor(category: Category): string[] {
  return FIRST_TIME_RIGHT[category] ?? ["Validate the output against a schema or rule so a failure is caught once, not by a retry loop."];
}

export type MediaUnit = "image" | "video_second" | "tts_1k_chars" | "lipsync_second";

export type MediaUnits = { unit: MediaUnit; perRun: number; basis: string } | null;

function durationSeconds(text: string): number | null {
  const minutes = /(\d+(?:\.\d+)?)\s*(?:-|\s)?(?:min|mins|minute|minutes)\b/i.exec(text);
  if (minutes) return Number(minutes[1]) * 60;
  const seconds = /(\d+(?:\.\d+)?)\s*(?:-|\s)?(?:s|sec|secs|second|seconds)\b/i.exec(text);
  if (seconds) return Number(seconds[1]);
  return null;
}

/**
 * Media units per run for a step, before retakes. Reads a duration or an image count from the step
 * text or the plan description; otherwise uses a stated default.
 */
export function mediaUnitsFor(category: Category, stepText: string, planText: string): MediaUnits {
  const seconds = durationSeconds(stepText) ?? episodeSecondsFrom(planText);
  if (category === "media_image") {
    const count = /(\d+)\s*(?:character |scene |background )?(?:images?|stills?|frames?|illustrations?|scenes?)\b/i.exec(stepText) ?? /(\d+)\s*(?:images?|scenes?)\b/i.exec(planText);
    if (count) return { unit: "image", perRun: Number(count[1]), basis: `${count[1]} images from the description` };
    return { unit: "image", perRun: 8, basis: "8 images per run (default; put a count in the description to change it)" };
  }
  if (category === "media_video") {
    return seconds
      ? { unit: "video_second", perRun: seconds, basis: `${seconds} s of video from the description` }
      : { unit: "video_second", perRun: 30, basis: "30 s of video per run (default)" };
  }
  if (category === "lipsync") {
    return seconds
      ? { unit: "lipsync_second", perRun: seconds, basis: `${seconds} s of dialogue video` }
      : { unit: "lipsync_second", perRun: 30, basis: "30 s of dialogue video (default)" };
  }
  if (category === "tts") {
    const s = seconds ?? 60;
    // About 900–1,000 characters per minute of speech (ElevenLabs treats 1,000 characters as about a minute).
    const chars = Math.round((s / 60) * 1000);
    return { unit: "tts_1k_chars", perRun: chars / 1000, basis: `${chars.toLocaleString("en-US")} characters (~${Math.round(s)} s of speech${seconds ? "" : ", default"})` };
  }
  return null;
}

export function isMediaStep(step: DecomposedStep | PricedStep): boolean {
  return MEDIA_CATEGORIES.has(step.category);
}
