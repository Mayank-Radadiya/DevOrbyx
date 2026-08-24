import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { auth } from "../src/lib/auth";
import * as temporalModule from "../src/lib/temporal";
import { POST as exportData } from "../src/app/api/user/privacy/export/route";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-0000-0000-0000-000000000001";

const mockAuthUser = {
  id: testUserId,
  email: "export-user@devorbit.com",
  name: "exportuser",
  avatarUrl: "https://github.com/exportuser.png",
  githubId: "12349988",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_export_test_123",
  userId: testUserId,
  token: "valid_export_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Export-Tester/1.0",
};

describe("POST /api/user/privacy/export (GDPR Data Export Trigger)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
  });

  it("returns 401 Unauthorized when user is unauthenticated", async () => {
    getSessionSpy.mockResolvedValueOnce(null);

    const req = new NextRequest("http://localhost:3000/api/user/privacy/export", {
      method: "POST",
    });
    const res = await exportData(req, {});

    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toContain("Unauthorized");
  });

  it("triggers DataExportWorkflow and returns 202 Accepted with workflowId", async () => {
    let capturedOptions: any = null;
    const startWorkflowSpy = spyOn(temporalModule, "startDataExportWorkflow").mockImplementation(
      async (options) => {
        capturedOptions = options;
        return {
          workflowId: `data-export-${options.userId}-mock123`,
          result: async () => ({ status: "completed" }),
        } as any;
      }
    );

    try {
      const req = new NextRequest("http://localhost:3000/api/user/privacy/export", {
        method: "POST",
      });
      const res = await exportData(req, {});

      expect(res.status).toBe(202);
      const data = await res.json();
      expect(data.status).toBe("processing");
      expect(data.workflowId).toBe(`data-export-${testUserId}-mock123`);
      expect(data.message).toContain("processing");

      expect(capturedOptions).not.toBeNull();
      expect(capturedOptions.userId).toBe(testUserId);
      expect(capturedOptions.email).toBe("export-user@devorbit.com");
    } finally {
      startWorkflowSpy.mockRestore();
    }
  });

  it("returns 500 when Temporal workflow initialization fails", async () => {
    const startWorkflowSpy = spyOn(temporalModule, "startDataExportWorkflow").mockRejectedValueOnce(
      new Error("Temporal server connection timeout")
    );

    try {
      const req = new NextRequest("http://localhost:3000/api/user/privacy/export", {
        method: "POST",
      });
      const res = await exportData(req, {});

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data.error).toContain("Failed to initiate data export workflow");
      expect(data.details).toContain("Temporal server connection timeout");
    } finally {
      startWorkflowSpy.mockRestore();
    }
  });
});
