/* The first gate, not the only one.
 *
 * Next 16 renamed this file convention from `middleware` to `proxy`; it is the
 * same hook, running before a request is completed. Its own documentation is
 * blunt about the limits — it "should not be used as a full session management
 * or authorization solution" — and this file takes that at face value.
 *
 * Turning an unauthenticated visitor away here means the coach's panel never
 * starts rendering for them and never runs a query on their behalf. But a
 * matcher is a list of paths, and lists go stale: a route added next month and
 * forgotten here would be wide open if this were the whole defence. So every
 * page, route handler and server action behind these paths checks for itself as
 * well, through `@/lib/authGuard`. This layer is what makes the common case
 * cheap; that layer is what makes it correct.
 *
 * `/api/*` is deliberately not matched: those handlers answer with a JSON 401,
 * and a redirect to an HTML sign-in page would reach their callers as an
 * unparseable response rather than a clear refusal.
 */

import { NextResponse, type NextRequest } from "next/server";
import { verifySessionToken } from "@/lib/session";
import { SESSION_COOKIE } from "@/lib/sessionCookies";

/** Paths only the coach may open. */
const ADMIN_PREFIXES = ["/admin", "/cms-preview", "/store-preview"];

/* Paths a visitor must be signed in to open. These were the matcher's list;
   the matcher now takes every page so each one gets its own nonce, and this
   is where the sign-in gate keeps its old reach.

   A prefix covers itself and everything under it, so `/cms-preview` covers the
   content manager's home page and `/cms-preview/login` alike. */
const SIGNED_IN_PREFIXES = ["/admin", "/cms-preview", "/store-preview", "/dashboard", "/account"];
const SIGNED_IN_PATHS = ["/export-workout", "/export-profile", "/export-diet"];

/** Under this prefix, or this prefix itself. */
const isUnder = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

const needsSignIn = (pathname: string) =>
  SIGNED_IN_PATHS.includes(pathname) || SIGNED_IN_PREFIXES.some((p) => isUnder(pathname, p));

/* ------------------------------------------------------------------ *
 * Content-Security-Policy
 * ------------------------------------------------------------------ *
 *
 * Built here rather than in next.config.ts because it changes on every request:
 * a script runs only if it carries this request's nonce, which Next stamps on
 * its own scripts when it finds the policy on the request. `'unsafe-inline'`
 * used to allow every inline script instead — an injected one included.
 *
 * `'strict-dynamic'` lets a trusted script load the chunks it needs. `'self'`
 * is only for browsers too old to understand it, which ignore the nonce too.
 */

const isDev = process.env.NODE_ENV !== "production";

/* The browser uploads straight to Supabase Storage and to R2, so both have to
   be allowed for connect-src. */
const supabaseOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
  } catch {
    return null;
  }
})();
/* Only from a value that looks like an account id, so a malformed variable adds
   nothing to the policy. */
const r2AccountId = process.env.R2_ACCOUNT_ID ?? "";
const r2Origin = /^[0-9a-f]{32}$/.test(r2AccountId)
  ? `https://${r2AccountId}.r2.cloudflarestorage.com`
  : null;

/* The content manager and the store screen show a page inside themselves, so
   their previews may be framed by the site itself, and nothing else may. */
const FRAMED_BY_SELF = ["/cms-preview", "/store-preview"];

function contentSecurityPolicy(nonce: string, pathname: string): string {
  const framedBySelf = FRAMED_BY_SELF.some((p) => isUnder(pathname, p));
  return [
    "default-src 'self'",
    /* React's development build evaluates code, so dev alone needs eval. */
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self'",
    /* Embedded exercise videos (YouTube, Drive) — `'self'` for plain http locally. */
    "frame-src 'self' https:",
    supabaseOrigin
      ? `connect-src 'self' ${supabaseOrigin}${r2Origin ? ` ${r2Origin}` : ""}`
      : "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${framedBySelf ? "'self'" : "'none'"}`,
  ].join("; ");
}

/** Lets the request through, with a fresh nonce on it and the policy that names it. */
function withContentSecurityPolicy(request: NextRequest, pathname: string): NextResponse {
  const nonce = btoa(crypto.randomUUID());
  const policy = contentSecurityPolicy(nonce, pathname);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!needsSignIn(pathname)) return withContentSecurityPolicy(request, pathname);

  const session = await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);

  if (!session) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const needsAdmin = ADMIN_PREFIXES.some((prefix) => isUnder(pathname, prefix));

  /* A signed-in trainee is sent to their own dashboard, not back to a sign-in
     screen they have already satisfied. */
  if (needsAdmin && !session.isAdmin && !session.isStaff) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  /* A staff member has no trainee dashboard. Everything that sends a signed-in
     non-coach there — the sign-in screen, the landing page's panel link, the
     password screen's back link — lands them in the panel instead, where each
     screen's own guard decides what they may see. */
  if (session.isStaff && (pathname === "/dashboard" || pathname.startsWith("/dashboard/"))) {
    return NextResponse.redirect(new URL("/admin", request.url));
  }

  return withContentSecurityPolicy(request, pathname);
}

export const config = {
  matcher: [
    /* Every page. Not `/api/*` (see the top of this file), not Next's own
       static files, and not files in `public/` — anything with a dot in it —
       none of which runs a script the policy is for. */
    "/((?!api/|_next/static|_next/image|.*\\..*).*)",
  ],
};
