import { EnterpriseSettingsPanel } from "@/components/settings/enterprise-settings-panel";
import { WorkspaceSettingsFrame } from "@/components/settings/workspace-settings-frame";
import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db, ipAllowlists, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { IpAllowlistManager, type IpAllowlistRule } from "./ip-allowlist-manager";

export const dynamic = "force-dynamic";

interface SecuritySettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: SecuritySettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Security | ${slug}`,
    description: `Network access restrictions for ${slug} on DevOrbyx.`,
  };
}

/**
 * Task 119 — Organization IP allowlisting (Enterprise feature).
 *
 * Gates (defense in depth — the API routes enforce the same rules):
 * 1. Owner-only: only owners may view or change network restrictions.
 * 2. Enterprise tier: the org must be on the enterprise plan.
 */
export default async function SecuritySettingsPage({ params }: SecuritySettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/security`);
  }

  // 1. Fetch organization details
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
      plan: orgs.plan,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Check current user's membership
  const [userMembership] = await db
    .select({
      role: orgMemberships.role,
    })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  const currentUserRole = userMembership.role as OrgRole;

  // 3. Owner gate
  if (currentUserRole !== "owner") {
    redirect(`/dashboard/${org.slug}/settings`);
  }

  // 4. Enterprise tier gate
  const isEnterprise = org.plan === "enterprise";

  let initialRules: IpAllowlistRule[] = [];
  if (isEnterprise) {
    const rows = await db
      .select({
        id: ipAllowlists.id,
        cidrBlock: ipAllowlists.cidrBlock,
        description: ipAllowlists.description,
        createdAt: ipAllowlists.createdAt,
      })
      .from(ipAllowlists)
      .where(eq(ipAllowlists.orgId, org.id))
      .orderBy(desc(ipAllowlists.createdAt));

    initialRules = rows.map((row) => ({
      id: row.id,
      cidrBlock: row.cidrBlock,
      description: row.description,
      createdAt: new Date(row.createdAt).toISOString(),
    }));
  }

  return (
    <WorkspaceSettingsFrame
      org={org}
      path="security"
      role={currentUserRole}
    >
      {isEnterprise ? (
        <IpAllowlistManager orgId={org.id} initialRules={initialRules} />
      ) : (
        <EnterpriseSettingsPanel feature="security" orgSlug={org.slug} />
      )}
    </WorkspaceSettingsFrame>
  );
}
