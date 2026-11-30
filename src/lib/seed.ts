import { meteredCallCost } from "./cost";
import { buildPlan } from "./planner";
import { defaultPriceBook, findModel } from "./prices";
import { routeToYaml } from "./router";
import type { Sql } from "./sql";
import type { Decomposition, PlanRequest, PriceBook } from "./types";

type Rng = () => number;

function mulberry32(seed: number): Rng {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function between(rng: Rng, min: number, max: number): number {
  return Math.round(min + (max - min) * rng());
}

type StepSpec = {
  step: string;
  model: string;
  tasks?: number;
  chance?: number;
  input: [number, number];
  cache: [number, number];
  output: [number, number];
  meta?: Record<string, unknown>;
};

async function addWorkflow(
  db: Sql,
  userId: string,
  rng: Rng,
  workflowId: string,
  workflowName: string,
  team: string,
  tasks: number,
  steps: StepSpec[],
  now: Date,
) {
  const rows: unknown[][] = [];
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const span = Math.max(1, now.getTime() - start);
  for (let task = 0; task < tasks; task += 1) {
    const taskId = `${workflowId}_t${task}`;
    const when = new Date(start + span * ((task + rng()) / tasks)).toISOString();
    steps.forEach((spec, index) => {
      if (spec.chance != null && rng() > spec.chance) return;
      const input = between(rng, spec.input[0], spec.input[1]);
      const cacheFrac = spec.cache[0] + (spec.cache[1] - spec.cache[0]) * rng();
      const cached = Math.min(input, Math.round(input * cacheFrac));
      const output = between(rng, spec.output[0], spec.output[1]);
      const requestId = `${taskId}_${index}`;
      const id = `${requestId}_${userId.slice(0, 8)}`;
      rows.push([id, userId, requestId, workflowId, workflowName, taskId, spec.step, team, spec.model, input, cached, 0, output, between(rng, 400, 8000), when, "seed", JSON.stringify(spec.meta ?? {})]);
    });
  }
  await insertRows(
    db,
    `INSERT INTO calls (id, user_id, request_id, workflow_id, workflow_name, task_id, step, team, model, input_tokens, cached_tokens, cache_write_tokens, output_tokens, latency_ms, timestamp, source, meta_json) VALUES `,
    17,
    rows,
  );
}

async function insertRows(db: Sql, prefix: string, width: number, rows: unknown[][]) {
  const batch = 60;
  for (let index = 0; index < rows.length; index += batch) {
    const slice = rows.slice(index, index + batch);
    const tuples = slice.map(() => `(${Array.from({ length: width }, () => "?").join(", ")})`).join(", ");
    await db.run(prefix + tuples, slice.flat());
  }
}

const policy: Decomposition = {
  title: "Policy obligation extraction",
  summary: "Nightly pass over the client corpus. Extract obligations into a schema, escalate only the clauses that fail validation, and stop for counsel before the register is written.",
  steps: [
    { id: "t", name: "Nightly corpus watch", kind: "trigger", category: "integration", description: "06:00 schedule in n8n.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 0 },
    { id: "f", name: "Fetch changed documents", kind: "code", category: "integration", description: "Pull diffs from the document store.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 1 },
    { id: "e", name: "Extract obligations", kind: "agent", category: "extraction", description: "Schema-constrained extraction.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 2, saasHops: 0 },
    { id: "v", name: "Validate citations", kind: "code", category: "integration", description: "Schema and citation checks. Failures escalate.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 0 },
    { id: "a", name: "Counsel reviews low-confidence rows", kind: "approval", category: "approval", description: "A lawyer glances at the exceptions.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 0 },
    { id: "w", name: "Write the obligation register", kind: "code", category: "integration", description: "Upsert the register.", writesSideEffect: true, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 1 },
  ],
};

const invoices: Decomposition = {
  title: "AP invoice triage",
  summary: "Read supplier invoices from the inbox, match the purchase order, and hold payment exceptions for the controller.",
  steps: [
    { id: "t", name: "Invoice email arrives", kind: "trigger", category: "integration", description: "Mailbox trigger.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 1 },
    { id: "e", name: "Extract invoice fields", kind: "agent", category: "extraction", description: "Vendor, total, date, PO number.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 1, saasHops: 0 },
    { id: "m", name: "Match the purchase order", kind: "code", category: "integration", description: "ERP lookup.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 1 },
    { id: "d", name: "Draft the exception note", kind: "agent", category: "drafting", description: "Only when the match fails.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 0 },
    { id: "a", name: "Controller approves payment", kind: "approval", category: "approval", description: "Approval before money moves.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 0 },
    { id: "p", name: "Post the bill", kind: "code", category: "integration", description: "Write to the ledger.", writesSideEffect: true, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 1 },
  ],
};

const support: Decomposition = {
  title: "Support deflection",
  summary: "Classify a new ticket, answer from the help corpus with citations, and hand the rest to a person.",
  steps: [
    { id: "t", name: "Ticket created", kind: "trigger", category: "integration", description: "Helpdesk webhook.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 1 },
    { id: "c", name: "Classify intent", kind: "agent", category: "triage", description: "Route billing, access, and how-to.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 0 },
    { id: "r", name: "Answer with citations", kind: "agent", category: "rag", description: "Retrieve, then answer.", writesSideEffect: false, needsDurableState: false, unknownPath: true, loopIterations: 3, toolCount: 4, saasHops: 0 },
    { id: "s", name: "Shape tool results", kind: "code", category: "integration", description: "Project the fields the model is allowed to see.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 0 },
    { id: "h", name: "Hand off low confidence", kind: "handoff", category: "support", description: "A person takes the ticket.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 0 },
  ],
};

function request(partial: PlanRequest): PlanRequest {
  return partial;
}

/**
 * Give one user their own copy of the default price table. Safe to call twice:
 * existing rows are left alone, so a user's edited prices are never overwritten.
 */
export async function seedPriceBook(db: Sql, userId: string) {
  const book = defaultPriceBook();
  for (const [index, model] of book.models.entries()) {
    await db.run(
      `INSERT INTO models (user_id, id, label, provider, litellm_model, tier, input_per_mtok, output_per_mtok, cache_read, notes, price_as_of, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      [userId, model.id, model.label, model.provider, model.litellmModel, model.tier, model.inputPerMtok, model.outputPerMtok, model.cacheReadMultiplier, model.notes, model.priceAsOf, index],
    );
  }
  const settings: [string, string][] = [
    ["cache_write_multiplier", String(book.cacheWriteMultiplier)],
    ["batch_discount", String(book.batchDiscount)],
    ["price_as_of", book.asOf],
    ["seeded", "1"],
  ];
  for (const [key, value] of settings) {
    await db.run("INSERT INTO settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", [userId, key, value]);
  }
}

/** Prices plus a month of sample calls, plans, budgets, and routes. Used for the local dev workspace only. */
export async function seedDatabase(db: Sql, userId: string) {
  await db.tx((tx) => seedInto(tx, userId));
}

async function seedInto(db: Sql, userId: string) {
  const book = defaultPriceBook();
  const now = new Date();
  const rng = mulberry32(20261128);
  const sid = (id: string) => `${id}_${userId.slice(0, 8)}`;
  await seedPriceBook(db, userId);

    await addWorkflow(db, userId, rng, "wf_policy_extract", "Policy obligation extraction", "Policy", 220, [
      { step: "classify", model: "claude-haiku-5.5", input: [1400, 2200], cache: [0.78, 0.9], output: [60, 120] },
      { step: "extract", model: "claude-haiku-5.5", input: [8000, 14000], cache: [0.12, 0.28], output: [350, 600], meta: { prefixFields: ["system", "tools", "taxonomy", "timestamp", "user_name"], toolSchemaTokens: 900, toolResultTokens: 400, toolResultRaw: false } },
      { step: "escalate", model: "claude-sonnet-5.5", chance: 0.18, input: [7000, 11000], cache: [0.4, 0.7], output: [300, 550] },
    ], now);
    await addWorkflow(db, userId, rng, "wf_ap_invoice", "AP invoice triage", "Finance", 160, [
      { step: "extract", model: "claude-haiku-5.5", input: [4000, 7000], cache: [0.7, 0.88], output: [200, 400] },
      { step: "exception", model: "claude-sonnet-5.5", chance: 0.35, input: [5000, 9000], cache: [0.2, 0.45], output: [400, 900] },
    ], now);
    await addWorkflow(db, userId, rng, "wf_support", "Support deflection", "Support", 2200, [
      { step: "classify", model: "claude-haiku-5.5", input: [1200, 2000], cache: [0.7, 0.86], output: [40, 90] },
      { step: "answer", model: "claude-sonnet-5.5", input: [12000, 18000], cache: [0.08, 0.22], output: [500, 900], meta: { prefixFields: ["system", "timestamp", "user_name"], toolSchemaTokens: 8400, toolResultTokens: 11000, toolResultRaw: true } },
    ], now);
    await addWorkflow(db, userId, rng, "wf_research", "Policy research desk", "Policy", 640, [
      { step: "plan", model: "claude-sonnet-5.5", input: [8000, 12000], cache: [0.35, 0.55], output: [400, 700] },
      { step: "synthesize", model: "claude-opus-5.5", input: [18000, 28000], cache: [0.15, 0.35], output: [1200, 2200], meta: { toolSchemaTokens: 2600, toolResultTokens: 6000, toolResultRaw: true, prefixFields: ["system", "request_id"] } },
    ], now);

    const spend = await spendByWorkflow(db, userId, book);
    const degrade = JSON.stringify({ enabled: true, at50: "lower_reasoning", at80: "lower_tier", at100: "batch" });
    const created = now.toISOString();
    const rows: [string, string, string, string, number, string, string][] = [
      ["bud_research", "Policy research desk", "workflow", "wf_research", round2((spend.wf_research ?? 0) * 0.72), "", "research-alerts@example.com"],
      ["bud_support", "Support deflection", "workflow", "wf_support", round2((spend.wf_support ?? 0) * 1.22), "", ""],
      ["bud_invoice", "AP invoice triage", "workflow", "wf_ap_invoice", round2((spend.wf_ap_invoice ?? 0) * 1.28), "", ""],
      ["bud_policy", "Policy obligation extraction", "workflow", "wf_policy_extract", round2(Math.max(25, (spend.wf_policy_extract ?? 0) * 4)), "", ""],
      ["bud_team_policy", "Policy team", "team", "Policy", round2(((spend.wf_policy_extract ?? 0) + (spend.wf_research ?? 0)) * 1.12), "", "policy-lead@example.com"],
      ["bud_team_finance", "Finance team", "team", "Finance", round2((spend.wf_ap_invoice ?? 0) * 2.4), "", ""],
      ["bud_team_support", "Support team", "team", "Support", round2((spend.wf_support ?? 0) * 1.08), "", ""],
    ];
    for (const row of rows) {
      await db.run(
        `INSERT INTO budgets (id, user_id, name, scope, scope_id, amount_usd, webhook_url, email, degrade_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [sid(row[0]), userId, ...row.slice(1), degrade, created],
      );
    }

    const plans: [string, Decomposition, PlanRequest, string][] = [
      ["plan_policy", policy, request({ description: "Each night, pull changed client policy documents, extract obligations into the taxonomy, and write the register after counsel reviews the low-confidence rows.", volumePerMonth: 10000, frequency: "nightly", sensitivity: "client_confidential", budgetUsd: 500, minutesPerTask: 12, hourlyRate: 95, errorCost: 40 }), "wf_policy_extract"],
      ["plan_invoice", invoices, request({ description: "When a supplier invoice arrives, extract the fields, match the purchase order in the ERP, and post the bill only after the controller approves exceptions.", volumePerMonth: 2400, frequency: "realtime", sensitivity: "internal", budgetUsd: 200, minutesPerTask: 9, hourlyRate: 55, errorCost: 150 }), "wf_ap_invoice"],
      ["plan_support", support, request({ description: "When a support ticket is created, classify it, answer from the help center with citations, and hand off to a person when confidence is low.", volumePerMonth: 8000, frequency: "realtime", sensitivity: "internal", budgetUsd: 800, minutesPerTask: 7, hourlyRate: 35, errorCost: 8 }), "wf_support"],
    ];
    for (const [index, entry] of plans.entries()) {
      const [baseId, decomposition, req, workflowId] = entry;
      const id = sid(baseId);
      const plan = buildPlan(decomposition, req, book, { source: "seed", sourceNote: "Seeded example. Steps follow the report's decision rules; dollars come from the price table.", workflowId });
      const day = new Date(now.getTime() - (index + 1) * 86400000 * 3).toISOString();
      await db.run("INSERT INTO plans (id, user_id, title, created_at, plan_json) VALUES (?, ?, ?, ?, ?)", [id, userId, plan.title, day, JSON.stringify(plan)]);
      const route = plan.routes[0];
      if (route) await db.run("INSERT INTO routes (id, user_id, name, yaml, created_at) VALUES (?, ?, ?, ?, ?)", [`route_${id}`, userId, route.route, routeToYaml(route), day]);
    }

    const spec = `route: extract_obligations
constraints:
  sensitivity: client_confidential
  max_cost_per_task_p90: 0.02
  latency_p95_ms: 8000
candidates:
  - { model: claude-haiku-5.5, lane: cheap }
  - { model: gpt-6-luna, lane: cheap, role: fallback }
  - { model: claude-sonnet-5.5, lane: mid, when: "validation_failed or difficulty>0.7" }
cache:
  provider_sticky: true
  prefix_ttl: 1h
predict:
  show_monthly_cost_at_volume: [5000, 20000, 100000]
assumptions:
  input_tokens: 6000
  prefix_tokens: 5000
  output_tokens: 500
  input_tokens_p90: 9000
  prefix_tokens_p90: 6500
  output_tokens_p90: 700
  calls: 1
  cache_hit_rate: 0.85
  escalation_rate: 0.1
  escalation_rate_p90: 0.25
  batch: true
`;
    await db.run("INSERT INTO routes (id, user_id, name, yaml, created_at) VALUES (?, ?, ?, ?, ?)", [sid("route_spec"), userId, "extract_obligations", spec, created]);
    await db.run("INSERT INTO bookmarks (user_id, ref, created_at) VALUES (?, ?, ?)", [userId, sid("plan_policy"), created]);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

async function spendByWorkflow(db: Sql, userId: string, book: PriceBook): Promise<Record<string, number>> {
  const rows = await db.all<{ workflow_id: string; model: string; input_tokens: number; cached_tokens: number; output_tokens: number }>(
    "SELECT workflow_id, model, SUM(input_tokens) AS input_tokens, SUM(cached_tokens) AS cached_tokens, SUM(output_tokens) AS output_tokens FROM calls WHERE user_id = ? GROUP BY workflow_id, model",
    [userId],
  );
  const totals: Record<string, number> = {};
  for (const row of rows) {
    const model = findModel(book, row.model);
    if (!model) continue;
    const cost = meteredCallCost({
      inputTokens: row.input_tokens,
      cachedReadTokens: row.cached_tokens,
      outputTokens: row.output_tokens,
      model,
      cacheWriteMultiplier: book.cacheWriteMultiplier,
    });
    totals[row.workflow_id] = (totals[row.workflow_id] ?? 0) + cost;
  }
  return totals;
}
