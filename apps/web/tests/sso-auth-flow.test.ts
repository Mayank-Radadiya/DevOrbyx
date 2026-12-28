import { describe, expect, it, beforeEach, afterEach, spyOn, mock } from "bun:test";
import { NextRequest, NextResponse } from "next/server";
import { GET as ssoInitGet } from "../src/app/api/auth/sso/init/route";
import {
  POST as ssoCallbackPost,
  GET as ssoCallbackGet,
} from "../src/app/api/auth/sso/callback/route";
import * as connectionsModule from "../src/lib/sso/connections";
import * as jacksonModule from "../src/lib/sso/jackson";
import * as sessionModule from "../src/lib/sso/session";
import { db } from "@/db";
import { POST as ssoInitPost } from "../src/app/api/auth/sso/init/route";

const CONNECTION_ROW = {
  id: "c1111111-1111-1111-1111-111111111111",
  orgId: "a1111111-1111-1111-1111-111111111111",
  tenant: "acme.com",
  product: "devorbit",
  provider: "saml" as const,
  metadataUrl: null,
  metadataXml: "<md:EntityDescriptor/>",
  clientId: "jack_client_1",
  clientSecret: "encrypted",
  enforceSso: false,
  status: "active" as const,
  createdAt: new Date(),
};

const EXISTING_USER = {
  id: "u2222222-2222-2222-2222-222222222222",
  githubId: "12345",
  githubUsername: "janedoe",
  email: "jane@acme.com",
  avatarUrl: null,
  emailVerified: true,
  createdAt: new Date(),
};

type JacksonMock = {
  authorize: ReturnType<typeof makeAsyncFn>;
  samlResponse: ReturnType<typeof makeAsyncFn>;
  oidcAuthzResponse: ReturnType<typeof makeAsyncFn>;
  token: ReturnType<typeof makeAsyncFn>;
  userInfo: ReturnType<typeof makeAsyncFn>;
};

function makeAsyncFn(impl: (...args: unknown[]) => unknown) {
  return mock(async (...args: unknown[]) => impl(...args));
}

let jacksonMock: JacksonMock;

function installJacksonMock() {
  jacksonMock = {
    authorize: makeAsyncFn(() => ({
      redirect_url: "https://idp.acme.com/saml/login?RelayState=rs",
    })),
    samlResponse: makeAsyncFn(() => ({
      redirect_url: `${"http://localhost:3000/api/auth/sso/callback"}?code=jackson_code&state=st`,
    })),
    oidcAuthzResponse: makeAsyncFn(() => ({
      redirect_url: "http://localhost:3000/api/auth/sso/callback?code=oidc_code",
    })),
    token: makeAsyncFn(() => ({
      access_token: "access_token_1",
      token_type: "bearer" as const,
      expires_in: 300,
    })),
    userInfo: makeAsyncFn(() => ({
      id: "user-1",
      idHash: "hash",
      email: "jane@acme.com",
      requested: { tenant: "acme.com", product: "devorbit" },
      firstName: "Jane",
      lastName: "Doe",
    })),
  };
  return spyOn(jacksonModule, "getJacksonService").mockResolvedValue({
    oauthController: jacksonMock,
    apiController: {},
    spConfig: { get: async () => ({ acsUrl: "", entityId: "" }) },
  } as never);
}

function getRequest(url: string, init?: RequestInit): NextRequest {
  return new NextRequest(new Request(url, init));
}

function callbackRequest(url: string, init?: RequestInit): NextRequest {
  const headers = new Headers(init?.headers);
  headers.set("cookie", "__Host-devorbit-sso-verifier=mock-browser-verifier");
  return getRequest(url, { ...init, headers });
}

