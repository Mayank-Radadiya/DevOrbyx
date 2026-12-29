"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { BudgetCapsList } from "./budget-caps-list";
import { CAP_TYPE_LABELS, type BudgetCapRow } from "./budget-cap-types";

interface RepoOption {
  id: string;
  fullName: string;
}

interface IssueOption {
  id: string;
  number: number;
  title: string;
}

type BudgetField = "capType" | "capAmount" | "repoId" | "issueId";
interface SaveError {
  message: string;
  fields?: Partial<Record<BudgetField, string[]>>;
}

const selectTriggerClass = "min-h-9 rounded-md motion-reduce:[&_svg]:transition-none";
const selectContentClass = "motion-reduce:transition-none";

/** Manages cap actions and associates request feedback with the relevant fields. */
export function BudgetCapsManager({ orgId }: { orgId: string }) {
  const router = useRouter();
  const id = useId();
  const [caps, setCaps] = useState<BudgetCapRow[]>([]);
  const [reposList, setReposList] = useState<RepoOption[]>([]);
  const [issuesList, setIssuesList] = useState<IssueOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState<SaveError | null>(null);
  const [saved, setSaved] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // form state
  const [capType, setCapType] = useState<BudgetCapRow["capType"]>("per_repo_monthly");
  const [amount, setAmount] = useState("25");
  const [repoId, setRepoId] = useState("");
  const [issueId, setIssueId] = useState("");

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const [capsRes, reposRes, issuesRes] = await Promise.all([
        fetch(`/api/orgs/${orgId}/budget-caps`),
        fetch(`/api/orgs/${orgId}/repos`),
        fetch(`/api/orgs/${orgId}/issues?page=1&pageSize=100`),
      ]);
      if (capsRes.ok) setCaps((await capsRes.json()).data ?? []);
      if (!capsRes.ok || !reposRes.ok || !issuesRes.ok) setLoadError(true);
      if (reposRes.ok) {
        const payload = await reposRes.json();
        setReposList(Array.isArray(payload) ? payload : (payload.repos ?? payload.data ?? []));
      }
      if (issuesRes.ok) {
        const payload = await issuesRes.json();
        setIssuesList((payload.issues ?? payload.data ?? []) as IssueOption[]);
      }
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    setSaveError(null);
    setSaved(false);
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
      const payload: {
        error?: string;
        details?: { fieldErrors?: SaveError["fields"]; formErrors?: string[] };
      } = await res.json();
      if (!res.ok) {
        setSaveError({
          message: payload.error ?? "Failed to save cap",
          fields: {
            ...payload.details?.fieldErrors,
            ...(capType === "per_issue" && !issueId && payload.details?.formErrors?.length
              ? { issueId: ["Select an issue for a per-issue cap."] }
              : {}),
            ...(res.status === 404 && payload.error === "Issue not found in this scope"
              ? { issueId: [payload.error] }
              : {}),
            ...(res.status === 404 && payload.error === "Repository not found"
              ? { repoId: [payload.error] }
              : {}),
          },
        });
        return;
      }
      await load();
      router.refresh();
      setSaved(true);
    } catch {
      setSaveError({ message: "Failed to save cap. Try saving again." });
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

  function fieldA11y(field: BudgetField) {
    const invalid = Boolean(saveError?.fields?.[field]?.length);
    return {
      "aria-invalid": invalid || undefined,
      "aria-describedby": invalid ? `${id}-${field}-error` : undefined,
    };
  }

  return (
    <div className="space-y-6">
      <Card variant="outline">
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            New budget cap
          </CardTitle>
          <CardDescription>
            Runs are paused before exceeding their matching cap. Monthly caps reset daily when their
            billing window elapses.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span id={`${id}-type`} className="text-sm font-medium">
                Cap type
              </span>
              <Select
                value={capType}
                onValueChange={(v) => setCapType(v as BudgetCapRow["capType"])}
              >
                <SelectTrigger
                  data-testid="cap-type-select"
                  className={selectTriggerClass}
                  aria-labelledby={`${id}-type`}
                  {...fieldA11y("capType")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className={selectContentClass}>
                  {(Object.keys(CAP_TYPE_LABELS) as BudgetCapRow["capType"][]).map((t) => (
                    <SelectItem key={t} value={t}>
                      {CAP_TYPE_LABELS[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${id}-amount`} className="text-sm font-medium">
                Amount (USD)
              </label>
              <Input
                id={`${id}-amount`}
                className="rounded-md tabular-nums"
                size="lg"
                {...fieldA11y("capAmount")}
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
              <span id={`${id}-repo`} className="text-sm font-medium">
                Repository
              </span>
              <Select value={repoId || undefined} onValueChange={setRepoId}>
                <SelectTrigger
                  data-testid="cap-repo-select"
                  className={selectTriggerClass}
                  aria-labelledby={`${id}-repo`}
                  {...fieldA11y("repoId")}
                >
                  <SelectValue placeholder="Organization-wide" />
                </SelectTrigger>
                <SelectContent className={selectContentClass}>
                  {reposList.map((r) => (
                    <SelectItem key={r.id} value={r.id} className="wrap-anywhere">
                      {r.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {capType === "per_issue" ? (
            <div className="space-y-1.5">
              <span id={`${id}-issue`} className="text-sm font-medium">
                Issue
              </span>
              <Select value={issueId || undefined} onValueChange={setIssueId}>
                <SelectTrigger
                  data-testid="cap-issue-select"
                  className={selectTriggerClass}
                  aria-labelledby={`${id}-issue`}
                  {...fieldA11y("issueId")}
                >
                  <SelectValue placeholder="Select an issue" />
                </SelectTrigger>
                <SelectContent className={selectContentClass}>
                  {issuesList.map((i) => (
                    <SelectItem key={i.id} value={i.id} className="tabular-nums wrap-anywhere">
                      {`#${i.number} — ${i.title}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {saveError && (
            <Alert variant="destructive" id={`${id}-save-error`}>
              <h3 className="font-semibold">{saveError.message}</h3>
              {Object.entries(saveError.fields ?? {}).map(([field, messages]) =>
                messages.length > 0 ? (
                  <AlertDescription key={field} id={`${id}-${field}-error`}>
                    {messages.join(" ")}
                  </AlertDescription>
                ) : null
              )}
            </Alert>
          )}

          <Button
            onClick={() => void submit()}
            disabled={saving || Number(amount) <= 0}
            aria-describedby={saveError ? `${id}-save-error` : undefined}
          >
            {saving ? (
              <Spinner className="size-4 motion-reduce:animate-none" />
            ) : (
              <Plus aria-hidden="true" className="size-4" />
            )}
            Save cap
          </Button>
          <p role="status" className={saved ? "text-sm font-medium text-success" : "sr-only"}>
            {saved ? "Saved budget cap." : ""}
          </p>
        </CardContent>
      </Card>

      <BudgetCapsList
        caps={caps}
        loading={loading}
        error={loadError}
        deletingId={deletingId}
        onDelete={(capId) => void remove(capId)}
      />
    </div>
  );
}
