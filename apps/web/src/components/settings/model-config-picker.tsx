"use client";

import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MODEL_CATALOG } from "@/lib/model-catalog";

type ConfigRow = { provider: string; modelName: string; isDefault: boolean };
type ByokRow = { provider: string; isActive?: boolean };

export function ModelConfigPicker({ orgId, repoId }: { orgId: string; repoId: string }) {
  const [configs, setConfigs] = useState<ConfigRow[]>([]);
  const [byok, setByok] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const base = `/api/orgs/${orgId}/repos/${repoId}`;
      const [cfgRes, byokRes] = await Promise.all([
        fetch(`${base}/model-config`),
        fetch(`/api/orgs/${orgId}/byok`),
      ]);
      if (cfgRes.ok) {
        const data = await cfgRes.json();
        const rows: ConfigRow[] = data.configs ?? [];
        setConfigs(rows);
        const def = rows.find((r) => r.isDefault) ?? rows[0];
        if (def) setSelected(def.modelName);
      }
      if (byokRes.ok) {
        const data = await byokRes.json();
        const rows: ByokRow[] = data.keys ?? [];
        setByok(new Set(rows.filter((r) => r.isActive !== false).map((r) => r.provider)));
      }
    })();
  }, [orgId, repoId]);

  async function save() {
    if (!selected) return;
    const model = MODEL_CATALOG.find((m) => m.name === selected);
    if (!model) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/model-config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: model.provider, modelName: model.name, isDefault: true }),
      });
      const data = await res.json();
      setNotice(res.ok ? "Model saved." : `Save failed: ${data.error ?? res.status}`);
      if (res.ok) {
        setConfigs((prev) => [
          ...prev.filter((r) => r.provider !== model.provider),
          { provider: model.provider, modelName: model.name, isDefault: true },
        ]);
      }
    } finally {
      setSaving(false);
    }
  }

  const chatModels = MODEL_CATALOG.filter((m) => !m.embedding);
  const providers = [...new Set(chatModels.map((m) => m.provider))];

  return (
    <div className="space-y-3" data-testid="model-config-picker">
      <Select value={selected} onValueChange={setSelected}>
        <SelectTrigger aria-label="Default model" className="w-72" data-testid="model-select">
          <SelectValue placeholder="Choose default model" />
        </SelectTrigger>
        <SelectContent>
          {providers.map((p) => (
            <div key={p} role="group" aria-label={`${p} models`}>
              <div className="px-2.5 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {p}
                {byok.has(p) ? " · BYOK" : ""}
              </div>
              {chatModels
                .filter((m) => m.provider === p)
                .map((m) => {
                  const current = configs.some(
                    (c) => c.provider === m.provider && c.modelName === m.name
                  );
                  return (
                    <SelectItem key={m.name} value={m.name}>
                      {m.label}
                      {current ? " (current)" : ""}
                    </SelectItem>
                  );
                })}
            </div>
          ))}
        </SelectContent>
      </Select>
      <div className="flex items-center gap-2">
        <Button onClick={save} disabled={!selected || saving} data-testid="model-save">
          Save model
        </Button>
        {byok.size > 0 && <Badge variant="secondary">BYOK active</Badge>}
      </div>
      {notice && (
        <p className="text-muted-foreground text-sm" data-testid="model-notice">
          {notice}
        </p>
      )}
    </div>
  );
}
