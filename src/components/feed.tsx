"use client";

import { useState } from "react";
import { toggleBookmark } from "@/app/actions";
import { nativeShare } from "@/lib/native";

export function ShareButton({ text }: { text: string }) {
  const [label, setLabel] = useState("Share");
  return (
    <button
      type="button"
      className="al-share"
      onClick={async () => {
        const shared = await nativeShare("AgentLedger", text);
        if (shared) {
          setLabel("Shared");
          setTimeout(() => setLabel("Share"), 1600);
          return;
        }
        try {
          await navigator.clipboard.writeText(text);
          setLabel("Copied");
          setTimeout(() => setLabel("Share"), 1600);
        } catch {
          setLabel("Copy failed");
        }
      }}
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 16V4M8 8l4-4 4 4" />
        <path d="M5 14v5h14v-5" />
      </svg>
      {label}
    </button>
  );
}

export function BookmarkButton({ refId, saved }: { refId: string; saved: boolean }) {
  return (
    <form action={toggleBookmark}>
      <input type="hidden" name="ref" value={refId} />
      <button className={saved ? "al-bm on" : "al-bm"} aria-label={saved ? "Remove bookmark" : "Bookmark"} type="submit">
        <svg viewBox="0 0 24 24" fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8">
          <path d="M7 4h10a1 1 0 0 1 1 1v15l-6-3-6 3V5a1 1 0 0 1 1-1z" />
        </svg>
      </button>
    </form>
  );
}
