import { NextResponse, type NextRequest } from "next/server";
import { Resend } from "resend";
import { z } from "zod";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, readDb, users, orgs, orgMemberships, repos, intakeRecords } from "@/db";
import { hasRequiredRole } from "@/lib/rbac";
import { extractIntakeContext } from "@/lib/intake/extractor";

export const dynamic = "force-dynamic";

const inboundEmailSchema = z.object({
  from: z.string().optional(),
  sender: z.string().optional(),
  to: z.union([z.string(), z.array(z.string())]).optional(),
  subject: z.string().optional(),
  text: z.string().optional(),
  html: z.string().optional(),
  email_id: z.string().optional(),
  message_id: z.string().optional(),
  id: z.string().optional(),
});

const inboundEventSchema = inboundEmailSchema.extend({
  type: z.string().optional(),
  data: inboundEmailSchema.optional(),
});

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
 * Extracts a normalized email address from raw "From" header values
 * like "Jane Doe <jane@company.com>" or "jane@company.com".
 */
export function extractEmailAddress(rawFrom: unknown): string | null {
  if (typeof rawFrom !== "string" || !rawFrom.trim()) return null;
  const bracketMatch = rawFrom.match(/<([^>]+)>/);
  if (bracketMatch && bracketMatch[1]) {
    return bracketMatch[1].trim().toLowerCase();
  }
  const emailMatch = rawFrom.match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
  if (emailMatch) {
    return emailMatch[0].trim().toLowerCase();
  }
  return rawFrom.trim().toLowerCase();
}

/**
 * POST /api/webhooks/inbound-email
 *
 * Resend Inbound Email Webhook ingestion endpoint.
 *
 * Workflow:
 * 1. Accepts and validates incoming Resend inbound email webhook payloads.
 * 2. Resolves sender email to a verified DevOrbit user.
 * 3. Enforces RBAC contributor permissions within an active DevOrbit organization.
 * 4. Extracts structured issue context via LiteLLM with secret/PII redaction and budget enforcement.
 * 5. Persists the record to `intake_records` with status = 'pending'.
 * 6. Strictly stops short of creating any GitHub issues or branches.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const webhookSecret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const id = req.headers.get("svix-id");
  const timestamp = req.headers.get("svix-timestamp");
  const signature = req.headers.get("svix-signature");

  if (!webhookSecret || !apiKey || !id || !timestamp || !signature) {
    return NextResponse.json({ error: "Unauthorized webhook" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = new Resend(apiKey).webhooks.verify({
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

  const body = parsedEvent.data;
  if (body.type && body.type !== "email.received") {
    return NextResponse.json({ status: "ignored" });
  }
  const emailData = body.data ?? body;

  const rawFrom = emailData.from || emailData.sender || body.from;
  const senderEmail = extractEmailAddress(rawFrom);

  if (!senderEmail) {
    return NextResponse.json(
      { error: "Missing or unparseable sender email address" },
      { status: 400 }
    );
  }

  if (isRateLimited(senderEmail)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const subject = String(emailData.subject || body.subject || "").trim();
  const rawTextContent = String(
    emailData.text || body.text || emailData.html || body.html || subject || ""
  ).trim();

  const sourceMessageId =
    emailData.email_id || emailData.id || body.email_id || body.message_id || body.id || null;

  // 1. Sender & Tenant Resolution: Query users by email
  const [user] = await readDb
    .select({
      id: users.id,
      email: users.email,
      githubUsername: users.githubUsername,
    })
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
    // Unmapped sender test: returns 200 cleanly without creating an orphan record
    return NextResponse.json(
      {
        status: "ignored",
        reason: "unmapped_sender",
        message: `Sender ${senderEmail} is not mapped to an active DevOrbit user.`,
      },
      { status: 200 }
    );
  }

  // 2. Query org memberships and verify contributor permissions
  const memberships = await readDb
    .select({
      orgId: orgMemberships.orgId,
      role: orgMemberships.role,
      orgName: orgs.name,
      orgSlug: orgs.slug,
    })
    .from(orgMemberships)
    .innerJoin(orgs, eq(orgMemberships.orgId, orgs.id))
    .where(and(eq(orgMemberships.userId, user.id), isNull(orgs.deletedAt)));

  const eligibleMemberships = memberships.filter((m) => hasRequiredRole(m.role, "contributor"));

  if (eligibleMemberships.length === 0) {
    return NextResponse.json(
      {
        status: "ignored",
        reason: "insufficient_permissions",
        message: "User lacks contributor permissions in any organization.",
      },
      { status: 200 }
    );
  }

  // 3. Resolve Target Organization
  // Check if "to" recipient contains an org slug tag (e.g. intake+slug@devorbit.io)
  const rawTo = emailData.to || body.to;
  const toList = Array.isArray(rawTo) ? rawTo : [String(rawTo || "")];
  let taggedRecipient = false;
  let targetOrg: (typeof eligibleMemberships)[number] | undefined;

  for (const recipient of toList) {
    const slugMatch = String(recipient).match(/intake[+_]([a-zA-Z0-9_-]+)@/);
    if (slugMatch && slugMatch[1]) {
      taggedRecipient = true;
      const matched = eligibleMemberships.find(
        (m) => m.orgSlug.toLowerCase() === slugMatch[1].toLowerCase()
      );
      if (matched) {
        targetOrg = matched;
        break;
      }
    }
  }

  if (taggedRecipient && !targetOrg) {
    return NextResponse.json({ status: "ignored", reason: "insufficient_permissions" });
  }
  const targetOrgId = (targetOrg ?? eligibleMemberships[0]).orgId;

  // 3b. Dedup: Resend may retry the same message; skip repeat intake.
  if (sourceMessageId) {
    const [existing] = await readDb
      .select({ id: intakeRecords.id, status: intakeRecords.status })
      .from(intakeRecords)
      .where(
        and(
          eq(intakeRecords.orgId, targetOrgId),
          eq(intakeRecords.userId, user.id),
          eq(intakeRecords.sourceMessageId, String(sourceMessageId))
        )
      )
      .limit(1);
    if (existing) {
      return NextResponse.json(
        { status: "duplicate", recordId: existing.id, recordStatus: existing.status },
        { status: 200 }
      );
    }
  }

  // 4. Query active repositories strictly scoped to this organization (Tenant Isolation)
  const availableRepos = await readDb
    .select({
      id: repos.id,
      fullName: repos.fullName,
    })
    .from(repos)
    .where(and(eq(repos.orgId, targetOrgId), eq(repos.isActive, true)));

  // 5. LLM Context Extraction Prompt (routed through LiteLLM proxy)
  const { context, suggestedRepoId } = await extractIntakeContext({
    rawText: rawTextContent || subject || "(Empty message)",
    subject,
    orgId: targetOrgId,
    userId: user.id,
    availableRepos,
  });

  // 6. Persistence: Store in intake_records with status = 'pending'
  const [record] = await db
    .insert(intakeRecords)
    .values({
      orgId: targetOrgId,
      userId: user.id,
      source: "email",
      sourceMessageId: sourceMessageId ? String(sourceMessageId) : null,
      rawPayload: body,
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
