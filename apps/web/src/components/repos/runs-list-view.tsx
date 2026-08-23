"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Play } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toastManager } from "@/components/ui/toast";

export interface RunListItem {
  id: string;
  status: string;
  createdAt: string | Date;
}

interface RunsListViewProps {
  orgId: string;
  repoId: string;
  /** Org slug for dashboard navigation. */
  orgSlug: string;
  initialRuns: RunListItem[];
  canStart: boolean;
}

const MAX_LIST = 100;

/**
 * Task 68/71 companion — repo runs list with a minimal start-run form.
 * Creating a run inserts the row and starts the Temporal RunWorkflow.
 */
export function RunsListView({ orgId, repoId, orgSlug, initialRuns, canStart }: RunsListViewProps) {
  const router = useRouter();
  const [runs] = useState<RunListItem[]>(initialRuns);
  const [title, setTitle] = useState("");
  const [starting, setStarting] = useState(false);

  const start = async () => {
    if (!title.trim()) return;
    setStarting(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim() }),
      });
      const data = (await res.json()) as { runId?: string; error?: string };
      if (!res.ok || !data.runId) {
        toastManager.add({ title: "Could not start run", description: data.error, type: "error" });
        return;
      }
      router.push(`/dashboard/${orgSlug}/repos/${repoId}/runs/${data.runId}`);
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="space-y-6">
      {canStart && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Start a run</CardTitle>
            <CardDescription>
              Describe the change; the agent drafts a work plan for approval.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex gap-3">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Add pagination to the issues list"
              maxLength={500}
              onKeyDown={(e) => e.key === "Enter" && void start()}
              disabled={starting}
            />
            <Button onClick={() => void start()} disabled={starting || !title.trim()}>
              {starting ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
              <span>Start</span>
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="space-y-2">
        {runs.slice(0, MAX_LIST).map((run) => (
          <Link
            key={run.id}
            href={`/dashboard/${orgSlug}/repos/${repoId}/runs/${run.id}`}
            className="block rounded-lg border border-border/60 p-3 transition-colors hover:bg-muted/40"
          >
            <div className="flex items-center justify-between gap-3">
              <Badge
                variant={
                  run.status === "rejected"
                    ? "destructive"
                    : run.status === "awaiting_approval"
                      ? "secondary"
                      : "outline"
                }
                className="font-mono text-xs"
              >
                {run.status}
              </Badge>
              <span className="text-muted-foreground text-xs">
                {new Date(run.createdAt).toLocaleString()}
              </span>
            </div>
          </Link>
        ))}
        {runs.length === 0 && (
          <p className="text-muted-foreground py-8 text-center text-sm">No runs yet.</p>
        )}
      </div>
    </div>
  );
}
