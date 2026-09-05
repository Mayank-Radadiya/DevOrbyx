import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { Database } from "lucide-react";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { getOrgFootprint } from "@/lib/footprint";
import { DataRetentionPanel } from "@/components/settings/data-retention-panel";

export const dynamic = "force-dynamic";

interface DataSettingsPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: DataSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Data & Retention | ${slug} | DevOrbit` };
}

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
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Database className="text-primary size-5" /> Data &amp; Retention
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Transparent view of your organization&apos;s data footprint on DevOrbit, plus the manual
          purge control for organization owners.
        </p>
        {currentUserRole === "owner" && (
          <p className="mt-2 inline-block rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-xs text-amber-700 dark:text-amber-400">
            Owner-only purge control below
          </p>
        )}
      </div>

      <DataRetentionPanel
        orgId={org.id}
        orgSlug={org.slug}
        currentUserRole={currentUserRole}
        initialFootprint={footprint}
      />
    </div>
  );
}
