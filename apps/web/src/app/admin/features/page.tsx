import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { FlaskConical, ShieldCheck } from "lucide-react";
import { db, orgs, orgMemberships, featureFlags, orgFeatureOverrides } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FeatureToggleSwitch } from "@/components/features/feature-toggle-switch";
import { toggleFeatureFlag, toggleOrgFeatureOverride } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Feature Previews | Admin | DevOrbit",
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
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="border-border/60 flex flex-col gap-2 border-b pb-5">
          <h1 className="text-foreground flex items-center gap-2 text-2xl font-bold tracking-tight">
            <FlaskConical className="text-primary size-6" />
            <span>Feature Previews</span>
          </h1>
          <p className="text-muted-foreground text-sm">
            Internal toggles for unreleased functionality. Unknown flags resolve to disabled;
            per-org overrides win over the global value.
          </p>
        </div>

        <Card className="border-border/80 shadow-sm">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg font-semibold">Global Flags</CardTitle>
            <CardDescription>
              Default state for every organization unless an override exists below.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {flags.length === 0 ? (
              <p className="text-muted-foreground text-sm">No feature flags registered yet.</p>
            ) : (
              <Table>
                <TableHeader>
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
                      <TableCell className="text-muted-foreground text-sm">
                        {flag.description ?? "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant={flag.isEnabled ? "default" : "secondary"}>
                          {flag.isEnabled ? "on" : "off"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <FeatureToggleSwitch
                          checked={flag.isEnabled}
                          onToggle={(next) => toggleFeatureFlag(flag.key, next)}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="text-primary size-5" />
              <CardTitle className="text-lg font-semibold">Org Overrides</CardTitle>
            </div>
            <CardDescription>
              Per-organization opt-ins that take precedence over the global flag value.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {overrides.length === 0 ? (
              <p className="text-muted-foreground text-sm">No organization overrides configured.</p>
            ) : (
              <Table>
                <TableHeader>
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
                        <Badge variant={o.isEnabled ? "default" : "secondary"}>
                          {o.isEnabled ? "opted-in" : "opted-out"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <FeatureToggleSwitch
                          checked={o.isEnabled}
                          onToggle={(next) => toggleOrgFeatureOverride(o.featureKey, o.orgId, next)}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
