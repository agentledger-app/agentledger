export type NormalizedCall = {
  requestId: string;
  workflowId: string;
  workflowName: string;
  taskId: string;
  step: string;
  team: string;
  model: string;
  inputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  latencyMs: number | null;
  timestamp: string;
  meta: Record<string, unknown>;
};

export type IngestResult = {
  calls: NormalizedCall[];
  rejected: { index: number; error: string }[];
};

function num(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return 0;
}

function str(value: unknown): string {
  return value == null ? "" : String(value);
}

function stamp(value: unknown): string {
  if (typeof value === "number" && value > 1e15) return new Date(value / 1e6).toISOString();
  if (typeof value === "number" && value > 1e12) return new Date(value).toISOString();
  if (typeof value === "string" && value) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

function otelValue(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  if ("stringValue" in record) return record.stringValue;
  if ("intValue" in record) return num(record.intValue);
  if ("doubleValue" in record) return num(record.doubleValue);
  if ("boolValue" in record) return record.boolValue;
  return value;
}

function attributesOf(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (Array.isArray(raw)) {
    const out: Record<string, unknown> = {};
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const record = item as { key?: string; value?: unknown };
      if (record.key) out[record.key] = otelValue(record.value);
    }
    return out;
  }
  if (typeof raw === "object") return raw as Record<string, unknown>;
  return {};
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function parseIngestPayload(payload: unknown, sourceHint = "json"): IngestResult {
  const records = unwrap(payload);
  const calls: NormalizedCall[] = [];
  const rejected: { index: number; error: string }[] = [];
  records.forEach((record, index) => {
    try {
      calls.push(normalize(record, index, sourceHint));
    } catch (error) {
      rejected.push({ index, error: error instanceof Error ? error.message : "invalid record" });
    }
  });
  return { calls, rejected };
}

function unwrap(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const record = asRecord(payload);
  if (!record) return [payload];
  if (Array.isArray(record.calls)) return record.calls;
  if (Array.isArray(record.data)) return record.data;
  if (Array.isArray(record.resourceSpans)) {
    const spans: unknown[] = [];
    for (const resource of record.resourceSpans) {
      const scopes = (asRecord(resource)?.scopeSpans ?? asRecord(resource)?.instrumentationLibrarySpans) as unknown[] | undefined;
      for (const scope of scopes ?? []) {
        const inner = asRecord(scope)?.spans;
        if (Array.isArray(inner)) spans.push(...inner);
      }
    }
    return spans;
  }
  return [payload];
}

function normalize(raw: unknown, index: number, sourceHint: string): NormalizedCall {
  const record = asRecord(raw);
  if (!record) throw new Error("record is not an object");
  const attributes = attributesOf(record.attributes);
  const metadata = { ...attributes, ...asRecord(record.metadata), ...asRecord(record.request_tags) };
  const model = str(
    record.model ||
      record.model_group ||
      metadata["gen_ai.request.model"] ||
      metadata["gen_ai.response.model"] ||
      metadata.model,
  ).trim();
  const media = mediaFields(record, metadata);
  if (!model && !media) throw new Error("missing model");
  const input = num(
    record.input_tokens ?? record.prompt_tokens ?? metadata["gen_ai.usage.input_tokens"] ?? metadata["llm.usage.prompt_tokens"],
  );
  const output = num(
    record.output_tokens ?? record.completion_tokens ?? metadata["gen_ai.usage.output_tokens"] ?? metadata["llm.usage.completion_tokens"],
  );
  const cached = num(
    record.cached_tokens ??
      record.cache_read_input_tokens ??
      metadata["gen_ai.usage.cache_read_input_tokens"] ??
      metadata.cached_tokens,
  );
  const cacheWrite = num(record.cache_write_tokens ?? record.cache_creation_input_tokens ?? metadata.cache_write_tokens);
  if (input === 0 && output === 0 && cached === 0 && !media) throw new Error("missing token counts");
  const requestId = str(record.request_id || record.id || record.call_id || record.spanId || record.span_id || `${sourceHint}-${index}-${model || media?.unit}`) || `row-${index}`;
  const workflowId = str(record.workflow_id || metadata.workflow_id || record.workflow || "unassigned");
  const taskId = str(record.task_id || metadata.task_id || record.traceId || record.trace_id || requestId);
  return {
    requestId,
    workflowId,
    workflowName: str(record.workflow_name || metadata.workflow_name || workflowId),
    taskId,
    step: str(record.step || metadata.step || record.name || "call"),
    team: str(record.team || metadata.team || record.user || "unassigned"),
    model: model || `media:${media?.unit}`,
    inputTokens: input,
    cachedTokens: cached,
    cacheWriteTokens: cacheWrite,
    outputTokens: output,
    latencyMs: record.latency_ms == null && record.latencyMs == null ? null : num(record.latency_ms ?? record.latencyMs),
    timestamp: stamp(record.timestamp || record.startTime || record.start_time || record.startTimeUnixNano),
    meta: {
      prefixFields: record.prefix_fields ?? record.prefixFields ?? metadata.prefix_fields,
      toolSchemaTokens: num(record.tool_schema_tokens ?? record.toolSchemaTokens ?? metadata.tool_schema_tokens),
      toolResultTokens: num(record.tool_result_tokens ?? record.toolResultTokens ?? metadata.tool_result_tokens),
      toolResultRaw: Boolean(record.tool_result_raw ?? record.toolResultRaw ?? metadata.tool_result_raw),
      ...(media ? { media } : {}),
    },
  };
}

export function parseCsv(text: string): IngestResult {
  const rows = parseCsvRows(text.trim());
  if (rows.length < 2) return { calls: [], rejected: [{ index: 0, error: "CSV needs a header and one row" }] };
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const records = rows.slice(1).filter((row) => row.some((cell) => cell.trim())).map((row) => {
    const record: Record<string, string> = {};
    header.forEach((key, index) => {
      record[key] = row[index] ?? "";
    });
    return record;
  });
  return parseIngestPayload(records, "csv");
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") cell += char;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const MEDIA_UNITS = new Set(["image", "video_second", "tts_1k_chars", "lipsync_second", "api_usd"]);

/**
 * Optional media / paid-tool usage on a record: media_unit (image, video_second, tts_1k_chars,
 * lipsync_second, api_usd), media_units, and media_cost_usd when the provider reports a price.
 */
export function mediaFields(record: Record<string, unknown>, metadata: Record<string, unknown>): { unit: string; units: number; costUsd: number | null } | null {
  const unit = String(record.media_unit ?? metadata.media_unit ?? "").trim();
  if (!MEDIA_UNITS.has(unit)) return null;
  const units = Number(record.media_units ?? metadata.media_units ?? (unit === "api_usd" ? record.media_cost_usd ?? metadata.media_cost_usd : 0));
  const rawCost = record.media_cost_usd ?? metadata.media_cost_usd;
  const cost = rawCost == null || rawCost === "" ? null : Number(rawCost);
  if (!Number.isFinite(units) || units < 0) return null;
  return { unit, units, costUsd: cost != null && Number.isFinite(cost) && cost >= 0 ? cost : null };
}
