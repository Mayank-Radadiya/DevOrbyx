"use client";

import { useState } from "react";
import {
  Key,
  Copy,
  Check,
  Trash2,
  AlertTriangle,
  ShieldCheck,
  Plus,
  Building,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";
import type { ScimTokenMetadata } from "@/lib/scim";

export interface ScimConfigProps {
  orgId: string;
  orgSlug: string;
  initialToken: ScimTokenMetadata | null;
  baseUrl: string;
}

export function ScimConfig({ orgId, orgSlug: _orgSlug, initialToken, baseUrl }: ScimConfigProps) {
  const [token, setToken] = useState<ScimTokenMetadata | null>(initialToken);
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);
  const [revokeDialogOpen, setRevokeDialogOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRevoking, setIsRevoking] = useState(false);
  const [rawToken, setRawToken] = useState<string | null>(null);
  const [copiedBaseUrl, setCopiedBaseUrl] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);

  const copyToClipboard = async (text: string, isUrl: boolean) => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }

      if (isUrl) {
        setCopiedBaseUrl(true);
        setTimeout(() => setCopiedBaseUrl(false), 2000);
      } else {
        setCopiedToken(true);
        setTimeout(() => setCopiedToken(false), 2000);
      }

      toastManager.add({
        title: "Copied to Clipboard",
        description: isUrl ? "SCIM Base URL copied." : "SCIM Bearer token copied.",
        type: "success",
      });
    } catch {
      toastManager.add({
        title: "Copy Failed",
        description: "Please copy the text manually.",
        type: "error",
      });
    }
  };

  const handleGenerateToken = async () => {
    setIsGenerating(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}/scim/tokens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const data = await res.json();
      if (!res.ok || !data.token) {
        throw new Error(data.error || "Failed to generate SCIM token");
      }

      setRawToken(data.token);
      setToken({
        id: data.id,
        orgId: data.orgId,
        prefix: data.prefix,
        lastUsedAt: null,
        createdAt: new Date(data.createdAt),
      });

      toastManager.add({
        title: "SCIM Token Generated",
        description: "New SCIM Bearer token created successfully.",
        type: "success",
      });
    } catch (err: any) {
      toastManager.add({
        title: "Generation Error",
        description: err.message || "Failed to generate token",
        type: "error",
      });
      setGenerateDialogOpen(false);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRevokeToken = async () => {
    if (!token) return;
    setIsRevoking(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}/scim/tokens/${token.id}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to revoke token");
      }

      setToken(null);
      setRevokeDialogOpen(false);
      toastManager.add({
        title: "Token Revoked",
        description: "SCIM Bearer token revoked. Directory sync is now disabled.",
        type: "success",
      });
    } catch (err: any) {
      toastManager.add({
        title: "Revocation Error",
        description: err.message || "Failed to revoke token",
        type: "error",
      });
    } finally {
      setIsRevoking(false);
    }
  };

  const handleCloseGenerateModal = () => {
    setRawToken(null);
    setGenerateDialogOpen(false);
  };

  return (
    <div className="space-y-6" data-testid="scim-config-container">
      {/* SCIM Base URL Endpoint Card */}
      <Card className="border-border/80 shadow-sm">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-2">
            <Building className="size-5 text-primary" />
            <CardTitle className="text-lg font-semibold">SCIM 2.0 Base URL</CardTitle>
          </div>
          <CardDescription>
            Provide this endpoint URL in your Identity Provider (Okta, Azure AD, OneLogin) to
            connect DevOrbyx directory sync.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              SCIM Connector Base URL
            </Label>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border/80 bg-muted/50 p-2.5">
              <pre
                className="flex-1 overflow-x-auto font-mono text-xs font-medium text-foreground select-all"
                data-testid="scim-base-url"
              >
                {baseUrl}
              </pre>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => copyToClipboard(baseUrl, true)}
                className="shrink-0 gap-1.5 h-8 text-xs font-medium"
                data-testid="copy-base-url-button"
              >
                {copiedBaseUrl ? (
                  <>
                    <Check className="size-3.5 text-emerald-500" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" />
                    <span>Copy URL</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* SCIM API Bearer Token Card */}
      <Card className="border-border/80 shadow-sm">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border/60 pb-5">
          <div>
            <CardTitle className="text-lg font-semibold tracking-tight text-foreground flex items-center gap-2">
              <Key className="size-4 text-primary" />
              <span>SCIM Authentication Token</span>
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm text-muted-foreground mt-1">
              Bearer token used by your IdP to authenticate SCIM provisioning requests.
            </CardDescription>
          </div>

          {!token ? (
            <Button
              type="button"
              onClick={() => setGenerateDialogOpen(true)}
              data-testid="generate-scim-token-button"
              className="gap-1.5 self-start sm:self-auto font-medium shadow-xs"
            >
              <Plus className="size-4" />
              <span>Generate SCIM Token</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => setGenerateDialogOpen(true)}
              data-testid="regenerate-scim-token-button"
              className="gap-1.5 self-start sm:self-auto text-xs font-medium"
            >
              <RefreshCw className="size-3.5" />
              <span>Regenerate Token</span>
            </Button>
          )}
        </CardHeader>

        <CardContent className="pt-6">
          {!token ? (
            <div
              className="flex flex-col items-center justify-center p-6 text-center"
              data-testid="empty-scim-token-state"
            >
              <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary mb-3.5 ring-1 ring-primary/20">
                <Key className="size-6" />
              </div>
              <h3 className="text-base font-semibold text-foreground">No SCIM Token Configured</h3>
              <p className="text-sm text-muted-foreground max-w-md mt-1 mb-5">
                Generate an API Bearer token to connect your Identity Provider and enable automatic
                user provisioning and de-provisioning.
              </p>
              <Button
                type="button"
                onClick={() => setGenerateDialogOpen(true)}
                data-testid="empty-state-generate-button"
                className="gap-1.5"
              >
                <Plus className="size-4" />
                <span>Generate SCIM Token</span>
              </Button>
            </div>
          ) : (
            <div className="space-y-4" data-testid="active-scim-token-card">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-4 rounded-xl border border-border/80 bg-card/60 shadow-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-foreground">
                      Active Bearer Token
                    </span>
                    <Badge
                      variant="outline"
                      className="text-[11px] font-mono bg-primary/5 text-primary border-primary/20"
                    >
                      {token.prefix ? `${token.prefix}...` : "do_scim_••••"}
                    </Badge>
                    <Badge
                      variant="secondary"
                      className="text-[11px] font-normal text-emerald-600 dark:text-emerald-400 bg-emerald-500/10"
                    >
                      Active
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pt-1">
                    <span>
                      Created:{" "}
                      <strong className="font-medium text-foreground">
                        {new Date(token.createdAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </strong>
                    </span>
                    <span>•</span>
                    <span>
                      Last Used:{" "}
                      {token.lastUsedAt ? (
                        <strong className="font-medium text-foreground">
                          {new Date(token.lastUsedAt).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </strong>
                      ) : (
                        <span className="italic text-muted-foreground">Never</span>
                      )}
                    </span>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => setRevokeDialogOpen(true)}
                  data-testid="revoke-scim-token-button"
                  className="gap-1.5 self-start sm:self-auto text-xs"
                >
                  <Trash2 className="size-3.5" />
                  <span>Revoke Token</span>
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Identity Provider Configuration Guide */}
      <Card className="border-border/80 shadow-sm">
        <CardHeader className="pb-4">
          <CardTitle className="text-lg font-semibold">Identity Provider Setup Guide</CardTitle>
          <CardDescription>
            Step-by-step instructions for configuring automated SCIM directory sync in your IdP.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-muted-foreground">
          <div className="rounded-lg border border-border/60 p-4 space-y-2">
            <h4 className="font-semibold text-foreground flex items-center gap-1.5">
              <span>Okta SCIM Integration</span>
            </h4>
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-muted-foreground">
              <li>
                In your Okta Admin Console, navigate to <strong>Applications &gt; DevOrbyx</strong>.
              </li>
              <li>
                Under the <strong>Provisioning</strong> tab, click{" "}
                <strong>Configure SCIM Integration</strong>.
              </li>
              <li>
                Set <strong>SCIM connector base URL</strong> to the Base URL above.
              </li>
              <li>
                Set <strong>Unique identifier field for users</strong> to{" "}
                <code className="font-mono bg-muted px-1 py-0.5 rounded">userName</code>.
              </li>
              <li>
                Under <strong>Supported provisioning actions</strong>, select{" "}
                <strong>Push Users</strong> and <strong>Push Profile Updates</strong>.
              </li>
              <li>
                Set <strong>Authentication Mode</strong> to <strong>HTTP Header</strong> and paste
                your SCIM Bearer Token.
              </li>
            </ol>
          </div>

          <div className="rounded-lg border border-border/60 p-4 space-y-2">
            <h4 className="font-semibold text-foreground flex items-center gap-1.5">
              <span>Microsoft Entra ID (Azure AD)</span>
            </h4>
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-muted-foreground">
              <li>
                Go to <strong>Enterprise Applications</strong> in the Azure portal.
              </li>
              <li>
                Select your DevOrbyx application and navigate to{" "}
                <strong>Provisioning &gt; Admin Credentials</strong>.
              </li>
              <li>
                Enter the Base URL into <strong>Tenant URL</strong> and your token into{" "}
                <strong>Secret Token</strong>.
              </li>
              <li>
                Click <strong>Test Connection</strong> and save the settings.
              </li>
            </ol>
          </div>
        </CardContent>
      </Card>

      {/* Generate / Regenerate Token Dialog */}
      <Dialog open={generateDialogOpen} onOpenChange={setGenerateDialogOpen}>
        <DialogContent className="sm:max-w-lg" data-testid="generate-scim-dialog-content">
          {!rawToken ? (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-foreground font-semibold">
                  <Key className="size-5 text-primary" />
                  <span>{token ? "Regenerate SCIM Token" : "Generate SCIM Token"}</span>
                </DialogTitle>
                <DialogDescription>
                  {token
                    ? "Regenerating this token will instantly invalidate the current active token and disconnect any active directory sync until updated in your IdP."
                    : "Generate an API Bearer token for your corporate Identity Provider."}
                </DialogDescription>
              </DialogHeader>

              {token && (
                <Alert variant="destructive">
                  <AlertTriangle className="size-4 shrink-0" />
                  <AlertTitle>Warning</AlertTitle>
                  <AlertDescription className="text-xs">
                    Your IdP will fail authentication until you update it with the newly generated
                    token.
                  </AlertDescription>
                </Alert>
              )}

              <DialogFooter className="gap-2 sm:gap-0">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isGenerating}
                  onClick={() => setGenerateDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  loading={isGenerating}
                  disabled={isGenerating}
                  onClick={handleGenerateToken}
                  data-testid="confirm-generate-scim-token"
                  className="gap-1.5"
                >
                  <Key className="size-3.5" />
                  <span>{token ? "Regenerate Token" : "Generate Token"}</span>
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <div className="space-y-5" data-testid="scim-token-secret-display">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-foreground font-semibold">
                  <ShieldCheck className="size-5 text-emerald-500" />
                  <span>SCIM Token Generated</span>
                </DialogTitle>
                <DialogDescription>
                  Your new SCIM 2.0 Bearer token has been generated.
                </DialogDescription>
              </DialogHeader>

              <Alert
                variant="destructive"
                className="border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300"
                data-testid="scim-token-warning"
              >
                <AlertTriangle className="size-4 shrink-0 text-red-600 dark:text-red-400" />
                <AlertDescription className="font-bold text-xs sm:text-sm leading-snug">
                  Make sure to copy your SCIM Bearer token now. You won&apos;t be able to see it
                  again!
                </AlertDescription>
              </Alert>

              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  SCIM Bearer Token
                </Label>
                <div
                  className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/60 p-3 shadow-inner"
                  data-testid="scim-secret-box"
                >
                  <pre
                    className="flex-1 overflow-x-auto font-mono text-xs font-semibold text-foreground select-all py-1"
                    data-testid="raw-scim-token-value"
                  >
                    {rawToken}
                  </pre>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyToClipboard(rawToken, false)}
                    className="shrink-0 gap-1.5 font-medium shadow-xs"
                    data-testid="copy-scim-token-button"
                  >
                    {copiedToken ? (
                      <>
                        <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="size-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  onClick={handleCloseGenerateModal}
                  className="w-full sm:w-auto"
                  data-testid="close-scim-secret-modal"
                >
                  I have copied my token
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Revoke Confirmation Dialog */}
      <Dialog open={revokeDialogOpen} onOpenChange={setRevokeDialogOpen}>
        <DialogContent className="sm:max-w-md" data-testid="revoke-scim-dialog-content">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive font-semibold">
              <ShieldAlert className="size-5" />
              <span>Revoke SCIM Token</span>
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to revoke the SCIM API token? Your Identity Provider will
              immediately lose the ability to sync or provision users.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              disabled={isRevoking}
              onClick={() => setRevokeDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              loading={isRevoking}
              disabled={isRevoking}
              onClick={handleRevokeToken}
              data-testid="confirm-revoke-scim-token"
              className="gap-1.5"
            >
              <Trash2 className="size-3.5" />
              <span>Revoke Token</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
