import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { Building2, ChevronRight, Sparkles } from "lucide-react";
import {
  db,
  guardrailLogs,
  guardrails,
  orgs,
  orgMemberships,
  remediationTasks,
  repos,
  type OrgRole,
  type RemediationTaskStatus,
  type GuardrailLogSeverity,
} from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { Badge } from "@/components/ui/badge";
import { RemediationTaskTable } from "@/components/remediations/task-table";
import type { RemediationTaskItem } from "@/lib/validations/remediation";

export const dynamic = "force-dynamic";

interface RepoRemediationsPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

export async function generateMetadata({ params }: RepoRemediationsPageProps): Promise<Metadata> {
  const { slug, repoId } = await params;
  return {
    title: `AI Auto-Remediation | ${slug} | DevOrbit`,
    description: `Track background AI-driven auto-fixes and pull requests for repository ${repoId}.`,
  };
}

/**
 * Task 115 — Auto-Remediation Dashboard Page.
 * Displays all historical and active background AI fixes for the repository.
 * Any org member can view; Maintainers and Owners can trigger retries and fixes.
 */
export default async function RepoRemediationsPage({ params }: RepoRemediationsPageProps) {
  const { slug, repoId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/remediations`);
  }

  // 1. Fetch organization
  const [org] = await db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Fetch membership
  const [userMembership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  // 3. Fetch repository
  const [repo] = await db
    .select({ id: repos.id, fullName: repos.fullName, isActive: repos.isActive })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  const currentUserRole = userMembership.role as OrgRole;
  const canTrigger = hasRequiredRole(currentUserRole, "maintainer");

  // 4. Initial server-side query for remediation tasks
  const rows = await db
    .select({
      id: remediationTasks.id,
      orgId: remediationTasks.orgId,
      repoId: remediationTasks.repoId,
      guardrailLogId: remediationTasks.guardrailLogId,
      status: remediationTasks.status,
      prUrl: remediationTasks.prUrl,
      prNumber: remediationTasks.prNumber,
      errorMessage: remediationTasks.errorMessage,
      createdAt: remediationTasks.createdAt,
      updatedAt: remediationTasks.updatedAt,
      violation: {
        id: guardrailLogs.id,
        filePath: guardrailLogs.filePath,
        severity: guardrailLogs.severity,
        message: guardrailLogs.message,
        pullRequestNumber: guardrailLogs.pullRequestNumber,
        guardrailId: guardrails.id,
        guardrailName: guardrails.name,
      },
    })
    .from(remediationTasks)
    .leftJoin(guardrailLogs, eq(remediationTasks.guardrailLogId, guardrailLogs.id))
    .leftJoin(guardrails, eq(guardrailLogs.guardrailId, guardrails.id))
    .where(and(eq(remediationTasks.orgId, org.id), eq(remediationTasks.repoId, repo.id)))
    .orderBy(desc(remediationTasks.createdAt))
    .limit(100);

  const initialTasks: RemediationTaskItem[] = rows.map((r) => ({
    id: r.id,
    orgId: r.orgId,
    repoId: r.repoId,
    guardrailLogId: r.guardrailLogId,
    status: r.status as RemediationTaskStatus,
    prUrl: r.prUrl,
    prNumber: r.prNumber,
    errorMessage: r.errorMessage,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : String(r.updatedAt),
    violation: r.violation?.id
      ? {
          id: r.violation.id,
          filePath: r.violation.filePath,
          severity: r.violation.severity as GuardrailLogSeverity,
          message: r.violation.message,
          pullRequestNumber: r.violation.pullRequestNumber,
          guardrailName: r.violation.guardrailName ?? "Guardrail Policy",
          guardrailId: r.violation.guardrailId,
        }
      : null,
  }));

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8" data-testid="remediations-page">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Breadcrumb Header */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
            <Link
              href={`/dashboard/${org.slug}`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <Link
              href={`/dashboard/${org.slug}/repos/${repo.id}/runs`}
              className="font-mono hover:text-foreground transition-colors"
            >
              {repo.fullName}
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Sparkles className="size-4 text-primary" />
              <span>Auto-Remediation</span>
            </span>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
                <span>Agentic Auto-Remediation</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {repo.fullName}
                </Badge>
                {!repo.isActive && <Badge variant="destructive">Inactive</Badge>}
              </h1>
              <p className="max-w-2xl text-muted-foreground text-sm">
                Monitor background AI fixes for guardrail violations and jump directly to generated
                GitHub PRs.
              </p>
            </div>
          </div>
        </div>

        {/* Task Management Table Component */}
        <RemediationTaskTable
          orgId={org.id}
          repoId={repo.id}
          orgSlug={org.slug}
          initialTasks={initialTasks}
          canTrigger={canTrigger && repo.isActive}
        />
      </div>
    </div>
  );
}
