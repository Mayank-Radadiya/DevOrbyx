import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, webhooks, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import type { SerializedSafeWebhook } from "@/lib/validations/webhook";
import { WebhookList } from "@/components/webhooks/webhook-list";
import { AuditSettingsTableSkeleton, WEBHOOK_COLUMNS } from "@/components/audit/settings-table";

import { AuditSettingsPanel, AuditSettingsScreen } from "@/components/audit/settings-screen";

export const dynamic = "force-dynamic";

interface WebhooksSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

/** Builds the DevOrbyx title and description for this settings route. */
export async function generateMetadata({ params }: WebhooksSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Webhooks | ${slug} | DevOrbyx`,
    description: `Manage outbound webhook endpoints and delivery history for ${slug} on DevOrbyx.`,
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

/** Renders this settings route after checking organization membership and role. */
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
    <AuditSettingsScreen
      title="Outbound Webhooks"
      description="Deliver signed event payloads to external systems and review delivery attempts."
      settingsHref={`/dashboard/${org.slug}/settings`}
    >
      <AuditSettingsPanel title="Configured endpoints">
        <Suspense
          fallback={
            <AuditSettingsTableSkeleton
              withToolbar
              columns={WEBHOOK_COLUMNS}
              label="Loading webhook endpoints…"
            />
          }
        >
          <WebhooksSection orgId={org.id} />
        </Suspense>
      </AuditSettingsPanel>
    </AuditSettingsScreen>
  );
}
