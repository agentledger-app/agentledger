import { meteredCallCost } from "./cost";
import { findModel } from "./prices";
import type { PriceBook } from "./types";

export type LintGroup = {
  workflowId: string;
  workflowName: string;
  step: string;
  modelId: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  calls: number;
  prefixFields: string[];
  toolSchemaTokens: number;
  toolResultTokens: number;
  toolResultRaw: boolean;
};

export type Finding = {
  id: string;
  workflowId: string;
  workflowName: string;
  step: string;
  severity: "high" | "medium" | "low";
  kind: "prefix" | "cache_hit" | "tool_schema" | "raw_payload" | "output";
  title: string;
  detail: string;
  fix: string;
  savingsUsd: number;
};

const BREAKING = /timestamp|request_id|user_name|username|uuid|session|date\.now|\bnow\b|random/i;
/** Volatile values written in plain language: "Current time: …", "Request id: …", ISO timestamps, UUIDs. */
const VOLATILE_TEXT = /\b(current|today'?s) (time|date)\b|\b(request|session|trace|conversation|message) id\b|\buser ?name\s*:|\b\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
const TARGET_HIT = 0.75;

export function lintGroups(groups: LintGroup[], book: PriceBook): Finding[] {
  const findings: Finding[] = [];
  for (const group of groups) {
    const start = findings.length;
    const model = findModel(book, group.modelId);
    if (!model || group.inputTokens <= 0) continue;
    const hit = group.cachedTokens / group.inputTokens;
    const current = meteredCallCost({
      inputTokens: group.inputTokens,
      cachedReadTokens: group.cachedTokens,
      outputTokens: group.outputTokens,
      model,
      cacheWriteMultiplier: book.cacheWriteMultiplier,
    });
    const improvedRead = Math.min(group.inputTokens, Math.round(group.inputTokens * TARGET_HIT));
    const improved = meteredCallCost({
      inputTokens: group.inputTokens,
      cachedReadTokens: improvedRead,
      outputTokens: group.outputTokens,
      model,
      cacheWriteMultiplier: book.cacheWriteMultiplier,
    });
    const cacheSavings = Math.max(0, current - improved);
    const breaking = group.prefixFields.filter((field) => BREAKING.test(field));

    if (breaking.length && cacheSavings > 0) {
      findings.push({
        id: `${group.workflowId}:${group.step}:prefix`,
        workflowId: group.workflowId,
        workflowName: group.workflowName,
        step: group.step,
        severity: hit < 0.4 ? "high" : "medium",
        kind: "prefix",
        title: "Prefix-breaking fields in the cache prefix",
        detail: `${group.workflowName} · ${group.step} puts ${breaking.join(", ")} in the stable prefix. Cache hit rate is ${(hit * 100).toFixed(0)}%.`,
        fix: "Order the prompt static to dynamic. Keep system, tools, and reference material before the breakpoint. Drop timestamps, request ids, and user names from the prefix.",
        savingsUsd: cacheSavings,
      });
    } else if (hit < 0.6 && group.inputTokens > 1000 && cacheSavings > 0) {
      findings.push({
        id: `${group.workflowId}:${group.step}:hit`,
        workflowId: group.workflowId,
        workflowName: group.workflowName,
        step: group.step,
        severity: hit < 0.35 ? "high" : "medium",
        kind: "cache_hit",
        title: "Cache hit rate below the 60–80% agent target",
        detail: `${group.workflowName} · ${group.step} reads ${((hit || 0) * 100).toFixed(0)}% of input from cache across ${group.calls} calls.`,
        fix: "Serialise with sorted keys and a fixed tool order. Keep sticky routing to one provider per session so fallbacks do not reset the cache.",
        savingsUsd: cacheSavings,
      });
    }

    if (group.toolSchemaTokens > 2000) {
      const savings = (0.85 * group.toolSchemaTokens * group.calls * model.inputPerMtok) / 1e6;
      findings.push({
        id: `${group.workflowId}:${group.step}:tools`,
        workflowId: group.workflowId,
        workflowName: group.workflowName,
        step: group.step,
        severity: group.toolSchemaTokens > 6000 ? "high" : "medium",
        kind: "tool_schema",
        title: "Oversized tool schemas loaded on every call",
        detail: `${group.step} sends about ${group.toolSchemaTokens.toLocaleString("en-US")} tokens of tool definitions per call.`,
        fix: "Load tools on demand (tool search or a BM25 catalog). Anthropic's tool-search notes put the cut above 85% of tool-definition tokens.",
        savingsUsd: savings,
      });
    }

    if (group.toolResultRaw || group.toolResultTokens > 2000) {
      const savings = (0.7 * group.toolResultTokens * model.inputPerMtok) / 1e6;
      if (savings > 0 || group.toolResultRaw) {
        findings.push({
          id: `${group.workflowId}:${group.step}:raw`,
          workflowId: group.workflowId,
          workflowName: group.workflowName,
          step: group.step,
          severity: group.toolResultTokens > 8000 ? "high" : "medium",
          kind: "raw_payload",
          title: "Raw tool payloads are reaching the model",
          detail: `${group.step} forwarded ${group.toolResultTokens.toLocaleString("en-US")} tokens of tool output${group.toolResultRaw ? ", including unprojected API bodies" : ""}.`,
          fix: "Make tools sub-workflows that return compact JSON: project fields, cap rows, and paginate. A 50–95% cut of tool-output tokens is typical.",
          savingsUsd: savings,
        });
      }
    }

    const outputCost = (group.outputTokens * model.outputPerMtok) / 1e6;
    if (group.outputTokens > 1500 && current > 0 && outputCost / current > 0.35) {
      findings.push({
        id: `${group.workflowId}:${group.step}:output`,
        workflowId: group.workflowId,
        workflowName: group.workflowName,
        step: group.step,
        severity: "low",
        kind: "output",
        title: "Output tokens dominate the step",
        detail: `Output is ${((outputCost / current) * 100).toFixed(0)}% of this step's cost. Output is priced at 5× input on most models.`,
        fix: "Constrain the step with a JSON schema and enum fields. Drop prose fields. Lower reasoning effort on easy steps.",
        savingsUsd: outputCost * 0.4,
      });
    }
    capGroupSavings(findings.slice(start), current);
  }
  return findings.sort((a, b) => b.savingsUsd - a.savingsUsd);
}

/**
 * Findings on one step overlap: a cache fix and a tool-schema fix cut the same input tokens.
 * Combine them as successive cuts (1 − Π(1 − fᵢ)) so the total can never exceed the step's cost,
 * then share that total across the findings in proportion to their standalone estimates.
 */
export function capGroupSavings(group: Finding[], stepCost: number): void {
  if (!group.length) return;
  if (stepCost <= 0) {
    for (const finding of group) finding.savingsUsd = 0;
    return;
  }
  const raw = group.reduce((sum, finding) => sum + Math.max(0, finding.savingsUsd), 0);
  if (raw <= 0) return;
  let keep = 1;
  for (const finding of group) keep *= 1 - Math.min(0.95, Math.max(0, finding.savingsUsd) / stepCost);
  const combined = Math.min(raw, stepCost * (1 - keep));
  const scale = combined / raw;
  if (scale >= 1) return;
  for (const finding of group) {
    finding.savingsUsd = Math.max(0, finding.savingsUsd) * scale;
    if (!finding.detail.includes("overlap")) finding.detail += " Savings are overlap-adjusted with the other findings on this step.";
  }
}

export function lintPromptText(text: string): { title: string; detail: string; fix: string; severity: "high" | "medium" | "low" }[] {
  const findings = [];
  const head = text.slice(0, Math.ceil(text.length * 0.6));
  if (BREAKING.test(head) || VOLATILE_TEXT.test(head) || /\{\{\s*(now|user|timestamp|request_id)\s*\}\}/i.test(head)) {
    findings.push({
      severity: "high" as const,
      title: "The prefix looks unstable",
      detail: "The first part of this prompt includes a timestamp, request id, user name, or a now-token.",
      fix: "Move anything that changes per request below the cache breakpoint.",
    });
  }
  const toolish = (text.match(/"parameters"/g) ?? []).length;
  if (toolish >= 4 || text.length > 12000 && /"type"\s*:\s*"object"/.test(text)) {
    findings.push({
      severity: "medium" as const,
      title: "Tool definitions look large",
      detail: "Several JSON schemas are inlined. That is the usual oversized-tool pattern.",
      fix: "Expose a short catalog and load the schema for the one tool the step actually calls.",
    });
  }
  if ((text.match(/\{/g) ?? []).length > 40 && /"id":/.test(text) && text.length > 4000) {
    findings.push({
      severity: "medium" as const,
      title: "This looks like a raw payload",
      detail: "A large JSON body is sitting in the prompt instead of a projected field list.",
      fix: "Keep id, citation, and the few fields the step needs. Cap the list.",
    });
  }
  return findings;
}
