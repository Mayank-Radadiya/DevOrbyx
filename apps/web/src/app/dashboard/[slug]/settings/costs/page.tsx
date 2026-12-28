import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq, gte, sql } from "drizzle-orm";
import { db, agentEventLogs, budgetCaps, issues, orgs, orgMemberships, repos, runs } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { BillingSettingsFrame } from "@/components/settings/billing-settings-frame";
import { BudgetSpendProgress } from "@/components/settings/budget-spend-progress";
import { CostBreakdown } from "./cost-breakdown";
import { CostSeriesChart } from "@/components/settings/cost-series-chart";

export const dynamic = "force-dynamic";

interface CostsSettingsPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: CostsSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Costs | ${slug} | DevOrbyx` };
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

  const grandTotal = spendByRepo.reduce((acc, r) => acc + Number(r.totalSpend), 0);

  return (
    <BillingSettingsFrame
      title="LLM spend"
      description="Review month-to-date LLM costs and daily spend for the last 30 days."
      breadcrumb={{ org, current: "Costs" }}
    >
      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Spend this month
          </CardTitle>
          <CardDescription>Sum of recorded cost deltas since the 1st</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-display font-semibold tracking-tight tabular-nums wrap-anywhere">
            ${grandTotal.toFixed(4)}
          </p>
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Daily spend over the last 30 days
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 sm:px-6">
          {dailySeries.length === 0 ? (
            <EmptyState
              title="No recorded spend yet."
              description="Costs appear here once LLM calls are recorded."
              heading="h3"
            />
          ) : (
            <CostSeriesChart
              data={dailySeries.map((d) => ({ day: d.day, total: Number(d.total) }))}
            />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <CostBreakdown
          id="repository-spend"
          title="Spend by repository"
          nameHeading="Repository"
          rows={spendByRepo.map((row) => ({
            id: row.repoId ?? "unknown",
            name: row.repoName ?? "Unassigned",
            spend: Number(row.totalSpend),
          }))}
        />
        <CostBreakdown
          id="run-spend"
          title="Top runs by spend"
          nameHeading="Run"
          rows={spendByRun.map((row) => ({
            id: row.runId ?? row.totalSpend,
            name: row.issueTitle ?? row.repoName ?? row.runId,
            spend: Number(row.runCost ?? row.totalSpend),
          }))}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Budget caps
          </CardTitle>
          <CardDescription>Recorded spending against each cap</CardDescription>
        </CardHeader>
        <CardContent>
          {caps.length === 0 ? (
            <EmptyState title="No budget caps configured." heading="h3" />
          ) : (
            <ul className="divide-y divide-border">
              {caps.map((c) => {
                const cap = Number(c.capAmount);
                const spent = Number(c.currentSpend);
                const pct = Math.min((spent / cap) * 100, 100);
                const scope = c.repoName
                  ? `repo · ${c.repoName}`
                  : c.issueNumber
                    ? `issue #${c.issueNumber}`
                    : "organization";
                const label = `${scope} · ${c.capType}`;
                return (
                  <li key={c.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm tabular-nums">
                      <span className="min-w-0 font-medium wrap-anywhere">{label}</span>
                      <span
                        className={
                          pct >= 80 ? "font-semibold text-danger" : "text-muted-foreground"
                        }
                      >
                        ${spent.toFixed(4)} / ${cap.toFixed(2)}
                      </span>
                    </div>
                    <BudgetSpendProgress
                      label={`Spend for ${label}`}
                      spent={spent}
                      cap={cap}
                      percent={pct}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </BillingSettingsFrame>
  );
}
