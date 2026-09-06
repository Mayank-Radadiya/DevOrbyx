import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { withAuth } from "@/lib/auth";
import { getCurrentLegalVersion } from "@/lib/legal";

export const dynamic = "force-dynamic";

/**
 * POST /api/users/me/consent
 *
 * Records explicit acceptance of the Terms of Service and Privacy Policy
 * for the authenticated user.
 */
export const POST = withAuth(async (req: NextRequest, { user }) => {
  let body: { tosAccepted?: boolean; privacyAccepted?: boolean } = {};
  try {
    const json = await req.json();
    if (typeof json === "object" && json !== null) {
      body = json;
    }
  } catch {
    // Body is optional for standard consent submission
  }

  // If explicit flags are provided in the payload, verify both are accepted
  if (body.tosAccepted === false || body.privacyAccepted === false) {
    return NextResponse.json(
      { error: "Both Terms of Service and Privacy Policy must be accepted" },
      { status: 400 }
    );
  }

  const currentVersion = getCurrentLegalVersion();
  const now = new Date();

  try {
    await db
      .update(users)
      .set({
        tosAcceptedAt: now,
        privacyAcceptedAt: now,
        legalDocumentVersion: currentVersion,
        updatedAt: now,
      })
      .where(eq(users.id, user.id));

    return NextResponse.json({
      success: true,
      legalDocumentVersion: currentVersion,
      tosAcceptedAt: now.toISOString(),
      privacyAcceptedAt: now.toISOString(),
    });
  } catch {
    return NextResponse.json({ error: "Failed to update legal consent status" }, { status: 500 });
  }
});

/**
 * GET /api/users/me/consent
 *
 * Retrieves the legal agreement acceptance status for the authenticated user.
 */
export const GET = withAuth(async (_req: NextRequest, { user }) => {
  try {
    const [row] = await db
      .select({
        tosAcceptedAt: users.tosAcceptedAt,
        privacyAcceptedAt: users.privacyAcceptedAt,
        legalDocumentVersion: users.legalDocumentVersion,
      })
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);

    const currentVersion = getCurrentLegalVersion();
    const hasAccepted = Boolean(
      row?.legalDocumentVersion && row.legalDocumentVersion === currentVersion
    );

    return NextResponse.json({
      legalDocumentVersion: row?.legalDocumentVersion ?? null,
      tosAcceptedAt: row?.tosAcceptedAt ?? null,
      privacyAcceptedAt: row?.privacyAcceptedAt ?? null,
      currentLegalVersion: currentVersion,
      hasAccepted,
    });
  } catch {
    return NextResponse.json({ error: "Failed to retrieve legal consent status" }, { status: 500 });
  }
});
