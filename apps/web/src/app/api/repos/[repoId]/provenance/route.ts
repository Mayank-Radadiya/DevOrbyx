import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs, repos } from "@/db";
import { requireUser, createUnauthorizedResponse } from "@/lib/auth-utils";
import { createForbiddenResponse } from "@/lib/api-middlewares";
import { checkPermission, isValidUuid } from "@/lib/rbac";
import { getInstallationOctokit } from "@/lib/github";
import {
  fetchFileBlame,
  fetchProjectBrainContext,
  BlameFileNotFoundError,
  BlameLineOutOfRangeError,
  BlameTargetNotFoundError,
} from "@/lib/vcs/github-blame";

export const dynamic = "force-dynamic";

/**
 * GET /api/repos/:repoId/provenance?file=path&line=N
 *
 * Code Provenance API (Task 187: "Why Does This Code Exist" Sequence).
 * Traces the history, introducing Pull Request, issue, author, and architectural
 * context from the Project Brain for a specific line of code in a repository.
 */
export async function GET(
  req: NextRequest,
  routeProps?: {
    params?: Promise<Record<string, string | string[]>> | Record<string, string | string[]>;
  }
): Promise<Response> {
  // 1. Session Authentication Check
  let user;
  try {
    const authData = await requireUser(req);
    user = authData.user;
  } catch {
    return createUnauthorizedResponse("Unauthorized: Authentication required");
  }

  // 2. Resolve and validate repoId parameter
  const resolvedParams = routeProps?.params ? await Promise.resolve(routeProps.params) : {};
  const rawRepoId = resolvedParams?.repoId;
  const repoId = Array.isArray(rawRepoId) ? rawRepoId[0] : rawRepoId;

  if (!repoId || !isValidUuid(repoId)) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  // 3. Extract and validate query parameters (file, line, optional ref)
  const { searchParams } = new URL(req.url);
  const rawFile = searchParams.get("file");
  const rawLine = searchParams.get("line");
  const rawRef = searchParams.get("ref")?.trim();

  if (!rawFile || typeof rawFile !== "string" || !rawFile.trim()) {
    return NextResponse.json({ error: "Missing required 'file' query parameter" }, { status: 400 });
  }

  const normalizedFile = rawFile.replace(/^\/+/, "").trim();
  if (normalizedFile.includes("..") || normalizedFile.includes("\0")) {
    return NextResponse.json(
      { error: "Invalid 'file' query parameter: Path traversal is forbidden" },
      { status: 400 }
    );
  }

  if (!rawLine || typeof rawLine !== "string" || !rawLine.trim()) {
    return NextResponse.json({ error: "Missing required 'line' query parameter" }, { status: 400 });
  }

  const line = parseInt(rawLine, 10);
  if (Number.isNaN(line) || line < 1 || String(line) !== rawLine.trim()) {
    return NextResponse.json(
      { error: "Invalid 'line' query parameter: Line number must be a positive integer" },
      { status: 400 }
    );
  }

  // 4. Lookup repository in database
  const [repo] = await db
    .select({
      id: repos.id,
      orgId: repos.orgId,
      fullName: repos.fullName,
      defaultBranch: repos.defaultBranch,
      isActive: repos.isActive,
    })
    .from(repos)
    .where(eq(repos.id, repoId))
    .limit(1);

  if (!repo || !repo.isActive) {
    return NextResponse.json({ error: "Repository not found or inactive" }, { status: 404 });
  }

  // 5. RBAC Enforcement: User must have at least Viewer access to repository's organization
  const hasViewerAccess = await checkPermission(user.id, repo.orgId, "viewer");
  if (!hasViewerAccess) {
    return createForbiddenResponse("Forbidden: Insufficient permissions");
  }

  // 6. Resolve GitHub App Installation for the repository's organization
  const [org] = await db
    .select({ githubInstallationId: orgs.githubInstallationId })
    .from(orgs)
    .where(eq(orgs.id, repo.orgId))
    .limit(1);

  if (!org?.githubInstallationId) {
    return NextResponse.json(
      { error: "GitHub App not installed or connected for this organization" },
      { status: 422 }
    );
  }

  // 7. Initialize GitHub Octokit client
  let octokit;
  try {
    octokit = getInstallationOctokit(org.githubInstallationId);
  } catch (err: unknown) {
    return NextResponse.json(
      { error: `GitHub client initialization failed: ${(err as Error).message}` },
      { status: 500 }
    );
  }

  // Parse owner and repo name from fullName (e.g. "owner/repo")
  const [owner, repoName] = repo.fullName.split("/");
  if (!owner || !repoName) {
    return NextResponse.json(
      { error: `Malformed repository fullName: "${repo.fullName}". Expected "owner/repo"` },
      { status: 500 }
    );
  }

  const targetRef = rawRef || repo.defaultBranch || "HEAD";

  // 8. Fetch Git Blame, commit metadata, and introducing PR / Issue via GitHub API
  let blameResult;
  try {
    blameResult = await fetchFileBlame({
      octokit,
      owner,
      repo: repoName,
      path: normalizedFile,
      line,
      ref: targetRef,
    });
  } catch (error: unknown) {
    if (error instanceof BlameTargetNotFoundError || error instanceof BlameFileNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof BlameLineOutOfRangeError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    console.error(
      `[Provenance API] GitHub blame retrieval failed for ${repo.fullName}/${normalizedFile}:${line}:`,
      error
    );
    return NextResponse.json(
      { error: `Failed to retrieve git blame: ${(error as Error).message}` },
      { status: 502 }
    );
  }

  // 9. Extract and synthesize context from Project Brain (embeddings table)
  const brainContext = await fetchProjectBrainContext({
    repoId: repo.id,
    orgId: repo.orgId,
    commitSha: blameResult.commit.sha,
    pullRequest: blameResult.pullRequest,
    issue: blameResult.issue,
    filePath: normalizedFile,
    commitMessage: blameResult.commit.message,
    authorName: blameResult.commit.author.name,
  });

  // 10. Format and return structured provenance payload
  return NextResponse.json(
    {
      file: normalizedFile,
      line,
      lineRange: {
        startingLine: blameResult.startingLine,
        endingLine: blameResult.endingLine,
      },
      commitSha: blameResult.commit.sha,
      commit: blameResult.commit,
      author: blameResult.commit.author,
      pullRequest: blameResult.pullRequest,
      issue: blameResult.issue,
      prLink: blameResult.pullRequest?.url ?? null,
      issueLink: blameResult.issue?.url ?? null,
      projectBrain: brainContext,
      context: brainContext,
    },
    { status: 200 }
  );
}
