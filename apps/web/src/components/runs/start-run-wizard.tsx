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
import { cn } from "@/lib/utils";

interface IssueOption {
  id: string;
  number: number;
  title: string;
}

interface StartRunWizardProps {
  orgId: string;
  slug: string;
  repoId: string;
}

const STEPS = ["Title", "Issue", "Review"] as const;

export function StartRunWizard({ orgId, slug, repoId }: StartRunWizardProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [issues, setIssues] = useState<IssueOption[]>([]);
  const [loadingIssues, setLoadingIssues] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<IssueOption | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || issues.length > 0) return;
    setLoadingIssues(true);
    fetch(`/api/orgs/${orgId}/repos/${repoId}/issues?page=1&pageSize=100`)
      .then((res) => res.json())
      .then((data: { success?: boolean; data?: IssueOption[]; issues?: IssueOption[] }) => {
        setIssues(data.data ?? data.issues ?? []);
      })
      .catch(() => setIssues([]))
      .finally(() => setLoadingIssues(false));
  }, [open, issues.length, orgId, repoId]);

  const filtered = useMemo(
    () =>
      query
        ? issues.filter((i) => `#${i.number} ${i.title}`.toLowerCase().includes(query.toLowerCase()))
        : issues,
    [issues, query]
  );

  const reset = () => {
    setStep(0);
    setTitle("");
    setQuery("");
    setSelected(null);
    setError(null);
  };

  const startRun = async () => {
    if (!selected || starting) return;
    setStarting(true);
    setError(null);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs`, {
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
      router.push(`/dashboard/${slug}/repos/${repoId}/runs/${data.runId}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unexpected error.");
    } finally {
      setStarting(false);
    }
  };

  return (
    <Button
      onClick={() => setOpen(true)}
      data-testid="start-run-button"
      className="gap-1.5"
    >
      <Sparkles className="size-4" />
      Start run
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
              Step {step + 1} of {STEPS.length} — {STEPS[step]}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2" data-testid="start-run-wizard">
            {step === 0 && (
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
                <p className="text-muted-foreground text-xs">
                  What should this run accomplish?
                </p>
              </div>
            )}

            {step === 1 && (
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

            {step === 2 && selected && (
              <div className="space-y-1 rounded-md border p-3 text-sm">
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
            {step === 0 && (
              <Button
                onClick={() => setStep(1)}
                disabled={title.trim().length === 0}
                data-testid="wizard-next"
              >
                Next <ArrowRight className="size-4" />
              </Button>
            )}
            {step === 1 && (
              <Button
                onClick={() => setStep(2)}
                disabled={!selected}
                data-testid="wizard-next"
              >
                Review <ArrowRight className="size-4" />
              </Button>
            )}
            {step === 2 && (
              <Button onClick={startRun} disabled={starting} data-testid="wizard-start">
                {starting ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                Start run
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Button>
  );
}
