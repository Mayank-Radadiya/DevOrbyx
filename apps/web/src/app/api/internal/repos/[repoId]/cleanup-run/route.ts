import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, orgs, repos, runs } from "@/db";
import { getInstallationOctokit } from "@/lib/github";
import { verifyInternalApiSecret } from "@/lib/internal-auth";

export const dynamic = "force-dynamic";

const cleanupRunSchema = z.object({
  branchName: z.string().min(1),
  prNumber: z.number().int().positive().nullish(),
});

/**
 * Tasks 89/94 — internal run-cleanup endpoint (X-Internal-Secret gated).
 * Deletes the agent branch and closes the PR when one was opened. Idempotent:
 * missing refs/PRs are treated as already-cleaned.
 */
export async function POST(req: Request) {
  if (!verifyInternalApiSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const repoId = z.string().uuid().safeParse(new URL(req.url).pathname.split("/")[4]);
  const parsed = cleanupRunSchema.safeParse(await req.json().catch(() => null));
  if (!repoId.success || !parsed.success) {
    return NextResponse.json({ error: "Invalid repository or cleanup payload" }, { status: 400 });
  }
  const { branchName, prNumber } = parsed.data;

  const [row] = await db
    .select({
      fullName: repos.fullName,
      defaultBranch: repos.defaultBranch,
      installationId: orgs.githubInstallationId,
    })
    .from(repos)
    .innerJoin(orgs, eq(repos.orgId, orgs.id))
    .innerJoin(runs, eq(runs.repoId, repos.id))
    .where(
      and(
        eq(runs.repoId, repoId.data),
        eq(runs.branchName, branchName),
        prNumber == null ? isNull(runs.prNumber) : eq(runs.prNumber, prNumber)
      )
    )
    .limit(1);

  if (!row) {
    return NextResponse.json(
      { error: "Matching run not found for this repository" },
      { status: 404 }
    );
  }
  if (branchName === row.defaultBranch) {
    return NextResponse.json({ error: "Cannot clean up the default branch" }, { status: 409 });
  }
  if (!row.installationId) {
    return NextResponse.json({ cleaned: false, reason: "no GitHub App installation" });
  }

  const [owner, name] = row.fullName.split("/");
  if (!owner || !name) {
    return NextResponse.json({ cleaned: false, reason: "repo not synced to GitHub" });
  }

  const results: Record<string, string> = {};
  try {
    const octokit = getInstallationOctokit(row.installationId);

    // Close the PR first so deleting the ref cannot race a merge.
    if (prNumber) {
      try {
        const pr = await octokit.pulls.get({
          owner,
          repo: name,
          pull_number: prNumber,
        });
        if (pr.data.state === "open") {
          await octokit.pulls.update({
            owner,
            repo: name,
            pull_number: prNumber,
            state: "closed",
          });
          results.pr = `closed #${prNumber}`;
        } else {
          results.pr = `already ${pr.data.state}`;
        }
      } catch (err) {
        results.pr = `close skipped: ${err instanceof Error ? err.message.slice(0, 120) : "error"}`;
      }
    }

    try {
      await octokit.git.deleteRef({
        owner,
        repo: name,
        ref: `heads/${branchName}`,
      });
      results.branch = "deleted";
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      results.branch = message.includes("not found")
        ? "already absent"
        : `delete skipped: ${message.slice(0, 120)}`;
    }

    return NextResponse.json({ cleaned: true, ...results });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("cleanup-run failed:", message);
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 502 });
  }
}
