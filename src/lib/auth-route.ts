import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import type { AuthResult } from "@/lib/auth-flow";
import { safeNext } from "@/lib/supabase/config";

/**
 * Sign-in and sign-up are plain HTML form posts to route handlers, not server actions. A server action
 * id changes with every deployment, so a sign-in page left open in the Android app across a deploy failed
 * with "Server Action not found" and Next.js showed its "This page couldn't load" screen. A fixed URL
 * keeps working across deployments and needs no JavaScript.
 */
export async function handleAuthPost(request: NextRequest, run: (form: FormData) => Promise<AuthResult>) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.redirect(new URL("/signin", request.url), 303);
  }
  const result = await run(form);
  const res = result.ok
    ? NextResponse.redirect(new URL(result.to, request.url), 303)
    : (() => {
        const url = new URL("/signin", request.url);
        url.searchParams.set("error", result.error);
        if (result.email) url.searchParams.set("email", result.email.slice(0, 254));
        if (result.mode === "signup") url.searchParams.set("mode", "signup");
        const next = safeNext(String(form.get("next") ?? ""));
        if (next !== "/") url.searchParams.set("next", next);
        return NextResponse.redirect(url, 303);
      })();
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
