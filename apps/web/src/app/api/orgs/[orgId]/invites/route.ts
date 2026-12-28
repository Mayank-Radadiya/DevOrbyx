import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { db, orgInvites, orgMemberships, orgs, users } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { sendInviteEmail } from "@/lib/email";
import { checkRateLimit } from "@/lib/rate-limit";
import { createInviteSchema } from "@/lib/validations/invite";

export const dynamic = "force-dynamic";

// Max 50 invite emails per org per day (spam-relay defense)
const INVITE_RATE_LIMIT = { capacity: 50, refillRate: 50 / 86400, windowSeconds: 86400 };

class InviteDeliveryError extends Error {}

/**
 * POST /api/orgs/[orgId]/invites
 * Protected with `withRole('maintainer')` (accessible to maintainers and owners).
 *
 * Invites a new member to the organization via email:
 * 1. Validates request payload and normalizes email (trimmed, lowercased).
 * 2. Enforces privilege escalation defense: maintainers cannot invite owners.
 * 3. Verifies target user is not already an active member of the organization.
 * 4. Generates a secure random 32-character hex token and 7-day expiration.
 * 5. Upserts into `org_invites` table (refreshing token/expiry if pending invite exists).
 * 6. Dispatches invitation email before committing the upsert. A failed send
 *    rolls back a new invite or preserves the previous token and expiry on a resend.
 */
export const POST = withRole("maintainer", async (req: NextRequest, { user, orgId, userRole }) => {
  // Spam-relay defense: cap invite emails per org per day before any DB work.
  const limit = await checkRateLimit(`org_invites:${orgId}`, INVITE_RATE_LIMIT);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: "Too many invitations. Please try again later.",
        retryAfter: limit.retryAfter,
      },
      {
        status: 429,
        headers: { "Retry-After": String(Math.max(1, limit.retryAfter)) },
      }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = createInviteSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { email, role } = parseResult.data;

  // Privilege Escalation Defense: Maintainers cannot invite someone with the owner role
  if (role === "owner" && userRole !== "owner") {
    return NextResponse.json(
      { error: "Forbidden: Maintainers cannot assign the owner role" },
      { status: 403 }
    );
  }

  try {
    // 1. Verify organization exists and fetch name for email template
    const [org] = await db
      .select({ id: orgs.id, name: orgs.name })
      .from(orgs)
      .where(and(eq(orgs.id, orgId), isNull(orgs.deletedAt)))
      .limit(1);

    if (!org) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    // 2. Check if user with this email is already an active member of this org
    const [existingMember] = await db
      .select({ id: orgMemberships.id })
      .from(orgMemberships)
      .innerJoin(users, eq(orgMemberships.userId, users.id))
      .where(and(eq(orgMemberships.orgId, orgId), sql`lower(${users.email}) = ${email}`))
      .limit(1);

    if (existingMember) {
      return NextResponse.json(
        { error: "User is already a member of this organization" },
        { status: 409 }
      );
    }

    // 3. Generate cryptographic invite token and 7-day expiration
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    // 4. Upsert into org_invites on conflict (org_id, email)
    const invite = await db.transaction(async (tx) => {
      const [pendingInvite] = await tx
        .insert(orgInvites)
        .values({
          orgId,
          email,
          role,
          token,
          expiresAt,
        })
        .onConflictDoUpdate({
          target: [orgInvites.orgId, orgInvites.email],
          // Check the existing invitation atomically when handling a conflict.
          setWhere: userRole === "owner" ? undefined : ne(orgInvites.role, "owner"),
          set: {
            token,
            role,
            expiresAt,
            createdAt: new Date(),
          },
        })
        .returning();

      if (!pendingInvite) return undefined;

      try {
        const result = await sendInviteEmail(email, org.name, token);
        if (result.success) return pendingInvite;
      } catch {
        console.error("[Organization Invites] Unexpected email dispatch failure");
      }

      // Throw inside the transaction so the upsert rolls back before reporting failure.
      throw new InviteDeliveryError();
    });

    if (!invite) {
      return NextResponse.json(
        { error: "Forbidden: Only owners can replace owner invitations" },
        { status: 403 }
      );
    }

    // 5. Record the invitation after it commits
    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "member.invited",
      targetType: "user",
      targetId: invite.id,
      metadata: { email, role },
    });

    return NextResponse.json(
      {
        id: invite.id,
        orgId: invite.orgId,
        email: invite.email,
        role: invite.role,
        token: invite.token,
        expiresAt: invite.expiresAt,
        expires_at: invite.expiresAt,
        createdAt: invite.createdAt,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof InviteDeliveryError) {
      return NextResponse.json({ error: "Failed to send invitation email" }, { status: 502 });
    }

    return NextResponse.json(
      { error: "Failed to create invitation due to an internal error" },
      { status: 500 }
    );
  }
});

/**
 * GET /api/orgs/[orgId]/invites
 * Protected with `withRole('maintainer')` (accessible to maintainers and owners).
 *
 * Lists pending invitations visible to the caller. Only owners can view owner invitations.
 * Computes derived boolean `is_expired` based on current time vs `expires_at`.
 */
export const GET = withRole("maintainer", async (_req: NextRequest, { orgId, userRole }) => {
  try {
    const invites = await db
      .select({
        id: orgInvites.id,
        orgId: orgInvites.orgId,
        email: orgInvites.email,
        role: orgInvites.role,
        token: orgInvites.token,
        expiresAt: orgInvites.expiresAt,
        createdAt: orgInvites.createdAt,
      })
      .from(orgInvites)
      .where(
        and(
          eq(orgInvites.orgId, orgId),
          userRole === "owner" ? undefined : ne(orgInvites.role, "owner")
        )
      );

    const now = new Date();
    const responseData = invites.map((invite) => ({
      id: invite.id,
      orgId: invite.orgId,
      email: invite.email,
      role: invite.role,
      token: invite.token,
      expiresAt: invite.expiresAt,
      expires_at: invite.expiresAt,
      createdAt: invite.createdAt,
      is_expired: new Date(invite.expiresAt) < now,
    }));

    return NextResponse.json(responseData, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Failed to retrieve invitations due to an internal error" },
      { status: 500 }
    );
  }
});
