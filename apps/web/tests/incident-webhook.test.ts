import { afterEach, describe, expect, it, beforeEach, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { POST as handleIncidentWebhook } from "../src/app/api/webhooks/incidents/route";
import { db, readDb } from "../src/db";

// bun spyOn mutates the shared module namespace; restore so mocks do not
// leak into other test files during a full-suite run.
const spies: any[] = [];
const trackedSpyOn: typeof spyOn = ((obj: any, key: string) => {
  const mock = spyOn(obj, key);
  spies.push(mock);
  return mock;
}) as typeof spyOn;

afterEach(() => {
  for (const mock of spies) mock.mockRestore();
  spies.length = 0;
});

describe("Incident Ingestion Webhook (/api/webhooks/incidents)", () => {
  const INTERNAL_SECRET = "devorbyx_dev_internal_api_secret_32chars_long!!";
  const AUTHED_HEADERS = {
    "Content-Type": "application/json",
    "X-Internal-Secret": INTERNAL_SECRET,
  };
  const mockOrgId = "b1111111-1111-1111-1111-111111111111";
  const mockRepoId = "c1111111-1111-1111-1111-111111111111";
  const mockDeploymentId = "d1111111-1111-1111-1111-111111111111";
  const mockIncidentId = "e1111111-1111-1111-1111-111111111111";

  const mockRepo = {
    id: mockRepoId,
    orgId: mockOrgId,
    githubRepoId: "987654321",
    fullName: "acme-corp/api-gateway",
    defaultBranch: "main",
    isActive: true,
  };

  const mockRecentDeployment = {
    id: mockDeploymentId,
    repoId: mockRepoId,
    environment: "production",
    deployedAt: new Date("2026-08-25T10:00:00Z"),
    commitSha: "abc123def4567890abcdef1234567890abcd12ef",
  };

  let insertedIncidents: any[] = [];
  let updatedIncidents: any[] = [];
  let existingIncidentRow: any = null;
  let repoFound: boolean = true;
  let deploymentFound: boolean = true;
  const recordFilters = new Map<string, SQL>();
  const dialect = new PgDialect();

  beforeEach(() => {
    process.env.INTERNAL_API_SECRET = INTERNAL_SECRET;
    insertedIncidents = [];
    updatedIncidents = [];
    existingIncidentRow = null;
    repoFound = true;
    deploymentFound = true;
    recordFilters.clear();

    // Table-aware mock for readDb.select
    trackedSpyOn(readDb, "select").mockImplementation((() => ({
      from: (table: any) => {
        let tableName = "";
        try {
          tableName = getTableName(table);
        } catch {
          tableName = "";
        }
        return {
          where: (filter: SQL) => {
            recordFilters.set(tableName, filter);
            return {
              limit: () => {
                if (tableName === "repos") {
                  return Promise.resolve(repoFound ? [mockRepo] : []);
                }
                if (tableName === "incidents") {
                  return Promise.resolve(existingIncidentRow ? [existingIncidentRow] : []);
                }
                if (tableName === "deployments") {
                  return Promise.resolve(deploymentFound ? [mockRecentDeployment] : []);
                }
                return Promise.resolve(repoFound ? [mockRepo] : []);
              },
              orderBy: () => ({
                limit: () => Promise.resolve(deploymentFound ? [mockRecentDeployment] : []),
              }),
            };
          },
        };
      },
    })) as any);

    // Mock db.insert
    trackedSpyOn(db, "insert").mockImplementation((() => ({
      values: (val: any) => {
        const row = {
          id: mockIncidentId,
          ...val,
          createdAt:
            val.createdAt instanceof Date ? val.createdAt : new Date(val.createdAt || Date.now()),
          resolvedAt: val.resolvedAt
            ? val.resolvedAt instanceof Date
              ? val.resolvedAt
              : new Date(val.resolvedAt)
            : null,
        };
        insertedIncidents.push(row);
        return {
          returning: () => Promise.resolve([row]),
        };
      },
    })) as any);

    // Mock db.update
    trackedSpyOn(db, "update").mockImplementation((() => ({
      set: (val: any) => ({
        where: () => {
          const row = {
            id: mockIncidentId,
            repoId: mockRepoId,
            title: "Auth Service Outage",
            severity: "sev1",
            ...val,
            createdAt: new Date("2026-08-25T09:00:00Z"),
            resolvedAt: val.resolvedAt
              ? val.resolvedAt instanceof Date
                ? val.resolvedAt
                : new Date(val.resolvedAt)
              : null,
          };
          updatedIncidents.push(row);
          return {
            returning: () => Promise.resolve([row]),
          };
        },
      }),
    })) as any);
  });

  it("successfully creates a new incident record with default severity and investigating status", async () => {
    const payload = {
      repo_id: mockRepoId,
      title: "API Gateway 502 Outage",
      severity: "sev1",
      created_at: "2026-08-25T11:00:00Z",
    };

    const req = new NextRequest("http://localhost:3000/api/webhooks/incidents", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: AUTHED_HEADERS,
    });

    const res = await handleIncidentWebhook(req);
    expect(res.status).toBe(201);

    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.action).toBe("created");
    expect(data.incident.title).toBe("API Gateway 502 Outage");
    expect(data.incident.status).toBe("investigating");
    expect(data.incident.severity).toBe("sev1");
    expect(data.incident.repoId).toBe(mockRepoId);
    expect(data.incident.resolvedAt).toBeNull();
  });

  it("auto-correlates an incident to the most recent deployment within 24 hours", async () => {
    const payload = {
      repo_id: mockRepoId,
      title: "Elevated Error Rates post-release",
      severity: "sev2",
      created_at: "2026-08-25T11:00:00Z",
    };

    const req = new NextRequest("http://localhost:3000/api/webhooks/incidents", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: AUTHED_HEADERS,
    });

    const res = await handleIncidentWebhook(req);
    expect(res.status).toBe(201);

    const data = await res.json();
    expect(data.incident.causedByDeploymentId).toBe(mockDeploymentId);
    expect(insertedIncidents[0].causedByDeploymentId).toBe(mockDeploymentId);
  });

  it("does NOT auto-correlate when no deployment occurred within 24 hours", async () => {
    deploymentFound = false;

    const payload = {
      repo_id: mockRepoId,
      title: "Spontaneous Database Lockup",
      severity: "sev2",
      created_at: "2026-08-25T11:00:00Z",
    };

    const req = new NextRequest("http://localhost:3000/api/webhooks/incidents", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: AUTHED_HEADERS,
    });

    const res = await handleIncidentWebhook(req);
    expect(res.status).toBe(201);

    const data = await res.json();
    expect(data.incident.causedByDeploymentId).toBeNull();
  });

  it("updates and resolves an existing incident record", async () => {
    existingIncidentRow = {
      id: mockIncidentId,
      repoId: mockRepoId,
      title: "Auth Service Degradation",
      status: "investigating",
      severity: "sev1",
      createdAt: new Date("2026-08-25T10:00:00Z"),
      resolvedAt: null,
      causedByDeploymentId: null,
    };

    const resolvePayload = {
      id: mockIncidentId,
      repo_id: mockRepoId,
      status: "resolved",
      resolved_at: "2026-08-25T10:45:00Z",
    };

    const req = new NextRequest("http://localhost:3000/api/webhooks/incidents", {
      method: "POST",
      body: JSON.stringify(resolvePayload),
      headers: AUTHED_HEADERS,
    });

    const res = await handleIncidentWebhook(req);
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.action).toBe("updated");
    expect(data.incident.status).toBe("resolved");
    expect(data.incident.resolvedAt).toBe("2026-08-25T10:45:00.000Z");
  });

  it.each([
    ["incidents", { id: mockIncidentId }],
    ["deployments", { deployment_id: mockDeploymentId }],
  ])("scopes the explicit %s lookup to the resolved repository", async (table, fields) => {
    const req = new NextRequest("http://localhost:3000/api/webhooks/incidents", {
      method: "POST",
      headers: AUTHED_HEADERS,
      body: JSON.stringify({ repo_id: mockRepoId, ...fields }),
    });

    await handleIncidentWebhook(req);

    const filter = recordFilters.get(table);
    expect(filter).toBeDefined();
    const query = dialect.sqlToQuery(filter!);
    expect(query.sql).toContain(`"${table}"."repo_id" =`);
    expect(query.params).toContain(mockRepoId);
  });

  it("returns 404 when target repository is not found", async () => {
    repoFound = false;

    const payload = {
      repo_id: "00000000-0000-0000-0000-000000000000",
      title: "Ghost Incident",
    };

    const req = new NextRequest("http://localhost:3000/api/webhooks/incidents", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: AUTHED_HEADERS,
    });

    const res = await handleIncidentWebhook(req);
    expect(res.status).toBe(404);
  });

  it("returns 400 on malformed JSON payload", async () => {
    const req = new NextRequest("http://localhost:3000/api/webhooks/incidents", {
      method: "POST",
      body: "{ not-valid-json }",
      headers: AUTHED_HEADERS,
    });

    const res = await handleIncidentWebhook(req);
    expect(res.status).toBe(400);
  });

  it("returns 401 when X-Internal-Secret is missing or invalid", async () => {
    const payload = { repo_id: mockRepoId, title: "Forged Incident" };

    const noHeader = new NextRequest("http://localhost:3000/api/webhooks/incidents", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "Content-Type": "application/json" },
    });
    expect((await handleIncidentWebhook(noHeader)).status).toBe(401);

    const badHeader = new NextRequest("http://localhost:3000/api/webhooks/incidents", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "Content-Type": "application/json", "X-Internal-Secret": "wrong" },
    });
    expect((await handleIncidentWebhook(badHeader)).status).toBe(401);
  });

  it("returns 400 when repository identifier is missing", async () => {
    const req = new NextRequest("http://localhost:3000/api/webhooks/incidents", {
      method: "POST",
      body: JSON.stringify({ title: "Incident without repo" }),
      headers: AUTHED_HEADERS,
    });

    const res = await handleIncidentWebhook(req);
    expect(res.status).toBe(400);
  });
});
