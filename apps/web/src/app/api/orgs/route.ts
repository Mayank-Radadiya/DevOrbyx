import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, orgs, orgMemberships } from "@/db";
import { withAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Zod validation schema for organization creation.
 * Enforces URL-safe kebab-case slug formatting.
 */
export const createOrgSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Organization name must be at least 2 characters")
    .max(255, "Organization name must not exceed 255 characters"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, "Slug must be at least 2 characters")
    .max(64, "Slug must not exceed 64 characters")
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Slug must contain only lowercase alphanumeric characters and single hyphens (e.g. 'my-org')"
    ),
});

/**
 * POST /api/orgs
 * Creates a new organization in an atomic transaction and automatically assigns
 * the creating user as the 'owner'.
 */
export const POST = withAuth(async (req: NextRequest, { user }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = createOrgSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { name, slug } = parseResult.data;

  try {
    // Atomic transaction: create org + assign creator as owner
    const result = await db.transaction(async (tx) => {
      const [newOrg] = await tx
        .insert(orgs)
        .values({
          name,
          slug,
        })
        .returning();

      await tx.insert(orgMemberships).values({
        orgId: newOrg.id,
        userId: user.id,
        role: "owner",
      });

      return {
        ...newOrg,
        role: "owner" as const,
      };
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error: unknown) {
    // Catch PostgreSQL unique constraint violation (code 23505)
    const err = error as { code?: string; message?: string };
    if (err.code === "23505" || err.message?.includes("unique") || err.message?.includes("slug")) {
      return NextResponse.json(
        { error: "An organization with this slug already exists" },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { error: "Failed to create organization due to an internal error" },
      { status: 500 }
    );
  }
});

/**
 * GET /api/orgs
 * Lists all organizations the authenticated user belongs to, including their active role.
 */
export const GET = withAuth(async (_req: NextRequest, { user }) => {
  try {
    const userOrgs = await db
      .select({
        id: orgs.id,
        name: orgs.name,
        slug: orgs.slug,
        githubInstallationId: orgs.githubInstallationId,
        role: orgMemberships.role,
        createdAt: orgs.createdAt,
        updatedAt: orgs.updatedAt,
      })
      .from(orgMemberships)
      .innerJoin(orgs, eq(orgMemberships.orgId, orgs.id))
      .where(eq(orgMemberships.userId, user.id));

    return NextResponse.json(userOrgs, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Failed to retrieve organizations" }, { status: 500 });
  }
});
