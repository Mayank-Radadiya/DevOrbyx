import { InviteLanding } from "@/components/invites/invite-landing";
import { eq } from "drizzle-orm";
import { db, orgInvites, orgs } from "@/db";
import { getServerSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

interface InvitePageProps {
  params: Promise<{ token: string }> | { token: string };
}

/** Looks up the invitation and determines whether the recipient can accept it. */
export default async function InviteAcceptancePage(props: InvitePageProps) {
  const resolvedParams = await Promise.resolve(props.params);
  const token = resolvedParams?.token || "";

  // 1. Query invitation and associated organization
  const [inviteWithOrg] = await db
    .select({
      email: orgInvites.email,
      role: orgInvites.role,
      expiresAt: orgInvites.expiresAt,
      orgName: orgs.name,
      orgSlug: orgs.slug,
    })
    .from(orgInvites)
    .innerJoin(orgs, eq(orgInvites.orgId, orgs.id))
    .where(eq(orgInvites.token, token))
    .limit(1);

  const isExpired = !inviteWithOrg || new Date(inviteWithOrg.expiresAt).getTime() < Date.now();

  // 2. Fetch authenticated session
  const session = await getServerSession();
  const currentUser = session?.user;

  return (
    <InviteLanding
      invite={isExpired ? null : inviteWithOrg}
      currentUser={currentUser && { email: currentUser.email }}
      token={token}
    />
  );
}
