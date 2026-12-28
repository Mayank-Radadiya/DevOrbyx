import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth";
import {
  canManageGitHubInstallation,
  isGitHubInstallationId,
} from "@/lib/github/installation-authority";
import { issueGitHubInstallState } from "@/lib/github/installation-state";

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
    <main className="mx-auto flex min-h-svh max-w-lg items-center px-4 py-8">
      <Card className="w-full">
        <CardHeader>
          <h1 className="font-semibold">Create an organization for GitHub</h1>
          <CardDescription>
            {state
              ? `Create a DevOrbyx organization and link GitHub installation ${installationId} to it.`
              : "Create a DevOrbyx organization and link your GitHub App installation to it."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <form action="/api/github/callback" method="post" className="flex flex-wrap gap-2">
            {state && (
              <>
                <input type="hidden" name="state" value={state} />
                <Button type="submit">Create organization</Button>
              </>
            )}
            <Button variant="outline" render={<Link href="/dashboard" />}>
              Back to dashboard
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
