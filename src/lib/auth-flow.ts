import "server-only";

import { authEnabled, supabaseServer } from "@/lib/auth";
import { database, databaseUrl } from "@/lib/sql";
import { safeNext } from "@/lib/supabase/config";

export const AUTH_ERRORS = {
  not_configured_signin: "Sign-in is not configured on this server.",
  missing: "Enter your email and password.",
  bad_credentials: "That email and password do not match an account.",
  rate_limited: "Too many attempts. Wait a minute and try again.",
  signin_failed: "Could not sign in. Try again.",
  honeypot: "Could not create the account.",
  not_configured_signup: "Sign-up is not configured on this server.",
  invalid_email: "Enter a valid email address.",
  short_password: "Use a password of at least 8 characters.",
  long_password: "Use a password of at most 72 characters.",
  mismatch: "The two passwords do not match.",
  email_exists: "An account with this email already exists. Sign in instead.",
  weak_password: "Use a password of 8 to 72 characters.",
  signup_failed: "Could not create the account. Try again.",
  created_signin: "Account created. Sign in to continue.",
} as const;
export type AuthErrorCode = keyof typeof AUTH_ERRORS;

export function authErrorMessage(code: string | undefined): string | undefined {
  return code && code in AUTH_ERRORS ? AUTH_ERRORS[code as AuthErrorCode] : undefined;
}

export type AuthResult = { ok: true; to: string } | { ok: false; error: AuthErrorCode; email: string; mode: "signin" | "signup" };

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function field(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "");
}

export async function signInWithForm(formData: FormData): Promise<AuthResult> {
  const email = field(formData, "email").trim().toLowerCase();
  const password = field(formData, "password");
  if (!authEnabled()) return { ok: false, error: "not_configured_signin", email, mode: "signin" };
  if (!EMAIL.test(email) || !password) return { ok: false, error: "missing", email, mode: "signin" };
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    const code: AuthErrorCode = /invalid login credentials/i.test(error.message)
      ? "bad_credentials"
      : /rate limit|too many/i.test(error.message)
        ? "rate_limited"
        : "signin_failed";
    return { ok: false, error: code, email, mode: "signin" };
  }
  return { ok: true, to: safeNext(field(formData, "next")) };
}

/**
 * Accounts are created server-side as already-confirmed users (agentledger_private.create_user), so a new
 * user can work straight away without a confirmation email. Then we sign in through Supabase Auth as usual.
 */
export async function signUpWithForm(formData: FormData): Promise<AuthResult> {
  const email = field(formData, "email").trim().toLowerCase();
  const password = field(formData, "password");
  const confirm = field(formData, "confirm");
  const fail = (error: AuthErrorCode, mode: "signin" | "signup" = "signup"): AuthResult => ({ ok: false, error, email, mode });
  if (field(formData, "company")) return fail("honeypot"); // honeypot
  if (!authEnabled() || !databaseUrl()) return fail("not_configured_signup");
  if (!EMAIL.test(email) || email.length > 254) return fail("invalid_email");
  if (password.length < 8) return fail("short_password");
  if (password.length > 72) return fail("long_password");
  if (password !== confirm) return fail("mismatch");
  try {
    const db = await database();
    await db.get("SELECT agentledger_private.create_user(?, ?) AS id", [email, password]);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("email_exists")) return fail("email_exists", "signin");
    if (message.includes("invalid_email")) return fail("invalid_email");
    if (message.includes("weak_password")) return fail("weak_password");
    console.error("sign-up failed", message);
    return fail("signup_failed");
  }
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return fail("created_signin", "signin");
  return { ok: true, to: "/?welcome=1" };
}
