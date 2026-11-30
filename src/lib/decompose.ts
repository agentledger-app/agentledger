import { matchStepRule } from "./steptypes";
import type { Category, Decomposition, DecomposedStep, StepKind } from "./types";

const CATEGORIES = new Set<Category>([
  "triage", "extraction", "monitoring", "rag", "drafting", "support", "research", "coding",
  "media_image", "media_video", "tts", "lipsync", "render", "qc", "fixloop",
  "integration", "approval", "other",
]);
const KINDS = new Set<StepKind>(["trigger", "agent", "code", "human", "approval", "handoff"]);

function step(partial: Partial<DecomposedStep> & Pick<DecomposedStep, "id" | "name" | "kind" | "category">): DecomposedStep {
  return {
    description: partial.description ?? partial.name,
    writesSideEffect: partial.writesSideEffect ?? false,
    needsDurableState: partial.needsDurableState ?? false,
    unknownPath: partial.unknownPath ?? false,
    loopIterations: partial.loopIterations ?? 1,
    toolCount: partial.toolCount ?? 0,
    saasHops: partial.saasHops ?? 0,
    ...partial,
  };
}

export function heuristicDecompose(description: string): Decomposition {
  const text = description.trim();
  const title = titleFrom(text);
  const bullets = text
    .split(/\n+|;\s+|\s+then\s+/i)
    .map((part) => part.replace(/^\s*(\d+[.)]|[-*])\s*/, "").trim())
    .filter((part) => part.length > 8);
  if (bullets.length >= 3) {
    return {
      title,
      summary: bullets[0].slice(0, 180),
      steps: bullets.slice(0, 8).map((clause, index) => clauseToStep(clause, index)),
    };
  }
  return templateFor(text, title);
}

function titleFrom(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const sentence = clean.split(/[.!?]/)[0] ?? clean;
  const words = sentence.split(" ").slice(0, 8).join(" ");
  return words.length > 64 ? words.slice(0, 64) : words || "New activity";
}

function clauseToStep(clause: string, index: number): DecomposedStep {
  const text = clause.toLowerCase();
  const id = `s${index + 1}`;
  if (/approv|sign off|human review|controller/.test(text)) {
    return step({ id, name: clause.slice(0, 72), kind: "approval", category: "approval", description: clause });
  }
  if (/hand\s?off|escalate to (a )?human/.test(text)) {
    return step({ id, name: clause.slice(0, 72), kind: "handoff", category: "support", description: clause });
  }
  if (/when |every |schedule|webhook|arrives|trigger|inbox|each morning/.test(text) && index === 0) {
    return step({ id, name: clause.slice(0, 72), kind: "trigger", category: "integration", description: clause, saasHops: 1 });
  }
  const media = matchStepRule(text);
  if (media) {
    return step({
      id,
      name: clause.slice(0, 72),
      kind: "agent",
      category: media.category,
      description: clause,
      loopIterations: media.loopIterations,
      toolCount: media.toolCount,
      unknownPath: media.unknownPath,
    });
  }
  if (/classif|triage|intent|route the/.test(text)) {
    return step({ id, name: clause.slice(0, 72), kind: "agent", category: "triage", description: clause, unknownPath: false, loopIterations: 1 });
  }
  if (/extract|parse|pull the fields|obligations/.test(text)) {
    return step({ id, name: clause.slice(0, 72), kind: "agent", category: "extraction", description: clause, loopIterations: 1, toolCount: 2 });
  }
  if (/research|investigat/.test(text)) {
    return step({ id, name: clause.slice(0, 72), kind: "agent", category: "research", description: clause, unknownPath: true, loopIterations: 8, needsDurableState: true, toolCount: 4 });
  }
  if (/draft|summar|write a|memo|brief|script|screenplay|dialogue|story/.test(text)) {
    return step({ id, name: clause.slice(0, 72), kind: "agent", category: "drafting", description: clause, loopIterations: 2 });
  }
  if (/answer|faq|knowledge base|citation/.test(text)) {
    return step({ id, name: clause.slice(0, 72), kind: "agent", category: "rag", description: clause, loopIterations: 2, toolCount: 3 });
  }
  if (/post|write back|send|pay|publish|update the|sync|netsuite|slack|erp/.test(text)) {
    return step({ id, name: clause.slice(0, 72), kind: "code", category: "integration", description: clause, writesSideEffect: /send|pay|publish|post/.test(text), saasHops: 1 });
  }
  if (/fetch|look up|match|query|validate|check the/.test(text)) {
    return step({ id, name: clause.slice(0, 72), kind: "code", category: "integration", description: clause, saasHops: 1 });
  }
  return step({ id, name: clause.slice(0, 72), kind: "agent", category: "other", description: clause, loopIterations: 1 });
}

