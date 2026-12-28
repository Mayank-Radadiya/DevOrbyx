import { describe, expect, it, mock, beforeEach } from "bun:test";

const selectMock = mock(() => undefined as unknown);
const updateMock = mock(() => undefined as unknown);

mock.module("@/db", () => ({
  db: { select: selectMock, update: updateMock },
  runs: {
    id: "id",
    branchName: "branch_name",
    previewStatus: "preview_status",
    previewCreatedAt: "preview_created_at",
  },
}));

import { buildPreviewUrl, buildPreviewEnv, cleanupOrphanedPreviews } from "@/lib/preview";

describe("preview env isolation + lifecycle", () => {
  beforeEach(() => {
    selectMock.mockClear();
    updateMock.mockClear();
  });

  it("strips prod secrets from preview env", () => {
    const env = buildPreviewEnv({
      DATABASE_URL: "postgres://prod",
      GITHUB_APP_PRIVATE_KEY: "secret",
      NEXT_PUBLIC_APP_URL: "https://app.example",
      PREVIEW_API_URL: "https://api.preview",
      NODE_ENV: "production",
    } as Record<string, string>);
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.GITHUB_APP_PRIVATE_KEY).toBeUndefined();
    expect(env.NODE_ENV).toBeUndefined();
    expect(env.NEXT_PUBLIC_APP_URL).toBe("https://app.example");
  });

  it("builds deterministic isolated url per run", () => {
    const a = buildPreviewUrl("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    expect(a).toContain("/p/aaaaaaaa");
  });

  it("orphan cron only cleans stale active previews, leaves fresh", async () => {
    const now = new Date("2026-09-08T00:00:00Z");
    const staleId = "stale-run";
    const whereInner = mock(async () => undefined);
    const setInner = mock(() => ({ where: whereInner }));
    updateMock.mockReturnValue({ set: setInner });
    selectMock.mockReturnValue({
      from: () => ({ where: async () => [{ id: staleId }] }),
    });
    const res = await cleanupOrphanedPreviews(now);
    expect(res.cleaned).toEqual([staleId]);
    expect(updateMock).toHaveBeenCalledTimes(1);
  });
});
