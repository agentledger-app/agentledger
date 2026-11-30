import { planBudgetEstimate, type PlanBudgetEstimate, type PlanMeter } from "./fullforecast";
import type { PlanAnalysis } from "./optimize";
import type { ActivityPlan } from "./types";

/** Non-token meters of a plan, per run, from its analysis (media units and paid tools). */
export function planMeters(analysis: PlanAnalysis): PlanMeter[] {
  return analysis.weekly.before.split
    .filter((row) => row.meter !== "tokens")
    .map((row) => ({ meter: row.meter, label: row.label, units: row.units, usd: row.usd, source: row.source }));
}

export function planEstimateFor(planId: string, plan: ActivityPlan, analysis: PlanAnalysis, now?: string): PlanBudgetEstimate {
  return planBudgetEstimate({
    planId,
    workflowId: plan.workflowId,
    volume: plan.volumePerMonth,
    meters: planMeters(analysis),
    tokenUsdPerRun: analysis.before.tokenUsd,
    contingency: plan.tokenPlan.retryBuffer || undefined,
    now,
  });
}
