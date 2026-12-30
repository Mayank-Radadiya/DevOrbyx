import { readFileSync } from "node:fs";
import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString, renderToReadableStream } from "react-dom/server";
import {
  createInviteSchema,
  getAssignableRoles,
  type PendingInvite,
} from "../src/lib/validations/invite";
import { formatExpiry } from "../src/lib/date-utils";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import OrgTeamPage, { generateMetadata } from "../src/app/dashboard/[slug]/settings/team/page";
import TeamSettingsError from "../src/app/dashboard/[slug]/settings/team/error";
import { InviteMemberDialog, InviteRoleSelect } from "../src/components/orgs/invite-member-dialog";
import { PendingInvitesList } from "../src/components/team/pending-invites-list";

import {
  clickInviteControl,
  mountInviteUi,
  spyOnInviteFetch,
  submitInvite,
} from "./helpers/invite-ui";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

// Chainable AND thenable so both `.limit(1)` awaits and direct
// `await db.select().from().where()` queries resolve.
function makeChain(rows: unknown[]): Record<string, unknown> {
  const chain: Record<string, unknown> = {
    from: () => chain,
    innerJoin: () => chain,
    leftJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: async () => rows,
    then: (resolve: (value: unknown[]) => void, reject: (reason?: unknown) => void) =>
      Promise.resolve(rows).then(resolve, reject),
  };
  return chain;
}

type MockDbClient = {
  select: (fields?: unknown) => Record<string, unknown>;
};
const dbMock = db as unknown as MockDbClient;

// Task 86 — page sections now stream behind Suspense boundaries, so flush
// the full stream instead of renderToString's shell-only output.
async function renderToHtml(element: React.ReactElement): Promise<string> {
  const stream = await renderToReadableStream(element);
  await stream.allReady;
  let html = "";
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    html += decoder.decode(value);
  }
  return html;
}

const testUserId = "u1111111-1111-1111-1111-111111111111";
const testOrgId = "o1111111-1111-1111-1111-111111111111";

const DAY_MS = 24 * 60 * 60 * 1000;

function makeInvite(overrides: Partial<PendingInvite> = {}): PendingInvite {
  const expiresAt = new Date(Date.now() + 7 * DAY_MS);
  return {
    id: "i1111111-1111-1111-1111-111111111111",
    email: "newbie@example.com",
    role: "contributor",
    expiresAt,
    createdAt: new Date(),
    isExpired: false,
    ...overrides,
  };
}

