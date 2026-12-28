import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { isInboundEmailIntakeEnabled } from "@/lib/intake/email-feature";
import { sendInboundIntakeEmail } from "@/lib/intake/email-sender";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const requestSchema = z.object({ subject: z.string() });

/** Emails a contributor a signed authorization for replying with a new intake. */
export const POST = withRole("contributor", async (req, { user, orgId }) => {
  if (!isInboundEmailIntakeEnabled()) {
    return NextResponse.json({ error: "Email intake is disabled" }, { status: 503 });
  }
  if (user.emailVerified !== true) {
    return NextResponse.json({ error: "A verified email address is required" }, { status: 403 });
  }

  const limit = await checkRateLimit(`outbound_intake_email:${user.id}`, "sensitive");
  if (limit.failedOpen) {
    return NextResponse.json({ error: "Email intake is unavailable" }, { status: 503 });
  }
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many intake email requests" },
      { status: 429, headers: { "Retry-After": String(Math.max(1, limit.retryAfter)) } }
    );
  }

  const body = requestSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json({ error: "A subject is required" }, { status: 400 });
  }

  const [org] = await db
    .select({ slug: orgs.slug })
    .from(orgs)
    .where(and(eq(orgs.id, orgId), isNull(orgs.deletedAt)))
    .limit(1);
  if (!org) {
    return NextResponse.json({ error: "Organization is unavailable" }, { status: 403 });
  }

  const result = await sendInboundIntakeEmail({
    orgId,
    orgSlug: org.slug,
    userId: user.id,
    email: user.email,
    subject: body.data.subject,
  });
  switch (result) {
    case "sent":
      return NextResponse.json({ sent: true });
    case "invalid_subject":
      return NextResponse.json({ error: "Invalid email subject" }, { status: 400 });
    case "unavailable":
      return NextResponse.json({ error: "Email intake is unavailable" }, { status: 503 });
    case "provider_error":
      return NextResponse.json({ error: "Unable to send intake email" }, { status: 502 });
  }
});
