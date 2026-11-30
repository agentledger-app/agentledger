import type { CookieOptionsWithName } from "@supabase/ssr";

/** Supabase Auth settings. Read at request time, so they can change on Vercel without a rebuild. */
export function supabaseConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? { url, key } : null;
}

/**
 * Session cookies. The browser never talks to Supabase directly (sign-in runs in server actions),
 * so the cookies can be httpOnly. SameSite=Lax keeps them first-party, which is what an Android
 * WebView loading this site needs.
 */
export function authCookieOptions(): CookieOptionsWithName {
  return {
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    secure: Boolean(process.env.VERCEL) || process.env.AUTH_COOKIE_SECURE === "1",
  };
}

/** Pages and endpoints that work without a session. Everything else needs one. */
export function isPublicPath(path: string): boolean {
  if (path === "/signin" || path === "/privacy" || path === "/account-deletion") return true;
  // Machine endpoint. It accepts a session cookie or a per-user ingest key and checks both itself.
  if (path === "/api/ingest") return true;
  // Sign-in and sign-up form posts.
  if (path === "/api/auth/signin" || path === "/api/auth/signup") return true;
  if (path === "/manifest.webmanifest" || path === "/robots.txt" || path === "/sitemap.xml") return true;
  return false;
}

/** Only allow same-site relative paths as a post-sign-in destination. */
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  if (value.startsWith("/signin")) return "/";
  return value;
}
