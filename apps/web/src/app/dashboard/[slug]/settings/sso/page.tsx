import { EnterpriseSettingsPanel } from "@/components/settings/enterprise-settings-panel";
import { WorkspaceSettingsFrame } from "@/components/settings/workspace-settings-frame";
import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { getSpConfig, listConnections, type PublicSsoConnection } from "@/lib/sso/connections";
import { Badge } from "@/components/ui/badge";
import { SSOConfiguration } from "@/components/settings/sso-configuration";

export const dynamic = "force-dynamic";

interface SsoSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: SsoSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Single Sign-On | ${slug}`,
    description: `Configure SAML and OIDC Single Sign-On for ${slug} on DevOrbyx.`,
  };
}

export default async function SsoSettingsPage({ params }: SsoSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/sso`);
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
  let connections: PublicSsoConnection[] = [];
  let spConfig = { acsUrl: "", entityId: "", baseUrl: "" };

  if (isEnterprise) {
    [connections, spConfig] = await Promise.all([listConnections(org.id), getSpConfig()]);
  }

  return (
    <WorkspaceSettingsFrame
      org={org}
      path="sso"
      role={currentUserRole}
      testId="sso-settings-page"
      status={
        <Badge variant={isEnterprise ? "default" : "secondary"}>
          {isEnterprise ? "Enterprise" : "Upgrade Required"}
        </Badge>
      }
    >
      {!isEnterprise ? (
        <EnterpriseSettingsPanel feature="sso" orgSlug={org.slug} />
      ) : (
        <SSOConfiguration
          orgId={org.id}
          orgSlug={org.slug}
          initialConnections={connections}
          spConfig={spConfig}
        />
      )}
    </WorkspaceSettingsFrame>
  );
}
