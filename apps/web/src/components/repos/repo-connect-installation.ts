import type { OrgRole } from "@/db";
import { githubInstallStartPath } from "@/lib/github/install-url";

/** Normalizes GitHub's installation ID for connection state. */
export function normalizeInstallationId(id: string | null | undefined) {
  return id?.trim() || null;
}

/** Identifies a missing or revoked GitHub App installation. */
export function isInstallationUnavailable(error: string) {
  const message = error.toLowerCase();
  return ["github app not connected", "not found", "revoked"].some((text) =>
    message.includes(text)
  );
}

/** Resolves who can connect the app and where the connection action leads. */
export function getInstallationAction({
  orgId,
  orgSlug,
  githubAppSlug,
  installationId,
  isConnected,
  userRole,
}: {
  orgId: string;
  orgSlug: string;
  githubAppSlug?: string;
  installationId: string | null | undefined;
  isConnected: boolean;
  userRole: OrgRole;
}) {
  const canManage = userRole === "owner" || userRole === "maintainer";
  const canConnectGitHub = isConnected ? canManage : userRole === "owner";
  const connectGitHubUrl = githubAppSlug
    ? isConnected && installationId
      ? `https://github.com/settings/installations/${installationId}`
      : githubInstallStartPath(orgId)
    : `/dashboard/${orgSlug}/settings`;
  return { canConnectGitHub, connectGitHubUrl };
}

type PipelineState = "done" | "active" | "pending";

/** Describes the three onboarding steps from connection and indexing state. */
export function getInstallationPipeline(
  isConnected: boolean,
  {
    activeCount,
    indexingCount,
    readyCount,
  }: { activeCount: number; indexingCount: number; readyCount: number }
): { state: PipelineState; sublabel?: string }[] {
  return [
    {
      state: isConnected ? "done" : "active",
      sublabel: isConnected ? "Connected" : "Action required",
    },
    {
      state: activeCount > 0 ? "done" : isConnected ? "active" : "pending",
      sublabel:
        activeCount > 0 ? `${activeCount} active` : isConnected ? "Action required" : undefined,
    },
    {
      state: readyCount > 0 ? "done" : indexingCount > 0 ? "active" : "pending",
      sublabel:
        readyCount > 0
          ? `${readyCount} ready`
          : indexingCount > 0
            ? `${indexingCount} indexing…`
            : undefined,
    },
  ];
}
