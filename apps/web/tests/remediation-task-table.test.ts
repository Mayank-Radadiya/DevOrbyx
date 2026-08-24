import { describe, expect, it, spyOn, afterEach, beforeEach } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as navigation from "next/navigation";
import { RemediationTaskTable, isTaskTimedOut } from "../src/components/remediations/task-table";
import RepoRemediationsPage, {
  generateMetadata,
} from "../src/app/dashboard/[slug]/repos/[repoId]/remediations/page";
import type { RemediationTaskItem } from "../src/lib/validations/remediation";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbClient = {
  select: (fields?: unknown) => any;
};
const dbMock = db as unknown as MockDbClient;

const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";
const testUserId = "a1111111-1111-1111-1111-111111111111";

const mockTasks: RemediationTaskItem[] = [
  {
    id: "task-1",
    orgId: testOrgId,
    repoId: testRepoId,
    guardrailLogId: "v-1",
    status: "generating",
    prUrl: null,
    prNumber: null,
    errorMessage: null,
    createdAt: new Date(Date.now() - 2 * 60 * 1000).toISOString(), // 2 mins ago
    updatedAt: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
    violation: {
      id: "v-1",
      filePath: "src/auth/jwt.ts",
      severity: "critical",
      message: "Hardcoded secret key in token generator",
      pullRequestNumber: 55,
      guardrailName: "No Hardcoded Secrets",
      guardrailId: "g-1",
    },
  },
  {
    id: "task-2",
    orgId: testOrgId,
    repoId: testRepoId,
    guardrailLogId: "v-2",
    status: "committed",
    prUrl: "https://github.com/devorbyx/core/pull/77",
    prNumber: 77,
    errorMessage: null,
    createdAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 28 * 60 * 1000).toISOString(),
    violation: {
      id: "v-2",
      filePath: "src/db/queries.ts",
      severity: "warning",
      message: "Direct SQL mutation without transaction",
      pullRequestNumber: 56,
      guardrailName: "Transactional Safety",
      guardrailId: "g-2",
    },
  },
  {
    id: "task-3",
    orgId: testOrgId,
    repoId: testRepoId,
    guardrailLogId: "v-3",
    status: "failed",
    prUrl: null,
    prNumber: null,
    errorMessage: "Merge conflict on target file src/legacy.ts",
    createdAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 59 * 60 * 1000).toISOString(),
    violation: {
      id: "v-3",
      filePath: "src/legacy.ts",
      severity: "warning",
      message: "Deprecated API usage",
      pullRequestNumber: 57,
      guardrailName: "Deprecation Notice",
      guardrailId: "g-3",
    },
  },
];

let activeSpies: Array<{ mockRestore: () => void }> = [];

