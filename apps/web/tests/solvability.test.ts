import { describe, expect, it } from "bun:test";
import {
  filterSortBySolvability,
  parseScoredSolvability,
  parseSolvability,
  shouldRescoreSolvability,
  solvabilityHash,
} from "@/lib/solvability";

describe("solvability enum + debounce + filter", () => {
  it("rejects raw untrusted score", () => {
    expect(parseSolvability({ score: "ultra" })).toBeNull();
    expect(parseSolvability(null)).toBeNull();
    expect(parseSolvability({ score: "high" })?.score).toBe("high");
  });

  it("debounces 5 rapid edits: same hash or <5min never rescores", () => {
    const now = Date.now();
    const existing = {
      score: "high" as const,
      content_hash: solvabilityHash("t", "b"),
      scored_at: new Date(now - 60_000).toISOString(),
    };
    expect(shouldRescoreSolvability(existing, existing.content_hash!, now)).toBe(false);
    expect(shouldRescoreSolvability(existing, "differenthash", now)).toBe(false);
    const old = { ...existing, scored_at: new Date(now - 10 * 60_000).toISOString() };
    expect(shouldRescoreSolvability(old, "differenthash", now)).toBe(true);
  });

  it("sorts high>medium>low, unscored (NULL) last, filter works", () => {
    const rows = [
      { id: "u", aiSolvability: null },
      { id: "l", aiSolvability: { score: "low" as const } },
      { id: "h", aiSolvability: { score: "high" as const } },
    ];
    const sorted = filterSortBySolvability(rows, "all").map((r) => r.id);
    expect(sorted).toEqual(["h", "l", "u"]);
    expect(filterSortBySolvability(rows, "high").map((r) => r.id)).toEqual(["h"]);
  });
});

describe("scoring API contract", () => {
  it("accepts a complete score and rejects missing or malformed score fields", () => {
    const valid = {
      score: "high" as const,
      reasoning: "Reproduction provided",
      content_hash: solvabilityHash("Fix login", "Steps 🐛"),
      scored_at: "2026-01-01T00:00:00+00:00",
    };
    expect(parseScoredSolvability(valid)).toEqual(valid);
    expect(parseScoredSolvability({ score: "high" })).toBeNull();
    expect(parseScoredSolvability({ ...valid, content_hash: "wrong" })).toBeNull();
    expect(parseScoredSolvability({ ...valid, scored_at: "tomorrow" })).toBeNull();
  });
});