function templateFor(text: string, title: string): Decomposition {
  const lower = text.toLowerCase();
  if (/invoice|payable|accounts payable|\bap\b/.test(lower)) {
    return {
      title: title || "Invoice triage",
      summary: "Receive supplier invoices, extract fields, match the purchase order, and stop for approval before posting.",
      steps: [
        step({ id: "t", name: "Invoice arrives by email", kind: "trigger", category: "integration", saasHops: 1 }),
        step({ id: "e", name: "Extract invoice fields", kind: "agent", category: "extraction", loopIterations: 1, toolCount: 1 }),
        step({ id: "m", name: "Match the purchase order", kind: "code", category: "integration", saasHops: 1 }),
        step({ id: "d", name: "Draft the exception note", kind: "agent", category: "drafting", loopIterations: 1 }),
        step({ id: "a", name: "Controller approves payment exceptions", kind: "approval", category: "approval" }),
        step({ id: "p", name: "Post the bill to the ledger", kind: "code", category: "integration", writesSideEffect: true, saasHops: 1 }),
      ],
    };
  }
  if (/policy|obligation|regulat|compliance/.test(lower)) {
    return {
      title: title || "Policy obligation extraction",
      summary: "Watch the corpus, extract obligations into a schema, and escalate only the clauses that fail validation.",
      steps: [
        step({ id: "t", name: "Nightly corpus watch", kind: "trigger", category: "integration" }),
        step({ id: "f", name: "Fetch changed documents", kind: "code", category: "integration", saasHops: 1 }),
        step({ id: "e", name: "Extract obligations to schema", kind: "agent", category: "extraction", loopIterations: 1, toolCount: 2 }),
        step({ id: "v", name: "Validate citations and schema", kind: "code", category: "integration" }),
        step({ id: "a", name: "Counsel reviews low-confidence rows", kind: "approval", category: "approval" }),
        step({ id: "w", name: "Write the obligation register", kind: "code", category: "integration", writesSideEffect: true, saasHops: 1 }),
      ],
    };
  }
  if (/support|ticket|customer/.test(lower)) {
    return {
      title: title || "Support deflection",
      summary: "Classify the ticket, answer with citations, and hand off when confidence is low.",
      steps: [
        step({ id: "t", name: "Ticket created", kind: "trigger", category: "integration", saasHops: 1 }),
        step({ id: "c", name: "Classify intent", kind: "agent", category: "triage", loopIterations: 1 }),
        step({ id: "r", name: "Answer with citations", kind: "agent", category: "rag", loopIterations: 2, toolCount: 4, unknownPath: true }),
        step({ id: "s", name: "Shape tool results", kind: "code", category: "integration" }),
        step({ id: "h", name: "Hand off to a person", kind: "handoff", category: "support" }),
      ],
    };
  }
  return {
    title,
    summary: text.slice(0, 180),
    steps: [
      step({ id: "t", name: "Work item arrives", kind: "trigger", category: "integration", saasHops: 1 }),
      step({ id: "c", name: "Classify the item", kind: "agent", category: "triage", loopIterations: 1, description: text.slice(0, 160) }),
      step({ id: "d", name: "Do the skilled step", kind: "agent", category: /draft|write|summar/.test(lower) ? "drafting" : "extraction", loopIterations: 1 }),
      step({ id: "v", name: "Validate the output", kind: "code", category: "integration" }),
      step({ id: "a", name: "Approve anything that leaves the building", kind: "approval", category: "approval" }),
      step({ id: "w", name: "Write the result back", kind: "code", category: "integration", writesSideEffect: true, saasHops: 1 }),
    ],
  };
}