describe("Task 115: Auto-Remediation UI & Management Dashboard", () => {
  beforeEach(() => {
    activeSpies.push(
      spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        replace: () => {},
        refresh: () => {},
        back: () => {},
        forward: () => {},
        prefetch: () => {},
      } as any)
    );
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("RemediationTaskTable Component Rendering", () => {
    it("renders all required columns and populated task rows", () => {
      const html = renderToString(
        React.createElement(RemediationTaskTable, {
          orgId: testOrgId,
          repoId: testRepoId,
          orgSlug: "acme-corp",
          initialTasks: mockTasks,
          canTrigger: true,
        })
      );

      expect(html).toContain("Date/Time");
      expect(html).toContain("Violation Rule");
      expect(html).toContain("Target File");
      expect(html).toContain("Status");
      expect(html).toContain("Result / Action");

      // Rule names & files
      expect(html).toContain("No Hardcoded Secrets");
      expect(html).toContain("src/auth/jwt.ts");
      expect(html).toContain("Transactional Safety");
      expect(html).toContain("src/db/queries.ts");
      expect(html).toContain("Deprecation Notice");
      expect(html).toContain("src/legacy.ts");
    });

    it("The Polling State Test: displays generating badge/spinner for in-progress tasks", () => {
      const generatingTask: RemediationTaskItem = {
        id: "gen-1",
        orgId: testOrgId,
        repoId: testRepoId,
        guardrailLogId: "v-gen",
        status: "generating",
        prUrl: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        violation: {
          id: "v-gen",
          filePath: "src/worker.ts",
          severity: "critical",
          message: "Unsafe memory allocation",
          guardrailName: "Memory Safety",
        },
      };

      const html = renderToString(
        React.createElement(RemediationTaskTable, {
          orgId: testOrgId,
          repoId: testRepoId,
          orgSlug: "acme-corp",
          initialTasks: [generatingTask],
          canTrigger: true,
        })
      );

      expect(html).toContain("Generating...");
      expect(html).toContain("Agent working...");
      expect(html).toContain("Live Polling Active");
    });

    it("The Polling State Test: renders committed task with direct View PR button and URL", () => {
      const committedTask: RemediationTaskItem = {
        id: "com-1",
        orgId: testOrgId,
        repoId: testRepoId,
        guardrailLogId: "v-com",
        status: "committed",
        prUrl: "https://github.com/devorbyx/core/pull/99",
        prNumber: 99,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        violation: {
          id: "v-com",
          filePath: "src/auth.ts",
          severity: "critical",
          message: "Auth flaw",
          guardrailName: "Auth Guardrail",
        },
      };

      const html = renderToString(
        React.createElement(RemediationTaskTable, {
          orgId: testOrgId,
          repoId: testRepoId,
          orgSlug: "acme-corp",
          initialTasks: [committedTask],
          canTrigger: true,
        })
      );

      expect(html).toContain("Committed");
      expect(html).toContain("View PR");
      expect(html).toContain("https://github.com/devorbyx/core/pull/99");
      expect(html).not.toContain("Agent working...");
    });

    it("renders failed task with retry button and error tooltip", () => {
      const failedTask: RemediationTaskItem = {
        id: "fail-1",
        orgId: testOrgId,
        repoId: testRepoId,
        guardrailLogId: "v-fail",
        status: "failed",
        errorMessage: "Branch already exists on remote origin",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        violation: {
          id: "v-fail",
          filePath: "src/config.ts",
          severity: "warning",
          message: "Misconfiguration",
          guardrailName: "Config Guardrail",
        },
      };

      const html = renderToString(
        React.createElement(RemediationTaskTable, {
          orgId: testOrgId,
          repoId: testRepoId,
          orgSlug: "acme-corp",
          initialTasks: [failedTask],
          canTrigger: true,
        })
      );

      expect(html).toContain("Failed");
      expect(html).toContain("Retry");
    });

    it("Stale Workflows edge case: marks tasks stuck >15m in generating as Timed Out and allows retry", () => {
      const twentyMinsAgo = new Date(Date.now() - 20 * 60 * 1000).toISOString();
      const timedOutTask: RemediationTaskItem = {
        id: "stale-1",
        orgId: testOrgId,
        repoId: testRepoId,
        guardrailLogId: "v-stale",
        status: "generating",
        createdAt: twentyMinsAgo,
        updatedAt: twentyMinsAgo,
        violation: {
          id: "v-stale",
          filePath: "src/stuck.ts",
          severity: "critical",
          message: "Stuck task",
          guardrailName: "Stale Workflow Policy",
        },
      };

      expect(isTaskTimedOut(timedOutTask)).toBe(true);

      const html = renderToString(
        React.createElement(RemediationTaskTable, {
          orgId: testOrgId,
          repoId: testRepoId,
          orgSlug: "acme-corp",
          initialTasks: [timedOutTask],
          canTrigger: true,
        })
      );

      expect(html).toContain("Timed Out");
      expect(html).toContain("Retry Fix");
      expect(html).not.toContain("Agent working...");
    });

    it("renders empty state when there are 0 remediation tasks", () => {
      const html = renderToString(
        React.createElement(RemediationTaskTable, {
          orgId: testOrgId,
          repoId: testRepoId,
          orgSlug: "acme-corp",
          initialTasks: [],
          canTrigger: true,
        })
      );

      expect(html).toContain("No Auto-Remediation Tasks Yet");
      expect(html).toContain("View Security Violations");
      expect(html).toContain("/dashboard/acme-corp/security?repoId=" + testRepoId);
    });
  });

  describe("Server-Side RepoRemediationsPage (/dashboard/[slug]/repos/[repoId]/remediations)", () => {
    it("generates correct metadata", async () => {
      const meta = await generateMetadata({
        params: Promise.resolve({ slug: "acme-corp", repoId: testRepoId }),
      });
      expect(meta.title).toContain("AI Auto-Remediation");
      expect(meta.title).toContain("acme-corp");
    });

    it("redirects unauthenticated users to /sign-in", async () => {
      activeSpies.push(spyOn(authApi, "getSession").mockResolvedValue(null));

      let redirectedTo = "";
      activeSpies.push(
        spyOn(navigation, "redirect").mockImplementation(((url: string) => {
          redirectedTo = url;
          throw new Error(`REDIRECT:${url}`);
        }) as any)
      );

      try {
        await RepoRemediationsPage({
          params: Promise.resolve({ slug: "acme-corp", repoId: testRepoId }),
        });
      } catch (err: any) {
        expect(err.message).toContain("REDIRECT");
      }

      expect(redirectedTo).toBe(
        `/sign-in?callbackUrl=/dashboard/acme-corp/repos/${testRepoId}/remediations`
      );
    });

    it("renders page with title, repo badge, and remediation task table for authenticated members", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: { id: testUserId },
          session: { id: "s1" },
        })
      );

      let selectCalls = 0;
      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => {
          selectCalls++;
          if (selectCalls === 1) {
            // Org
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }],
                }),
              }),
            };
          }
          if (selectCalls === 2) {
            // Membership
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ role: "maintainer" }],
                }),
              }),
            };
          }
          if (selectCalls === 3) {
            // Repo
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ id: testRepoId, fullName: "acme/backend", isActive: true }],
                }),
              }),
            };
          }
          // Initial tasks
          return {
            from: () => ({
              leftJoin: () => ({
                leftJoin: () => ({
                  where: () => ({
                    orderBy: () => ({
                      limit: async () => [
                        {
                          id: "task-abc",
                          orgId: testOrgId,
                          repoId: testRepoId,
                          guardrailLogId: "v-1",
                          status: "committed",
                          prUrl: "https://github.com/acme/backend/pull/50",
                          prNumber: 50,
                          errorMessage: null,
                          createdAt: new Date(),
                          updatedAt: new Date(),
                          violation: {
                            id: "v-1",
                            filePath: "src/index.ts",
                            severity: "critical",
                            message: "Test violation",
                            pullRequestNumber: 10,
                            guardrailId: "g-1",
                            guardrailName: "Policy 1",
                          },
                        },
                      ],
                    }),
                  }),
                }),
              }),
            }),
          };
        })
      );

      const page = await RepoRemediationsPage({
        params: Promise.resolve({ slug: "acme-corp", repoId: testRepoId }),
      });

      const html = renderToString(page);
      expect(html).toContain("Agentic Auto-Remediation");
      expect(html).toContain("acme/backend");
      expect(html).toContain("Acme Corp");
      expect(html).toContain("Policy 1");
      expect(html).toContain("src/index.ts");
      expect(html).toContain("View PR");
    });
  });
});
