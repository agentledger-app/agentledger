import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { defaultPriceBook } from "./prices";
import { previewRoute, routesToLiteLLM } from "./router";
import type { RouteSpec } from "./types";

const route: RouteSpec = {
  route: "extract_obligations",
  constraints: {
    sensitivity: "client_confidential",
    max_cost_per_task_p90: 0.02,
    latency_p95_ms: 8000,
  },
  candidates: [
    { model: "claude-haiku-5.5", lane: "cheap" },
    { model: "openrouter/some-free", lane: "free" },
    { model: "gpt-6-luna", lane: "cheap", role: "fallback" },
    { model: "claude-sonnet-5.5", lane: "mid", when: "validation_failed or difficulty>0.7" },
  ],
  cache: { provider_sticky: true, prefix_ttl: "1h" },
  predict: { show_monthly_cost_at_volume: [5000, 20000, 100000] },
  assumptions: {
    input_tokens: 6000,
    prefix_tokens: 5000,
    output_tokens: 500,
    calls: 1,
    cache_hit_rate: 0.85,
    escalation_rate: 0.1,
    escalation_rate_p90: 0.25,
  },
};

describe("LiteLLM export", () => {
  const book = defaultPriceBook();

  it("emits a proxy config the YAML parser accepts", () => {
    const text = routesToLiteLLM([route], book);
    const doc = parse(text) as {
      model_list: { model_name: string; litellm_params: { model: string; api_key?: string }; model_info: { input_cost_per_token: number } }[];
      router_settings: { routing_strategy: string; fallbacks?: Record<string, string[]>[] };
      litellm_settings: { cache: boolean; cache_params: { ttl: number } };
      general_settings: { master_key: string };
    };
    expect(doc.model_list.length).toBeGreaterThanOrEqual(3);
    expect(doc.router_settings.routing_strategy).toBe("simple-shuffle");
    expect(doc.litellm_settings.cache).toBe(true);
    expect(doc.litellm_settings.cache_params.ttl).toBe(3600);
    expect(doc.general_settings.master_key).toBe("os.environ/LITELLM_MASTER_KEY");
    const names = doc.model_list.map((entry) => entry.model_name);
    expect(names).toContain("extract_obligations");
    expect(names.join(" ")).not.toMatch(/free/i);
    const primary = doc.model_list.find((entry) => entry.model_name === "extract_obligations");
    expect(primary?.litellm_params.model).toBe("anthropic/claude-haiku-5.5");
    expect(primary?.litellm_params.api_key).toBe("os.environ/ANTHROPIC_API_KEY");
    expect(primary?.model_info.input_cost_per_token).toBeCloseTo(0.1 / 1e6);
    const fallbacks = doc.router_settings.fallbacks ?? [];
    const group = fallbacks.find((item) => item.extract_obligations);
    expect(group?.extract_obligations?.length).toBeGreaterThanOrEqual(2);
    expect(text).toMatch(/validation_failed or difficulty>0\.7/);
  });

  it("previews p50 and p90 at the requested volumes and flags a blown ceiling", () => {
    const preview = previewRoute(route, book);
    expect(preview.droppedFree).toEqual(["openrouter/some-free"]);
    expect(preview.volumes.map((row) => row.volume)).toEqual([5000, 20000, 100000]);
    expect(preview.perTaskP90).toBeGreaterThanOrEqual(preview.perTaskP50);
    expect(preview.perTaskP50).toBeGreaterThan(0);
    expect(preview.volumes[2].p90).toBeCloseTo(preview.perTaskP90 * 100000);
    expect(preview.baselinePerTask).toBeGreaterThan(preview.perTaskP50);
  });
});
