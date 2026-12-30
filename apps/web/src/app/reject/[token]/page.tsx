import type { Metadata } from "next";
import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { XCircle } from "lucide-react";
import { db, repos, runs } from "@/db";
import { verifyMagicLinkToken } from "@/lib/auth/magic-links";
import { Card, CardContent, CardDescription, CardHeader, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { RejectionClient } from "./rejection-client";

import { rejectRunAction } from "./actions";
import { SetupFrame } from "@/components/onboarding/setup-frame";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Reject Run" };

interface RejectPageProps {
  params: Promise<{ token: string }> | { token: string };
}

/** Verifies the signed decision link and loads its scoped run summary. */
export default async function RejectMagicLinkPage(props: RejectPageProps) {
  const resolvedParams = await Promise.resolve(props.params);
  const token = resolvedParams?.token || "";

  // 1. Validate token server-side on initial GET load
  let tokenPayload = null;
  let validationError: string | null = null;

  try {
    tokenPayload = await verifyMagicLinkToken(token);
    if (tokenPayload.action !== "reject") {
      validationError = `Invalid link action: expected "reject", got "${tokenPayload.action}".`;
    }
  } catch (err: unknown) {
    validationError =
      err instanceof Error ? err.message : "This rejection link is expired or invalid.";
  }

  // 2. Query run details if token is valid
  let initialRunDetails:
    { id: string; title: string; repoName?: string; planSummary?: string } | undefined;

  if (tokenPayload && !validationError) {
    try {
      const [row] = await db
        .select({
          id: runs.id,
          status: runs.status,
          plan: runs.plan,
          repoName: repos.fullName,
        })
        .from(runs)
        .innerJoin(repos, eq(runs.repoId, repos.id))
        .where(and(eq(runs.id, tokenPayload.runId), eq(repos.orgId, tokenPayload.orgId)))
        .limit(1);

      if (row) {
        const plan = (row.plan as { summary?: string } | null) || {};
        const title = plan.summary || row.repoName || "DevOrbyx AI Run";
        initialRunDetails = {
          id: row.id,
          title,
          repoName: row.repoName,
          planSummary: plan.summary,
        };
      }
    } catch {
      // Non-fatal for initial render
    }
  }

  return (
    <SetupFrame>
      {validationError ? (
        /* Server-Rendered Expired / Invalid Token Card */
        <Card variant="outline" className="w-full min-w-0 bg-panel">
          <CardHeader className="gap-2 pb-4">
            <div className="mb-2 flex size-10 items-center justify-center rounded-lg border border-hairline bg-tint-danger">
              <XCircle aria-hidden="true" className="size-5 text-danger" />
            </div>
            <h1 className="text-title font-medium tracking-tight text-text wrap-anywhere">
              Invalid or Expired Rejection Link
            </h1>
            <CardDescription className="text-ui text-text-muted wrap-anywhere">
              {validationError}
            </CardDescription>
          </CardHeader>
          <CardContent className="text-caption text-text-muted">
            This magic link cannot be used. It may have expired, or the run was already approved or
            rejected.
          </CardContent>
          <CardFooter className="border-t border-hairline pt-4">
            <Button render={<Link href="/dashboard" />} className="min-h-(--target) w-full">
              <span>Go to Dashboard</span>
            </Button>
          </CardFooter>
        </Card>
      ) : (
        /* Client Component with Confirmation Screen and Reason Input */
        <RejectionClient
          token={token}
          initialRunDetails={initialRunDetails}
          actionHandler={rejectRunAction}
        />
      )}
    </SetupFrame>
  );
}

// Re-export RejectionClient for tests and component consumers
export { RejectionClient };
