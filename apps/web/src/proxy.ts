import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Route Protection Proxy
 *
 * Guarantees that unauthenticated requests to /dashboard/* are redirected to /sign-in,
 * and authenticated users visiting /sign-in are redirected to /dashboard.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const sessionCookie = getSessionCookie(request);

  // Guard /dashboard and /dashboard/* routes
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    if (!sessionCookie) {
      const signInUrl = new URL("/sign-in", request.url);
      signInUrl.searchParams.set("callbackUrl", pathname + request.nextUrl.search);
      return NextResponse.redirect(signInUrl);
    }
  }

  // Redirect already authenticated users from /sign-in to /dashboard
  if (pathname === "/sign-in") {
    if (sessionCookie) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
  }

  return NextResponse.next();
}

// Backwards compatibility alias
export const middleware = proxy;

export default proxy;

export const config = {
  matcher: ["/dashboard/:path*", "/sign-in"],
};
