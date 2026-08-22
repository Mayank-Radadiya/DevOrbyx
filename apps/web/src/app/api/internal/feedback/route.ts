import { NextResponse, type NextRequest } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db, notifications, orgs, repos } from "@/db";
import { withAuth } from "@/lib/auth";
import { getInstallationOctokit } from "@/lib/github";
import { checkRateLimit } from "@/lib/rate-limit";
import { reportIssueSchema } from "@/lib/validations/feedback";

export const dynamic = "force-dynamic";

// 5 submissions per user per hour (token bucket refills one token every 12 min)
const FEEDBACK_RATE_LIMIT = { capacity: 5, refillRate: 5 / 3600, windowSeconds: 3600 };

/**
 * Parses "/dashboard/{orgSlug}(/repos/{repoName})?..." into org/repo context.
 */
function parseDashboardPath(path?: string): { orgSlug?: string; repoName?: string } {
  if (!path) return {};
  const clean = path.split("?")[0].split("#")[0];
  const match = clean.match(/^\/dashboard\/([^/]+)(?:\/repos\/([^/]+))?/);
  if (!match) return {};
  try {
    return {
      orgSlug: match[1] ? decodeURIComponent(match[1]) : undefined,
      repoName: match[2] ? decodeURIComponent(match[2]) : undefined,
    };
  } catch {
    return { orgSlug: match[1], repoName: match[2] };
  }
}

/**
 * POST /api/internal/feedback
 *
 * Receives a developer-submitted issue report and files it as a GitHub issue
 * in the dedicated feedback repository (Task 91).
 *
 * Steps:
 * 1. Authenticate via session (withAuth).
 * 2. Validate payload with zod.
 * 3. Rate limit to 5 submissions per user per hour.
 * 4. Verify feedback destination is configured (env).
 * 5. Resolve org/repo context from the client's current path.
 * 6. Build the markdown issue body (context injection + optional redacted debug info).
 * 7. Create the GitHub issue via Task 65 installation Octokit factory.
 */
export const POST = withAuth(async (req: NextRequest, { user }) => {
  // 1. Parse and validate JSON payload
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Bad Request: Malformed JSON payload in request body" },
      { status: 400 }
    );
  }

  const parseResult = reportIssueSchema.safeParse(rawBody);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Bad Request: Invalid payload structure",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { category, title, description, includeDebugInfo, currentPath } = parseResult.data;

  // 2. Rate limit: 5 submissions / user / hour
  const limit = await checkRateLimit(`feedback:${user.id}`, FEEDBACK_RATE_LIMIT);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: "Too many reports submitted. Please try again later.",
        retryAfter: limit.retryAfter,
      },
      { status: 429, headers: { "Retry-After": String(Math.max(1, limit.retryAfter)) } }
    );
  }

  // 3. Verify feedback destination configuration
  const repoFullName = process.env.FEEDBACK_REPO_FULL_NAME?.trim();
  const installationId = process.env.FEEDBACK_INSTALLATION_ID?.trim();
  if (!repoFullName || !installationId) {
    console.error(
      "[Feedback API] Missing FEEDBACK_REPO_FULL_NAME or FEEDBACK_INSTALLATION_ID environment configuration"
    );
    return NextResponse.json(
      {
        error:
          "Feedback submission is temporarily unavailable due to a server configuration issue.",
      },
      { status: 503 }
    );
  }
  const [owner, repo] = repoFullName.split("/");

  // 4. Resolve org/repo context from the client's current path.
  // Best-effort: a lookup failure must not block the report (context lines are optional)
  const { orgSlug, repoName } = parseDashboardPath(currentPath);

  let orgId: string | null = null;
  let resolvedRepoFullName: string | null = null;

  if (orgSlug) {
    try {
      const [org] = await db.select().from(orgs).where(eq(orgs.slug, orgSlug)).limit(1);
      if (org) {
        orgId = org.id;

        if (repoName) {
          // Repo pages use the repo name segment; repos store "owner/repo" full names
          const orgRepos = await db.select().from(repos).where(eq(repos.orgId, org.id));
          const matched =
            orgRepos.find((r) => r.fullName === repoName) ||
            orgRepos.find((r) => r.fullName.endsWith(`/${repoName}`));
          if (matched) {
            resolvedRepoFullName = matched.fullName;
          }
        }
      }
    } catch (ctxErr) {
      console.warn(
        "[Feedback API] Failed to resolve org/repo context; submitting without it:",
        ctxErr
      );
    }
  }

  // 5. Optional debug info: server-side fetch guarantees PII-safe whitelisting
  // (the client only sends a flag; raw notification data never crosses the wire)
  let debugSection = "";
  if (includeDebugInfo) {
    try {
      const recent = await db
        .select({
          type: notifications.type,
          title: notifications.title,
          createdAt: notifications.createdAt,
        })
        .from(notifications)
        .where(eq(notifications.userId, user.id))
        .orderBy(desc(notifications.createdAt))
        .limit(5);

      const safePayload = recent.map((n) => ({
        type: n.type,
        title: n.title,
        createdAt: n.createdAt instanceof Date ? n.createdAt.toISOString() : String(n.createdAt),
      }));

      debugSection = [
        "",
        "---",
        "",
        "### Debug Info",
        "",
        "```json",
        JSON.stringify(safePayload, null, 2),
        "```",
      ].join("\n");
    } catch (debugErr) {
      console.warn("[Feedback API] Failed to collect debug info; submitting without it:", debugErr);
    }
  }

  // 6. Build the markdown issue body with injected context
  const referer = req.headers.get("referer");
  const bodyLines = [
    `**Category:** ${category.replace("_", " ")}`,
    "",
    description,
    debugSection,
    "",
    "---",
    "",
    "### Context",
    "",
    `- **Submitted by:** ${user.email} (@${user.name})`,
    `- **User ID:** \`${user.id}\``,
    `- **Page:** ${currentPath || referer || "unknown"}`,
    ...(orgSlug ? [`- **Organization:** \`${orgSlug}\`${orgId ? ` (${orgId})` : ""}`] : []),
    ...(resolvedRepoFullName ? [`- **Repository:** \`${resolvedRepoFullName}\``] : []),
    `- **Submitted at:** ${new Date().toISOString()}`,
  ];

  try {
    // 7. Create the issue via the dedicated feedback installation
    const octokit = getInstallationOctokit(installationId);
    const created = await octokit.rest.issues.create({
      owner,
      repo,
      title: `[feedback:${category}] ${title}`,
      body: bodyLines.join("\n"),
      labels: ["feedback", category],
    });

    console.log(
      `[Feedback API] Created feedback issue #${created.data.number} in ${repoFullName} for user ${user.id}`
    );

    return NextResponse.json(
      {
        success: true,
        issueUrl: created.data.html_url,
        issueNumber: created.data.number,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const err = error as { status?: number; message?: string };
    console.error(`[Feedback API Error] Failed to create issue in ${repoFullName}:`, error);
    return NextResponse.json(
      {
        error: "We couldn't submit your report right now. Please try again later.",
        message: err.message || String(error),
      },
      { status: 502 }
    );
  }
});
