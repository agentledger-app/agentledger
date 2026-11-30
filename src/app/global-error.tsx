"use client";

import { ErrorPanel } from "@/components/recover-error";

/** Replaces Next.js's built-in "This page couldn't load" screen, including errors in the root layout. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#f8fafc" }}>
        <ErrorPanel error={error} reset={reset} />
      </body>
    </html>
  );
}
