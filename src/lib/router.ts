import { findModel } from "./prices";
import { cachedCallCost, mixCost, uncachedCallCost } from "./cost";
import type { PriceBook, RouteSpec, Sensitivity } from "./types";

const FREE_BLOCKED: Sensitivity[] = ["internal", "client_confidential", "restricted"];

export type RoutePreview = {
  route: string;
  perTaskP50: number;
  perTaskP90: number;
  baselinePerTask: number;
  volumes: { volume: number; p50: number; p90: number }[];
  exceedsMax: boolean;
  maxCost: number | null;
  notes: string[];
  droppedFree: string[];
};

export function activeCandidates(route: RouteSpec): { kept: RouteSpec["candidates"]; droppedFree: string[] } {
  const blockFree = FREE_BLOCKED.includes(route.constraints.sensitivity);
  const droppedFree: string[] = [];
  const kept = route.constraints.sensitivity === "public"
    ? route.candidates
    : route.candidates.filter((candidate) => {
        if (blockFree && candidate.lane === "free") {
          droppedFree.push(candidate.model);
          return false;
        }
        return true;
      });
  return { kept, droppedFree };
}

export function previewRoute(route: RouteSpec, book: PriceBook): RoutePreview {
  const { kept, droppedFree } = activeCandidates(route);
  const assumptions = route.assumptions ?? {};
  const calls = assumptions.calls && assumptions.calls > 0 ? assumptions.calls : 1;
  const hit = assumptions.cache_hit_rate ?? 0.85;
  const p50Bundle = {
    inputTokens: (assumptions.input_tokens ?? 6000) * calls,
    prefixTokens: (assumptions.prefix_tokens ?? 4000) * calls,
    outputTokens: (assumptions.output_tokens ?? 500) * calls,
  };
  const p90Bundle = {
    inputTokens: (assumptions.input_tokens_p90 ?? assumptions.input_tokens ?? 6000) * calls,
    prefixTokens: (assumptions.prefix_tokens_p90 ?? assumptions.prefix_tokens ?? 4000) * calls,
    outputTokens: (assumptions.output_tokens_p90 ?? assumptions.output_tokens ?? 500) * calls,
  };
  const primary = kept.find((candidate) => candidate.role !== "fallback" && !candidate.when) ?? kept[0];
  const escalate = kept.find((candidate) => Boolean(candidate.when));
  const notes: string[] = [];
  if (!primary) notes.push("No candidate model survived the sensitivity filter.");

  const priceOf = (modelId: string | undefined, bundle: typeof p50Bundle, batch: boolean) => {
    const model = modelId ? findModel(book, modelId) : undefined;
    if (!model) return 0;
    const cost = cachedCallCost({
      ...bundle,
      hitRate: hit,
      model,
      cacheWriteMultiplier: book.cacheWriteMultiplier,
    });
    return batch || assumptions.batch ? cost * book.batchDiscount : cost;
  };

  const p50Rate = assumptions.escalation_rate ?? (escalate ? 0.1 : 0);
  const p90Rate = assumptions.escalation_rate_p90 ?? (escalate ? Math.max(p50Rate, 0.25) : p50Rate);
  const primaryBatch = primary?.lane === "batch";
  const escalateBatch = escalate?.lane === "batch";
  const perTaskP50 = mixCost(
    priceOf(primary?.model, p50Bundle, primaryBatch),
    priceOf(escalate?.model ?? primary?.model, p50Bundle, escalateBatch),
    escalate ? p50Rate : 0,
  );
  const perTaskP90 = mixCost(
    priceOf(primary?.model, p90Bundle, primaryBatch),
    priceOf(escalate?.model ?? primary?.model, p90Bundle, escalateBatch),
    escalate ? p90Rate : 0,
  );
  const baselineModel = findModel(book, "claude-sonnet-5.5") ?? book.models.find((model) => model.tier === "mid");
  // Plan exports carry the unoptimized token counts, so the baseline matches the plan's baseline column.
  const baselineIn = assumptions.baseline_input_tokens != null ? assumptions.baseline_input_tokens : p50Bundle.inputTokens;
  const baselineOut = assumptions.baseline_output_tokens != null ? assumptions.baseline_output_tokens : p50Bundle.outputTokens;
  const baselinePerTask = baselineModel ? uncachedCallCost(baselineIn, baselineOut, baselineModel) : 0;
  const volumes = (route.predict?.show_monthly_cost_at_volume?.length
    ? route.predict.show_monthly_cost_at_volume
    : [5000, 20000, 100000]
  ).map((volume) => ({ volume, p50: perTaskP50 * volume, p90: perTaskP90 * volume }));
  const maxCost = route.constraints.max_cost_per_task_p90 ?? null;
  if (droppedFree.length) {
    notes.push(`Free-lane models removed for ${route.constraints.sensitivity}: ${droppedFree.join(", ")}.`);
  }
  return {
    route: route.route,
    perTaskP50,
    perTaskP90,
    baselinePerTask,
    volumes,
    exceedsMax: maxCost != null && perTaskP90 > maxCost + 1e-9,
    maxCost,
    notes,
    droppedFree,
  };
}

