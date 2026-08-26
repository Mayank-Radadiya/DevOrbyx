import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs, repos } from "@/db";
import { getInstallationOctokit } from "@/lib/github";
import { verifyInternalApiSecret } from "@/lib/internal-auth";

export const dynamic = "force-dynamic";

interface CleanupRunBody {
  branchName?: string;
  prNumber?: number;
}

/**
 * Tasks 89/94 — internal run-cleanup endpoint (X-Internal-Secret gated).
 * Deletes the agent branch and closes the PR when one was opened. Idempotent:
 * missing refs/PRs are treated as already-cleaned.
 */
export async function POST(req: Request) {
  if (!verifyInternalApiSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: CleanupRunBody;
  try {
    body = (await req.json()) as CleanupRunBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const url = new URL(req.url);
  const repoIdParam = url.pathname.split("/")[4];
  if (!repoIdParam || !body.branchName) {
    return NextResponse.json({ error: "repo id and branchName are required" }, { status: 400 });
  }

  const [row] = await db
    .select({
      fullName: repos.fullName,
      installationId: orgs.githubInstallationId,
    })
    .from(repos)
    .innerJoin(orgs, eq(repos.orgId, orgs.id))
    .where(eq(repos.id, repoIdParam))
    .limit(1);

  if (!row) {
    return NextResponse.json({ error: "Repo not found" }, { status: 404 });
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
    if (body.prNumber) {
      try {
        const pr = await octokit.pulls.get({
          owner,
          repo: name,
          pull_number: body.prNumber,
        });
        if (pr.data.state === "open") {
          await octokit.pulls.update({
            owner,
            repo: name,
            pull_number: body.prNumber,
            state: "closed",
          });
          results.pr = `closed #${body.prNumber}`;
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
        ref: `heads/${body.branchName}`,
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
