import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { ChevronLeft } from "lucide-react";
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
    title: `API Keys | ${slug} | DevOrbyx`,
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
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-8">
      <header className="space-y-3">
        <Link
          href={`/dashboard/${org.slug}/settings`}
          className="inline-flex items-center gap-1 rounded-md text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
          Back to Organization Settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Developer API Keys</h1>
        <p className="max-w-prose text-sm text-muted-foreground wrap-anywhere">
          Manage scoped credentials that let scripts and CI/CD pipelines access the DevOrbyx public
          REST API for {org.name}.
        </p>
      </header>
      <ApiKeysManager orgId={org.id} initialKeys={initialKeys} />
    </div>
  );
}
