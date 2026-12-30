import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString, renderToReadableStream } from "react-dom/server";
import {
  AUDIT_CATEGORIES,
  AUDIT_LOG_PAGE_SIZE,
  buildAuditLogsRequestUrl,
  formatActionLabel,
  hasMetadata,
  matchesCategory,
  type AuditLogEntry,
} from "../src/lib/audit-logs";
import { formatAuditTimestamp } from "../src/lib/date-utils";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import AuditLogsPage, {
  generateMetadata,
} from "../src/app/dashboard/[slug]/settings/audit-logs/page";
import AuditLogsError from "../src/app/dashboard/[slug]/settings/audit-logs/error";
import { AuditLogsTable } from "../src/components/audit-logs/audit-table";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

// Chainable AND thenable so both `.limit(n)` awaits and direct
// `await db.select().from().where()` queries resolve.
function makeChain(rows: unknown[]): Record<string, unknown> {
  const chain: Record<string, unknown> = {
    from: () => chain,
    innerJoin: () => chain,
    leftJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: async () => rows,
    offset: () => chain,
    then: (resolve: (value: unknown[]) => void, reject: (reason?: unknown) => void) =>
      Promise.resolve(rows).then(resolve, reject),
  };
  return chain;
}

type MockDbClient = {
  select: (fields?: unknown) => Record<string, unknown>;
};
const dbMock = db as unknown as MockDbClient;

// Task 86 — the activity trail now streams behind a Suspense boundary, so
// flush the full stream instead of renderToString's shell-only output.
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

function makeLog(overrides: Partial<AuditLogEntry> = {}): AuditLogEntry {
  return {
    id: "a1111111-1111-1111-1111-111111111111",
    orgId: testOrgId,
    actorId: testUserId,
    action: "member.role_updated",
    targetType: "membership",
    targetId: "m9999999-9999-9999-9999-999999999999",
    metadata: { previousRole: "contributor", newRole: "maintainer" },
    createdAt: "2026-08-01T12:00:00.000Z",
    actor: {
      id: testUserId,
      email: "actor@example.com",
      name: "ada-actor",
      githubUsername: "ada-actor",
      avatarUrl: null,
    },
    ...overrides,
  };
}

function mockNavigationHooks(): void {
  spyOn(navigation, "useRouter").mockReturnValue({
    push: () => {},
    refresh: () => {},
    back: () => {},
    forward: () => {},
    replace: () => {},
    prefetch: () => {},
  } as unknown as ReturnType<typeof navigation.useRouter>);
  spyOn(navigation, "useSearchParams").mockReturnValue(
    new URLSearchParams() as unknown as ReturnType<typeof navigation.useSearchParams>
  );
}

