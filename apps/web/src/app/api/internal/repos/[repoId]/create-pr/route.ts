import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs, repos, runs, users } from "@/db";
import { getInstallationOctokit } from "@/lib/github";
import { verifyInternalApiSecret } from "@/lib/internal-auth";

export const dynamic = "force-dynamic";

/**
 * Task 85/99: attribute the squashed commit to the human approver via
 * Co-authored-by. No approver (unapproved run) → no trailer.
 */
function buildCoAuthoredTrailer(approver: { githubId: string; githubUsername: string }): string {
  const displayName = approver.githubUsername.replace(/[\r\n]+/g, " ").trim();
  const email = `${approver.githubId}+${approver.githubUsername}@users.noreply.github.com`;
  return `Co-authored-by: ${displayName} <${email}>`;
}

interface CreatePrBody {
  runId?: string;
  branchName?: string;
  title?: string;
  body?: string;
  files?: Array<{ path: string; content: string }>;
}

/**
 * Task 99 — internal PR creation endpoint (X-Internal-Secret gated).
 * Reuses the existing GitHub App installation client; the Python agent
 * activity builds the changed-file payload and calls this route.
 */
export async function POST(req: Request) {
  if (!verifyInternalApiSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: CreatePrBody;
  try {
    body = (await req.json()) as CreatePrBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const url = new URL(req.url);
  // /api/internal/repos/[repoId]/create-pr → index 4 is the repoId
  const repoIdParam = url.pathname.split("/")[4];
  const files = body.files ?? [];

  if (!repoIdParam) {
    return NextResponse.json({ error: "Missing repo id" }, { status: 400 });
  }
  if (!body.runId || !body.branchName || !body.title) {
    return NextResponse.json(
      { error: "runId, branchName and title are required" },
      { status: 400 }
    );
  }

  const [row] = await db
    .select({
      githubRepoId: repos.githubRepoId,
      defaultBranch: repos.defaultBranch,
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
    return NextResponse.json({
      skipped: true,
      reason: "no GitHub App installation",
    });
  }

  const [owner, name] = row.fullName.split("/");
  if (!owner || !name || !row.githubRepoId) {
    return NextResponse.json({ skipped: true, reason: "repo not synced to GitHub" });
  }

  const [approver] = await db
    .select({
      githubId: users.githubId,
      githubUsername: users.githubUsername,
    })
    .from(runs)
    .innerJoin(users, eq(users.id, runs.approvedByUserId))
    .where(eq(runs.id, body.runId))
    .limit(1);
  const coAuthoredTrailer = approver ? buildCoAuthoredTrailer(approver) : null;

  try {
    const octokit = getInstallationOctokit(row.installationId);

    // Base branch head
    const baseRef = await octokit.git.getRef({
      owner,
      repo: name,
      ref: `heads/${row.defaultBranch}`,
    });
    const baseSha = baseRef.data.object.sha;

    // Ensure the run branch exists (create from base when missing)
    try {
      await octokit.git.getRef({ owner, repo: name, ref: `heads/${body.branchName}` });
    } catch {
      await octokit.git.createRef({
        owner,
        repo: name,
        ref: `refs/heads/${body.branchName}`,
        sha: baseSha,
      });
    }

    // Blobs → tree → commit
    const treeEntries = [] as Array<{ path: string; sha: string; mode: "100644"; type: "blob" }>;
    for (const file of files.slice(0, 200)) {
      const blob = await octokit.git.createBlob({
        owner,
        repo: name,
        content: file.content,
        encoding: "utf-8",
      });
      treeEntries.push({ path: file.path, sha: blob.data.sha, mode: "100644", type: "blob" });
    }

    const tree = await octokit.git.createTree({
      owner,
      repo: name,
      base_tree: baseSha,
      tree: treeEntries,
    });

    const commitMessage = coAuthoredTrailer ? `${body.title}\n\n${coAuthoredTrailer}` : body.title;
    const commit = await octokit.git.createCommit({
      owner,
      repo: name,
      message: commitMessage,
      tree: tree.data.sha,
      parents: [baseSha],
    });

    await octokit.git.updateRef({
      owner,
      repo: name,
      ref: `heads/${body.branchName}`,
      sha: commit.data.sha,
    });

    const pr = await octokit.pulls.create({
      owner,
      repo: name,
      title: body.title,
      body: (body.body ?? "") + `\n\nCreated by DevOrbyx agent for run ${body.runId}.`,
      head: body.branchName,
      base: row.defaultBranch,
    });

    // Tasks 160-161: provision isolated preview, persist URL, surface in PR comment.
    try {
      const { provisionPreview } = await import("@/lib/preview");
      const { url } = await provisionPreview(body.runId, body.branchName);
      await db
        .update(runs)
        .set({ prUrl: pr.data.html_url, prNumber: pr.data.number })
        .where(eq(runs.id, body.runId));
      await octokit.issues.createComment({
        owner,
        repo: name,
        issue_number: pr.data.number,
        body: `Preview: [click to test](${url})\n\nLive branch \`${body.branchName}\` — isolated preview, no prod secrets.`,
      });
    } catch {
      await db
        .update(runs)
        .set({ prUrl: pr.data.html_url, prNumber: pr.data.number })
        .where(eq(runs.id, body.runId));
    }

    // Task 99: tag every agent PR with the `devorbit` label (create it when
    // the repo does not have it yet).
    try {
      await octokit.issues.addLabels({
        owner,
        repo: name,
        issue_number: pr.data.number,
        labels: ["devorbit"],
      });
    } catch {
      await octokit.issues.createLabel({
        owner,
        repo: name,
        name: "devorbit",
        color: "5319e7",
        description: "Opened by the DevOrbyx autonomous agent",
      });
      await octokit.issues.addLabels({
        owner,
        repo: name,
        issue_number: pr.data.number,
        labels: ["devorbit"],
      });
    }

    return NextResponse.json({
      prUrl: pr.data.html_url,
      prNumber: pr.data.number,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("create-pr failed:", message);
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 502 });
  }
}
