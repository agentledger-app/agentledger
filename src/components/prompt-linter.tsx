"use client";

import { useState } from "react";
import { lintPromptText } from "@/lib/linter";

type Result = ReturnType<typeof lintPromptText>;

/** Lints a pasted prompt in the browser. The prompt is never sent to the server or put in the URL. */
export function PromptLinter() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  return (
    <form
      className="al-form"
      onSubmit={(event) => {
        event.preventDefault();
        setResult(lintPromptText(text));
      }}
    >
      <label>
        Paste a prompt
        <textarea name="prompt" value={text} onChange={(event) => { setText(event.target.value); setResult(null); }} placeholder="System prompt, tool schemas, then the user turn..." />
      </label>
      <button className="al-btn" type="submit" disabled={!text.trim()}>Lint</button>
      <p className="al-note">Checked in your browser. The prompt is not uploaded or saved.</p>
      {result && result.length === 0 ? (
        <p data-testid="lint-clean"><span className="al-tag">ok</span> <strong>No issues found.</strong> The prefix looks stable, and no large tool schemas or raw payloads were detected.</p>
      ) : null}
      {result?.map((item) => (
        <p key={item.title}><span className={`al-tag ${item.severity}`}>{item.severity}</span> <strong>{item.title}.</strong> {item.detail} {item.fix}</p>
      ))}
    </form>
  );
}
