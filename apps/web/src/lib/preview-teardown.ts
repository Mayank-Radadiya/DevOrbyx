import { and, eq } from "drizzle-orm";
import { db, repos, runs } from "@/db";
import { teardownPreview } from "./preview";

/** Tears down previews on a branch in the repository that owns the PR head. */
export async function teardownPreviewByBranch(
  branchName: string | undefined | null,
  reason: "merged" | "closed",
  githubRepoId: string | undefined
) {
  if (!branchName || !githubRepoId) return { cleaned: [] as string[] };
  const rows = await db
    .select({ id: runs.id })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .where(and(eq(runs.branchName, branchName), eq(repos.githubRepoId, githubRepoId)));
  const cleaned: string[] = [];
  for (const row of rows) {
    if ((await teardownPreview(row.id, reason)).ok) cleaned.push(row.id);
  }
  return { cleaned };
}
