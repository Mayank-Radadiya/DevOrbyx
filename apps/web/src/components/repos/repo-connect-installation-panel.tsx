import { useId, useState } from "react";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Info,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { toastManager } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { GitHubIcon } from "./repo-connect-github-icon";
import { RepoConnectPermissions } from "./repo-connect-permissions";
import { RepoConnectPipeline } from "./repo-connect-pipeline";

/** Displays the installation action, onboarding pipeline and GitHub permission details. */
export function RepoConnectInstallationPanel({
  orgName,
  githubAppSlug,
  installationId,
  isAppNotConnected,
  isConnected,
  isConnecting,
  canManage,
  canConnectGitHub,
  connectGitHubUrl,
  handleConnectClick,
  activeCount,
  readyCount,
  indexingCount,
}: {
  orgName: string;
  githubAppSlug?: string;
  installationId: string | null | undefined;
  isAppNotConnected: boolean;
  isConnected: boolean;
  isConnecting: boolean;
  canManage: boolean;
  canConnectGitHub: boolean;
  connectGitHubUrl: string;
  handleConnectClick: () => void;
  activeCount: number;
  readyCount: number;
  indexingCount: number;
}) {
  const permissionsDisclosureId = useId();
  const [showPermissions, setShowPermissions] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const handleCopyInstallationId = () => {
    const instId = installationId;
    if (!instId) return;
    navigator.clipboard.writeText(instId);
    setCopiedId(true);
    toastManager.add({
      title: "Copied to clipboard",
      description: `Installation ID ${instId} copied.`,
      type: "success",
    });
    setTimeout(() => setCopiedId(false), 2000);
  };
  const actionProps = {
    href: connectGitHubUrl,
    target: githubAppSlug ? "_blank" : "_self",
    rel: githubAppSlug ? "noopener noreferrer" : undefined,
    onClick: handleConnectClick,
  };
  const actionVariant = isConnected ? "outline" : "default";
  const actionIcon = isConnecting ? (
    <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
  ) : (
    <GitHubIcon className="size-4" />
  );
  const actionArrow = !isConnecting && <ArrowUpRight aria-hidden="true" className="size-4" />;

  return (
    <Card
      className="@container space-y-4 p-4 sm:p-6"
      data-testid={isAppNotConnected ? "unconnected-state-card" : "hero-connection-card"}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 basis-72 items-start gap-3 sm:gap-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-background">
            <GitHubIcon className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl leading-tight font-semibold tracking-tight wrap-anywhere">
              {isConnected ? "GitHub Connected" : "Connect GitHub Organization"}
            </h1>
            <p className="mt-2 max-w-prose text-sm wrap-anywhere text-muted-foreground">
              {isConnected
                ? `GitHub App is active for ${orgName}. Activate repositories below to enable autonomous AST indexing, live PR reviews, and multi-agent triage.`
                : "Grant DevOrbyx read access to your repositories. Autonomous agents will extract AST symbols, track dependencies, and review incoming pull requests in real time."}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {isConnected ? (
                <Badge variant="success">
                  <CheckCircle2 aria-hidden="true" />
                  Active
                </Badge>
              ) : (
                <Badge variant="secondary">Not connected</Badge>
              )}
              {isConnected && installationId && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={handleCopyInstallationId}
                  className="h-auto min-h-7 max-w-full py-1 font-mono text-xs whitespace-normal"
                  aria-label={`Copy installation ID: ${installationId}`}
                  title="Click to copy Installation ID"
                >
                  {copiedId ? (
                    <Check aria-hidden="true" className="text-success" />
                  ) : (
                    <Copy aria-hidden="true" />
                  )}
                  <span className="min-w-0 wrap-anywhere">{`ID: ${installationId}`}</span>
                </Button>
              )}
            </div>
          </div>
        </div>

        {canConnectGitHub ? (
          <>
            <a
              {...actionProps}
              className={cn(buttonVariants({ variant: actionVariant }), "hidden sm:inline-flex")}
              data-testid="connect-github-cta"
            >
              {actionIcon}
              {isConnecting ? "Connecting…" : isConnected ? "Configure" : "Connect GitHub"}
              {actionArrow}
            </a>
            <a
              {...actionProps}
              className={cn(buttonVariants({ variant: actionVariant }), "w-full sm:hidden")}
              data-testid="connect-github-cta-mobile"
            >
              {actionIcon}
              {isConnecting
                ? "Connecting…"
                : isConnected
                  ? "Configure in GitHub"
                  : "Connect GitHub"}
              {actionArrow}
            </a>
          </>
        ) : (
          <p className="flex max-w-[28ch] items-start gap-2 text-caption text-muted-foreground">
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>
              {canManage
                ? "Contact an org owner to connect GitHub."
                : "You have viewer/contributor access. Only organization Maintainers and Owners can activate new repositories."}
            </span>
          </p>
        )}
      </div>

      <RepoConnectPipeline
        isConnected={isConnected}
        activeCount={activeCount}
        readyCount={readyCount}
        indexingCount={indexingCount}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <Button
          variant="ghost"
          onClick={() => setShowPermissions((prev) => !prev)}
          aria-expanded={showPermissions}
          aria-controls={permissionsDisclosureId}
        >
          <ShieldCheck aria-hidden="true" />
          <span>{showPermissions ? "Hide scopes" : "View required scopes"}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "motion-safe:transition-transform motion-safe:duration-(--duration-press)",
              showPermissions && "rotate-180"
            )}
          />
        </Button>
        <span className="hidden text-caption text-muted-foreground md:inline">
          Multi-Agent Ingestion Engine
        </span>
      </div>

      <RepoConnectPermissions id={permissionsDisclosureId} open={showPermissions} />
    </Card>
  );
}
