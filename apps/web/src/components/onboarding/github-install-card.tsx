import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";

interface GithubInstallCardProps {
  installationId?: string;
  state?: string;
  error?: string;
}

/** Shows the verified installation before submitting the organization setup form. */
export function GithubInstallCard({ installationId, state, error }: GithubInstallCardProps) {
  return (
    <div className="mx-auto flex min-h-svh max-w-lg items-center px-4 py-8">
      <Card variant="outline" className="w-full bg-panel">
        <CardHeader>
          <h1 className="text-display font-medium tracking-display">
            Create an organization for GitHub
          </h1>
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
          {state && (
            <dl className="space-y-2 rounded-lg border border-hairline bg-surface p-4 text-ui">
              <div className="flex flex-wrap justify-between gap-x-3">
                <dt className="text-text-muted">GitHub installation</dt>
                <dd className="font-mono tabular-nums">{installationId}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-3">
                <dt className="text-text-muted">Installation authority</dt>
                <dd className="font-medium text-success">Administrator verified</dd>
              </div>
            </dl>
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
    </div>
  );
}
