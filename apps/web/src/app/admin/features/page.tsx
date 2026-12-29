import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, featureFlags, orgFeatureOverrides } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminPageHeading } from "@/components/admin/admin-page-heading";

import {
  GlobalFlagTable,
  OrganizationOverrideTable,
} from "@/components/features/feature-flag-tables";

import { toggleFeatureFlag, toggleOrgFeatureOverride } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Feature Previews | Admin",
  description: "Internal feature preview flags and per-org overrides.",
};

/**
 * Task 92 — internal Feature Preview admin.
 *
 * Gate: session user must be an `owner` of at least one organization (the
 * internal team's own admin organization). Non-owners get a 404 — this route
 * is intentionally unlinked and undiscoverable.
 */
export default async function AdminFeaturesPage() {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in?callbackUrl=/admin/features");
  }

  const memberships = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(eq(orgMemberships.userId, session.user.id));

  if (!memberships.some((m) => m.role === "owner")) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeading
        title="Feature Previews"
        description="Manage access to unreleased DevOrbyx features. Unknown flags are disabled, and organization overrides take precedence."
      />
      <Suspense
        fallback={
          <FeatureTableSkeleton
            label="Global Flags"
            announcement="Loading feature flags and organization overrides"
          />
        }
      >
        <GlobalFlags />
      </Suspense>
      <Suspense fallback={<FeatureTableSkeleton label="Org Overrides" />}>
        <OrganizationOverrides />
      </Suspense>
    </div>
  );
}

function FeatureTableSkeleton({ label, announcement }: { label: string; announcement?: string }) {
  return (
    <Card
      variant="outline"
      role="status"
      aria-label={announcement}
      className="space-y-4 bg-panel p-4 sm:p-6"
    >
      <span className="text-caption text-text-muted">Loading {label}…</span>
      <Skeleton aria-hidden="true" className="h-24 bg-surface motion-reduce:animate-none" />
    </Card>
  );
}

async function GlobalFlags() {
  const flags = await db.select().from(featureFlags).orderBy(asc(featureFlags.key));

  return <GlobalFlagTable flags={flags} toggleFlagAction={toggleFeatureFlag} />;
}

async function OrganizationOverrides() {
  const overrides = await db
    .select({
      featureKey: orgFeatureOverrides.featureKey,
      isEnabled: orgFeatureOverrides.isEnabled,
      orgId: orgs.id,
      orgName: orgs.name,
    })
    .from(orgFeatureOverrides)
    .innerJoin(orgs, eq(orgFeatureOverrides.orgId, orgs.id))
    .orderBy(desc(orgFeatureOverrides.featureKey), asc(orgs.name));

  return (
    <OrganizationOverrideTable
      overrides={overrides}
      toggleOverrideAction={toggleOrgFeatureOverride}
    />
  );
}