describe("SSO init (/api/auth/sso/init)", () => {
  let connSpy: ReturnType<typeof spyOn>;
  let jackSpy: ReturnType<typeof spyOn>;

  afterEach(() => {
    connSpy?.mockRestore();
    jackSpy?.mockRestore();
  });

  it("redirects (302) to the IdP for a configured domain", async () => {
    connSpy = spyOn(connectionsModule, "findActiveConnectionByDomain").mockResolvedValue(
      CONNECTION_ROW
    );
    jackSpy = installJacksonMock();

    const res = await ssoInitGet(
      getRequest("http://localhost:3000/api/auth/sso/init?email=jane@acme.com")
    );

    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("idp.acme.com");
    expect(jacksonMock.authorize.mock.calls[0][0]).toMatchObject({
      tenant: "acme.com",
      redirect_uri: expect.stringContaining("/api/auth/sso/callback"),
      code_challenge_method: "S256",
    });
    const verifier = res.cookies.get("__Host-devorbit-sso-verifier");
    expect(verifier?.httpOnly).toBe(true);
    expect(verifier?.secure).toBe(true);
    expect(verifier?.sameSite).toBe("none");
  });

  it("requires deployment approval for a stored SSO domain", async () => {
    const originalApproval = process.env.SSO_VERIFIED_DOMAINS;
    delete process.env.SSO_VERIFIED_DOMAINS;
    const select = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({ where: () => ({ limit: async () => [CONNECTION_ROW] }) }),
    })) as never);
    jackSpy = installJacksonMock();

    try {
      const res = await ssoInitPost(
        getRequest("http://localhost:3000/api/auth/sso/init?tenant=acme.com", { method: "POST" })
      );

      expect(res.status).toBe(404);
      expect(res.headers.get("location")).toBeNull();
      expect(Object.keys(await res.json())).toEqual(["error"]);
    } finally {
      select.mockRestore();
      if (originalApproval !== undefined) process.env.SSO_VERIFIED_DOMAINS = originalApproval;
    }
  });

  it("returns 404 for an unknown domain without redirecting", async () => {
    connSpy = spyOn(connectionsModule, "findActiveConnectionByDomain").mockResolvedValue(null);

    const res = await ssoInitGet(
      getRequest("http://localhost:3000/api/auth/sso/init?email=nobody@unknown.io")
    );

    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
  });

  it("rejects requests without a usable email/domain", async () => {
    const res = await ssoInitGet(getRequest("http://localhost:3000/api/auth/sso/init"));
    expect(res.status).toBe(400);
  });

  it("rejects malformed emails", async () => {
    const res = await ssoInitGet(
      getRequest("http://localhost:3000/api/auth/sso/init?email=not-an-email")
    );
    expect(res.status).toBe(400);
  });

  it("maps IdP startup failures to 502", async () => {
    connSpy = spyOn(connectionsModule, "findActiveConnectionByDomain").mockResolvedValue(
      CONNECTION_ROW
    );
    jackSpy = installJacksonMock();
    jacksonMock.authorize = makeAsyncFn(() => {
      throw new Error("idp down");
    });

    const res = await ssoInitGet(
      getRequest("http://localhost:3000/api/auth/sso/init?email=jane@acme.com")
    );
    expect(res.status).toBe(502);
  });
});

