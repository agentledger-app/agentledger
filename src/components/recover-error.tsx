"use client";

import { useEffect, useState } from "react";

/**
 * Errors that mean "this page is from an older deployment" or "a script failed to download":
 * a reload fixes them. Server action ids and JS chunk names change with every deployment.
 */
const STALE = /server action|was not found on the server|failed-to-find-server-action|chunkloaderror|loading chunk|dynamically imported module|importing a module script failed/i;
const KEY = "agentledger-auto-reload";

export function isStaleDeploymentError(error: Error & { digest?: string }): boolean {
  return error?.name === "UnrecognizedActionError" || error?.name === "ChunkLoadError" || STALE.test(String(error?.message ?? ""));
}

function reloadAllowed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Date.now() - Number(sessionStorage.getItem(KEY) || 0) > 30_000;
  } catch {
    return true;
  }
}

/** Reload once (at most every 30 s, so a real bug can't cause a reload loop). Returns true if reloading. */
export function useAutoRecover(error: Error & { digest?: string }): boolean {
  const [reloading] = useState(() => isStaleDeploymentError(error) && reloadAllowed());
  useEffect(() => {
    console.error(error);
    if (!reloading) return;
    try {
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      /* private mode */
    }
    window.location.reload();
  }, [error, reloading]);
  return reloading;
}

export function ErrorPanel({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const reloading = useAutoRecover(error);
  return (
    <div style={{ minHeight: "60vh", display: "grid", placeItems: "center", padding: 24, fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif" }}>
      <div style={{ maxWidth: 420, textAlign: "center", color: "#0f172a" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo-mark.svg" alt="" width={40} height={40} style={{ margin: "0 auto 12px" }} />
        <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>{reloading ? "Updating AgentLedger…" : "Something went wrong"}</h1>
        <p style={{ color: "#64748b", margin: "0 0 16px", lineHeight: 1.5 }}>
          {reloading
            ? "A newer version is live. Reloading the page."
            : "Check your connection and try again. If it keeps happening, sign in again."}
        </p>
        {reloading ? null : (
          <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
            <button type="button" onClick={() => window.location.reload()} style={btn}>Reload</button>
            <button type="button" onClick={() => reset()} style={{ ...btn, background: "#e2e8f0", color: "#0f172a" }}>Try again</button>
            <a href="/signin" style={{ ...btn, background: "#e2e8f0", color: "#0f172a", textDecoration: "none" }}>Sign in</a>
          </div>
        )}
      </div>
    </div>
  );
}

const btn: React.CSSProperties = {
  display: "inline-flex",
  height: 36,
  alignItems: "center",
  padding: "0 14px",
  borderRadius: 8,
  background: "#1e5bd8",
  color: "#fff",
  border: 0,
  fontWeight: 600,
  cursor: "pointer",
};
