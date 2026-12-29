"use client";

import { formatSettingsTimestamp } from "@/components/settings/settings-timestamp";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Trash2, KeyRound, CheckCircle2, Loader2 } from "lucide-react";

type Provider = "anthropic" | "openai";

interface ByokRow {
  id: string;
  provider: string;
  isActive: boolean;
  updatedAt: string;
}

/** Lets owners manage masked provider credentials. */
export function ByokKeysManager({ orgId }: { orgId: string }) {
  const [rows, setRows] = useState<ByokRow[]>([]);
  const [provider, setProvider] = useState<Provider>("openai");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(null);
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/orgs/${orgId}/byok`);
      const payload = await res.json();
      setRows(payload.data ?? []);
      setListState(res.ok ? "ready" : "error");
    } catch {
      setListState("error");
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    if (key.trim().length < 8) {
      setNotice({ message: "Key looks too short.", error: true });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/orgs/${orgId}/byok`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, key: key.trim() }),
      });
      const payload = await res.json().catch(() => ({}));
      if (res.ok) {
        setNotice({ message: `${provider} key saved.` });
        setKey("");
        await load();
      } else {
        setNotice({ message: payload.error || "Failed to save key.", error: true });
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: string) {
    if (!window.confirm(`Remove the ${p} key? LLM calls will fall back to the platform key.`)) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}/byok?provider=${p}`, { method: "DELETE" });
      if (res.ok) {
        setNotice({ message: `${p} key removed.` });
        await load();
      } else {
        setNotice({ message: "Failed to remove key.", error: true });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="space-y-4" aria-labelledby="byok-form-title">
        <h2 id="byok-form-title" className="text-section font-medium tracking-tight">
          Add or replace a key
        </h2>
        <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
          <div className="space-y-1">
            <span id="byok-provider-label" className="text-sm font-medium">
              Provider
            </span>
            <Select value={provider} onValueChange={(v) => setProvider(v as Provider)}>
              <SelectTrigger
                aria-labelledby="byok-provider-label"
                className="w-full"
                data-testid="byok-provider-select"
                aria-label="Provider"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="openai">OpenAI</SelectItem>
                <SelectItem value="anthropic">Anthropic</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 space-y-1">
            <label className="text-sm font-medium" htmlFor="byok-key">
              API key
            </label>
            <Input
              id="byok-key"
              type="password"
              placeholder={provider === "openai" ? "sk-proj-…" : "sk-ant-…"}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              autoComplete="off"
              data-testid="byok-key-input"
            />
          </div>
          <Button
            onClick={() => void save()}
            disabled={busy}
            data-testid="byok-save"
            className="justify-self-start"
          >
            {busy ? (
              <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            ) : (
              <KeyRound aria-hidden="true" className="size-4" />
            )}
            Save key
          </Button>
        </div>
        <p className="text-muted-foreground text-sm">
          The key is sent once over TLS to Vault and never displayed again.
        </p>
        {notice?.error && (
          <Alert variant="destructive" data-testid="byok-notice">
            <AlertDescription>{notice.message}</AlertDescription>
          </Alert>
        )}
        <div role="status">
          {notice && !notice.error && (
            <p className="text-sm text-success" data-testid="byok-notice">
              {notice.message}
            </p>
          )}
        </div>
      </section>

      <section
        className="space-y-4 border-t border-hairline pt-6"
        aria-labelledby="byok-list-title"
        data-testid="byok-configured-list"
      >
        <h2 id="byok-list-title" className="text-section font-medium tracking-tight">
          Configured provider keys
        </h2>
        {listState === "loading" && (
          <div role="status">
            <span className="sr-only">Loading configured provider keys</span>
            <Skeleton aria-hidden="true" className="h-24 motion-reduce:animate-none" />
          </div>
        )}
        {listState === "error" && (
          <Alert variant="destructive">
            <AlertDescription className="space-y-3">
              <p>Provider keys could not be loaded.</p>
              <Button variant="outline" onClick={() => void load()}>
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {listState === "ready" && rows.length === 0 && (
          <EmptyState
            heading="h3"
            title="No provider keys configured"
            description="DevOrbyx is using platform keys. Save a provider key above to use it for this organization."
            className="rounded-[var(--radius-panel)] border border-hairline bg-surface"
          />
        )}
        {rows.length > 0 && (
          <Table
            aria-label="Configured provider key metadata"
            className="[&_td]:whitespace-normal [&_td]:leading-5 [&_th]:whitespace-normal"
            render={<div className="rounded-[var(--radius-panel)] border border-hairline" />}
          >
            <TableHeader>
              <TableRow className="border-hairline bg-surface">
                <TableHead scope="col">Provider</TableHead>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col">Last updated</TableHead>
                <TableHead scope="col" className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} className="border-hairline">
                  <TableCell className="font-medium capitalize wrap-anywhere">
                    {r.provider}
                  </TableCell>
                  <TableCell>
                    {r.isActive ? (
                      <Badge variant="secondary">
                        <CheckCircle2 aria-hidden="true" className="size-3 text-success" /> Active
                      </Badge>
                    ) : (
                      <Badge variant="outline">Inactive</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground tabular-nums">
                    {formatSettingsTimestamp(r.updatedAt)}
                  </TableCell>
                  <TableCell>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`Remove ${r.provider} key`}
                      onClick={() => void remove(r.provider)}
                    >
                      <Trash2 aria-hidden="true" className="size-4 text-danger" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
