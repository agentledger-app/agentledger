import { months, pct, tokens, usd } from "./format";
import { routeToYaml, routesToLiteLLM } from "./router";
import { analyzePlan, type PlanAnalysis } from "./optimize";
import type { ActivityPlan, PriceBook } from "./types";

export function planToMarkdown(plan: ActivityPlan, book: PriceBook, analysis: PlanAnalysis = analyzePlan(plan)): string {
  const lines: string[] = [
    "AgentLedger",
    "",
    `# ${plan.title}`,
    "",
    plan.summary,
    "",
    `Sensitivity: ${plan.sensitivity}. Frequency: ${plan.frequency}. Volume: ${plan.volumePerMonth.toLocaleString("en-US")} / month.`,
    "",
    plan.sourceNote,
    "",
    "## 1. Workflow",
    "",
    `Control plane: **${plan.controlPlane}**. ${plan.controlPlaneDetail}`,
    "",
    ...plan.steps.map((step, index) => `${index + 1}. **${step.name}** — ${step.actor} · ${step.runtime}${step.modelLabel ? ` · ${step.modelLabel}` : ""}. ${step.why}`),
    "",
    "## 2. What to build",
    "",
    `Platform: **${plan.platform.primary}**. ${plan.platform.reason}`,
    "",
    plan.platform.tradeoff,
    "",
    ...plan.builds.map((item) => `- ${item.count} × ${item.name} (${item.where}). ${item.reason} Trade-off: ${item.tradeoff}`),
    "",
    "## 3. Token plan",
    "",
    `| Step | Tier | p50 | p90 | Baseline |`,
    `| --- | --- | ---: | ---: | ---: |`,
    ...plan.steps.filter((step) => step.p50 || step.baseline).map((step) => `| ${step.name} | ${step.tier} | ${usd(step.p50)} | ${usd(step.p90)} | ${usd(step.baseline)} |`),
    "",
    `- Per task p50 / p90: ${usd(plan.tokenPlan.perTaskP50)} / ${usd(plan.tokenPlan.perTaskP90)}`,
    `- Month p50 / p90: ${usd(plan.tokenPlan.monthlyP50)} / ${usd(plan.tokenPlan.monthlyP90)}`,
    `- Unoptimized baseline month: ${usd(plan.tokenPlan.baselineMonthly)}`,
    `- Savings vs baseline (p50): ${pct(plan.tokenPlan.savingsPct)}`,
    `- Recommended budget (p90 × ${plan.tokenPlan.retryBuffer}): ${usd(plan.tokenPlan.recommendedBudget)}`,
    "",
    plan.tokenPlan.freeLane,
    "",
    plan.tokenPlan.caching,
    "",
    plan.tokenPlan.escalation,
    "",
    "### Assumptions",
    "",
    ...plan.assumptions.map((item) => `- ${item}`),
    "",
    "## 4. ROI",
    "",
  ];
  if (!plan.roi.ready || plan.roi.paybackMonths == null && plan.roi.monthlyLaborValue == null) {
    lines.push("Add an hourly rate and minutes per task to score payback.");
  } else {
    lines.push(
      `- Priority index: ${plan.roi.priorityIndex?.toFixed(1)}`,
      `- Weighted score: ${plan.roi.weightedScore?.toFixed(0)} / 100`,
      `- Monthly labor value: ${usd(plan.roi.monthlyLaborValue ?? 0)}`,
      `- Monthly run cost: ${usd(plan.roi.monthlyRunCost ?? 0)}`,
      `- Payback: ${months(plan.roi.paybackMonths)}`,
      `- Build: ${plan.roi.buildDays} days, ${usd(plan.roi.buildCost ?? 0)}`,
    );
  }
  lines.push("", "## Tool and platform recommendations", "");
  lines.push(`Tokens per run p50 ${tokens(analysis.before.tokens.p50)} -> ${tokens(analysis.after.tokens.p50)}, p90 ${tokens(analysis.before.tokens.p90)} -> ${tokens(analysis.after.tokens.p90)}. Cost per run (tokens + media) p50 ${usd(analysis.before.total.p50)} -> ${usd(analysis.after.total.p50)}, p90 ${usd(analysis.before.total.p90)} -> ${usd(analysis.after.total.p90)}.`, "");
  for (const step of analysis.steps.filter((item) => item.recommended)) {
    const rec = step.recommended!;
    lines.push(`- **${step.name}** (${step.typeLabel}): ${rec.tool.name} [${rec.tool.verified ? "verified price" : "estimate"}]. ${rec.tool.priceNote} Per run ${usd(step.total.p50)} -> ${usd(rec.after.total.p50)} (p50), ${usd(step.total.p90)} -> ${usd(rec.after.total.p90)} (p90).${rec.tool.source ? ` Source: ${rec.tool.source.url}` : ""}`);
  }
  if (analysis.hasMedia) {
    lines.push("", `Media credits per month (separate meter): ${usd(analysis.media.monthlyBefore.p50)} / ${usd(analysis.media.monthlyBefore.p90)} (p50 / p90), ${usd(analysis.media.monthlyAfter.p50)} / ${usd(analysis.media.monthlyAfter.p90)} with swaps.${analysis.media.budget != null ? ` Media budget ${usd(analysis.media.budget)}.` : ""}`);
  }
  const w = analysis.weekly;
  const p2 = (x: number) => pct(x, Math.abs(x) < 0.1 ? 2 : 1);
  lines.push("", `Weekly usage, tokens + media (${w.rates.calibrated ? "calibrated from your usage" : `${w.limit.label}, ${w.limit.confirmed ? "your limit" : "unverified placeholder"}`}): per run p50 ${p2(w.before.perRunP50)} -> ${p2(w.after.perRunP50)} with swaps, p90 ${p2(w.before.perRunP90)} -> ${p2(w.after.perRunP90)}. Week p50 ${p2(w.before.pctP50)}, p90 ${p2(w.before.pctP90)}; with swaps p90 ${p2(w.after.pctP90)}.`);
  lines.push(`Split per run p50: ${w.before.split.map((row) => `${row.label} ${p2(row.perRun.p50)} (${row.basis})`).join(", ")}.`);
  if (analysis.driver.before) lines.push("", `p90 driver: ${analysis.driver.before.name} (${pct(analysis.driver.beforeShare)} of the p90 run cost).`);
  lines.push("", "## Routes", "");
  for (const route of plan.routes) lines.push("```yaml", routeToYaml(route).trimEnd(), "```", "");
  lines.push("## LiteLLM", "", "```yaml", routesToLiteLLM(plan.routes, book).trimEnd(), "```", "");
  lines.push(`Prices as of ${book.asOf}. Input tokens on the plan (engineered, p50): ${tokens(plan.steps.reduce((sum, step) => sum + step.pricing.engP50.input, 0))}.`);
  return lines.join("\n");
}
