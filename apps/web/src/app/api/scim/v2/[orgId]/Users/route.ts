import crypto from "crypto";
import { z } from "zod";
import { type NextRequest } from "next/server";
import { and, asc, count, eq, gt, ilike, isNull, or, sql } from "drizzle-orm";
import { db, orgInvites, orgMemberships, users } from "@/db";
import {
  createScimError,
  createScimResponse,
  extractBearerToken,
  getScimBaseUrl,
  parseScimFilter,
  toScimUser,
  verifyScimToken,
  SCIM_LIST_RESPONSE_SCHEMA,
} from "@/lib/scim";
import { invalidateUserMembershipsCache } from "@/lib/rbac";
import {
  grantScimMembership,
  lockScimOrganization,
  removeScimMembership,
  scimRemovalError,
} from "@/lib/scim-memberships";
import { isSsoDomainApprovedForOrg } from "@/lib/sso/verified-domains";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{
    orgId: string;
  }>;
}

/**
 * GET /api/scim/v2/[orgId]/Users
 *
 * SCIM 2.0 User Search & Pagination endpoint.
 * Returns a paginated list of active users in the specified organization.
 */
export async function GET(req: NextRequest, { params }: RouteContext) {
  const { orgId } = await params;
  const rawToken = extractBearerToken(req);

  // 1. Authenticate & Authorize SCIM Bearer Token
  const auth = await verifyScimToken(rawToken, orgId);
  if (!auth.valid || !auth.org) {
    return createScimError(auth.statusCode || 401, auth.error || "Unauthorized");
  }

  const baseUrl = getScimBaseUrl(req);
  const searchParams = req.nextUrl.searchParams;

  // 2. SCIM Pagination parameters (1-indexed per RFC 7644)
  const rawStartIndex = Number.parseInt(searchParams.get("startIndex") || "1", 10);
  const startIndex = Number.isNaN(rawStartIndex) || rawStartIndex < 1 ? 1 : rawStartIndex;

  const rawCount = Number.parseInt(searchParams.get("count") || "100", 10);
  const itemsPerPage = Number.isNaN(rawCount) || rawCount < 0 ? 100 : Math.min(rawCount, 100);

  const rawFilter = searchParams.get("filter");
  const parsedFilter = parseScimFilter(rawFilter);

  try {
    // 3. Build query filters
    const conditions = [eq(orgMemberships.orgId, orgId), isNull(users.deletedAt)];

    if (parsedFilter) {
      if (parsedFilter.field === "email") {
        conditions.push(ilike(users.email, parsedFilter.value));
      } else if (parsedFilter.field === "userName") {
        conditions.push(
          or(
            ilike(users.email, parsedFilter.value),
            ilike(users.githubUsername, parsedFilter.value)
          )!
        );
      } else if (parsedFilter.field === "id") {
        conditions.push(eq(users.id, parsedFilter.value));
      }
    }

    const whereClause = and(...conditions);

    // 4. Query total matching count
    const [countResult] = await db
      .select({ total: count() })
      .from(orgMemberships)
      .innerJoin(users, eq(orgMemberships.userId, users.id))
      .where(whereClause);

    const totalResults = countResult?.total || 0;

    // 5. Query paginated results
    const offset = Math.max(0, startIndex - 1);
    const rows = await db
      .select({
        user: users,
        role: orgMemberships.role,
      })
      .from(orgMemberships)
      .innerJoin(users, eq(orgMemberships.userId, users.id))
      .where(whereClause)
      .orderBy(asc(users.createdAt))
      .limit(itemsPerPage)
      .offset(offset);

    const resources = rows.map((row) => toScimUser(row.user, orgId, baseUrl, true));

    return createScimResponse({
      schemas: [SCIM_LIST_RESPONSE_SCHEMA],
      totalResults,
      startIndex,
      itemsPerPage: resources.length,
      Resources: resources,
    });
  } catch {
    return createScimError(500, "Failed to retrieve SCIM users");
  }
}

const scimProvisioningSchema = z.object({
  userName: z.string().optional(),
  emails: z.array(z.object({ value: z.string(), primary: z.boolean().optional() })).optional(),
  name: z.object({ formatted: z.string().optional(), givenName: z.string().optional() }).optional(),
  displayName: z.string().optional(),
  active: z.boolean().optional(),
});

