import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgMemberships, orgs, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { InteractiveViewer } from "@/components/code-viewer/interactive-viewer";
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
      if ("content" in fileRes.data && fileRes.data.content) {
        const decoded = Buffer.from(fileRes.data.content, "base64").toString("utf-8");
        truncated = decoded.length > MAX_FILE_CHARS;
        code = truncated ? decoded.slice(0, MAX_FILE_CHARS) : decoded;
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
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-6 sm:px-8">
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs text-muted-foreground">
          File path
          <input
            name="file"
            defaultValue={file}
            placeholder="src/auth/mfa.ts"
            className="w-64 rounded-lg border border-border bg-card px-3 py-1.5 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Ref
          <input
            name="ref"
            defaultValue={ref}
            className="w-32 rounded-lg border border-border bg-card px-3 py-1.5 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>
        <button
          type="submit"
          className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
        >
          Load
        </button>
      </form>

      {loadError ? (
        <p role="alert" className="text-sm text-muted-foreground">
          {loadError}
        </p>
      ) : code !== null ? (
        <>
          {truncated ? (
            <p className="text-xs text-muted-foreground">
              Showing the first {MAX_FILE_CHARS.toLocaleString()} characters of {file}.
            </p>
          ) : null}
          <InteractiveViewer repoId={repo.id} file={file} code={code} />
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Enter a file path above, then click any line number to see why that code exists.
        </p>
      )}
    </div>
  );
}
