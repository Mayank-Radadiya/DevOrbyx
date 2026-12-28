import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { getOrgFootprint } from "@/lib/footprint";
import { BillingSettingsFrame } from "@/components/settings/billing-settings-frame";
import { DataRetentionPanel } from "@/components/settings/data-retention-panel";

export const dynamic = "force-dynamic";

interface DataSettingsPageProps {
  params: Promise<{ slug: string }>;
}

/** Names the workspace data retention route. */
export async function generateMetadata({ params }: DataSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Data & Retention | ${slug} | DevOrbyx` };
}

/** Shows the organization's data footprint and role-gated purge control. */
export default async function DataSettingsPage({ params }: DataSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/data`);
  }

  const [org] = await db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);
  if (!org) notFound();

  const [membership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!membership) {
    redirect("/dashboard");
  }

  const currentUserRole = membership.role as OrgRole;

  // Same gate as the settings root (Task 40): Owner/Maintainer only.
  if (!hasRequiredRole(currentUserRole, "maintainer")) {
    redirect(`/dashboard/${slug}`);
  }

  const footprint = await getOrgFootprint(org.id);

  return (
    <BillingSettingsFrame
      title="Data & Retention"
      description="Review your organization’s data footprint and retention policy on DevOrbyx."
      breadcrumb={{ org, current: "Data & Retention" }}
    >
      <DataRetentionPanel
        orgId={org.id}
        orgSlug={org.slug}
        currentUserRole={currentUserRole}
        initialFootprint={footprint}
      />
    </BillingSettingsFrame>
  );
}
