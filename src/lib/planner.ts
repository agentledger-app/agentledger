import { costBundle, loopInputTokens, mixCost } from "./cost";
import { slugify } from "./format";
import { fallbackForTier, findModel, modelForTier, withAnnouncedPrices } from "./prices";
import { roundsFor } from "./steptypes";
import { assessOpportunity, errorToleranceScore, frequencyScore, tokenIntensityScore, valueScore } from "./roi";
import type {
  ActivityPlan,
  Actor,
  BuildItem,
  Category,
  Decomposition,
  DecomposedStep,
  Frequency,
  PlanRequest,
  PriceBook,
  PricedStep,
  RouteSpec,
  Sensitivity,
  StepPricingInput,
  Tier,
  TokenBundle,
} from "./types";

export const RETRY_BUFFER = 1.25;
const ENGINEER_DAY = 1200;

type Profile = {
  inP50: number;
  inP90: number;
  outP50: number;
  outP90: number;
  callsP50: number;
  callsP90: number;
  prefixFrac: number;
  tier: Tier | "none";
  escalate: boolean;
  batchable: boolean;
  verifiability: number;
  minutes: number;
};

export const CATEGORY_PROFILES: Record<Category, Profile> = {
  triage: { inP50: 1800, inP90: 4000, outP50: 90, outP90: 180, callsP50: 1, callsP90: 1, prefixFrac: 0.62, tier: "cheap", escalate: false, batchable: false, verifiability: 0.9, minutes: 3 },
  extraction: { inP50: 8000, inP90: 20000, outP50: 420, outP90: 700, callsP50: 1, callsP90: 2, prefixFrac: 0.66, tier: "cheap", escalate: true, batchable: true, verifiability: 0.88, minutes: 12 },
  monitoring: { inP50: 5000, inP90: 12000, outP50: 350, outP90: 700, callsP50: 4, callsP90: 8, prefixFrac: 0.7, tier: "cheap", escalate: false, batchable: true, verifiability: 0.8, minutes: 15 },
  rag: { inP50: 6000, inP90: 14000, outP50: 450, outP90: 900, callsP50: 2, callsP90: 3, prefixFrac: 0.45, tier: "mid", escalate: true, batchable: false, verifiability: 0.72, minutes: 8 },
  drafting: { inP50: 7000, inP90: 16000, outP50: 900, outP90: 1800, callsP50: 2, callsP90: 4, prefixFrac: 0.4, tier: "mid", escalate: true, batchable: false, verifiability: 0.68, minutes: 25 },
  support: { inP50: 4500, inP90: 11000, outP50: 380, outP90: 800, callsP50: 4, callsP90: 8, prefixFrac: 0.5, tier: "cheap", escalate: true, batchable: false, verifiability: 0.7, minutes: 8 },
  research: { inP50: 9000, inP90: 18000, outP50: 700, outP90: 1400, callsP50: 12, callsP90: 28, prefixFrac: 0.35, tier: "mid", escalate: true, batchable: false, verifiability: 0.55, minutes: 45 },
  coding: { inP50: 12000, inP90: 28000, outP50: 900, outP90: 2200, callsP50: 20, callsP90: 40, prefixFrac: 0.25, tier: "frontier", escalate: false, batchable: false, verifiability: 0.5, minutes: 40 },
  integration: { inP50: 0, inP90: 0, outP50: 0, outP90: 0, callsP50: 0, callsP90: 0, prefixFrac: 0, tier: "none", escalate: false, batchable: false, verifiability: 0.95, minutes: 0 },
  approval: { inP50: 0, inP90: 0, outP50: 0, outP90: 0, callsP50: 0, callsP90: 0, prefixFrac: 0, tier: "none", escalate: false, batchable: false, verifiability: 0.9, minutes: 3 },
  // Media steps: the model only writes prompts and calls the media API. Credits are metered separately.
  media_image: { inP50: 1500, inP90: 3000, outP50: 250, outP90: 500, callsP50: 1, callsP90: 2, prefixFrac: 0.6, tier: "cheap", escalate: false, batchable: true, verifiability: 0.6, minutes: 20 },
  media_video: { inP50: 1500, inP90: 3000, outP50: 250, outP90: 500, callsP50: 1, callsP90: 2, prefixFrac: 0.6, tier: "cheap", escalate: false, batchable: true, verifiability: 0.55, minutes: 30 },
  tts: { inP50: 1200, inP90: 2500, outP50: 150, outP90: 300, callsP50: 1, callsP90: 2, prefixFrac: 0.6, tier: "cheap", escalate: false, batchable: true, verifiability: 0.8, minutes: 15 },
  // Lip sync, render and fix rounds are coding loops (agent writes and reruns code). QC is monitoring.
  lipsync: { inP50: 12000, inP90: 28000, outP50: 900, outP90: 2200, callsP50: 12, callsP90: 24, prefixFrac: 0.25, tier: "frontier", escalate: false, batchable: false, verifiability: 0.5, minutes: 60 },
  fixloop: { inP50: 12000, inP90: 28000, outP50: 900, outP90: 2200, callsP50: 8, callsP90: 16, prefixFrac: 0.25, tier: "frontier", escalate: false, batchable: false, verifiability: 0.5, minutes: 45 },
  render: { inP50: 8000, inP90: 18000, outP50: 600, outP90: 1400, callsP50: 3, callsP90: 6, prefixFrac: 0.35, tier: "mid", escalate: false, batchable: true, verifiability: 0.85, minutes: 20 },
  qc: { inP50: 6000, inP90: 14000, outP50: 400, outP90: 900, callsP50: 4, callsP90: 8, prefixFrac: 0.6, tier: "mid", escalate: false, batchable: true, verifiability: 0.75, minutes: 25 },
  other: { inP50: 4000, inP90: 10000, outP50: 300, outP90: 700, callsP50: 1, callsP90: 2, prefixFrac: 0.5, tier: "cheap", escalate: true, batchable: false, verifiability: 0.7, minutes: 8 },
};

