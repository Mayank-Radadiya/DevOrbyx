import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GeneratePlanButton } from "./generate-plan-button";

interface IssueDetailViewProps {
  issue: {
    id: string;
    githubIssueNumber: number;
    title: string;
    state: string;
    body: string | null;
    labels: string[] | null;
    authorGithubUsername: string | null;
    aiTriage: unknown;
  };
  orgId: string;
  slug: string;
  repoId: string;
  hasNamedRepo: boolean;
  canStartRun: boolean;
}

/** Shows one issue, its triage evidence, and the role-gated plan action. */
export function IssueDetailView({
  issue,
  orgId,
  slug,
  repoId,
  hasNamedRepo,
  canStartRun,
}: IssueDetailViewProps) {
  return (
    <div className="mx-auto min-w-0 max-w-5xl space-y-5 px-4 py-6 sm:px-8">
      <header className="grid min-w-0 gap-3 border-b border-hairline pb-4">
        <Link
          href={`/dashboard/${slug}/repos/${repoId}/issues`}
          className="inline-flex min-h-[var(--target)] w-fit items-center gap-2 rounded-md text-ui text-text-muted hover:text-text hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Issues
        </Link>
        <p className="font-mono text-caption text-text-muted">#{issue.githubIssueNumber}</p>
        <h1
          className="text-display font-medium tracking-display text-text wrap-anywhere"
          data-testid="issue-detail-title"
        >
          {issue.title}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={issue.state === "open" ? "secondary" : "outline"}>
            {issue.state === "open" ? "Open" : "Closed"}
          </Badge>
          {(issue.labels ?? []).map((label: string) => (
            <Badge
              key={label}
              variant="outline"
              className="h-auto min-h-5 max-w-full whitespace-normal wrap-anywhere text-caption"
            >
              {label}
            </Badge>
          ))}
          {issue.authorGithubUsername ? (
            <span className="text-sm text-muted-foreground">by {issue.authorGithubUsername}</span>
          ) : null}
        </div>
      </header>

      <section
        aria-label="Issue planning"
        className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4"
      >
        <p className="max-w-prose text-ui text-text-muted">
          {issue.state !== "open"
            ? "Reopen this issue to generate a plan."
            : !hasNamedRepo
              ? "Plan generation requires a named repository."
              : "Owners, maintainers, and contributors can generate a plan for this open issue."}
        </p>
        {canStartRun ? (
          <GeneratePlanButton
            orgId={orgId}
            slug={slug}
            repoId={repoId}
            issueId={issue.id}
            title={issue.title}
            body={issue.body ?? ""}
          />
        ) : null}
      </section>

      <Card variant="outline">
        <CardHeader>
          <CardTitle className="text-base">Description</CardTitle>
        </CardHeader>
        <CardContent>
          <pre
            className="whitespace-pre-wrap wrap-anywhere font-sans text-sm text-foreground"
            data-testid="issue-detail-body"
          >
            {issue.body || "No description provided."}
          </pre>
        </CardContent>
      </Card>

      {issue.aiTriage ? (
        <Card variant="outline">
          <CardHeader>
            <CardTitle className="text-base">AI triage</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap wrap-anywhere rounded-lg bg-muted p-3 font-mono text-xs">
              {JSON.stringify(issue.aiTriage, null, 2)}
            </pre>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
