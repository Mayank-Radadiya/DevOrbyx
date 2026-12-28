import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { db, readDb } from "../src/db";
import {
  createDraftIssueFromIntake,
  confirmDraftIssue,
  DEVORBIT_INTAKE_LABEL,
} from "../src/lib/intake/draft-issue";
import * as githubModule from "../src/lib/github";
import * as notificationsModule from "../src/lib/notifications";
import * as temporalModule from "../src/lib/temporal";

const spies: any[] = [];
const trackedSpyOn: typeof spyOn = ((obj: any, key: string) => {
  const mock = spyOn(obj, key);
  spies.push(mock);
  return mock;
}) as typeof spyOn;

describe("Task 180: Auto-Draft GitHub Issue from Extracted Context", () => {
  const mockOrgId = "11111111-1111-1111-1111-111111111111";
  const mockUserId = "22222222-2222-2222-2222-222222222222";
  const mockRepoId = "33333333-3333-3333-3333-333333333333";
  const mockRecordId = "44444444-4444-4444-4444-444444444444";
  const mockInstallationId = "987654";

  const samplePendingRecord = {
    id: mockRecordId,
    orgId: mockOrgId,
    userId: mockUserId,
    source: "email" as const,
    sourceMessageId: "msg_test_123",
    rawPayload: { subject: "API crash on auth" },
    extractedTitle: "Fix 500 error in auth callback",
    extractedDescription: "Reproduction: calling /auth/callback crashes with 500.",
    suggestedRepoId: mockRepoId,
    referencedFiles: ["src/auth.ts"],
    referencedErrors: ["TypeError: token is undefined"],
    status: "pending" as const,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const sampleRepo = {
    id: mockRepoId,
    orgId: mockOrgId,
    githubRepoId: "12345678",
    fullName: "acme-corp/api-service",
    defaultBranch: "main",
    isActive: true,
    aiIssueTriageEnabled: true,
    aiPrReviewEnabled: true,
  };

  const sampleOrg = {
    id: mockOrgId,
    name: "Acme Corp",
    slug: "acme-corp",
    githubInstallationId: mockInstallationId,
  };

  let mockCreatedIssue: any;
  let octokitCreateIssueCalls: any[] = [];
  let octokitRemoveLabelCalls: any[] = [];
  let createdNotifications: any[] = [];
  let triageWorkflowCalls: any[] = [];
  let updatedIntakeRecords: any[] = [];
  let upsertedIssues: any[] = [];

  let currentRecord: any;
  let currentRepo: any;
  let currentOrg: any;

  beforeEach(() => {
    currentRecord = { ...samplePendingRecord };
    currentRepo = { ...sampleRepo };
    currentOrg = { ...sampleOrg };

    mockCreatedIssue = {
      id: 55555,
      number: 42,
      title: currentRecord.extractedTitle,
      body: currentRecord.extractedDescription,
      html_url: `https://github.com/${currentRepo.fullName}/issues/42`,
      labels: [{ name: DEVORBIT_INTAKE_LABEL }],
      user: { login: "devorbit-bot" },
    };

    octokitCreateIssueCalls = [];
    octokitRemoveLabelCalls = [];
    createdNotifications = [];
    triageWorkflowCalls = [];
    updatedIntakeRecords = [];
    upsertedIssues = [];

    // Mock getInstallationOctokit
    const mockOctokit = {
      rest: {
        issues: {
          create: async (params: any) => {
            octokitCreateIssueCalls.push(params);
            return { data: mockCreatedIssue };
          },
          removeLabel: async (params: any) => {
            octokitRemoveLabelCalls.push(params);
            return { data: [] };
          },
        },
      },
    };
    trackedSpyOn(githubModule, "getInstallationOctokit").mockReturnValue(mockOctokit as any);

    // Mock createNotification
    trackedSpyOn(notificationsModule, "createNotification").mockImplementation(
      async (params: any) => {
        const notif = {
          id: `notif-${Date.now()}`,
          ...params,
          createdAt: new Date(),
        };
        createdNotifications.push(notif);
        return notif as any;
      }
    );

    // Mock startIssueTriageWorkflow
    trackedSpyOn(temporalModule, "startIssueTriageWorkflow").mockImplementation(
      async (params: any) => {
        triageWorkflowCalls.push(params);
        return {
          workflowId: `issue-triage-${params.repoId}-${params.issueNumber}`,
          result: async () => ({ status: "completed" }),
        } as any;
      }
    );

    // Mock readDb.select
    trackedSpyOn(readDb, "select").mockImplementation((() => ({
      from: (table: any) => {
        let tableName = "";
        try {
          tableName = getTableName(table);
        } catch {
          tableName = "";
        }

        return {
          where: (where: SQL) => {
            let rows: any[] = [];
            if (tableName === "intake_records") {
              rows = currentRecord ? [currentRecord] : [];
            } else if (tableName === "repos") {
              const { sql } = new PgDialect().sqlToQuery(where);
              const scoped = sql.includes('"repos"."org_id" =');
              rows =
                currentRepo && (!scoped || currentRepo.orgId === currentRecord?.orgId)
                  ? [currentRepo]
                  : [];
            } else if (tableName === "orgs") {
              rows = currentOrg ? [currentOrg] : [];
            } else if (tableName === "issues") {
              rows = upsertedIssues.length > 0 ? [upsertedIssues[upsertedIssues.length - 1]] : [];
            }
            const p = Promise.resolve(rows);
            return Object.assign(p, {
              limit: () => Promise.resolve(rows.slice(0, 1)),
            });
          },
        };
      },
    })) as any);

    // Mock db.insert
    trackedSpyOn(db, "insert").mockImplementation((() => ({
      values: (val: any) => {
        const row = {
          id: `issue-${Date.now()}`,
          ...val,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        upsertedIssues.push(row);
        return {
          onConflictDoUpdate: () => ({
            returning: () => Promise.resolve([row]),
          }),
          returning: () => Promise.resolve([row]),
        };
      },
    })) as any);

    // Mock db.update
    trackedSpyOn(db, "update").mockImplementation((() => ({
      set: (updates: any) => {
        return {
          where: () => {
            if (currentRecord) {
              currentRecord = { ...currentRecord, ...updates };
              updatedIntakeRecords.push(currentRecord);
            }
            return Promise.resolve([currentRecord]);
          },
        };
      },
    })) as any);
  });

  afterEach(() => {
    for (const mock of spies) mock.mockRestore();
    spies.length = 0;
  });

  it("requires the confirmation repository to belong to the intake organization", async () => {
    currentRepo.orgId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    await expect(
      confirmDraftIssue({
        intakeRecordId: mockRecordId,
        repoId: mockRepoId,
        githubIssueNumber: 42,
      })
    ).rejects.toThrow("does not belong");
    expect(octokitRemoveLabelCalls).toHaveLength(0);
    expect(triageWorkflowCalls).toHaveLength(0);
  });

  it("GitHub Issue Creation: creates draft GitHub issue via Octokit using extracted title and description", async () => {
    const result = await createDraftIssueFromIntake({
      intakeRecordId: mockRecordId,
    });

    expect(result.success).toBe(true);
    expect(result.githubIssueNumber).toBe(42);
    expect(result.issueUrl).toBe("https://github.com/acme-corp/api-service/issues/42");

    // Octokit call assertions
    expect(octokitCreateIssueCalls.length).toBe(1);
    const call = octokitCreateIssueCalls[0];
    expect(call.owner).toBe("acme-corp");
    expect(call.repo).toBe("api-service");
    expect(call.title).toBe("Fix 500 error in auth callback");
    expect(call.body).toBe("Reproduction: calling /auth/callback crashes with 500.");
  });

  it("Draft Labeling: tags the newly created issue with devorbit-intake label", async () => {
    await createDraftIssueFromIntake({
      intakeRecordId: mockRecordId,
    });

    expect(octokitCreateIssueCalls.length).toBe(1);
    const call = octokitCreateIssueCalls[0];
    expect(call.labels).toContain(DEVORBIT_INTAKE_LABEL);
    expect(call.labels).toEqual(["devorbit-intake"]);

    // Verify local issues table upsert has devorbit-intake label
    expect(upsertedIssues.length).toBe(1);
    expect(upsertedIssues[0].labels).toContain(DEVORBIT_INTAKE_LABEL);
  });

  it("User Notification: alerts originating user with direct link to review/edit the draft issue", async () => {
    const result = await createDraftIssueFromIntake({
      intakeRecordId: mockRecordId,
    });

    expect(createdNotifications.length).toBe(1);
    const notif = createdNotifications[0];
    expect(notif.userId).toBe(mockUserId);
    expect(notif.orgId).toBe(mockOrgId);
    expect(notif.actionUrl).toBe("https://github.com/acme-corp/api-service/issues/42");
    expect(notif.title).toContain("Draft issue ready for review");
    expect(notif.message).toContain("#42");
    expect(notif.message).toContain("acme-corp/api-service");

    expect(result.notificationId).toBeDefined();
  });

  it("Triage Deferral: does NOT trigger AI triage automatically on draft creation", async () => {
    await createDraftIssueFromIntake({
      intakeRecordId: mockRecordId,
    });

    // Explicitly out of scope: automatically proceeding to triage without human confirmation
    expect(triageWorkflowCalls.length).toBe(0);
  });

  it("Triage Handoff: once confirmed by user, triggers standard AI issue triage (Task 64)", async () => {
    // 1. Create draft issue first
    await createDraftIssueFromIntake({
      intakeRecordId: mockRecordId,
    });

    // 2. Confirm the draft issue
    const confirmResult = await confirmDraftIssue({
      intakeRecordId: mockRecordId,
      userId: mockUserId,
    });

    expect(confirmResult.success).toBe(true);
    expect(confirmResult.triageEnqueued).toBe(true);
    expect(confirmResult.issueNumber).toBe(42);
    expect(confirmResult.workflowId).toBe(`issue-triage-${mockRepoId}-42`);

    // Verify intake record status is transitioned to 'confirmed'
    expect(currentRecord.status).toBe("confirmed");

    // Verify Octokit removeLabel called to remove devorbit-intake label
    expect(octokitRemoveLabelCalls.length).toBe(1);
    expect(octokitRemoveLabelCalls[0].name).toBe(DEVORBIT_INTAKE_LABEL);

    // Verify Temporal IssueTriageWorkflow was started
    expect(triageWorkflowCalls.length).toBe(1);
    expect(triageWorkflowCalls[0].repoId).toBe(mockRepoId);
    expect(triageWorkflowCalls[0].issueNumber).toBe(42);
    expect(triageWorkflowCalls[0].title).toBe("Fix 500 error in auth callback");
  });

  it("Tenant Isolation: rejects draft creation if repo belongs to a different organization", async () => {
    currentRepo.orgId = "99999999-9999-9999-9999-999999999999"; // Different org

    expect(
      createDraftIssueFromIntake({
        intakeRecordId: mockRecordId,
      })
    ).rejects.toThrow("not found or does not belong to organization");
  });

  it("Status Guard: rejects drafting when intake record is not 'pending'", async () => {
    currentRecord.status = "confirmed";

    expect(
      createDraftIssueFromIntake({
        intakeRecordId: mockRecordId,
      })
    ).rejects.toThrow('Cannot draft issue for intake record with status "confirmed"');
  });

  it("Missing Installation Guard: rejects when organization has no GitHub App installation", async () => {
    currentOrg.githubInstallationId = null;

    expect(
      createDraftIssueFromIntake({
        intakeRecordId: mockRecordId,
      })
    ).rejects.toThrow("active GitHub App installation");
  });
});