describe("SSO ACS callback (/api/auth/sso/callback) — The SAML Validation Test", () => {
  let connSpy: ReturnType<typeof spyOn>;
  let jackSpy: ReturnType<typeof spyOn>;
  let sessionSpy: ReturnType<typeof spyOn>;
  let insertSpy: ReturnType<typeof spyOn>;
  let selectSpy: ReturnType<typeof spyOn>;
  let insertedRows: Record<string, unknown>[];

  let previousApprovals: string | undefined;

  beforeEach(() => {
    previousApprovals = process.env.SSO_VERIFIED_DOMAINS;
    process.env.SSO_VERIFIED_DOMAINS = JSON.stringify({ "acme.com": CONNECTION_ROW.orgId });
    insertedRows = [];
    jackSpy = installJacksonMock();
    // Default: acme.com resolves to the active connection (override per-test)
    connSpy = spyOn(connectionsModule, "findActiveConnectionByDomain").mockResolvedValue(
      CONNECTION_ROW
    );
    // Default: JIT finds no existing user, insert succeeds
    selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [],
        }),
      }),
    })) as never);
    insertSpy = spyOn(db, "insert").mockImplementation((() => ({
      values: (vals: Record<string, unknown>) => {
        insertedRows.push(vals);
        return {
          returning: async () => [
            {
              id: crypto.randomUUID(),
              ...vals,
              createdAt: new Date(),
            },
          ],
          onConflictDoNothing: async () => [],
        };
      },
    })) as never);
    sessionSpy = spyOn(sessionModule, "attachSsoSession").mockImplementation(
      async (_req: NextRequest, res: NextResponse) => {
        res.cookies.set({ name: "better-auth.session_token", value: "signed.test" });
      }
    );
  });

  afterEach(() => {
    if (previousApprovals === undefined) {
      delete process.env.SSO_VERIFIED_DOMAINS;
    } else {
      process.env.SSO_VERIFIED_DOMAINS = previousApprovals;
    }
    connSpy?.mockRestore();
    jackSpy?.mockRestore();
    sessionSpy?.mockRestore();
    insertSpy?.mockRestore();
    selectSpy?.mockRestore();
  });

  it("REJECTS a forged, unsigned SAML response with 401 and never provisions a user", async () => {
    jacksonMock.samlResponse = makeAsyncFn(() => {
      throw new Error("Signature validation failed");
    });

    const body = new URLSearchParams({
      SAMLResponse: btoa("<Assertion><Subject>admin@acme.com</Subject></Assertion>"),
      RelayState: "in-flight-state",
    });
    const req = callbackRequest("http://localhost:3000/api/auth/sso/callback", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    const res = await ssoCallbackPost(req);

    expect([401, 403]).toContain(res.status);
    expect(insertSpy.mock.calls.length).toBe(0);
    expect(res.cookies.get("better-auth.session_token")).toBeUndefined();
  });

  it("requires the initiating browser's SSO cookie before exchanging a code", async () => {
    const res = await ssoCallbackGet(getRequest("http://localhost:3000/api/auth/sso/callback"));

    expect(res.status).toBe(401);
    expect(jacksonMock.token).not.toHaveBeenCalled();
  });

  it("rejects an incomplete verified profile before touching account records", async () => {
    jacksonMock.userInfo = makeAsyncFn(() => ({
      email: "jane@acme.com",
      requested: {},
    }));

    const res = await ssoCallbackGet(
      callbackRequest("http://localhost:3000/api/auth/sso/callback")
    );

    expect(res.status).toBe(403);
    expect(selectSpy).not.toHaveBeenCalled();
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("REJECTS a SAML response without RelayState (no server-initiated request)", async () => {
    const body = new URLSearchParams({
      SAMLResponse: btoa("<Assertion>whatever</Assertion>"),
    });
    const req = callbackRequest("http://localhost:3000/api/auth/sso/callback", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    const res = await ssoCallbackPost(req);

    expect(res.status).toBe(401);
    expect(jacksonMock.samlResponse.mock.calls.length).toBe(0);
    expect(insertSpy.mock.calls.length).toBe(0);
  });

  it("mints a session for a valid response from an existing user (no new rows)", async () => {
    selectSpy.mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [EXISTING_USER],
        }),
      }),
    })) as never);

    const body = new URLSearchParams({
      SAMLResponse: btoa("<valid-signed-response/>"),
      RelayState: "in-flight-state",
    });
    const req = callbackRequest("http://localhost:3000/api/auth/sso/callback", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    const res = await ssoCallbackPost(req);

    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("/dashboard");
    expect(res.cookies.get("better-auth.session_token")).toBeDefined();
    // No JIT inserts: user existed; membership conflict no-op still counts as one insert call
    expect(insertedRows.length).toBeLessThanOrEqual(1);
  });

  it.each([
    { emailVerified: false, isSuperAdmin: false },
    { emailVerified: true, isSuperAdmin: true },
  ])("rejects existing accounts without a matching verified SSO domain (%j)", async (flags) => {
    connSpy.mockResolvedValue({ ...CONNECTION_ROW, tenant: "other.com" });
    selectSpy.mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [{ ...EXISTING_USER, ...flags }],
        }),
      }),
    })) as never);

    const res = await ssoCallbackGet(
      callbackRequest("http://localhost:3000/api/auth/sso/callback?code=oidc_code&state=st")
    );

    expect(res.status).toBe(403);
    expect(res.cookies.get("better-auth.session_token")).toBeUndefined();
    expect(selectSpy).not.toHaveBeenCalled();
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("JIT-provisions a new SSO user with synthesized githubId + contributor membership", async () => {
    const body = new URLSearchParams({
      SAMLResponse: btoa("<valid-signed-response/>"),
      RelayState: "in-flight-state",
    });
    const req = callbackRequest("http://localhost:3000/api/auth/sso/callback", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    const res = await ssoCallbackPost(req);

    expect(res.status).toBe(302);
    expect(insertedRows.length).toBe(2);

    const [newUser, membership] = insertedRows;
    expect(newUser.email).toBe("jane@acme.com");
    expect(String(newUser.githubId)).toMatch(/^sso_[0-9a-f-]{36}$/);
    expect(newUser.emailVerified).toBe(true);
    expect(membership.orgId).toBe(CONNECTION_ROW.orgId);
    expect(membership.role).toBe("contributor");
  });

  it("rejects assertions whose email domain has no active connection (403)", async () => {
    connSpy = spyOn(connectionsModule, "findActiveConnectionByDomain").mockResolvedValue(null);

    const body = new URLSearchParams({
      SAMLResponse: btoa("<valid-signed-response/>"),
      RelayState: "in-flight-state",
    });
    const req = callbackRequest("http://localhost:3000/api/auth/sso/callback", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    const res = await ssoCallbackPost(req);

    expect(res.status).toBe(403);
    expect(insertSpy.mock.calls.length).toBe(0);
  });

  it("handles the OIDC GET callback end-to-end", async () => {
    connSpy = spyOn(connectionsModule, "findActiveConnectionByDomain").mockResolvedValue(
      CONNECTION_ROW
    );

    const res = await ssoCallbackGet(
      callbackRequest("http://localhost:3000/api/auth/sso/callback?code=oidc_code&state=st")
    );

    expect(res.status).toBe(302);
    expect(res.cookies.get("better-auth.session_token")).toBeDefined();
  });
});
