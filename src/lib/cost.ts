import { findModel } from "./prices";
import type { ModelPrice, PriceBook, TokenBundle } from "./types";

/**
 * Uncached call. Matches the report's "no caching" column:
 * (input × input price + output × output price) / 1e6.
 */
export function uncachedCallCost(inputTokens: number, outputTokens: number, model: ModelPrice): number {
  const input = Math.max(0, inputTokens);
  const output = Math.max(0, outputTokens);
  return (input * model.inputPerMtok + output * model.outputPerMtok) / 1e6;
}

/**
 * Expected cost with a cache hit rate.
 * Prefix misses are charged at the write multiplier (1.25× in the report);
 * hits are charged at the model's cache-read multiplier.
 */
export function cachedCallCost(args: {
  inputTokens: number;
  prefixTokens: number;
  outputTokens: number;
  hitRate: number;
  model: ModelPrice;
  cacheWriteMultiplier: number;
}): number {
  const input = Math.max(0, args.inputTokens);
  const prefix = Math.min(Math.max(0, args.prefixTokens), input);
  const output = Math.max(0, args.outputTokens);
  const hit = Math.min(1, Math.max(0, args.hitRate));
  const pin = args.model.inputPerMtok;
  const read = args.model.cacheReadMultiplier;
  const write = args.cacheWriteMultiplier;
  const dollars =
    (input - prefix) * pin +
    prefix * (hit * pin * read + (1 - hit) * pin * write) +
    output * args.model.outputPerMtok;
  return dollars / 1e6;
}

/** Metered call from a spend log: cache reads and writes are already observed. */
export function meteredCallCost(args: {
  inputTokens: number;
  cachedReadTokens: number;
  cacheWriteTokens?: number;
  outputTokens: number;
  model: ModelPrice;
  cacheWriteMultiplier: number;
}): number {
  const input = Math.max(0, args.inputTokens);
  const write = Math.min(Math.max(0, args.cacheWriteTokens ?? 0), input);
  const read = Math.min(Math.max(0, args.cachedReadTokens), Math.max(0, input - write));
  const fresh = Math.max(0, input - read - write);
  const pin = args.model.inputPerMtok;
  const dollars =
    fresh * pin +
    read * pin * args.model.cacheReadMultiplier +
    write * pin * args.cacheWriteMultiplier +
    Math.max(0, args.outputTokens) * args.model.outputPerMtok;
  return dollars / 1e6;
}

export function costBundle(args: {
  bundle: TokenBundle;
  model: ModelPrice | undefined;
  book: PriceBook;
  hitRate: number;
  batch: boolean;
}): number {
  if (!args.model) return 0;
  const base =
    args.hitRate <= 0
      ? uncachedCallCost(args.bundle.input, args.bundle.output, args.model)
      : cachedCallCost({
          inputTokens: args.bundle.input,
          prefixTokens: args.bundle.prefix,
          outputTokens: args.bundle.output,
          hitRate: args.hitRate,
          model: args.model,
          cacheWriteMultiplier: args.book.cacheWriteMultiplier,
        });
  return args.batch ? base * args.book.batchDiscount : base;
}

export function mixCost(primary: number, escalate: number, rate: number): number {
  const share = Math.min(1, Math.max(0, rate));
  return (1 - share) * primary + share * escalate;
}

/**
 * The report's worked model: 10,000 tasks × 8 calls.
 * Returns null when the three models it names are missing from the price book.
 */
export function workedModel(book: PriceBook): {
  allSonnet: number;
  withCaching: number;
  withContext: number;
  withRouting: number;
  cheapShare: number;
} | null {
  const sonnet = findModel(book, "claude-sonnet-5.5");
  const haiku = findModel(book, "claude-haiku-5.5");
  const opus = findModel(book, "claude-opus-5.5");
  if (!sonnet || !haiku || !opus) return null;
  const calls = 10_000 * 8;
  const write = book.cacheWriteMultiplier;
  const allSonnet = uncachedCallCost(12_000, 800, sonnet) * calls;
  const withCaching =
    cachedCallCost({
      inputTokens: 12_000,
      prefixTokens: 8_000,
      outputTokens: 800,
      hitRate: 0.85,
      model: sonnet,
      cacheWriteMultiplier: write,
    }) * calls;
  const contextCall = {
    inputTokens: 6_000,
    prefixTokens: 5_000,
    outputTokens: 500,
    hitRate: 0.85,
    cacheWriteMultiplier: write,
  };
  const withContext = cachedCallCost({ ...contextCall, model: sonnet }) * calls;
  const haikuCall = cachedCallCost({ ...contextCall, model: haiku });
  const sonnetCall = cachedCallCost({ ...contextCall, model: sonnet });
  const opusCall = cachedCallCost({ ...contextCall, model: opus });
  const withRouting = (0.6 * haikuCall + 0.3 * sonnetCall + 0.1 * opusCall) * calls;
  return { allSonnet, withCaching, withContext, withRouting, cheapShare: 0.6 * haikuCall * calls };
}

/** Total input tokens across an agent loop: n·S + T·n(n−1)/2. */
export function loopInputTokens(stablePrefix: number, perTurnGrowth: number, turns: number): number {
  const n = Math.max(0, turns);
  const prefix = Math.max(0, stablePrefix);
  const growth = Math.max(0, perTurnGrowth);
  if (n <= 1) return prefix + (n === 1 ? growth : 0);
  return n * prefix + (growth * n * (n - 1)) / 2;
}
