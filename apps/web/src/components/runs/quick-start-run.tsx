"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toastManager } from "@/components/ui/toast";

/** Opens the title-only run dispatch form. */
export function QuickStartRun({
  orgId,
  repoId,
  basePath,
  primary = false,
}: {
  orgId: string;
  repoId: string;
  basePath: string;
  primary?: boolean;
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [starting, setStarting] = useState(false);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (starting || !title.trim()) return;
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
      router.push(`${basePath}/${data.runId}`);
    } finally {
      setStarting(false);
    }
  }

  return (
    <Dialog>
      <DialogTrigger
        render={<Button variant={primary ? "default" : "outline"} />}
        data-testid={primary ? "start-run-button" : undefined}
      >
        {primary && <Play aria-hidden="true" />}
        {primary ? "Start run" : "Start without an issue"}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Start a run</DialogTitle>
          <DialogDescription>
            Describe the change so the agent can draft a work plan.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={start}>
          <DialogPanel className="space-y-2">
            <Label htmlFor="quick-run-title">Run title</Label>
            <Input
              id="quick-run-title"
              name="title"
              autoComplete="off"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. Fix flaky auth test…"
              maxLength={500}
              disabled={starting}
            />
          </DialogPanel>
          <DialogFooter>
            <Button type="submit" disabled={starting || !title.trim()}>
              {starting && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}
              Start
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
