import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import {
  inviteMemberSchema,
  updateMemberRoleSchema,
  type MemberWithUser,
} from "../src/lib/validations/org";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import OrgSettingsPage, { generateMetadata } from "../src/app/dashboard/[slug]/settings/page";
import { MembersTable } from "../src/components/orgs/members-table";
import { InviteMemberDialog } from "../src/components/orgs/invite-member-dialog";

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
const testUser2Id = "u2222222-2222-2222-2222-222222222222";
const testUser3Id = "u3333333-3333-3333-3333-333333333333";
const testOrgId = "o1111111-1111-1111-1111-111111111111";

const mockMembersList: MemberWithUser[] = [
  {
    id: "m_1",
    orgId: testOrgId,
    userId: testUserId,
    role: "owner",
    createdAt: new Date("2026-01-01"),
    user: {
      id: testUserId,
      githubUsername: "octo-owner",
      email: "owner@example.com",
      avatarUrl: "https://github.com/octo-owner.png",
    },
  },
  {
    id: "m_2",
    orgId: testOrgId,
    userId: testUser2Id,
    role: "maintainer",
    createdAt: new Date("2026-01-02"),
    user: {
      id: testUser2Id,
      githubUsername: "octo-maintainer",
      email: "maintainer@example.com",
      avatarUrl: "https://github.com/octo-maintainer.png",
    },
  },
  {
    id: "m_3",
    orgId: testOrgId,
    userId: testUser3Id,
    role: "contributor",
    createdAt: new Date("2026-01-03"),
    user: {
      id: testUser3Id,
      githubUsername: "octo-dev",
      email: "dev@example.com",
      avatarUrl: "https://github.com/octo-dev.png",
    },
  },
];

describe("Task 40: Org Settings & Members Management UI", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("Validation Schemas (inviteMemberSchema & updateMemberRoleSchema)", () => {
    it("accepts valid invite member inputs", () => {
      const result = inviteMemberSchema.safeParse({
        github_username: "octocat",
        role: "maintainer",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.github_username).toBe("octocat");
        expect(result.data.role).toBe("maintainer");
      }
    });

    it("rejects empty github_username in inviteMemberSchema", () => {
      const result = inviteMemberSchema.safeParse({
        github_username: "   ",
        role: "contributor",
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.flatten().fieldErrors.github_username).toBeDefined();
      }
    });

    it("rejects invalid role in inviteMemberSchema", () => {
      const result = inviteMemberSchema.safeParse({
        github_username: "octocat",
        role: "admin",
      });
      expect(result.success).toBe(false);
    });

    it("accepts all 4 valid roles in updateMemberRoleSchema", () => {
      expect(updateMemberRoleSchema.safeParse({ role: "owner" }).success).toBe(true);
      expect(updateMemberRoleSchema.safeParse({ role: "maintainer" }).success).toBe(true);
      expect(updateMemberRoleSchema.safeParse({ role: "contributor" }).success).toBe(true);
      expect(updateMemberRoleSchema.safeParse({ role: "viewer" }).success).toBe(true);
    });

    it("rejects unknown role in updateMemberRoleSchema", () => {
      expect(updateMemberRoleSchema.safeParse({ role: "guest" }).success).toBe(false);
    });
  });

  describe("Server-Side Org Settings Page (/dashboard/[slug]/settings/page.tsx)", () => {
    it("generates correct dynamic metadata for settings page", async () => {
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug: "acme-corp" }),
      });
      expect(metadata.title).toBe("Settings & Members | acme-corp | DevOrbit");
    });

    it("redirects unauthenticated callers to /sign-in with callbackUrl", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      let redirectedUrl = "";
      const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);
      activeSpies.push(navSpy);

      try {
        await OrgSettingsPage({
          params: Promise.resolve({ slug: "acme-corp" }),
        });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/sign-in?callbackUrl=/dashboard/acme-corp/settings");
    });

    it("redirects users without org membership back to /dashboard", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "user@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      let selectCallCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          // org query
          const chain: MockDbChain = {
            from: () => chain,
            innerJoin: () => chain,
            where: () => chain,
            limit: async () => [{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }],
          };
          return chain;
        } else {
          // membership query -> empty (not a member)
          const chain: MockDbChain = {
            from: () => chain,
            innerJoin: () => chain,
            where: () => chain,
            limit: async () => [],
          };
          return chain;
        }
      });
      activeSpies.push(dbSpy);

      let redirectedUrl = "";
      const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);
      activeSpies.push(navSpy);

      try {
        await OrgSettingsPage({
          params: Promise.resolve({ slug: "acme-corp" }),
        });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/dashboard");
    });
  });

  describe("MembersTable & The Last Owner UI Guardrails", () => {
    it("renders table with all members and profiles", () => {
      const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
        back: () => {},
        forward: () => {},
        replace: () => {},
        prefetch: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>);
      activeSpies.push(routerSpy);

      const html = renderToString(
        React.createElement(MembersTable, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          currentUserId: testUserId,
          currentUserRole: "owner",
          initialMembers: mockMembersList,
        })
      );

      expect(html).toContain("octo-owner");
      expect(html).toContain("octo-maintainer");
      expect(html).toContain("octo-dev");
      expect(html).toContain("owner@example.com");
      expect(html).toContain("maintainer@example.com");
      expect(html).toContain("dev@example.com");
    });

    it("The Last Owner UI Test: disables role select and remove button for sole owner", () => {
      const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
        back: () => {},
        forward: () => {},
        replace: () => {},
        prefetch: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>);
      activeSpies.push(routerSpy);

      // Only 1 owner in list
      const singleOwnerList: MemberWithUser[] = [
        mockMembersList[0], // owner
        mockMembersList[1], // maintainer
      ];

      const html = renderToString(
        React.createElement(MembersTable, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          currentUserId: testUserId,
          currentUserRole: "owner",
          initialMembers: singleOwnerList,
        })
      );

      // Sole owner role select should have disabled attribute
      expect(html).toContain("Sole Owner");
      expect(html).toContain("disabled");
    });

    it("renders read-only badges for non-owner viewing the table", () => {
      const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
        back: () => {},
        forward: () => {},
        replace: () => {},
        prefetch: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>);
      activeSpies.push(routerSpy);

      const html = renderToString(
        React.createElement(MembersTable, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          currentUserId: testUser3Id,
          currentUserRole: "viewer",
          initialMembers: mockMembersList,
        })
      );

      // Viewer cannot edit roles, so select dropdowns are not rendered
      expect(html).not.toContain("role-select");
      expect(html).toContain("Owner");
      expect(html).toContain("Maintainer");
      expect(html).toContain("Contributor");
    });
  });

  describe("InviteMemberDialog UI Component", () => {
    it("renders invite button for owners and maintainers", () => {
      const html = renderToString(
        React.createElement(InviteMemberDialog, {
          orgId: testOrgId,
          currentUserRole: "owner",
        })
      );

      expect(html).toContain("Invite Member");
    });

    it("hides invite button for contributors and viewers", () => {
      const html = renderToString(
        React.createElement(InviteMemberDialog, {
          orgId: testOrgId,
          currentUserRole: "viewer",
        })
      );

      expect(html).toBe("");
    });
  });
});
