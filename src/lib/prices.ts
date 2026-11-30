import type { ModelPrice, PriceBook, Tier } from "./types";

/** Verified against provider pricing pages on this date. Editable in the app. */
export const PRICE_AS_OF = "2026-11-28";

export const DEFAULT_CACHE_WRITE_MULTIPLIER = 1.25;
export const DEFAULT_BATCH_DISCOUNT = 0.5;

/**
 * Seed price table. Every cost in the product looks up a row here.
 * Do not copy these numbers into calculation code.
 */
export const DEFAULT_MODELS: ModelPrice[] = [
  {
    id: "gemma-4-local",
    label: "Gemma 4 / Qwen (local)",
    provider: "local",
    litellmModel: "ollama/gemma4",
    tier: "local",
    inputPerMtok: 0,
    outputPerMtok: 0,
    cacheReadMultiplier: 1,
    notes: "Ollama or vLLM. PII redaction, embeddings, rerank, trivial classification. A rented GPU is usually more expensive than Haiku for bulk tokens.",
    priceAsOf: PRICE_AS_OF,
  },
  {
    id: "claude-haiku-5.5",
    label: "Claude Haiku 5.5",
    provider: "anthropic",
    litellmModel: "anthropic/claude-haiku-5.5",
    tier: "cheap",
    inputPerMtok: 0.1,
    outputPerMtok: 0.5,
    cacheReadMultiplier: 0.1,
    notes: "Cheap-tier default. Listed to a 100k prompt. Cache read 0.1×.",
    priceAsOf: PRICE_AS_OF,
  },
  {
    id: "gpt-6-luna",
    label: "gpt-6-luna",
    provider: "openai",
    litellmModel: "openai/gpt-6-luna",
    tier: "cheap",
    inputPerMtok: 0.1,
    outputPerMtok: 0.5,
    cacheReadMultiplier: 0.1,
    notes: "Cheap-tier fallback. Same posted rate as Haiku 5.5.",
    priceAsOf: PRICE_AS_OF,
  },
  {
    id: "gemini-3.1-flash-lite",
    label: "Gemini 3.1 Flash-Lite",
    provider: "google",
    litellmModel: "gemini/gemini-3.1-flash-lite",
    tier: "cheap",
    inputPerMtok: 0.25,
    outputPerMtok: 1.5,
    cacheReadMultiplier: 0.1,
    notes: "Cheap tier.",
    priceAsOf: PRICE_AS_OF,
  },
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite",
    provider: "google",
    litellmModel: "gemini/gemini-3.5-flash-lite",
    tier: "cheap",
    inputPerMtok: 0.3,
    outputPerMtok: 2.5,
    cacheReadMultiplier: 0.1,
    notes: "Cheap tier.",
    priceAsOf: PRICE_AS_OF,
  },
  {
    id: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    provider: "google",
    litellmModel: "gemini/gemini-3.8-flash",
    tier: "mid",
    inputPerMtok: 0.75,
    outputPerMtok: 3.75,
    cacheReadMultiplier: 0.1,
    notes: "2026 rate. Announced to double on 1 Jan 2027.",
    priceAsOf: PRICE_AS_OF,
  },
  {
    id: "claude-sonnet-5.5",
    label: "Claude Sonnet 5.5",
    provider: "anthropic",
    litellmModel: "anthropic/claude-sonnet-5.5",
    tier: "mid",
    inputPerMtok: 2,
    outputPerMtok: 10,
    cacheReadMultiplier: 0.05,
    notes: "Default mid tier. Cache read 0.05×.",
    priceAsOf: PRICE_AS_OF,
  },
  {
    id: "gpt-6.2-sol",
    label: "gpt-6.2-sol",
    provider: "openai",
    litellmModel: "openai/gpt-6.2-sol",
    tier: "mid",
    inputPerMtok: 2,
    outputPerMtok: 10,
    cacheReadMultiplier: 0.05,
    notes: "Mid-tier fallback. Cache read 0.05×.",
    priceAsOf: PRICE_AS_OF,
  },
  {
    id: "gemini-4-carbon",
    label: "Gemini 4 Carbon",
    provider: "google",
    litellmModel: "gemini/gemini-4-carbon",
    tier: "frontier",
    inputPerMtok: 2,
    outputPerMtok: 10,
    cacheReadMultiplier: 0.05,
    notes: "Frontier. Announced to double on 1 Dec 2026.",
    priceAsOf: PRICE_AS_OF,
  },
  {
    id: "gemini-4-neon",
    label: "Gemini 4 Neon",
    provider: "google",
    litellmModel: "gemini/gemini-4-neon",
    tier: "frontier",
    inputPerMtok: 3,
    outputPerMtok: 15,
    cacheReadMultiplier: 0.05,
    notes: "Frontier.",
    priceAsOf: PRICE_AS_OF,
  },
  {
    id: "claude-opus-5.5",
    label: "Claude Opus 5.5",
    provider: "anthropic",
    litellmModel: "anthropic/claude-opus-5.5",
    tier: "frontier",
    inputPerMtok: 4,
    outputPerMtok: 20,
    cacheReadMultiplier: 0.05,
    notes: "Allow-list for planning, hard synthesis, and final review. Cache read 0.05×.",
    priceAsOf: PRICE_AS_OF,
  },
  {
    id: "gpt-6.2-astra",
    label: "gpt-6.2-astra",
    provider: "openai",
    litellmModel: "openai/gpt-6.2-astra",
    tier: "frontier",
    inputPerMtok: 8,
    outputPerMtok: 40,
    cacheReadMultiplier: 0.05,
    notes: "Highest frontier rate in this table.",
    priceAsOf: PRICE_AS_OF,
  },
];

