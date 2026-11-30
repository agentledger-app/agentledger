export type Tier = "local" | "cheap" | "mid" | "frontier";

export type Provider = "anthropic" | "openai" | "google" | "local";

export type Sensitivity = "public" | "internal" | "client_confidential" | "restricted";

export type Frequency = "realtime" | "hourly" | "nightly" | "weekly" | "ad_hoc";

export type StepKind = "trigger" | "agent" | "code" | "human" | "approval" | "handoff";

export type Category =
  | "triage"
  | "extraction"
  | "monitoring"
  | "rag"
  | "drafting"
  | "support"
  | "research"
  | "coding"
  | "media_image"
  | "media_video"
  | "tts"
  | "lipsync"
  | "render"
  | "qc"
  | "fixloop"
  | "integration"
  | "approval"
  | "other";

export type Actor = "n8n" | "code" | "agent" | "human";

/** Prices are data. Logic receives a PriceBook and never embeds dollar rates. */
export type ModelPrice = {
  id: string;
  label: string;
  provider: Provider;
  litellmModel: string;
  tier: Tier;
  inputPerMtok: number;
  outputPerMtok: number;
  cacheReadMultiplier: number;
  notes: string;
  priceAsOf: string;
};

export type PriceBook = {
  asOf: string;
  /** Cache writes cost this multiple of the input price. Report default: 1.25. */
  cacheWriteMultiplier: number;
  /** Fraction of the on-demand price charged by batch APIs. Report: 0.5. */
  batchDiscount: number;
  models: ModelPrice[];
};

export type TokenBundle = {
  input: number;
  prefix: number;
  output: number;
  calls: number;
};

export type DecomposedStep = {
  id: string;
  name: string;
  kind: StepKind;
  description: string;
  category: Category;
  writesSideEffect: boolean;
  needsDurableState: boolean;
  unknownPath: boolean;
  loopIterations: number;
  toolCount: number;
  saasHops: number;
  inputTokens?: number;
  outputTokens?: number;
  /** Expected rounds (attempts) of this step at p50 / p90. Defaults come from the step type. */
  roundsP50?: number;
  roundsP90?: number;
};

export type Decomposition = {
  title: string;
  summary: string;
  steps: DecomposedStep[];
};

export type PlanRequest = {
  description: string;
  volumePerMonth: number;
  frequency: Frequency;
  sensitivity: Sensitivity;
  budgetUsd: number | null;
  /** Separate monthly budget for image / video / voice credits. */
  mediaBudgetUsd?: number | null;
  minutesPerTask: number | null;
  hourlyRate: number | null;
  errorCost: number | null;
};

export type StepPricingInput = {
  rawP50: TokenBundle;
  rawP90: TokenBundle;
  engP50: TokenBundle;
  engP90: TokenBundle;
  primaryModelId: string | null;
  escalateModelId: string | null;
  fallbackModelId: string | null;
  escalationP50: number;
  escalationP90: number;
  hitRate: number;
  batch: boolean;
  baselineModelId: string | null;
};

export type RouteCandidate = {
  model: string;
  lane: "local" | "cheap" | "mid" | "frontier" | "batch" | "free";
  role?: "primary" | "fallback";
  when?: string;
};

export type RouteSpec = {
  route: string;
  constraints: {
    sensitivity: Sensitivity;
    max_cost_per_task_p90?: number;
    latency_p95_ms?: number;
  };
  candidates: RouteCandidate[];
  cache?: { provider_sticky?: boolean; prefix_ttl?: string };
  predict?: { show_monthly_cost_at_volume?: number[] };
  assumptions?: {
    input_tokens?: number;
    prefix_tokens?: number;
    output_tokens?: number;
    input_tokens_p90?: number;
    prefix_tokens_p90?: number;
    output_tokens_p90?: number;
    calls?: number;
    cache_hit_rate?: number;
    escalation_rate?: number;
    escalation_rate_p90?: number;
    batch?: boolean;
    /** Unoptimized tokens for the baseline (mid tier, no cache). Matches the plan's baseline column. */
    baseline_input_tokens?: number;
    baseline_output_tokens?: number;
  };
};

