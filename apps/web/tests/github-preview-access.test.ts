import { expect, it, spyOn } from "bun:test";
import { and, eq } from "drizzle-orm";
import { db, repos, runs } from "@/db";
import * as preview from "@/lib/preview";
import { teardownPreviewByBranch } from "@/lib/preview-teardown";

it("restricts closed-PR preview teardown to the event repository", async () => {
  const database = db as unknown as { select: () => unknown };
  const expected = and(eq(runs.branchName, "devorbit/fix"), eq(repos.githubRepoId, "109"));
  let condition: unknown;
  const select = spyOn(database, "select").mockImplementation(() => {
    const chain = {
      from: () => chain,
      innerJoin: () => chain,
      where: async (query: unknown) => {
        condition = query;
        return [];
      },
    };
    return chain;
  });
  const teardown = spyOn(preview, "teardownPreview").mockImplementation(async () => {
    throw new Error("No preview should be torn down when the scoped query has no rows");
  });
  try {
    await teardownPreviewByBranch("devorbit/fix", "closed", "109");
    expect(condition).toEqual(expected);
    expect(await teardownPreviewByBranch("devorbit/fix", "closed", undefined)).toEqual({
      cleaned: [],
    });
    expect(select).toHaveBeenCalledTimes(1);
    expect(teardown).not.toHaveBeenCalled();
  } finally {
    select.mockRestore();
    teardown.mockRestore();
  }
});
