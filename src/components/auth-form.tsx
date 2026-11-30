"use client";

import { useState } from "react";

/**
 * Plain HTML forms that post to /api/auth/signin and /api/auth/signup. They work without JavaScript and
 * keep working when a new deployment goes live while the page is open (server action ids do not).
 */
export function AuthForm({
  next,
  initialMode,
  enabled,
  error,
  email,
}: {
  next: string;
  initialMode: "signin" | "signup";
  enabled: boolean;
  error?: string;
  email?: string;
}) {
  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  const [submitting, setSubmitting] = useState(false);
  const shownError = mode === initialMode ? error : undefined;
  const onSubmit = () => setSubmitting(true);

  return (
    <div className="al-auth">
      <div className="al-auth-tabs" role="tablist" aria-label="Account">
        <button type="button" role="tab" aria-selected={mode === "signin"} className={mode === "signin" ? "on" : undefined} onClick={() => setMode("signin")}>
          Sign in
        </button>
        <button type="button" role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "on" : undefined} onClick={() => setMode("signup")}>
          Create account
        </button>
      </div>
      {mode === "signin" ? (
        <form method="post" action="/api/auth/signin" className="al-form" key="signin" onSubmit={onSubmit}>
          <input type="hidden" name="next" value={next} />
          <label>
            Email
            <input name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={email ?? ""} />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {shownError ? <p className="al-error" role="alert">{shownError}</p> : null}
          <button className="al-btn" type="submit" disabled={submitting || !enabled}>{submitting ? "Signing in…" : "Sign in"}</button>
          <p className="al-note">Forgot your password? Password reset by email is not available yet. Contact AgentLedger support from the store listing and we will help you get back in.</p>
        </form>
      ) : (
        <form method="post" action="/api/auth/signup" className="al-form" key="signup" onSubmit={onSubmit}>
          <label>
            Email
            <input name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={email ?? ""} />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />
          </label>
          <label>
            Confirm password
            <input name="confirm" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />
          </label>
          <label className="al-hp" aria-hidden="true">
            Company
            <input name="company" tabIndex={-1} autoComplete="off" />
          </label>
          {shownError ? <p className="al-error" role="alert">{shownError}</p> : null}
          <button className="al-btn" type="submit" disabled={submitting || !enabled}>{submitting ? "Creating account…" : "Create account"}</button>
          <p className="al-note">At least 8 characters. Your plans, budgets, prices, ledger, and routes are private to your account.</p>
        </form>
      )}
    </div>
  );
}
