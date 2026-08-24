import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as ssoConnectionsModule from "../src/lib/sso/connections";
import { assertSsoNotEnforced, SSO_REQUIRED_MESSAGE } from "../src/lib/sso/enforcement";

const enforcedSpy = () => spyOn(ssoConnectionsModule, "isSsoEnforcedForEmail");
let spy: ReturnType<typeof enforcedSpy>;

describe("Task 116: SSO domain enforcement", () => {
  beforeEach(() => {
    spy = enforcedSpy();
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it("blocks sign-in with 403 APIError when the email domain enforces SSO", async () => {
    spy.mockResolvedValue(true);

    let caught: unknown = null;
    try {
      await assertSsoNotEnforced("alice@acme.com");
    } catch (error) {
      caught = error;
    }

    expect(caught).not.toBeNull();
    const apiError = caught as { status?: number | string; message?: string };
    expect(apiError.status).toBe("FORBIDDEN");
    expect(apiError.message).toContain("SSO");
  });

  it("allows standard login when enforcement is off (toggle restores normal login)", async () => {
    spy.mockResolvedValue(false);

    await assertSsoNotEnforced("alice@acme.com");

    expect(spy).toHaveBeenCalledWith("alice@acme.com");
  });

  it("allows login for domains without any SSO connection", async () => {
    spy.mockResolvedValue(false);

    await expect(assertSsoNotEnforced("bob@unmanaged.io")).resolves.toBeUndefined();
  });

  it("exposes a user-facing message pointing at the corporate IdP", () => {
    expect(SSO_REQUIRED_MESSAGE).toMatch(/identity provider|single sign-on/i);
  });
});
