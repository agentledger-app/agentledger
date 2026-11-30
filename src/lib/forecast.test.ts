import { describe, expect, it } from "vitest";
import { forecastFromTaskCosts, percentile, projectMonthEnd, RETRY_CONTINGENCY } from "./forecast";

describe("forecaster", () => {
  it("interpolates p50 and p90", () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(values, 50)).toBeCloseTo(5.5);
    expect(percentile(values, 90)).toBeCloseTo(9.1);
    expect(percentile([4], 90)).toBe(4);
    expect(percentile([], 50)).toBe(0);
  });

  it("projects monthly burn and a p90 budget with the retry buffer", () => {
    const forecast = forecastFromTaskCosts([0.01, 0.02, 0.03, 0.04], 1000);
    expect(forecast.samples).toBe(4);
    expect(forecast.enough).toBe(false);
    expect(forecast.p50).toBeCloseTo(percentile([0.01, 0.02, 0.03, 0.04], 50));
    expect(forecast.monthlyP50).toBeCloseTo(forecast.p50 * 1000);
    expect(forecast.monthlyP90).toBeCloseTo(forecast.p90 * 1000);
    expect(forecast.recommendedBudget).toBeCloseTo(forecast.monthlyP90 * RETRY_CONTINGENCY);
    expect(forecast.contingency).toBe(1.25);
  });

  it("projects month-end burn from the pace so far", () => {
    expect(projectMonthEnd(280, 14, 30)).toBeCloseTo(600);
  });
});
