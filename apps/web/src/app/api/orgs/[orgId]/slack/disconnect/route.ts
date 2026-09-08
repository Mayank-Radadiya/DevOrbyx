import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, slackInstallations } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";

export const dynamic = "force-dynamic";

/** POST /api/orgs/[orgId]/slack/disconnect — remove workspace link (owner). */
export const POST = withRole("owner", async (_req: NextRequest, { orgId, user }) => {
  const [installation] = await db
    .select({ id: slackInstallations.id })
    .from(slackInstallations)
    .where(eq(slackInstallations.orgId, orgId))
    .limit(1);

  if (!installation) {
    return NextResponse.json(
      { error: "Slack is not connected for this organization" },
      { status: 404 }
    );
  }

  await db.delete(slackInstallations).where(eq(slackInstallations.id, installation.id));

  try {
    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "slack.disconnect",
      targetType: "slack_installation",
      targetId: orgId,
    });
  } catch {
    // Non-fatal: link already removed.
  }

  return NextResponse.json({ success: true }, { status: 200 });
});
