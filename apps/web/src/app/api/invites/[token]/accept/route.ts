import { NextResponse, type NextRequest } from "next/server";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db, orgInvites, orgMemberships, orgs } from "@/db";
import { logAuditAction } from "@/lib/audit-logger";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { invalidateUserMembershipsCache } from "@/lib/rbac";

export const dynamic = "force-dynamic";

type RouteParams = {
  params: Promise<{ token: string }> | { token: string };
};

/**
 * POST /api/invites/[token]/accept
 *
 * Consumes an invitation token and adds the authenticated user to the organization.
 *
 * Security & Integrity Guarantees:
 * 1. Authentication Required: User must be logged in (401 Unauthorized if missing).
 * 2. Token Validation: Token must exist in org_invites and not be expired (404/410 if invalid).
 * 3. Strict Email Binding Check: Authenticated session email must match invite email (403 Forbidden).
 * 4. Atomic Execution: Membership creation and invitation deletion execute within a single Drizzle transaction.
 * 5. Already a Member Edge Case: Gracefully handles unique constraint on (org_id, user_id) without crashing.
 */
export async function POST(req: NextRequest, routeProps: RouteParams) {
  try {
    // 1. Require authenticated user
    const { user } = await requireUser(req);
    if (!user.emailVerified) {
      return NextResponse.json(
        { error: "Verify your email before accepting an invitation" },
        { status: 403 }
      );
    }

    // 2. Resolve token parameter
    const resolvedParams = await Promise.resolve(routeProps.params);
    const token = resolvedParams?.token;

    if (!token || typeof token !== "string" || token.trim() === "") {
      return NextResponse.json({ error: "Invalid invitation token" }, { status: 400 });
    }

    // 3. Wrap database operations in a transaction
    const result = await db.transaction(async (tx) => {
      // Step A: Retrieve pending invite by token
      const [invite] = await tx
        .select()
        .from(orgInvites)
        .where(eq(orgInvites.token, token))
        .limit(1);

      if (!invite) {
        return {
          error: "Invitation not found or already accepted",
          status: 404,
        };
      }

      // Step B: Check expiration
      if (new Date(invite.expiresAt).getTime() < Date.now()) {
        return {
          error: "Invitation has expired",
          status: 410,
        };
      }

      // Step C: Strict Email Matching Check (Security Constraint)
      const inviteEmail = invite.email.toLowerCase().trim();
      const userEmail = (user.email || "").toLowerCase().trim();

      if (inviteEmail !== userEmail) {
        return {
          error: "Forbidden: Authenticated email does not match invitation recipient",
          status: 403,
        };
      }

      // Keep the org active until the invitation and membership changes commit.
      const [org] = await tx
        .select({
          id: orgs.id,
          slug: orgs.slug,
        })
        .from(orgs)
        .where(and(eq(orgs.id, invite.orgId), isNull(orgs.deletedAt)))
        .for("share");

      if (!org) {
        return {
          error: "Organization not found",
          status: 404,
        };
      }

      // A prior revoke or concurrent accept must win before any membership write.
      const [claimedInvite] = await tx
        .delete(orgInvites)
        .where(
          and(
            eq(orgInvites.token, token),
            eq(orgInvites.orgId, org.id),
            eq(orgInvites.email, invite.email),
            gt(orgInvites.expiresAt, sql`clock_timestamp()`)
          )
        )
        .returning({ role: orgInvites.role });

      if (!claimedInvite) {
        return { error: "Invitation not found or already accepted", status: 404 };
      }

      // Step E: Insert into orgMemberships (handling existing membership gracefully)
      await tx
        .insert(orgMemberships)
        .values({
          orgId: invite.orgId,
          userId: user.id,
          role: claimedInvite.role,
        })
        .onConflictDoNothing({
          target: [orgMemberships.orgId, orgMemberships.userId],
        });

      return {
        success: true,
        message: "Invitation accepted successfully",
        slug: org.slug,
        orgId: org.id,
        role: claimedInvite.role,
        status: 200,
      };
    });

    if ("error" in result && result.error) {
      return NextResponse.json({ error: result.error }, { status: result.status || 400 });
    }

    // Record audit log
    if (result.orgId) {
      await logAuditAction({
        orgId: result.orgId,
        actorId: user.id,
        action: "member.joined",
        targetType: "user",
        targetId: user.id,
        metadata: {
          role: result.role,
          email: user.email,
        },
      });

      // Refresh the joiner's cached memberships so the new org appears instantly
      await invalidateUserMembershipsCache(user.id);
    }

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }

    console.error("[invites/accept] processing failed", error);
    return NextResponse.json({ error: "Failed to accept invitation" }, { status: 500 });
  }
}
