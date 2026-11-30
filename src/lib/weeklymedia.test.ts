import { describe, expect, it } from "vitest";
import { heuristicDecompose } from "./decompose";
import { buildPlan } from "./planner";
import { defaultPriceBook } from "./prices";
import { analyzePlan } from "./optimize";
import { matchStepRule } from "./steptypes";
import { TOOL_CATALOG } from "./tools";
import {
  EPISODE6_EXAMPLE,
  cleanObservation,
  deriveRates,
  emptyCalibration,
  meterShare,
  parseCalibration,
  planUsage,
  type UsageCalibration,
  type WeeklyLimit,
} from "./usage";
import { charactersFrom, episodeSecondsFrom, resolveVideo, techniqueSeconds, videoSeconds } from "./video";
import { EPISODE6, EPISODE6_REQUEST } from "./episode6.fixture";

const ep6Plan = () => buildPlan(heuristicDecompose(EPISODE6), EPISODE6_REQUEST, defaultPriceBook(), { source: "heuristic", sourceNote: "test" });
const calibrated: UsageCalibration = { observations: [EPISODE6_EXAMPLE], savedAt: "2026-11-29T23:00:00Z" };
const superPlaceholder: WeeklyLimit = { presetId: "super", label: "Super", unit: "usd", amount: 27.69, confirmed: false };

describe("video seconds from episode length", () => {
  it("reads the episode length and ignores per-clip ranges", () => {
    expect(episodeSecondsFrom("Kids' episode, about 161 s, clips of 4–12 s each")).toBe(161);
    expect(episodeSecondsFrom("a 2 min 41 s cartoon")).toBe(161);
    expect(episodeSecondsFrom("a 161-second episode")).toBe(161);
    expect(episodeSecondsFrom("clips of 8 s each")).toBeNull();
    expect(episodeSecondsFrom("no length here")).toBeNull();
    expect(charactersFrom("two characters")).toBe(2);
  });

  it("estimates about 177 s for a 161 s episode at the defaults (observed about 175 s)", () => {
    const v = resolveVideo(undefined, "animate the stills", "about 161 s episode");
    expect(v.episodeSource).toBe("description");
    const s = videoSeconds(v);
    expect(s.p50).toBeCloseTo(177.1, 1);
    expect(Math.abs(s.p50 - 175) / 175).toBeLessThan(0.03);
    expect(s.p90).toBeGreaterThan(s.p50);
  });

  it("uses plan settings over the description, and defaults to 60 s, not 30 s", () => {
    expect(resolveVideo({ episodeSeconds: 90, redoRate: 0 }, "", "161 s").episodeSeconds).toBe(90);
    expect(videoSeconds(resolveVideo({ episodeSeconds: 100, generatedShare: 0.5, redoRate: 0.2 }, "", "")).p50).toBeCloseTo(60, 5);
    expect(resolveVideo(undefined, "animate the shots", "an episode").episodeSeconds).toBe(60);
  });

  it("cuts generated seconds with pans, reused loops and trims", () => {
    const v = resolveVideo(undefined, "", "161 s, two characters");
    const combo = techniqueSeconds(v, "combo").p50;
    // 161 × 60% × 90% + 2 × 5 s loops, then × 1.1 redos
    expect(combo).toBeCloseTo((161 * 0.6 * 0.9 + 10) * 1.1, 5);
    expect(techniqueSeconds(v, "pans").p50).toBeCloseTo(161 * 0.75 * 1.1, 5);
    expect(techniqueSeconds(v, "trim").p50).toBeLessThan(videoSeconds(v).p50);
  });
});

