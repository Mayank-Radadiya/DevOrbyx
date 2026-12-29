import * as authority from "../src/lib/github/installation-authority";
import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { GET as githubCallbackGet } from "../src/app/api/github/callback/route";
import { GET as getAvailableRepos } from "../src/app/api/orgs/[orgId]/repos/available/route";
import {
  POST as activateRepoPost,
  GET as listActiveReposGet,
} from "../src/app/api/orgs/[orgId]/repos/route";
import { DELETE as deactivateRepoDelete } from "../src/app/api/orgs/[orgId]/repos/[repoId]/route";
import { POST as webhookPostHandler } from "../src/app/api/github/webhooks/route";
import { auth } from "../src/lib/auth";
import { db, orgs, repos, issues, orgMemberships, orgUsage } from "@/db";
import * as githubLib from "../src/lib/github";
import * as pushModule from "../src/lib/webhooks/push";
import * as issuesModule from "../src/lib/webhooks/issues";
import * as installationModule from "../src/lib/webhooks/installation";
import { mockUnclaimedInstallationTransaction } from "./helpers/github-database";
import { mockGitHubStateStore } from "./helpers/github-state";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

function createValidSignature(body: string, secret: string): string {
  const hmac = crypto.createHmac("sha256", secret);
  hmac.update(body, "utf-8");
  return `sha256=${hmac.digest("hex")}`;
}

