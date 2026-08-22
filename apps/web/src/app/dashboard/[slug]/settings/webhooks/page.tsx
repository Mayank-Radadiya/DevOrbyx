import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { Building2, ChevronLeft, Settings, Webhook } from "lucide-react";
import { db, orgs, orgMemberships, webhooks, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import type { SerializedSafeWebhook } from "@/lib/validations/webhook";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { WebhookList } from "@/components/webhooks/webhook-list";
import { TableSkeleton } from "@/components/settings/table-skeleton";

export const dynamic = "force-dynamic";

interface WebhooksSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: WebhooksSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Webhooks | ${slug} | DevOrbit`,
    description: `Manage outbound webhook endpoints and delivery history for ${slug} on DevOrbit.`,
  };
}

/**
 * Task 97 — webhook fetch isolated behind its own Suspense boundary.
 * Server-renders configured endpoints; signing secrets are never selected.
 */
export async function WebhooksSection({ orgId }: { orgId: string }): Promise<React.ReactElement> {
  const rawRows = await db
    .select({
      id: webhooks.id,
      orgId: webhooks.orgId,
      url: webhooks.url,
      events: webhooks.events,
      isActive: webhooks.isActive,
      createdAt: webhooks.createdAt,
    })
    .from(webhooks)
    .where(eq(webhooks.orgId, orgId))
    .orderBy(asc(webhooks.createdAt));

  const initialWebhooks: SerializedSafeWebhook[] = rawRows.map((row) => ({
    id: row.id,
    orgId: row.orgId,
    url: row.url,
    events: row.events ?? [],
    isActive: row.isActive,
    createdAt: new Date(row.createdAt).toISOString(),
  }));

  return <WebhookList orgId={orgId} initialWebhooks={initialWebhooks} />;
}

export default async function WebhooksSettingsPage({ params }: WebhooksSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/webhooks`);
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

  // 3. Maintainer+ gate — webhooks are a data exfiltration vector, so viewers
  //    and contributors never reach this surface (API enforces the same rule).
  if (!hasRequiredRole(currentUserRole, "maintainer")) {
    redirect(`/dashboard/${org.slug}/settings`);
  }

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
              <Webhook className="size-4" />
              <span>Webhooks</span>
            </span>
          </div>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                <span>Outbound Webhooks</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {org.slug}
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm">
                Deliver signed event payloads to external systems from {org.name}.
              </p>
            </div>

            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <ChevronLeft className="size-3.5" />
              <span>Back to Organization Settings</span>
            </Link>
          </div>
        </div>

        {/* Configured Endpoints Card */}
        <Card className="border-border/80 shadow-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center gap-2">
              <Webhook className="text-primary size-5" />
              <CardTitle className="text-lg font-semibold">Configured Endpoints</CardTitle>
            </div>
            <CardDescription>
              Registered outbound URLs, their subscribed events, and recent delivery history.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<TableSkeleton columns={4} />}>
              <WebhooksSection orgId={org.id} />
            </Suspense>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
