import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { ArrowLeft, Building2, ChevronRight, ListTodo } from "lucide-react";
import { db, issues, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GeneratePlanButton } from "@/components/issues/generate-plan-button";

export const dynamic = "force-dynamic";

interface IssueDetailPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
    issueId: string;
  }>;
}

export async function generateMetadata({ params }: IssueDetailPageProps): Promise<Metadata> {
  const { issueId } = await params;
  return { title: `Issue ${issueId.slice(0, 8)} | DevOrbit` };
}

const DECIDER_FREE_ROLES = new Set(["owner", "maintainer", "contributor"]);

export default async function IssueDetailPage({ params }: IssueDetailPageProps) {
  const { slug, repoId, issueId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/issues/${issueId}`);
  }

  const [org] = await db.select().from(orgs).where(eq(orgs.slug, slug)).limit(1);
  if (!org) notFound();

  const [membership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);
  if (!membership) redirect("/dashboard");

  const [repo] = await db
    .select({ id: repos.id, fullName: repos.fullName })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);
  if (!repo) notFound();

  const [issue] = await db
    .select()
    .from(issues)
    .where(and(eq(issues.id, issueId), eq(issues.repoId, repo.id)))
    .limit(1);
  if (!issue) notFound();

  const canStartRun =
    DECIDER_FREE_ROLES.has(membership.role) && repo.fullName !== null && issue.state === "open";

  return (
    <div className="space-y-6">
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
            href={`/dashboard/${slug}/repos/${repoId}/issues`}
            className="flex items-center gap-1.5 font-mono hover:text-foreground transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            <span>{repo.fullName}</span>
          </Link>
          <ChevronRight className="size-3.5 text-muted-foreground/60" />
          <span className="flex items-center gap-1.5 font-medium text-foreground">
            <ListTodo className="size-4" />
            <span>#{issue.githubIssueNumber}</span>
          </span>
        </div>

        <h1
          className="text-2xl font-bold tracking-tight text-foreground"
          data-testid="issue-detail-title"
        >
          {issue.title}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={issue.state === "open" ? "secondary" : "outline"}>{issue.state}</Badge>
          {(issue.labels ?? []).map((label: string) => (
            <Badge key={label} variant="outline" className="font-mono text-xs">
              {label}
            </Badge>
          ))}
          {issue.authorGithubUsername ? (
            <span className="text-sm text-muted-foreground">
              by {issue.authorGithubUsername}
            </span>
          ) : null}
        </div>
      </div>

      {canStartRun ? (
        <GeneratePlanButton
          orgId={org.id}
          slug={slug}
          repoId={repoId}
          issueId={issue.id}
          title={issue.title}
          body={issue.body ?? ""}
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Description</CardTitle>
        </CardHeader>
        <CardContent>
          <pre
            className="whitespace-pre-wrap font-sans text-sm text-foreground"
            data-testid="issue-detail-body"
          >
            {issue.body || "(no description)"}
          </pre>
        </CardContent>
      </Card>

      {issue.aiTriage ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">AI triage</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 font-mono text-xs">
              {JSON.stringify(issue.aiTriage, null, 2)}
            </pre>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