const LLM_CATEGORIES = new Set<Category>([
  "triage", "extraction", "monitoring", "rag", "drafting", "support", "research", "coding",
  "media_image", "media_video", "tts", "lipsync", "render", "qc", "fixloop", "other",
]);

export function isLlmStep(step: DecomposedStep): boolean {
  if (step.kind === "trigger" || step.kind === "human" || step.kind === "approval" || step.kind === "handoff" || step.kind === "code") {
    return false;
  }
  return step.kind === "agent" || LLM_CATEGORIES.has(step.category);
}

function nextTier(tier: Tier): Tier {
  if (tier === "local" || tier === "cheap") return "mid";
  return "frontier";
}

function makeBundle(perCallIn: number, prefixFrac: number, perCallOut: number, calls: number): TokenBundle {
  const n = Math.max(0, calls);
  const prefix = Math.max(0, perCallIn) * prefixFrac;
  const growth = Math.max(0, perCallIn - prefix);
  const input = n <= 1 ? (n === 1 ? perCallIn : 0) : loopInputTokens(prefix, growth, n);
  return {
    input,
    prefix: Math.min(prefix * Math.max(n, 0), input),
    output: Math.max(0, perCallOut) * n,
    calls: n,
  };
}

/** Each round (attempt) of a step resends its whole loop, so rounds multiply every token count. */
function scaleBundle(bundle: TokenBundle, rounds: number): TokenBundle {
  if (rounds === 1) return bundle;
  return { input: bundle.input * rounds, prefix: bundle.prefix * rounds, output: bundle.output * rounds, calls: bundle.calls * rounds };
}

function engineer(raw: TokenBundle): TokenBundle {
  const input = raw.input * 0.5;
  return { ...raw, input, prefix: Math.min(raw.prefix * 0.7, input), output: raw.output * 0.65 };
}

export type PlatformChoice = {
  controlPlane: string;
  controlPlaneDetail: string;
  primary: string;
  reason: string;
  tradeoff: string;
  worker: "n8n" | "langgraph" | "pydantic" | "copilot" | "dify" | "msaf";
};

export function choosePlatform(steps: DecomposedStep[], description: string, volume: number, sensitivity: Sensitivity): PlatformChoice {
  const text = description.toLowerCase();
  const saas = steps.reduce((sum, step) => sum + step.saasHops, 0);
  const long = steps.some((step) => step.needsDurableState || step.loopIterations > 15 || step.toolCount > 10);
  const confidential = sensitivity === "client_confidential" || sensitivity === "restricted";
  if (/\b(teams|sharepoint)\b/.test(text) && volume < 800 && !confidential) {
    return {
      controlPlane: "Copilot Studio",
      controlPlaneDetail: "The conversation stays in Teams. Use n8n only for side effects outside Microsoft 365.",
      primary: "Copilot Studio",
      reason: "People already live in Teams and the corpus is in SharePoint. Volume is low enough that message credits are tolerable.",
      tradeoff: "A Copilot Studio generative answer is about $0.02, roughly 20× a Haiku call, and the model is not yours to route.",
      worker: "copilot",
    };
  }
  if (/\b(microsoft shop|\.net|azure)\b/.test(text)) {
    return {
      controlPlane: "n8n",
      controlPlaneDetail: "n8n owns triggers and non-Microsoft side effects. Agent code runs on Microsoft Agent Framework 1.0.",
      primary: "Microsoft Agent Framework 1.0",
      reason: "A .NET or Azure team should build on the successor to AutoGen and Semantic Kernel.",
      tradeoff: "The framework is strongest inside Microsoft. Cross-vendor routing still belongs at LiteLLM, not in the SDK.",
      worker: "msaf",
    };
  }
  if (long) {
    return {
      controlPlane: "n8n",
      controlPlaneDetail: "n8n is the control plane. Long-running or heavily tooled steps are LangGraph workers called over HTTP or MCP.",
      primary: "LangGraph workers behind n8n",
      reason: "A step needs durable state, more than about 15 loop iterations, or more than 10 tools. n8n's agent loop is the wrong place for that.",
      tradeoff: "You own checkpoints, evals, and deploys. That is weeks, not days, and it is how per-step token budgets stay enforceable.",
      worker: "langgraph",
    };
  }
  if (steps.some((step) => step.category === "rag") && /non-engineer|no-code|ops team will build/.test(text)) {
    return {
      controlPlane: "n8n",
      controlPlaneDetail: "n8n triggers the assistant. The RAG surface itself is Dify.",
      primary: "Dify",
      reason: "An internal RAG assistant built by non-engineers. Dify is the visual fit.",
      tradeoff: "Dify's licence restricts multi-tenant resale, and cache control is shallower than a code worker.",
      worker: "dify",
    };
  }
  if (saas >= 2 || steps.filter((step) => step.category === "integration" || step.kind === "code").length >= 2) {
    return {
      controlPlane: "n8n",
      controlPlaneDetail: "n8n owns triggers, approvals, retries, and SaaS side effects. Hard model steps are Pydantic AI workers when the path is not a single schema call.",
      primary: "n8n + Pydantic AI workers",
      reason: "The activity is a business process with several SaaS hops. n8n is the right control plane. Typed model calls that need structure live in a small Python worker.",
      tradeoff: "Visual speed on integrations, and a ceiling once an agent needs a durable graph. Move that step to LangGraph when it does.",
      worker: "pydantic",
    };
  }
  return {
    controlPlane: "n8n",
    controlPlaneDetail: "n8n runs the workflow. Each model call is one schema-constrained AI step, with the credential pointed at LiteLLM.",
    primary: "n8n AI steps",
    reason: "The path is bounded. One schema-constrained call per node beats an open agent loop.",
    tradeoff: "Fast to ship. You give up a checkpointed graph, which this activity does not need yet.",
    worker: "n8n",
  };
}

