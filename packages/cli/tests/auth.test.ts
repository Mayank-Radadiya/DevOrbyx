import { describe, expect, it, spyOn } from "bun:test";
import { ApiError, apiFetch } from "../src/utils/api.js";

describe("apiFetch", () => {
  it("throws ApiError with status 0 when the network is unreachable", async () => {
    const fetchSpy = spyOn(globalThis, "fetch").mockRejectedValue(new Error("ECONNREFUSED"));
    try {
      let caught: unknown;
      try {
        await apiFetch(
          { token: "do_pat_test", baseUrl: "http://localhost:59999" },
          "/api/v1/auth/verify"
        );
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ApiError);
      expect((caught as ApiError).status).toBe(0);
      expect((caught as ApiError).message).toContain("Cannot reach DevOrbit");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
