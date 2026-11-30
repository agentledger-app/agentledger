import type { MediaUnit } from "./steptypes";

/**
 * Media credits are a separate meter from tokens. These are the default per-unit prices for the
 * provider each step type uses before any swap. Editable on the Prices page.
 */
export type MediaPrice = {
  unit: MediaUnit;
  label: string;
  unitLabel: string;
  price: number;
  provider: string;
  verified: boolean;
  source: { label: string; url: string; checked: string } | null;
};

export const MEDIA_PRICES_CHECKED = "2026-11-29";

export const DEFAULT_MEDIA_PRICES: Record<MediaUnit, MediaPrice> = {
  image: {
    unit: "image",
    label: "Image generation",
    unitLabel: "image",
    price: 0.02,
    provider: "Grok Imagine Image (grok-imagine-image, 1K)",
    verified: true,
    source: { label: "docs.x.ai pricing", url: "https://docs.x.ai/developers/pricing", checked: MEDIA_PRICES_CHECKED },
  },
  video_second: {
    unit: "video_second",
    label: "Image-to-video",
    unitLabel: "second of video",
    price: 0.14,
    provider: "Grok Imagine Video 1.5 (720p)",
    verified: true,
    source: { label: "docs.x.ai pricing", url: "https://docs.x.ai/developers/pricing", checked: MEDIA_PRICES_CHECKED },
  },
  tts_1k_chars: {
    unit: "tts_1k_chars",
    label: "Voice (TTS)",
    unitLabel: "1,000 characters",
    price: 0.08,
    provider: "ElevenLabs Eleven v4 API",
    verified: true,
    source: { label: "elevenlabs.io/pricing/api", url: "https://elevenlabs.io/pricing/api", checked: MEDIA_PRICES_CHECKED },
  },
  lipsync_second: {
    unit: "lipsync_second",
    label: "Lip sync",
    unitLabel: "second of video",
    price: 0,
    provider: "Done by the agent's own code (tokens, no media credits)",
    verified: false,
    source: null,
  },
};

export type MediaPriceBook = Record<MediaUnit, MediaPrice>;

export function mediaPriceBook(overrides: Partial<Record<MediaUnit, number>> | null | undefined): MediaPriceBook {
  const book = structuredClone(DEFAULT_MEDIA_PRICES);
  for (const [unit, price] of Object.entries(overrides ?? {})) {
    const key = unit as MediaUnit;
    if (book[key] && Number.isFinite(price) && (price as number) >= 0 && price !== book[key].price) {
      book[key] = { ...book[key], price: price as number, provider: `${book[key].provider} (edited)`, verified: false };
    }
  }
  return book;
}