describe("calibration and weekly % with media", () => {
  it("derives about 0.042% per video second from 7.3% for 175 s", () => {
    const rates = deriveRates(calibrated, { video_second: 0.14 });
    expect(rates.perUnit.video_second! * 100).toBeCloseTo(0.0417, 3);
    expect(rates.impliedLimitUsd).toBeCloseTo((175 * 0.14) / 0.073, 3);
    expect(meterShare("video_second", 175, 24.5, rates, superPlaceholder)).toEqual({ share: expect.closeTo(0.073, 6), basis: "calibrated" });
    expect(meterShare("tokens", 1000, 1, rates, superPlaceholder).basis).toBe("scaled");
    expect(meterShare("tokens", 1000, 1, deriveRates(emptyCalibration(), {}), superPlaceholder).basis).toBe("placeholder");
  });

  it("validates and round-trips observations, and never applies the example by default", () => {
    expect(cleanObservation("video_second", 7.3, 175)).toEqual({ meter: "video_second", pct: 7.3, units: 175 });
    expect(cleanObservation("video_second", 0, 175)).toBeNull();
    expect(cleanObservation("audio", 5, 10)).toBeNull();
    expect(parseCalibration("garbage").observations).toEqual([]);
    expect(parseCalibration(JSON.stringify(calibrated)).observations).toHaveLength(1);
    expect(analyzePlan(ep6Plan()).weekly.rates.calibrated).toBe(false);
  });

  it("counts media in the weekly % (uncalibrated, with the dollar placeholder)", () => {
    const analysis = analyzePlan(ep6Plan(), { weeklyLimit: superPlaceholder });
    const video = analysis.weekly.before.split.find((row) => row.meter === "video_second")!;
    expect(video.perRun.p50).toBeGreaterThan(0);
    expect(video.basis).toBe("placeholder");
    expect(analysis.weekly.before.driver).toBe("media");
    const tokensOnly = analysis.weekly.before.split.find((row) => row.meter === "tokens")!.perRun.p50;
    expect(analysis.weekly.before.perRunP50).toBeGreaterThan(tokensOnly * 2);
  });

  it("with a token limit, media is only counted once calibrated", () => {
    const tokenLimit: WeeklyLimit = { presetId: "custom_tokens", label: "t", unit: "tokens", amount: 5_000_000, confirmed: true };
    const rows = [{ meter: "video_second" as const, units: { p50: 100, p90: 150 }, usd: { p50: 14, p90: 21 } }];
    expect(planUsage(rows, 4, tokenLimit, deriveRates(emptyCalibration(), {})).split[0].basis).toBe("not_counted");
    expect(planUsage(rows, 4, tokenLimit, deriveRates(calibrated, { video_second: 0.14 })).split[0].basis).toBe("calibrated");
  });

  it("Episode 6: about 7–8% for video plus a little for the rest (observed 8.5%), about 4–5% with swaps", () => {
    const analysis = analyzePlan(ep6Plan(), { weeklyLimit: superPlaceholder, calibration: calibrated });
    const before = analysis.weekly.before;
    const video = before.split.find((row) => row.meter === "video_second")!;
    expect(video.basis).toBe("calibrated");
    expect(video.perRun.p50).toBeGreaterThan(0.07);
    expect(video.perRun.p50).toBeLessThan(0.08);
    expect(before.perRunP50).toBeGreaterThan(0.075);
    expect(before.perRunP50).toBeLessThan(0.095);
    const videoAfter = analysis.weekly.after.split.find((row) => row.meter === "video_second")!;
    expect(videoAfter.perRun.p50).toBeGreaterThan(0.035);
    expect(videoAfter.perRun.p50).toBeLessThan(0.05);
    expect(analysis.weekly.after.perRunP50).toBeLessThan(0.06);
    // The lip sync here is already a local OpenCV script, so no paid lip-sync API is auto-recommended.
    expect(analysis.steps.find((item) => item.type === "lipsync")!.recommended?.tool.unit ?? null).toBeNull();
    const step = analysis.steps.find((item) => item.type === "media_video")!;
    expect(step.recommended?.tool.id).toBe("video-combo");
    expect(step.recommended!.planSavings.p50).toBeGreaterThan(0.025);
    // Only one step is metered as video (the script step is not image-to-video).
    expect(analysis.steps.filter((item) => item.type === "media_video")).toHaveLength(1);
    expect(analysis.steps.find((item) => item.type === "media_image")?.media?.perRun).toBe(19);
  });
});

describe("video swap catalog", () => {
  it("lists pans, idle loops, trims and 480p, with 480p as a test-it alternative at a verified API price", () => {
    const ids = TOOL_CATALOG.filter((tool) => tool.appliesTo.includes("media_video")).map((tool) => tool.id);
    for (const id of ["video-combo", "ken-burns", "idle-loop", "min-length-clips", "grok-video-480p"]) expect(ids).toContain(id);
    const p480 = TOOL_CATALOG.find((tool) => tool.id === "grok-video-480p")!;
    expect(p480.alternativeOnly).toBe(true);
    expect(p480.verified).toBe(true);
    expect(p480.unitPrice).toBeLessThan(0.14);
    expect(p480.priceNote).toMatch(/test it/i);
    for (const id of ["idle-loop", "min-length-clips", "video-combo"]) expect(TOOL_CATALOG.find((tool) => tool.id === id)!.verified).toBe(false);
  });

  it("does not treat a title that says 'animation' as an image-to-video step", () => {
    expect(matchStepRule("Kids' animation episode (two characters): write the script")?.category).not.toBe("media_video");
    expect(matchStepRule("generate 19 character stills for the scenes")?.category).toBe("media_image");
  });
});

