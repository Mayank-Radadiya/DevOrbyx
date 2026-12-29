"use client";

import { formatSettingsTimestamp } from "@/components/settings/settings-timestamp";
import { useState } from "react";
import { Copy, Fingerprint, Loader2, Plus, Trash2 } from "lucide-react";
import type { PublicSsoConnection } from "@/lib/sso/connections";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";

interface SpConfig {
  acsUrl: string;
  entityId: string;
  baseUrl: string;
}

interface SSOConfigurationProps {
  orgId: string;
  orgSlug: string;
  initialConnections: PublicSsoConnection[];
  spConfig: SpConfig;
}

function CopyField({ label, value }: { label: string; value: string }) {
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      toastManager.add({
        title: "Copied to Clipboard",
        description: `${label} copied.`,
        type: "success",
      });
    } catch {
      toastManager.add({
        title: "Copy Failed",
        description: "Please copy the text manually.",
        type: "error",
      });
    }
  }

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex items-center gap-2">
        <code
          className="min-w-0 flex-1 wrap-anywhere rounded-(--radius-control) border border-border bg-background px-3 py-2 font-mono text-xs"
          data-testid={`sso-${label.toLowerCase().replace(/[^a-z]+/g, "-")}`}
        >
          {value}
        </code>
        <Button variant="outline" size="icon" onClick={handleCopy} aria-label={`Copy ${label}`}>
          <Copy className="size-4" />
        </Button>
      </div>
    </div>
  );
}

