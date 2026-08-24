import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { Building2, ChevronRight, DollarSign } from "lucide-react";
import { db, agentEventLogs, budgetCaps, issues, orgs, orgMemberships, repos, runs } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

interface CostsSettingsPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: CostsSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Costs | ${slug} | DevOrbit` };
}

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
      .where(eq(agentEventLogs.orgId, org.id))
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
      .where(eq(agentEventLogs.orgId, org.id))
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
          sql`${agentEventLogs.timestamp} >= now() - interval '30 days'`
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
  const maxDaily = Math.max(...dailySeries.map((d) => Number(d.total)), 0.000001);

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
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
              href={`/dashboard/${org.slug}/settings`}
              className="hover:text-foreground transition-colors"
            >
              Settings
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="text-foreground">Costs</span>
          </div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <DollarSign className="size-6" /> LLM Spend
          </h1>
          <p className="text-muted-foreground text-sm">
            Actual cost recorded per LLM call across all runs (last 30 days shown in series).
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Total spend</CardTitle>
            <CardDescription>Sum of all recorded cost deltas</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-3xl font-semibold">${grandTotal.toFixed(4)}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Daily spend — last 30 days</CardTitle>
            <CardDescription>Peak ${maxDaily.toFixed(4)}</CardDescription>
          </CardHeader>
          <CardContent>
            {dailySeries.length === 0 ? (
              <p className="text-muted-foreground text-sm">No recorded spend yet.</p>
            ) : (
              <div className="flex h-32 items-end gap-1" data-testid="cost-series">
                {dailySeries.map((d) => (
                  <div
                    key={d.day}
                    className="group relative flex-1"
                    title={`${d.day}: $${Number(d.total).toFixed(6)}`}
                  >
                    <div
                      className="w-full rounded-t bg-primary/70 transition-colors group-hover:bg-primary"
                      style={{ height: `${Math.max((Number(d.total) / maxDaily) * 100, 2)}%` }}
                    />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Spend by repository</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {spendByRepo.length === 0 ? (
                <p className="text-muted-foreground text-sm">No spend recorded.</p>
              ) : (
                spendByRepo.map((r) => (
                  <div
                    key={r.repoId ?? "unknown"}
                    className="flex items-center justify-between text-sm"
                  >
                    <span className="truncate">{r.repoName ?? "Unassigned"}</span>
                    <span className="font-mono">${Number(r.totalSpend).toFixed(6)}</span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Top runs by spend</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {spendByRun.length === 0 ? (
                <p className="text-muted-foreground text-sm">No spend recorded.</p>
              ) : (
                spendByRun.map((r) => (
                  <div
                    key={r.runId ?? r.totalSpend}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="truncate">{r.issueTitle ?? r.repoName ?? r.runId}</span>
                    <span className="font-mono">
                      ${Number(r.runCost ?? r.totalSpend).toFixed(6)}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Budget caps</CardTitle>
            <CardDescription>Remaining vs cap</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {caps.length === 0 ? (
              <p className="text-muted-foreground text-sm">No budget caps configured.</p>
            ) : (
              caps.map((c) => {
                const cap = Number(c.capAmount);
                const spent = Number(c.currentSpend);
                const pct = Math.min((spent / cap) * 100, 100);
                const warn = pct >= 80;
                return (
                  <div key={c.id} className="space-y-1">
                    <div className="flex items-center justify-between text-sm">
                      <span>
                        {c.repoName
                          ? `repo · ${c.repoName}`
                          : c.issueNumber
                            ? `issue #${c.issueNumber}`
                            : "organization"}{" "}
                        · {c.capType}
                      </span>
                      <span className={`font-mono ${warn ? "font-semibold text-destructive" : ""}`}>
                        ${spent.toFixed(4)} / ${cap.toFixed(2)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={`h-full rounded-full ${warn ? "bg-destructive" : "bg-emerald-500"}`}
                        style={{ width: `${Math.max(pct, 1)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
