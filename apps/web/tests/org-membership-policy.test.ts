import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import * as acceptInvite from "@/app/api/invites/[token]/accept/route";
import * as orgs from "@/app/api/orgs/route";
import * as org from "@/app/api/orgs/[orgId]/route";
import * as invites from "@/app/api/orgs/[orgId]/invites/route";
import * as invite from "@/app/api/orgs/[orgId]/invites/[inviteId]/route";
import * as members from "@/app/api/orgs/[orgId]/members/route";
import * as member from "@/app/api/orgs/[orgId]/members/[userId]/route";
import * as onboarding from "@/app/api/orgs/[orgId]/onboarding/route";
import { client } from "@/db";
import { auth } from "@/lib/auth";
import * as audit from "@/lib/audit-logger";
import * as email from "@/lib/email";
import * as rateLimit from "@/lib/rate-limit";
import { mockPostgresMethod } from "./setup/postgres-method";

const orgId = "a1111111-1111-4111-8111-111111111111";
const userId = "b1111111-1111-4111-8111-111111111111";
const otherOwner = "b2222222-2222-4222-8222-222222222222";
const inviteId = "c1111111-1111-4111-8111-111111111111";
const orgPath = "/api/orgs/" + orgId;
const recipient = "invitee@example.com";
const token = "test-invite-token";
const now = new Date();
const expiresAt = new Date(now.getTime() + 60_000).toISOString();
const ownerInvite = [inviteId, orgId, recipient, "owner", token, expiresAt, now.toISOString()];
const spies: Array<{ mockRestore: () => void }> = [];
const restoreDatabase: Array<() => void> = [];

function request(path: string, method = "GET", data?: Record<string, unknown>) {
  return new NextRequest("http://localhost:3000" + path, {
    method,
    ...(data && { body: JSON.stringify(data), headers: { "content-type": "application/json" } }),
  });
}

function signIn() {
  const authApi = auth.api as unknown as {
    getSession: (context: { headers: Headers }) => Promise<unknown>;
  };
  spies.push(
    spyOn(authApi, "getSession").mockImplementation(async ({ headers }) => {
      const id = headers.get("x-test-user") ?? userId;
      return {
        user: {
          id,
          email: recipient,
          emailVerified: true,
          name: "Test User",
          image: null,
          githubId: "test",
          isSuperAdmin: true,
          createdAt: now,
          updatedAt: now,
        },
        session: {
          id,
          userId: id,
          token: "test-session",
          expiresAt: new Date(Date.now() + 60_000),
          createdAt: now,
          updatedAt: now,
        },
      };
    })
  );
}

type RunQuery = (sql: string, params: unknown[]) => unknown[][] | Promise<unknown[][]>;

// Fake the wire calls so assertions exercise the real Drizzle statements and route handlers.
function mockDatabase(
  run: RunQuery,
  startTransaction?: () => { run: RunQuery; finish: () => void; commit?: () => void }
) {
  const query = (execute: RunQuery) => (sql: string, params: unknown[]) => {
    const rows = Promise.resolve().then(() => execute(sql, params));
    return Object.assign(rows, { values: () => rows });
  };
  restoreDatabase.push(mockPostgresMethod(client, "unsafe", query(run) as never));
  restoreDatabase.push(
    mockPostgresMethod(client, "begin", (async (callback: (tx: unknown) => Promise<unknown>) => {
      const tx = startTransaction?.();
      try {
        const result = await callback({ unsafe: query(tx?.run ?? run) });
        tx?.commit?.();
        return result;
      } finally {
        tx?.finish();
      }
    }) as never)
  );
}