function ttlSeconds(ttl: string | undefined): number {
  if (!ttl) return 3600;
  const match = /^(\d+)\s*(s|m|h|d)$/i.exec(ttl.trim());
  if (!match) return 3600;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === "s") return amount;
  if (unit === "m") return amount * 60;
  if (unit === "h") return amount * 3600;
  return amount * 86400;
}

function yamlString(value: string): string {
  if (/^[a-zA-Z0-9_./:-]+$/.test(value)) return value;
  return JSON.stringify(value);
}

function money(value: number): string {
  if (value === 0) return "0";
  const text = value.toExponential(6);
  const asDecimal = value.toFixed(12).replace(/0+$/, "").replace(/\.$/, "");
  return asDecimal.length <= 14 ? asDecimal : text;
}

/**
 * Compile authoring routes into a LiteLLM proxy config.
 * Only documented proxy keys are emitted; policy lives in comments.
 */
export function routesToLiteLLM(routes: RouteSpec[], book: PriceBook): string {
  const lines: string[] = [
    "# Generated by AgentLedger for the LiteLLM proxy.",
    "# Sensitivity, budgets, and escalation conditions are enforced by this control plane",
    "# before the call. LiteLLM receives model groups, fallbacks, cache, and prices.",
    "",
  ];
  const modelEntries: string[] = [];
  const fallbacks: string[] = [];

  for (const route of routes) {
    const { kept, droppedFree } = activeCandidates(route);
    const primary = kept.filter((candidate) => candidate.role !== "fallback" && !candidate.when);
    const fallback = kept.filter((candidate) => candidate.role === "fallback" || Boolean(candidate.when));
    const timeout = route.constraints.latency_p95_ms ? Math.max(1, Math.round(route.constraints.latency_p95_ms / 1000)) : 30;
    lines.push(`# route: ${route.route}`);
    lines.push(`# sensitivity: ${route.constraints.sensitivity}`);
    if (route.constraints.max_cost_per_task_p90 != null) {
      lines.push(`# max_cost_per_task_p90: ${route.constraints.max_cost_per_task_p90}`);
    }
    if (droppedFree.length) lines.push(`# excluded free lane: ${droppedFree.join(", ")}`);
    for (const candidate of fallback) {
      if (candidate.when) lines.push(`# escalate ${candidate.model} when ${candidate.when}`);
    }
    lines.push("");

    const group = route.route;
    const deployments: { name: string; model: string; when?: string }[] = [];
    if (primary.length === 0 && kept[0]) {
      deployments.push({ name: group, model: kept[0].model });
    }
    primary.forEach((candidate, index) => {
      deployments.push({ name: index === 0 ? group : `${group}__${index + 1}`, model: candidate.model });
    });
    fallback.forEach((candidate, index) => {
      const suffix = candidate.role === "fallback" ? "fallback" : "escalate";
      deployments.push({
        name: `${group}__${suffix}${fallback.filter((item) => (item.role === "fallback") === (candidate.role === "fallback")).length > 1 ? `_${index + 1}` : ""}`,
        model: candidate.model,
        when: candidate.when,
      });
    });

    const fallbackNames = deployments.filter((item) => item.name !== group).map((item) => item.name);
    if (fallbackNames.length) {
      fallbacks.push(`  - ${group}:`);
      for (const name of fallbackNames) fallbacks.push(`      - ${name}`);
    }

    for (const deployment of deployments) {
      const model = findModel(book, deployment.model);
      const provider = model?.provider;
      const litellmModel = model?.litellmModel ?? deployment.model;
      const apiKey =
        provider === "anthropic"
          ? "os.environ/ANTHROPIC_API_KEY"
          : provider === "google"
            ? "os.environ/GEMINI_API_KEY"
            : provider === "local"
              ? ""
              : "os.environ/OPENAI_API_KEY";
      modelEntries.push(`  - model_name: ${yamlString(deployment.name)}`);
      modelEntries.push("    litellm_params:");
      modelEntries.push(`      model: ${yamlString(litellmModel)}`);
      if (provider === "local") {
        modelEntries.push("      api_base: http://localhost:11434");
      } else if (apiKey) {
        modelEntries.push(`      api_key: ${apiKey}`);
      }
      modelEntries.push(`      timeout: ${timeout}`);
      modelEntries.push("    model_info:");
      modelEntries.push("      mode: chat");
      if (model) {
        modelEntries.push(`      input_cost_per_token: ${money(model.inputPerMtok / 1e6)}`);
        modelEntries.push(`      output_cost_per_token: ${money(model.outputPerMtok / 1e6)}`);
      }
      modelEntries.push("");
    }
  }

  lines.push("model_list:");
  lines.push(modelEntries.join("\n").replace(/\n$/, ""));
  lines.push("router_settings:");
  lines.push("  routing_strategy: simple-shuffle");
  lines.push("  num_retries: 2");
  lines.push("  allowed_fails: 3");
  if (fallbacks.length) {
    lines.push("  fallbacks:");
    lines.push(fallbacks.join("\n"));
  }
  const ttl = ttlSeconds(routes[0]?.cache?.prefix_ttl);
  lines.push("litellm_settings:");
  lines.push("  drop_params: true");
  lines.push("  cache: true");
  lines.push("  cache_params:");
  lines.push("    type: redis");
  lines.push(`    ttl: ${ttl}`);
  lines.push("general_settings:");
  lines.push("  master_key: os.environ/LITELLM_MASTER_KEY");
  lines.push("");
  return lines.join("\n");
}