const PREFERRED: Record<Tier, string> = {
  local: "gemma-4-local",
  cheap: "claude-haiku-5.5",
  mid: "claude-sonnet-5.5",
  frontier: "claude-opus-5.5",
};

const FALLBACK: Partial<Record<Tier, string>> = {
  cheap: "gpt-6-luna",
  mid: "gpt-6.2-sol",
  frontier: "gemini-4-neon",
};

const ALIASES: Record<string, string> = {
  "claude-haiku-5-5": "claude-haiku-5.5",
  "haiku-5.5": "claude-haiku-5.5",
  haiku: "claude-haiku-5.5",
  "claude-sonnet-5-5": "claude-sonnet-5.5",
  "sonnet-5.5": "claude-sonnet-5.5",
  sonnet: "claude-sonnet-5.5",
  "claude-opus-5-5": "claude-opus-5.5",
  "opus-5.5": "claude-opus-5.5",
  opus: "claude-opus-5.5",
  luna: "gpt-6-luna",
  "flash-lite": "gemini-3.5-flash-lite",
};

export function defaultPriceBook(): PriceBook {
  return {
    asOf: PRICE_AS_OF,
    cacheWriteMultiplier: DEFAULT_CACHE_WRITE_MULTIPLIER,
    batchDiscount: DEFAULT_BATCH_DISCOUNT,
    models: DEFAULT_MODELS.map((model) => ({ ...model })),
  };
}

export function normalizeModelId(raw: string): string {
  let id = raw.trim().toLowerCase();
  id = id.replace(/^(anthropic|openai|azure|google|gemini|ollama)\//, "");
  return ALIASES[id] ?? id;
}

export function findModel(book: PriceBook, raw: string | null | undefined): ModelPrice | undefined {
  if (!raw) return undefined;
  const id = normalizeModelId(raw);
  const direct = raw.trim().toLowerCase();
  return book.models.find(
    (model) =>
      model.id === id ||
      model.id.toLowerCase() === direct ||
      model.litellmModel.toLowerCase() === direct,
  );
}

export function modelForTier(book: PriceBook, tier: Tier): ModelPrice | undefined {
  return findModel(book, PREFERRED[tier]) ?? book.models.find((model) => model.tier === tier);
}

export function fallbackForTier(book: PriceBook, tier: Tier): ModelPrice | undefined {
  const preferred = FALLBACK[tier];
  const found = preferred ? findModel(book, preferred) : undefined;
  if (found) return found;
  const primary = modelForTier(book, tier);
  return book.models.find((model) => model.tier === tier && model.id !== primary?.id);
}

export function withAnnouncedPrices(book: PriceBook): { book: PriceBook; notes: string[] } {
  const notes: string[] = [];
  const models = book.models.map((model) => {
    if (model.id === "gemini-4-carbon") {
      notes.push("Gemini 4 Carbon doubled (announced 1 Dec 2026).");
      return { ...model, inputPerMtok: model.inputPerMtok * 2, outputPerMtok: model.outputPerMtok * 2 };
    }
    if (model.id === "gemini-3.8-flash") {
      notes.push("Gemini 3.8 Flash doubled (announced 1 Jan 2027).");
      return { ...model, inputPerMtok: model.inputPerMtok * 2, outputPerMtok: model.outputPerMtok * 2 };
    }
    return model;
  });
  if (notes.length === 0) {
    notes.push("No announced price change applies to the models currently in the table.");
  }
  return { book: { ...book, models }, notes };
}