describe("Batch 1 membership policy", () => {
  beforeEach(() => {
    signIn();
    spies.push(
      spyOn(audit, "logAuditAction").mockResolvedValue({ success: true }),
      spyOn(email, "sendInviteEmail").mockResolvedValue({ success: true }),
      spyOn(rateLimit, "checkRateLimit").mockResolvedValue({
        allowed: true,
        limit: 50,
        remaining: 49,
        reset: 60,
        retryAfter: 0,
      })
    );
  });

  afterEach(() => {
    while (restoreDatabase.length) restoreDatabase.pop()?.();
    while (spies.length) spies.pop()?.mockRestore();
  });

  const params = { params: Promise.resolve({ orgId, inviteId, userId }) };
  const memberRequest = (method: string, targetId: string, actorId: string) => {
    const req = request(
      orgPath + "/members/" + targetId,
      method,
      method === "PATCH" ? { role: "viewer" } : undefined
    );
    req.headers.set("x-test-user", actorId);
    return req;
  };

  it.each([{ github_username: "octocat" }, { email: recipient }])(
    "returns an email-invite migration response for %j",
    async (data) => {
      const queries: string[] = [];
      mockDatabase((sql) => {
        queries.push(sql);
        return sql.includes('"org_memberships"') ? [[orgId, "owner"]] : [];
      });
      const res = await members.POST(request(orgPath + "/members", "POST", data), params);
      expect(res.status).toBe(410);
      expect((await res.json()).error).toContain("/invites");
      expect(queries).toHaveLength(1);
    }
  );

  it("gives only owners access to owner invitation tokens", async () => {
    let role = "maintainer";
    mockDatabase((sql, values) => {
      if (sql.startsWith('select "org_id", "role"')) return [[orgId, role]];
      return values.includes("owner") && sql.includes("<>") ? [] : [ownerInvite];
    });
    const path = orgPath + "/invites";
    const maintainerResult = await invites.GET(request(path), params);
    expect(maintainerResult.status).toBe(200);
    expect(await maintainerResult.json()).toEqual([]);

    role = "owner";
    const ownerResult = await invites.GET(request(path), params);
    expect(ownerResult.status).toBe(200);
    expect(await ownerResult.json()).toMatchObject([{ id: inviteId, role: "owner", token }]);
  });

  it("blocks a maintainer from replacing an owner invitation with a lower role", async () => {
    mockDatabase((sql, values) => {
      if (sql.startsWith("insert")) {
        return values.includes("owner") && /do update set .+ where .+ <> /.test(sql)
          ? []
          : [ownerInvite];
      }
      if (sql.startsWith('select "org_id", "role"')) return [[orgId, "maintainer"]];
      if (sql.startsWith('select "id", "name"')) return [[orgId, "Example"]];
      return [];
    });

    const res = await invites.POST(
      request(orgPath + "/invites", "POST", { email: recipient, role: "viewer" }),
      params
    );
    expect(res.status).toBe(403);
    expect(email.sendInviteEmail).not.toHaveBeenCalled();
  });

  it.each([
    [false, false],
    [true, false],
    [true, true],
  ])(
    "rolls back failed invite delivery (existing invite: %s, sender throws: %s) and allows retry",
    async (existing, throws) => {
      const original = existing ? ownerInvite : undefined;
      let saved: unknown[] | undefined = original;
      const run: RunQuery = (sql, values) => {
        if (sql.startsWith("insert")) {
          const replacement = [inviteId, ...values.slice(0, 5), now.toISOString()];
          saved = replacement;
          return [replacement];
        }
        if (sql.startsWith('select "org_id", "role"')) return [[orgId, "owner"]];
        if (sql.startsWith('select "id", "name"')) return [[orgId, "Example"]];
        return [];
      };
      mockDatabase(run, () => {
        let pending = saved;
        return {
          run: (sql, values) => {
            if (!sql.startsWith("insert")) return run(sql, values);
            const replacement = [inviteId, ...values.slice(0, 5), now.toISOString()];
            pending = replacement;
            return [replacement];
          },
          commit: () => {
            saved = pending;
          },
          finish: () => {},
        };
      });

      const failure = "Sensitive provider diagnostic";
      if (throws) spyOn(email, "sendInviteEmail").mockRejectedValueOnce(new Error(failure));
      else
        spyOn(email, "sendInviteEmail").mockResolvedValueOnce({ success: false, error: failure });
      const send = () =>
        invites.POST(
          request(orgPath + "/invites", "POST", { email: recipient, role: "viewer" }),
          params
        );

      const failed = await send();
      expect(failed.status).toBe(502);
      expect(await failed.json()).toEqual({ error: "Failed to send invitation email" });
      expect(saved).toEqual(original);
      expect(audit.logAuditAction).not.toHaveBeenCalled();

      const retried = await send();
      expect(retried.status).toBe(201);
      expect(saved).toBeDefined();
      expect(saved?.[4]).not.toBe(token);
    }
  );

  it("blocks a maintainer from revoking an owner invitation", async () => {
    mockDatabase((sql, values) => {
      if (sql.startsWith("delete")) {
        return values.includes("owner") && sql.includes("<>")
          ? []
          : [[inviteId, recipient, "owner"]];
      }
      return [[orgId, "maintainer"]];
    });
    const path = orgPath + "/invites/" + inviteId;
    const res = await invite.DELETE(request(path, "DELETE"), params);
    expect(res.status).toBe(404);
    expect(audit.logAuditAction).not.toHaveBeenCalled();
  });

  it.each([
    ["onboardingCompleted", org.PATCH, orgPath, { onboardingCompleted: true }],
    ["onboarding_completed", org.PATCH, orgPath, { onboarding_completed: true }],
    ["dedicated onboarding route", onboarding.PATCH, orgPath + "/onboarding", undefined],
  ] as const)(
    "allows viewers to complete onboarding via the %s",
    async (_case, handler, path, data) => {
      mockDatabase((sql) => {
        if (sql.startsWith("update")) {
          return path.endsWith("/onboarding")
            ? [[orgId, "Example", "example", true]]
            : [
                [
                  orgId,
                  "Example",
                  "example",
                  null,
                  "free",
                  true,
                  now.toISOString(),
                  now.toISOString(),
                ],
              ];
        }
        return [[orgId, "viewer"]];
      });
      expect((await handler(request(path, "PATCH", data), params)).status).toBe(200);
    }
  );

  it.each([{ name: "Renamed", onboardingCompleted: true }, { onboardingCompleted: false }, {}])(
    "blocks a viewer from writing organization settings with %j",
    async (data) => {
      mockDatabase((sql) =>
        sql.startsWith("select")
          ? [[orgId, "viewer"]]
          : [
              [
                orgId,
                "Example",
                "example",
                null,
                "free",
                false,
                now.toISOString(),
                now.toISOString(),
              ],
            ]
      );
      expect((await org.PATCH(request(orgPath, "PATCH", data), params)).status).toBe(403);
    }
  );

  it("denies org and membership APIs after soft deletion, even for a super-admin owner", async () => {
    const isActiveOnly = (sql: string) => /"orgs"\."deleted_at" is null/.test(sql);
    mockDatabase((sql) => {
      if (isActiveOnly(sql)) return [];
      if (sql.startsWith('select "org_id", "role"')) return [[orgId, "owner"]];
      if (sql.includes('inner join "orgs"')) {
        return [[orgId, "Example", "example", null, "owner", now.toISOString(), now.toISOString()]];
      }
      return [];
    });

    for (const [handler, path, method] of [
      [org.GET, orgPath, "GET"],
      [org.PATCH, orgPath, "PATCH"],
      [org.DELETE, orgPath, "DELETE"],
      [members.GET, orgPath + "/members", "GET"],
      [members.POST, orgPath + "/members", "POST"],
      [member.PATCH, orgPath + "/members/" + userId, "PATCH"],
      [member.DELETE, orgPath + "/members/" + userId, "DELETE"],
      [invites.GET, orgPath + "/invites", "GET"],
      [invites.POST, orgPath + "/invites", "POST"],
      [invite.DELETE, orgPath + "/invites/" + inviteId, "DELETE"],
      [onboarding.PATCH, orgPath + "/onboarding", "PATCH"],
    ] as const) {
      expect((await handler(request(path, method), params)).status).toBe(403);
    }
    const list = await orgs.GET(request("/api/orgs"));
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual([]);
  });

  it.each([
    ["allows only one of two concurrent accepts", false, false, true, [200, 404]],
    ["rejects an invite revoked before the claim", true, false, false, [404]],
    ["rejects an invite to a soft-deleted org", false, true, false, [404]],
  ] as const)("%s", async (_case, revoked, orgDeleted, concurrent, expected) => {
    let claimed = false;
    let inserts = 0;
    mockDatabase((sql) => {
      if (sql.startsWith("select") && sql.includes('from "org_invites"')) return [ownerInvite];
      if (sql.startsWith("select") && sql.includes('from "orgs"')) {
        return orgDeleted && sql.includes('"orgs"."deleted_at" is null')
          ? []
          : [[orgId, "example"]];
      }
      if (sql.startsWith('delete from "org_invites"')) {
        if (claimed || revoked) return [];
        claimed = true;
        return [["owner"]];
      }
      if (sql.startsWith('insert into "org_memberships"')) inserts++;
      return [];
    });
    const accept = () =>
      acceptInvite.POST(request("/api/invites/" + token + "/accept", "POST"), {
        params: { token },
      });
    const responses = await Promise.all(concurrent ? [accept(), accept()] : [accept()]);
    expect(responses.map(({ status }) => status).sort()).toEqual([...expected]);
    expect(inserts).toBe(concurrent ? 1 : 0);
  });

  it.each(["PATCH", "DELETE"] as const)(
    "serializes concurrent %s requests before either reads its target role and owner count",
    async (method) => {
      const roles = new Map([
        [userId, "owner"],
        [otherOwner, "owner"],
      ]);
      const operations: string[] = [];
      let lockTail = Promise.resolve();

      function query(sql: string, values: unknown[]) {
        const id = values.find(
          (value): value is string => value === userId || value === otherOwner
        );
        if (sql.startsWith('select "org_id", "role"'))
          return id && roles.has(id) ? [[orgId, roles.get(id)]] : [];
        if (sql.startsWith("select") && values.includes("owner")) {
          operations.push("owners");
          return [...roles].filter(([, role]) => role === "owner").map(([ownerId]) => [ownerId]);
        }
        if (sql.startsWith("select")) {
          operations.push("target");
          return id && roles.has(id) ? [[id, roles.get(id), id]] : [];
        }
        if (sql.startsWith("update") && id) {
          operations.push("write");
          roles.set(id, "viewer");
          return [[id, orgId, id, "viewer", now.toISOString()]];
        }
        if (sql.startsWith("delete") && id) {
          operations.push("write");
          roles.delete(id);
        }
        return [];
      }

      mockDatabase(query, () => {
        let release: (() => void) | undefined;
        return {
          async run(sql, values) {
            if (sql.includes('from "orgs"') && sql.endsWith("for update")) {
              expect(values).toContain(orgId);
              const preceding = lockTail;
              lockTail = new Promise((resolve) => {
                release = resolve;
              });
              await preceding;
              operations.push("lock");
              return [[orgId]];
            }
            if (sql.startsWith("set transaction")) return [];
            return query(sql, values);
          },
          finish: () => release?.(),
        };
      });
      const action = (id: string) =>
        member[method](memberRequest(method, id, id), { params: { orgId, userId: id } });
      const responses = await Promise.all([action(userId), action(otherOwner)]);
      expect(responses.map(({ status }) => status).sort()).toEqual([200, 400]);
      expect(operations).toEqual(["lock", "target", "owners", "write", "lock", "target", "owners"]);
      expect([...roles.values()].filter((role) => role === "owner")).toHaveLength(1);
    }
  );
});
