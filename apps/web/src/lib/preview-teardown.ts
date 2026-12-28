import { eq } from "drizzle-orm";
import { db, runs } from "@/db";
import { teardownPreview } from "./preview";

// Shared by merge + close-without-merge paths (Task 162: both wired identically).
export async function teardownPreviewByBranch(
  branchName: string | undefined | null,
  reason: "merged" | "closed"
) {
  if (!branchName) return { cleaned: [] as string[] };
  const rows = await db.select({ id: runs.id }).from(runs).where(eq(runs.branchName, branchName));
  for (const row of rows) await teardownPreview(row.id, reason);
  return { cleaned: rows.map((r) => r.id) };
}
