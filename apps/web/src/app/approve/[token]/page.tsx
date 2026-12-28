import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { ArrowLeft, XCircle } from "lucide-react";
import { db, repos, runs } from "@/db";
import { verifyMagicLinkToken } from "@/lib/auth/magic-links";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { ApprovalClient } from "./approval-client";

export const dynamic = "force-dynamic";

interface ApprovePageProps {
  params: Promise<{ token: string }> | { token: string };
}

export default async function ApproveMagicLinkPage(props: ApprovePageProps) {
  const resolvedParams = await Promise.resolve(props.params);
  const token = resolvedParams?.token || "";

  // 1. Validate token server-side on initial GET load
  // Scanners executing HTTP GET evaluate this path without consuming the single-use token
  let tokenPayload = null;
  let validationError: string | null = null;

  try {
    tokenPayload = await verifyMagicLinkToken(token);
    if (tokenPayload.action !== "approve") {
      validationError = `Invalid link action: expected "approve", got "${tokenPayload.action}".`;
    }
  } catch (err: unknown) {
    validationError =
      err instanceof Error ? err.message : "This approval link is expired or invalid.";
  }

  // 2. If token is valid, query run details for initial display
  let initialRunDetails: { id: string; title: string; repoName?: string } | undefined;
  if (tokenPayload && !validationError) {
    try {
      const [row] = await db
        .select({
          id: runs.id,
          plan: runs.plan,
          status: runs.status,
          repoName: repos.fullName,
        })
        .from(runs)
        .innerJoin(repos, eq(runs.repoId, repos.id))
        .where(and(eq(runs.id, tokenPayload.runId), eq(repos.orgId, tokenPayload.orgId)))
        .limit(1);

      if (row) {
        const planObj = row.plan as { summary?: string } | null;
        const title = planObj?.summary || row.repoName || "DevOrbyx AI Run";
        initialRunDetails = {
          id: row.id,
          title,
          repoName: row.repoName,
        };
      }
    } catch {
      // Non-fatal for initial render
    }
  }

  return (
    <div className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-zinc-50 text-foreground selection:bg-blue-500/20 selection:text-blue-900 transition-colors duration-300 dark:bg-[#050506] dark:selection:text-blue-200">
      {/* Background vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_80%_70%_at_50%_50%,rgba(248,249,250,0.4)_0%,rgba(228,231,236,0.92)_100%)] dark:bg-[radial-gradient(ellipse_80%_70%_at_50%_50%,rgba(5,5,6,0.25)_0%,rgba(5,5,6,0.92)_100%)]"
      />

      {/* Header Bar */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between p-6">
        <Link
          href="/"
          className="pointer-events-auto group inline-flex items-center gap-2 rounded-full border border-zinc-200/80 bg-white/80 px-3.5 py-1.5 text-xs font-medium text-zinc-600 shadow-xs backdrop-blur-xl transition-all duration-200 hover:border-zinc-300 hover:bg-white hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-white/5 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:bg-white/6 dark:hover:text-zinc-200"
        >
          <ArrowLeft className="size-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
          <span>Home</span>
        </Link>

        <div className="pointer-events-auto">
          <ThemeToggle
            className="flex size-9 items-center justify-center rounded-xl border border-zinc-200/80 bg-white/80 text-zinc-600 shadow-xs backdrop-blur-xl transition-all duration-200 hover:border-zinc-300 hover:bg-white hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:bg-white/6 dark:hover:text-zinc-200"
            iconClassName="size-4"
            start="top-right"
            variant="circle-blur"
          />
        </div>
      </header>

      {/* Main Container */}
      <main className="relative z-10 flex w-full items-center justify-center p-4 sm:p-8">
        {validationError ? (
          /* Server-Rendered Expired / Invalid Token Card */
          <Card className="relative w-full max-w-lg overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/95 p-2 sm:p-6 shadow-2xl backdrop-blur-2xl dark:border-white/10 dark:bg-[#0a0b10]/95">
            <CardHeader className="text-center pt-8 pb-4">
              <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl border border-red-200 bg-red-50/80 shadow-sm dark:border-red-900/50 dark:bg-red-950/40">
                <XCircle className="size-8 text-red-600 dark:text-red-400" />
              </div>
              <CardTitle className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                Invalid or Expired Approval Link
              </CardTitle>
              <CardDescription className="text-sm text-zinc-500 dark:text-zinc-400 mt-2">
                {validationError}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-2 text-center text-xs text-zinc-500 dark:text-zinc-400">
              This magic link cannot be used. It may have expired, or the run was already approved
              or rejected.
            </CardContent>
            <CardFooter className="pt-4">
              <Button render={<Link href="/dashboard" />} className="w-full h-11 rounded-xl">
                <span>Go to Dashboard</span>
              </Button>
            </CardFooter>
          </Card>
        ) : (
          /* Client Component with Instant useActionState Auto-Execution */
          <ApprovalClient token={token} initialRunDetails={initialRunDetails} />
        )}
      </main>
    </div>
  );
}

// Re-export ApprovalClient for tests and component consumers
export { ApprovalClient };
