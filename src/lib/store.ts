import "server-only";

import { meteredCallCost } from "./cost";
import { buildPlan, repricePlan } from "./planner";
import { decomposeActivity } from "./decompose";
import { projectMonthEnd } from "./forecast";
import { budgetSpend, parseBudgetEstimate, type PlanBudgetEstimate, type TaskUsage } from "./fullforecast";
import type { Meter } from "./usage";
import { lintGroups, type Finding, type LintGroup } from "./linter";
import { monthWindow } from "./format";
import { findModel, defaultPriceBook, PRICE_AS_OF, DEFAULT_BATCH_DISCOUNT, DEFAULT_CACHE_WRITE_MULTIPLIER } from "./prices";
import { parse as parseYaml } from "yaml";
import { previewRoute, routeToYaml, uniqueRouteNames } from "./router";
import { createHash, randomBytes } from "node:crypto";
import { LOCAL_DEV_USER_ID, requireUserId } from "./auth";
import { database, type Row, type Sql } from "./sql";
import { mediaPriceBook, type MediaPriceBook } from "./media";
import { parseCalibration, parseWeeklyLimit, type UsageCalibration, type WeeklyLimit } from "./usage";
import type { MediaUnit } from "./steptypes";
import type { ActivityPlan, ModelPrice, PlanRequest, PriceBook, RouteSpec, Sensitivity, UnitOverride, VideoSettings } from "./types";

/*
 * Every query in this file is scoped to the signed-in user. The user id comes from the verified
 * session (requireUserId), never from form fields or URLs.
 */

const readyUsers = new Set<string>();
const seeding = new Map<string, Promise<void>>();

async function ensureSeeded(db: Sql, uid: string) {
  const seeded = await db.get("SELECT value FROM settings WHERE user_id = ? AND key = 'seeded'", [uid]);
  if (!seeded) {
    const { seedDatabase, seedPriceBook } = await import("./seed");
    if (uid === LOCAL_DEV_USER_ID) await seedDatabase(db, uid);
    else await db.tx((tx) => seedPriceBook(tx, uid));
  }
  readyUsers.add(uid);
}

/** The database plus the current user's id. First use seeds that user's own copy of the price table. */
async function scope(): Promise<{ db: Sql; uid: string }> {
  const uid = await requireUserId();
  const db = await database();
  if (!readyUsers.has(uid)) {
    // One seed per user per process, even when the layout and the page ask at the same moment.
    let pending = seeding.get(uid);
    if (!pending) {
      pending = ensureSeeded(db, uid).finally(() => seeding.delete(uid));
      seeding.set(uid, pending);
    }
    await pending;
  }
  return { db, uid };
}

async function setting(db: Sql, uid: string, key: string, fallback: string): Promise<string> {
  const row = await db.get<{ value?: string }>("SELECT value FROM settings WHERE user_id = ? AND key = ?", [uid, key]);
  return row?.value ?? fallback;
}

export async function priceBook(): Promise<PriceBook> {
  const { db, uid } = await scope();
  const models = (await db.all<Row>("SELECT * FROM models WHERE user_id = ? ORDER BY sort_order", [uid])).map(modelFromRow);
  const fallback = defaultPriceBook();
  return {
    asOf: await setting(db, uid, "price_as_of", fallback.asOf),
    cacheWriteMultiplier: Number(await setting(db, uid, "cache_write_multiplier", String(fallback.cacheWriteMultiplier))),
    batchDiscount: Number(await setting(db, uid, "batch_discount", String(fallback.batchDiscount))),
    models: models.length ? models : fallback.models,
  };
}

function modelFromRow(row: Row): ModelPrice {
  return {
    id: String(row.id),
    label: String(row.label),
    provider: row.provider as ModelPrice["provider"],
    litellmModel: String(row.litellm_model),
    tier: row.tier as ModelPrice["tier"],
    inputPerMtok: Number(row.input_per_mtok),
    outputPerMtok: Number(row.output_per_mtok),
    cacheReadMultiplier: Number(row.cache_read),
    notes: String(row.notes),
    priceAsOf: String(row.price_as_of),
  };
}

