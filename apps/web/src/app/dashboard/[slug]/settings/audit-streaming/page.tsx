import { EnterprisePaywallCard } from "@/components/audit-streaming/enterprise-paywall-card";
import { WorkspaceSettingsFrame } from "@/components/settings/workspace-settings-frame";
import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, auditDestinations, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import {
  maskToken,
  type SerializedSafeAuditDestination,
} from "@/lib/validations/audit-destination";
import {
  AuditSettingsTableSkeleton,
  AUDIT_STREAMING_COLUMNS,
} from "@/components/audit/settings-table";
import { AuditStreamingTable } from "@/components/audit-streaming/audit-streaming-table";

import { AuditSettingsPanel } from "@/components/audit/settings-screen";

export { EnterprisePaywallCard };

export const dynamic = "force-dynamic";

interface AuditStreamingPageProps {
  params: Promise<{
    slug: string;
  }>;
}

/** Builds the DevOrbyx title and description for this settings route. */
export async function generateMetadata({ params }: AuditStreamingPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Audit Log Streaming (SIEM) | ${slug}`,
    description: `Configure real-time audit log streaming to SIEM providers for ${slug} on DevOrbyx.`,
  };
}

/** Loads and masks the organization’s configured SIEM destinations. */
export async function AuditStreamingSection({
  orgId,
  orgSlug,
}: {
  orgId: string;
  orgSlug: string;
}): Promise<React.ReactElement> {
  const rawRows = await db
    .select({
      id: auditDestinations.id,
      orgId: auditDestinations.orgId,
      provider: auditDestinations.provider,
      endpointUrl: auditDestinations.endpointUrl,
      authToken: auditDestinations.authToken,
      isActive: auditDestinations.isActive,
      createdAt: auditDestinations.createdAt,
      updatedAt: auditDestinations.updatedAt,
    })
    .from(auditDestinations)
    .where(eq(auditDestinations.orgId, orgId))
    .orderBy(asc(auditDestinations.createdAt));

  const initialDestinations: SerializedSafeAuditDestination[] = rawRows.map((r) => ({
    id: r.id,
    orgId: r.orgId,
    provider: r.provider,
    endpointUrl: r.endpointUrl,
    authToken: maskToken(r.authToken),
    isActive: r.isActive,
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
  }));

  return (
    <AuditStreamingTable
      orgId={orgId}
      orgSlug={orgSlug}
      initialDestinations={initialDestinations}
    />
  );
}

/** Renders this settings route after checking organization membership and role. */
export default async function AuditStreamingPage({ params }: AuditStreamingPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/audit-streaming`);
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

  // 3. Owner role check (Defense-in-depth: SIEM configurations are strictly Owner-only)
  if (!hasRequiredRole(currentUserRole, "owner")) {
    redirect(`/dashboard/${org.slug}/settings`);
  }

  const isEnterprise = org.plan?.toLowerCase() === "enterprise";

  return (
    <WorkspaceSettingsFrame org={org} path="audit-streaming" role={currentUserRole}>
      {isEnterprise ? (
        <AuditSettingsPanel title="Configured SIEM destinations">
          <Suspense
            fallback={
              <AuditSettingsTableSkeleton
                withToolbar
                columns={AUDIT_STREAMING_COLUMNS}
                label="Loading SIEM destinations…"
              />
            }
          >
            <AuditStreamingSection orgId={org.id} orgSlug={org.slug} />
          </Suspense>
        </AuditSettingsPanel>
      ) : (
        <EnterprisePaywallCard orgSlug={org.slug} />
      )}
    </WorkspaceSettingsFrame>
  );
}
