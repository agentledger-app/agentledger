import { describe, expect, it } from "vitest";
import { heuristicDecompose } from "./decompose";
import { buildPlan } from "./planner";
import { defaultPriceBook } from "./prices";
import { analyzePlan } from "./optimize";
import { budgetSpend, fullForecast, parseBudgetEstimate, type TaskUsage } from "./fullforecast";
import { planEstimateFor, planMeters } from "./planbudget";
import { parseIngestPayload } from "./ingest";
import { EPISODE6, EPISODE6_REQUEST } from "./episode6.fixture";
import { EPISODE6_EXAMPLE, deriveRates, type WeeklyLimit } from "./usage";

const SUPPORT = "Triage inbound customer support emails: classify the intent, pull the order from Shopify, draft a reply from the help center, and send refunds over $100 to a person for approval";
const ep6 = () => buildPlan(heuristicDecompose(EPISODE6), EPISODE6_REQUEST, defaultPriceBook(), { source: "heuristic", sourceNote: "t" });
const support = () => buildPlan(heuristicDecompose(SUPPORT), { ...EPISODE6_REQUEST, description: SUPPORT, volumePerMonth: 3000, mediaBudgetUsd: null, budgetUsd: 20 }, defaultPriceBook(), { source: "heuristic", sourceNote: "t" });
const superLimit: WeeklyLimit = { presetId: "super", label: "Super", unit: "usd", amount: 27.69, confirmed: false };
const calibration = { observations: [EPISODE6_EXAMPLE], savedAt: null };

describe("plan budgets use the full monthly figure", () => {
  it("Episode 6: tokens + media at p50 / p90, with a split, recommended = p90 × 1.25", () => {
    const plan = ep6();
    const analysis = analyzePlan(plan);
    const est = planEstimateFor("plan_x", plan, analysis, "2026-11-29T00:00:00Z");
    expect(est.monthly.p50).toBeCloseTo(analysis.monthly.before.total.p50, 6);
    expect(est.monthly.p90).toBeCloseTo(analysis.monthly.before.total.p90, 6);
    expect(est.split.map((row) => row.meter)).toEqual(expect.arrayContaining(["tokens", "video_second", "image", "tts_1k_chars"]));
    expect(est.recommended).toBe(Math.max(10, Math.round(analysis.monthly.before.total.p90 * 1.25)));
    // The old budget used tokens only.
    expect(est.recommended).toBeGreaterThan(plan.tokenPlan.recommendedBudget * 1.5);
    expect(parseBudgetEstimate(JSON.stringify(est))?.recommended).toBe(est.recommended);
    expect(parseBudgetEstimate("x")).toBeNull();
  });

  it("support email: tokens only, so the budget equals the token figure", () => {
    const plan = support();
    const est = planEstimateFor("plan_s", plan, analyzePlan(plan));
    expect(est.split.map((row) => row.meter)).toEqual(["tokens"]);
    expect(est.monthly.p90).toBeCloseTo(plan.tokenPlan.monthlyP90, 6);
  });

  it("budget spend adds plan-estimated media only for meters the ledger does not record", () => {
    const plan = ep6();
    const est = planEstimateFor("plan_x", plan, analyzePlan(plan));
    const video = est.perRunMedia.find((row) => row.meter === "video_second")!;
    const none = budgetSpend(2, {}, 3, est);
    expect(none.estimatedMedia).toBeCloseTo(est.perRunMedia.reduce((sum, row) => sum + row.usd.p50, 0) * 3, 6);
    const withVideo = budgetSpend(2, { video_second: 20 }, 3, est);
    expect(withVideo.measuredMedia).toBe(20);
    expect(withVideo.estimatedMedia).toBeCloseTo(none.estimatedMedia - video.usd.p50 * 3, 6);
    expect(budgetSpend(5, {}, 10, null).total).toBe(5);
  });
});

