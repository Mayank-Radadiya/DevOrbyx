import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { NextRequest } from "next/server";
import { generateMagicLinkToken, resetMagicLinkStoreForTesting } from "@/lib/auth/magic-links";
import { ApprovalClient } from "@/app/approve/[token]/approval-client";
import { RejectionClient } from "@/app/reject/[token]/rejection-client";
import { db } from "@/db";
import * as rbac from "@/lib/rbac";

const RUN_ID = "44444444-4444-4444-4444-444444444444";
const ORG_ID = "55555555-5555-5555-5555-555555555555";
const USER_ID = "66666666-6666-6666-6666-666666666666";
const REPO_ID = "77777777-7777-7777-7777-777777777777";

const temporalSignals: { runId: string; signal: string; args: unknown[] }[] = [];
mock.module("@/lib/temporal", () => ({
  signalRunWorkflow: async (runId: string, signal: string, ...args: unknown[]) => {
    temporalSignals.push({ runId, signal, args });
  },
}));

mock.module("@/lib/audit-logger", () => ({
  logAuditAction: async () => ({ id: "audit_123" }),
}));

// Dynamic import after mocking
const { approveRunAction } = await import("../src/app/approve/[token]/actions");
const { rejectRunAction } = await import("../src/app/reject/[token]/actions");
const { POST: internalEmailPost } = await import("../src/app/api/internal/email/approval/route");

