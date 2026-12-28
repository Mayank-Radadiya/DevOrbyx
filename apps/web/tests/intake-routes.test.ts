import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { POST as handleDraftRoute } from "../src/app/api/intake/[id]/draft/route";
import { POST as handleConfirmRoute } from "../src/app/api/intake/[id]/confirm/route";
import { POST as handleInternalDraftRoute } from "../src/app/api/internal/intake/draft/route";
import { POST as handleInternalConfirmRoute } from "../src/app/api/internal/intake/confirm/route";
import * as draftIssueModule from "../src/lib/intake/draft-issue";
import { readDb } from "../src/db";
import * as authUtils from "../src/lib/auth-utils";
import { getTableName } from "drizzle-orm";

const spies: any[] = [];
const trackedSpyOn: typeof spyOn = ((obj: any, key: string) => {
  const mock = spyOn(obj, key);
  spies.push(mock);
  return mock;
}) as typeof spyOn;

describe("Task 180: Intake Draft and Confirm API Routes", () => {
  const mockRecordId = "11111111-1111-1111-1111-111111111111";
  const mockOrgId = "22222222-2222-2222-2222-222222222222";
  const mockUserId = "33333333-3333-3333-3333-333333333333";
  const mockRepoId = "44444444-4444-4444-4444-444444444444";
  const validSecret = "devorbyx_dev_internal_api_secret_32chars_long!!";

  const sampleRecord = {
    id: mockRecordId,
    orgId: mockOrgId,
    userId: mockUserId,
    status: "pending",
  };

  let membershipRole: "viewer" | "contributor" | undefined;
  let createDraftCalls: any[] = [];
  let confirmDraftCalls: any[] = [];

  beforeEach(() => {
    membershipRole = undefined;
    createDraftCalls = [];
    confirmDraftCalls = [];
    process.env.INTERNAL_API_SECRET = validSecret;

    // Mock createDraftIssueFromIntake
    trackedSpyOn(draftIssueModule, "createDraftIssueFromIntake").mockImplementation(
      async (params: any) => {
        createDraftCalls.push(params);
        return {
          success: true,
          intakeRecordId: params.intakeRecordId,
          repoId: mockRepoId,
          repoFullName: "acme/api",
          githubIssueNumber: 101,
          githubIssueId: 9999,
          issueUrl: "https://github.com/acme/api/issues/101",
          notificationId: "notif-123",
        };
      }
    );

    // Mock confirmDraftIssue
    trackedSpyOn(draftIssueModule, "confirmDraftIssue").mockImplementation(async (params: any) => {
      confirmDraftCalls.push(params);
      return {
        success: true,
        intakeRecordId: params.intakeRecordId,
        repoId: mockRepoId,
        repoFullName: "acme/api",
        issueNumber: 101,
        triageEnqueued: true,
        workflowId: "issue-triage-workflow-101",
      };
    });

    // Mock readDb.select
    trackedSpyOn(readDb, "select").mockImplementation((() => ({
      from: (table: any) => {
        let tableName = "";
        try {
          tableName = getTableName(table);
        } catch {
          tableName = "";
        }

        const chain = {
          innerJoin: () => chain,
          where: () => {
            const rows =
              tableName === "intake_records"
                ? [sampleRecord]
                : tableName === "org_memberships" && membershipRole
                  ? [{ role: membershipRole }]
                  : [];
            const p = Promise.resolve(rows);
            return Object.assign(p, {
              limit: () => Promise.resolve(rows.slice(0, 1)),
            });
          },
        };
        return chain;
      },
    })) as any);
  });

  afterEach(() => {
    for (const mock of spies) mock.mockRestore();
    spies.length = 0;
  });

  it.each([
    ["draft", handleDraftRoute],
    ["confirm", handleConfirmRoute],
  ] as const)(
    "%s refuses a signed-in user outside the intake organization",
    async (action, handler) => {
      trackedSpyOn(authUtils, "getServerSession").mockResolvedValue({
        user: { id: mockRepoId },
        session: {},
      } as authUtils.AuthSessionData);
      const request = new NextRequest(
        `http://localhost:3000/api/intake/${mockRecordId}/${action}`,
        {
          method: "POST",
        }
      );

      expect((await handler(request, { params: { id: mockRecordId } })).status).toBe(404);
      expect(createDraftCalls).toHaveLength(0);
      expect(confirmDraftCalls).toHaveLength(0);
    }
  );

  it.each([
    ["draft", handleDraftRoute],
    ["confirm", handleConfirmRoute],
  ] as const)(
    "%s requires current write access even for the originating user",
    async (action, handler) => {
      trackedSpyOn(authUtils, "getServerSession").mockResolvedValue({
        user: { id: mockUserId },
        session: {},
      } as authUtils.AuthSessionData);
      const request = new NextRequest(
        `http://localhost:3000/api/intake/${mockRecordId}/${action}`,
        {
          method: "POST",
        }
      );

      expect((await handler(request, { params: { id: mockRecordId } })).status).toBe(404);
      expect(createDraftCalls).toHaveLength(0);
      expect(confirmDraftCalls).toHaveLength(0);
    }
  );

  it.each([
    ["draft", handleDraftRoute, 201],
    ["confirm", handleConfirmRoute, 200],
  ] as const)(
    "%s lets contributors write and refuses viewers",
    async (action, handler, success) => {
      trackedSpyOn(authUtils, "getServerSession").mockResolvedValue({
        user: { id: mockUserId },
        session: {},
      } as authUtils.AuthSessionData);
      const request = () =>
        new NextRequest(`http://localhost:3000/api/intake/${mockRecordId}/${action}`, {
          method: "POST",
        });

      membershipRole = "viewer";
      expect((await handler(request(), { params: { id: mockRecordId } })).status).toBe(403);
      expect(createDraftCalls).toHaveLength(0);
      expect(confirmDraftCalls).toHaveLength(0);
      membershipRole = "contributor";
      expect((await handler(request(), { params: { id: mockRecordId } })).status).toBe(success);
    }
  );

  describe("POST /api/intake/[id]/draft", () => {
    it("creates draft issue when authenticated via internal secret", async () => {
      const req = new NextRequest(`http://localhost:3000/api/intake/${mockRecordId}/draft`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": validSecret,
        },
        body: JSON.stringify({ title: "Custom Title" }),
      });

      const res = await handleDraftRoute(req, { params: Promise.resolve({ id: mockRecordId }) });
      expect(res.status).toBe(201);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.githubIssueNumber).toBe(101);
      expect(createDraftCalls.length).toBe(1);
      expect(createDraftCalls[0].intakeRecordId).toBe(mockRecordId);
    });

    it("rejects request with missing authentication (401)", async () => {
      const req = new NextRequest(`http://localhost:3000/api/intake/${mockRecordId}/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      const res = await handleDraftRoute(req, { params: Promise.resolve({ id: mockRecordId }) });
      expect(res.status).toBe(401);
      expect(createDraftCalls.length).toBe(0);
    });

    it("rejects invalid UUID format (400)", async () => {
      const req = new NextRequest(`http://localhost:3000/api/intake/not-a-uuid/draft`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": validSecret,
        },
        body: JSON.stringify({}),
      });

      const res = await handleDraftRoute(req, { params: Promise.resolve({ id: "not-a-uuid" }) });
      expect(res.status).toBe(400);
      expect(createDraftCalls.length).toBe(0);
    });
  });

  describe("POST /api/intake/[id]/confirm", () => {
    it("confirms draft issue and triggers triage when authenticated", async () => {
      const req = new NextRequest(`http://localhost:3000/api/intake/${mockRecordId}/confirm`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": validSecret,
        },
      });

      const res = await handleConfirmRoute(req, { params: Promise.resolve({ id: mockRecordId }) });
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.triageEnqueued).toBe(true);
      expect(confirmDraftCalls.length).toBe(1);
      expect(confirmDraftCalls[0].intakeRecordId).toBe(mockRecordId);
    });

    it("rejects unauthenticated confirm requests (401)", async () => {
      const req = new NextRequest(`http://localhost:3000/api/intake/${mockRecordId}/confirm`, {
        method: "POST",
      });

      const res = await handleConfirmRoute(req, { params: Promise.resolve({ id: mockRecordId }) });
      expect(res.status).toBe(401);
      expect(confirmDraftCalls.length).toBe(0);
    });
  });

  describe("POST /api/internal/intake/draft", () => {
    it("creates draft issue for valid internal service request", async () => {
      const req = new NextRequest("http://localhost:3000/api/internal/intake/draft", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": validSecret,
        },
        body: JSON.stringify({
          intakeRecordId: mockRecordId,
          repoId: mockRepoId,
        }),
      });

      const res = await handleInternalDraftRoute(req);
      expect(res.status).toBe(201);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(createDraftCalls.length).toBe(1);
    });

    it("rejects unauthorized internal calls without matching secret (401)", async () => {
      const req = new NextRequest("http://localhost:3000/api/internal/intake/draft", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": "wrong-secret",
        },
        body: JSON.stringify({ intakeRecordId: mockRecordId }),
      });

      const res = await handleInternalDraftRoute(req);
      expect(res.status).toBe(401);
    });
  });

  describe("POST /api/internal/intake/confirm", () => {
    it("confirms draft issue for valid internal service request", async () => {
      const req = new NextRequest("http://localhost:3000/api/internal/intake/confirm", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": validSecret,
        },
        body: JSON.stringify({
          intakeRecordId: mockRecordId,
        }),
      });

      const res = await handleInternalConfirmRoute(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(confirmDraftCalls.length).toBe(1);
    });

    it("rejects missing internal secret (401)", async () => {
      const req = new NextRequest("http://localhost:3000/api/internal/intake/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intakeRecordId: mockRecordId }),
      });

      const res = await handleInternalConfirmRoute(req);
      expect(res.status).toBe(401);
    });
  });
});
