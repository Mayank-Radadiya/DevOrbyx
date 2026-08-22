import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import InviteAcceptancePage from "../src/app/invites/[token]/page";
import { InviteAcceptanceView } from "../src/components/invites/invite-acceptance-view";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  innerJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  where: (condition?: unknown) => MockDbChain;
  limit: (n: number) => Promise<unknown[]>;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "u1111111-1111-1111-1111-111111111111";
const testOrgId = "o1111111-1111-1111-1111-111111111111";
const testToken = "secure_token_abc123";

const mockAuthUser = {
  id: testUserId,
  email: "alice@example.com",
  name: "alice",
  avatarUrl: "https://github.com/alice.png",
  githubId: "12345",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_123",
  userId: testUserId,
  token: "tok_123",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "UI-Tester/1.0",
};

describe("Task 70: Invitation Acceptance UI Suite", () => {
  let routerSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
      push: () => {},
      replace: () => {},
      refresh: () => {},
      back: () => {},
      forward: () => {},
      prefetch: () => {},
    } as any);
  });

  afterEach(() => {
    routerSpy.mockRestore();
  });

  describe("InviteAcceptancePage (Server Component)", () => {
    it("renders 'Invalid or Expired Invitation' when token does not exist", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce(null);
      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [],
                }),
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const pageJsx = await InviteAcceptancePage({
          params: Promise.resolve({ token: "non_existent_token" }),
        });
        const html = renderToString(pageJsx);

        expect(html).toContain("Invalid or Expired Invitation");
        expect(html).toContain("This invitation link is invalid");
        expect(html).toContain("Return to Home");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("renders 'Invalid or Expired Invitation' when invitation is expired", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce(null);
      const expiredInvite = {
        id: "inv_exp",
        orgId: testOrgId,
        email: "alice@example.com",
        role: "contributor",
        token: testToken,
        expiresAt: new Date(Date.now() - 3600000),
        orgName: "Hyperion Labs",
        orgSlug: "hyperion-labs",
      };

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [expiredInvite],
                }),
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const pageJsx = await InviteAcceptancePage({
          params: Promise.resolve({ token: testToken }),
        });
        const html = renderToString(pageJsx);

        expect(html).toContain("Invalid or Expired Invitation");
        expect(html).toContain("Please contact your organization administrator");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("renders logged-out view with sign-in CTA and callback URL when session is missing", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce(null);
      const validInvite = {
        id: "inv_val",
        orgId: testOrgId,
        email: "alice@example.com",
        role: "maintainer",
        token: testToken,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600000),
        orgName: "Hyperion Labs",
        orgSlug: "hyperion-labs",
      };

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [validInvite],
                }),
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const pageJsx = await InviteAcceptancePage({
          params: Promise.resolve({ token: testToken }),
        });
        const html = renderToString(pageJsx);

        expect(html).toContain("Team Invitation");
        expect(html).toContain("Hyperion Labs");
        expect(html).toContain("maintainer");
        expect(html).toContain("alice@example.com");
        expect(html).toContain("Log in or Create an account");
        expect(html).toContain(encodeURIComponent(`/invites/${testToken}`));
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("renders 'Account Mismatch' warning and blocks acceptance when logged in with different email", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: { ...mockAuthUser, email: "bob@otherdomain.com" },
        session: mockAuthSession,
      });

      const validInvite = {
        id: "inv_val",
        orgId: testOrgId,
        email: "alice@example.com",
        role: "contributor",
        token: testToken,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600000),
        orgName: "Hyperion Labs",
        orgSlug: "hyperion-labs",
      };

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [validInvite],
                }),
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const pageJsx = await InviteAcceptancePage({
          params: Promise.resolve({ token: testToken }),
        });
        const html = renderToString(pageJsx);

        expect(html).toContain("Account Mismatch");
        expect(html).toContain("Email Address Mismatch");
        expect(html).toContain("alice@example.com");
        expect(html).toContain("bob@otherdomain.com");
        expect(html).toContain("Switch Account");
        expect(html).not.toContain("Accept Invitation");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("renders acceptance card and InviteAcceptanceView when emails match", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const validInvite = {
        id: "inv_val",
        orgId: testOrgId,
        email: "alice@example.com",
        role: "maintainer",
        token: testToken,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600000),
        orgName: "Hyperion Labs",
        orgSlug: "hyperion-labs",
      };

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [validInvite],
                }),
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const pageJsx = await InviteAcceptancePage({
          params: Promise.resolve({ token: testToken }),
        });
        const html = renderToString(pageJsx);

        expect(html).toContain("Workspace Invitation");
        expect(html).toContain("Hyperion Labs");
        expect(html).toContain("Accept Invitation");
        expect(html).toContain("Signed in as");
        expect(html).toContain("alice@example.com");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });
  });

  describe("InviteAcceptanceView (Client Component)", () => {
    it("renders assigned role, user email, and action button", () => {
      const viewJsx = React.createElement(InviteAcceptanceView, {
        token: testToken,
        orgName: "Hyperion Labs",
        orgSlug: "hyperion-labs",
        role: "maintainer",
        userEmail: "alice@example.com",
      });
      const html = renderToString(viewJsx);

      expect(html).toContain("Assigned Role");
      expect(html).toContain("Maintainer");
      expect(html).toContain("alice@example.com");
      expect(html).toContain("Accept Invitation");
    });
  });
});
