"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown, FileCode2, ListFilter, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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

/**
 * Shape of the ai_triage jsonb column as persisted by Task 64
 * (apps/api/app/schemas/issue_triage.py IssueTriageResult.model_dump()).
 * Note: differs from the stale IssueTriageSummary type in shared-types.
 */
interface IssueTriageData {
  classification?: "bug" | "feature_request" | "question" | "spam" | "other";
  suggested_labels?: string[];
  priority?: "low" | "medium" | "high" | "critical";
  missing_information?: string[];
  initial_response?: string;
  potential_culprit_files?: string[];
}

export interface RepoIssueRow {
  id: string;
  githubIssueNumber: number;
  title: string;
  state: string;
  authorGithubUsername: string;
  labels: string[];
  aiTriage: IssueTriageData | null;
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

const CLASSIFICATIONS = ["bug", "feature_request", "question", "spam", "other"] as const;
const PRIORITIES = ["low", "medium", "high", "critical"] as const;

function TriageBadges({ triage }: { triage: IssueTriageData | null }) {
  if (!triage?.classification && !triage?.priority) {
    return <Badge variant="outline">untriaged</Badge>;
  }
  return (
    <>
      {triage.classification && (
        <Badge variant={CLASSIFICATION_BADGE[triage.classification] ?? "outline"}>
          {triage.classification}
        </Badge>
      )}
      {triage.priority && (
        <Badge variant={PRIORITY_BADGE[triage.priority] ?? "secondary"}>{triage.priority}</Badge>
      )}
    </>
  );
}

/**
 * Task 66 — Issues list view with AI triage badges, filters, and an expandable
 * detail panel showing the full triage result per issue. Read-only; any org
 * member can view (data fetched server-side by the page).
 */
export function RepoIssuesView({ issues }: { issues: RepoIssueRow[] }) {
  const [stateFilter, setStateFilter] = useState("all");
  const [classificationFilter, setClassificationFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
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
      if (priorityFilter !== "all" && (!triage || triage.priority !== priorityFilter)) {
        return false;
      }
      return true;
    });
  }, [issues, stateFilter, classificationFilter, priorityFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <ListFilter className="size-4 text-muted-foreground" />
        <Select value={stateFilter} onValueChange={setStateFilter}>
          <SelectTrigger className="w-[140px]">
            <SelectValue placeholder="State" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All states</SelectItem>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
          </SelectContent>
        </Select>
        <Select value={classificationFilter} onValueChange={setClassificationFilter}>
          <SelectTrigger className="w-[180px]">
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
        <Select value={priorityFilter} onValueChange={setPriorityFilter}>
          <SelectTrigger className="w-[150px]">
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
        <span className="ml-auto text-muted-foreground text-sm">
          {filtered.length} of {issues.length} issues
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-md border border-dashed border-border/60 p-8 text-center text-muted-foreground text-sm">
          No issues match the current filters.
        </div>
      ) : (
        <Table variant="card">
          <TableHeader>
            <TableRow>
              <TableHead className="w-8" aria-hidden />
              <TableHead>#</TableHead>
              <TableHead>Title</TableHead>
              <TableHead>AI triage</TableHead>
              <TableHead>State</TableHead>
              <TableHead>Author</TableHead>
              <TableHead>Updated</TableHead>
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
                      <ChevronDown
                        className={cn(
                          "size-4 text-muted-foreground transition-transform",
                          expanded && "rotate-180"
                        )}
                      />
                    </TableCell>
                    <TableCell className="font-mono">{issue.githubIssueNumber}</TableCell>
                    <TableCell className="max-w-md truncate font-medium">{issue.title}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        <TriageBadges triage={triage} />
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={issue.state === "open" ? "success" : "outline"}>
                        {issue.state}
                      </Badge>
                    </TableCell>
                    <TableCell>{issue.authorGithubUsername}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {new Date(issue.updatedAt).toLocaleDateString()}
                    </TableCell>
                  </TableRow>
                  {expanded && (
                    <TableRow>
                      <TableCell colSpan={7} className="bg-muted/30">
                        <IssueDetail issue={issue} triage={triage} />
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

function IssueDetail({ issue, triage }: { issue: RepoIssueRow; triage: IssueTriageData | null }) {
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <div
      className="space-y-3 py-2"
      onClick={stop}
      role="region"
      aria-label={`Triage details for issue #${issue.githubIssueNumber}`}
    >
      {!triage ? (
        <p className="flex items-center gap-1.5 text-muted-foreground text-sm">
          <Sparkles className="size-4" /> No AI triage recorded for this issue yet.
        </p>
      ) : (
        <>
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
              <ul className="list-disc space-y-0.5 pl-4">
                {triage.missing_information!.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </DetailRow>
          )}
          {(triage.potential_culprit_files?.length ?? 0) > 0 && (
            <DetailRow label="Potential culprit files">
              <div className="flex flex-col gap-0.5">
                {triage.potential_culprit_files!.map((file) => (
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
        Opened {new Date(issue.createdAt).toLocaleDateString()} by {issue.authorGithubUsername} ·
        Labels: {issue.labels.length > 0 ? issue.labels.join(", ") : "none"}
      </p>
    </div>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="font-medium text-xs tracking-wide text-muted-foreground uppercase">{label}</p>
      {children}
    </div>
  );
}
