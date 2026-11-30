import { describe, expect, it } from "vitest";
import { cachedCallCost, loopInputTokens, uncachedCallCost, workedModel } from "./cost";
import { defaultPriceBook } from "./prices";

describe("cost math", () => {
  const book = defaultPriceBook();

  it("reproduces the report's worked model from the price table", () => {
    const worked = workedModel(book);
    expect(worked).not.toBeNull();
    expect(worked!.allSonnet).toBeCloseTo(2560, 2);
    expect(worked!.withCaching).toBeCloseTo(1574.4, 1);
    expect(worked!.withContext).toBeCloseTo(744, 1);
    expect(worked!.withRouting).toBeCloseTo(395.34, 1);
    expect(worked!.cheapShare).toBeCloseTo(23.34, 1);
  });

  it("charges a cache miss on the prefix at the write multiplier, not the uncached rate", () => {
    const sonnet = book.models.find((model) => model.id === "claude-sonnet-5.5")!;
    const uncached = uncachedCallCost(12000, 800, sonnet);
    const miss = cachedCallCost({
      inputTokens: 12000,
      prefixTokens: 8000,
      outputTokens: 800,
      hitRate: 0,
      model: sonnet,
      cacheWriteMultiplier: book.cacheWriteMultiplier,
    });
    expect(uncached * 80000).toBeCloseTo(2560, 2);
    expect(miss).toBeGreaterThan(uncached);
  });

  it("uses the loop formula n·S + T·n(n−1)/2", () => {
    expect(loopInputTokens(6000, 2000, 20)).toBe(500000);
  });
});