export function routeToYaml(route: RouteSpec): string {
  const candidates = route.candidates
    .map((candidate) => {
      const parts = [`model: ${candidate.model}`, `lane: ${candidate.lane}`];
      if (candidate.role) parts.push(`role: ${candidate.role}`);
      if (candidate.when) parts.push(`when: ${JSON.stringify(candidate.when)}`);
      return `  - { ${parts.join(", ")} }`;
    })
    .join("\n");
  const volumes = route.predict?.show_monthly_cost_at_volume?.join(", ") ?? "5000, 20000, 100000";
  const assumptions = route.assumptions ?? {};
  return [
    `route: ${route.route}`,
    "constraints:",
    `  sensitivity: ${route.constraints.sensitivity}`,
    route.constraints.max_cost_per_task_p90 != null ? `  max_cost_per_task_p90: ${route.constraints.max_cost_per_task_p90}` : "",
    route.constraints.latency_p95_ms != null ? `  latency_p95_ms: ${route.constraints.latency_p95_ms}` : "",
    "candidates:",
    candidates,
    "cache:",
    `  provider_sticky: ${route.cache?.provider_sticky !== false}`,
    `  prefix_ttl: ${route.cache?.prefix_ttl ?? "1h"}`,
    "predict:",
    `  show_monthly_cost_at_volume: [${volumes}]`,
    "assumptions:",
    `  input_tokens: ${assumptions.input_tokens ?? 6000}`,
    `  prefix_tokens: ${assumptions.prefix_tokens ?? 4000}`,
    `  output_tokens: ${assumptions.output_tokens ?? 500}`,
    `  input_tokens_p90: ${assumptions.input_tokens_p90 ?? assumptions.input_tokens ?? 6000}`,
    `  prefix_tokens_p90: ${assumptions.prefix_tokens_p90 ?? assumptions.prefix_tokens ?? 4000}`,
    `  output_tokens_p90: ${assumptions.output_tokens_p90 ?? assumptions.output_tokens ?? 500}`,
    `  calls: ${assumptions.calls ?? 1}`,
    `  cache_hit_rate: ${assumptions.cache_hit_rate ?? 0.85}`,
    `  escalation_rate: ${assumptions.escalation_rate ?? 0.1}`,
    `  escalation_rate_p90: ${assumptions.escalation_rate_p90 ?? 0.25}`,
    `  batch: ${Boolean(assumptions.batch)}`,
    assumptions.baseline_input_tokens != null ? `  baseline_input_tokens: ${assumptions.baseline_input_tokens}` : "",
    assumptions.baseline_output_tokens != null ? `  baseline_output_tokens: ${assumptions.baseline_output_tokens}` : "",
    "",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

/**
 * Route names for a plan export: "<plan>.<step>", unique against names already taken and within the export.
 */
export function uniqueRouteNames(planTitle: string, steps: string[], taken: Set<string>): string[] {
  const prefix = planTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .split("_")
    .filter(Boolean)
    .slice(0, 4)
    .join("_") || "plan";
  const used = new Set(taken);
  return steps.map((step) => {
    const base = `${prefix}.${step}`.slice(0, 80);
    let name = base;
    let n = 2;
    while (used.has(name)) name = `${base}_${n++}`;
    used.add(name);
    return name;
  });
}
