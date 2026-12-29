import { PageHeader } from "@/components/redesign/page-header";
import { Badge } from "@/components/ui/badge";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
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
    title: `AI Auto-Remediation | ${slug} | DevOrbyx`,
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
    <div className="min-w-0 px-4 py-6 sm:px-8" data-testid="remediations-page">
      <div className="mx-auto min-w-0 max-w-6xl space-y-5">
        <PageHeader
          title="Agentic Auto-Remediation"
          action={!repo.isActive ? <Badge variant="destructive">Inactive</Badge> : undefined}
          description={
            <span className="wrap-anywhere">
              Track automatic fixes for {repo.fullName} in {org.name} and open their pull requests.
            </span>
          }
        />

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
