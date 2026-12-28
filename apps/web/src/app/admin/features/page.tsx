import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, featureFlags, orgFeatureOverrides } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminPageHeading } from "@/components/admin/admin-page-heading";
import { AdminTable } from "@/components/admin/admin-table";
import { FeatureToggleSwitch } from "@/components/features/feature-toggle-switch";
import { toggleFeatureFlag, toggleOrgFeatureOverride } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Feature Previews | Admin | DevOrbyx",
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
      <Suspense fallback={<FeatureTablesSkeleton />}>
        <FeatureTables />
      </Suspense>
    </div>
  );
}

function FeatureTablesSkeleton() {
  return (
    <div role="status" className="space-y-6">
      <span className="sr-only">Loading feature flags and organization overrides</span>
      <div aria-hidden="true" className="space-y-6">
        {["Global Flags", "Org Overrides"].map((label) => (
          <Card key={label} className="space-y-4 p-4 sm:p-6">
            <p className="font-semibold">{label}</p>
            <Skeleton className="h-4 w-3/4 max-w-sm bg-background motion-reduce:animate-none" />
            <Skeleton className="h-24 bg-background motion-reduce:animate-none" />
          </Card>
        ))}
      </div>
    </div>
  );
}

async function FeatureTables() {
  const [flags, overrides] = await Promise.all([
    db.select().from(featureFlags).orderBy(asc(featureFlags.key)),
    db
      .select({
        featureKey: orgFeatureOverrides.featureKey,
        isEnabled: orgFeatureOverrides.isEnabled,
        orgId: orgs.id,
        orgName: orgs.name,
      })
      .from(orgFeatureOverrides)
      .innerJoin(orgs, eq(orgFeatureOverrides.orgId, orgs.id))
      .orderBy(desc(orgFeatureOverrides.featureKey), asc(orgs.name)),
  ]);

  return (
    <div className="min-w-0 space-y-6">
      <Card>
        <CardHeader className="pb-4">
          <CardTitle role="heading" aria-level={2} className="text-lg">
            Global Flags
          </CardTitle>
          <CardDescription>
            Default state for every organization unless an override exists below.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {flags.length === 0 ? (
            <EmptyState
              heading="h3"
              title="No feature flags registered yet."
              description="Flags appear here when they are registered for the platform."
            />
          ) : (
            <AdminTable label="Global Flags" className="min-w-xl">
              <TableHeader className="bg-background">
                <TableRow>
                  <TableHead>Key</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Enabled</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {flags.map((flag) => (
                  <TableRow key={flag.key}>
                    <TableCell className="font-mono text-sm">{flag.key}</TableCell>
                    <TableCell className="whitespace-normal text-sm leading-snug text-muted-foreground">
                      {flag.description ?? "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={flag.isEnabled ? "success" : "secondary"}>
                        {flag.isEnabled ? "on" : "off"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <FeatureToggleSwitch
                        checked={flag.isEnabled}
                        ariaLabel={`Toggle feature flag ${flag.key}`}
                        toggleAction={toggleFeatureFlag.bind(null, flag.key)}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </AdminTable>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-4">
          <CardTitle role="heading" aria-level={2} className="text-lg">
            Org Overrides
          </CardTitle>
          <CardDescription>
            Per-organization opt-ins that take precedence over the global flag value.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {overrides.length === 0 ? (
            <EmptyState
              heading="h3"
              title="No organization overrides configured."
              description="Organizations use the global flag settings until an override exists."
            />
          ) : (
            <AdminTable label="Org Overrides" className="min-w-lg">
              <TableHeader className="bg-background">
                <TableRow>
                  <TableHead>Organization</TableHead>
                  <TableHead>Feature</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Enabled</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overrides.map((o) => (
                  <TableRow key={`${o.orgId}:${o.featureKey}`}>
                    <TableCell className="text-sm">{o.orgName}</TableCell>
                    <TableCell className="font-mono text-sm">{o.featureKey}</TableCell>
                    <TableCell>
                      <Badge variant={o.isEnabled ? "success" : "secondary"}>
                        {o.isEnabled ? "opted-in" : "opted-out"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <FeatureToggleSwitch
                        checked={o.isEnabled}
                        ariaLabel={`Toggle ${o.featureKey} for ${o.orgName} (${o.orgId})`}
                        toggleAction={toggleOrgFeatureOverride.bind(null, o.featureKey, o.orgId)}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </AdminTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
