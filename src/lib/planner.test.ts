import { describe, expect, it } from "vitest";
import { assessOpportunity } from "./roi";
import { defaultPriceBook } from "./prices";
import { buildPlan, choosePlatform } from "./planner";
import type { Decomposition, PlanRequest } from "./types";

const policy: Decomposition = {
  title: "Policy obligation extraction",
  summary: "Nightly extraction of obligations from a confidential corpus.",
  steps: [
    { id: "t", name: "Nightly corpus watch", kind: "trigger", category: "integration", description: "", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 0 },
    { id: "f", name: "Fetch changed documents", kind: "code", category: "integration", description: "", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 1 },
    { id: "e", name: "Extract obligations", kind: "agent", category: "extraction", description: "", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 2, saasHops: 0 },
    { id: "v", name: "Validate schema", kind: "code", category: "integration", description: "", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 0 },
    { id: "w", name: "Write the register", kind: "code", category: "integration", description: "", writesSideEffect: true, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 1 },
  ],
};

function request(overrides: Partial<PlanRequest> = {}): PlanRequest {
  return {
    description: "Extract policy obligations from client documents every night and write the register.",
    volumePerMonth: 10000,
    frequency: "nightly",
    sensitivity: "client_confidential",
    budgetUsd: 500,
    minutesPerTask: 12,
    hourlyRate: 95,
    errorCost: 40,
    ...overrides,
  };
}

describe("planner and ROI", () => {
  const book = defaultPriceBook();

  it("keeps n8n as the control plane and prices a confidential nightly extraction", () => {
    const plan = buildPlan(policy, request(), book, { source: "seed", sourceNote: "test" });
    expect(plan.controlPlane).toBe("n8n");
    expect(plan.steps.some((step) => /redact/i.test(step.name))).toBe(true);
    expect(plan.steps.some((step) => step.kind === "approval")).toBe(true);
    expect(plan.tokenPlan.perTaskP90).toBeGreaterThanOrEqual(plan.tokenPlan.perTaskP50);
    expect(plan.tokenPlan.savingsPct).toBeGreaterThan(0.4);
    expect(plan.tokenPlan.monthlyP90).toBeCloseTo(plan.tokenPlan.perTaskP90 * 10000);
    expect(plan.tokenPlan.freeLane.toLowerCase()).toContain("excluded");
    const extract = plan.steps.find((step) => step.name === "Extract obligations");
    expect(extract?.modelId).toBe("claude-haiku-5.5");
    expect(extract?.escalateTo).toMatch(/Sonnet/);
    expect(plan.roi.paybackMonths).not.toBeNull();
    expect(plan.roi.priorityIndex).toBeGreaterThan(0);
    const realtime = buildPlan(policy, request({ frequency: "realtime" }), book, { source: "seed", sourceNote: "test" });
    expect(realtime.tokenPlan.monthlyP50).toBeGreaterThan(plan.tokenPlan.monthlyP50);
  });

  it("sends a long durable loop to LangGraph", () => {
    const choice = choosePlatform(
      [
        { id: "a", name: "Investigate", kind: "agent", category: "research", description: "", writesSideEffect: false, needsDurableState: true, unknownPath: true, loopIterations: 18, toolCount: 6, saasHops: 1 },
      ],
      "Investigate a case file over several hours.",
      400,
      "internal",
    );
    expect(choice.worker).toBe("langgraph");
    expect(choice.controlPlane).toBe("n8n");
  });

  it("scores the section 2 formula in dollars for payback and raw units for priority", () => {
    const result = assessOpportunity({
      volume: 1000,
      minutesPerTask: 12,
      hourlyRate: 80,
      errorCost: 5,
      pSuccess: 0.8,
      buildCost: 10000,
      monthlyRunCost: 200,
      frequency: 1,
      verifiability: 0.9,
      valuePerRun: 0.85,
      errorTolerance: 0.9,
      dataReadiness: 0.8,
      tokenIntensityInverse: 0.7,
    });
    expect(result.monthlyLaborValue).toBeCloseTo(12800);
    expect(result.priorityIndex).toBeCloseTo(768000 / 10200);
    expect(result.paybackMonths).toBeCloseTo(10000 / (12800 - 200));
    expect(result.weightedScore).toBeCloseTo(100 * (0.25 * 1 + 0.2 * 0.9 + 0.2 * 0.85 + 0.15 * 0.9 + 0.1 * 0.8 + 0.1 * 0.7));
    expect(result.residualErrorCost).toBeCloseTo(1000 * 0.2 * 5);
  });
});
