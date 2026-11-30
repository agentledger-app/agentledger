import { describe, expect, it } from "vitest";
import { heuristicDecompose } from "./decompose";
import { buildPlan } from "./planner";
import { defaultPriceBook } from "./prices";
import { analyzePlan } from "./optimize";
import { matchStepRule, mediaUnitsFor, stepTypeOf } from "./steptypes";
import { TOOL_CATALOG } from "./tools";
import { mediaPriceBook } from "./media";
import { parseWeeklyLimit, weeklyUsage, USAGE_PRESETS } from "./usage";
import { EPISODE, REQUEST } from "./episode.fixture";

const book = defaultPriceBook();
const episodePlan = () => buildPlan(heuristicDecompose(EPISODE), REQUEST, book, { source: "heuristic", sourceNote: "test" });

describe("step classification", () => {
  it("labels every animation step with its media or loop category", () => {
    const steps = heuristicDecompose(EPISODE).steps;
    expect(steps.map((step) => step.category)).toEqual(["drafting", "tts", "media_image", "media_video", "lipsync", "qc", "fixloop", "render"]);
  });

  it("does not file lip sync, QC or fix rounds under research, other or integration", () => {
    for (const text of ["lip sync the dialogue to the voice track", "QC review of every shot for lip sync", "fix rounds for the shots that fail QC", "Retake the failed shots"]) {
      const rule = matchStepRule(text);
      expect(rule, text).not.toBeNull();
      expect(["research", "other", "integration"]).not.toContain(rule!.category);
    }
  });

  it("re-reads old plans' generic steps from their names", () => {
    expect(stepTypeOf({ category: "other", name: "Lip sync the dialogue", description: "", kind: "agent" })).toBe("lipsync");
    expect(stepTypeOf({ category: "integration", name: "Render and encode the final episode", description: "", kind: "code" })).toBe("render");
    expect(stepTypeOf({ category: "approval", name: "Approve the QC report", description: "", kind: "approval" })).toBe("approval");
  });

  it("reads durations and counts for media units", () => {
    expect(mediaUnitsFor("media_video", "animate into 60 seconds of clips", "")?.perRun).toBe(60);
    expect(mediaUnitsFor("media_video", "animate the shots", "a 2 minute episode")?.perRun).toBe(120);
    expect(mediaUnitsFor("media_image", "generate 12 character images", "")?.perRun).toBe(12);
    expect(mediaUnitsFor("tts", "voice track", "60 seconds")?.perRun).toBeCloseTo(1);
    expect(mediaUnitsFor("drafting", "write", "")).toBeNull();
  });
});

describe("rounds model in the planner", () => {
  it("counts lip sync and fix rounds as frontier coding loops and multiplies tokens by rounds", () => {
    const plan = episodePlan();
    const lipsync = plan.steps.find((step) => step.category === "lipsync")!;
    const fix = plan.steps.find((step) => step.category === "fixloop")!;
    const qc = plan.steps.find((step) => step.category === "qc")!;
    expect(lipsync.tier).toBe("frontier");
    expect(fix.tier).toBe("frontier");
    expect(qc.runtime).toBe("QC monitor");
    expect(lipsync.roundsP50).toBeGreaterThan(1);
    expect(lipsync.roundsP90).toBeGreaterThanOrEqual(lipsync.roundsP50!);

    const single = heuristicDecompose(EPISODE);
    single.steps = single.steps.map((step) => (step.category === "lipsync" ? { ...step, roundsP50: 1, roundsP90: 1 } : step));
    const once = buildPlan(single, REQUEST, book, { source: "heuristic", sourceNote: "test" }).steps.find((step) => step.category === "lipsync")!;
    expect(lipsync.pricing.engP50.input / once.pricing.engP50.input).toBeCloseTo(lipsync.roundsP50!, 5);
  });
});

