"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface BudgetCapRow {
  id: string;
  capType: "per_issue" | "per_repo_monthly" | "per_org_monthly";
  capAmount: string;
  currentSpend: string;
  repoId: string | null;
  repoName: string | null;
  issueId: string | null;
  issueNumber: number | null;
  issueTitle: string | null;
}

interface RepoOption {
  id: string;
  fullName: string;
}

interface IssueOption {
  id: string;
  number: number;
  title: string;
}

const CAP_TYPE_LABELS: Record<BudgetCapRow["capType"], string> = {
  per_issue: "Per issue",
  per_repo_monthly: "Per repo / monthly",
  per_org_monthly: "Org-wide / monthly",
};

export function BudgetCapsManager({ orgId }: { orgId: string }) {
  const router = useRouter();
  const [caps, setCaps] = useState<BudgetCapRow[]>([]);
  const [reposList, setReposList] = useState<RepoOption[]>([]);
  const [issuesList, setIssuesList] = useState<IssueOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // form state
  const [capType, setCapType] = useState<BudgetCapRow["capType"]>("per_repo_monthly");
  const [amount, setAmount] = useState("25");
  const [repoId, setRepoId] = useState("");
  const [issueId, setIssueId] = useState("");

  const load = useCallback(async () => {
    try {
      const [capsRes, reposRes, issuesRes] = await Promise.all([
        fetch(`/api/orgs/${orgId}/budget-caps`),
        fetch(`/api/orgs/${orgId}/repos`),
        fetch(`/api/orgs/${orgId}/issues?page=1&pageSize=100`),
      ]);
      if (capsRes.ok) setCaps((await capsRes.json()).data ?? []);
      if (reposRes.ok) {
        const payload = await reposRes.json();
        setReposList(Array.isArray(payload) ? payload : (payload.repos ?? payload.data ?? []));
      }
      if (issuesRes.ok) {
        const payload = await issuesRes.json();
        setIssuesList((payload.issues ?? payload.data ?? []) as IssueOption[]);
      }
    } catch {
      setError("Failed to load budget caps");
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    setError(null);
    setSaving(true);
    try {
      const body: Record<string, unknown> = { capType, capAmount: Number(amount) };
      if (capType === "per_repo_monthly" && repoId) body.repoId = repoId;
      if (capType === "per_issue") body.issueId = issueId;

      const res = await fetch(`/api/orgs/${orgId}/budget-caps`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await res.json();
      if (!res.ok) {
        setError(payload.error ?? "Failed to save cap");
        return;
      }
      await load();
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/orgs/${orgId}/budget-caps/${id}`, { method: "DELETE" });
      if (res.ok) {
        setCaps((prev) => prev.filter((c) => c.id !== id));
        router.refresh();
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>New budget cap</CardTitle>
          <CardDescription>
            Runs are paused before exceeding their matching cap. Monthly caps reset daily when their
            billing window elapses.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Cap type</label>
              <Select
                value={capType}
                onValueChange={(v) => setCapType(v as BudgetCapRow["capType"])}
              >
                <SelectTrigger data-testid="cap-type-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CAP_TYPE_LABELS) as BudgetCapRow["capType"][]).map((t) => (
                    <SelectItem key={t} value={t}>
                      {CAP_TYPE_LABELS[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Amount (USD)</label>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="25.00"
              />
            </div>
          </div>

          {capType === "per_repo_monthly" ? (
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Repository</label>
              <Select value={repoId || undefined} onValueChange={setRepoId}>
                <SelectTrigger data-testid="cap-repo-select">
                  <SelectValue placeholder="Organization-wide" />
                </SelectTrigger>
                <SelectContent>
                  {reposList.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {capType === "per_issue" ? (
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Issue</label>
              <Select value={issueId || undefined} onValueChange={setIssueId}>
                <SelectTrigger data-testid="cap-issue-select">
                  <SelectValue placeholder="Select an issue" />
                </SelectTrigger>
                <SelectContent>
                  {issuesList.map((i) => (
                    <SelectItem key={i.id} value={i.id}>
                      #{i.number} — {i.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {error ? (
            <p className="flex items-center gap-1.5 text-destructive text-sm">
              <AlertTriangle className="size-4" /> {error}
            </p>
          ) : null}

          <Button onClick={() => void submit()} disabled={saving || Number(amount) <= 0}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            Save cap
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Existing caps</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : caps.length === 0 ? (
            <p className="text-muted-foreground text-sm">No caps configured yet.</p>
          ) : (
            caps.map((c) => {
              const cap = Number(c.capAmount);
              const spent = Number(c.currentSpend);
              const pct = Math.min((spent / cap) * 100, 100);
              const warn = pct >= 80;
              return (
                <div key={c.id} className="space-y-1.5 rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate text-sm font-medium">
                        {CAP_TYPE_LABELS[c.capType]}
                        {c.repoName ? ` · ${c.repoName}` : ""}
                        {c.issueNumber !== null ? ` · #${c.issueNumber}` : ""}
                      </p>
                      <p
                        className={`font-mono text-xs ${warn ? "font-semibold text-destructive" : "text-muted-foreground"}`}
                      >
                        ${spent.toFixed(6)} of ${cap.toFixed(2)} spent
                        {warn ? " — ⚠ ≥80%" : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {warn ? <Badge variant="destructive">≥80%</Badge> : null}
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Delete cap"
                        onClick={() => void remove(c.id)}
                        disabled={deletingId === c.id}
                      >
                        {deletingId === c.id ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Trash2 className="size-4" />
                        )}
                      </Button>
                    </div>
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
  );
}
