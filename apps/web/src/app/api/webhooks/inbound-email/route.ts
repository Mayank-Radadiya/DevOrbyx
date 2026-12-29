import { NextResponse, type NextRequest } from "next/server";
import { Resend } from "resend";
import { z } from "zod";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, readDb, users, orgs, orgMemberships, repos, intakeRecords } from "@/db";
import { hasRequiredRole } from "@/lib/rbac";
import { extractIntakeContext } from "@/lib/intake/extractor";
import { isInboundEmailIntakeEnabled } from "@/lib/intake/email-feature";
import { verifyIntakeEmailToken } from "@/lib/intake/email-token";

export const dynamic = "force-dynamic";

const inboundEventSchema = z.object({
  type: z.string(),
  data: z.unknown(),
});

const receivedEventDataSchema = z.object({ email_id: z.string().uuid() });

const receivedEmailSchema = z.object({
  id: z.string().uuid(),
  from: z.string(),
  to: z.array(z.string()),
  subject: z.string(),
  text: z.string().nullish(),
  html: z.string().nullish(),
  authentication: z.unknown(),
});

const passedAuthenticationSchema = z.object({
  spf: z.literal("pass"),
  dkim: z.literal("pass"),
  dmarc: z.literal("pass"),
});

const emailSchema = z.string().email();

// Flood guard: per-sender cap (ponytail: in-memory, Redis if multi-instance).
const INTAKE_RATE_LIMIT = 20;
const INTAKE_RATE_WINDOW_MS = 60_000;
const senderHits = new Map<string, number[]>();

function isRateLimited(key: string): boolean {
  const now = Date.now();
  const hits = (senderHits.get(key) ?? []).filter((t) => now - t < INTAKE_RATE_WINDOW_MS);
  hits.push(now);
  senderHits.set(key, hits);
  return hits.length > INTAKE_RATE_LIMIT;
}