function latencyFor(category: Category): number {
  if (category === "triage") return 2500;
  if (category === "research" || category === "coding") return 30000;
  if (category === "drafting") return 15000;
  return 8000;
}

function contract(step: DecomposedStep, budgetIn: number, budgetOut: number): string {
  return [
    `step: ${slugify(step.name)}`,
    `budget: { input_max: ${Math.round(budgetIn)}, output_max: ${Math.round(budgetOut)} }`,
    "cache_prefix: [system, tools, reference]",
    "dynamic: [retrieved_fields, new_question]",
    "exclude: [full_history, raw_tool_payloads, timestamps, request_ids, user_names]",
    "output_schema: structured enums, no prose fields",
    "on_overflow: compress, then escalate one tier, max two escalations",
  ].join("\n");
}

function blankStep(step: DecomposedStep, actor: Actor, runtime: string, where: string, why: string, tradeoff: string): PricedStep {
  const empty: TokenBundle = { input: 0, prefix: 0, output: 0, calls: 0 };
  return {
    id: step.id,
    name: step.name,
    description: step.description,
    kind: step.kind,
    category: step.category,
    actor,
    runtime,
    where,
    why,
    tradeoff,
    tier: "none",
    modelId: null,
    modelLabel: null,
    escalateTo: null,
    lane: "none",
    contextContract: "",
    pricing: {
      rawP50: empty,
      rawP90: empty,
      engP50: empty,
      engP90: empty,
      primaryModelId: null,
      escalateModelId: null,
      fallbackModelId: null,
      escalationP50: 0,
      escalationP90: 0,
      hitRate: 0,
      batch: false,
      baselineModelId: null,
    },
    p50: 0,
    p90: 0,
    baseline: 0,
  };
}

function normalize(steps: DecomposedStep[], sensitivity: Sensitivity): DecomposedStep[] {
  const next = steps.map((step) => ({ ...step }));
  const confidential = sensitivity === "client_confidential" || sensitivity === "restricted";
  if (confidential && !next.some((step) => /redact/i.test(step.name))) {
    const at = Math.max(0, next.findIndex((step) => step.kind !== "trigger"));
    next.splice(at, 0, {
      id: "redact_local",
      name: "Redact confidential fields",
      kind: "code",
      description: "Classify and redact client identifiers on a local model before any external call.",
      category: "integration",
      writesSideEffect: false,
      needsDurableState: false,
      unknownPath: false,
      loopIterations: 1,
      toolCount: 0,
      saasHops: 0,
    });
  }
  const writes = next.some((step) => step.writesSideEffect);
  const gated = next.some((step) => step.kind === "approval" || step.kind === "human");
  if (writes && !gated) {
    const index = next.findIndex((step) => step.writesSideEffect);
    next.splice(Math.max(index, 0), 0, {
      id: "approval_gate",
      name: "Human approval before the write",
      kind: "approval",
      description: "A person confirms anything that sends, pays, deletes, or publishes.",
      category: "approval",
      writesSideEffect: false,
      needsDurableState: false,
      unknownPath: false,
      loopIterations: 1,
      toolCount: 0,
      saasHops: 0,
    });
  }
  return next;
}

