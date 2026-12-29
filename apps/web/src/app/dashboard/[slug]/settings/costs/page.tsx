import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq, gte, sql } from "drizzle-orm";
import { db, agentEventLogs, budgetCaps, issues, orgs, orgMemberships, repos, runs } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { CostsSettingsView } from "@/components/settings/costs-settings-view";
import { WorkspaceSettingsFrame } from "@/components/settings/workspace-settings-frame";

export const dynamic = "force-dynamic";

interface CostsSettingsPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: CostsSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Costs | ${slug}` };
}

/** Shows recorded LLM spend and cap usage to authorized workspace members. */
export default async function CostsSettingsPage({ params }: CostsSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/costs`);
  }

  const [org] = await db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);
  if (!org) notFound();

  const [membership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);
  if (!membership) redirect("/dashboard");
  // Task 110: cost visibility is Maintainer+ (Viewers are redirected).
  if (!hasRequiredRole(membership.role, "maintainer")) {
    redirect(`/dashboard/${slug}`);
  }

  // Task 110: org totals are calendar-month scoped ("spend this month").
  const thisMonth = sql`${agentEventLogs.timestamp} >= date_trunc('month', now())`;

  const [spendByRepo, spendByRun, dailySeries, caps] = await Promise.all([
    db
      .select({
        repoId: agentEventLogs.repoId,
        repoName: repos.fullName,
        totalSpend: sql<string>`COALESCE(SUM(${agentEventLogs.costDelta}), 0)`,
        eventCount: sql<number>`COUNT(*)::int`,
      })
      .from(agentEventLogs)
      .leftJoin(repos, eq(agentEventLogs.repoId, repos.id))
      .where(and(eq(agentEventLogs.orgId, org.id), thisMonth))
      .groupBy(agentEventLogs.repoId, repos.fullName)
      .orderBy(sql`SUM(${agentEventLogs.costDelta}) DESC`)
      .limit(10),
    db
      .select({
        runId: agentEventLogs.runId,
        issueTitle: issues.title,
        repoName: repos.fullName,
        runCost: runs.totalCost,
        totalSpend: sql<string>`COALESCE(SUM(${agentEventLogs.costDelta}), 0)`,
      })
      .from(agentEventLogs)
      .leftJoin(runs, eq(agentEventLogs.runId, runs.id))
      .leftJoin(issues, eq(runs.issueId, issues.id))
      .leftJoin(repos, eq(runs.repoId, repos.id))
      .where(and(eq(agentEventLogs.orgId, org.id), thisMonth))
      .groupBy(agentEventLogs.runId, issues.title, runs.totalCost, repos.fullName)
      .orderBy(sql`SUM(${agentEventLogs.costDelta}) DESC`)
      .limit(10),
    db
      .select({
        day: sql<string>`to_char(date_trunc('day', ${agentEventLogs.timestamp}), 'YYYY-MM-DD')`,
        total: sql<string>`COALESCE(SUM(${agentEventLogs.costDelta}), 0)`,
      })
      .from(agentEventLogs)
      .where(
        and(
          eq(agentEventLogs.orgId, org.id),
          gte(agentEventLogs.timestamp, sql`now() - interval '30 days'`)
        )
      )
      .groupBy(sql`date_trunc('day', ${agentEventLogs.timestamp})`)
      .orderBy(sql`date_trunc('day', ${agentEventLogs.timestamp})`),
    db
      .select({
        id: budgetCaps.id,
        capType: budgetCaps.capType,
        capAmount: budgetCaps.capAmount,
        currentSpend: budgetCaps.currentSpend,
        repoName: repos.fullName,
        issueNumber: issues.githubIssueNumber,
      })
      .from(budgetCaps)
      .leftJoin(repos, eq(budgetCaps.repoId, repos.id))
      .leftJoin(issues, eq(budgetCaps.issueId, issues.id))
      .where(eq(budgetCaps.orgId, org.id)),
  ]);

  const grandTotal = spendByRepo.reduce((acc, row) => acc + Number(row.totalSpend), 0);

  return (
    <WorkspaceSettingsFrame org={org} path="costs" role={membership.role}>
      <CostsSettingsView
        grandTotal={grandTotal}
        repositories={spendByRepo.map((row) => ({
          id: row.repoId ?? "unknown",
          name: row.repoName ?? "Unassigned",
          spend: Number(row.totalSpend),
        }))}
        runs={spendByRun.map((row) => ({
          id: row.runId ?? row.totalSpend,
          name: row.issueTitle ?? row.repoName ?? row.runId,
          spend: Number(row.runCost ?? row.totalSpend),
        }))}
        dailySeries={dailySeries.map((row) => ({ day: row.day, total: Number(row.total) }))}
        caps={caps}
      />
    </WorkspaceSettingsFrame>
  );
}
