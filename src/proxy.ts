import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { authCookieOptions, isPublicPath, supabaseConfig } from "@/lib/supabase/config";

/**
 * Refreshes the Supabase session cookie on every request and keeps signed-out visitors out of the app.
 * Pages redirect to /signin; API routes answer 401. The data layer checks the session again
 * (requireUserId), so this is the first gate, not the only one.
 */
export async function proxy(request: NextRequest) {
  const config = supabaseConfig();
  if (!config) return NextResponse.next(); // Local development without Supabase Auth.

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.key, {
    cookieOptions: authCookieOptions(),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list, headers) {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers ?? {})) response.headers.set(key, value);
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const signedIn = typeof data?.claims?.sub === "string";
  const path = request.nextUrl.pathname;

  const withCookies = (next: NextResponse) => {
    for (const cookie of response.cookies.getAll()) next.cookies.set(cookie);
    next.headers.set("Cache-Control", "private, no-store");
    return next;
  };

  if (path === "/signin" && signedIn) {
    const target = request.nextUrl.searchParams.get("next");
    const safe = target && target.startsWith("/") && !target.startsWith("//") && !target.startsWith("/signin") ? target : "/";
    return withCookies(NextResponse.redirect(new URL(safe, request.url)));
  }
  if (signedIn || isPublicPath(path)) return response;

  if (path.startsWith("/api/")) {
    return withCookies(NextResponse.json({ error: "Sign in required." }, { status: 401 }));
  }
  const url = new URL("/signin", request.url);
  const next = path + request.nextUrl.search;
  if (next !== "/") url.searchParams.set("next", next);
  return withCookies(NextResponse.redirect(url));
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|brand/|icon|apple-touch-icon|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|txt|xml|webmanifest)$).*)",
  ],
};