describe("Task 80: Organization Audit Logs UI", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("formatAuditTimestamp", () => {
    it("formats an ISO string into an absolute timestamp", () => {
      const formatted = formatAuditTimestamp("2026-08-01T12:00:00Z");
      expect(formatted).toContain("2026");
      expect(formatted).toContain(":");
    });

    it("accepts Date instances and epoch numbers", () => {
      expect(formatAuditTimestamp(new Date("2026-08-01T12:00:00Z"))).toContain("2026");
      expect(formatAuditTimestamp(new Date("2026-08-01T12:00:00Z").getTime())).toContain("2026");
    });

    it("returns empty for missing or invalid input", () => {
      expect(formatAuditTimestamp(null)).toBe("");
      expect(formatAuditTimestamp(undefined)).toBe("");
      expect(formatAuditTimestamp("not-a-date")).toBe("");
    });
  });

  describe("formatActionLabel", () => {
    it("maps known audit actions to human-readable labels", () => {
      expect(formatActionLabel("member.role_updated")).toBe("Updated Member Role");
      expect(formatActionLabel("repo.activated")).toBe("Activated Repository");
      expect(formatActionLabel("billing.upgraded")).toBe("Upgraded Plan");
      expect(formatActionLabel("guardrail.deleted")).toBe("Deleted Guardrail");
    });

    it("falls back to prettified raw action for unknown actions", () => {
      expect(formatActionLabel("custom.thing_done")).toBe("Custom Thing Done");
      expect(formatActionLabel("future_action")).toBe("Future Action");
    });
  });

  describe("matchesCategory (client-side category filter)", () => {
    it("matches everything for 'all' or unknown categories", () => {
      expect(matchesCategory("billing.upgraded", "all")).toBe(true);
      expect(matchesCategory("anything.at_all", "")).toBe(true);
      expect(matchesCategory("anything.at_all", "nonexistent")).toBe(true);
    });

    it("filters by singular DB prefixes per category", () => {
      expect(matchesCategory("member.added", "members")).toBe(true);
      expect(matchesCategory("member.role_updated", "members")).toBe(true);
      expect(matchesCategory("billing.upgraded", "members")).toBe(false);
      expect(matchesCategory("repo.activated", "repos")).toBe(true);
      expect(matchesCategory("guardrail.created", "guardrails")).toBe(true);
      expect(matchesCategory("billing.downgraded", "billing")).toBe(true);
    });
  });

  describe("hasMetadata", () => {
    it("treats null and empty metadata as absent", () => {
      expect(hasMetadata({ metadata: null })).toBe(false);
      expect(hasMetadata({ metadata: {} })).toBe(false);
    });

    it("detects non-empty metadata", () => {
      expect(hasMetadata({ metadata: { key: "value" } })).toBe(true);
    });
  });

  describe("buildAuditLogsRequestUrl (server pagination)", () => {
    it("builds paginated request URLs with fixed page size", () => {
      expect(buildAuditLogsRequestUrl(testOrgId, 1)).toBe(
        `/api/orgs/${testOrgId}/audit-logs?limit=25&page=1`
      );
      expect(buildAuditLogsRequestUrl(testOrgId, 2)).toBe(
        `/api/orgs/${testOrgId}/audit-logs?limit=25&page=2`
      );
    });
  });

  describe("AUDIT_CATEGORIES", () => {
    it("exposes all filter options", () => {
      const values = AUDIT_CATEGORIES.map((c) => c.value);
      expect(values).toEqual(["all", "billing", "members", "guardrails", "repos", "runs"]);
    });
  });

  describe("AuditLogsTable SSR", () => {
    it("renders rows with actor info, System badge, and action labels without fetching", () => {
      mockNavigationHooks();
      const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue({
        ok: true,
        json: async () => ({ logs: [], pagination: { hasMore: false } }),
      } as unknown as Response);
      activeSpies.push(fetchSpy);

      const html = renderToString(
        React.createElement(AuditLogsTable, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          initialLogs: [
            makeLog(),
            makeLog({
              id: "a2222222-2222-2222-2222-222222222222",
              actorId: null,
              actor: null,
              action: "repo.deactivated",
              targetType: "repository",
              targetId: "r8888888-8888-8888-8888-888888888888",
              metadata: null,
            }),
          ],
        })
      );

      expect(html).toContain("ada-actor");
      expect(html).toContain("actor@example.com");
      expect(html).toContain("System");
      expect(html).toContain("Updated Member Role");
      expect(html).toContain("Deactivated Repository");
      expect(html).toContain("repo.deactivated");
      expect(html).toContain("Timestamp");
      expect(html).toContain('aria-label="Filter by category"');
      expect(html).toContain('aria-label="Audit log pagination"');
      expect(html).toContain('aria-label="Organization audit events table scroll area"');
      expect(html).toContain("tabular-nums");
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("disables the metadata button when an event has no metadata", () => {
      mockNavigationHooks();

      const html = renderToString(
        React.createElement(AuditLogsTable, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          initialLogs: [makeLog({ metadata: null })],
        })
      );

      expect(html).toContain("No metadata for event");
    });

    it("shows loading state and table headers before logs arrive", () => {
      mockNavigationHooks();

      const html = renderToString(
        React.createElement(AuditLogsTable, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
        })
      );

      expect(html).toContain("Loading audit events");
      expect(html).toContain("Actor");
      expect(html).toContain("Action");
      expect(html).toContain("Target");
    });
  });

  it("explains an empty audit trail with no records to paginate", () => {
    mockNavigationHooks();
    const html = renderToString(
      React.createElement(AuditLogsTable, {
        orgId: testOrgId,
        orgSlug: "acme-corp",
        initialLogs: [],
      })
    );
    expect(html).toContain('data-slot="empty-state"');
    expect(html).toContain("No audit events to show.");
  });

  it("renders a safe, recoverable route error", () => {
    const html = renderToString(React.createElement(AuditLogsError, { retry: () => {} }));
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).not.toMatch(/<main[ >]/);
    expect(html).toContain('role="alert"');
    expect(html).toContain(">Audit logs</h1>");
    expect(html).toContain(">Try again</button>");
  });

  describe("Server-Side Audit Logs Page (/dashboard/[slug]/settings/audit-logs/page.tsx)", () => {
    it("generates correct dynamic metadata", async () => {
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug: "acme-corp" }),
      });
      expect(metadata.title).toBe("Audit Logs | acme-corp");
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
        await AuditLogsPage({ params: Promise.resolve({ slug: "acme-corp" }) });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/sign-in?callbackUrl=/dashboard/acme-corp/settings/audit-logs");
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
        await AuditLogsPage({ params: Promise.resolve({ slug: "acme-corp" }) });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/dashboard");
    });

    it("redirects non-maintainers back to organization settings", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "user@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      let selectCallCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          return makeChain([{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }]);
        }
        // membership query -> viewer lacks maintainer role
        return makeChain([{ role: "viewer" }]);
      });
      activeSpies.push(dbSpy);

      let redirectedUrl = "";
      const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);
      activeSpies.push(navSpy);

      try {
        await AuditLogsPage({ params: Promise.resolve({ slug: "acme-corp" }) });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/dashboard/acme-corp/settings");
    });

    it.each([
      [AUDIT_LOG_PAGE_SIZE, false],
      [AUDIT_LOG_PAGE_SIZE + 1, true],
    ] as const)(
      "renders the first page from %i fetched rows (Next enabled: %p)",
      async (rowCount, nextEnabled) => {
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
            return makeChain([{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }]);
          }
          if (selectCallCount === 2) {
            // membership query -> maintainer
            return makeChain([{ role: "maintainer" }]);
          }
          // first-page audit query
          return makeChain(
            Array.from({ length: rowCount }, (_, index) =>
              makeLog({ id: `audit-${index}`, action: "member.invited" })
            )
          );
        });
        activeSpies.push(dbSpy);

        mockNavigationHooks();

        const element = await AuditLogsPage({
          params: Promise.resolve({ slug: "acme-corp" }),
        });
        const html = await renderToHtml(element as React.ReactElement);

        expect(selectCallCount).toBe(3);
        expect(html).toContain("Organization Audit Logs");
        expect(html.match(/<h1[ >]/g)).toHaveLength(1);
        expect(html).not.toMatch(/<main[ >]/);
        expect(html).toContain("Activity Trail");
        expect(html).toContain("Invited Member");
        expect(html).toContain("ada-actor");
        expect(html).not.toContain("Loading audit events");
        expect(html).toContain(` · ${AUDIT_LOG_PAGE_SIZE} events loaded`);
        const nextButton = html.match(/<button[^>]*>Next<svg[^>]*>/)?.[0];
        expect(nextButton).toBeDefined();
        expect(nextButton?.includes('disabled=""')).toBe(!nextEnabled);
      }
    );
  });
});
