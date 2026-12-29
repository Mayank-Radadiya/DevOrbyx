"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { cn } from "@/lib/utils";

interface IssueOption {
  id: string;
  number: number;
  title: string;
}

interface RepoOption {
  id: string;
  fullName: string;
}

interface StartRunWizardProps {
  orgId: string;
  slug: string;
  /** Omit to start the flow with a repository-selection step (Task 125). */
  repoId?: string;
}

const BASE_STEPS = ["Title", "Issue", "Review"] as const;

/** Opens the guided flow for creating a run in a repository. */
export function StartRunWizard({ orgId, slug, repoId }: StartRunWizardProps) {
  const router = useRouter();
  const isHydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [repos, setRepos] = useState<RepoOption[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<RepoOption | null>(null);
  const [issues, setIssues] = useState<IssueOption[]>([]);
  const [loadingIssues, setLoadingIssues] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<IssueOption | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const steps = useMemo(
    () => (repoId ? BASE_STEPS : (["Repository", ...BASE_STEPS] as const)),
    [repoId]
  );
  // Repo step shifts every later index by one when repoId is omitted.
  const offset = repoId ? 0 : 1;
  const activeRepoId = repoId ?? selectedRepo?.id ?? "";

  useEffect(() => {
    if (!open || repoId || repos.length > 0) return;
    fetch(`/api/orgs/${orgId}/repos`)
      .then((res) => res.json())
      .then((data: RepoOption[] | { data?: RepoOption[] }) =>
        setRepos(Array.isArray(data) ? data : (data.data ?? []))
      )
      .catch(() => setRepos([]));
  }, [open, repoId, repos.length, orgId]);

  useEffect(() => {
    if (!open || !activeRepoId) return;
    let cancelled = false;
    setLoadingIssues(true);
    fetch(`/api/orgs/${orgId}/repos/${activeRepoId}/issues?page=1&pageSize=100`)
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to load issues");
        return res.json();
      })
      .then((data: { success?: boolean; data?: IssueOption[]; issues?: any[] }) => {
        if (cancelled) return;
        const raw = (data.data ?? data.issues ?? []) as any[];
        setIssues(
          raw.map((i: any) => ({
            id: i.id,
            number: i.number ?? i.githubIssueNumber ?? i.github_issue_number ?? 0,
            title: i.title,
          }))
        );
      })
      .catch(() => {
        if (!cancelled) setIssues([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingIssues(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, activeRepoId, orgId]);

  const filtered = useMemo(
    () =>
      query
        ? issues.filter((i) =>
            `#${i.number} ${i.title}`.toLowerCase().includes(query.toLowerCase())
          )
        : issues,
    [issues, query]
  );

  const reset = () => {
    setStep(0);
    setTitle("");
    setQuery("");
    setSelected(null);
    setSelectedRepo(null);
    setError(null);
  };

  const startRun = async () => {
    if (!selected || !activeRepoId || starting) return;
    setStarting(true);
    setError(null);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${activeRepoId}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ issueId: selected.id, title }),
      });
      const data = (await res.json()) as { runId?: string; error?: string };
      if (!res.ok || !data.runId) {
        throw new Error(data.error ?? "Could not start the run.");
      }
      setOpen(false);
      reset();
      router.push(`/dashboard/${slug}/repos/${activeRepoId}/runs/${data.runId}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unexpected error.");
    } finally {
      setStarting(false);
    }
  };

  return (
    <>
      <Button
        onClick={() => setOpen(true)}
        disabled={!isHydrated}
        data-testid="start-run-button"
        className="gap-1.5"
      >
        <Sparkles className="size-4" />
        Start run
      </Button>

      <Dialog
        open={open}
        onOpenChange={(next: boolean) => {
          setOpen(next);
          if (!next) reset();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start a run</DialogTitle>
            <DialogDescription>
              Step {step + 1} of {steps.length} — {steps[step]}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2" data-testid="start-run-wizard">
            {step === 0 && !repoId && (
              <div className="space-y-2">
                <Label htmlFor="run-repo">Repository</Label>
                {repos.length === 0 ? (
                  <p className="py-6 text-muted-foreground text-sm">
                    No active repositories. Connect one first.
                  </p>
                ) : (
                  <ul
                    className="max-h-56 space-y-1 overflow-y-auto"
                    data-testid="wizard-repo-options"
                  >
                    {repos.map((r) => (
                      <li key={r.id}>
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedRepo?.id !== r.id) {
                              // Repo switched → the cached issue list belongs to
                              // the previous repo; drop it and any selection.
                              setIssues([]);
                              setSelected(null);
                            }
                            setSelectedRepo(r);
                          }}
                          data-testid={`wizard-repo-${r.id}`}
                          className={cn(
                            "w-full rounded-md border px-3 py-2 text-left font-mono text-sm transition-colors",
                            selectedRepo?.id === r.id
                              ? "border-primary bg-primary/10"
                              : "border-border hover:bg-muted/50"
                          )}
                        >
                          {r.fullName}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {step === offset && (
              <div className="space-y-2">
                <Label htmlFor="run-title">Run title</Label>
                <Input
                  id="run-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Fix spend calculation bug"
                  autoFocus
                  data-testid="run-title-input"
                />
                <p className="text-muted-foreground text-xs">What should this run accomplish?</p>
              </div>
            )}

            {step === offset + 1 && (
              <div className="space-y-2">
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search issues…"
                  aria-label="Search issues"
                  data-testid="issue-search-input"
                />
                {loadingIssues ? (
                  <div className="flex items-center gap-2 py-6 text-muted-foreground text-sm">
                    <Loader2 className="size-4 animate-spin" /> Loading issues…
                  </div>
                ) : filtered.length === 0 ? (
                  <p className="py-6 text-muted-foreground text-sm">No open issues found.</p>
                ) : (
                  <ul className="max-h-56 space-y-1 overflow-y-auto" data-testid="issue-options">
                    {filtered.map((issue) => (
                      <li key={issue.id}>
                        <button
                          type="button"
                          onClick={() => setSelected(issue)}
                          data-testid={`issue-option-${issue.number}`}
                          className={cn(
                            "w-full rounded-md border px-3 py-2 text-left text-sm transition-colors",
                            selected?.id === issue.id
                              ? "border-primary bg-primary/10"
                              : "border-border hover:bg-muted/50"
                          )}
                        >
                          <span className="font-mono text-xs text-muted-foreground">
                            #{issue.number}
                          </span>{" "}
                          {issue.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {step === offset + 2 && selected && (
              <div className="space-y-1 rounded-md border p-3 text-sm">
                {!repoId && (
                  <p>
                    <span className="text-muted-foreground">Repo:</span>{" "}
                    <span className="font-mono">{selectedRepo?.fullName}</span>
                  </p>
                )}
                <p>
                  <span className="text-muted-foreground">Title:</span> {title}
                </p>
                <p>
                  <span className="text-muted-foreground">Issue:</span> #{selected.number}{" "}
                  {selected.title}
                </p>
                <p className="text-muted-foreground text-xs">
                  The agent will generate a plan, wait for approval, then execute.
                </p>
                {error && (
                  <p className="text-destructive text-xs" data-testid="start-run-error">
                    {error}
                  </p>
                )}
              </div>
            )}
          </div>

          <DialogFooter>
            {step > 0 && (
              <Button variant="ghost" onClick={() => setStep(step - 1)} disabled={starting}>
                <ArrowLeft className="size-4" /> Back
              </Button>
            )}
            {step === 0 && !repoId && (
              <Button onClick={() => setStep(1)} disabled={!selectedRepo} data-testid="wizard-next">
                Next <ArrowRight className="size-4" />
              </Button>
            )}
            {step === offset && repoId !== undefined && (
              <Button
                onClick={() => setStep(step + 1)}
                disabled={title.trim().length === 0}
                data-testid="wizard-next"
              >
                Next <ArrowRight className="size-4" />
              </Button>
            )}
            {step === offset + 1 && (
              <Button
                onClick={() => setStep(step + 1)}
                disabled={!selected}
                data-testid="wizard-next"
              >
                Review <ArrowRight className="size-4" />
              </Button>
            )}
            {step === offset + 2 && selected && (
              <Button onClick={startRun} disabled={starting} data-testid="wizard-start">
                {starting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Sparkles className="size-4" />
                )}
                Start run
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