export type PricedStep = {
  id: string;
  name: string;
  description: string;
  kind: StepKind;
  category: Category;
  actor: Actor;
  runtime: string;
  where: string;
  why: string;
  tradeoff: string;
  tier: Tier | "none";
  modelId: string | null;
  modelLabel: string | null;
  escalateTo: string | null;
  lane: string;
  contextContract: string;
  pricing: StepPricingInput;
  p50: number;
  p90: number;
  baseline: number;
  /** Rounds already multiplied into the token bundles. Missing on plans made before Nov 29, 2026. */
  roundsP50?: number;
  roundsP90?: number;
};

export type BuildItem = {
  name: string;
  count: number;
  where: string;
  how: string;
  reason: string;
  tradeoff: string;
  steps: string[];
};

export type RoiView = {
  ready: boolean;
  missing: string[];
  priorityIndex: number | null;
  weightedScore: number | null;
  factors: { name: string; weight: string; score: number; note: string }[];
  monthlyLaborValue: number | null;
  monthlyRunCost: number | null;
  residualErrorCost: number | null;
  netMonthlyBenefit: number | null;
  paybackMonths: number | null;
  annualRoi: number | null;
  pSuccess: number | null;
  riskFlag: boolean;
  minutesPerTask: number | null;
  hourlyRate: number | null;
  errorCost: number | null;
  buildCost: number | null;
  buildDays: number | null;
};

export type CostScenario = {
  label: string;
  monthlyP90: number;
  monthlyLabor: number | null;
  paybackMonths: number | null;
  note: string;
};

export type ActivityPlan = {
  title: string;
  summary: string;
  description: string;
  source: "llm" | "heuristic" | "seed";
  sourceNote: string;
  volumePerMonth: number;
  frequency: Frequency;
  sensitivity: Sensitivity;
  budgetUsd: number | null;
  mediaBudgetUsd?: number | null;
  /** Video-seconds model the user edited on the plan page (episode length, generated share, redo rate, swaps). */
  video?: VideoSettings;
  /** Per-step unit quantities and redo rates the user set on the plan page, by step id. */
  units?: Record<string, UnitOverride>;
  workflowId: string;
  controlPlane: string;
  controlPlaneDetail: string;
  platform: { primary: string; reason: string; tradeoff: string };
  steps: PricedStep[];
  builds: BuildItem[];
  tokenPlan: {
    perTaskP50: number;
    perTaskP90: number;
    monthlyP50: number;
    monthlyP90: number;
    baselinePerTask: number;
    baselineMonthly: number;
    savingsPct: number;
    retryBuffer: number;
    recommendedBudget: number;
    opsMonthly: number;
    assumptions: string[];
    freeLane: string;
    caching: string;
    escalation: string;
    overBudget: boolean;
  };
  roi: RoiView;
  scenarios: CostScenario[];
  routes: RouteSpec[];
  assumptions: string[];
};

/** Editable inputs for estimating generated video seconds. Unset fields fall back to the description or defaults. */
export type VideoSettings = {
  episodeSeconds?: number | null;
  /** Share of the runtime that is generated video (0–1). */
  generatedShare?: number;
  /** Extra generated seconds for redos, as a share (0.1 = 10%). */
  redoRate?: number;
  /** Share of the runtime done as pan / zoom moves on approved stills. */
  panShare?: number;
  /** Share of the runtime covered by reused idle / blink loops. */
  loopShare?: number;
  characters?: number;
  loopSeconds?: number;
  /** Share of generated seconds saved by asking for minimum-length clips and trimming in the edit. */
  trimSaving?: number;
};

/** A per-step override: units per run before redos (images, seconds, or thousands of TTS characters) and the redo share. */
export type UnitOverride = { quantity?: number | null; redoRate?: number | null };