function place(step: DecomposedStep, platform: PlatformChoice, book: PriceBook, llmCount: number, batchLane: boolean): PricedStep {
  if (step.kind === "trigger") {
    return blankStep(step, "n8n", "n8n trigger", "n8n", "Triggers, schedules, and webhooks stay in the control plane.", "n8n bills an execution, not a step. The model bill is separate.");
  }
  if (step.kind === "approval" || step.kind === "human" || step.kind === "handoff") {
    return blankStep(
      step,
      "human",
      step.kind === "handoff" ? "Human handoff" : "Human approval in n8n",
      "n8n",
      "Writes and low-confidence outputs stop for a person.",
      "Review time belongs in the run cost. It is cheaper than an unbounded agent loop.",
    );
  }
  if (!isLlmStep(step)) {
    const local = /redact/i.test(step.name);
    const placed = blankStep(
      step,
      local ? "code" : "n8n",
      local ? "Local worker (Ollama or vLLM)" : "n8n node",
      local ? "Local tier" : "n8n",
      local
        ? "Confidential fields are stripped before they leave the network."
        : "Deterministic work does not need a model. Project fields here so raw payloads never enter the prompt.",
      local ? "A GPU is for privacy, not for saving money versus Haiku." : "Connector breadth is n8n's strength. Keep the node free of prompt text.",
    );
    if (local) {
      const model = modelForTier(book, "local");
      placed.tier = "local";
      placed.modelId = model?.id ?? null;
      placed.modelLabel = model?.label ?? "Local model";
      placed.lane = "local";
    }
    return placed;
  }

  const profile = CATEGORY_PROFILES[step.category] ?? CATEGORY_PROFILES.other;
  const tier: Tier = profile.tier === "none" ? "cheap" : profile.tier;
  const useProfileCalls = llmCount === 1 && !(step.loopIterations > 0);
  const callsP50 = step.loopIterations > 0 ? step.loopIterations : useProfileCalls ? profile.callsP50 : 1;
  const ratio = profile.callsP90 / Math.max(1, profile.callsP50);
  const callsP90 = Math.max(callsP50, Math.round(callsP50 * ratio));
  const inP50 = step.inputTokens && step.inputTokens > 0 ? step.inputTokens : profile.inP50;
  const inP90 = step.inputTokens && step.inputTokens > 0 ? Math.round(step.inputTokens * (profile.inP90 / profile.inP50)) : profile.inP90;
  const outP50 = step.outputTokens && step.outputTokens > 0 ? step.outputTokens : profile.outP50;
  const outP90 = step.outputTokens && step.outputTokens > 0 ? Math.round(step.outputTokens * (profile.outP90 / profile.outP50)) : profile.outP90;
  const rounds = roundsFor(step.category);
  const roundsP50 = step.roundsP50 && step.roundsP50 > 0 ? step.roundsP50 : rounds.p50;
  const roundsP90 = Math.max(roundsP50, step.roundsP90 && step.roundsP90 > 0 ? step.roundsP90 : rounds.p90);
  const rawP50 = scaleBundle(makeBundle(inP50, profile.prefixFrac, outP50, callsP50), roundsP50);
  const rawP90 = scaleBundle(makeBundle(inP90, profile.prefixFrac, outP90, callsP90), roundsP90);
  const primary = modelForTier(book, tier);
  const escalate = profile.escalate ? modelForTier(book, nextTier(tier)) : undefined;
  const fallback = fallbackForTier(book, tier);
  const baseline = modelForTier(book, "mid") ?? findModel(book, "claude-sonnet-5.5");
  const batch = batchLane && (profile.batchable || profile.tier === "cheap");

  const actor: Actor = "agent";
  let runtime = "n8n AI step";
  let where = "n8n";
  let why = "One schema-constrained call. The path is known, so an open agent loop would only resend history.";
  let tradeoff = "Per-step token ceilings are enforced on the LiteLLM key for this step.";

  if (step.category === "lipsync" || step.category === "fixloop" || step.category === "render") {
    runtime = step.category === "render" ? "Agent-run render step" : "Coding agent loop";
    where = "LangGraph or a coding agent";
    why = step.category === "lipsync"
      ? "Counted as coding work: an agent writes, runs and fixes lip-sync code over many turns, and failed shots add rounds."
      : step.category === "fixloop"
        ? "Counted as coding work: each fix round resends the loop's context, so rounds multiply tokens."
        : "Counted as coding work when an agent assembles the render command each run.";
    tradeoff = "See the tool recommendations: a deterministic script or a media API usually replaces most of these tokens.";
  } else if (step.category === "qc") {
    runtime = "QC monitor";
    where = "n8n AI step or a small worker";
    why = "Counted as monitoring work: the step reviews every shot and repeats when a retake comes back.";
    tradeoff = "A script check (ffprobe, frame diff) first, with a model only on flagged frames, is cheaper.";
  } else if (step.category === "media_image" || step.category === "media_video" || step.category === "tts") {
    runtime = "Media API call";
    where = "Media API (credits)";
    why = "A short prompt-writing call. The real cost is image, video or voice credits, metered separately from tokens.";
    tradeoff = "Retakes multiply credits. Lock seeds and references to keep them low.";
  } else if (step.category === "coding") {
    runtime = "Buy a coding agent";
    where = "GitHub Copilot or a vendor coding agent";
    why = "Coding agents burn frontier tokens (often millions per task). Buy one. Do not build one.";
    tradeoff = "Seat tools stay out of the production path. The cost below is what building it would burn.";
  } else if (step.needsDurableState || step.loopIterations > 15 || step.toolCount > 10) {
    runtime = "LangGraph worker";
    where = "LangGraph";
    why = "Durable state, a long loop, or a wide tool set. n8n calls this worker over HTTP or MCP.";
    tradeoff = "Full token control and checkpoints. You operate the worker.";
  } else if (platform.worker === "copilot") {
    runtime = "Copilot Studio agent";
    where = "Copilot Studio";
    why = "The users and the files are already in Microsoft 365.";
    tradeoff = "Credits run about 20× a cheap API call. Keep volume low.";
  } else if (platform.worker === "dify" && step.category === "rag") {
    runtime = "Dify RAG app";
    where = "Dify";
    why = "Non-engineers can tend a visual RAG app.";
    tradeoff = "Shallower cache control than a code worker.";
  } else if (platform.worker === "msaf") {
    runtime = "Microsoft Agent Framework worker";
    where = "Microsoft Agent Framework";
    why = "The team already ships .NET or Azure.";
    tradeoff = "Best inside Microsoft. Route models through LiteLLM anyway.";
  } else if (step.unknownPath && step.toolCount <= 10 && platform.worker !== "pydantic") {
    runtime = "n8n AI Agent node";
    where = "n8n";
    why = "The path is not known in advance, and the tool count stays around 10 or fewer.";
    tradeoff = "Fine for a bounded agent. Move it to LangGraph past ~15 iterations.";
  } else if (platform.worker === "pydantic" && step.unknownPath) {
    runtime = "Pydantic AI worker";
    where = "Pydantic AI";
    why = "A typed, lightweight agent with a schema. n8n calls it and keeps the side effects.";
    tradeoff = "More engineering than an AI step, less machinery than LangGraph.";
  }

  const pricing: StepPricingInput = {
    rawP50,
    rawP90,
    engP50: engineer(rawP50),
    engP90: engineer(rawP90),
    primaryModelId: primary?.id ?? null,
    escalateModelId: escalate?.id ?? null,
    fallbackModelId: fallback?.id ?? null,
    escalationP50: profile.escalate ? 0.1 : 0,
    escalationP90: profile.escalate ? 0.25 : 0,
    hitRate: 0.85,
    batch,
    baselineModelId: baseline?.id ?? null,
  };

  return {
    id: step.id,
    name: step.name,
    description: step.description,
    kind: step.kind,
    category: step.category,
    actor,
    runtime,
    where,
    why,
    tradeoff,
    tier,
    modelId: primary?.id ?? null,
    modelLabel: primary?.label ?? null,
    escalateTo: escalate?.label ?? null,
    lane: batch ? "batch" : tier,
    contextContract: contract(step, pricing.engP50.input, pricing.engP50.output),
    pricing,
    p50: 0,
    p90: 0,
    baseline: 0,
    roundsP50,
    roundsP90,
  };
}

