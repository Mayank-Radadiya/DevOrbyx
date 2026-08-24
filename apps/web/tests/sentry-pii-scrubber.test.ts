import { describe, expect, it } from "bun:test";
import {
  scrubSentryEvent,
  FILTERED_VALUE,
  isSensitiveKey,
  scrubData,
} from "../src/lib/sentry-scrubber";

describe("Sentry PII & Sensitive Data Scrubber (Task 121)", () => {
  it("correctly identifies sensitive keys and headers", () => {
    expect(isSensitiveKey("authorization")).toBe(true);
    expect(isSensitiveKey("Authorization")).toBe(true);
    expect(isSensitiveKey("cookie")).toBe(true);
    expect(isSensitiveKey("x-api-key")).toBe(true);
    expect(isSensitiveKey("password")).toBe(true);
    expect(isSensitiveKey("secretToken")).toBe(true);
    expect(isSensitiveKey("clientSecret")).toBe(true);
    expect(isSensitiveKey("publicName")).toBe(false);
  });

  it("scrubs authorization header and session cookies as specified in acceptance criteria", () => {
    const mockEvent = {
      request: {
        headers: {
          authorization: "Bearer do_pat_123",
          "content-type": "application/json",
          "user-agent": "Mozilla/5.0",
        },
        cookies: "session=abc",
      },
    };

    const scrubbed = scrubSentryEvent(mockEvent as any);

    expect(scrubbed).not.toBeNull();
    expect(scrubbed?.request?.headers?.authorization).toBe(FILTERED_VALUE);
    expect(scrubbed?.request?.headers?.["content-type"]).toBe("application/json");
    expect(scrubbed?.request?.headers?.["user-agent"]).toBe("Mozilla/5.0");
    expect((scrubbed?.request as any)?.cookies).toBe(FILTERED_VALUE);
  });

  it("scrubs object cookies", () => {
    const mockEvent = {
      request: {
        cookies: {
          session: "session_secret_token_123",
          theme: "dark",
        },
      },
    };

    const scrubbed = scrubSentryEvent(mockEvent as any);
    expect(scrubbed?.request?.cookies).toEqual({
      session: FILTERED_VALUE,
      theme: FILTERED_VALUE,
    });
  });

  it("scrubs all sensitive HTTP headers regardless of case", () => {
    const mockEvent = {
      request: {
        headers: {
          Authorization: "Bearer token_secret",
          Cookie: "session_id=123",
          "Set-Cookie": "session_id=456",
          "X-Api-Key": "key_abcdef123456",
          "X-Auth-Token": "jwt_token_here",
          "X-Internal-Secret": "internal_secret_value",
          "Proxy-Authorization": "Basic dXNlcjpwYXNz",
          Accept: "application/json",
        },
      },
    };

    const scrubbed = scrubSentryEvent(mockEvent as any);

    expect(scrubbed?.request?.headers?.Authorization).toBe(FILTERED_VALUE);
    expect(scrubbed?.request?.headers?.Cookie).toBe(FILTERED_VALUE);
    expect(scrubbed?.request?.headers?.["Set-Cookie"]).toBe(FILTERED_VALUE);
    expect(scrubbed?.request?.headers?.["X-Api-Key"]).toBe(FILTERED_VALUE);
    expect(scrubbed?.request?.headers?.["X-Auth-Token"]).toBe(FILTERED_VALUE);
    expect(scrubbed?.request?.headers?.["X-Internal-Secret"]).toBe(FILTERED_VALUE);
    expect(scrubbed?.request?.headers?.["Proxy-Authorization"]).toBe(FILTERED_VALUE);
    expect(scrubbed?.request?.headers?.Accept).toBe("application/json");
  });

  it("scrubs sensitive keys from request body data (objects and JSON strings)", () => {
    const mockEvent = {
      request: {
        data: {
          username: "alice",
          password: "SuperSecretPassword123!",
          accessToken: "ghp_1234567890",
          nested: {
            apiKey: "sk-live-12345",
            safeField: "safe value",
          },
        },
      },
    };

    const scrubbed = scrubSentryEvent(mockEvent as any);
    const data = scrubbed?.request?.data as any;

    expect(data.username).toBe("alice");
    expect(data.password).toBe(FILTERED_VALUE);
    expect(data.accessToken).toBe(FILTERED_VALUE);
    expect(data.nested.apiKey).toBe(FILTERED_VALUE);
    expect(data.nested.safeField).toBe("safe value");
  });

  it("scrubs sensitive JSON strings in request.data", () => {
    const rawData = JSON.stringify({
      user: "bob",
      secretToken: "secret_12345",
    });

    const mockEvent = {
      request: {
        data: rawData,
      },
    };

    const scrubbed = scrubSentryEvent(mockEvent as any);
    const parsed = JSON.parse(scrubbed?.request?.data as string);

    expect(parsed.user).toBe("bob");
    expect(parsed.secretToken).toBe(FILTERED_VALUE);
  });

  it("scrubs sensitive keys from extra, contexts, breadcrumbs, and user", () => {
    const mockEvent = {
      extra: {
        dbPassword: "db_password_123",
        queryId: "q_999",
      },
      contexts: {
        auth: {
          jwtSecret: "secret_jwt",
          role: "admin",
        },
      },
      breadcrumbs: [
        {
          category: "auth",
          message: "User logged in",
          data: {
            authToken: "auth_token_xyz",
            status: "success",
          },
        },
      ],
      user: {
        id: "usr_123",
        token: "user_session_token",
      },
    };

    const scrubbed = scrubSentryEvent(mockEvent as any);

    expect(scrubbed?.extra?.dbPassword).toBe(FILTERED_VALUE);
    expect(scrubbed?.extra?.queryId).toBe("q_999");
    expect((scrubbed?.contexts?.auth as any)?.jwtSecret).toBe(FILTERED_VALUE);
    expect((scrubbed?.contexts?.auth as any)?.role).toBe("admin");
    expect(scrubbed?.breadcrumbs?.[0]?.data?.authToken).toBe(FILTERED_VALUE);
    expect(scrubbed?.breadcrumbs?.[0]?.data?.status).toBe("success");
    expect((scrubbed?.user as any)?.token).toBe(FILTERED_VALUE);
    expect(scrubbed?.user?.id).toBe("usr_123");
  });

  it("handles circular references and edge cases without throwing", () => {
    const circularObj: any = { name: "test" };
    circularObj.self = circularObj;

    const scrubbed = scrubData(circularObj);
    expect(scrubbed).toBeDefined();

    expect(scrubSentryEvent(null as any)).toBeNull();
    expect(scrubSentryEvent(undefined as any)).toBeUndefined();
  });
});
