import { describe, expect, it } from "bun:test";
import { postCancelRun, postMarkResolved } from "../src/lib/runs/conflict-actions";

function mockFetch(ok: boolean, body: unknown) {
  const calls: Array<{ url: unknown; init: unknown }> = [];
  const fetchFn = (async (url: unknown, init: unknown) => {
    calls.push({ url, init });
    return { ok, json: async () => body };
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

describe("Task 184: conflict POST helpers", () => {
  it("postMarkResolved POSTs the exact resolve-conflict URL + init", async () => {
    const { fetchFn, calls } = mockFetch(true, {});
    const result = await postMarkResolved(fetchFn, "org_1", "repo_1", "run_1");
    expect(result).toEqual({ ok: true });
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe("/api/orgs/org_1/repos/repo_1/runs/run_1/resolve-conflict");
    expect(calls[0].init).toEqual({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
  });

  it("postCancelRun POSTs the exact cancel URL + init", async () => {
    const { fetchFn, calls } = mockFetch(true, {});
    const result = await postCancelRun(fetchFn, "org_1", "repo_1", "run_1");
    expect(result).toEqual({ ok: true });
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe("/api/orgs/org_1/repos/repo_1/runs/run_1/cancel");
    expect(calls[0].init).toEqual({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
  });

  it("maps non-ok resolve-conflict to { ok: false, error }", async () => {
    const { fetchFn } = mockFetch(false, { error: "run is not paused" });
    const result = await postMarkResolved(fetchFn, "org_1", "repo_1", "run_1");
    expect(result).toEqual({ ok: false, error: "run is not paused" });
  });

  it("maps non-ok cancel to { ok: false, error }", async () => {
    const { fetchFn } = mockFetch(false, { error: "gone" });
    const result = await postCancelRun(fetchFn, "org_1", "repo_1", "run_1");
    expect(result).toEqual({ ok: false, error: "gone" });
  });
});
