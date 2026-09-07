import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { auth } from "../src/lib/auth";
import * as authUtils from "../src/lib/auth-utils";
import { GET as getArchives } from "../src/app/api/admin/audit-archives/route";

const SUPER_ADMIN_ID = "a2222222-0000-0000-0000-000000000002";
const ORG_ID = "11111111-1111-1111-1111-111111111111";

const mockAuthUser = {
  id: SUPER_ADMIN_ID,
  email: "compliance@devorbit.com",
  name: "compliance",
  avatarUrl: "https://github.com/compliance.png",
  githubId: "200001",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess-admin-1",
  userId: SUPER_ADMIN_ID,
  expiresAt: new Date(Date.now() + 1000 * 60 * 60),
};

type MockAuthApi = { getSession: (ctx?: unknown) => Promise<unknown> };
const authApi = auth.api as unknown as MockAuthApi;

describe("GET /api/admin/audit-archives (Superadmin Auditor Download)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let checkIsSuperAdminSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    checkIsSuperAdminSpy = spyOn(authUtils, "checkIsSuperAdmin").mockResolvedValue(true);
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    checkIsSuperAdminSpy.mockRestore();
  });

  it("returns 401 when unauthenticated", async () => {
    getSessionSpy.mockResolvedValueOnce(null);

    const req = new NextRequest(
      `http://localhost:3000/api/admin/audit-archives?org_id=${ORG_ID}&start_date=2026-05&end_date=2026-06`
    );
    const res = await getArchives(req, {});
    expect(res.status).toBe(401);
  });

  it("returns 403 when authenticated but not superadmin", async () => {
    checkIsSuperAdminSpy.mockResolvedValueOnce(false);

    const req = new NextRequest(
      `http://localhost:3000/api/admin/audit-archives?org_id=${ORG_ID}&start_date=2026-05&end_date=2026-06`
    );
    const res = await getArchives(req, {});
    expect(res.status).toBe(403);
  });

  it("returns pre-signed URLs for the requested month range", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/admin/audit-archives?org_id=${ORG_ID}&start_date=2026-05&end_date=2026-06`,
      { method: "GET" }
    );

    const res = await getArchives(req, {});
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.org_id).toBe(ORG_ID);
    // Two months x audit + compliance = 4 expected keys.
    const keys = data.archives.map((a: { key: string }) => a.key);
    expect(keys).toContain(`audit-logs/org_${ORG_ID}/2026/05/logs.jsonl.gz`);
    expect(keys).toContain(`audit-logs/org_${ORG_ID}/2026/06/logs.jsonl.gz`);
    expect(keys).toContain("compliance-logs/system/2026/05/logs.jsonl.gz");
    expect(keys).toContain("compliance-logs/system/2026/06/logs.jsonl.gz");
    expect(data.archives.length).toBe(4);

    // Every URL must be a usable download link.
    for (const a of data.archives) {
      expect(a.url).toContain("X-Amz-Signature=");
      expect(a.expiresInSeconds).toBe(86400);
    }
  });

  it("returns 400 for invalid org_id and non YYYY-MM dates", async () => {
    const badOrg = new NextRequest(
      `http://localhost:3000/api/admin/audit-archives?org_id=not-a-uuid&start_date=2026-05&end_date=2026-06`
    );
    expect((await getArchives(badOrg, {})).status).toBe(400);

    const badDate = new NextRequest(
      `http://localhost:3000/api/admin/audit-archives?org_id=${ORG_ID}&start_date=bad&end_date=2026-06`
    );
    expect((await getArchives(badDate, {})).status).toBe(400);
  });

  it("returns 400 when start_date is after end_date", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/admin/audit-archives?org_id=${ORG_ID}&start_date=2026-07&end_date=2026-06`
    );
    const res = await getArchives(req, {});
    expect(res.status).toBe(400);
  });
});
