import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgMemberships, orgs, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { RepoCodeView } from "@/components/code-viewer/repo-code-view";
import { getInstallationOctokit } from "@/lib/github";

export const dynamic = "force-dynamic";

interface CodePageProps {
  params: Promise<{ slug: string; repoId: string }>;
  searchParams: Promise<{ file?: string; ref?: string }>;
}

export async function generateMetadata({ params }: CodePageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Code | ${slug} | DevOrbyx`,
    description: "Read-only code exploration with line-level provenance.",
  };
}

// ponytail: hard cap keeps giant files out of the viewer; paginate if this matters.
const MAX_FILE_CHARS = 200_000;

/**
 * Task 188 — read-only code exploration view. Same access checks as the
 * repo overview page; file content loads server-side via the GitHub App
 * installation (repos.getContent, base64-decoded). Provenance per line
 * loads on demand in the client viewer.
 */
export default async function CodePage({ params, searchParams }: CodePageProps) {
  const { slug, repoId } = await params;
  const { file: rawFile, ref: rawRef } = await searchParams;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/code`);
  }

  const [org] = await db
    .select({ id: orgs.id, githubInstallationId: orgs.githubInstallationId })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  const [userMembership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  const [repo] = await db
    .select({
      id: repos.id,
      fullName: repos.fullName,
      defaultBranch: repos.defaultBranch,
      isActive: repos.isActive,
    })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  const file = (rawFile ?? "").replace(/^\/+/, "").trim();
  const ref = (rawRef ?? "").trim() || repo.defaultBranch || "main";

  let code: string | null = null;
  let loadError: string | null = null;
  let truncated = false;

  if (file && !file.includes("..")) {
    const [owner, name] = repo.fullName.split("/");
    try {
      if (!org.githubInstallationId) {
        throw Object.assign(new Error("GitHub App not installed for this organization"), {
          status: 422,
        });
      }
      const octokit = getInstallationOctokit(org.githubInstallationId);
      const fileRes = await octokit.repos.getContent({ owner, repo: name, path: file, ref });
      if ("content" in fileRes.data && fileRes.data.encoding === "base64") {
        const decoded = Buffer.from(fileRes.data.content, "base64").toString("utf-8");
        if (decoded.includes("\u0000")) {
          loadError = `"${file}" is a binary file and cannot be previewed.`;
        } else {
          truncated = decoded.length > MAX_FILE_CHARS;
          code = truncated ? decoded.slice(0, MAX_FILE_CHARS) : decoded;
        }
      } else {
        loadError = `"${file}" is a directory or binary file and cannot be previewed.`;
      }
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      loadError =
        status === 404 ? `"${file}" was not found on ref "${ref}".` : `Failed to load "${file}".`;
    }
  }

  return (
    <RepoCodeView
      repoId={repo.id}
      file={file}
      refName={ref}
      code={code}
      loadError={loadError}
      truncated={truncated}
    />
  );
}