describe("Epic 4: GitHub App Integration End-to-End Flow Test Suite", () => {
  const testSecret = "e2e_webhook_secret_hmac_sha256_key_998877";
  const originalSecret = process.env.GITHUB_APP_WEBHOOK_SECRET;

  const testUserId = "a1111111-1111-1111-1111-111111111111";
  const testOrgId = "b1111111-1111-1111-1111-111111111111";
  const testInstallationId = "98765432";
  const testRepoId = "c1111111-1111-1111-1111-111111111111";
  const testGithubRepoId = "55443322";

  // Simulated Database State across the entire E2E test run
  let orgState = {
    id: testOrgId,
    name: "Acme Platform Engineering",
    slug: "acme-platform",
    githubInstallationId: null as string | null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  let repoState: Array<{
    id: string;
    orgId: string;
    githubRepoId: string;
    fullName: string;
    defaultBranch: string;
    isActive: boolean;
    ingestionStatus: "pending" | "indexing" | "ready" | "error";
    createdAt: Date;
    updatedAt: Date;
  }> = [];

  let issuesState: Array<{
    id: string;
    repoId: string;
    githubIssueId: string;
    githubIssueNumber: number;
    title: string;
    body: string;
    state: string;
    authorGithubUsername: string;
    labels: string[];
    aiTriage: unknown;
    createdAt: Date;
    updatedAt: Date;
  }> = [];

  const mockAuthUser = {
    id: testUserId,
    email: "owner@acme.io",
    name: "Acme Owner",
    githubUsername: "acme-owner",
    avatarUrl: "https://github.com/acme-owner.png",
    githubId: "12345678",
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockAuthSession = {
    id: "sess_e2e_123",
    userId: testUserId,
    token: "valid_e2e_token",
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
    ipAddress: "127.0.0.1",
    userAgent: "DevOrbit-E2E-Tester/1.0",
  };

  let getSessionSpy: ReturnType<typeof spyOn>;
  let selectSpy: ReturnType<typeof spyOn>;
  let insertSpy: ReturnType<typeof spyOn>;
  let updateSpy: ReturnType<typeof spyOn>;
  let transaction: ReturnType<typeof mockUnclaimedInstallationTransaction>;
  let stateStore: ReturnType<typeof mockGitHubStateStore>;
  let authoritySpy: ReturnType<typeof spyOn<typeof authority, "canManageGitHubInstallation">>;
  let octokitSpy: ReturnType<typeof spyOn>;
  let reindexSpy: ReturnType<typeof spyOn>;
  let triageSpy: ReturnType<typeof spyOn>;
  let disconnectCleanupSpy: ReturnType<typeof spyOn>;
  let repoCleanupSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    stateStore = mockGitHubStateStore();
    process.env.GITHUB_APP_WEBHOOK_SECRET = testSecret;

    // Reset simulated DB state
    orgState = {
      id: testOrgId,
      name: "Acme Platform Engineering",
      slug: "acme-platform",
      githubInstallationId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    repoState = [];
    issuesState = [];

    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    selectSpy = spyOn(db, "select").mockImplementation(((fieldsObj: any) => ({
      from: (tableObj: any) => ({
        where: (_condition: any) => {
          const getRows = () => {
            // 1. Role query in RBAC check (getUserOrgRole / withRole)
            if ((fieldsObj && "role" in fieldsObj) || tableObj === orgMemberships) {
              return [{ orgId: testOrgId, role: "owner" }];
            }
            // 2. Issue lookup query
            if (
              (fieldsObj &&
                ("githubIssueId" in fieldsObj || "authorGithubUsername" in fieldsObj)) ||
              tableObj === issues
            ) {
              return issuesState;
            }
            // 3. Repo lookup query
            if (
              (fieldsObj &&
                ("githubRepoId" in fieldsObj ||
                  "defaultBranch" in fieldsObj ||
                  "fullName" in fieldsObj ||
                  "isActive" in fieldsObj)) ||
              tableObj === repos
            ) {
              return repoState.filter((r) => r.isActive);
            }
            // 4. Default: Org lookup
            return [orgState];
          };

          return {
            limit: () => Promise.resolve(getRows()),
            orderBy: () => Promise.resolve(repoState.filter((r) => r.isActive)),
            then: (onfulfilled: any, onrejected: any) =>
              Promise.resolve(getRows()).then(onfulfilled, onrejected),
          };
        },
      }),
    })) as any);

    updateSpy = spyOn(db, "update").mockImplementation(((tableObj: any) => ({
      set: (updateSet: Record<string, unknown>) => ({
        where: () => {
          if (tableObj === orgs || "githubInstallationId" in updateSet) {
            orgState = {
              ...orgState,
              githubInstallationId: updateSet.githubInstallationId as string | null,
              updatedAt: new Date(),
            };
            const rows = [orgState];
            return Object.assign(Promise.resolve(rows), { returning: async () => rows });
          }

          if (tableObj === repos || "isActive" in updateSet) {
            const deactivated: typeof repoState = [];
            repoState = repoState.map((r) => {
              const updated = {
                ...r,
                isActive: Boolean(updateSet.isActive),
                updatedAt: new Date(),
              };
              deactivated.push(updated);
              return updated;
            });
            return {
              returning: () => Promise.resolve(deactivated),
            };
          }

          return {
            returning: () => Promise.resolve([orgState]),
          };
        },
      }),
    })) as any);
    transaction = mockUnclaimedInstallationTransaction();

    insertSpy = spyOn(db, "insert").mockImplementation(((tableObj: any) => ({
      values: (val: Record<string, unknown>) => ({
        onConflictDoUpdate: ({ set: updateSet }: { set: Record<string, unknown> }) => ({
          returning: () => {
            if (tableObj === issues || val.githubIssueNumber !== undefined) {
              const existingIdx = issuesState.findIndex(
                (i) => i.githubIssueNumber === val.githubIssueNumber
              );
              if (existingIdx >= 0) {
                issuesState[existingIdx] = {
                  ...issuesState[existingIdx],
                  ...updateSet,
                  updatedAt: new Date(),
                } as any;
                return Promise.resolve([issuesState[existingIdx]]);
              }
              const newIssue = {
                id: `issue-${val.githubIssueNumber}`,
                repoId: val.repoId as string,
                githubIssueId: val.githubIssueId as string,
                githubIssueNumber: val.githubIssueNumber as number,
                title: val.title as string,
                body: val.body as string,
                state: val.state as string,
                authorGithubUsername: val.authorGithubUsername as string,
                labels: (val.labels as string[]) || [],
                aiTriage: null,
                createdAt: new Date(),
                updatedAt: new Date(),
              };
              issuesState.push(newIssue);
              return Promise.resolve([newIssue]);
            }

            // orgUsage insert
            if (tableObj === orgUsage || val.activeRepos !== undefined) {
              return Promise.resolve([{ activeRepos: 1 }]);
            }

            // Repos insert
            const existingRepoIdx = repoState.findIndex((r) => r.githubRepoId === val.githubRepoId);
            if (existingRepoIdx >= 0) {
              repoState[existingRepoIdx] = {
                ...repoState[existingRepoIdx],
                ...updateSet,
                isActive: true,
                updatedAt: new Date(),
              } as any;
              return Promise.resolve([repoState[existingRepoIdx]]);
            }

            const newRepo = {
              id: testRepoId,
              orgId: val.orgId as string,
              githubRepoId: val.githubRepoId as string,
              fullName: val.fullName as string,
              defaultBranch: (val.defaultBranch as string) || "main",
              isActive: true,
              aiIssueTriageEnabled: true,
              aiPrReviewEnabled: true,
              ingestionStatus: "pending" as const,
              createdAt: new Date(),
              updatedAt: new Date(),
            };
            repoState.push(newRepo);
            return Promise.resolve([newRepo]);
          },
        }),
      }),
    })) as any);

    authoritySpy = spyOn(authority, "canManageGitHubInstallation").mockResolvedValue(true);
    octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockReturnValue({
      paginate: async () => [
        {
          id: Number(testGithubRepoId),
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
      ],
      rest: {
        apps: {
          listReposAccessibleToInstallation: () => {},
        },
      },
    } as any);

    reindexSpy = spyOn(pushModule, "enqueueReindexJob").mockResolvedValue();
    triageSpy = spyOn(issuesModule, "enqueueAITriageJob").mockResolvedValue();
    disconnectCleanupSpy = spyOn(
      installationModule,
      "enqueueDisconnectCleanupJob"
    ).mockResolvedValue();
    repoCleanupSpy = spyOn(installationModule, "enqueueRepoCleanupJob").mockResolvedValue();
  });

  afterEach(() => {
    stateStore.mockRestore();
    transaction.mockRestore();
    process.env.GITHUB_APP_WEBHOOK_SECRET = originalSecret;
    getSessionSpy.mockRestore();
    selectSpy.mockRestore();
    insertSpy.mockRestore();
    updateSpy.mockRestore();
    octokitSpy.mockRestore();
    authoritySpy.mockRestore();
    reindexSpy.mockRestore();
    triageSpy.mockRestore();
    disconnectCleanupSpy.mockRestore();
    repoCleanupSpy.mockRestore();
  });

  it("Full End-to-End Lifecycle: Install -> Connect -> Activate -> Push -> Issue (with Idempotency) -> Teardown -> Deactivate", async () => {
    // =========================================================================
    // STEP 1 & 2: Complete GitHub App installation as the owner using signed state
    // =========================================================================
    const state = await stateStore.state(testUserId, testOrgId);
    const callbackReq = new NextRequest(
      `http://localhost:3000/api/github/callback?installation_id=${testInstallationId}&state=${state}`
    );
    const callbackRes = await githubCallbackGet(callbackReq);

    expect(callbackRes.status).toBe(307);
    const redirectUrl = callbackRes.headers.get("location");
    expect(redirectUrl).toContain(`/dashboard/${orgState.slug}/repos/connect`);
    expect(orgState.githubInstallationId).toBe(testInstallationId);

    // =========================================================================
    // STEP 3: List accessible available repositories & activate one
    // =========================================================================
    const availableReq = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/repos/available`
    );
    const availableRes = await getAvailableRepos(availableReq, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(availableRes.status).toBe(200);
    const availableList = await availableRes.json();
    expect(availableList.length).toBe(1);
    expect(availableList[0].full_name).toBe("acme-corp/project-brain");

    // Activate the repository
    const activateReq = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        github_repo_id: testGithubRepoId,
        full_name: "acme-corp/project-brain",
        default_branch: "main",
      }),
    });

    const activateRes = await activateRepoPost(activateReq, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(activateRes.status).toBe(201);
    const activatedData = await activateRes.json();
    expect(activatedData.githubRepoId).toBe(testGithubRepoId);
    expect(activatedData.isActive).toBe(true);
    expect(activatedData.ingestionStatus).toBe("pending");
    expect(repoState.length).toBe(1);

    // =========================================================================
    // STEP 4: Confirm active repository lists in GET /api/orgs/:orgId/repos
    // =========================================================================
    const listActiveReq = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`);
    const listActiveRes = await listActiveReposGet(listActiveReq, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(listActiveRes.status).toBe(200);
    const activeList = await listActiveRes.json();
    expect(activeList.length).toBe(1);
    expect(activeList[0].githubRepoId).toBe(testGithubRepoId);

    // =========================================================================
    // STEP 5: Deliver a signed 'push' webhook -> confirm re-indexing job is enqueued
    // =========================================================================
    const pushPayload = {
      ref: "refs/heads/main",
      after: "77aa88bb99cc00dd",
      repository: {
        id: Number(testGithubRepoId),
        name: "project-brain",
        full_name: "acme-corp/project-brain",
        default_branch: "main",
      },
      commits: [
        {
          id: "77aa88bb99cc00dd",
          added: ["src/auth/gate.ts"],
          modified: ["src/index.ts"],
          removed: [],
        },
      ],
    };

    const rawPushBody = JSON.stringify(pushPayload);
    const pushSig = createValidSignature(rawPushBody, testSecret);

    const pushReq = new NextRequest("http://localhost:3000/api/github/webhooks", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": pushSig,
        "x-github-event": "push",
        "x-github-delivery": "deliv-push-e2e",
      },
      body: rawPushBody,
    });

    const pushWebhookRes = await webhookPostHandler(pushReq);
    expect(pushWebhookRes.status).toBe(200);

    // Allow async after() background handler to complete
    await new Promise((r) => setTimeout(r, 20));

    expect(reindexSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        repoId: testRepoId,
        commitSha: "77aa88bb99cc00dd",
        addedFiles: ["src/auth/gate.ts"],
        modifiedFiles: ["src/index.ts"],
        removedFiles: [],
      })
    );

    // =========================================================================
    // STEP 6: Deliver a signed 'issues.opened' webhook -> issue upserted & triage enqueued
    //         Then redeliver identical payload -> confirm IDEMPOTENCY (no duplicate triage)
    // =========================================================================
    const issueOpenedPayload = {
      action: "opened",
      repository: {
        id: Number(testGithubRepoId),
        name: "project-brain",
        full_name: "acme-corp/project-brain",
        default_branch: "main",
      },
      issue: {
        id: 991122,
        number: 101,
        title: "E2E Test Bug Report",
        body: "Security vulnerability in sandbox",
        state: "open",
        user: { login: "developer-aizen" },
        labels: [{ name: "security" }, { name: "bug" }],
      },
    };

    const rawIssueBody = JSON.stringify(issueOpenedPayload);
    const issueSig = createValidSignature(rawIssueBody, testSecret);

    const issueReq1 = new NextRequest("http://localhost:3000/api/github/webhooks", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": issueSig,
        "x-github-event": "issues",
        "x-github-delivery": "deliv-issue-1",
      },
      body: rawIssueBody,
    });

    const issueWebhookRes1 = await webhookPostHandler(issueReq1);
    expect(issueWebhookRes1.status).toBe(200);

    // Allow async after() background handler to complete
    await new Promise((r) => setTimeout(r, 20));

    // Confirm issue was inserted into database and triage job enqueued once
    expect(issuesState.length).toBe(1);
    expect(issuesState[0].title).toBe("E2E Test Bug Report");
    expect(triageSpy).toHaveBeenCalledTimes(1);

    // 2nd delivery (Redelivery simulation) -> Must update safely but NOT enqueue duplicate triage
    const issueReq2 = new NextRequest("http://localhost:3000/api/github/webhooks", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": issueSig,
        "x-github-event": "issues",
        "x-github-delivery": "deliv-issue-1-redelivery",
      },
      body: rawIssueBody,
    });

    const issueWebhookRes2 = await webhookPostHandler(issueReq2);
    expect(issueWebhookRes2.status).toBe(200);

    // Process second redelivery and confirm idempotency
    const issueResult2 = await issuesModule.handleIssuesEvent(issueOpenedPayload as any);
    expect(issueResult2.status).toBe("processed");
    expect(issueResult2.triageEnqueued).toBe(false); // IDEMPOTENCY CONFIRMED!
    expect(triageSpy).toHaveBeenCalledTimes(1); // Triage remains called only once!

    // =========================================================================
    // STEP 7: Manual repository deactivation via UI -> confirms Task 146 cleanup job enqueued
    // =========================================================================
    const deleteRepoReq = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}`,
      { method: "DELETE" }
    );

    const deleteRepoRes = await deactivateRepoDelete(deleteRepoReq, {
      params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
    });

    expect(deleteRepoRes.status).toBe(200);
    const deleteData = await deleteRepoRes.json();
    expect(deleteData.success).toBe(true);
    expect(deleteData.repo.isActive).toBe(false);
    expect(repoCleanupSpy).toHaveBeenCalledWith(testRepoId);

    // =========================================================================
    // STEP 8: Deliver signed 'installation.deleted' webhook -> all repos deactivated & cleanup queued
    // =========================================================================
    // Re-activate a repo first to test cascade deactivation
    repoState[0].isActive = true;

    const uninstallPayload = {
      action: "deleted",
      installation: {
        id: Number(testInstallationId),
        account: { login: "acme-corp" },
      },
    };

    const rawUninstallBody = JSON.stringify(uninstallPayload);
    const uninstallSig = createValidSignature(rawUninstallBody, testSecret);

    const uninstallReq = new NextRequest("http://localhost:3000/api/github/webhooks", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": uninstallSig,
        "x-github-event": "installation",
        "x-github-delivery": "deliv-uninstall-e2e",
      },
      body: rawUninstallBody,
    });

    const uninstallWebhookRes = await webhookPostHandler(uninstallReq);
    expect(uninstallWebhookRes.status).toBe(200);

    // Allow async after() background handler to complete
    await new Promise((r) => setTimeout(r, 20));

    expect(orgState.githubInstallationId).toBeNull();
    expect(repoState.every((r) => r.isActive === false)).toBe(true);
    expect(disconnectCleanupSpy).toHaveBeenCalledWith(testOrgId);
  }, 30000);
});
