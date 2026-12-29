import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToReadableStream, renderToString } from "react-dom/server";
import { updateMemberRoleSchema, type MemberWithUser } from "../src/lib/validations/org";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import OrgSettingsPage, { generateMetadata } from "../src/app/dashboard/[slug]/settings/page";
import { MembersTable } from "../src/components/orgs/members-table";
import { InviteMemberDialog } from "../src/components/orgs/invite-member-dialog";
import { GitHubIntegrationCard } from "../src/components/orgs/github-integration-card";

import { mountInviteUi, spyOnInviteFetch, submitInvite } from "./helpers/invite-ui";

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

  it("invites from the members table by email without adding an active member", async () => {
    activeSpies.push(
      spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>)
    );
    const request = spyOnInviteFetch(async (url) => {
      if (url !== `/api/orgs/${testOrgId}/invites`) {
        return Response.json({ error: "Direct member creation is retired" }, { status: 410 });
      }
      return Response.json(
        {
          id: "invite-1",
          email: "guest@example.com",
          role: "viewer",
          expiresAt: "2099-01-01T00:00:00Z",
        },
        { status: 201 }
      );
    });
    activeSpies.push(request);

    const { host, cleanup } = await mountInviteUi(
      React.createElement(MembersTable, {
        orgId: testOrgId,
        orgSlug: "acme-corp",
        currentUserId: testUserId,
        currentUserRole: "owner",
        initialMembers: mockMembersList,
      })
    );
    try {
      await submitInvite("Guest@Example.com");

      expect(request.mock.calls).toEqual([
        [
          `/api/orgs/${testOrgId}/invites`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: "guest@example.com", role: "viewer" }),
          },
        ],
      ]);
      const roster = host.querySelector("tbody");
      expect(roster?.querySelectorAll("tr")).toHaveLength(mockMembersList.length);
      expect(roster?.textContent).not.toContain("guest@example.com");
    } finally {
      await cleanup();
    }
  });

  describe("updateMemberRoleSchema", () => {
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
      expect(metadata.title).toBe("Settings & Members | acme-corp");
    });

    it.each(["owner", "maintainer"] as const)(
      "streams settings details under one heading with destinations for a workspace %s",
      async (role) => {
        activeSpies.push(
          spyOn(authApi, "getSession").mockResolvedValue({
            user: { id: testUserId, email: "user@example.com" },
            session: { id: "sess_1", userId: testUserId },
          }),
          spyOn(navigation, "useRouter").mockReturnValue({
            push: () => {},
            refresh: () => {},
          } as unknown as ReturnType<typeof navigation.useRouter>)
        );
        let calls = 0;
        activeSpies.push(
          spyOn(dbMock, "select").mockImplementation(() => {
            calls++;
            const rows =
              calls === 1
                ? [
                    {
                      id: testOrgId,
                      slug: "acme-corp",
                      name: "Acme Corp",
                      githubInstallationId: null,
                    },
                  ]
                : calls === 2
                  ? [{ role }]
                  : [];
            const chain = {
              from: () => chain,
              innerJoin: () => chain,
              where: () => chain,
              limit: async () => rows,
              then: (resolve: (value: unknown[]) => void) => Promise.resolve(rows).then(resolve),
            };
            return chain;
          })
        );
        const page = await OrgSettingsPage({ params: Promise.resolve({ slug: "acme-corp" }) });
        expect(renderToString(page)).toContain("Loading members and integrations");
        const stream = await renderToReadableStream(page);
        await stream.allReady;
        const html = await new Response(stream).text();
        expect(html.match(/<h1[ >]/g)).toHaveLength(1);
        expect(html).not.toMatch(/<main[ >]/);
        expect(html).toContain("No active members");
        expect(html).toContain("Invite Member");
        expect(html).toContain("GitHub Integration");
        expect(html).toContain("Slack Integration");
        for (const path of [
          "github",
          "guardrails",
          "audit-logs",
          "security/rules",
          "webhooks",
          "data",
        ]) {
          expect(html).toContain(`href="/dashboard/acme-corp/settings/${path}"`);
        }
        for (const path of ["audit", "security", "scim", "audit-streaming"]) {
          const shortcut = `href="/dashboard/acme-corp/settings/${path}"`;
          if (role === "owner") expect(html).toContain(shortcut);
          else expect(html).not.toContain(shortcut);
        }
      }
    );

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
      expect(html).toContain('aria-label="Search members by username or email"');
      expect(html).toContain('aria-label="Member roster"');
      expect(html).toMatch(/tabindex="0"/i);
      expect(html).toContain("overflow-x-auto");
      expect(html).toContain("tabular-nums");
    });

    it("offers an empty roster message while keeping the invite action available", () => {
      activeSpies.push(
        spyOn(navigation, "useRouter").mockReturnValue({
          push: () => {},
          refresh: () => {},
        } as unknown as ReturnType<typeof navigation.useRouter>)
      );
      const html = renderToString(
        React.createElement(MembersTable, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          currentUserId: testUserId,
          currentUserRole: "owner",
          initialMembers: [],
        })
      );
      expect(html).toContain("No active members");
      expect(html).toContain('data-testid="invite-member-button"');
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

    it("renders read-only badges for viewer/contributor viewing the table", () => {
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

    it("maintainer viewing table: disables editing/removal for owners, enables for contributors", () => {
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
          currentUserId: testUser2Id, // current user is maintainer
          currentUserRole: "maintainer",
          initialMembers: mockMembersList,
        })
      );

      // Select dropdowns are present for maintainer
      expect(html).toContain(`role-select-${testUserId}`); // owner row select
      expect(html).toContain(`role-select-${testUser3Id}`); // contributor row select
      // Owner row indicator for maintainer
      expect(html).toContain("Maintainers cannot modify organization owners");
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

  describe("Task 45: GitHubIntegrationCard & Org-Scoped Install Linking", () => {
    const mockOrgUuid = "b1111111-1111-1111-1111-111111111111";

    it("links owners to the organization-scoped state endpoint", () => {
      const html = renderToString(
        React.createElement(GitHubIntegrationCard, {
          orgId: mockOrgUuid,
          orgSlug: "acme-corp",
          githubInstallationId: null,
          currentUserRole: "owner",
          githubAppSlug: "devorbit-local",
        })
      );

      expect(html).toContain("Connect GitHub");
      expect(html).toContain("Not Connected");
      expect(html).toContain(
        "/api/github/install-state?orgId=b1111111-1111-1111-1111-111111111111"
      );
    });

    it("asks maintainers to contact an owner for GitHub installation", () => {
      const html = renderToString(
        React.createElement(GitHubIntegrationCard, {
          orgId: mockOrgUuid,
          orgSlug: "acme-corp",
          githubInstallationId: null,
          currentUserRole: "maintainer",
          githubAppSlug: "devorbit-staging",
        })
      );

      expect(html).toContain("Contact an org owner");
      expect(html).not.toContain("/api/github/install-state");
    });

    it("restricts viewers and contributors: renders read-only message and hides install link", () => {
      const viewerHtml = renderToString(
        React.createElement(GitHubIntegrationCard, {
          orgId: mockOrgUuid,
          orgSlug: "acme-corp",
          githubInstallationId: null,
          currentUserRole: "viewer",
          githubAppSlug: "devorbit-local",
        })
      );

      expect(viewerHtml).toContain("GitHub is not connected. Contact an org owner.");
      expect(viewerHtml).not.toContain("Connect GitHub");
      expect(viewerHtml).not.toContain("/api/github/install-state");

      const contributorHtml = renderToString(
        React.createElement(GitHubIntegrationCard, {
          orgId: mockOrgUuid,
          orgSlug: "acme-corp",
          githubInstallationId: null,
          currentUserRole: "contributor",
          githubAppSlug: "devorbit-local",
        })
      );

      expect(contributorHtml).toContain("GitHub is not connected. Contact an org owner.");
      expect(contributorHtml).not.toContain("Connect GitHub");
    });

    it("connected state: renders Connected badge, installation ID, and Manage Repositories link", () => {
      const html = renderToString(
        React.createElement(GitHubIntegrationCard, {
          orgId: mockOrgUuid,
          orgSlug: "acme-corp",
          githubInstallationId: "installation-987654",
          currentUserRole: "owner",
          githubAppSlug: "devorbit-local",
        })
      );

      expect(html).toContain("Connected");
      expect(html).toContain("Installation ID: installation-987654");
      expect(html).toContain("Manage Repositories");
      expect(html).toContain("/dashboard/acme-corp/repos/connect");
      expect(html).not.toContain("Connect GitHub");
    });

    it("handles missing NEXT_PUBLIC_GITHUB_APP_SLUG gracefully with warning and disabled button", () => {
      const html = renderToString(
        React.createElement(GitHubIntegrationCard, {
          orgId: mockOrgUuid,
          orgSlug: "acme-corp",
          githubInstallationId: null,
          currentUserRole: "owner",
          githubAppSlug: "",
        })
      );

      expect(html).toContain("GitHub App Slug is missing in environment configuration");
      expect(html).toContain("Connect GitHub");
      expect(html).toContain("disabled");
      expect(html).not.toContain("/api/github/install-state");
    });
  });
});
