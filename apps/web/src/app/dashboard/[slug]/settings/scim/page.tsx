import { EnterpriseSettingsPanel } from "@/components/settings/enterprise-settings-panel";
import { WorkspaceSettingsFrame } from "@/components/settings/workspace-settings-frame";
import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { getScimBaseUrl, getScimTokenForOrg } from "@/lib/scim";
import { Badge } from "@/components/ui/badge";
import { ScimConfig } from "@/components/settings/scim-config";

export const dynamic = "force-dynamic";

interface ScimSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: ScimSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `SCIM 2.0 Directory Sync | ${slug}`,
    description: `Configure SCIM 2.0 automated user provisioning and directory sync for ${slug} on DevOrbyx.`,
  };
}

export default async function ScimSettingsPage({ params }: ScimSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/scim`);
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

  // 2. Check current user's membership and active role (Must be owner)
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
  if (currentUserRole !== "owner") {
    redirect(`/dashboard/${org.slug}/settings`);
  }

  const isEnterprise = org.plan === "enterprise";
  const token = isEnterprise ? await getScimTokenForOrg(org.id) : null;
  const baseUrl = `${getScimBaseUrl()}/api/scim/v2/${org.id}`;

  return (
    <WorkspaceSettingsFrame
      org={org}
      path="scim"
      role={currentUserRole}
      testId="scim-settings-page"
      status={
        <Badge variant={isEnterprise ? "default" : "secondary"}>
          {isEnterprise ? "Enterprise" : "Upgrade Required"}
        </Badge>
      }
    >
      {!isEnterprise ? (
        <EnterpriseSettingsPanel feature="scim" orgSlug={org.slug} />
      ) : (
        <ScimConfig orgId={org.id} orgSlug={org.slug} initialToken={token} baseUrl={baseUrl} />
      )}
    </WorkspaceSettingsFrame>
  );
}
