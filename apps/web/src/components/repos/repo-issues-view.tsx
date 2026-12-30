"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, FileCode2, Gauge, ListFilter, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { toastManager } from "@/components/ui/toast";

/**
 * Shape of the ai_triage jsonb column as persisted by Task 64
 * (apps/api/app/schemas/issue_triage.py IssueTriageResult.model_dump()).
 */
export interface IssueTriageData {
  classification?: "bug" | "feature_request" | "question" | "spam" | "other";
  type?: "bug" | "feature" | "docs" | "chore" | "other";
  difficulty?: "easy" | "medium" | "hard";
  confidence?: number;
  suggested_labels?: string[];
  priority?: "low" | "medium" | "high" | "critical";
  missing_information?: string[];
  initial_response?: string;
  potential_culprit_files?: string[];
  likely_files?: string[];
}

export interface RepoIssueRow {
  id: string;
  githubIssueNumber: number;
  title: string;
  state: string;
  authorGithubUsername: string;
  labels: string[];
  aiTriage: IssueTriageData | null;
  aiSolvability?: { score?: "high" | "medium" | "low"; reasoning?: string } | null;
  createdAt: string;
  updatedAt: string;
}

const CLASSIFICATION_BADGE: Record<string, "error" | "info" | "secondary" | "warning" | "outline"> =
  {
    bug: "error",
    feature_request: "info",
    question: "secondary",
    spam: "warning",
    other: "outline",
  };

const PRIORITY_BADGE: Record<string, "destructive" | "warning" | "info" | "secondary"> = {
  critical: "destructive",
  high: "warning",
  medium: "info",
  low: "secondary",
};

const TYPE_BADGE: Record<string, "error" | "info" | "secondary" | "warning" | "outline"> = {
  bug: "error",
  feature: "info",
  docs: "secondary",
  chore: "warning",
  other: "outline",
};

const DIFFICULTY_BADGE: Record<string, "success" | "warning" | "destructive" | "secondary"> = {
  easy: "success",
  medium: "warning",
  hard: "destructive",
};

const CLASSIFICATIONS = ["bug", "feature_request", "question", "spam", "other"] as const;
const TYPES = ["bug", "feature", "docs", "chore", "other"] as const;
const PRIORITIES = ["low", "medium", "high", "critical"] as const;
const DIFFICULTIES = ["easy", "medium", "hard"] as const;
const CONFIDENCE_THRESHOLDS = [
  { label: "All confidence", value: "all" },
  { label: "≥ 90% (High)", value: "0.9" },
  { label: "≥ 70% (Moderate)", value: "0.7" },
  { label: "≥ 50% (Any)", value: "0.5" },
] as const;

function formatIssueDate(timestamp: string) {
  return new Date(timestamp).toLocaleDateString("en-US", { timeZone: "UTC" });
}

function TriageBadges({ triage }: { triage: IssueTriageData | null }) {
  if (!triage?.classification && !triage?.priority && !triage?.difficulty) {
    return <Badge variant="outline">untriaged</Badge>;
  }
  return (
    <>
      {triage.classification && (
        <Badge variant={CLASSIFICATION_BADGE[triage.classification] ?? "outline"}>
          {triage.classification}
        </Badge>
      )}
      {triage.type && <Badge variant={TYPE_BADGE[triage.type] ?? "outline"}>{triage.type}</Badge>}
      {triage.difficulty && (
        <Badge variant={DIFFICULTY_BADGE[triage.difficulty] ?? "secondary"}>
          {triage.difficulty}
        </Badge>
      )}
      {triage.priority && (
        <Badge variant={PRIORITY_BADGE[triage.priority] ?? "secondary"}>{triage.priority}</Badge>
      )}
      {typeof triage.confidence === "number" && (
        <Badge variant="outline" className="font-mono text-meta text-muted-foreground">
          {Math.round(triage.confidence * 100)}% conf
        </Badge>
      )}
    </>
  );
}