describe("every unit estimated from the description, with plan overrides", () => {
  it("reads image counts, scenes, word counts and redo rates; derives from the episode length otherwise", async () => {
    const { estimateUnits, redoRateFrom } = await import("./units");
    const ep = resolveVideo(undefined, "", "a 160 s episode");
    expect(estimateUnits("media_image", "generate 19 character stills", "", ep, undefined)!.media.perRun).toBe(19);
    expect(estimateUnits("media_image", "generate the character art", "12 scenes", null, undefined)!.media.perRun).toBe(12);
    const derived = estimateUnits("media_image", "generate the character art", "a 160 s episode", ep, undefined)!;
    expect(derived.media.perRun).toBe(20); // one still per ~8 s
    expect(derived.quantitySource).toBe("derived");
    expect(estimateUnits("tts", "voice the 600 words of narration", "", null, undefined)!.media.perRun).toBeCloseTo(3.6, 5);
    expect(estimateUnits("lipsync", "lip sync the dialogue", "a 160 s episode", ep, undefined)!.media.perRun).toBe(160);
    expect(redoRateFrom("media_image", "19 stills with 4 still redos", 19)).toBeCloseTo(4 / 19, 5);
    expect(redoRateFrom("media_video", "expect 15% redos", 0)).toBeCloseTo(0.15, 5);
    expect(estimateUnits("media_image", "generate 10 images with a redo rate of 20%", "", null, undefined)!.redo.p50).toBeCloseTo(1.2, 5);
  });

  it("uses per-step overrides from the plan", async () => {
    const { estimateUnits } = await import("./units");
    const est = estimateUnits("media_image", "generate 19 stills", "", null, { quantity: 30, redoRate: 0.25 })!;
    expect(est.media.perRun).toBe(30);
    expect(est.redo.p50).toBeCloseTo(1.25, 5);
    expect(est.quantitySource).toBe("plan");
    const plan = ep6Plan();
    const imageStep = plan.steps.find((step) => /stills/.test(step.name))!;
    const analysis = analyzePlan({ ...plan, units: { [imageStep.id]: { quantity: 19, redoRate: 4 / 19 } } }, { calibration: calibrated });
    const img = analysis.steps.find((step) => step.id === imageStep.id)!;
    expect(img.mediaUnits.p50).toBeCloseTo(23, 5); // 19 stills + 4 redos
  });

  it("counts a paid API a swap adds (billed in dollars) in the weekly %", () => {
    const desc = "Kids' episode, about 160 s: generate the voice track; lip sync the dialogue to the voice track; render the episode";
    const plan = buildPlan(heuristicDecompose(desc), { ...EPISODE6_REQUEST, description: desc }, defaultPriceBook(), { source: "heuristic", sourceNote: "t" });
    const analysis = analyzePlan(plan);
    const lip = analysis.steps.find((step) => step.type === "lipsync")!;
    const sync = lip.options.find((option) => option.tool.id === "sync-lipsync-2")!;
    const api = sync.after.meterRows.find((row) => row.meter === "api_usd")!;
    expect(api.usd.p50).toBeGreaterThan(0);
    expect(sync.after.planShare.p50).toBeGreaterThan(0);
  });
});

describe("non-media workflow (support email triage)", () => {
  const SUPPORT = "Triage inbound customer support emails: classify the intent, pull the order from Shopify, draft a reply from the help center, and send refunds over $100 to a person for approval";
  const supportPlan = () => buildPlan(heuristicDecompose(SUPPORT), { ...EPISODE6_REQUEST, description: SUPPORT, volumePerMonth: 3000, mediaBudgetUsd: null }, defaultPriceBook(), { source: "heuristic", sourceNote: "t" });

  it("has only the token meter, and the weekly % follows a token calibration", () => {
    const tokenCal: UsageCalibration = { observations: [{ meter: "tokens", pct: 1, units: 2_000_000 }], savedAt: null };
    const analysis = analyzePlan(supportPlan(), { calibration: tokenCal, weeklyLimit: superPlaceholder });
    const split = analysis.weekly.before.split;
    expect(split.map((row) => row.meter)).toEqual(["tokens"]);
    expect(split[0].basis).toBe("calibrated");
    const tokensPerRun = analysis.before.tokens.p50;
    expect(analysis.weekly.before.perRunP50).toBeCloseTo((tokensPerRun * 0.01) / 2_000_000, 10);
    expect(analysis.weekly.before.pctP50).toBeCloseTo(analysis.weekly.before.perRunP50 * (3000 * 12) / 52, 8);
    expect(analysis.weekly.before.driver).toBe("tokens");
    expect(analysis.hasMedia).toBe(false);
  });

  it("uses the placeholder dollar limit when not calibrated, and a dollar calibration when given", () => {
    const plain = analyzePlan(supportPlan(), { weeklyLimit: superPlaceholder });
    expect(plain.weekly.before.split[0].basis).toBe("placeholder");
    expect(plain.weekly.before.perRunP50).toBeCloseTo(plain.before.tokenUsd.p50 / 27.69, 10);
    const usdCal = analyzePlan(supportPlan(), { weeklyLimit: superPlaceholder, calibration: { observations: [{ meter: "api_usd", pct: 2, units: 10 }], savedAt: null } });
    expect(usdCal.weekly.rates.impliedLimitUsd).toBeCloseTo(500, 6);
    expect(usdCal.weekly.before.split[0].basis).toBe("scaled");
    expect(usdCal.weekly.before.perRunP50).toBeCloseTo(plain.before.tokenUsd.p50 / 500, 10);
  });
});