function dollars(step: PricedStep, book: PriceBook): { p50: number; p90: number; baseline: number } {
  const primary = findModel(book, step.pricing.primaryModelId);
  const escalate = findModel(book, step.pricing.escalateModelId);
  const baselineModel = findModel(book, step.pricing.baselineModelId);
  const args = { book, hitRate: step.pricing.hitRate, batch: step.pricing.batch };
  const p50 = mixCost(
    costBundle({ ...args, bundle: step.pricing.engP50, model: primary }),
    costBundle({ ...args, bundle: step.pricing.engP50, model: escalate ?? primary }),
    step.pricing.escalationP50,
  );
  const p90 = mixCost(
    costBundle({ ...args, bundle: step.pricing.engP90, model: primary }),
    costBundle({ ...args, bundle: step.pricing.engP90, model: escalate ?? primary }),
    step.pricing.escalationP90,
  );
  const baseline = costBundle({
    bundle: step.pricing.rawP50,
    model: baselineModel,
    book,
    hitRate: 0,
    batch: false,
  });
  return { p50, p90, baseline };
}

function buildsFor(steps: PricedStep[], platform: PlatformChoice): BuildItem[] {
  const items: BuildItem[] = [
    {
      name: `${platform.controlPlane} workflow`,
      count: 1,
      where: platform.controlPlane,
      how: "One workflow: trigger, approvals, retries, dead-letter table.",
      reason: platform.controlPlaneDetail,
      tradeoff: platform.tradeoff,
      steps: steps.filter((step) => step.actor === "n8n" || step.kind === "trigger").map((step) => step.name),
    },
  ];
  const groups = new Map<string, BuildItem>();
  for (const step of steps) {
    if (step.actor === "human" || step.kind === "trigger") continue;
    if (step.actor === "n8n" && step.tier === "none") continue;
    const key = `${step.where}|${step.runtime}`;
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
      existing.steps.push(step.name);
      continue;
    }
    groups.set(key, {
      name: step.runtime,
      count: 1,
      where: step.where,
      how: step.runtime,
      reason: step.why,
      tradeoff: step.tradeoff,
      steps: [step.name],
    });
  }
  return [...items, ...groups.values()];
}

