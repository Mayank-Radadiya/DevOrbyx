import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { handleIssuesEvent, type GitHubIssuesPayload } from "../src/lib/webhooks/issues";
import { db } from "../src/db";
import * as temporalModule from "../src/lib/temporal";

const spies: any[] = [];
const trackedSpyOn: typeof spyOn = ((obj: any, key: string) => {
  const mock = spyOn(obj, key);
  spies.push(mock);
  return mock;
}) as typeof spyOn;

describe("Task 180: Webhook AI Triage Deferral & Unlabel Triage Trigger", () => {
  const mockRepoId = "11111111-1111-1111-1111-111111111111";
  const mockOrgId = "22222222-2222-2222-2222-222222222222";
  const mockGithubRepoId = "987654321";

  const activeRepo = {
    id: mockRepoId,
    orgId: mockOrgId,
    githubRepoId: mockGithubRepoId,
    fullName: "acme-corp/project-brain",
    defaultBranch: "main",
    isActive: true,
    aiIssueTriageEnabled: true,
    aiPrReviewEnabled: true,
  };

  let dbSelectCalls: any[] = [];
  let dbInsertCalls: any[] = [];
  let triageCalls: any[] = [];
  const existingIssuesInDb: Map<string, any> = new Map();

  beforeEach(() => {
    dbSelectCalls = [];
    dbInsertCalls = [];
    triageCalls = [];
    existingIssuesInDb.clear();

    // Mock startIssueTriageWorkflow
    trackedSpyOn(temporalModule, "startIssueTriageWorkflow").mockImplementation(
      async (params: any) => {
        triageCalls.push(params);
        return {
          workflowId: `issue-triage-${params.repoId}-${params.issueNumber}`,
          result: async () => ({ status: "completed" }),
        } as any;
      }
    );

    // Mock db.select
    trackedSpyOn(db, "select").mockImplementation((() => ({
      from: (_table: any) => ({
        where: () => {
          // By default, repo lookup returns activeRepo
          // Pre-upsert check checks existingIssuesInDb
          return {
            limit: () => {
              dbSelectCalls.push({});
              // If looking up repo
              if (dbSelectCalls.length % 2 === 1) {
                return Promise.resolve([activeRepo]);
              }
              // Checking existing issue
              return Promise.resolve([]);
            },
          };
        },
      }),
    })) as any);

    // Mock db.insert
    trackedSpyOn(db, "insert").mockImplementation((() => ({
      values: (val: any) => {
        dbInsertCalls.push(val);
        const row = {
          id: "issue-uuid-1234",
          ...val,
        };
        return {
          onConflictDoUpdate: () => ({
            returning: () => Promise.resolve([row]),
          }),
        };
      },
    })) as any);
  });

  afterEach(() => {
    for (const mock of spies) mock.mockRestore();
    spies.length = 0;
  });

  it("Draft Intake Issue: suppresses automatic AI triage when devorbit-intake label is present on opened event", async () => {
    const draftPayload: GitHubIssuesPayload = {
      action: "opened",
      issue: {
        id: 1001,
        number: 88,
        title: "Draft issue from intake report",
        body: "Extracted issue description from email",
        state: "open",
        labels: [{ name: "devorbit-intake" }],
        user: { login: "devorbit-bot" },
      },
      repository: {
        id: Number(mockGithubRepoId),
        name: "project-brain",
        full_name: "acme-corp/project-brain",
      },
      installation: {
        id: 12345,
      },
    };

    const result = await handleIssuesEvent(draftPayload);

    expect(result.status).toBe("processed");
    expect(result.triageEnqueued).toBe(false);
    expect(triageCalls.length).toBe(0);

    // Issue was still synced to DB
    expect(dbInsertCalls.length).toBe(1);
    expect(dbInsertCalls[0].labels).toContain("devorbit-intake");
  });

  it("Standard Issue: triggers AI triage normally on opened event when devorbit-intake label is absent", async () => {
    const standardPayload: GitHubIssuesPayload = {
      action: "opened",
      issue: {
        id: 1002,
        number: 89,
        title: "Regular human-reported bug",
        body: "Steps to reproduce...",
        state: "open",
        labels: [{ name: "bug" }],
        user: { login: "alice-dev" },
      },
      repository: {
        id: Number(mockGithubRepoId),
        name: "project-brain",
        full_name: "acme-corp/project-brain",
      },
      installation: {
        id: 12345,
      },
    };

    const result = await handleIssuesEvent(standardPayload);

    expect(result.status).toBe("processed");
    expect(result.triageEnqueued).toBe(true);
    expect(triageCalls.length).toBe(1);
    expect(triageCalls[0].issueNumber).toBe(89);
  });

  it("Unlabeling Confirmation: triggers AI issue triage when devorbit-intake label is removed", async () => {
    const unlabelPayload: GitHubIssuesPayload = {
      action: "unlabeled",
      label: { name: "devorbit-intake" },
      issue: {
        id: 1001,
        number: 88,
        title: "Confirmed draft issue",
        body: "Extracted issue description reviewed by human",
        state: "open",
        labels: [{ name: "bug" }], // devorbit-intake has been removed
        user: { login: "devorbit-bot" },
      },
      repository: {
        id: Number(mockGithubRepoId),
        name: "project-brain",
        full_name: "acme-corp/project-brain",
      },
      installation: {
        id: 12345,
      },
    };

    const result = await handleIssuesEvent(unlabelPayload);

    expect(result.status).toBe("processed");
    expect(result.triageEnqueued).toBe(true);
    expect(triageCalls.length).toBe(1);
    expect(triageCalls[0].issueNumber).toBe(88);
    expect(triageCalls[0].labels).not.toContain("devorbit-intake");
  });
});
