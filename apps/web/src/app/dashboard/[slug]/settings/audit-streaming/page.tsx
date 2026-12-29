import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { ArrowRight, Lock, Radio, Shield } from "lucide-react";
import { db, orgs, orgMemberships, auditDestinations, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import {
  maskToken,
  type SerializedSafeAuditDestination,
} from "@/lib/validations/audit-destination";
import { Card, CardHeader, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AuditSettingsTableSkeleton,
  AUDIT_STREAMING_COLUMNS,
} from "@/components/audit/settings-table";
import { AuditStreamingTable } from "@/components/audit-streaming/audit-streaming-table";

import { AuditSettingsPanel, AuditSettingsScreen } from "@/components/audit/settings-screen";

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
    title: `Audit Log Streaming (SIEM) | ${slug} | DevOrbyx`,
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

/** Shows the upgrade action for organizations without audit streaming. */
export function EnterprisePaywallCard({ orgSlug }: { orgSlug: string }) {
  return (
    <Card data-testid="enterprise-paywall-card">
      <CardHeader className="p-4 sm:p-6">
        <Badge variant="secondary" className="w-fit">
          Enterprise Feature
        </Badge>
        <h2 className="text-xl font-semibold">Real-Time Audit Log Streaming (SIEM Integration)</h2>
        <CardDescription className="max-w-prose">
          Stream DevOrbyx audit logs in real-time to your Security Information and Event Management
          (SIEM) tools including Datadog, Splunk HTTP Event Collector (HEC), or custom HTTPS
          webhooks.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6 px-4 pb-4 sm:px-6 sm:pb-6">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-2 rounded-xl border border-border bg-background p-4">
            <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
              <Lock aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span>AES-256-GCM Encryption</span>
            </div>
            <p className="text-xs text-muted-foreground">
              All customer API keys and ingest tokens are securely encrypted at rest. Tokens are
              masked upon saving.
            </p>
          </div>

          <div className="space-y-2 rounded-xl border border-border bg-background p-4">
            <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
              <Radio aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span>Event-Driven Delivery</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Asynchronous event delivery powered by Temporal ensures zero latency overhead on main
              platform requests.
            </p>
          </div>

          <div className="space-y-2 rounded-xl border border-border bg-background p-4">
            <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
              <Shield aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span>Failover & Circuit Breaking</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Automatic retry with exponential backoff and safe destination pausing on
              authentication failures.
            </p>
          </div>
        </div>

        <div className="flex flex-col items-start justify-between gap-4 border-t border-border pt-4 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="font-semibold text-sm text-foreground">
              Ready to connect your enterprise SIEM?
            </div>
            <p className="text-xs text-muted-foreground">
              Upgrade your organization plan to Enterprise to unlock audit streaming and dedicated
              compliance features.
            </p>
          </div>

          <Button
            render={<Link href={`/dashboard/${orgSlug}/settings/billing`} />}
            data-testid="upgrade-to-enterprise-button"
          >
            Upgrade Plan
            <ArrowRight aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </CardContent>
    </Card>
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
    <AuditSettingsScreen
      title="Audit Log Streaming"
      description="Stream real-time security events to Splunk, Datadog, or a custom HTTPS endpoint."
      settingsHref={`/dashboard/${org.slug}/settings`}
    >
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
    </AuditSettingsScreen>
  );
}
