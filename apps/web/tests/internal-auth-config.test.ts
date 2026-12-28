import { expect, it, spyOn } from "bun:test";
import crypto from "node:crypto";
import { verifyInternalApiSecret } from "../src/lib/internal-auth";

it("skips credential comparison when the internal secret is unconfigured", () => {
  const original = process.env.INTERNAL_API_SECRET;
  const compare = spyOn(crypto, "timingSafeEqual");
  try {
    delete process.env.INTERNAL_API_SECRET;
    for (let size = 1; size <= 64; size++) {
      const request = new Request("http://localhost:3000", {
        headers: { "x-internal-secret": "x".repeat(size) },
      });
      expect(verifyInternalApiSecret(request)).toBe(false);
    }
    expect(compare).not.toHaveBeenCalled();
  } finally {
    if (original === undefined) delete process.env.INTERNAL_API_SECRET;
    else process.env.INTERNAL_API_SECRET = original;
    compare.mockRestore();
  }
});
