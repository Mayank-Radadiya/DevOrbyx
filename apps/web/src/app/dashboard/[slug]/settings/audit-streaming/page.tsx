import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import {
  Building2,
  ChevronLeft,
  Radio,
  Settings,
  Shield,
  Lock,
  Sparkles,
  ArrowRight,
} from "lucide-react";
import { db, orgs, orgMemberships, auditDestinations, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import {
  maskToken,
  type SerializedSafeAuditDestination,
} from "@/lib/validations/audit-destination";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TableSkeleton } from "@/components/settings/table-skeleton";
import { AuditStreamingTable } from "@/components/audit-streaming/audit-streaming-table";

export const dynamic = "force-dynamic";

interface AuditStreamingPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: AuditStreamingPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Audit Log Streaming (SIEM) | ${slug} | DevOrbyx`,
    description: `Configure real-time audit log streaming to SIEM providers for ${slug} on DevOrbyx.`,
  };
}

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

export function EnterprisePaywallCard({ orgSlug }: { orgSlug: string }) {
  return (
    <Card
      className="border-border/80 shadow-md overflow-hidden relative"
      data-testid="enterprise-paywall-card"
    >
      <div className="absolute top-0 right-0 h-40 w-40 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent rounded-bl-full pointer-events-none" />

      <CardHeader className="pb-4">
        <div className="flex items-center gap-2">
          <Badge variant="default" className="gap-1 px-2.5 py-0.5 text-xs font-semibold">
            <Sparkles className="size-3" />
            <span>Enterprise Feature</span>
          </Badge>
        </div>
        <CardTitle className="text-xl font-bold pt-2">
          Real-Time Audit Log Streaming (SIEM Integration)
        </CardTitle>
        <CardDescription className="text-sm max-w-2xl pt-1">
          Stream DevOrbyx audit logs in real-time to your Security Information and Event Management
          (SIEM) tools including Datadog, Splunk HTTP Event Collector (HEC), or custom HTTPS
          webhooks.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-lg border border-border/60 bg-muted/20 p-4 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
              <Lock className="size-4 text-emerald-500" />
              <span>AES-256-GCM Encryption</span>
            </div>
            <p className="text-xs text-muted-foreground">
              All customer API keys and ingest tokens are securely encrypted at rest. Tokens are
              masked upon saving.
            </p>
          </div>

          <div className="rounded-lg border border-border/60 bg-muted/20 p-4 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
              <Radio className="size-4 text-primary" />
              <span>Event-Driven Delivery</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Asynchronous event delivery powered by Temporal ensures zero latency overhead on main
              platform requests.
            </p>
          </div>

          <div className="rounded-lg border border-border/60 bg-muted/20 p-4 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
              <Shield className="size-4 text-indigo-500" />
              <span>Failover & Circuit Breaking</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Automatic retry with exponential backoff and safe destination pausing on
              authentication failures.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-lg bg-primary/5 border border-primary/20 p-4">
          <div className="space-y-1">
            <div className="font-semibold text-sm text-foreground">
              Ready to connect your enterprise SIEM?
            </div>
            <p className="text-xs text-muted-foreground">
              Upgrade your organization plan to Enterprise to unlock audit streaming and dedicated
              compliance features.
            </p>
          </div>

          <Link href={`/dashboard/${orgSlug}/settings/billing`}>
            <Button
              size="sm"
              className="gap-1.5 shrink-0"
              data-testid="upgrade-to-enterprise-button"
            >
              <span>Upgrade Plan</span>
              <ArrowRight className="size-3.5" />
            </Button>
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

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
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Page Header */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground text-sm">
            <span className="flex items-center gap-1.5 hover:text-foreground transition-colors">
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </span>
            <span>/</span>
            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Settings className="size-4" />
              <span>Settings</span>
            </Link>
            <span>/</span>
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Radio className="size-4 text-emerald-500" />
              <span>Audit Streaming (SIEM)</span>
            </span>
          </div>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                <span>Audit Log Streaming</span>
                {isEnterprise ? (
                  <Badge variant="default" className="text-xs font-normal">
                    Enterprise
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="text-xs font-normal">
                    {org.plan || "Free"}
                  </Badge>
                )}
              </h1>
              <p className="text-muted-foreground text-sm">
                Stream real-time security events to Splunk, Datadog, or custom SIEM HTTP endpoints.
              </p>
            </div>

            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <ChevronLeft className="size-3.5" />
              <span>Back to Settings</span>
            </Link>
          </div>
        </div>

        {/* Enterprise Paywall vs Configured Destinations */}
        {!isEnterprise ? (
          <EnterprisePaywallCard orgSlug={org.slug} />
        ) : (
          <Card className="border-border/80 shadow-sm">
            <CardHeader className="pb-4">
              <div className="flex items-center gap-2">
                <Radio className="text-primary size-5" />
                <CardTitle className="text-lg font-semibold">
                  Configured SIEM Destinations
                </CardTitle>
              </div>
              <CardDescription>
                Events (member logins, role modifications, repo synchronizations) are forwarded
                asynchronously to these endpoints as they occur.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Suspense fallback={<TableSkeleton columns={5} />}>
                <AuditStreamingSection orgId={org.id} orgSlug={org.slug} />
              </Suspense>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
