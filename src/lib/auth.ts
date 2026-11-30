import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { authCookieOptions, supabaseConfig } from "./supabase/config";

/** Used only when Supabase Auth is not configured (local SQLite development). */
export const LOCAL_DEV_USER_ID = "00000000-0000-4000-8000-000000000001";

export const DEMO_EMAIL = (process.env.AGENTLEDGER_DEMO_EMAIL || "demo@agentledger.app").toLowerCase();

export type SessionUser = { id: string; email: string; local: boolean };

export class UnauthorizedError extends Error {
  readonly status = 401;
  constructor(message = "Sign in required.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export function authEnabled(): boolean {
  return supabaseConfig() !== null;
}

/** Supabase client bound to this request's cookies (server components, server actions, route handlers). */
export async function supabaseServer() {
  const config = supabaseConfig();
  if (!config) throw new Error("Supabase Auth is not configured. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.");
  const store = await cookies();
  return createServerClient(config.url, config.key, {
    cookieOptions: authCookieOptions(),
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Server components cannot set cookies. The proxy refreshes the session instead.
        }
      },
    },
  });
}

/** The signed-in user, verified from the session JWT (signature checked against the project's JWKS). */
export const currentUser = cache(async (): Promise<SessionUser | null> => {
  if (!authEnabled()) {
    if (process.env.VERCEL) throw new Error("Supabase Auth is not configured on this deployment.");
    return { id: LOCAL_DEV_USER_ID, email: "local workspace", local: true };
  }
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (error || typeof sub !== "string" || !sub) return null;
  return { id: sub, email: String(data?.claims?.email ?? ""), local: false };
});

const actingUser = new AsyncLocalStorage<string>();

/** Run store calls as a user resolved some other way (a per-user ingest key). */
export function runAsUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return actingUser.run(userId, fn);
}

/** Every data-layer call goes through this. It never reads a user id from client input. */
export async function requireUserId(): Promise<string> {
  const forced = actingUser.getStore();
  if (forced) return forced;
  const user = await currentUser();
  if (!user) throw new UnauthorizedError();
  return user.id;
}
