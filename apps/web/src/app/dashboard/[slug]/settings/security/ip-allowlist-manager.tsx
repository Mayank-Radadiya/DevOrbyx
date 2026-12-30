"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Network, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toastManager } from "@/components/ui/toast";

export interface IpAllowlistRule {
  id: string;
  cidrBlock: string;
  description: string | null;
  createdAt: string;
}

interface IpAllowlistManagerProps {
  orgId: string;
  initialRules: IpAllowlistRule[];
}

/** Shows trusted networks, with the existing add and remove controls. */
export function IpAllowlistManager({ orgId, initialRules }: IpAllowlistManagerProps) {
  const [rules, setRules] = useState<IpAllowlistRule[]>(initialRules);
  const [cidrBlock, setCidrBlock] = useState("");
  const [description, setDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cidrBlock.trim() || isSubmitting) return;
    setIsSubmitting(true);

    try {
      const response = await fetch(`/api/orgs/${orgId}/security/ips`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cidrBlock: cidrBlock.trim(),
          description: description.trim() || undefined,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        ip?: IpAllowlistRule;
        error?: string;
      };

      if (!response.ok || !json.ip) {
        toastManager.add({
          title: "Could Not Add Rule",
          description: json.error || "Check the CIDR block and try again.",
          type: "error",
        });
        return;
      }

      setRules((prev) => [json.ip as IpAllowlistRule, ...prev]);
      setCidrBlock("");
      setDescription("");
      toastManager.add({
        title: "Rule Added",
        description: `${json.ip.cidrBlock} is now allowed.`,
        type: "success",
      });
    } catch {
      toastManager.add({
        title: "Network Error",
        description: "Could not reach the server. Please try again.",
        type: "error",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete(target: IpAllowlistRule) {
    if (deletingId) return;
    setDeletingId(target.id);
    const previous = rules;
    setRules((prev) => prev.filter((rule) => rule.id !== target.id));

    try {
      const res = await fetch(`/api/orgs/${orgId}/security/ips/${target.id}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to delete rule.");
      }
      toastManager.add({
        title: "Rule Removed",
        description: `${target.cidrBlock} is no longer allowed.`,
        type: "success",
      });
    } catch (error) {
      setRules(previous);
      toastManager.add({
        title: "Delete Failed",
        description: error instanceof Error ? error.message : "Please try again.",
        type: "error",
      });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <Card variant="outline" className="min-w-0">
      <CardHeader className="pb-4">
        <div className="flex items-center gap-2">
          <Network aria-hidden="true" className="text-primary size-5" />
          <CardTitle className="text-lg font-semibold">
            <h2>Allowed Networks</h2>
          </CardTitle>
        </div>
        <CardDescription>
          When at least one rule exists, dashboard and API access is restricted to these CIDR blocks
          (IPv4 and IPv6). An empty list means no network restriction.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <form
          onSubmit={handleAdd}
          className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] xl:items-end"
        >
          <div className="space-y-1.5">
            <Label htmlFor="cidr-block">CIDR block</Label>
            <Input
              id="cidr-block"
              placeholder="192.168.1.0/24 or 2001:db8::/64"
              value={cidrBlock}
              onChange={(event) => setCidrBlock(event.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cidr-description">Description (optional)</Label>
            <Input
              id="cidr-description"
              placeholder="London Office VPN"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={255}
            />
          </div>
          <Button type="submit" disabled={isSubmitting || !cidrBlock.trim()}>
            {isSubmitting ? (
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
            ) : (
              <Plus className="size-4" />
            )}
            Add Rule
          </Button>
        </form>

        {rules.length === 0 ? (
          <EmptyState
            heading="h3"
            className="rounded-(--radius-panel) border border-dashed border-hairline bg-background"
            title="No allowed networks yet"
            description="Add a CIDR block above. The first rule must include your current IP address to retain access to this organization."
          />
        ) : (
          <ul className="divide-y divide-hairline rounded-lg border border-hairline">
            {rules.map((rule) => (
              <li key={rule.id} className="flex items-center justify-between gap-3 p-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="wrap-anywhere font-mono text-sm font-medium">{rule.cidrBlock}</p>
                  <p className="text-muted-foreground wrap-anywhere text-xs">
                    {rule.description || "No description"}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${rule.cidrBlock}`}
                  disabled={deletingId === rule.id}
                  onClick={() => handleDelete(rule)}
                >
                  {deletingId === rule.id ? (
                    <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
                  ) : (
                    <Trash2 aria-hidden="true" className="size-4 text-destructive" />
                  )}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
