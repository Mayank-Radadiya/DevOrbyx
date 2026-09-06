import { NextResponse, type NextRequest } from "next/server";
import { db, waitlistEntries } from "@/db";
import { checkRateLimit, extractClientIp } from "@/lib/rate-limit";
import { WAITLIST_SUCCESS_MESSAGE, waitlistSubmissionSchema } from "@/lib/validations/waitlist";

export const dynamic = "force-dynamic";

// 5 waitlist submissions per IP per hour (bot-spam guard, mirrors feedback route)
const WAITLIST_RATE_LIMIT = { capacity: 5, refillRate: 5 / 3600, windowSeconds: 3600 };

function genericSuccess() {
  return NextResponse.json({ success: true, message: WAITLIST_SUCCESS_MESSAGE }, { status: 200 });
}

/**
 * POST /api/waitlist
 *
 * Unauthenticated lead capture. Enumeration defense: duplicates, honeypot
 * hits, and existing users all get the same generic 200 — never a 409.
 */
export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Bad Request: Malformed JSON payload in request body" },
      { status: 400 }
    );
  }

  const parseResult = waitlistSubmissionSchema.safeParse(rawBody);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Bad Request: Invalid waitlist payload",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { email, source, website } = parseResult.data;

  // Honeypot: bots fill the hidden field — discard without touching the DB.
  if (website && website.trim().length > 0) {
    return genericSuccess();
  }

  // IP-based rate limiting: max 5 submissions per IP per hour.
  const clientIp = extractClientIp(req);
  const limit = await checkRateLimit(`waitlist:${clientIp}`, WAITLIST_RATE_LIMIT);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: "Too many waitlist submissions. Please try again later.",
        retryAfter: limit.retryAfter,
      },
      { status: 429, headers: { "Retry-After": String(Math.max(1, limit.retryAfter)) } }
    );
  }

  try {
    await db
      .insert(waitlistEntries)
      .values({ email, source })
      .onConflictDoNothing({ target: waitlistEntries.email });
  } catch (dbError) {
    // Swallow unique violations (and any other insert error shape) so the
    // client can never distinguish "already registered" from "new signup".
    console.warn("[Waitlist API] Insert suppressed (returning generic success):", dbError);
  }

  return genericSuccess();
}
