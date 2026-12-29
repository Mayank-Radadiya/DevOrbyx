import { WorkspaceSettingsFrame } from "@/components/settings/workspace-settings-frame";
import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgMemberships, orgs, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { listOrgApiKeys } from "@/lib/api-auth";
import type { OrgApiKeyResponse } from "@/lib/validations/api-key";
import { ApiKeysManager } from "@/components/settings/api-keys-manager";

export const dynamic = "force-dynamic";

interface ApiKeysSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: ApiKeysSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `API Keys | ${slug}`,
    description: `Manage organization API keys for the public REST API of ${slug} on DevOrbyx.`,
  };
}

/** Displays organization API keys for authorized maintainers. */
export default async function ApiKeysSettingsPage({ params }: ApiKeysSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/developer/api-keys`);
  }

  // 1. Fetch organization details
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Check current user's membership and active role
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

  // 3. Maintainer+ gate — API keys grant headless API access, so viewers and
  //    contributors never reach this surface (API enforces the same rule).
  if (!hasRequiredRole(currentUserRole, "maintainer")) {
    redirect(`/dashboard/${org.slug}/settings`);
  }

  const keys = await listOrgApiKeys(org.id);
  const initialKeys: OrgApiKeyResponse[] = keys.map((key) => ({
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    scopes: key.scopes ?? [],
    expiresAt: key.expiresAt ? new Date(key.expiresAt).toISOString() : null,
    lastUsedAt: key.lastUsedAt ? new Date(key.lastUsedAt).toISOString() : null,
    createdAt: new Date(key.createdAt).toISOString(),
  }));

  return (
    <WorkspaceSettingsFrame org={org} path="developer/api-keys" role={currentUserRole}>
      <ApiKeysManager orgId={org.id} initialKeys={initialKeys} initialTime={Date.now()} />
    </WorkspaceSettingsFrame>
  );
}