describe("forecaster with real data includes media and paid tools", () => {
  const tokenTasks: TaskUsage[] = Array.from({ length: 20 }, (_, i) => ({ taskId: `t${i}`, tokens: 100_000 + i * 10_000, tokenUsd: 1 + i * 0.1, media: {} }));

  it("adds the plan's media, labelled estimated from plan, when records are token calls only", () => {
    const analysis = analyzePlan(ep6());
    const f = fullForecast({ tasks: tokenTasks, planMeters: planMeters(analysis), volume: 4 });
    const est = f.lines.filter((line) => line.origin === "estimated from plan");
    expect(est.map((line) => line.meter)).toEqual(expect.arrayContaining(["video_second", "image"]));
    expect(f.estimated.p50).toBeCloseTo(analysis.before.mediaUsd.p50, 6);
    expect(f.perTask.p50).toBeCloseTo(f.measured.p50 + f.estimated.p50, 9);
    expect(f.monthly.p90).toBeCloseTo(f.perTask.p90 * 4, 9);
    expect(f.weekly).toBeNull(); // no calibration
  });

  it("uses recorded media instead of the estimate for that meter", () => {
    const analysis = analyzePlan(ep6());
    const tasks = tokenTasks.map((task) => ({ ...task, media: { video_second: { units: 175, usd: 24.5 } } }));
    const f = fullForecast({ tasks, planMeters: planMeters(analysis), volume: 4 });
    expect(f.lines.find((line) => line.meter === "video_second")?.origin).toBe("measured");
    expect(f.lines.some((line) => line.meter === "video_second" && line.origin === "estimated from plan")).toBe(false);
  });

  it("shows the weekly % when a calibration exists (Episode 6: recorded 175 s of video ≈ 7.3%)", () => {
    const analysis = analyzePlan(ep6(), { calibration });
    const tasks = tokenTasks.map((task) => ({ ...task, media: { video_second: { units: 175, usd: 24.5 } } }));
    const f = fullForecast({ tasks, planMeters: planMeters(analysis), volume: 4, rates: analysis.weekly.rates, limit: superLimit });
    const video = f.weekly!.split.find((row) => row.meter === "video_second")!;
    expect(video.basis).toBe("calibrated");
    expect(video.p50).toBeCloseTo(0.073, 6);
    expect(f.weekly!.perTask.p50).toBeGreaterThan(0.073);
  });

  it("support email with a token calibration: tokens only", () => {
    const rates = deriveRates({ observations: [{ meter: "tokens", pct: 1, units: 2_000_000 }], savedAt: null }, {});
    const f = fullForecast({ tasks: tokenTasks, planMeters: planMeters(analyzePlan(support())), volume: 3000, rates, limit: superLimit });
    expect(f.lines.map((line) => line.meter)).toEqual(["tokens"]);
    expect(f.weekly!.split[0].basis).toBe("calibrated");
    expect(f.weekly!.perTask.p50).toBeCloseTo((195_000 * 0.01) / 2_000_000, 8); // median of 100k..290k tokens
  });
});

describe("ingest records real media usage", () => {
  it("accepts media fields, with or without tokens", () => {
    const parsed = parseIngestPayload([
      { workflow_id: "wf_ep", task_id: "t1", model: "grok-imagine-video", media_unit: "video_second", media_units: 12, media_cost_usd: 1.68 },
      { workflow_id: "wf_ep", task_id: "t1", media_unit: "image", media_units: 19 },
      { workflow_id: "wf_ep", task_id: "t1", model: "claude-haiku-5.5", input_tokens: 1000, output_tokens: 100 },
      { workflow_id: "wf_ep", task_id: "t1", media_unit: "bogus", media_units: 3 },
    ], "json");
    expect(parsed.calls).toHaveLength(3);
    expect(parsed.rejected).toHaveLength(1);
    expect(parsed.calls[0].meta.media).toEqual({ unit: "video_second", units: 12, costUsd: 1.68 });
    expect(parsed.calls[1].model).toBe("media:image");
    expect(parsed.calls[2].meta.media).toBeUndefined();
  });
});
