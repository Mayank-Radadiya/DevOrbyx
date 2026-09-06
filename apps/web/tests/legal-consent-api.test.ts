import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as consentPost, GET as consentGet } from "../src/app/api/users/me/consent/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "user-consent-test-uuid";

describe("Task 183: Legal Consent API (/api/users/me/consent)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let updateSpy: ReturnType<typeof spyOn>;
  let selectSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_CURRENT_LEGAL_VERSION = "v1.0.0";
  });

  afterEach(() => {
    getSessionSpy?.mockRestore();
    updateSpy?.mockRestore();
    selectSpy?.mockRestore();
  });

  it("returns 401 Unauthorized for unauthenticated POST requests", async () => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(null);

    const req = new NextRequest("http://localhost:3000/api/users/me/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tosAccepted: true, privacyAccepted: true }),
    });

    const res = await consentPost(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
  });

  it("returns 400 Bad Request when either ToS or Privacy Policy is explicitly rejected", async () => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: { id: testUserId, name: "octodev", email: "dev@example.com" },
      session: { id: "sess_consent_1" },
    });

    const req = new NextRequest("http://localhost:3000/api/users/me/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tosAccepted: true, privacyAccepted: false }),
    });

    const res = await consentPost(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Both Terms of Service and Privacy Policy must be accepted");
  });

  it("successfully updates database and returns 200 OK with timestamps and version", async () => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: { id: testUserId, name: "octodev", email: "dev@example.com" },
      session: { id: "sess_consent_1" },
    });

    let updatedFields: any = null;
    updateSpy = spyOn(db, "update").mockImplementation((() => {
      const chain: any = {
        set: (vals: Record<string, unknown>) => {
          updatedFields = vals;
          return chain;
        },
        where: async () => [{ id: testUserId }],
      };
      return chain;
    }) as any);

    const req = new NextRequest("http://localhost:3000/api/users/me/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tosAccepted: true, privacyAccepted: true }),
    });

    const res = await consentPost(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.legalDocumentVersion).toBe("v1.0.0");
    expect(data.tosAcceptedAt).toBeDefined();
    expect(data.privacyAcceptedAt).toBeDefined();

    expect(updatedFields).toBeDefined();
    expect(updatedFields?.legalDocumentVersion).toBe("v1.0.0");
    expect(updatedFields?.tosAcceptedAt).toBeInstanceOf(Date);
    expect(updatedFields?.privacyAcceptedAt).toBeInstanceOf(Date);
  });

  it("GET endpoint returns user's current consent status", async () => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: { id: testUserId, name: "octodev", email: "dev@example.com" },
      session: { id: "sess_consent_1" },
    });

    const mockAcceptedAt = new Date("2026-08-25T12:00:00Z");
    selectSpy = spyOn(db, "select").mockImplementation((() => {
      const chain: any = {
        from: () => chain,
        where: () => chain,
        limit: async () => [
          {
            tosAcceptedAt: mockAcceptedAt,
            privacyAcceptedAt: mockAcceptedAt,
            legalDocumentVersion: "v1.0.0",
          },
        ],
      };
      return chain;
    }) as any);

    const req = new NextRequest("http://localhost:3000/api/users/me/consent");
    const res = await consentGet(req, { params: Promise.resolve({}) });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.legalDocumentVersion).toBe("v1.0.0");
    expect(data.currentLegalVersion).toBe("v1.0.0");
    expect(data.hasAccepted).toBe(true);
  });
});