export function SSOConfiguration({ orgId, initialConnections, spConfig }: SSOConfigurationProps) {
  const [connections, setConnections] = useState<PublicSsoConnection[]>(initialConnections);
  const [provider, setProvider] = useState<"saml" | "oidc">("saml");
  const [tenant, setTenant] = useState("");
  const [metadataUrl, setMetadataUrl] = useState("");
  const [metadataXml, setMetadataXml] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PublicSsoConnection | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const body: Record<string, unknown> = { provider, tenant };
      if (provider === "saml") {
        if (metadataXml.trim()) body.metadataXml = metadataXml;
        else if (metadataUrl.trim()) body.metadataUrl = metadataUrl;
      } else {
        if (metadataUrl.trim()) body.metadataUrl = metadataUrl;
        body.clientId = clientId;
        body.clientSecret = clientSecret;
      }

      const res = await fetch(`/api/orgs/${orgId}/settings/sso`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        toastManager.add({
          title: "Could not save connection",
          description: data?.error ?? data?.details ?? "Check your IdP metadata and try again.",
          type: "error",
        });
        return;
      }

      setConnections((prev) => [...prev, data.connection]);
      setTenant("");
      setMetadataUrl("");
      setMetadataXml("");
      setClientId("");
      setClientSecret("");
      toastManager.add({
        title: "SSO connection saved",
        description: `Users on ${data.connection.tenant} can now sign in via SSO.`,
        type: "success",
      });
    } catch {
      toastManager.add({
        title: "Network error",
        description: "Could not reach the server. Please try again.",
        type: "error",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleEnforceToggle(connection: PublicSsoConnection, enforceSso: boolean) {
    const previous = connections;
    setConnections((prev) => prev.map((c) => (c.id === connection.id ? { ...c, enforceSso } : c)));
    const res = await fetch(`/api/orgs/${orgId}/settings/sso/${connection.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enforceSso }),
    });
    if (!res.ok) {
      setConnections(previous);
      toastManager.add({
        title: "Update failed",
        description: "Could not change domain enforcement.",
        type: "error",
      });
      return;
    }
    toastManager.add({
      title: enforceSso ? "SSO enforcement enabled" : "SSO enforcement disabled",
      description: enforceSso
        ? `Sign-in for @${connection.tenant} now requires your Identity Provider.`
        : `Standard sign-in is allowed again for @${connection.tenant}.`,
      type: "success",
    });
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    const res = await fetch(`/api/orgs/${orgId}/settings/sso/${target.id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      toastManager.add({
        title: "Delete failed",
        description: "Could not remove the SSO connection.",
        type: "error",
      });
      return;
    }
    setConnections((prev) => prev.filter((c) => c.id !== target.id));
    toastManager.add({
      title: "SSO connection removed",
      description: `${target.tenant} no longer signs in through this connection.`,
      type: "success",
    });
  }

  return (
    <div className="space-y-6" data-testid="sso-configuration">
      {/* Service Provider values to register on the IdP */}
      <Card variant="outline">
        <CardHeader>
          <CardTitle>
            <h2 className="flex items-center gap-2 text-base">
              <Fingerprint className="size-4 text-primary" />
              <span>Your DevOrbyx Service Provider details</span>
            </h2>
          </CardTitle>
          <CardDescription>
            Register these values in your Identity Provider when creating the DevOrbyx SAML
            application.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <CopyField label="ACS URL" value={spConfig.acsUrl} />
          <CopyField label="SP Entity ID" value={spConfig.entityId} />
        </CardContent>
      </Card>

      {/* Existing connections */}
      <Card variant="outline">
        <CardHeader>
          <CardTitle className="text-base">
            <h2>SSO Connections</h2>
          </CardTitle>
          <CardDescription>
            One connection per email domain. Toggle &quot;Enforce&quot; to require SSO for every
            user on that domain.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {connections.length === 0 && (
            <EmptyState
              heading="h3"
              className="rounded-(--radius-panel) border border-dashed border-border bg-background"
              title="No SSO connections yet"
              description="Use the form below to add a connection for your email domain."
            />
          )}
          {connections.map((connection) => (
            <div
              key={connection.id}
              className="flex flex-col gap-3 rounded-(--radius-panel) border border-border bg-background p-4 lg:flex-row lg:items-center lg:justify-between"
              data-testid="sso-connection-row"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 wrap-anywhere font-mono text-sm font-medium">
                    {connection.tenant}
                  </span>
                  <Badge variant="secondary" className="font-normal text-xs uppercase">
                    {connection.provider}
                  </Badge>
                  <Badge
                    variant={connection.status === "active" ? "success" : "secondary"}
                    className="font-normal text-xs capitalize"
                  >
                    {connection.status}
                  </Badge>
                </div>
                <p className="text-xs tabular-nums text-muted-foreground">
                  Added {formatSettingsTimestamp(connection.createdAt, "date")}
                </p>
              </div>
              <div className="flex items-center gap-4">
                <Label
                  htmlFor={`enforce-${connection.id}`}
                  className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"
                >
                  <Switch
                    id={`enforce-${connection.id}`}
                    checked={connection.enforceSso}
                    onCheckedChange={(checked) => handleEnforceToggle(connection, checked)}
                    data-testid={`enforce-toggle-${connection.tenant}`}
                  />
                  Enforce SSO for domain
                </Label>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete SSO connection for ${connection.tenant}`}
                  onClick={() => setDeleteTarget(connection)}
                >
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Add connection form */}
      <Card variant="outline">
        <CardHeader>
          <CardTitle>
            <h2 className="flex items-center gap-2 text-base">
              <Plus className="size-4 text-primary" />
              <span>Add SSO Connection</span>
            </h2>
          </CardTitle>
          <CardDescription>
            Paste your Identity Provider&apos;s metadata URL or XML (SAML), or its discovery URL and
            client credentials (OIDC).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-4" data-testid="sso-add-form">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <p id="sso-provider-label" className="text-sm font-medium">
                  Protocol
                </p>
                <Select value={provider} onValueChange={(v) => setProvider(v as "saml" | "oidc")}>
                  <SelectTrigger
                    aria-labelledby="sso-provider-label"
                    className="w-full"
                    data-testid="sso-provider-trigger"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="saml">SAML 2.0</SelectItem>
                    <SelectItem value="oidc">OpenID Connect</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sso-tenant">Email domain</Label>
                <Input
                  id="sso-tenant"
                  placeholder="acme.com"
                  value={tenant}
                  onChange={(e) => setTenant(e.target.value)}
                  required
                />
              </div>
            </div>

            {provider === "saml" ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="sso-metadata-url">Metadata URL (recommended)</Label>
                  <Input
                    id="sso-metadata-url"
                    type="url"
                    aria-describedby="sso-metadata-help"
                    placeholder="https://idp.acme.com/metadata.xml"
                    value={metadataUrl}
                    onChange={(e) => setMetadataUrl(e.target.value)}
                  />
                  <p id="sso-metadata-help" className="text-xs text-muted-foreground">
                    Certificates are refreshed automatically when your IdP rotates them.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sso-metadata-xml">Or paste Metadata XML</Label>
                  <Textarea
                    id="sso-metadata-xml"
                    rows={5}
                    placeholder="<EntityDescriptor ...>...</EntityDescriptor>"
                    value={metadataXml}
                    onChange={(e) => setMetadataXml(e.target.value)}
                    disabled={Boolean(metadataUrl.trim())}
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="sso-discovery-url">Discovery / Issuer URL</Label>
                  <Input
                    id="sso-discovery-url"
                    type="url"
                    placeholder="https://idp.acme.com/.well-known/openid-configuration"
                    value={metadataUrl}
                    onChange={(e) => setMetadataUrl(e.target.value)}
                    required
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="sso-client-id">Client ID</Label>
                    <Input
                      id="sso-client-id"
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sso-client-secret">Client Secret</Label>
                    <Input
                      id="sso-client-secret"
                      type="password"
                      value={clientSecret}
                      onChange={(e) => setClientSecret(e.target.value)}
                      required
                    />
                  </div>
                </div>
              </div>
            )}

            <Button type="submit" disabled={isSubmitting || !tenant.trim()}>
              {isSubmitting && (
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
              )}
              Save Connection
            </Button>
          </form>
        </CardContent>
      </Card>

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md" data-testid="delete-sso-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive font-semibold">
              <Trash2 className="size-5" />
              <span>Remove SSO connection?</span>
            </DialogTitle>
            <DialogDescription className="space-y-2 pt-1 text-sm text-muted-foreground">
              <span>
                Users on{" "}
                <strong className="font-semibold text-foreground">{deleteTarget?.tenant}</strong>{" "}
                will no longer be able to sign in with Single Sign-On
                {deleteTarget?.enforceSso
                  ? " and standard password sign-in will be re-enabled"
                  : ""}
                .
              </span>
              <span className="block text-destructive font-medium pt-1">
                This cannot be undone.
              </span>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2 sm:gap-0">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete} data-testid="confirm-delete-sso">
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
