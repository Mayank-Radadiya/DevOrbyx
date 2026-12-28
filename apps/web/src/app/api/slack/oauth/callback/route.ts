import { NextResponse, type NextRequest } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db, orgs, slackInstallations } from "@/db";
import { verifySlackState } from "@/lib/slack/state";
import { exchangeCodeForToken } from "@/lib/slack/client";
import { encrypt } from "@/lib/encryption";
import { checkPermission } from "@/lib/rbac";
import { logAuditAction } from "@/lib/audit-logger";

export const dynamic = "force-dynamic";

function appBaseUrl(req: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.BETTER_AUTH_URL;
  if (configured) return configured.replace(/\/$/, "");
  return new URL(req.url).origin;
}

/**
 * GET /api/slack/oauth/callback?code=...&state=...
 *
 * Slack redirects here (unauthenticated — no session). State signature is
 * verified FIRST; tampered state returns 400 before any Slack/DB call.
 * On success the encrypted bot token is upserted per org_id (reinstall-safe)
 * and the browser redirects to the org integrations settings page.
 */
export async function GET(req: NextRequest): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const code = params.get("code");
  const state = params.get("state");

  // 1. CSRF defense first — no Slack or DB touch on failure.
  const claims = await verifySlackState(state || "");
  if (!claims || !code) {
    return NextResponse.json({ error: "Invalid OAuth state" }, { status: 400 });
  }
  const { orgId, userId } = claims;

  if (!(await checkPermission(userId, orgId, "owner"))) {
    return NextResponse.json({ error: "Forbidden: Organization owner required" }, { status: 403 });
  }

  // 2. Exchange code for bot token.
  let oauth: { accessToken: string; teamId: string; teamName: string; botUserId: string };
  try {
    oauth = await exchangeCodeForToken(code);
  } catch (error) {
    console.error("[slack oauth callback] token exchange failed", error);
    return NextResponse.json({ error: "Slack authorization failed" }, { status: 502 });
  }

  // 3. Encrypt at rest — plaintext xoxb tokens never reach PostgreSQL.
  const botTokenEncrypted = encrypt(oauth.accessToken);

  try {
    const saved = await db.transaction(async (tx) => {
      // Commands and events identify their tenant by workspace. Serialize claims to that key.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`slack-workspace:${oauth.teamId}`}))`
      );
      const bindings = await tx
        .select({ orgId: slackInstallations.orgId })
        .from(slackInstallations)
        .where(eq(slackInstallations.teamId, oauth.teamId));
      if (bindings.some((binding) => binding.orgId !== orgId)) return false;
      await tx
        .insert(slackInstallations)
        .values({
          orgId,
          teamId: oauth.teamId,
          teamName: oauth.teamName,
          botUserId: oauth.botUserId,
          botTokenEncrypted,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: slackInstallations.orgId,
          set: {
            teamId: oauth.teamId,
            teamName: oauth.teamName,
            botUserId: oauth.botUserId,
            botTokenEncrypted,
            updatedAt: new Date(),
          },
        });
      return true;
    });
    if (!saved)
      return NextResponse.json({ error: "Slack workspace is already connected" }, { status: 409 });

    await logAuditAction({
      orgId,
      actorId: userId,
      action: "slack.install.upsert",
      targetType: "slack_installation",
      targetId: orgId,
      metadata: { teamId: oauth.teamId, teamName: oauth.teamName },
    });
  } catch (error) {
    console.error("[slack oauth callback] persistence failed", error);
    return NextResponse.json({ error: "Failed to save Slack installation" }, { status: 500 });
  }

  // 4. Redirect back to org integrations settings.
  let slug = "";
  try {
    const [org] = await db
      .select({ slug: orgs.slug })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);
    if (org?.slug) slug = org.slug;
  } catch {
    // Fall through to generic integrations path.
  }
  const dest = slug
    ? `${appBaseUrl(req)}/dashboard/${slug}/settings/integrations?slack=success`
    : `${appBaseUrl(req)}/dashboard?slack=success`;
  return NextResponse.redirect(dest);
}
