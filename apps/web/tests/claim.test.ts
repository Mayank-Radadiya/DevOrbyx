import { describe, expect, it } from "bun:test";
import { canClaimIssue, getBillingOrgId, isPubliclyListable, matchesRepoSearch } from "@/lib/claim";

describe("public claim boundary + sponsored billing", () => {
  it("private or inactive repos never list, never claim (fail closed)", () => {
    expect(isPubliclyListable({ isActive: true, isPrivate: false })).toBe(true);
    expect(isPubliclyListable({ isActive: true, isPrivate: true })).toBe(false);
    expect(isPubliclyListable({ isActive: false, isPrivate: false })).toBe(false);
    expect(canClaimIssue({ isActive: true, isPrivate: true })).toBe(false);
    expect(canClaimIssue({ isActive: false, isPrivate: false })).toBe(false);
  });

  it("sponsored repo bills sponsor org, else owning org (missing sponsor id falls back)", () => {
    expect(getBillingOrgId({ orgId: "own", isSponsored: true, sponsorOrgId: "sponsor" })).toBe(
      "sponsor"
    );
    expect(getBillingOrgId({ orgId: "own", isSponsored: false, sponsorOrgId: "sponsor" })).toBe(
      "own"
    );
    expect(getBillingOrgId({ orgId: "own", isSponsored: true, sponsorOrgId: null })).toBe("own");
    expect(getBillingOrgId({ orgId: "own" })).toBe("own");
  });

  it("repo search is case-insensitive name match, empty query matches all", () => {
    expect(matchesRepoSearch("acme/api", "ACME")).toBe(true);
    expect(matchesRepoSearch("acme/api", "zzz")).toBe(false);
    expect(matchesRepoSearch("acme/api", "")).toBe(true);
  });
});
