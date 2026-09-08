import { and, eq, isNull, sql } from "drizzle-orm";
import { orgMemberships, readDb, users, type OrgRole } from "@/db";
import { decrypt } from "@/lib/encryption";

/**
 * Shared Slack → DevOrbit identity bridge (Tasks 174/176).
 *
 * Slack carries no DevOrbit session, so the only trust anchor is the
 * workspace bot token: look up the clicker's email via `users.info`,
 * match it to a DevOrbit user, and return their org role. Returns null
 * when the clicker is unmapped — callers fail closed (403).
 */
export async function fetchSlackUserEmail(
  botToken: string,
  slackUserId: string
): Promise<string | null> {
  try {
    const res = await fetch(
      `https://slack.com/api/users.info?user=${encodeURIComponent(slackUserId)}`,
      { headers: { Authorization: `Bearer ${botToken}` } }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      user?: { profile?: { email?: string } };
    };
    if (data.ok && data.user?.profile?.email) {
      return data.user.profile.email.trim().toLowerCase();
    }
    return null;
  } catch {
    return null;
  }
}

export interface SlackMember {
  userId: string;
  role: OrgRole;
}

export async function resolveSlackUserToMember(args: {
  orgId: string;
  botTokenEncrypted: string;
  slackUserId: string;
}): Promise<SlackMember | null> {
  let email: string | null = null;
  try {
    const botToken = decrypt(args.botTokenEncrypted);
    if (botToken) email = await fetchSlackUserEmail(botToken, args.slackUserId);
  } catch {
    return null;
  }
  if (!email) return null;

  const [user] = await readDb
    .select({ id: users.id })
    .from(users)
    .where(and(eq(sql`lower(${users.email})`, email.toLowerCase()), isNull(users.deletedAt)))
    .limit(1);
  if (!user) return null;

  const [membership] = await readDb
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, args.orgId), eq(orgMemberships.userId, user.id)))
    .limit(1);
  if (!membership) return null;
  return { userId: user.id, role: membership.role };
}
