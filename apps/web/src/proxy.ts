import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { getMaintenanceMode, isMaintenanceExemptPath } from "@/lib/maintenance";
import { rateLimit } from "@/lib/rate-limit";
import { isNetworkDenied } from "@/lib/ip-allowlist";
import { auth } from "@/lib/auth";
import { getCurrentLegalVersion } from "@/lib/legal";

/**
 * Route Protection & Request Interceptor Proxy
 *
 * 1. Rate Limiter (Task 93):
 *    Tracks request frequency using token-bucket algorithm per user/IP.
 *    Exempts webhooks, health checks, and internal IPs.
 *    If rate limit exceeded:
 *      - API/JSON requests return a 429 JSON response with Retry-After headers.
 *      - Page requests return a NextResponse.rewrite() to /too-many-requests with 429 status.
 *
 * 2. Maintenance interceptor (Task 90):
 *    While maintenance mode is active, redirects traffic to /status except exempt paths.
 *    Flag lookup is DB-backed with an in-memory TTL cache and fails open.
 *
 * 2.5 Network restrictions (Task 119):
 *    Enforces organization IP allowlists on tenant routes (/dashboard/{slug}*,
 *    /api/orgs/{orgId}*). Denied API calls get a 403 JSON error; denied page
 *    navigations are rewritten to /network-denied with 403 status. Fails open.
 *
 * 3. Route protection (Task 34/35):
 *    Unauthenticated requests to /dashboard/* are redirected to /sign-in with callbackUrl.
 *    Authenticated users visiting /sign-in are redirected to /dashboard.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 1. Rate Limiting Check (Task 93)
  const rlResult = await rateLimit(request);

  if (!rlResult.allowed) {
    const retryAfter = Math.max(1, rlResult.retryAfter || 1);
    const headers = new Headers({
      "Retry-After": retryAfter.toString(),
      "X-RateLimit-Limit": rlResult.limit.toString(),
      "X-RateLimit-Remaining": rlResult.remaining.toString(),
      "X-RateLimit-Reset": rlResult.reset.toString(),
    });

    const isApi = pathname.startsWith("/api/");
    const acceptHeader = request.headers.get("accept") || "";
    const isJsonRequest =
      acceptHeader.includes("application/json") && !acceptHeader.includes("text/html");

    if (isApi || isJsonRequest) {
      return NextResponse.json(
        {
          error: "Too Many Requests",
          message:
            "You've been making too many requests. Please slow down and try again in a few minutes.",
          retryAfter,
        },
        {
          status: 429,
          headers,
        }
      );
    }

    // For human users on page routes: rewrite to the /too-many-requests route with 429 status
    const tooManyRequestsUrl = new URL("/too-many-requests", request.url);
    tooManyRequestsUrl.searchParams.set("retryAfter", retryAfter.toString());
    return NextResponse.rewrite(tooManyRequestsUrl, {
      status: 429,
      headers,
    });
  }

  // 2. Maintenance Interceptor (Task 90)
  if (!isMaintenanceExemptPath(pathname) && (await getMaintenanceMode())) {
    return NextResponse.redirect(new URL("/status", request.url), 307);
  }

  // 2.5 Network Restrictions (Task 119)
  // Enforces organization IP allowlists on tenant routes (/dashboard/{slug}/*,
  // /api/orgs/{orgId}/*). Non-tenant paths are unaffected. Fail-open.
  if (await isNetworkDenied(request)) {
    const acceptHeader = request.headers.get("accept") || "";
    const isJsonRequest =
      pathname.startsWith("/api/") ||
      (acceptHeader.includes("application/json") && !acceptHeader.includes("text/html"));

    if (isJsonRequest) {
      return NextResponse.json(
        { error: "Forbidden: Network access denied for this organization" },
        { status: 403 }
      );
    }
    return NextResponse.rewrite(new URL("/network-denied", request.url), { status: 403 });
  }

  // 3. Route Protection & Auth Redirection
  const sessionCookie = getSessionCookie(request);

  // Guard /dashboard and /dashboard/* routes, and /admin and /admin/* routes.
  // /onboarding is the self-serve wizard (Task 170): authenticated users only.
  // Users without any org membership are routed there by the dashboard page;
  // the wizard page itself resumes or completes based on server-side membership lookup.
  if (
    pathname === "/dashboard" ||
    pathname.startsWith("/dashboard/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/onboarding" ||
    pathname.startsWith("/onboarding/")
  ) {
    if (!sessionCookie) {
      const signInUrl = new URL("/sign-in", request.url);
      signInUrl.searchParams.set("callbackUrl", pathname + request.nextUrl.search);
      return NextResponse.redirect(signInUrl);
    }
  }

  // 3.5 Legal Consent Enforcer (Task 183)
  // Blocks interactive frontend routes (/dashboard/*) if an authenticated user
  // has missing or outdated legal agreement acceptance.
  // API routes (/api/*) and webhooks are strictly exempt.
  const isDashboardRoute = pathname === "/dashboard" || pathname.startsWith("/dashboard/");
  if (isDashboardRoute && sessionCookie) {
    try {
      const session = await auth.api.getSession({ headers: request.headers });
      if (session?.user) {
        const userObj = session.user as Record<string, unknown>;
        const userLegalVersion =
          (userObj.legalDocumentVersion as string | undefined) ??
          (userObj.legal_document_version as string | undefined);
        const currentLegalVersion = getCurrentLegalVersion();

        if (!userLegalVersion || userLegalVersion !== currentLegalVersion) {
          const consentUrl = new URL("/legal-consent", request.url);
          consentUrl.searchParams.set("callbackUrl", pathname + request.nextUrl.search);
          return NextResponse.redirect(consentUrl, 307);
        }
      }
    } catch {
      // Fail open on unexpected error
    }
  }

  // Guard /legal-consent: unauthenticated users must sign in first
  if (pathname === "/legal-consent") {
    if (!sessionCookie) {
      const signInUrl = new URL("/sign-in", request.url);
      signInUrl.searchParams.set("callbackUrl", "/legal-consent");
      return NextResponse.redirect(signInUrl);
    }
  }

  // Redirect already authenticated users from /sign-in to /dashboard
  // Task 176: authenticated users hitting / see dashboard, no marketing flash.
  if (pathname === "/" || pathname === "/sign-in") {
    if (sessionCookie) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
  }

  request.headers.set("x-ratelimit-checked", "true");
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-ratelimit-checked", "true");

  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

// Backwards compatibility alias
export const middleware = proxy;

export default proxy;

export const config = {
  // Match all page routes except static assets/metadata files.
  // /api/* and /status are processed inside proxy itself.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)"],
};
