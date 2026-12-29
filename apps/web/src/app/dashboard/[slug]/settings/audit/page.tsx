import { WorkspaceSettingsFrame } from "@/components/settings/workspace-settings-frame";
import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { defaultAuditExportRange } from "@/components/audit/export-range";
import { AuditExportView } from "@/components/audit/audit-export-view";

import { AuditSettingsPanel } from "@/components/audit/settings-screen";

export const dynamic = "force-dynamic";

interface AuditExportPageProps {
  params: Promise<{
    slug: string;
  }>;
}

/** Builds the DevOrbyx title and description for this settings route. */
export async function generateMetadata({ params }: AuditExportPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Audit Export | ${slug}`,
    description: `Preview and export the audit ledger for ${slug} on DevOrbyx.`,
  };
}

/** Renders this settings route after checking organization membership and role. */
export default async function AuditExportPage({ params }: AuditExportPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/audit`);
  }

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

  // Owner-only: export API enforces the same rule — defense in depth.
  if (!hasRequiredRole(currentUserRole, "owner")) {
    redirect(`/dashboard/${org.slug}/settings`);
  }

  return (
    <WorkspaceSettingsFrame org={org} path="audit" role={currentUserRole}>
      <AuditSettingsPanel title="Export controls">
        <AuditExportView orgId={org.id} initialRange={defaultAuditExportRange()} />
      </AuditSettingsPanel>
    </WorkspaceSettingsFrame>
  );
}