export async function savePriceBook(book: PriceBook) {
  const { db, uid } = await scope();
  await db.tx(async (tx) => {
    await tx.run("DELETE FROM models WHERE user_id = ?", [uid]);
    for (const [index, model] of book.models.entries()) {
      await tx.run(
        `INSERT INTO models (user_id, id, label, provider, litellm_model, tier, input_per_mtok, output_per_mtok, cache_read, notes, price_as_of, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [uid, model.id, model.label, model.provider, model.litellmModel, model.tier, model.inputPerMtok, model.outputPerMtok, model.cacheReadMultiplier, model.notes, book.asOf, index],
      );
    }
    await upsertSetting(tx, uid, "price_as_of", book.asOf);
    await upsertSetting(tx, uid, "cache_write_multiplier", String(book.cacheWriteMultiplier));
    await upsertSetting(tx, uid, "batch_discount", String(book.batchDiscount));
    await upsertSetting(tx, uid, "user_mutated", "1");
  });
}

export async function resetPriceBook() {
  const fresh = defaultPriceBook();
  fresh.asOf = PRICE_AS_OF;
  fresh.cacheWriteMultiplier = DEFAULT_CACHE_WRITE_MULTIPLIER;
  fresh.batchDiscount = DEFAULT_BATCH_DISCOUNT;
  await savePriceBook(fresh);
}

async function upsertSetting(db: Sql, uid: string, key: string, value: string) {
  await db.run(
    "INSERT INTO settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value",
    [uid, key, value],
  );
}

export async function weeklyLimit(): Promise<WeeklyLimit> {
  const { db, uid } = await scope();
  const row = await db.get<{ value?: string }>("SELECT value FROM settings WHERE user_id = ? AND key = 'weekly_limit'", [uid]);
  return parseWeeklyLimit(row?.value ?? null);
}

export async function saveWeeklyLimit(limit: WeeklyLimit) {
  const { db, uid } = await scope();
  await upsertSetting(db, uid, "weekly_limit", JSON.stringify(limit));
}

export async function usageCalibration(): Promise<UsageCalibration> {
  const { db, uid } = await scope();
  const row = await db.get<{ value?: string }>("SELECT value FROM settings WHERE user_id = ? AND key = 'usage_calibration'", [uid]);
  return parseCalibration(row?.value ?? null);
}

export async function saveUsageCalibration(calibration: UsageCalibration) {
  const { db, uid } = await scope();
  await upsertSetting(db, uid, "usage_calibration", JSON.stringify(calibration));
}

/** Saves the plan's editable video-seconds inputs into its stored JSON (scoped to the signed-in user). */
export async function savePlanVideo(planId: string, video: VideoSettings): Promise<boolean> {
  const { db, uid } = await scope();
  const row = await db.get<Row>("SELECT plan_json FROM plans WHERE id = ? AND user_id = ?", [planId, uid]);
  if (!row) return false;
  const plan = JSON.parse(String(row.plan_json)) as ActivityPlan;
  plan.video = video;
  await db.run("UPDATE plans SET plan_json = ? WHERE id = ? AND user_id = ?", [JSON.stringify(plan), planId, uid]);
  return true;
}

/** Saves per-step unit quantities / redo rates into the plan JSON (scoped to the signed-in user). */
export async function savePlanUnits(planId: string, units: Record<string, UnitOverride>): Promise<boolean> {
  const { db, uid } = await scope();
  const row = await db.get<Row>("SELECT plan_json FROM plans WHERE id = ? AND user_id = ?", [planId, uid]);
  if (!row) return false;
  const plan = JSON.parse(String(row.plan_json)) as ActivityPlan;
  const known = new Set(plan.steps.map((step) => step.id));
  plan.units = Object.fromEntries(Object.entries(units).filter(([id]) => known.has(id)));
  await db.run("UPDATE plans SET plan_json = ? WHERE id = ? AND user_id = ?", [JSON.stringify(plan), planId, uid]);
  return true;
}

export async function mediaPrices(): Promise<MediaPriceBook> {
  const { db, uid } = await scope();
  const row = await db.get<{ value?: string }>("SELECT value FROM settings WHERE user_id = ? AND key = 'media_prices'", [uid]);
  let overrides: Partial<Record<MediaUnit, number>> = {};
  try {
    overrides = row?.value ? (JSON.parse(row.value) as Partial<Record<MediaUnit, number>>) : {};
  } catch {
    overrides = {};
  }
  return mediaPriceBook(overrides);
}

export async function saveMediaPrices(overrides: Partial<Record<MediaUnit, number>> | null) {
  const { db, uid } = await scope();
  await upsertSetting(db, uid, "media_prices", JSON.stringify(overrides ?? {}));
}

export type StoredPlan = { id: string; title: string; createdAt: string; plan: ActivityPlan };

export async function listPlans(): Promise<StoredPlan[]> {
  const book = await priceBook();
  const { db, uid } = await scope();
  const rows = await db.all<Row>("SELECT * FROM plans WHERE user_id = ? ORDER BY created_at DESC", [uid]);
  return rows.map((row) => hydrate(row, book));
}

export async function getPlan(id: string): Promise<StoredPlan | null> {
  const { db, uid } = await scope();
  const row = await db.get<Row>("SELECT * FROM plans WHERE id = ? AND user_id = ?", [id, uid]);
  if (!row) return null;
  return hydrate(row, await priceBook());
}

function hydrate(row: Row, book: PriceBook): StoredPlan {
  const plan = JSON.parse(String(row.plan_json)) as ActivityPlan;
  return { id: String(row.id), title: String(row.title), createdAt: String(row.created_at), plan: repricePlan(plan, book) };
}

export async function createPlanDirect(plan: ActivityPlan): Promise<string> {
  const id = `plan_${crypto.randomUUID().slice(0, 8)}`;
  const { db, uid } = await scope();
  await db.run("INSERT INTO plans (id, user_id, title, created_at, plan_json) VALUES (?, ?, ?, ?, ?)", [id, uid, plan.title, new Date().toISOString(), JSON.stringify(plan)]);
  return id;
}

export async function createPlan(request: PlanRequest): Promise<StoredPlan> {
  const decomposed = await decomposeActivity(request.description);
  const plan = buildPlan(decomposed.decomposition, request, await priceBook(), {
    source: decomposed.source,
    sourceNote: decomposed.note,
  });
  const id = `plan_${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();
  const { db, uid } = await scope();
  await db.run("INSERT INTO plans (id, user_id, title, created_at, plan_json) VALUES (?, ?, ?, ?, ?)", [id, uid, plan.title, createdAt, JSON.stringify(plan)]);
  await upsertSetting(db, uid, "user_mutated", "1");
  return { id, title: plan.title, createdAt, plan };
}

export type CallView = {
  id: string;
  workflowId: string;
  workflowName: string;
  taskId: string;
  step: string;
  team: string;
  model: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  cost: number;
  timestamp: string;
};

function costOf(row: { model: string; input_tokens: number; cached_tokens: number; cache_write_tokens?: number; output_tokens: number }, book: PriceBook): number {
  const model = findModel(book, row.model);
  if (!model) return 0;
  return meteredCallCost({
    inputTokens: Number(row.input_tokens),
    cachedReadTokens: Number(row.cached_tokens),
    cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
    outputTokens: Number(row.output_tokens),
    model,
    cacheWriteMultiplier: book.cacheWriteMultiplier,
  });
}

export async function recentCalls(limit = 40): Promise<CallView[]> {
  const book = await priceBook();
  const { db, uid } = await scope();
  const rows = await db.all<Row>("SELECT * FROM calls WHERE user_id = ? ORDER BY timestamp DESC LIMIT ?", [uid, limit]);
  return rows.map((row) => ({
    id: String(row.id),
    workflowId: String(row.workflow_id),
    workflowName: String(row.workflow_name),
    taskId: String(row.task_id),
    step: String(row.step),
    team: String(row.team),
    model: String(row.model),
    inputTokens: Number(row.input_tokens),
    cachedTokens: Number(row.cached_tokens),
    outputTokens: Number(row.output_tokens),
    cost: costOf(row as never, book),
    timestamp: String(row.timestamp),
  }));
}

export type Rollup = { key: string; label: string; calls: number; inputTokens: number; outputTokens: number; cost: number };

export async function rollup(by: "workflow" | "step" | "model" | "team"): Promise<Rollup[]> {
  const book = await priceBook();
  const column = by === "workflow" ? "workflow_id" : by === "step" ? "step" : by === "team" ? "team" : "model";
  const label = by === "workflow" ? "workflow_name" : column;
  const { db, uid } = await scope();
  const rows = await db.all<Row>(
    `SELECT ${column} AS key, ${label} AS label, model, SUM(input_tokens) AS input_tokens, SUM(cached_tokens) AS cached_tokens,
            SUM(cache_write_tokens) AS cache_write_tokens, SUM(output_tokens) AS output_tokens, COUNT(*) AS calls
     FROM calls WHERE user_id = ? GROUP BY ${column}, ${label}, model`,
    [uid],
  );
  const map = new Map<string, Rollup>();
  for (const row of rows) {
    const key = String(row.key);
    const current = map.get(key) ?? { key, label: String(row.label), calls: 0, inputTokens: 0, outputTokens: 0, cost: 0 };
    current.calls += Number(row.calls);
    current.inputTokens += Number(row.input_tokens);
    current.outputTokens += Number(row.output_tokens);
    current.cost += costOf(row as never, book);
    map.set(key, current);
  }
  return [...map.values()].sort((a, b) => b.cost - a.cost);
}

export async function monthSpend(): Promise<number> {
  const window = monthWindow();
  return spendWhere("timestamp >= ? AND timestamp < ?", [window.start, window.end]);
}

async function spendWhere(clause: string, params: string[]): Promise<number> {
  const book = await priceBook();
  const { db, uid } = await scope();
  const rows = await db.all<Row>(
    `SELECT model, SUM(input_tokens) AS input_tokens, SUM(cached_tokens) AS cached_tokens, SUM(cache_write_tokens) AS cache_write_tokens, SUM(output_tokens) AS output_tokens
     FROM calls WHERE user_id = ? AND ${clause} GROUP BY model`,
    [uid, ...params],
  );
  return rows.reduce((sum, row) => sum + costOf(row as never, book), 0);
}

export async function workflowSpend(workflowId: string): Promise<number> {
  const window = monthWindow();
  return spendWhere("workflow_id = ? AND timestamp >= ? AND timestamp < ?", [workflowId, window.start, window.end]);
}

export async function teamSpend(team: string): Promise<number> {
  const window = monthWindow();
  return spendWhere("team = ? AND timestamp >= ? AND timestamp < ?", [team, window.start, window.end]);
}

export async function taskCosts(workflowId: string): Promise<{ costs: number[]; name: string }> {
  const book = await priceBook();
  const { db, uid } = await scope();
  const rows = await db.all<Row>(
    `SELECT task_id, workflow_name, model, SUM(input_tokens) AS input_tokens, SUM(cached_tokens) AS cached_tokens,
            SUM(cache_write_tokens) AS cache_write_tokens, SUM(output_tokens) AS output_tokens
     FROM calls WHERE user_id = ? AND workflow_id = ? GROUP BY task_id, workflow_name, model`,
    [uid, workflowId],
  );
  const tasks = new Map<string, number>();
  let name = workflowId;
  for (const row of rows) {
    name = String(row.workflow_name);
    const id = String(row.task_id);
    tasks.set(id, (tasks.get(id) ?? 0) + costOf(row as never, book));
  }
  return { costs: [...tasks.values()], name };
}

type MediaMeta = { unit: Meter; units: number; costUsd: number | null };

function mediaOf(metaJson: unknown): MediaMeta | null {
  if (!metaJson) return null;
  try {
    const meta = JSON.parse(String(metaJson)) as { media?: MediaMeta };
    return meta.media && typeof meta.media.unit === "string" ? meta.media : null;
  } catch {
    return null;
  }
}

function mediaUsd(media: MediaMeta, book: MediaPriceBook): number {
  if (media.costUsd != null) return media.costUsd;
  if (media.unit === "api_usd") return media.units;
  const price = book[media.unit as keyof MediaPriceBook];
  return price ? media.units * price.price : 0;
}

/** Per-task usage for a workflow: token counts and cost, plus any media recorded on the calls. */
export async function taskUsage(workflowId: string): Promise<{ tasks: TaskUsage[]; name: string }> {
  const [book, mediaBook] = await Promise.all([priceBook(), mediaPrices()]);
  const { db, uid } = await scope();
  const rows = await db.all<Row>(
    "SELECT task_id, workflow_name, model, input_tokens, cached_tokens, cache_write_tokens, output_tokens, meta_json FROM calls WHERE user_id = ? AND workflow_id = ?",
    [uid, workflowId],
  );
  const tasks = new Map<string, TaskUsage>();
  let name = workflowId;
  for (const row of rows) {
    name = String(row.workflow_name);
    const id = String(row.task_id);
    const task = tasks.get(id) ?? { taskId: id, tokens: 0, tokenUsd: 0, media: {} };
    task.tokens += Number(row.input_tokens ?? 0) + Number(row.output_tokens ?? 0);
    task.tokenUsd += costOf(row as never, book);
    const media = mediaOf(row.meta_json);
    if (media) {
      const cur = task.media[media.unit] ?? { units: 0, usd: 0 };
      task.media[media.unit] = { units: cur.units + media.units, usd: cur.usd + mediaUsd(media, mediaBook) };
    }
    tasks.set(id, task);
  }
  return { tasks: [...tasks.values()], name };
}

/** This month's measured media spend by meter and the number of tasks seen, for one workflow. */
async function workflowMonthUsage(workflowId: string): Promise<{ media: Partial<Record<Meter, number>>; tasks: number }> {
  const window = monthWindow();
  const mediaBook = await mediaPrices();
  const { db, uid } = await scope();
  const rows = await db.all<Row>(
    "SELECT task_id, meta_json FROM calls WHERE user_id = ? AND workflow_id = ? AND timestamp >= ? AND timestamp < ?",
    [uid, workflowId, window.start, window.end],
  );
  const media: Partial<Record<Meter, number>> = {};
  const tasks = new Set<string>();
  for (const row of rows) {
    tasks.add(String(row.task_id));
    const m = mediaOf(row.meta_json);
    if (m) media[m.unit] = (media[m.unit] ?? 0) + mediaUsd(m, mediaBook);
  }
  return { media, tasks: tasks.size };
}

export async function budgetEstimate(budgetId: string): Promise<PlanBudgetEstimate | null> {
  const { db, uid } = await scope();
  const row = await db.get<{ value?: string }>("SELECT value FROM settings WHERE user_id = ? AND key = ?", [uid, `budget_estimate:${budgetId}`]);
  return parseBudgetEstimate(row?.value ?? null);
}

export async function workflows(): Promise<{ id: string; name: string }[]> {
  const { db, uid } = await scope();
  const rows = await db.all<Row>("SELECT workflow_id AS id, MAX(workflow_name) AS name FROM calls WHERE user_id = ? GROUP BY workflow_id ORDER BY name", [uid]);
  return rows.map((row) => ({ id: String(row.id), name: String(row.name) }));
}

export async function ingestNormalized(calls: { requestId: string; workflowId: string; workflowName: string; taskId: string; step: string; team: string; model: string; inputTokens: number; cachedTokens: number; cacheWriteTokens: number; outputTokens: number; latencyMs: number | null; timestamp: string; meta: Record<string, unknown> }[], source: string): Promise<{ accepted: number; duplicates: number }> {
  const { db, uid } = await scope();
  return db.tx(async (tx) => {
    let accepted = 0;
    let duplicates = 0;
    for (const call of calls) {
      const existing = await tx.get("SELECT id FROM calls WHERE user_id = ? AND request_id = ?", [uid, call.requestId]);
      if (existing) {
        duplicates += 1;
        continue;
      }
      await tx.run(
        `INSERT INTO calls (id, user_id, request_id, workflow_id, workflow_name, task_id, step, team, model, input_tokens, cached_tokens, cache_write_tokens, output_tokens, latency_ms, timestamp, source, meta_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), uid, call.requestId, call.workflowId, call.workflowName || call.workflowId, call.taskId, call.step, call.team, call.model, call.inputTokens, call.cachedTokens, call.cacheWriteTokens, call.outputTokens, call.latencyMs, call.timestamp, source, JSON.stringify(call.meta ?? {})],
      );
      accepted += 1;
    }
    return { accepted, duplicates };
  });
}

export type BudgetView = {
  id: string;
  name: string;
  scope: "workflow" | "team";
  scopeId: string;
  amount: number;
  spend: number;
  projected: number;
  ratio: number;
  webhookUrl: string;
  email: string;
  degrade: { enabled: boolean; at50: string; at80: string; at100: string };
  activeDegrade: string;
  /** Set for budgets created from a plan: the full monthly estimate (tokens + media + paid tools). */
  estimate: PlanBudgetEstimate | null;
  spendSplit: ReturnType<typeof budgetSpend>;
};

export async function listBudgets(): Promise<BudgetView[]> {
  const window = monthWindow();
  const { db, uid } = await scope();
  const rows = await db.all<Row>("SELECT * FROM budgets WHERE user_id = ? ORDER BY name", [uid]);
  const views: BudgetView[] = [];
  for (const row of rows) {
    const scope = String(row.scope) as "workflow" | "team";
    const scopeId = String(row.scope_id);
    const tokenSpend = scope === "team" ? await teamSpend(scopeId) : await workflowSpend(scopeId);
    const estimate = await budgetEstimate(String(row.id));
    const month = scope === "workflow" ? await workflowMonthUsage(scopeId) : { media: {}, tasks: 0 };
    const spendSplit = budgetSpend(tokenSpend, month.media, month.tasks, estimate);
    const spend = spendSplit.total;
    const amount = Number(row.amount_usd);
    const projected = projectMonthEnd(spend, window.dayOfMonth, window.daysInMonth);
    const ratio = amount > 0 ? spend / amount : 0;
    const degrade = JSON.parse(String(row.degrade_json)) as BudgetView["degrade"];
    let activeDegrade = "none";
    if (degrade.enabled && ratio >= 1) activeDegrade = degrade.at100;
    else if (degrade.enabled && ratio >= 0.8) activeDegrade = degrade.at80;
    else if (degrade.enabled && ratio >= 0.5) activeDegrade = degrade.at50;
    if (degrade.enabled && projected > amount * 1.1 && ratio >= 1) activeDegrade = "pause";
    views.push({
      id: String(row.id),
      name: String(row.name),
      scope,
      scopeId,
      amount,
      spend,
      projected,
      ratio,
      webhookUrl: String(row.webhook_url),
      email: String(row.email),
      degrade,
      activeDegrade,
      estimate,
      spendSplit,
    });
  }
  return views;
}

export async function saveBudget(input: { id?: string; name: string; scope: "workflow" | "team"; scopeId: string; amount: number; webhookUrl: string; email: string; degrade: BudgetView["degrade"] }) {
  const id = input.id || `bud_${crypto.randomUUID().slice(0, 8)}`;
  const { db, uid } = await scope();
  // The WHERE on the update means an id that belongs to someone else is never overwritten.
  await db.run(
    `INSERT INTO budgets (id, user_id, name, scope, scope_id, amount_usd, webhook_url, email, degrade_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, scope = excluded.scope, scope_id = excluded.scope_id,
       amount_usd = excluded.amount_usd, webhook_url = excluded.webhook_url, email = excluded.email, degrade_json = excluded.degrade_json
     WHERE budgets.user_id = excluded.user_id`,
    [id, uid, input.name, input.scope, input.scopeId, input.amount, input.webhookUrl, input.email, JSON.stringify(input.degrade), new Date().toISOString()],
  );
  return id;
}

export async function syncAlerts(): Promise<void> {
  const window = monthWindow();
  const { db, uid } = await scope();
  for (const budget of await listBudgets()) {
    for (const level of [50, 80, 100] as const) {
      if (budget.ratio * 100 + 1e-6 < level) continue;
      const id = `${budget.id}:${window.key}:${level}`;
      const exists = await db.get("SELECT id FROM alerts WHERE id = ? AND user_id = ?", [id, uid]);
      if (exists) continue;
      const message = `${budget.name} has used ${Math.round(budget.ratio * 100)}% of its $${budget.amount.toFixed(0)} monthly budget ($${budget.spend.toFixed(2)} spent). At this burn it projects $${budget.projected.toFixed(0)} by month end. Auto-degrade: ${budget.activeDegrade.replaceAll("_", " ")}.`;
      await db.run(
        "INSERT INTO alerts (id, user_id, budget_id, level, month_key, spend, budget_amount, projected, message, degrade, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [id, uid, budget.id, level, window.key, budget.spend, budget.amount, budget.projected, message, budget.activeDegrade, new Date().toISOString()],
      );
      await deliver(id, budget, message, level);
    }
  }
}

async function deliver(alertId: string, budget: BudgetView, message: string, level: number) {
  const payload = {
    alert: "budget_threshold",
    level,
    budget: budget.name,
    scope: budget.scope,
    scopeId: budget.scopeId,
    spend: Number(budget.spend.toFixed(4)),
    budgetUsd: budget.amount,
    projectedMonthEnd: Number(budget.projected.toFixed(2)),
    degrade: budget.activeDegrade,
    message,
  };
  const body = JSON.stringify(payload, null, 2);
  const { db, uid } = await scope();
  if (budget.email) {
    await db.run(
      "INSERT INTO deliveries (id, user_id, alert_id, channel, target, payload, status, detail, created_at) VALUES (?, ?, ?, 'email', ?, ?, 'queued', ?, ?)",
      [crypto.randomUUID(), uid, alertId, budget.email, body, "No SMTP server is bundled. POST this payload to your mailer, or set a webhook.", new Date().toISOString()],
    );
  }
  if (budget.webhookUrl) {
    let status = "queued";
    let detail = "Webhook stored.";
    try {
      const response = await fetch(budget.webhookUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(2500) });
      status = response.ok ? "sent" : "failed";
      detail = `HTTP ${response.status}`;
    } catch (error) {
      status = "failed";
      detail = error instanceof Error ? error.message : "webhook failed";
    }
    await db.run(
      "INSERT INTO deliveries (id, user_id, alert_id, channel, target, payload, status, detail, created_at) VALUES (?, ?, ?, 'webhook', ?, ?, ?, ?, ?)",
      [crypto.randomUUID(), uid, alertId, budget.webhookUrl, body, status, detail, new Date().toISOString()],
    );
  }
  await notifyDevices(message, level);
}

async function notifyDevices(message: string, level: number) {
  const devices = await listDevices();
  if (!devices.length) return;
  const payload = { title: "AgentLedger budget", body: message, level, tokens: devices };
  if (process.env.PUSH_WEBHOOK_URL) {
    await fetch(process.env.PUSH_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => undefined);
  }
  const key = process.env.FCM_SERVER_KEY;
  if (!key) return;
  for (const device of devices) {
    await fetch("https://fcm.googleapis.com/fcm/send", {
      method: "POST",
      headers: { Authorization: `key=${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        to: device.token,
        notification: { title: "AgentLedger", body: message },
        data: { level: String(level) },
      }),
    }).catch(() => undefined);
  }
}

export async function listAlerts(): Promise<{ id: string; level: number; message: string; createdAt: string; budgetId: string }[]> {
  const { db, uid } = await scope();
  const rows = await db.all<Row>("SELECT * FROM alerts WHERE user_id = ? ORDER BY created_at DESC LIMIT 40", [uid]);
  return rows.map((row) => ({ id: String(row.id), level: Number(row.level), message: String(row.message), createdAt: String(row.created_at), budgetId: String(row.budget_id) }));
}

export async function listDeliveries(): Promise<{ id: string; channel: string; target: string; status: string; payload: string; detail: string; createdAt: string }[]> {
  const { db, uid } = await scope();
  const rows = await db.all<Row>("SELECT * FROM deliveries WHERE user_id = ? ORDER BY created_at DESC LIMIT 20", [uid]);
  return rows.map((row) => ({
    id: String(row.id),
    channel: String(row.channel),
    target: String(row.target),
    status: String(row.status),
    payload: String(row.payload),
    detail: String(row.detail),
    createdAt: String(row.created_at),
  }));
}

export async function sendTestAlert(budgetId: string) {
  const budget = (await listBudgets()).find((item) => item.id === budgetId);
  if (!budget) return;
  const id = `test_${budgetId}_${Date.now()}`;
  const message = `Test alert for ${budget.name}. Spend $${budget.spend.toFixed(2)} of $${budget.amount.toFixed(0)} (${Math.round(budget.ratio * 100)}%).`;
  const { db, uid } = await scope();
  await db.run(
    "INSERT INTO alerts (id, user_id, budget_id, level, month_key, spend, budget_amount, projected, message, degrade, created_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)",
    [id, uid, budgetId, monthWindow().key, budget.spend, budget.amount, budget.projected, message, budget.activeDegrade, new Date().toISOString()],
  );
  await deliver(id, budget, message, 0);
}

export async function findings(): Promise<Finding[]> {
  const book = await priceBook();
  const { db, uid } = await scope();
  const rows = await db.all<Row>(
    `SELECT workflow_id, workflow_name, step, model, SUM(input_tokens) AS input_tokens, SUM(cached_tokens) AS cached_tokens,
            SUM(output_tokens) AS output_tokens, COUNT(*) AS calls
     FROM calls WHERE user_id = ? GROUP BY workflow_id, workflow_name, step, model`,
    [uid],
  );
  const metaRows = await db.all<Row>(
    "SELECT workflow_id, step, meta_json FROM calls WHERE user_id = ? AND (meta_json LIKE '%prefix%' OR meta_json LIKE '%tool%')",
    [uid],
  );
  const meta = new Map<string, { fields: Set<string>; schema: number; results: number; raw: boolean; n: number }>();
  for (const row of metaRows) {
    const key = `${row.workflow_id}|${row.step}`;
    const parsed = JSON.parse(String(row.meta_json) || "{}") as { prefixFields?: string[]; toolSchemaTokens?: number; toolResultTokens?: number; toolResultRaw?: boolean };
    const current = meta.get(key) ?? { fields: new Set<string>(), schema: 0, results: 0, raw: false, n: 0 };
    for (const field of parsed.prefixFields ?? []) current.fields.add(field);
    current.schema = Math.max(current.schema, Number(parsed.toolSchemaTokens ?? 0));
    current.results += Number(parsed.toolResultTokens ?? 0);
    current.raw = current.raw || Boolean(parsed.toolResultRaw);
    current.n += 1;
    meta.set(key, current);
  }
  const merged = new Map<string, LintGroup>();
  for (const row of rows) {
    const key = `${row.workflow_id}|${row.step}`;
    const extra = meta.get(key);
    const current = merged.get(key);
    if (!current) {
      merged.set(key, {
        workflowId: String(row.workflow_id),
        workflowName: String(row.workflow_name),
        step: String(row.step),
        modelId: String(row.model),
        inputTokens: Number(row.input_tokens),
        cachedTokens: Number(row.cached_tokens),
        outputTokens: Number(row.output_tokens),
        calls: Number(row.calls),
        prefixFields: [...(extra?.fields ?? [])],
        toolSchemaTokens: extra?.schema ?? 0,
        toolResultTokens: extra?.results ?? 0,
        toolResultRaw: extra?.raw ?? false,
      });
      continue;
    }
    if (Number(row.input_tokens) > current.inputTokens) current.modelId = String(row.model);
    current.inputTokens += Number(row.input_tokens);
    current.cachedTokens += Number(row.cached_tokens);
    current.outputTokens += Number(row.output_tokens);
    current.calls += Number(row.calls);
  }
  return lintGroups([...merged.values()], book);
}

export type StoredRoute = { id: string; name: string; yaml: string; spec: RouteSpec | null; error: string | null };

export async function listRoutes(): Promise<StoredRoute[]> {
  const { db, uid } = await scope();
  const rows = await db.all<Row>("SELECT * FROM routes WHERE user_id = ? ORDER BY name", [uid]);
  return rows.map((row) => {
    const yaml = String(row.yaml);
    try {
      return { id: String(row.id), name: String(row.name), yaml, spec: parseRouteYaml(yaml), error: null };
    } catch (error) {
      return { id: String(row.id), name: String(row.name), yaml, spec: null, error: error instanceof Error ? error.message : "Invalid route" };
    }
  });
}

export function parseRouteYaml(text: string): RouteSpec {
  const parsed = parseYaml(text) as Record<string, unknown>;
  if (!parsed || typeof parsed.route !== "string") throw new Error("A route needs a route name.");
  const constraints = (parsed.constraints ?? {}) as Record<string, unknown>;
  const sensitivity = String(constraints.sensitivity || "internal") as Sensitivity;
  if (!["public", "internal", "client_confidential", "restricted"].includes(sensitivity)) throw new Error("Unknown sensitivity.");
  const candidates = (parsed.candidates as Record<string, unknown>[] | undefined) ?? [];
  if (!candidates.length) throw new Error("Add at least one candidate model.");
  const assumptions = (parsed.assumptions ?? {}) as Record<string, unknown>;
  const predict = (parsed.predict ?? {}) as Record<string, unknown>;
  const cache = (parsed.cache ?? {}) as Record<string, unknown>;
  return {
    route: parsed.route,
    constraints: {
      sensitivity,
      max_cost_per_task_p90: constraints.max_cost_per_task_p90 == null ? undefined : Number(constraints.max_cost_per_task_p90),
      latency_p95_ms: constraints.latency_p95_ms == null ? undefined : Number(constraints.latency_p95_ms),
    },
    candidates: candidates.map((candidate) => ({
      model: String(candidate.model),
      lane: String(candidate.lane || "cheap") as RouteSpec["candidates"][number]["lane"],
      role: candidate.role ? (String(candidate.role) as "primary" | "fallback") : undefined,
      when: candidate.when ? String(candidate.when) : undefined,
    })),
    cache: { provider_sticky: cache.provider_sticky !== false, prefix_ttl: cache.prefix_ttl ? String(cache.prefix_ttl) : "1h" },
    predict: { show_monthly_cost_at_volume: Array.isArray(predict.show_monthly_cost_at_volume) ? predict.show_monthly_cost_at_volume.map(Number) : [5000, 20000, 100000] },
    assumptions: {
      input_tokens: numOr(assumptions.input_tokens, 6000),
      prefix_tokens: numOr(assumptions.prefix_tokens, 4000),
      output_tokens: numOr(assumptions.output_tokens, 500),
      input_tokens_p90: numOr(assumptions.input_tokens_p90, numOr(assumptions.input_tokens, 6000)),
      prefix_tokens_p90: numOr(assumptions.prefix_tokens_p90, numOr(assumptions.prefix_tokens, 4000)),
      output_tokens_p90: numOr(assumptions.output_tokens_p90, numOr(assumptions.output_tokens, 500)),
      calls: numOr(assumptions.calls, 1),
      cache_hit_rate: numOr(assumptions.cache_hit_rate, 0.85),
      escalation_rate: numOr(assumptions.escalation_rate, 0.1),
      escalation_rate_p90: numOr(assumptions.escalation_rate_p90, 0.25),
      batch: Boolean(assumptions.batch),
      baseline_input_tokens: assumptions.baseline_input_tokens == null ? undefined : numOr(assumptions.baseline_input_tokens, 0),
      baseline_output_tokens: assumptions.baseline_output_tokens == null ? undefined : numOr(assumptions.baseline_output_tokens, 0),
    },
  };
}

function numOr(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export async function saveRoute(id: string, yaml: string) {
  const spec = parseRouteYaml(yaml);
  const { db, uid } = await scope();
  await db.run(
    `INSERT INTO routes (id, user_id, name, yaml, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, yaml = excluded.yaml
     WHERE routes.user_id = excluded.user_id`,
    [id, uid, spec.route, yaml, new Date().toISOString()],
  );
  return spec;
}

export async function routePreview(spec: RouteSpec) {
  return previewRoute(spec, await priceBook());
}

export async function bookmarks(): Promise<Set<string>> {
  const { db, uid } = await scope();
  const rows = await db.all<{ ref: string }>("SELECT ref FROM bookmarks WHERE user_id = ?", [uid]);
  return new Set(rows.map((row) => row.ref));
}

export async function toggleBookmark(ref: string) {
  const { db, uid } = await scope();
  const existing = await db.get("SELECT ref FROM bookmarks WHERE user_id = ? AND ref = ?", [uid, ref]);
  if (existing) await db.run("DELETE FROM bookmarks WHERE user_id = ? AND ref = ?", [uid, ref]);
  else await db.run("INSERT INTO bookmarks (user_id, ref, created_at) VALUES (?, ?, ?)", [uid, ref, new Date().toISOString()]);
}

/** Export every model step of a plan as its own route. Names are prefixed with the plan and kept unique. */
export async function adoptPlanRoute(planId: string): Promise<number> {
  const stored = await getPlan(planId);
  if (!stored || !stored.plan.routes.length) return 0;
  const { db, uid } = await scope();
  const ownIds = stored.plan.routes.map((_, index) => `route_${planId}_${index + 1}`);
  const existing = await db.all<{ id: string; name: string }>("SELECT id, name FROM routes WHERE user_id = ?", [uid]);
  const taken = new Set(existing.filter((row) => !ownIds.includes(String(row.id)) && String(row.id) !== `route_${planId}`).map((row) => String(row.name)));
  const names = uniqueRouteNames(stored.plan.title, stored.plan.routes.map((route) => route.route), taken);
  // Replace the single-route export older versions wrote for this plan.
  await db.run("DELETE FROM routes WHERE user_id = ? AND id = ?", [uid, `route_${planId}`]);
  for (const [index, route] of stored.plan.routes.entries()) {
    await saveRoute(ownIds[index], routeToYaml({ ...route, route: names[index] }));
  }
  return stored.plan.routes.length;
}

/** Creates a workflow budget from a plan. The estimate (full monthly figure and split) is kept alongside it. */
export async function budgetFromPlan(planId: string, estimate: PlanBudgetEstimate, typedAmount: number | null): Promise<string | null> {
  const stored = await getPlan(planId);
  if (!stored) return null;
  const amount = typedAmount != null && typedAmount > 0 ? typedAmount : estimate.recommended;
  const id = `bud_${crypto.randomUUID().slice(0, 8)}`;
  await saveBudget({
    id,
    name: stored.plan.title,
    scope: "workflow",
    scopeId: stored.plan.workflowId,
    amount,
    webhookUrl: "",
    email: "",
    degrade: { enabled: true, at50: "lower_reasoning", at80: "lower_tier", at100: "batch" },
  });
  const { db, uid } = await scope();
  await upsertSetting(db, uid, `budget_estimate:${id}`, JSON.stringify(estimate));
  return id;
}

export async function dailySpend(days = 14): Promise<number[]> {
  const book = await priceBook();
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  const { db, uid } = await scope();
  const rows = await db.all<Row>(
    `SELECT substr(timestamp, 1, 10) AS day, model,
            SUM(input_tokens) AS input_tokens, SUM(cached_tokens) AS cached_tokens,
            SUM(cache_write_tokens) AS cache_write_tokens, SUM(output_tokens) AS output_tokens
     FROM calls WHERE user_id = ? AND timestamp >= ? GROUP BY day, model`,
    [uid, start.toISOString()],
  );
  const totals = new Map<string, number>();
  for (const row of rows) {
    const day = String(row.day);
    totals.set(day, (totals.get(day) ?? 0) + costOf(row as never, book));
  }
  const series: number[] = [];
  for (let i = 0; i < days; i += 1) {
    const day = new Date(start);
    day.setUTCDate(start.getUTCDate() + i);
    series.push(totals.get(day.toISOString().slice(0, 10)) ?? 0);
  }
  return series;
}

/** A push token belongs to whoever is signed in on that device now. */
export async function saveDevice(token: string, platform: string) {
  const { db, uid } = await scope();
  await db.run(
    `INSERT INTO devices (token, user_id, platform, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(token) DO UPDATE SET platform = excluded.platform, user_id = excluded.user_id`,
    [token, uid, platform, new Date().toISOString()],
  );
}

export async function listDevices(): Promise<{ token: string; platform: string }[]> {
  const { db, uid } = await scope();
  const rows = await db.all<Row>("SELECT token, platform FROM devices WHERE user_id = ?", [uid]);
  return rows.map((row) => ({ token: String(row.token), platform: String(row.platform) }));
}

export async function homeStats() {
  const plans = await listPlans();
  const budgets = await listBudgets();
  const savings = plans.reduce((sum, item) => sum + Math.max(0, item.plan.tokenPlan.baselineMonthly - item.plan.tokenPlan.monthlyP50), 0);
  const atRisk = budgets.filter((budget) => budget.ratio >= 0.8 || budget.projected > budget.amount * 1.1).length;
  return {
    spend: await monthSpend(),
    savings,
    workflows: (await workflows()).length,
    atRisk,
    plans,
    findings: (await findings()).slice(0, 4),
    series: await dailySpend(14),
  };
}

export async function alertCount(): Promise<number> {
  const { db, uid } = await scope();
  const row = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM alerts WHERE user_id = ? AND level >= 80", [uid]);
  return Number(row?.n ?? 0);
}

function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Issue (or replace) the signed-in user's ingest key. Only the SHA-256 hash is stored; the key is shown once. */
export async function rotateIngestKey(): Promise<string> {
  const { db, uid } = await scope();
  const key = `al_live_${randomBytes(24).toString("base64url")}`;
  await db.run(
    `INSERT INTO ingest_keys (user_id, key_hash, key_hint, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET key_hash = excluded.key_hash, key_hint = excluded.key_hint, created_at = excluded.created_at`,
    [uid, hashKey(key), `${key.slice(0, 12)}…${key.slice(-4)}`, new Date().toISOString()],
  );
  return key;
}

export async function ingestKeyInfo(): Promise<{ hint: string; createdAt: string } | null> {
  const { db, uid } = await scope();
  const row = await db.get<Row>("SELECT key_hint, created_at FROM ingest_keys WHERE user_id = ?", [uid]);
  return row ? { hint: String(row.key_hint), createdAt: String(row.created_at) } : null;
}

export async function revokeIngestKey() {
  const { db, uid } = await scope();
  await db.run("DELETE FROM ingest_keys WHERE user_id = ?", [uid]);
}

/** Resolve the owner of an ingest key. Used by POST /api/ingest when there is no session cookie. */
export async function userIdForIngestKey(key: string): Promise<string | null> {
  if (!key.startsWith("al_")) return null;
  const db = await database();
  const row = await db.get<Row>("SELECT user_id FROM ingest_keys WHERE key_hash = ?", [hashKey(key)]);
  return row ? String(row.user_id) : null;
}

const USER_TABLES = ["calls", "plans", "budgets", "alerts", "deliveries", "routes", "bookmarks", "devices", "models", "settings", "ingest_keys"];

/**
 * Delete the signed-in user's account and every row they own, in one transaction. On Supabase the auth user
 * is then removed by a private SECURITY DEFINER function (an AFTER DELETE trigger on auth.users also clears
 * any rows, so deleting a user from the Supabase dashboard cleans up the same way).
 */
export async function deleteCurrentAccount(): Promise<void> {
  const uid = await requireUserId();
  const db = await database();
  const { databaseUrl } = await import("./sql");
  await db.tx(async (tx) => {
    for (const table of USER_TABLES) await tx.run(`DELETE FROM ${table} WHERE user_id = ?`, [uid]);
    if (databaseUrl() && uid !== LOCAL_DEV_USER_ID) await tx.get("SELECT agentledger_private.delete_user(?) AS ok", [uid]);
  });
  readyUsers.delete(uid);
}
