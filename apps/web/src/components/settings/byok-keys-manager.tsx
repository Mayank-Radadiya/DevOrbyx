"use client";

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
import { Badge } from "@/components/ui/badge";
import { Trash2, KeyRound, CheckCircle2, Loader2 } from "lucide-react";

type Provider = "anthropic" | "openai";

interface ByokRow {
  id: string;
  provider: string;
  isActive: boolean;
  updatedAt: string;
}

export function ByokKeysManager({ orgId }: { orgId: string }) {
  const [rows, setRows] = useState<ByokRow[]>([]);
  const [provider, setProvider] = useState<Provider>("openai");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/orgs/${orgId}/byok`);
      const payload = await res.json();
      setRows(payload.data ?? []);
    } catch {
      // list is non-critical; keep previous
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    if (key.trim().length < 8) {
      setNotice("Key looks too short.");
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
        setNotice(`${provider} key saved.`);
        setKey("");
        await load();
      } else {
        setNotice(payload.error || "Failed to save key.");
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
        setNotice(`${p} key removed.`);
        await load();
      } else {
        setNotice("Failed to remove key.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="byok-provider">
              Provider
            </label>
            <Select value={provider} onValueChange={(v) => setProvider(v as Provider)}>
              <SelectTrigger
                className="w-44"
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
          <div className="min-w-64 flex-1 space-y-1">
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
          <Button onClick={() => void save()} disabled={busy} data-testid="byok-save">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
            Save key
          </Button>
        </div>
        <p className="text-muted-foreground mt-2 text-xs">
          The key is sent once over TLS to Vault and never displayed again.
        </p>
        {notice && (
          <p className="mt-2 text-sm" data-testid="byok-notice">
            {notice}
          </p>
        )}
      </div>

      <div className="rounded-lg border" data-testid="byok-configured-list">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Provider</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Last updated</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="text-muted-foreground text-center text-sm">
                  No provider keys configured — using platform keys.
                </TableCell>
              </TableRow>
            )}
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-medium capitalize">{r.provider}</TableCell>
                <TableCell>
                  {r.isActive ? (
                    <Badge variant="secondary">
                      <CheckCircle2 className="mr-1 size-3" /> active
                    </Badge>
                  ) : (
                    <Badge variant="outline">inactive</Badge>
                  )}
                </TableCell>
                <TableCell>{new Date(r.updatedAt).toLocaleString()}</TableCell>
                <TableCell>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Remove ${r.provider} key`}
                    onClick={() => void remove(r.provider)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
