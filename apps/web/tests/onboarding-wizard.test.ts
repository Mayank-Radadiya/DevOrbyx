import * as authority from "../src/lib/github/installation-authority";
import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { GET as githubSetupGet } from "../src/app/api/github/setup/route";
import { POST as createOrgPost } from "../src/app/api/orgs/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import * as syncModule from "../src/lib/github/sync";
import { createOrgSchema, slugify } from "../src/lib/validations/org";
import { PLANS } from "../src/lib/billing/plans";
import { mockUnclaimedInstallationTransaction } from "./helpers/github-database";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "c2222222-2222-2222-2222-222222222222";
const testOrgId = "d2222222-2222-2222-2222-222222222222";
const testOrgSlug = "wizard-co";
const testInstallationId = "87654321";

describe("Task 170: Self-Serve Onboarding Wizard", () => {
  describe("Step 1 — org slug validation (createOrgSchema)", () => {
    it("slugify produces kebab-case slugs", () => {
      expect(slugify("Acme Corporation!")).toBe("acme-corporation");
    });

    it("accepts valid name + slug pairs", () => {
      const res = createOrgSchema.safeParse({ name: "Acme", slug: "acme-corp" });
      expect(res.success).toBe(true);
    });

    it("normalizes uppercase to kebab-case (slugify on the client does the same)", () => {
      const res = createOrgSchema.safeParse({ name: "Acme", slug: "Acme-Corp" });
      expect(res.success).toBe(true);
      if (res.success) expect(res.data.slug).toBe("acme-corp");
    });

    it("rejects slugs with underscores, spaces, edge hyphens, or < 2 chars", () => {
      for (const bad of ["acme_corp", "acme corp", "-acme-", "acme-", "a", "acme--corp", ""]) {
        const res = createOrgSchema.safeParse({ name: "Acme", slug: bad });
        expect(res.success).toBe(false);
      }
    });
  });

  describe("Step 3 — plan catalog (PLANS)", () => {
    it("exposes free and pro tiers with Pro carrying a Stripe price", () => {
      const free = PLANS.find((p) => p.id === "free");
      const pro = PLANS.find((p) => p.id === "pro");
      expect(free).toBeDefined();
      expect(free!.monthlyPrice).toBeNull();
      expect(pro).toBeDefined();
      expect(pro!.stripePriceIds.length).toBeGreaterThan(0);
    });
  });

  describe("Step 2 — GitHub setup callback returns to the wizard", () => {
    let selectSpy: ReturnType<typeof spyOn>;
    let updateSpy: ReturnType<typeof spyOn>;
    let syncSpy: ReturnType<typeof spyOn>;
    let authoritySpy: ReturnType<typeof spyOn<typeof authority, "canManageGitHubInstallation">>;
    let getSessionSpy: ReturnType<typeof spyOn>;
    let transaction: ReturnType<typeof mockUnclaimedInstallationTransaction>;

    beforeEach(() => {
      authoritySpy = spyOn(authority, "canManageGitHubInstallation").mockResolvedValue(true);
      transaction = mockUnclaimedInstallationTransaction();
      getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "owner@wizard.co" },
        session: { id: "sess_wizard_1" },
      });

      selectSpy = spyOn(db, "select").mockImplementation((() => {
        const chain: any = {
          from: () => chain,
          innerJoin: () => chain,
          where: () => chain,
          limit: async () => [
            { id: testOrgId, orgId: testOrgId, slug: testOrgSlug, role: "owner" },
          ],
        };
        return chain;
      }) as any);

      updateSpy = spyOn(db, "update").mockImplementation((() => {
        const chain: any = {
          set: () => chain,
          where: async () => [{ id: testOrgId, githubInstallationId: testInstallationId }],
        };
        return chain;
      }) as any);

      syncSpy = spyOn(syncModule, "syncRepositories").mockResolvedValue({
        success: true,
        syncedCount: 1,
        repos: [],
      } as any);
    });

    afterEach(() => {
      authoritySpy.mockRestore();
      transaction.mockRestore();
      getSessionSpy?.mockRestore();
      selectSpy?.mockRestore();
      updateSpy?.mockRestore();
      syncSpy?.mockRestore();
    });

    it("redirects to /onboarding?step=3&orgId= and clears the flow cookie when install came from the wizard", async () => {
      const req = new NextRequest(
        `http://localhost:3000/api/github/setup?installation_id=${testInstallationId}&setup_action=install`,
        { headers: { cookie: "devorbit_onboarding_flow=1" } }
      );
      const res = await githubSetupGet(req);

      expect([301, 302, 307, 308]).toContain(res.status);
      const location = res.headers.get("location") ?? "";
      expect(location).toContain("/onboarding?step=3");
      expect(location).toContain(`orgId=${testOrgId}`);

      const cleared = res.headers.get("set-cookie") ?? "";
      expect(cleared).toContain("devorbit_onboarding_flow=");
    });

    it("keeps the legacy settings redirect when the flow cookie is absent", async () => {
      const req = new NextRequest(
        `http://localhost:3000/api/github/setup?installation_id=${testInstallationId}&setup_action=install`
      );
      const res = await githubSetupGet(req);

      const location = res.headers.get("location") ?? "";
      expect(location).toContain(`/dashboard/${testOrgSlug}/settings/github?sync=success`);
      expect(location).not.toContain("/onboarding");
    });
  });

  describe("Step 1 — org creation records legal consent implicitly (Task 183)", () => {
    it("updates user with legal document version and timestamps upon creating an org", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "owner@wizard.co" },
        session: { id: "sess_wizard_1" },
      });

      let updatedUserValues: any = null;

      const txMock = {
        insert: () => ({
          values: () => ({
            returning: async () => [{ id: testOrgId, name: "New Co", slug: "new-co" }],
          }),
        }),
        update: () => ({
          set: (vals: Record<string, unknown>) => {
            updatedUserValues = vals;
            return {
              where: async () => [{ id: testUserId }],
            };
          },
        }),
      };

      const txSpy = spyOn(db, "transaction").mockImplementation(async (cb: any) => {
        return cb(txMock);
      });

      try {
        const req = new NextRequest("http://localhost:3000/api/orgs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "New Co", slug: "new-co" }),
        });

        const res = await createOrgPost(req, { params: Promise.resolve({}) });
        expect(res.status).toBe(201);
        expect(updatedUserValues).toBeDefined();
        expect(updatedUserValues?.legalDocumentVersion).toBe("v1.0.0");
      } finally {
        getSessionSpy.mockRestore();
        txSpy.mockRestore();
      }
    });
  });
});
