import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { Building2, ChevronLeft, ScrollText, Settings } from "lucide-react";
import { db, orgs, orgMemberships, users, auditLogs, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { AUDIT_LOG_PAGE_SIZE, type AuditLogEntry } from "@/lib/audit-logs";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AuditLogsTable } from "@/components/audit-logs/audit-table";
import { TableSkeleton } from "@/components/settings/table-skeleton";

export const dynamic = "force-dynamic";

interface AuditLogsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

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
      canExport={canExport}
    />
  );
}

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
              <ScrollText className="size-4" />
              <span>Audit Logs</span>
            </span>
          </div>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                <span>Organization Audit Logs</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {org.slug}
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm">
                Read-only trail of security-relevant actions across {org.name}.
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

        {/* Activity Trail Card */}
        <Card className="border-border/80 shadow-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center gap-2">
              <ScrollText className="text-primary size-5" />
              <CardTitle className="text-lg font-semibold">Activity Trail</CardTitle>
            </div>
            <CardDescription>
              Member, billing, guardrail, and repository actions recorded automatically. Entries are
              append-only and cannot be modified.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<TableSkeleton columns={5} />}>
              <AuditTrailSection
                orgId={org.id}
                orgSlug={org.slug}
                canExport={currentUserRole === "owner"}
              />
            </Suspense>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
