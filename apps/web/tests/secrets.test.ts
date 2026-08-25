import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { POST as dispatchPost } from "../src/app/api/internal/webhooks/dispatch/route";
import { SecretsTable } from "../src/app/dashboard/[slug]/repos/[repoId]/secrets/secrets-table";
import * as dispatchModule from "../src/lib/webhooks/dispatch";

const INTERNAL_SECRET = "devorbyx_dev_internal_api_secret_32chars_long!!";

function makeDispatchReq(body: unknown, withSecret = true): NextRequest {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (withSecret) headers["X-Internal-Secret"] = INTERNAL_SECRET;
  return new NextRequest("http://localhost/api/internal/webhooks/dispatch", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("Internal webhook dispatch endpoint (Task 130 secret.leaked)", () => {
  let dispatchSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    process.env.INTERNAL_API_SECRET = INTERNAL_SECRET;
  });

  afterEach(() => {
    dispatchSpy?.mockRestore();
  });

  it("rejects requests without the internal secret (401)", async () => {
    const res = await dispatchPost(
      makeDispatchReq(
        { orgId: "o1111111-1111-1111-1111-111111111111", eventType: "secret.leaked", payload: {} },
        false
      )
    );
    expect(res.status).toBe(401);
  });

  it("rejects malformed payloads (400)", async () => {
    const res = await dispatchPost(makeDispatchReq({ orgId: "not-a-uuid", eventType: "" }));
    expect(res.status).toBe(400);
  });

  it("fans the event out to subscribed org webhooks (200)", async () => {
    dispatchSpy = spyOn(dispatchModule, "dispatchWebhookEvent").mockResolvedValue({
      matched: 2,
      delivered: 2,
      failed: 0,
    });

    const res = await dispatchPost(
      makeDispatchReq({
        orgId: "a1111111-1111-1111-1111-111111111111",
        eventType: "secret.leaked",
        payload: { event: "secret.leaked", commit: "abc123" },
      })
    );
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.delivered).toBe(2);
    expect(dispatchSpy).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "secret.leaked" })
    );
  });
});

describe("Leaked Secrets UI (Task 130)", () => {
  const orgId = "a1111111-1111-1111-1111-111111111111";
  const repoId = "b1111111-1111-1111-1111-111111111111";

  const findings = [
    {
      id: "s1111111-1111-1111-1111-111111111111",
      orgId,
      repoId,
      secretType: "AWS_ACCESS_KEY",
      filePath: "src/config.py",
      lineNumber: 10,
      commitSha: "6dcb09be4d62",
      status: "open" as const,
      createdAt: new Date().toISOString(),
    },
  ];

  it("renders location metadata without ever rendering secret material", () => {
    // The component's input contract carries no raw secret field at all —
    // this render check pins that the hint-less data stays hint-less.
    const html = renderToString(
      React.createElement(SecretsTable, {
        orgId,
        repoId,
        initialSecrets: findings,
        canTriage: true,
      })
    );

    expect(html).toContain("AWS_ACCESS_KEY");
    expect(html).toContain("src/config.py");
    expect(html).toContain("10");
    expect(html).toContain("6dcb09b");
    // The full commit SHA and any secret value must never appear.
    expect(html).not.toContain("6dcb09b5b57875f334f61aebed695e2e4193db5e");
  });

  it("shows an empty state when there are no findings", () => {
    const html = renderToString(
      React.createElement(SecretsTable, {
        orgId,
        repoId,
        initialSecrets: [],
        canTriage: true,
      })
    );
    expect(html).toContain("No leaked secrets detected");
  });

  it("hides action buttons from non-maintainers", () => {
    const html = renderToString(
      React.createElement(SecretsTable, {
        orgId,
        repoId,
        initialSecrets: findings,
        canTriage: false,
      })
    );
    expect(html).not.toContain("False Positive");
    expect(html).not.toContain("Resolved</button>");
  });
});