/**
 * POST /api/scim/v2/[orgId]/Users
 *
 * SCIM 2.0 User Provisioning endpoint.
 * Provisions a user in DevOrbit and assigns them to the organization with role "viewer".
 * Handles idempotent calls gracefully.
 */
export async function POST(req: NextRequest, { params }: RouteContext) {
  const { orgId } = await params;
  const rawToken = extractBearerToken(req);

  // 1. Authenticate & Authorize SCIM Bearer Token
  const auth = await verifyScimToken(rawToken, orgId);
  if (!auth.valid || !auth.org) {
    return createScimError(auth.statusCode || 401, auth.error || "Unauthorized");
  }

  const baseUrl = getScimBaseUrl(req);

  // 2. Parse and validate SCIM User payload
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return createScimError(400, "Invalid JSON payload in SCIM request");
  }

  const payload = scimProvisioningSchema.safeParse(body);
  if (!payload.success) return createScimError(400, "Invalid SCIM User payload", "invalidValue");

  const { userName, emails, name, displayName, active = true } = payload.data;
  const directoryEmail =
    emails?.find((email) => email.primary)?.value || emails?.[0]?.value || userName;
  const email = directoryEmail?.trim().toLowerCase();
  if (!email || !z.string().email().safeParse(email).success) {
    return createScimError(
      400,
      "Missing required SCIM field: userName or emails.value must contain a valid email address",
      "invalidValue"
    );
  }

  try {
    if (!active) {
      const [entry] = await db
        .select({ user: users })
        .from(orgMemberships)
        .innerJoin(users, eq(orgMemberships.userId, users.id))
        .where(
          and(eq(orgMemberships.orgId, orgId), eq(users.email, email), isNull(users.deletedAt))
        )
        .limit(1);

      if (!entry) return scimRemovalError("missing");

      const result = await removeScimMembership(orgId, entry.user.id);
      if (result !== "removed") return scimRemovalError(result);

      const resource = toScimUser(entry.user, orgId, baseUrl, false);
      return createScimResponse(resource, 201, { Location: resource.meta.location });
    }

    const result = await db.transaction(async (tx) => {
      if (!(await lockScimOrganization(tx, orgId))) {
        return { error: createScimError(404, "Organization not found") };
      }

      const matches = await tx
        .select()
        .from(users)
        .where(and(eq(sql`lower(${users.email})`, email), isNull(users.deletedAt)))
        .limit(2)
        .for("update");

      const denied = () => createScimError(403, "Account linking is not authorized");
      if (matches.length > 1) return { error: denied() };
      const [existingUser] = matches;

      if (existingUser) {
        const [membership] = await tx
          .select({ id: orgMemberships.id })
          .from(orgMemberships)
          .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, existingUser.id)))
          .for("share");
        if (membership) return { user: existingUser, joined: false };

        const domain = email.slice(email.lastIndexOf("@") + 1);
        if (!isSsoDomainApprovedForOrg(domain, orgId)) {
          const [invite] = await tx
            .select({ id: orgInvites.id })
            .from(orgInvites)
            .where(
              and(
                eq(orgInvites.orgId, orgId),
                eq(sql`lower(${orgInvites.email})`, email),
                gt(orgInvites.expiresAt, sql`now()`)
              )
            )
            .limit(1)
            .for("share");
          if (!invite) return { error: denied() };
        }

        await grantScimMembership(tx, orgId, existingUser.id);
        return { user: existingUser, joined: true };
      }

      const usernameSeed =
        name?.formatted?.trim() ||
        displayName?.trim() ||
        name?.givenName?.trim() ||
        email.split("@")[0];
      const baseUsername = usernameSeed.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 30);
      const uniqueSuffix = crypto.randomBytes(3).toString("hex");
      const githubUsername = `${baseUsername}_${uniqueSuffix}`.slice(0, 39);
      const githubId = `scim_${crypto.randomUUID()}`;

      const [user] = await tx
        .insert(users)
        .values({
          githubId,
          githubUsername,
          email,
          emailVerified: true,
        })
        .returning();
      await grantScimMembership(tx, orgId, user.id);
      return { user, joined: true };
    });

    if (result.error) return result.error;
    if (result.joined) await invalidateUserMembershipsCache(result.user.id);

    const resource = toScimUser(result.user, orgId, baseUrl);
    return createScimResponse(resource, 201, { Location: resource.meta.location });
  } catch {
    return createScimError(500, "Internal error provisioning user");
  }
}
