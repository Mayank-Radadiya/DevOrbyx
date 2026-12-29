import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, users, auditLogs, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { AUDIT_LOG_PAGE_SIZE, type AuditLogEntry } from "@/lib/audit-logs";
import { AuditLogsTable } from "@/components/audit-logs/audit-table";
import { AuditSettingsTableSkeleton, AUDIT_LOG_COLUMNS } from "@/components/audit/settings-table";

import { AuditSettingsPanel, AuditSettingsScreen } from "@/components/audit/settings-screen";

export const dynamic = "force-dynamic";

interface AuditLogsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

/** Builds the DevOrbyx title and description for this settings route. */
export async function generateMetadata({ params }: AuditLogsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Audit Logs | ${slug} | DevOrbyx`,
    description: `Review the immutable audit trail of actions taken in ${slug} on DevOrbyx.`,
  };
}

/**
 * Task 86 — audit trail fetch isolated behind its own Suspense boundary.
 * Server-renders the first page (fetch limit+1 rows to derive hasMore
 * without a separate count query). Mirrors the API route's row shape.
 */
export async function AuditTrailSection({
  orgId,
  orgSlug,
  canExport = false,
}: {
  orgId: string;
  orgSlug: string;
  canExport?: boolean;
}): Promise<React.ReactElement> {
  const rawRows = await db
    .select({
      id: auditLogs.id,
      orgId: auditLogs.orgId,
      actorId: auditLogs.actorId,
      action: auditLogs.action,
      targetType: auditLogs.targetType,
      targetId: auditLogs.targetId,
      metadata: auditLogs.metadata,
      createdAt: auditLogs.createdAt,
      actor: {
        id: users.id,
        email: users.email,
        githubUsername: users.githubUsername,
        avatarUrl: users.avatarUrl,
      },
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.actorId, users.id))
    .where(eq(auditLogs.orgId, orgId))
    .orderBy(desc(auditLogs.createdAt))
    .limit(AUDIT_LOG_PAGE_SIZE + 1);

  const initialLogs: AuditLogEntry[] = rawRows.slice(0, AUDIT_LOG_PAGE_SIZE).map((r) => ({
    id: r.id,
    orgId: r.orgId,
    actorId: r.actorId,
    action: r.action,
    targetType: r.targetType,
    targetId: r.targetId,
    metadata: (r.metadata as Record<string, unknown> | null) ?? {},
    createdAt: new Date(r.createdAt).toISOString(),
    actor:
      r.actorId && r.actor?.id
        ? {
            id: r.actor.id,
            email: r.actor.email,
            name: r.actor.githubUsername,
            githubUsername: r.actor.githubUsername,
            avatarUrl: r.actor.avatarUrl,
          }
        : null,
  }));

  return (
    <AuditLogsTable
      orgId={orgId}
      orgSlug={orgSlug}
      initialLogs={initialLogs}
      initialHasMore={rawRows.length > AUDIT_LOG_PAGE_SIZE}
      canExport={canExport}
    />
  );
}

/** Renders this settings route after checking organization membership and role. */
export default async function AuditLogsSettingsPage({ params }: AuditLogsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/audit-logs`);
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

  // 3. Maintainer+ gate (API enforces the same rule — defense in depth)
  if (!hasRequiredRole(currentUserRole, "maintainer")) {
    redirect(`/dashboard/${org.slug}/settings`);
  }

  return (
    <AuditSettingsScreen
      title="Organization Audit Logs"
      description="Review the security-relevant actions recorded for the organization."
      settingsHref={`/dashboard/${org.slug}/settings`}
    >
      <AuditSettingsPanel title="Activity Trail">
        <Suspense
          fallback={
            <AuditSettingsTableSkeleton
              withToolbar
              columns={AUDIT_LOG_COLUMNS}
              label="Loading activity trail…"
            />
          }
        >
          <AuditTrailSection
            orgId={org.id}
            orgSlug={org.slug}
            canExport={currentUserRole === "owner"}
          />
        </Suspense>
      </AuditSettingsPanel>
    </AuditSettingsScreen>
  );
}
