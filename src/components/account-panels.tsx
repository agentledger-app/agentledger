"use client";

import { useActionState } from "react";
import { deleteAccountAction, rotateIngestKeyAction, type DeleteState, type KeyState } from "@/app/auth-actions";
import { clearLocalCache } from "@/lib/native";

export function IngestKeyPanel({ hint, createdAt, origin }: { hint: string | null; createdAt: string | null; origin: string }) {
  const [state, rotate, pending] = useActionState<KeyState>(rotateIngestKeyAction, {});
  return (
    <div className="al-form">
      {state.key ? (
        <>
          <p className="al-note">Copy this key now. It is shown once; only a hash is stored.</p>
          <pre className="al-pre" aria-label="New ingest key">{state.key}</pre>
          <pre className="al-pre">{`curl -X POST ${origin}/api/ingest \\
  -H 'Authorization: Bearer ${state.key}' \\
  -H 'content-type: application/json' \\
  -d '{"workflow_id":"wf_demo","task_id":"t1","step":"extract","model":"claude-haiku-5.5","input_tokens":8000,"cached_tokens":6000,"output_tokens":400}'`}</pre>
        </>
      ) : hint ? (
        <p className="al-note">Active key {hint}{createdAt ? `, created ${createdAt.slice(0, 10)}` : ""}.</p>
      ) : (
        <p className="al-note">No ingest key yet. Scripts, LiteLLM, and OpenTelemetry exporters need one to send calls to your ledger.</p>
      )}
      <form action={rotate}>
        <button className="al-btn ghost" type="submit" disabled={pending}>{hint || state.key ? "Replace key" : "Create ingest key"}</button>
      </form>
    </div>
  );
}

export function DeleteAccountPanel({ protectedAccount }: { protectedAccount: boolean }) {
  const [state, action, pending] = useActionState<DeleteState, FormData>(deleteAccountAction, {});
  if (protectedAccount) {
    return <p className="al-note">This is the shared demo account, so it cannot be deleted. Create your own account to try account deletion.</p>;
  }
  return (
    <form action={action} className="al-form" onSubmit={() => { clearLocalCache().catch(() => undefined); }}>
      <p className="al-note">Deletes your sign-in and every plan, budget, alert, price, route, call record, device token, and ingest key in your account. This cannot be undone.</p>
      <label>
        Type DELETE to confirm
        <input name="confirm" autoComplete="off" required />
      </label>
      {state.error ? <p className="al-error" role="alert">{state.error}</p> : null}
      <button className="al-btn danger" type="submit" disabled={pending}>{pending ? "Deleting…" : "Delete my account"}</button>
    </form>
  );
}

export function SignOutButton({ className = "al-btn ghost", label = "Sign out" }: { className?: string; label?: string }) {
  return (
    <button className={className} type="submit" onClick={() => { clearLocalCache().catch(() => undefined); }}>
      {label}
    </button>
  );
}
