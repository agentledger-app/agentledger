import { describe, expect, it } from "vitest";
import { capGroupSavings, lintGroups, lintPromptText, type Finding } from "./linter";
import { defaultPriceBook } from "./prices";
import { previewRoute, uniqueRouteNames } from "./router";
import { buildPlan } from "./planner";
import type { Decomposition } from "./types";

const book = defaultPriceBook();

describe("linter savings are not double-counted", () => {
  it("caps overlapping findings below the step cost", () => {
    const findings = [37.46, 33.88, 31.42].map((savingsUsd, index) => ({ id: String(index), savingsUsd, detail: "d" }) as Finding);
    capGroupSavings(findings, 71.77);
    const total = findings.reduce((sum, finding) => sum + finding.savingsUsd, 0);
    expect(total).toBeLessThan(71.77);
    expect(findings[0].savingsUsd).toBeGreaterThan(findings[2].savingsUsd);
  });

  it("keeps per-step totals under the step's cost for a heavy step", () => {
    const rows = lintGroups([
      { workflowId: "w", workflowName: "Support", step: "answer", modelId: "claude-sonnet-5.5", inputTokens: 40_000_000, cachedTokens: 2_000_000, outputTokens: 4_000_000, calls: 5000, prefixFields: ["timestamp"], toolSchemaTokens: 9000, toolResultTokens: 30_000_000, toolResultRaw: true },
    ], book);
    const model = book.models.find((item) => item.id === "claude-sonnet-5.5")!;
    const cost = (38_000_000 * model.inputPerMtok + 2_000_000 * model.inputPerMtok * model.cacheReadMultiplier + 4_000_000 * model.outputPerMtok) / 1e6;
    expect(rows.length).toBeGreaterThan(2);
    expect(rows.reduce((sum, row) => sum + row.savingsUsd, 0)).toBeLessThan(cost);
  });
});

describe("prompt linter", () => {
  it("returns nothing for a clean prompt so the page can say so", () => {
    expect(lintPromptText("You are a helpful classifier. Return one of: billing, refund, other.")).toEqual([]);
  });
  it("catches volatile fields written in plain language", () => {
    expect(lintPromptText("Current time: 2026-11-29T16:55Z\nRequest id: abc\nYou classify tickets.")[0]?.title).toMatch(/unstable/);
  });
});

describe("router export", () => {
  it("makes unique, plan-prefixed route names", () => {
    const names = uniqueRouteNames("Triage inbound customer support emails", ["classify_intent", "answer_with_citations", "classify_intent"], new Set(["triage_inbound_customer_support.classify_intent"]));
    expect(new Set(names).size).toBe(3);
    expect(names[0]).toBe("triage_inbound_customer_support.classify_intent_2");
    expect(names[1]).toBe("triage_inbound_customer_support.answer_with_citations");
  });

  it("exports a route for every model step, with a baseline that matches the plan", () => {
    const support: Decomposition = {
      title: "Support",
      summary: "",
      steps: [
        { id: "t", name: "Ticket created", kind: "trigger", category: "integration", description: "", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 1 },
        { id: "c", name: "Classify intent", kind: "agent", category: "triage", description: "", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 0 },
        { id: "r", name: "Answer with citations", kind: "agent", category: "rag", description: "", writesSideEffect: false, needsDurableState: false, unknownPath: true, loopIterations: 2, toolCount: 4, saasHops: 0 },
      ],
    };
    const plan = buildPlan(support, { description: "support", volumePerMonth: 3000, frequency: "realtime", sensitivity: "internal", budgetUsd: 100, minutesPerTask: null, hourlyRate: null, errorCost: null }, book, { source: "seed", sourceNote: "t" });
    expect(plan.routes.length).toBe(2);
    for (const route of plan.routes) {
      const step = plan.steps.find((item) => route.route === item.name.toLowerCase().replace(/[^a-z0-9]+/g, "_"))!;
      expect(previewRoute(route, book).baselinePerTask).toBeCloseTo(step.baseline, 6);
    }
  });
});
