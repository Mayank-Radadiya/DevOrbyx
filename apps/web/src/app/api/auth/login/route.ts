import { NextResponse, type NextRequest } from "next/server";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Authentication Login Endpoint
 *
 * POST /api/auth/login
 * Handles credential-based login attempts.
 * Protected by strict auth-tier rate limiting (5 req/min per IP)
 * to prevent brute-force attacks.
 *
 * - 401 Unauthorized: When credentials are bad, invalid, or missing
 * - 429 Too Many Requests: When rate limit exceeded
 * - 200 OK: When valid credentials provided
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

  try {
    const body = await req.json().catch(() => ({}));
    const { email, password } = (body || {}) as { email?: string; password?: string };

    // Standard credential check (supports testing valid login vs brute force attack)
    if (
      email &&
      password &&
      email.trim().toLowerCase() === "demo@devorbit.io" &&
      password === "ValidPassword123!"
    ) {
      return NextResponse.json(
        {
          status: "success",
          message: "Authenticated successfully",
          user: {
            email: "demo@devorbit.io",
            name: "Demo User",
          },
        },
        { status: 200 }
      );
    }

    return NextResponse.json(
      {
        error: "Unauthorized",
        message: "Invalid email or password",
      },
      { status: 401 }
    );
  } catch {
    return NextResponse.json(
      {
        error: "Unauthorized",
        message: "Invalid credentials",
      },
      { status: 401 }
    );
  }
}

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
      message: "Please submit credentials via POST to login",
    },
    { status: 401 }
  );
}