function routesFor(steps: PricedStep[], request: PlanRequest, perTaskP90: number): RouteSpec[] {
  const volumes = [request.volumePerMonth, request.volumePerMonth * 2, request.volumePerMonth * 5].map((value) => Math.max(1, Math.round(value)));
  return steps
    .filter((step) => step.modelId)
    .map((step) => {
      const candidates: RouteSpec["candidates"] = [
        { model: step.modelId as string, lane: (step.tier === "none" ? "cheap" : step.tier) as RouteSpec["candidates"][number]["lane"] },
      ];
      if (step.pricing.fallbackModelId) {
        candidates.push({ model: step.pricing.fallbackModelId, lane: candidates[0].lane, role: "fallback" });
      }
      if (step.pricing.escalateModelId) {
        const escalateTier = step.tier === "cheap" ? "mid" : "frontier";
        candidates.push({
          model: step.pricing.escalateModelId,
          lane: escalateTier,
          when: "validation_failed or difficulty>0.7",
        });
      }
      const ceiling = request.budgetUsd && request.volumePerMonth > 0
        ? Math.max(step.p90, 0)
        : step.p90 * RETRY_BUFFER;
      const maxCost = request.budgetUsd && request.volumePerMonth > 0
        ? request.budgetUsd / request.volumePerMonth
        : Math.max(perTaskP90 * RETRY_BUFFER, ceiling);
      return {
        route: slugify(step.name),
        constraints: {
          sensitivity: request.sensitivity,
          max_cost_per_task_p90: Number(maxCost.toFixed(4)),
          latency_p95_ms: latencyFor(step.category),
        },
        candidates,
        cache: { provider_sticky: true, prefix_ttl: step.category === "support" ? "5m" : "1h" },
        predict: { show_monthly_cost_at_volume: volumes },
        assumptions: {
          input_tokens: Math.round(step.pricing.engP50.input),
          prefix_tokens: Math.round(step.pricing.engP50.prefix),
          output_tokens: Math.round(step.pricing.engP50.output),
          input_tokens_p90: Math.round(step.pricing.engP90.input),
          prefix_tokens_p90: Math.round(step.pricing.engP90.prefix),
          output_tokens_p90: Math.round(step.pricing.engP90.output),
          calls: 1,
          cache_hit_rate: step.pricing.hitRate,
          escalation_rate: step.pricing.escalationP50,
          escalation_rate_p90: step.pricing.escalationP90,
          batch: step.pricing.batch,
          baseline_input_tokens: Math.round(step.pricing.rawP50.input),
          baseline_output_tokens: Math.round(step.pricing.rawP50.output),
        },
      };
    });
}

function freeLane(sensitivity: Sensitivity): string {
  if (sensitivity === "public") {
    return "Free lanes (Gemini free tier, OpenRouter :free) are allowed for public evals only. Production numbers use paid models. Free tiers that train on inputs are not a rounding error, they are a confidentiality bug.";
  }
  return "Free lanes are hard-excluded. Sensitivity is " + sensitivity.replaceAll("_", " ") + ". Provider-sticky cache stays on one vendor so fallbacks do not reset the prefix. A local redaction gate runs before any external call when the data is client confidential or restricted.";
}