describe("Task 69: Team Members & Invitations UI", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("createInviteSchema", () => {
    it("accepts a valid email and lowercases it", () => {
      const result = createInviteSchema.safeParse({
        email: "  NewUser@Example.COM ",
        role: "contributor",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.email).toBe("newuser@example.com");
        expect(result.data.role).toBe("contributor");
      }
    });

    it("rejects invalid emails", () => {
      expect(createInviteSchema.safeParse({ email: "not-an-email", role: "viewer" }).success).toBe(
        false
      );
      expect(createInviteSchema.safeParse({ email: "", role: "viewer" }).success).toBe(false);
    });

    it("rejects unknown roles", () => {
      const result = createInviteSchema.safeParse({ email: "a@b.com", role: "admin" });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.flatten().fieldErrors.role?.[0]).toContain("Role must be one of");
      }
    });
  });

  describe("getAssignableRoles (privilege escalation guard)", () => {
    it("owners may assign every role including owner", () => {
      const roles = getAssignableRoles("owner");
      expect(roles).toEqual(["owner", "maintainer", "contributor", "viewer"]);
    });

    it("maintainers cannot assign owner", () => {
      const roles = getAssignableRoles("maintainer");
      expect(roles).not.toContain("owner");
      expect(roles).toEqual(["maintainer", "contributor", "viewer"]);
    });

    it("contributors and viewers cannot assign owner", () => {
      expect(getAssignableRoles("contributor")).not.toContain("owner");
      expect(getAssignableRoles("viewer")).not.toContain("owner");
    });
  });

  describe("formatExpiry", () => {
    it("returns null for past dates (expired)", () => {
      expect(formatExpiry(new Date(Date.now() - DAY_MS))).toBeNull();
    });

    it("returns null for missing or invalid input", () => {
      expect(formatExpiry(null)).toBeNull();
      expect(formatExpiry(undefined)).toBeNull();
      expect(formatExpiry(new Date("not-a-date"))).toBeNull();
    });

    it("formats days remaining", () => {
      expect(formatExpiry(new Date(Date.now() + 10.5 * DAY_MS))).toBe("Expires in 10d");
    });

    it("formats hours remaining", () => {
      expect(formatExpiry(new Date(Date.now() + 6.5 * 60 * 60 * 1000))).toBe("Expires in 6h");
    });
  });

  describe("InviteRoleSelect (The Privilege Escalation UI Test)", () => {
    it("omits the Owner option entirely for maintainers", () => {
      const html = renderToString(
        React.createElement(InviteRoleSelect, {
          value: "maintainer",
          currentUserRole: "maintainer",
          onValueChange: () => {},
        })
      );
      expect(html).toContain('role="option"');
      expect(html).not.toContain("Owner");
      expect(html).toContain("Maintainer");
      expect(html).toContain("Contributor");
      expect(html).toContain("Viewer");
    });

    it("includes the Owner option for owners", () => {
      const html = renderToString(
        React.createElement(InviteRoleSelect, {
          value: "viewer",
          currentUserRole: "owner",
          onValueChange: () => {},
        })
      );
      expect(html).toContain("Owner");
    });
  });

  describe("InviteMemberDialog gating", () => {
    it("renders nothing for viewers", () => {
      const html = renderToString(
        React.createElement(InviteMemberDialog, {
          orgId: testOrgId,
          currentUserRole: "viewer",
        })
      );
      expect(html).not.toContain("Invite Member");
    });

    it("renders nothing for contributors", () => {
      const html = renderToString(
        React.createElement(InviteMemberDialog, {
          orgId: testOrgId,
          currentUserRole: "contributor",
        })
      );
      expect(html).not.toContain("Invite Member");
    });

    it("renders the trigger button for owners and maintainers", () => {
      for (const role of ["owner", "maintainer"] as const) {
        const html = renderToString(
          React.createElement(InviteMemberDialog, {
            orgId: testOrgId,
            currentUserRole: role,
          })
        );
        expect(html).toContain("Invite Member");
      }
    });
  });

  describe("PendingInvitesList", () => {
    it("upserts sends and resends by normalized email", async () => {
      const created = makeInvite({ id: "invite-new", email: "newbie@example.com", role: "viewer" });
      const request = spyOnInviteFetch(async () => Response.json(created, { status: 201 }));
      activeSpies.push(request);
      const { host, cleanup } = await mountInviteUi(
        React.createElement(PendingInvitesList, {
          orgId: testOrgId,
          currentUserRole: "owner",
          initialInvites: [
            makeInvite({
              email: "Newbie@Example.COM",
              role: "viewer",
              expiresAt: new Date(Date.now() - DAY_MS),
              isExpired: true,
            }),
          ],
        })
      );
      try {
        await clickInviteControl('[data-testid="resend-button-Newbie@Example.COM"]');
        const rows = () => host.querySelectorAll('[data-testid="pending-invite-row"]');
        expect(rows()).toHaveLength(1);
        expect(rows()[0]?.getAttribute("data-invite-email")).toBe("newbie@example.com");
        expect(rows()[0]?.textContent).not.toContain("Expired");

        await submitInvite("Newbie@Example.COM");
        expect(rows()).toHaveLength(1);
        expect(rows()[0]?.textContent).toContain("newbie@example.com");
        expect(request.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
          [`/api/orgs/${testOrgId}/invites`, "POST"],
          [`/api/orgs/${testOrgId}/invites`, "POST"],
        ]);
      } finally {
        await cleanup();
      }
    });

    it("adds a newly invited email to the pending list", async () => {
      const request = spyOn(globalThis, "fetch").mockResolvedValue(
        Response.json(makeInvite(), { status: 201 })
      );
      activeSpies.push(request);
      const { host, cleanup } = await mountInviteUi(
        React.createElement(PendingInvitesList, {
          orgId: testOrgId,
          currentUserRole: "owner",
          initialInvites: [],
        })
      );
      try {
        await submitInvite("newbie@example.com");
        const rows = host.querySelectorAll('[data-testid="pending-invite-row"]');
        expect(rows).toHaveLength(1);
        expect(rows[0]?.textContent).toContain("newbie@example.com");
      } finally {
        await cleanup();
      }
    });

    it.each([
      [
        409,
        { error: "User is already a member of this organization" },
        "#invite-email-error",
        "User is already a member of this organization",
      ],
      [
        409,
        { error: "An invitation already exists for this email" },
        "#invite-email-error",
        "An invitation already exists for this email",
      ],
      [
        502,
        { error: "Failed to send invitation email" },
        '[role="alert"]',
        "Failed to send invitation email",
      ],
      [
        400,
        {
          error: "Validation failed",
          details: { role: ["Role must be one of: owner, maintainer, contributor, viewer"] },
        },
        "#invite-role-error",
        "Role must be one of: owner, maintainer, contributor, viewer",
      ],
    ] as const)(
      "shows the invitation error for status %i",
      async (status, body, selector, message) => {
        activeSpies.push(
          spyOn(globalThis, "fetch").mockResolvedValue(Response.json(body, { status }))
        );
        const { host, cleanup } = await mountInviteUi(
          React.createElement(PendingInvitesList, {
            orgId: testOrgId,
            currentUserRole: "maintainer",
            initialInvites: [],
          })
        );
        try {
          await submitInvite("newbie@example.com");
          expect(document.querySelector(selector)?.textContent).toBe(message);
          expect(host.querySelectorAll('[data-testid="pending-invite-row"]')).toHaveLength(0);
        } finally {
          await cleanup();
        }
      }
    );

    it("renders pending invites with expiry labels and revoke actions", () => {
      const html = renderToString(
        React.createElement(PendingInvitesList, {
          orgId: testOrgId,
          currentUserRole: "maintainer",
          initialInvites: [makeInvite()],
        })
      );
      expect(html).toContain("newbie@example.com");
      expect(html).toMatch(/Expires in \d+/);
      expect(html).not.toContain("Expired</");
      expect(html).toContain("Revoke");
      expect(html).toContain("Invite Member");
      expect(html).toMatch(/tabindex="0"/i);
      expect(html).toContain("overflow-x-auto");
    });

    it("keeps expired rows readable and shows Expired badge with Resend action", () => {
      const html = renderToString(
        React.createElement(PendingInvitesList, {
          orgId: testOrgId,
          currentUserRole: "owner",
          initialInvites: [
            makeInvite({
              id: "i2222222-2222-2222-2222-222222222222",
              email: "stale@example.com",
              expiresAt: new Date(Date.now() - DAY_MS),
              isExpired: true,
            }),
          ],
        })
      );
      expect(html).toContain("stale@example.com");
      expect(html).toContain("Expired");
      expect(html).not.toContain("opacity-60");
      expect(html).toContain('data-testid="expired-badge"');
      expect(html).toContain("Resend");
    });

    it("hides all actions from contributors", () => {
      const html = renderToString(
        React.createElement(PendingInvitesList, {
          orgId: testOrgId,
          currentUserRole: "contributor",
          initialInvites: [makeInvite()],
        })
      );
      expect(html).not.toContain("Revoke");
      expect(html).not.toContain("Invite Member");
    });

    it("shows an empty state when there are no invitations", () => {
      const html = renderToString(
        React.createElement(PendingInvitesList, {
          orgId: testOrgId,
          currentUserRole: "maintainer",
          initialInvites: [],
        })
      );
      expect(html).toContain("No pending invitations.");
    });
  });

  it("renders a single heading and an actionable error alert", () => {
    const html = renderToString(React.createElement(TeamSettingsError, { retry: () => {} }));
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).not.toMatch(/<main[ >]/);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Team settings could not be loaded.");
    expect(html).toContain(">Try again</button>");
  });

  it("renders both loading placeholders while team data is pending", async () => {
    activeSpies.push(
      spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "user@example.com" },
        session: { id: "sess_1", userId: testUserId },
      })
    );
    let calls = 0;
    activeSpies.push(
      spyOn(dbMock, "select").mockImplementation(() => {
        calls++;
        if (calls === 1)
          return makeChain([{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }]);
        if (calls === 2) return makeChain([{ role: "maintainer" }]);
        return makeChain([]);
      })
    );
    const html = renderToString(
      await OrgTeamPage({ params: Promise.resolve({ slug: "acme-corp" }) })
    );
    expect(html).toContain('role="status"><span class="sr-only">Loading active members</span>');
    expect(html).toContain(
      'role="status"><span class="sr-only">Loading pending invitations</span>'
    );
    expect(html.match(/data-slot="table-container"/g)).toHaveLength(2);
    expect(html).toContain("[&amp;_[data-slot=skeleton]]:animate-none");
    expect(html).toContain("motion-reduce:animate-none");
  });

  describe("Server-Side Team Page (/dashboard/[slug]/settings/team/page.tsx)", () => {
    it("generates correct dynamic metadata for team page", async () => {
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug: "acme-corp" }),
      });
      expect(metadata.title).toBe("Team & Members | acme-corp");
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
        await OrgTeamPage({ params: Promise.resolve({ slug: "acme-corp" }) });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/sign-in?callbackUrl=/dashboard/acme-corp/settings/team");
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
          // org query -> found
          return makeChain([{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }]);
        }
        // membership query -> not a member
        return makeChain([]);
      });
      activeSpies.push(dbSpy);

      let redirectedUrl = "";
      const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);
      activeSpies.push(navSpy);

      try {
        await OrgTeamPage({ params: Promise.resolve({ slug: "acme-corp" }) });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/dashboard");
    });

    it("renders roster and pending invites for maintainers", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "user@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
        back: () => {},
        forward: () => {},
        replace: () => {},
        prefetch: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>);
      activeSpies.push(routerSpy);

      let selectCallCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          // org query
          return makeChain([{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }]);
        }
        if (selectCallCount === 2) {
          // membership query
          return makeChain([{ role: "maintainer" }]);
        }
        if (selectCallCount === 3) {
          // members query
          return makeChain([
            {
              id: "m_1",
              userId: testUserId,
              role: "maintainer",
              createdAt: new Date("2026-01-01"),
              user: {
                id: testUserId,
                githubUsername: "octo-maintainer",
                email: "maintainer@example.com",
                avatarUrl: null,
              },
            },
          ]);
        }
        // invites query
        return makeChain([
          {
            id: "i1111111-1111-1111-1111-111111111111",
            email: "pending@example.com",
            role: "viewer",
            expiresAt: new Date(Date.now() + 7 * DAY_MS),
            createdAt: new Date(),
          },
        ]);
      });
      activeSpies.push(dbSpy);

      const element = await OrgTeamPage({
        params: Promise.resolve({ slug: "acme-corp" }),
      });
      const html = await renderToHtml(element as React.ReactElement);

      expect(selectCallCount).toBe(4);
      expect(html.match(/<h1[ >]/g)).toHaveLength(1);
      expect(html).not.toMatch(/<main[ >]/);
      expect(html).toContain("octo-maintainer");
      expect(html).toContain("maintainer@example.com");
      expect(html).toContain("pending@example.com");
      expect(html.match(/data-testid="invite-member-button"/g)).toHaveLength(1);
      expect(html).toContain("Revoke");
      expect(html).toContain("Invite Member");
    });

    it("renders read-only roster for viewers without invite controls", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "user@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
        back: () => {},
        forward: () => {},
        replace: () => {},
        prefetch: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>);
      activeSpies.push(routerSpy);

      let selectCallCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          return makeChain([{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }]);
        }
        if (selectCallCount === 2) {
          return makeChain([{ role: "viewer" }]);
        }
        // members query (invites query skipped for viewers)
        return makeChain([
          {
            id: "m_1",
            userId: testUserId,
            role: "viewer",
            createdAt: new Date("2026-01-01"),
            user: {
              id: testUserId,
              githubUsername: "octo-viewer",
              email: "viewer@example.com",
              avatarUrl: null,
            },
          },
        ]);
      });
      activeSpies.push(dbSpy);

      const element = await OrgTeamPage({
        params: Promise.resolve({ slug: "acme-corp" }),
      });
      const html = await renderToHtml(element as React.ReactElement);

      expect(selectCallCount).toBe(3);
      expect(html).toContain("octo-viewer");
      expect(html).toContain("Active Members");
      expect(html).not.toContain("Pending Invitations");
      expect(html).not.toContain("Revoke");
    });
  });
});