/**
 * Task 66 — Issues list view with AI triage badges, confidence threshold filter,
 * difficulty filter, and an expandable detail panel showing the full triage result per issue.
 * Read-only; any org member can view (data fetched server-side by the page).
 */
export function RepoIssuesView({
  issues,
  orgId,
  orgSlug,
  repoId,
}: {
  issues: RepoIssueRow[];
  /** Org UUID — required for the inline start-run POST (route validates UUIDs). */
  orgId?: string;
  orgSlug?: string;
  repoId?: string;
}) {
  const [stateFilter, setStateFilter] = useState("all");
  const [classificationFilter, setClassificationFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [difficultyFilter, setDifficultyFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [confidenceThreshold, setConfidenceThreshold] = useState("all");
  const [solvabilityFilter, setSolvabilityFilter] = useState("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return issues.filter((issue) => {
      if (stateFilter !== "all" && issue.state !== stateFilter) return false;
      const triage = issue.aiTriage;
      if (
        classificationFilter !== "all" &&
        (!triage || triage.classification !== classificationFilter)
      ) {
        return false;
      }
      if (typeFilter !== "all" && (!triage || triage.type !== typeFilter)) {
        return false;
      }
      if (difficultyFilter !== "all" && (!triage || triage.difficulty !== difficultyFilter)) {
        return false;
      }
      if (priorityFilter !== "all" && (!triage || triage.priority !== priorityFilter)) {
        return false;
      }
      if (confidenceThreshold !== "all") {
        const threshold = parseFloat(confidenceThreshold);
        if (!triage || typeof triage.confidence !== "number" || triage.confidence < threshold) {
          return false;
        }
      }
      // Task 165: NULL (unscored) renders gracefully, excluded only when filtering.
      if (solvabilityFilter !== "all" && issue.aiSolvability?.score !== solvabilityFilter) {
        return false;
      }
      return true;
    });
  }, [
    issues,
    stateFilter,
    classificationFilter,
    typeFilter,
    difficultyFilter,
    priorityFilter,
    confidenceThreshold,
    solvabilityFilter,
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <ListFilter className="size-4 text-muted-foreground" />
        <Select value={stateFilter} onValueChange={setStateFilter}>
          <SelectTrigger aria-label="Issue state" className="w-[125px]">
            <SelectValue placeholder="State" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All states</SelectItem>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
          </SelectContent>
        </Select>
        <Select value={classificationFilter} onValueChange={setClassificationFilter}>
          <SelectTrigger aria-label="Triage classification" className="w-[165px]">
            <SelectValue placeholder="Classification" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All classifications</SelectItem>
            {CLASSIFICATIONS.map((c) => (
              <SelectItem key={c} value={c}>
                {c.replace("_", " ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger aria-label="Issue type" className="w-[120px]">
            <SelectValue placeholder="Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={difficultyFilter} onValueChange={setDifficultyFilter} className="min-w-40">
          <SelectTrigger aria-label="Difficulty">
            <SelectValue placeholder="Difficulty" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All difficulties</SelectItem>
            {DIFFICULTIES.map((d) => (
              <SelectItem key={d} value={d}>
                {d}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={priorityFilter} onValueChange={setPriorityFilter}>
          <SelectTrigger aria-label="Priority" className="w-[135px]">
            <SelectValue placeholder="Priority" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All priorities</SelectItem>
            {PRIORITIES.map((p) => (
              <SelectItem key={p} value={p}>
                {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={confidenceThreshold} onValueChange={setConfidenceThreshold}>
          <SelectTrigger aria-label="Minimum confidence" className="w-[160px]">
            <SelectValue placeholder="Confidence" />
          </SelectTrigger>
          <SelectContent>
            {CONFIDENCE_THRESHOLDS.map((ct) => (
              <SelectItem key={ct.value} value={ct.value}>
                {ct.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={solvabilityFilter} onValueChange={setSolvabilityFilter}>
          <SelectTrigger
            aria-label="AI solvability"
            className="w-[150px]"
            data-testid="solvability-filter"
          >
            <SelectValue placeholder="AI-solvable" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All solvability</SelectItem>
            <SelectItem value="high">High</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="low">Low</SelectItem>
          </SelectContent>
        </Select>
        <span className="ml-auto text-muted-foreground text-sm">
          {filtered.length} of {issues.length} issues
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-hairline bg-panel p-8 text-center text-muted-foreground text-sm">
          {issues.length === 0
            ? "No issues have synced for this repository."
            : "No issues match the current filters."}
        </div>
      ) : (
        <Table
          aria-label="Repository issues"
          className="table-fixed rounded-xl border border-hairline bg-panel"
        >
          <TableHeader className="bg-surface">
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-14 sm:w-16">
                <span className="sr-only">Issue details</span>
              </TableHead>
              <TableHead>Issue</TableHead>
              <TableHead className="hidden w-36 lg:table-cell">Author</TableHead>
              <TableHead className="hidden w-28 lg:table-cell">Updated</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((issue) => {
              const expanded = expandedId === issue.id;
              const triage = issue.aiTriage;
              return (
                <Fragment key={issue.id}>
                  <TableRow
                    className="cursor-pointer"
                    onClick={() => setExpandedId(expanded ? null : issue.id)}
                  >
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        type="button"
                        className="size-[var(--target)]"
                        aria-label={`AI triage for issue ${issue.githubIssueNumber}`}
                        aria-expanded={expanded}
                        onClick={(event) => {
                          event.stopPropagation();
                          setExpandedId(expanded ? null : issue.id);
                        }}
                      >
                        <ChevronDown
                          aria-hidden="true"
                          className={cn("size-4 text-text-muted", expanded && "rotate-180")}
                        />
                      </Button>
                    </TableCell>
                    <TableCell className="space-y-1 whitespace-normal wrap-anywhere leading-normal">
                      <span className="me-2 font-mono text-caption text-text-muted">
                        #{issue.githubIssueNumber}
                      </span>
                      {orgSlug && repoId ? (
                        <Link
                          href={`/dashboard/${orgSlug}/repos/${repoId}/issues/${issue.id}`}
                          className="rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {issue.title}
                        </Link>
                      ) : (
                        issue.title
                      )}
                      <p className="text-caption tabular-nums text-text-muted lg:hidden">
                        {issue.authorGithubUsername} · {formatIssueDate(issue.updatedAt)}
                      </p>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge variant={issue.state === "open" ? "success" : "outline"}>
                          {issue.state === "open" ? "Open" : "Closed"}
                        </Badge>
                        <TriageBadges triage={triage} />
                        {issue.aiSolvability?.score ? (
                          <Badge
                            data-testid="solvability-badge"
                            variant={
                              issue.aiSolvability.score === "high"
                                ? "success"
                                : issue.aiSolvability.score === "low"
                                  ? "outline"
                                  : "warning"
                            }
                          >
                            AI:{issue.aiSolvability.score}
                          </Badge>
                        ) : (
                          <Badge variant="outline" data-testid="solvability-badge">
                            not scored
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="hidden whitespace-normal wrap-anywhere text-caption lg:table-cell">
                      {issue.authorGithubUsername}
                    </TableCell>
                    <TableCell className="hidden text-caption tabular-nums lg:table-cell">
                      {formatIssueDate(issue.updatedAt)}
                    </TableCell>
                  </TableRow>
                  {expanded && (
                    <TableRow>
                      <TableCell colSpan={4} className="whitespace-normal bg-surface">
                        <IssueDetail
                          issue={issue}
                          triage={triage}
                          orgId={orgId}
                          orgSlug={orgSlug}
                          repoId={repoId}
                        />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function IssueDetail({
  issue,
  triage,
  orgId,
  orgSlug,
  repoId,
}: {
  issue: RepoIssueRow;
  triage: IssueTriageData | null;
  orgId?: string;
  orgSlug?: string;
  repoId?: string;
}) {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const culpritFiles =
    triage?.likely_files && triage.likely_files.length > 0
      ? triage.likely_files
      : triage?.potential_culprit_files || [];

  // Task 125: start a run directly from the issues list. Posts to the org UUID.
  const startRun = async () => {
    if (!orgId || !repoId || starting) return;
    setStarting(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ issueId: issue.id, title: issue.title }),
      });
      const data = (await res.json()) as { runId?: string; error?: string };
      if (res.ok && data.runId) {
        router.push(`/dashboard/${orgSlug}/repos/${repoId}/runs/${data.runId}`);
        return;
      }
      toastManager.add({
        title: "Could not start run",
        description: data.error,
        type: "error",
      });
    } catch {
      toastManager.add({ title: "Could not start run", type: "error" });
    } finally {
      setStarting(false);
    }
  };

  return (
    <div
      className="min-w-0 whitespace-normal wrap-anywhere leading-normal space-y-3 py-2"
      onClick={stop}
      role="region"
      aria-label={`Triage details for issue #${issue.githubIssueNumber}`}
    >
      <div className="flex items-center justify-between gap-3">
        <Link
          href={
            orgSlug && repoId ? `/dashboard/${orgSlug}/repos/${repoId}/issues/${issue.id}` : "#"
          }
          className="text-sm font-medium hover:underline"
        >
          Open issue detail
        </Link>
        {orgId && orgSlug && repoId && (
          <Button size="sm" onClick={() => void startRun()} disabled={starting}>
            <Sparkles className="size-4" />
            {starting ? "Starting…" : "Start AI run on this issue"}
          </Button>
        )}
      </div>
      {!triage ? (
        <p className="flex items-center gap-1.5 text-muted-foreground text-sm">
          <Sparkles className="size-4" /> No AI triage recorded for this issue yet.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-4 pb-1 text-xs">
            {triage.difficulty && (
              <span className="flex items-center gap-1 text-muted-foreground">
                <Gauge className="size-3.5" />
                <strong>Difficulty:</strong> {triage.difficulty}
              </span>
            )}
            {typeof triage.confidence === "number" && (
              <span className="flex items-center gap-1 text-muted-foreground">
                <Sparkles className="size-3.5" />
                <strong>Confidence:</strong> {Math.round(triage.confidence * 100)}%
              </span>
            )}
          </div>

          {(triage.suggested_labels?.length ?? 0) > 0 && (
            <DetailRow label="Suggested labels">
              <div className="flex flex-wrap gap-1">
                {triage.suggested_labels!.map((label) => (
                  <Badge key={label} variant="outline">
                    {label}
                  </Badge>
                ))}
              </div>
            </DetailRow>
          )}
          {(triage.missing_information?.length ?? 0) > 0 && (
            <DetailRow label="Missing information">
              <ul className="list-disc space-y-0.5 pl-4 text-xs">
                {triage.missing_information!.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </DetailRow>
          )}
          {culpritFiles.length > 0 && (
            <DetailRow label="Likely files (RAG Context)">
              <div className="flex flex-col gap-0.5">
                {culpritFiles.map((file) => (
                  <span key={file} className="flex items-center gap-1.5 font-mono text-xs">
                    <FileCode2 className="size-3.5 shrink-0 text-muted-foreground" />
                    {file}
                  </span>
                ))}
              </div>
            </DetailRow>
          )}
          {triage.initial_response && (
            <DetailRow label="Draft response">
              <blockquote className="rounded-md border-l-2 border-border bg-background/60 p-3 whitespace-pre-wrap text-sm">
                {triage.initial_response}
              </blockquote>
            </DetailRow>
          )}
        </>
      )}
      <p className="text-muted-foreground text-xs">
        Opened {formatIssueDate(issue.createdAt)} by {issue.authorGithubUsername} · Labels:{" "}
        {issue.labels.length > 0 ? issue.labels.join(", ") : "none"}
      </p>
    </div>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="font-medium text-caption text-text-muted">{label}</p>
      {children}
    </div>
  );
}