export function repricePlan(plan: ActivityPlan, book: PriceBook): ActivityPlan {
  const steps = plan.steps.map((step) => {
    const cost = dollars(step, book);
    return { ...step, p50: cost.p50, p90: cost.p90, baseline: cost.baseline };
  });
  const perTaskP50 = steps.reduce((sum, step) => sum + step.p50, 0);
  const perTaskP90 = steps.reduce((sum, step) => sum + step.p90, 0);
  const baselinePerTask = steps.reduce((sum, step) => sum + step.baseline, 0);
  const volume = plan.volumePerMonth;
  const monthlyP50 = perTaskP50 * volume;
  const monthlyP90 = perTaskP90 * volume;
  const baselineMonthly = baselinePerTask * volume;
  const ops = plan.tokenPlan.opsMonthly;
  const savingsPct = baselineMonthly > 0 ? 1 - monthlyP50 / baselineMonthly : 0;
  const minutes = plan.roi.minutesPerTask ?? 0;
  const rate = plan.roi.hourlyRate ?? 0;
  const errorCost = plan.roi.errorCost ?? 0;
  const pSuccess = plan.roi.pSuccess ?? 0;
  const buildCost = plan.roi.buildCost ?? 0;
  const ready = plan.roi.ready && rate > 0;
  const assessment = ready
    ? assessOpportunity({
        volume,
        minutesPerTask: minutes,
        hourlyRate: rate,
        errorCost,
        pSuccess,
        buildCost,
        monthlyRunCost: monthlyP90 + ops,
        frequency: frequencyScore(volume),
        verifiability: plan.roi.factors.find((factor) => factor.name === "Verifiability")?.score ?? 0.7,
        valuePerRun: valueScore(minutes),
        errorTolerance: errorToleranceScore(errorCost, minutes, rate),
        dataReadiness: plan.roi.factors.find((factor) => factor.name === "Data readiness")?.score ?? 0.75,
        tokenIntensityInverse: tokenIntensityScore(steps.reduce((sum, step) => sum + step.pricing.engP50.input, 0)),
      })
    : null;

  const scenario = (label: string, volumeFactor: number, tokenBook: PriceBook, note: string) => {
    const scaled = steps.map((step) => dollars(step, tokenBook));
    const p90 = scaled.reduce((sum, step) => sum + step.p90, 0) * volume * volumeFactor;
    const labor = ready ? (volume * volumeFactor * (minutes / 60) * rate * (pSuccess || 0)) : null;
    const net = labor == null ? null : labor - (p90 + ops);
    return {
      label,
      monthlyP90: p90,
      monthlyLabor: labor,
      paybackMonths: net != null && net > 0 ? buildCost / net : null,
      note,
    };
  };
  const announced = withAnnouncedPrices(book);
  const routes = routesFor(steps, {
    description: plan.description,
    volumePerMonth: volume,
    frequency: plan.frequency,
    sensitivity: plan.sensitivity,
    budgetUsd: plan.budgetUsd,
    minutesPerTask: minutes || null,
    hourlyRate: rate || null,
    errorCost,
  }, perTaskP90);

  return {
    ...plan,
    steps,
    routes,
    tokenPlan: {
      ...plan.tokenPlan,
      perTaskP50,
      perTaskP90,
      monthlyP50,
      monthlyP90,
      baselinePerTask,
      baselineMonthly,
      savingsPct,
      recommendedBudget: monthlyP90 * RETRY_BUFFER,
      overBudget: plan.budgetUsd != null && monthlyP90 > plan.budgetUsd,
    },
    roi: assessment
      ? {
          ...plan.roi,
          priorityIndex: assessment.priorityIndex,
          weightedScore: assessment.weightedScore,
          factors: assessment.factors.map((factor) => ({
            ...factor,
            note: plan.roi.factors.find((item) => item.name === factor.name)?.note ?? "",
          })),
          monthlyLaborValue: assessment.monthlyLaborValue,
          monthlyRunCost: monthlyP90 + ops,
          residualErrorCost: assessment.residualErrorCost,
          netMonthlyBenefit: assessment.netMonthlyBenefit,
          paybackMonths: assessment.paybackMonths,
          annualRoi: assessment.annualRoi,
          riskFlag: assessment.riskFlag,
        }
      : { ...plan.roi, monthlyRunCost: monthlyP90 + ops },
    scenarios: [
      scenario("0.5× volume", 0.5, book, "Labor savings and token spend both scale. Build cost does not."),
      scenario("1× volume", 1, book, "The plan volume."),
      scenario("3× volume", 3, book, "Same design at triple the run rate."),
      scenario("Announced prices", 1, announced.book, announced.notes.join(" ")),
    ],
  };
}

