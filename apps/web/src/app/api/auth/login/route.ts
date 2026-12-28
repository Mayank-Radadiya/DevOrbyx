import { NextResponse, type NextRequest } from "next/server";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Legacy login endpoint. Live sign-in uses GitHub OAuth or organization SSO.
 * Keep a rate-limited refusal for clients that still submit credentials here.
 */
export async function POST(req: NextRequest) {
  // Defense-in-depth: if not already checked by middleware proxy, check rate limit directly
  if (!req.headers.get("x-ratelimit-checked")) {
    const rlResult = await rateLimit(req, { tier: "auth" });
    if (!rlResult.allowed) {
      const retryAfter = Math.max(1, rlResult.retryAfter || 1);
      return NextResponse.json(
        {
          error: "Too Many Requests",
          message:
            "You've been making too many requests. Please slow down and try again in a few minutes.",
          retryAfter,
        },
        {
          status: 429,
          headers: {
            "Retry-After": retryAfter.toString(),
            "X-RateLimit-Limit": rlResult.limit.toString(),
            "X-RateLimit-Remaining": rlResult.remaining.toString(),
            "X-RateLimit-Reset": rlResult.reset.toString(),
          },
        }
      );
    }
  }

  return NextResponse.json(
    { error: "Unauthorized", message: "Invalid email or password" },
    { status: 401 }
  );
}

/** Returns the legacy login refusal for GET requests. */
export async function GET(req: NextRequest) {
  // Defense-in-depth rate limiting
  if (!req.headers.get("x-ratelimit-checked")) {
    const rlResult = await rateLimit(req, { tier: "auth" });
    if (!rlResult.allowed) {
      const retryAfter = Math.max(1, rlResult.retryAfter || 1);
      return NextResponse.json(
        {
          error: "Too Many Requests",
          message:
            "You've been making too many requests. Please slow down and try again in a few minutes.",
          retryAfter,
        },
        {
          status: 429,
          headers: {
            "Retry-After": retryAfter.toString(),
            "X-RateLimit-Limit": rlResult.limit.toString(),
            "X-RateLimit-Remaining": rlResult.remaining.toString(),
            "X-RateLimit-Reset": rlResult.reset.toString(),
          },
        }
      );
    }
  }

  return NextResponse.json(
    {
      error: "Unauthorized",
      message: "Sign in with GitHub or your organization’s identity provider",
    },
    { status: 401 }
  );
}