/**
 * Verifies a Resend delivery and creates a pending intake for the authorized contributor.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!isInboundEmailIntakeEnabled()) {
    return NextResponse.json({ error: "Email intake is disabled" }, { status: 503 });
  }

  const webhookSecret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const id = req.headers.get("svix-id");
  const timestamp = req.headers.get("svix-timestamp");
  const signature = req.headers.get("svix-signature");

  if (!webhookSecret || !apiKey || !id || !timestamp || !signature) {
    return NextResponse.json({ error: "Unauthorized webhook" }, { status: 401 });
  }

  const resend = new Resend(apiKey);
  let payload: unknown;
  try {
    payload = resend.webhooks.verify({
      payload: await req.text(),
      headers: { id, timestamp, signature },
      webhookSecret,
    });
  } catch {
    return NextResponse.json({ error: "Unauthorized webhook" }, { status: 401 });
  }

  const parsedEvent = inboundEventSchema.safeParse(payload);
  if (!parsedEvent.success) {
    return NextResponse.json({ error: "Invalid inbound email payload" }, { status: 400 });
  }

  if (parsedEvent.data.type !== "email.received") {
    return NextResponse.json({ status: "ignored" });
  }
  const eventData = receivedEventDataSchema.safeParse(parsedEvent.data.data);
  if (!eventData.success) {
    return NextResponse.json({ error: "Invalid inbound email payload" }, { status: 400 });
  }
  const sourceMessageId = eventData.data.email_id;

  // The webhook omits verdicts. The receiving API exposes Resend's own verdicts
  // in authentication, separate from the original email headers.
  const { data, error } = await resend.emails.receiving.get(sourceMessageId, {
    html_format: "cid",
  });
  if (error) {
    console.warn("[Inbound Email] Resend retrieval failed", error.name, error.statusCode);
    return NextResponse.json({ error: "Unable to retrieve inbound email" }, { status: 502 });
  }
  const received = receivedEmailSchema.safeParse(data);
  if (!received.success || received.data.id !== sourceMessageId) {
    return NextResponse.json({ error: "Invalid inbound email payload" }, { status: 400 });
  }
  if (!passedAuthenticationSchema.safeParse(received.data.authentication).success) {
    return NextResponse.json({ error: "Email authentication failed" }, { status: 403 });
  }

  const sender = emailSchema.safeParse(received.data.from.trim().toLowerCase());
  if (!sender.success) {
    return NextResponse.json(
      { error: "Missing or unparseable sender email address" },
      { status: 400 }
    );
  }

  const senderEmail = sender.data;
  const authorization = verifyIntakeEmailToken(received.data.subject);
  if (!authorization || authorization.email.toLowerCase() !== senderEmail) {
    return NextResponse.json({ error: "Invalid intake authorization" }, { status: 403 });
  }

  if (isRateLimited(senderEmail)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const [user] = await readDb
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(sql`lower(${users.email})`, senderEmail),
        eq(users.emailVerified, true),
        isNull(users.deletedAt)
      )
    )
    .limit(1);

  if (!user) {
    return NextResponse.json(
      {
        status: "ignored",
        reason: "unmapped_sender",
        message: `Sender ${senderEmail} is not mapped to an active DevOrbit user.`,
      },
      { status: 200 }
    );
  }
  if (user.id !== authorization.userId) {
    return NextResponse.json({ error: "Invalid intake authorization" }, { status: 403 });
  }

  const targetOrgId = authorization.orgId;
  const memberships = await readDb
    .select({
      orgId: orgMemberships.orgId,
      role: orgMemberships.role,
      orgSlug: orgs.slug,
    })
    .from(orgMemberships)
    .innerJoin(orgs, eq(orgMemberships.orgId, orgs.id))
    .where(
      and(
        eq(orgMemberships.userId, user.id),
        eq(orgMemberships.orgId, targetOrgId),
        isNull(orgs.deletedAt)
      )
    );

  const membership = memberships.find((entry) => entry.orgId === targetOrgId);
  if (!membership) {
    return NextResponse.json({ error: "Invalid intake authorization" }, { status: 403 });
  }
  if (!hasRequiredRole(membership.role, "contributor")) {
    return NextResponse.json(
      {
        status: "ignored",
        reason: "insufficient_permissions",
        message: "User lacks contributor permissions in the authorized organization.",
      },
      { status: 200 }
    );
  }

  // A tagged address must agree with the organization signed into the token.
  for (const recipient of received.data.to) {
    const tag = recipient.trim().match(/^intake[+_]([a-zA-Z0-9_-]+)@/i)?.[1];
    if (tag && tag.toLowerCase() !== membership.orgSlug.toLowerCase()) {
      return NextResponse.json({ error: "Invalid intake authorization" }, { status: 403 });
    }
  }

  // Resend may retry the same message.
  const [existing] = await readDb
    .select({ id: intakeRecords.id, status: intakeRecords.status })
    .from(intakeRecords)
    .where(
      and(
        eq(intakeRecords.orgId, targetOrgId),
        eq(intakeRecords.userId, user.id),
        eq(intakeRecords.sourceMessageId, sourceMessageId)
      )
    )
    .limit(1);
  if (existing) {
    return NextResponse.json({
      status: "duplicate",
      recordId: existing.id,
      recordStatus: existing.status,
    });
  }

  const availableRepos = await readDb
    .select({
      id: repos.id,
      fullName: repos.fullName,
    })
    .from(repos)
    .where(and(eq(repos.orgId, targetOrgId), eq(repos.isActive, true)));

  const { subject, token } = authorization;
  const rawText = (received.data.text || received.data.html || "")
    .replaceAll(token, "[redacted]")
    .trim();
  const { context, suggestedRepoId } = await extractIntakeContext({
    rawText: rawText || subject || "(Empty message)",
    subject,
    orgId: targetOrgId,
    userId: user.id,
    availableRepos,
  });

  const [record] = await db
    .insert(intakeRecords)
    .values({
      orgId: targetOrgId,
      userId: user.id,
      source: "email",
      sourceMessageId,
      rawPayload: {
        type: "email.received",
        data: { email_id: sourceMessageId, from: senderEmail, subject, text: rawText },
      },
      extractedTitle: context.title,
      extractedDescription: context.description,
      suggestedRepoId,
      referencedFiles: context.referenced_files,
      referencedErrors: context.referenced_errors,
      status: "pending",
    })
    .returning();

  return NextResponse.json(
    {
      success: true,
      recordId: record.id,
      status: record.status,
      extractedTitle: record.extractedTitle,
      suggestedRepoId: record.suggestedRepoId,
    },
    { status: 201 }
  );
}
