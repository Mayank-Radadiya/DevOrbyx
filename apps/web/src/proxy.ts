import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { getMaintenanceMode, isMaintenanceExemptPath } from "@/lib/maintenance";
import { rateLimit } from "@/lib/rate-limit";
import { isNetworkDenied, NETWORK_DENIED_MESSAGE } from "@/lib/ip-allowlist";
import { getServerSession } from "@/lib/auth";
import { hasAcceptedCurrentLegal } from "@/lib/legal";
import { REQUEST_SESSION_HEADER, sealRequestSession } from "@/lib/request-session";
import { getLocalRedirectPath } from "@/lib/utils/url";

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
  // /api/orgs/{orgId}/*). Resource aliases enforce policy after resolving the owner.
  if (await isNetworkDenied(request)) {
    const acceptHeader = request.headers.get("accept") || "";
    const isJsonRequest =
      pathname.startsWith("/api/") ||
      (acceptHeader.includes("application/json") && !acceptHeader.includes("text/html"));

    if (isJsonRequest) {
      return NextResponse.json({ error: NETWORK_DENIED_MESSAGE }, { status: 403 });
    }
    return NextResponse.rewrite(new URL("/network-denied", request.url), { status: 403 });
  }

  const requestHeaders = new Headers(request.headers);
  // The browser cannot supply the session used by the upstream render.
  requestHeaders.delete(REQUEST_SESSION_HEADER);

  const isDashboard = pathname === "/dashboard" || pathname.startsWith("/dashboard/");
  const isConsentPage = pathname === "/legal-consent";
  const requiresSession =
    isDashboard ||
    isConsentPage ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/onboarding" ||
    pathname.startsWith("/onboarding/");
  const redirectsWhenSignedIn = pathname === "/" || pathname === "/sign-in";

  // A cookie only signals that a lookup is worth doing. The session helper
  // treats stale cookies, deleted users, and lookup errors as unauthenticated.
  const session =
    (requiresSession || redirectsWhenSignedIn) && getSessionCookie(request)
      ? await getServerSession(requestHeaders)
      : null;
  const callbackUrl = getLocalRedirectPath(pathname + request.nextUrl.search) ?? "/dashboard";

  if (requiresSession && !session) {
    const signInUrl = new URL("/sign-in", request.url);
    signInUrl.searchParams.set("callbackUrl", isConsentPage ? "/legal-consent" : callbackUrl);
    return NextResponse.redirect(signInUrl);
  }

  if (session && redirectsWhenSignedIn) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  if (session && isDashboard && !hasAcceptedCurrentLegal(session.user)) {
    const consentUrl = new URL("/legal-consent", request.url);
    consentUrl.searchParams.set("callbackUrl", callbackUrl);
    return NextResponse.redirect(consentUrl);
  }

  if (session && !isConsentPage) {
    requestHeaders.set(REQUEST_SESSION_HEADER, await sealRequestSession(session, requestHeaders));
  }

  request.headers.set("x-ratelimit-checked", "true");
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