export async function decomposeActivity(description: string): Promise<{ decomposition: Decomposition; source: "llm" | "heuristic"; note: string }> {
  const key = process.env.LLM_API_KEY;
  if (!key) {
    return {
      decomposition: heuristicDecompose(description),
      source: "heuristic",
      note: "No LLM_API_KEY is set. A heuristic split the description into steps. Costs, tiers, and platforms still come from the price table and the report's rules.",
    };
  }
  try {
    const decomposition = await callModel(description, key);
    return {
      decomposition,
      source: "llm",
      note: `Steps came from ${process.env.LLM_MODEL || "the configured model"} at ${process.env.LLM_BASE_URL || "the default endpoint"}. Costs, routing, and platform choices were computed locally from the price table.`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "model call failed";
    return {
      decomposition: heuristicDecompose(description),
      source: "heuristic",
      note: `The model call failed (${message}). Fell back to the heuristic decomposer. Costs are still deterministic.`,
    };
  }
}

async function callModel(description: string, key: string): Promise<Decomposition> {
  const provider = (process.env.LLM_PROVIDER || "openai").toLowerCase();
  const model = process.env.LLM_MODEL || (provider === "anthropic" ? "claude-haiku-5.5" : "gpt-4o-mini");
  const system = `You decompose a business process into an ordered workflow for an AI control plane.
Return JSON only: {"title": string, "summary": string, "steps": Step[]}.
Step fields: id, name, kind (trigger|agent|code|human|approval|handoff), description, category (triage|extraction|monitoring|rag|drafting|support|research|coding|media_image|media_video|tts|lipsync|render|qc|fixloop|integration|approval|other), writesSideEffect, needsDurableState, unknownPath, loopIterations, toolCount, saasHops.
Use kind "agent" only when a model must judge something. Use "code" for lookups, validation, and writes. Use "approval" before any send, pay, delete, or publish. Media work has its own categories: media_image (image generation), media_video (image-to-video or text-to-video), tts (voice), lipsync, render (encode, mux, ffmpeg), qc (quality review of outputs), fixloop (fix or retake rounds after QC). Lip sync and fix rounds are coding loops: set loopIterations to the expected agent turns. Keep 4 to 8 steps. Do not invent dollar costs.`;
  const user = `Activity:\n${description}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const text = provider === "anthropic" ? await anthropic(model, key, system, user, controller.signal) : await openai(model, key, system, user, controller.signal);
    return coerce(text, description);
  } finally {
    clearTimeout(timer);
  }
}

async function openai(model: string, key: string, system: string, user: string, signal: AbortSignal): Promise<string> {
  const base = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    signal,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!response.ok) throw new Error(`LLM HTTP ${response.status}`);
  const payload = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("empty completion");
  return content;
}

async function anthropic(model: string, key: string, system: string, user: string, signal: AbortSignal): Promise<string> {
  const base = (process.env.LLM_BASE_URL || "https://api.anthropic.com").replace(/\/$/, "");
  const response = await fetch(`${base}/v1/messages`, {
    method: "POST",
    signal,
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, max_tokens: 4000, temperature: 0, system, messages: [{ role: "user", content: user }] }),
  });
  if (!response.ok) throw new Error(`LLM HTTP ${response.status}`);
  const payload = (await response.json()) as { content?: { text?: string }[] };
  const content = payload.content?.map((block) => block.text || "").join("\n");
  if (!content) throw new Error("empty completion");
  return content;
}

function coerce(raw: string, description: string): Decomposition {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("model did not return JSON");
  const parsed = JSON.parse(raw.slice(start, end + 1)) as { title?: string; summary?: string; steps?: unknown[] };
  const steps = (parsed.steps ?? []).map((item, index) => normalizeStep(item, index)).filter((item): item is DecomposedStep => item != null);
  if (steps.length < 2) throw new Error("model returned too few steps");
  return {
    title: String(parsed.title || titleFrom(description)),
    summary: String(parsed.summary || description.slice(0, 180)),
    steps,
  };
}

function normalizeStep(value: unknown, index: number): DecomposedStep | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const kind = String(record.kind || "code") as StepKind;
  const category = String(record.category || "other") as Category;
  if (!KINDS.has(kind) || !CATEGORIES.has(category)) return null;
  const name = String(record.name || `Step ${index + 1}`).slice(0, 80);
  // Keyword rules catch lip sync, QC, fix rounds and media steps the model filed under a generic category.
  const media = ["other", "research", "integration", "monitoring", "coding", "drafting"].includes(category)
    ? matchStepRule(`${name}. ${String(record.description || "")}`)
    : null;
  const finalCategory = media ? media.category : category;
  const finalKind: StepKind = media && kind === "code" && (media.category === "lipsync" || media.category === "fixloop") ? "agent" : kind;
  return step({
    id: String(record.id || `s${index + 1}`).slice(0, 40),
    name,
    kind: finalKind,
    category: finalCategory,
    description: String(record.description || name),
    writesSideEffect: Boolean(record.writesSideEffect),
    needsDurableState: Boolean(record.needsDurableState),
    unknownPath: Boolean(record.unknownPath),
    loopIterations: numberish(record.loopIterations, 1),
    toolCount: numberish(record.toolCount, 0),
    saasHops: numberish(record.saasHops, 0),
  });
}

function numberish(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}
