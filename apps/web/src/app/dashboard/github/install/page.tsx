import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth";
import {
  canManageGitHubInstallation,
  isGitHubInstallationId,
} from "@/lib/github/installation-authority";
import { issueGitHubInstallState } from "@/lib/github/installation-state";

import { GithubInstallCard } from "@/components/onboarding/github-install-card";

export const dynamic = "force-dynamic";

interface GitHubInstallPageProps {
  searchParams: Promise<{ installation_id?: string | string[] }>;
}

/** Prompts the GitHub installation administrator to create a new organization. */
export default async function GitHubInstallPage({ searchParams }: GitHubInstallPageProps) {
  const session = await getServerSession();
  if (!session?.user.id) redirect("/sign-in");

  const { installation_id: installationId } = await searchParams;
  let state: string | undefined;
  let error: string | undefined;
  if (
    !isGitHubInstallationId(installationId) ||
    !(await canManageGitHubInstallation(session.user.id, installationId))
  ) {
    error = "Sign in with the GitHub account that administers this installation and try again.";
  } else {
    try {
      state = await issueGitHubInstallState({
        userId: session.user.id,
        orgId: randomUUID(),
        action: "provision",
        installationId,
      });
    } catch {
      error = "GitHub setup is temporarily unavailable. Refresh this page to try again.";
    }
  }

  return (
    <GithubInstallCard
      installationId={typeof installationId === "string" ? installationId : undefined}
      state={state}
      error={error}
    />
  );
}