describe("Task 178: Instant-Submit Approval & Rejection Flows", () => {
  const originalSecret = process.env.MAGIC_LINK_SECRET;
  const originalInternalSecret = process.env.INTERNAL_API_SECRET;

  beforeEach(() => {
    process.env.MAGIC_LINK_SECRET = crypto.randomUUID();
    spyOn(rbac, "getUserOrgRole").mockResolvedValue("maintainer");
    resetMagicLinkStoreForTesting();
    temporalSignals.length = 0;
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.MAGIC_LINK_SECRET;
    else process.env.MAGIC_LINK_SECRET = originalSecret;
    if (originalInternalSecret === undefined) delete process.env.INTERNAL_API_SECRET;
    else process.env.INTERNAL_API_SECRET = originalInternalSecret;
    spyOn(rbac, "getUserOrgRole").mockRestore();
  });

  it("The Instant Action State Test: mounts ApprovalClient and asserts pending/loading state is rendered", async () => {
    const token = await generateMagicLinkToken({
      runId: RUN_ID,
      orgId: ORG_ID,
      userId: USER_ID,
      action: "approve",
    });

    const mockActionHandler = async (_token: string) => {
      return { status: "success" as const, runId: RUN_ID, runTitle: "Fix billing" };
    };

    // Initial render in idle/pending state
    const html = renderToString(
      React.createElement(ApprovalClient, {
        token,
        initialRunDetails: { id: RUN_ID, title: "Fix billing memory leak" },
        actionHandler: mockActionHandler,
      })
    );

    // Assert that loading/pending state triggers on mount
    expect(html).toContain("Approving AI Run");
    expect(html).toContain("Validating cryptographic token");
    expect(html).toContain("Fix billing memory leak");
  });

  it("renders success state when approval action completes", () => {
    const html = renderToString(
      React.createElement(ApprovalClient, {
        token: "mock-token",
        initialState: {
          status: "success",
          runId: RUN_ID,
          runTitle: "Optimize database query",
          repoName: "acme/backend",
          message: "Run has been approved successfully.",
        },
      })
    );

    expect(html).toContain("Run Approved!");
    expect(html).toContain("Optimize database query");
    expect(html).toContain("acme/backend");
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain("Go to Dashboard");
    expect(html).not.toContain(`/runs/${RUN_ID}`);
  });

  const reviewHref = `/dashboard/acme/repos/${REPO_ID}/runs/${RUN_ID}`;
  it.each([
    { label: "Go to Dashboard", runHref: undefined, expectedHref: "/dashboard" },
    { label: "View Current Status", runHref: reviewHref, expectedHref: reviewHref },
  ])(
    "renders $label when the approval was already processed",
    ({ label, runHref, expectedHref }) => {
      const html = renderToString(
        React.createElement(ApprovalClient, {
          token: "mock-token",
          initialState: { status: "already_processed", runId: RUN_ID },
          runHref,
        })
      );

      expect(html).toContain("Already Processed");
      expect(html).toContain(label);
      expect(html).toContain(`href="${expectedHref}"`);
      expect(html).not.toContain('href="/runs/');
    }
  );

  it("renders expired or invalid state cleanly", () => {
    const html = renderToString(
      React.createElement(ApprovalClient, {
        token: "mock-token",
        initialState: {
          status: "expired",
          message: "Token is expired or has already been used.",
        },
      })
    );

    expect(html).toContain("Expired or Invalid Token");
    expect(html).toContain(
      "This single-use magic link is expired, invalid, or has already been consumed."
    );
    expect(html).toContain("Go to Dashboard");
  });

  it("approveRunAction validates token, signals Temporal, and updates run state", async () => {
    const token = await generateMagicLinkToken({
      runId: RUN_ID,
      orgId: ORG_ID,
      userId: USER_ID,
      action: "approve",
    });

    // Mock db query
    const dbMock = db as any;
    const origSelect = dbMock.select;
    const origUpdate = dbMock.update;

    dbMock.select = () => ({
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            limit: async () => [
              {
                id: RUN_ID,
                status: "awaiting_approval",
                temporalWorkflowId: "wf-run-123",
                repoId: REPO_ID,
                title: "Fix billing issue",
                repoName: "acme/repo",
              },
            ],
          }),
        }),
      }),
    });

    let updatedStatus = "";
    dbMock.update = () => ({
      set: (values: any) => {
        updatedStatus = values.status;
        return {
          where: async () => ({}),
        };
      },
    });

    try {
      const res = await approveRunAction(token);
      expect(res.status).toBe("success");
      expect(res.runId).toBe(RUN_ID);
      expect(updatedStatus).toBe("approved");

      // Verify Temporal signal received
      expect(temporalSignals.length).toBe(1);
      expect(temporalSignals[0].runId).toBe("wf-run-123");
      expect(temporalSignals[0].signal).toBe("approve");
      expect(temporalSignals[0].args[0]).toBe(USER_ID);

      // Verify token cannot be re-used
      const secondRes = await approveRunAction(token);
      expect(secondRes.status).toBe("expired");
    } finally {
      dbMock.select = origSelect;
      dbMock.update = origUpdate;
    }
  });

  it("rejection flow renders confirmation screen and optional reason input before finalizing", () => {
    const html = renderToString(
      React.createElement(RejectionClient, {
        token: "mock-reject-token",
        initialRunDetails: {
          id: RUN_ID,
          title: "Refactor auth middleware",
          planSummary: "1. Delete legacy cookies\n2. Add JWT header",
        },
      })
    );

    // Asserts confirmation screen (NOT instant submit)
    expect(html).toContain("Reject AI Work Plan?");
    expect(html).toContain("Rejecting this plan halts autonomous execution");
    expect(html).toContain("Refactor auth middleware");
    expect(html).toContain("Confirm Rejection");
    expect(html).toContain("Rejection Reason / Steering Feedback");
  });

  it("rejectRunAction consumes token, signals Temporal with reason, and marks run rejected", async () => {
    const token = await generateMagicLinkToken({
      runId: RUN_ID,
      orgId: ORG_ID,
      userId: USER_ID,
      action: "reject",
    });

    const dbMock = db as any;
    const origSelect = dbMock.select;
    const origUpdate = dbMock.update;

    dbMock.select = () => ({
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            limit: async () => [
              {
                id: RUN_ID,
                status: "awaiting_approval",
                temporalWorkflowId: "wf-reject-456",
                repoId: REPO_ID,
                title: "Refactor auth middleware",
                repoName: "acme/repo",
              },
            ],
          }),
        }),
      }),
    });

    let updatedValues: any = null;
    dbMock.update = () => ({
      set: (values: any) => {
        updatedValues = values;
        return {
          where: async () => ({}),
        };
      },
    });

    try {
      const res = await rejectRunAction(token, "Too risky for Friday deploy");
      expect(res.status).toBe("success");
      expect(updatedValues.status).toBe("rejected");
      expect(updatedValues.rejectionReason).toBe("Too risky for Friday deploy");

      // Verify Temporal signal received
      expect(temporalSignals.length).toBe(1);
      expect(temporalSignals[0].runId).toBe("wf-reject-456");
      expect(temporalSignals[0].signal).toBe("reject");
      expect(temporalSignals[0].args[0]).toBe(USER_ID);
      expect(temporalSignals[0].args[1]).toBe("Too risky for Friday deploy");
    } finally {
      dbMock.select = origSelect;
      dbMock.update = origUpdate;
    }
  });

  it("POST /api/internal/email/approval rejects unauthenticated calls", async () => {
    const req = new NextRequest("http://localhost:3000/api/internal/email/approval", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ orgId: ORG_ID, runId: RUN_ID }),
    });

    const res = await internalEmailPost(req);
    expect(res.status).toBe(401);
  });

  it("POST /api/internal/email/approval gracefully skips when no maintainers have emails", async () => {
    process.env.INTERNAL_API_SECRET = "test-internal-secret-123";

    const { runs } = await import("@/db");
    const origSelect = db.select;

    db.select = (() => ({
      from: (table: unknown) => ({
        innerJoin: () => ({
          where: () =>
            table === runs ? { limit: async () => [{ id: RUN_ID }] } : Promise.resolve([]),
        }),
      }),
    })) as unknown as typeof db.select;

    try {
      const req = new NextRequest("http://localhost:3000/api/internal/email/approval", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-internal-secret": "test-internal-secret-123",
        },
        body: JSON.stringify({
          orgId: ORG_ID,
          runId: RUN_ID,
          title: "Optimize queries",
          planSummary: "Summary",
          estimatedCost: 0.05,
        }),
      });

      const res = await internalEmailPost(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.status).toBe("skipped");
      expect(data.reason).toBe("no_maintainers_with_email");
    } finally {
      db.select = origSelect;
    }
  });
});
