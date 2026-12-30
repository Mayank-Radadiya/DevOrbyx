import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { slugify, createOrgSchema } from "../src/lib/validations/org";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import DashboardPage from "../src/app/dashboard/page";
import NewOrganizationPage from "../src/app/dashboard/new/page";
import OrgDashboardPage, { generateMetadata } from "../src/app/dashboard/[slug]/page";
import { CreateOrgForm } from "../src/components/orgs/create-org-form";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  innerJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  leftJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  where: (condition?: unknown) => MockDbChain;
  orderBy: (...args: unknown[]) => MockDbChain;
  limit: (n: number) => Promise<unknown[]>;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "u1111111-1111-1111-1111-111111111111";

describe("Task 39: Org Creation UI & Onboarding Routing", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("Slugify Utility Function", () => {
    it("converts regular names to lowercase kebab-case", () => {
      expect(slugify("My Org")).toBe("my-org");
      expect(slugify("Acme Corporation")).toBe("acme-corporation");
    });

    it("handles leading, trailing, and excessive whitespace", () => {
      expect(slugify("   DevOrbit  AI   Platform   ")).toBe("devorbit-ai-platform");
    });

    it("strips illegal special characters and punctuation", () => {
      expect(slugify("Special @#$ & Characters!?")).toBe("special-characters");
      expect(slugify("Org (Alpha) [V2]")).toBe("org-alpha-v2");
    });

    it("collapses multiple consecutive hyphens and underscores", () => {
      expect(slugify("Test___Org---Name")).toBe("test-org-name");
    });

    it("removes diacritics and accents cleanly", () => {
      expect(slugify("Café René")).toBe("cafe-rene");
    });

    it("preserves valid numbers and hyphens", () => {
      expect(slugify("Team-42_Alpha-99")).toBe("team-42-alpha-99");
    });
  });

  describe("createOrgSchema Validation", () => {
    it("accepts valid name and slug", () => {
      const result = createOrgSchema.safeParse({
        name: "Acme Corp",
        slug: "acme-corp",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.name).toBe("Acme Corp");
        expect(result.data.slug).toBe("acme-corp");
      }
    });

    it("rejects name shorter than 2 characters", () => {
      const result = createOrgSchema.safeParse({
        name: "A",
        slug: "valid-slug",
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.flatten().fieldErrors.name).toBeDefined();
      }
    });

    it("rejects name longer than 255 characters", () => {
      const result = createOrgSchema.safeParse({
        name: "A".repeat(256),
        slug: "valid-slug",
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.flatten().fieldErrors.name).toBeDefined();
      }
    });

    it("rejects slug shorter than 2 characters", () => {
      const result = createOrgSchema.safeParse({
        name: "Valid Name",
        slug: "a",
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.flatten().fieldErrors.slug).toBeDefined();
      }
    });

    it("rejects slug with invalid characters or spaces", () => {
      expect(createOrgSchema.safeParse({ name: "Valid", slug: "my org" }).success).toBe(false);
      expect(createOrgSchema.safeParse({ name: "Valid", slug: "my_org" }).success).toBe(false);
      expect(createOrgSchema.safeParse({ name: "Valid", slug: "my@org" }).success).toBe(false);
    });

    it("rejects slug with leading, trailing, or double hyphens", () => {
      expect(createOrgSchema.safeParse({ name: "Valid", slug: "-my-org" }).success).toBe(false);
      expect(createOrgSchema.safeParse({ name: "Valid", slug: "my-org-" }).success).toBe(false);
      expect(createOrgSchema.safeParse({ name: "Valid", slug: "my--org" }).success).toBe(false);
    });
  });

  describe("Dashboard Onboarding Routing (/apps/web/src/app/dashboard/page.tsx)", () => {
    it("redirects unauthenticated users to /sign-in", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      let redirectedUrl = "";
      const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);
      activeSpies.push(navSpy);

      try {
        await DashboardPage();
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/sign-in?callbackUrl=/dashboard");
    });

    it("redirects users with 0 organizations to /dashboard/new (The Empty State Redirect Test)", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "user@example.com", name: "newuser" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      const mockQueryChain: MockDbChain = {
        from: () => mockQueryChain,
        innerJoin: () => mockQueryChain,
        leftJoin: () => mockQueryChain,
        where: () => mockQueryChain,
        orderBy: () => mockQueryChain,
        limit: async () => [],
      };
      const dbSpy = spyOn(dbMock, "select").mockReturnValue(mockQueryChain);
      activeSpies.push(dbSpy);

      let redirectedUrl = "";
      const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);
      activeSpies.push(navSpy);

      try {
        await DashboardPage();
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/onboarding");
    });

    it("redirects existing users with >= 1 organizations to /dashboard/[first-org-slug]", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "user@example.com", name: "existinguser" },
        session: { id: "sess_2", userId: testUserId },
      });
      activeSpies.push(authSpy);

      const mockQueryChain: MockDbChain = {
        from: () => mockQueryChain,
        innerJoin: () => mockQueryChain,
        leftJoin: () => mockQueryChain,
        where: () => mockQueryChain,
        orderBy: () => mockQueryChain,
        limit: async () => [
          {
            id: "org_123",
            slug: "orbit-team",
          },
        ],
      };
      const dbSpy = spyOn(dbMock, "select").mockReturnValue(mockQueryChain);
      activeSpies.push(dbSpy);

      let redirectedUrl = "";
      const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);
      activeSpies.push(navSpy);

      try {
        await DashboardPage();
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/dashboard/orbit-team");
    });
  });

  describe("UI Rendering & Component Integration", () => {
    it("renders CreateOrgForm properly with fields and submit button", () => {
      const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
        back: () => {},
        forward: () => {},
        replace: () => {},
        prefetch: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>);
      activeSpies.push(routerSpy);

      const html = renderToString(React.createElement(CreateOrgForm));
      expect(html).toContain("Organization Name");
      expect(html).toContain("Workspace URL Slug");
      expect(html).toContain("Create Organization");
      expect(html).toContain("org-name");
      expect(html).toContain("org-slug");
    });

    it("renders NewOrganizationPage centered card layout", () => {
      const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
        back: () => {},
        forward: () => {},
        replace: () => {},
        prefetch: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>);
      activeSpies.push(routerSpy);

      const html = renderToString(React.createElement(NewOrganizationPage));
      expect(html).toContain("Create your organization");
      expect(html).toContain("Set up an organization workspace");
      expect(html).toContain("Organization Name");
      expect(html).toContain("Workspace URL Slug");
    });

    it("renders OrgDashboardPage and generates correct metadata", async () => {
      const metadata = await generateMetadata({ params: Promise.resolve({ slug: "acme-corp" }) });
      expect(metadata.title).toBe("acme-corp | DevOrbyx Dashboard");

      // OrgDashboardPage guards on session; stub auth + db lookups.
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: "user_1", email: "user@example.com", name: "user" },
        session: { id: "sess_org_dash", userId: "user_1" },
      });
      activeSpies.push(authSpy);

      const orgRow = {
        id: "org_123",
        name: "Acme Corp",
        slug: "acme-corp",
        role: "owner",
      };
      let selectCall = 0;
      const mockQueryChain: MockDbChain = {
        from: () => mockQueryChain,
        innerJoin: () => mockQueryChain,
        leftJoin: () => mockQueryChain,
        where: () => mockQueryChain,
        orderBy: () => mockQueryChain,
        limit: async () => {
          // Calls 1-2: org lookup + membership guard; later calls are the
          // Task 119 activatedRepos / recentRuns overview queries.
          selectCall += 1;
          return selectCall <= 2 ? [orgRow] : [];
        },
      };
      const dbSpy = spyOn(dbMock, "select").mockReturnValue(mockQueryChain);
      activeSpies.push(dbSpy);

      const pageComponent = await OrgDashboardPage({
        params: Promise.resolve({ slug: "acme-corp" }),
      });
      const html = renderToString(pageComponent);
      expect(html).toMatch(/<h1\b[^>]*>Acme Corp<\/h1>/);
      expect(html).toContain("There are no recent runs in active repositories.");
    });
  });
});