export function buildPlan(
  decomposition: Decomposition,
  request: PlanRequest,
  book: PriceBook,
  meta: { source: ActivityPlan["source"]; sourceNote: string; workflowId?: string } ,
): ActivityPlan {
  const prepared = normalize(decomposition.steps, request.sensitivity);
  const platform = choosePlatform(prepared, request.description, request.volumePerMonth, request.sensitivity);
  const batchLane = request.frequency === "nightly" || request.frequency === "weekly";
  const llmCount = prepared.filter(isLlmStep).length;
  const steps = prepared.map((step) => place(step, platform, book, llmCount, batchLane));
  const llmSteps = steps.filter((step) => step.tier !== "none" && step.tier !== "local");
  const verifiability = llmSteps.length
    ? llmSteps.reduce((sum, step) => sum + (CATEGORY_PROFILES[step.category]?.verifiability ?? 0.7), 0) / llmSteps.length
    : 0.8;
  let pSuccess = verifiability;
  if (steps.some((step) => step.actor === "human")) pSuccess = Math.min(0.93, pSuccess + 0.04);
  const minutes = request.minutesPerTask ?? Math.max(0, ...prepared.map((step) => CATEGORY_PROFILES[step.category].minutes));
  const rate = request.hourlyRate ?? 0;
  if ((request.errorCost ?? 0) > rate * 2 && rate > 0) pSuccess = Math.max(0.45, pSuccess - 0.08);
  const buildDays = Math.round(
    (2 +
      steps.reduce((sum, step) => {
        if (step.runtime.includes("LangGraph")) return sum + 4;
        if (step.runtime.includes("Pydantic") || step.runtime.includes("Agent Framework")) return sum + 2.5;
        if (step.runtime.includes("Copilot") || step.runtime.includes("Dify")) return sum + 1.5;
        if (step.runtime.startsWith("Buy")) return sum + 0.4;
        if (step.actor === "agent") return sum + 1;
        if (step.actor === "code") return sum + 0.6;
        if (step.kind === "trigger") return sum + 0.3;
        return sum + 0.4;
      }, 0)) *
      10,
  ) / 10;
  const opsMonthly = platform.worker === "langgraph" ? 70 : 40;
  const inputTokens = steps.reduce((sum, step) => sum + step.pricing.engP50.input, 0);
  const factors = [
    { name: "Frequency", weight: "25%", score: frequencyScore(request.volumePerMonth), note: "Hundreds of runs a month is a high score." },
    { name: "Verifiability", weight: "20%", score: verifiability, note: "Schema, rule, or a quick human glance." },
    { name: "Value per run", weight: "20%", score: valueScore(minutes), note: "Ten or more minutes of skilled time is a high score." },
    { name: "Error tolerance", weight: "15%", score: errorToleranceScore(request.errorCost ?? 0, minutes, rate || 1), note: "High means a mistake is cheap or caught before it leaves." },
    { name: "Data readiness", weight: "10%", score: 0.75, note: "Assumed: inputs are already digital. Change this in the opportunity assessor." },
    { name: "Token intensity (inverse)", weight: "10%", score: tokenIntensityScore(inputTokens), note: "Short contexts and few loops score higher." },
  ];

  const usesPydantic = steps.some((step) => step.runtime.includes("Pydantic"));
  const platformView = platform.worker === "pydantic" && !usesPydantic
    ? {
        primary: "n8n AI steps",
        reason: "This is a business process with several SaaS hops, and each model step is one schema-constrained call. n8n keeps the integrations. LiteLLM keeps the budget.",
        tradeoff: "Fast to ship. Move a step to Pydantic AI or LangGraph when the path is no longer a single call.",
      }
    : { primary: platform.primary, reason: platform.reason, tradeoff: platform.tradeoff };

  const draft: ActivityPlan = {
    title: decomposition.title,
    summary: decomposition.summary,
    description: request.description,
    source: meta.source,
    sourceNote: meta.sourceNote,
    volumePerMonth: request.volumePerMonth,
    frequency: request.frequency,
    sensitivity: request.sensitivity,
    budgetUsd: request.budgetUsd,
    mediaBudgetUsd: request.mediaBudgetUsd ?? null,
    workflowId: meta.workflowId ?? `wf_${slugify(decomposition.title)}`,
    controlPlane: platform.controlPlane,
    controlPlaneDetail: platform.controlPlaneDetail,
    platform: platformView,
    steps,
    builds: buildsFor(steps, platform),
    tokenPlan: {
      perTaskP50: 0,
      perTaskP90: 0,
      monthlyP50: 0,
      monthlyP90: 0,
      baselinePerTask: 0,
      baselineMonthly: 0,
      savingsPct: 0,
      retryBuffer: RETRY_BUFFER,
      recommendedBudget: 0,
      opsMonthly,
      assumptions: [
        "p50 uses category token bands (or the decomposer's counts) after a context contract: input ×0.5, prefix ×0.7, output ×0.65.",
        "Cache hit rate 85% on the stable prefix. Writes cost the table's cache-write multiplier; reads cost the model's cache-read multiplier.",
        "Escalation, when the step has a validator, is 10% at p50 and 25% at p90. Alert if the live rate exceeds 25%.",
        batchLane ? "Frequency is " + request.frequency + ", so eligible steps take the batch lane at the table's batch discount (50% off on the seeded table)." : "Realtime or ad-hoc work stays on the on-demand lane. Batch is only for nightly or weekly runs.",
        "The unoptimized baseline is every model step on the mid-tier default, full tokens, no cache, no batch.",
        "p90 × " + RETRY_BUFFER + " is the budget recommendation. The extra 25% covers retries, tool errors, and validation re-asks.",
        "Loop cost uses n·S + T·n(n−1)/2 when a step runs more than one call.",
        `Build cost is ${buildDays} engineer-days × $${ENGINEER_DAY}/day. Infra is $${opsMonthly}/month.`,
      ],
      freeLane: freeLane(request.sensitivity),
      caching: "Stable prefix first: system, tools, reference. Dynamic content after the breakpoint. Sticky provider per session. Target a 60–80% hit rate and alert underneath it.",
      escalation: "Cheap or mid model first. Escalate one tier when schema, citation, or the self-check fails. Two escalations maximum.",
      overBudget: false,
    },
    roi: {
      ready: rate > 0 && minutes > 0,
      missing: [rate > 0 ? "" : "hourly rate", minutes > 0 ? "" : "minutes per task"].filter(Boolean),
      priorityIndex: null,
      weightedScore: null,
      factors,
      monthlyLaborValue: null,
      monthlyRunCost: null,
      residualErrorCost: null,
      netMonthlyBenefit: null,
      paybackMonths: null,
      annualRoi: null,
      pSuccess,
      riskFlag: false,
      minutesPerTask: minutes,
      hourlyRate: rate || null,
      errorCost: request.errorCost,
      buildCost: buildDays * ENGINEER_DAY,
      buildDays,
    },
    scenarios: [],
    routes: [],
    assumptions: [],
  };
  draft.assumptions = draft.tokenPlan.assumptions;
  if (platform.worker === "pydantic" && !usesPydantic && draft.builds[0]) {
    draft.builds[0].reason = platformView.reason;
    draft.builds[0].tradeoff = platformView.tradeoff;
  }
  return repricePlan(draft, book);
}