// Compare the actual theme token declarations using WCAG relative luminance.
const themeCss = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

function luminance(hex: string) {
  const channels = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

describe.each([
  ["light", ":root"],
  ["dark", ".dark"],
] as const)("Settings contrast in %s", (_, selector) => {
  const declarations = themeCss.split(`${selector} {`)[1].split("}")[0];
  const token = (name: string) => {
    const value = declarations.match(new RegExp(`--${name}: (#[0-9a-f]{6});`, "i"))?.[1];
    if (!value) throw new Error(`Missing theme token ${name}`);
    return luminance(value);
  };
  it.each([
    ["text", "bg", 4.5],
    ["text", "surface", 4.5],
    ["text-muted", "bg", 4.5],
    ["text-muted", "surface", 4.5],
    ["on-accent", "accent", 4.5],
    ["danger", "bg", 4.5],
    ["danger", "surface", 4.5],
    ["warning", "bg", 4.5],
    ["warning", "surface", 4.5],
    ["success", "surface", 4.5],
    ["border-control", "bg", 3],
    ["border-control", "surface", 3],
    ["accent", "bg", 3],
    ["accent", "surface", 3],
  ] as const)("%s on %s meets %s:1", (foreground, background, minimum) => {
    const [lighter, darker] = [token(foreground), token(background)].sort((a, b) => b - a);
    expect((lighter + 0.05) / (darker + 0.05)).toBeGreaterThanOrEqual(minimum);
  });
});