describe("tool swaps, media meter, weekly usage, rework", () => {
  const analysis = analyzePlan(episodePlan());
  const byType = (type: string) => analysis.steps.find((step) => step.type === type)!;

  it("finds lip-sync and fix loops as the bulk of tokens, as Animation Bot reported", () => {
    expect(analysis.loopShare).toBeGreaterThan(0.9);
    expect(analysis.driver.before?.type).toBe("lipsync");
  });

  it("recommends a script, API or plain code per step and cuts tokens and cost", () => {
    expect(byType("render").recommended?.tool.id).toBe("ffmpeg-script");
    expect(byType("qc").recommended?.tool.id).toBe("qc-script");
    expect(byType("lipsync").recommended?.tool.id).toBe("sync-lipsync-2");
    expect(byType("fixloop").recommended?.tool.id).toBe("spec-checklist");
    expect(byType("media_video").recommended?.tool.videoSwap).toBe("combo");
    expect(analysis.after.tokens.p50).toBeLessThan(analysis.before.tokens.p50 * 0.4);
    expect(analysis.after.total.p90).toBeLessThan(analysis.before.total.p90);
    expect(analysis.steps.every((step) => step.options.every((option) => Number.isFinite(option.savings.p50)))).toBe(true);
  });

  it("only picks Rhubarb for 2D sprite characters", () => {
    expect(byType("lipsync").options.find((option) => option.tool.id === "rhubarb")?.fits).toBe(false);
    const twoD = buildPlan(heuristicDecompose(EPISODE.replace("Kids' animation", "Kids' 2D cartoon with sprite mouth shapes")), REQUEST, book, { source: "heuristic", sourceNote: "t" });
    expect(analyzePlan(twoD).steps.find((step) => step.type === "lipsync")?.recommended?.tool.id).toBe("rhubarb");
  });

  it("meters media credits separately from tokens, with retakes and a budget line", () => {
    const video = byType("media_video");
    expect(video.mediaUsd.p50).toBeCloseTo(60 * 0.14 * 1.1, 5); // 60 s × (1 + 10% redos)
    expect(video.mediaUsd.p90).toBeGreaterThan(video.mediaUsd.p50);
    expect(analysis.before.mediaUsd.p50).toBeGreaterThan(0);
    expect(analysis.before.total.p50).toBeCloseTo(analysis.before.tokenUsd.p50 + analysis.before.mediaUsd.p50, 9);
    expect(analysis.media.budget).toBeNull();
    const withBudget = analyzePlan({ ...episodePlan(), mediaBudgetUsd: 10 });
    expect(withBudget.media.overBefore).toBe(true);
    const edited = mediaPriceBook({ video_second: 0.07 });
    expect(edited.video_second.verified).toBe(false);
    expect(analyzePlan(episodePlan(), { mediaBook: edited }).steps.find((step) => step.type === "media_video")!.mediaUsd.p50).toBeCloseTo(60 * 0.07 * 1.1, 5);
  });

  it("computes weekly usage and warns when p90 is over the limit", () => {
    const usage = weeklyUsage(10, 40, 52 / 12, { presetId: "custom_usd", label: "x", unit: "usd", amount: 20, confirmed: true });
    expect(usage.runsPerWeek).toBeCloseTo(1);
    expect(usage.pctP50).toBeCloseTo(0.5);
    expect(usage.overP90).toBe(true);
    const tokensLimit = analyzePlan(episodePlan(), { weeklyLimit: { presetId: "custom_tokens", label: "t", unit: "tokens", amount: 1_000_000, confirmed: true } });
    expect(tokensLimit.weekly.before.usedP50).toBeCloseTo(tokensLimit.before.tokens.p50 * (4 * 12) / 52, 3);
    expect(parseWeeklyLimit("not json").presetId).toBe("super");
    expect(parseWeeklyLimit(JSON.stringify({ presetId: "custom_tokens", unit: "tokens", amount: 5, confirmed: true })).unit).toBe("tokens");
    expect(USAGE_PRESETS.find((preset) => preset.id === "super")!.note).toMatch(/unverified/i);
  });

  it("gives rework probability, extra tokens and first-time-right tips", () => {
    const lipsync = byType("lipsync");
    expect(lipsync.rework.pFix).toBeGreaterThan(0.3);
    expect(lipsync.rework.extraTokens.p50).toBeGreaterThan(0);
    expect(lipsync.rework.extraTokens.p90).toBeGreaterThan(lipsync.rework.extraTokens.p50);
    expect(lipsync.rework.tips.join(" ")).toMatch(/front-facing/i);
    expect(byType("media_image").rework.tips.join(" ")).toMatch(/seed/i);
    expect(lipsync.rework.pFixAfter).toBeLessThan(lipsync.rework.pFix);
  });
});

describe("tool catalog honesty", () => {
  it("never claims a verified price without a source, and labels the rest estimates", () => {
    for (const tool of TOOL_CATALOG) {
      if (tool.verified) expect(tool.source, tool.id).not.toBeNull();
      expect(tool.tokenCut).toBeGreaterThanOrEqual(0);
      expect(tool.tokenCut).toBeLessThanOrEqual(1);
    }
    expect(TOOL_CATALOG.some((tool) => !tool.verified)).toBe(true);
  });
});
