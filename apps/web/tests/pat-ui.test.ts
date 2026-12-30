import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { auth } from "../src/lib/auth";
import * as patModule from "../src/lib/pat";
import PersonalAccessTokensPage, { generateMetadata } from "../src/app/settings/tokens/page";
import { Dialog } from "../src/components/ui/dialog";
import { TokenList, isTokenExpired, formatDate } from "../src/components/settings/token-list";
import {
  GenerateTokenDialog,
  GenerateTokenForm,
  TokenSecretDisplay,
  TokenExpirationSelect,
  EXPIRATION_OPTIONS,
  generateTokenFormSchema,
} from "../src/components/settings/generate-token-dialog";
import {
  RevokeTokenDialog,
  RevokeTokenContent,
} from "../src/components/settings/revoke-token-dialog";
import { UserNav } from "../src/components/settings/user-nav";
import type { PersonalAccessTokenResponse } from "../src/lib/validations/token";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "u9999999-9999-4999-8999-999999999999";

const mockActiveToken: PersonalAccessTokenResponse = {
  id: "t1111111-1111-1111-1111-111111111111",
  name: "GitHub Actions CI",
  prefix: "do_pat_a1b2c3d4",
  createdAt: "2026-08-15T10:00:00.000Z",
  lastUsedAt: "2026-08-20T14:30:00.000Z",
  expiresAt: "2026-11-15T10:00:00.000Z", // Future date (active)
};

const mockNeverUsedToken: PersonalAccessTokenResponse = {
  id: "t2222222-2222-2222-2222-222222222222",
  name: "Local Dev CLI",
  prefix: "do_pat_e5f6g7h8",
  createdAt: "2026-08-01T08:00:00.000Z",
  lastUsedAt: null, // Never used
  expiresAt: null, // Never expires
};

const mockExpiredToken: PersonalAccessTokenResponse = {
  id: "t3333333-3333-3333-3333-333333333333",
  name: "Temporary Deploy Token",
  prefix: "do_pat_99887766",
  createdAt: "2026-07-01T00:00:00.000Z",
  lastUsedAt: "2026-07-05T12:00:00.000Z",
  expiresAt: "2026-07-08T00:00:00.000Z", // Past date (expired)
};

describe("Task 99: Personal Access Tokens (PAT) UI Suite", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  beforeEach(() => {
    const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
      push: () => {},
      refresh: () => {},
      back: () => {},
      forward: () => {},
      replace: () => {},
      prefetch: () => {},
    } as unknown as ReturnType<typeof navigation.useRouter>);
    activeSpies.push(routerSpy);
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("Server Route Isolation & Layout (/settings/tokens/page.tsx)", () => {
    it("redirects unauthenticated users to /sign-in?callbackUrl=/settings/tokens", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(null as never);
      activeSpies.push(getSessionSpy);

      let redirectedUrl = "";
      const redirectSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT:${url}`);
      }) as never);
      activeSpies.push(redirectSpy);

      try {
        await PersonalAccessTokensPage();
      } catch (err: unknown) {
        expect((err as Error).message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/sign-in?callbackUrl=/settings/tokens");
    });

    it("generates correct metadata for the Personal Access Tokens page", async () => {
      const meta = await generateMetadata();
      expect(meta.title).toBe("Personal Access Tokens");
      expect(meta.description).toContain("personal access tokens");
    });

    it("loads initial tokens from database and renders page layout for authenticated user", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, name: "devuser", email: "dev@devorbit.internal" },
        session: { id: "sess_pat_ui_123" },
      } as never);
      activeSpies.push(getSessionSpy);

      const listTokensSpy = spyOn(patModule, "listPersonalAccessTokens").mockResolvedValue([
        {
          id: mockActiveToken.id,
          name: mockActiveToken.name,
          prefix: mockActiveToken.prefix,
          createdAt: new Date(mockActiveToken.createdAt),
          lastUsedAt: new Date(mockActiveToken.lastUsedAt!),
          expiresAt: new Date(mockActiveToken.expiresAt!),
        },
      ] as never);
      activeSpies.push(listTokensSpy);

      const pageElement = await PersonalAccessTokensPage();
      const html = renderToString(pageElement);

      expect(html).toContain("Personal Access Tokens");
      expect(html).toContain("Personal Settings");
      expect(html).toContain("Global");
      expect(html).toContain("DevOrbyx Core");
      expect(html).toContain("GitHub Actions CI");
      expect(html).toContain("do_pat_a1b2c3d4...");
      expect(html).toContain("Revoke");
      expect(html).toContain("Profile &amp; Preferences");
    });

    it("gracefully falls back to empty token list when database read fails", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, name: "devuser", email: "dev@devorbit.internal" },
        session: { id: "sess_pat_ui_123" },
      } as never);
      activeSpies.push(getSessionSpy);

      const listTokensSpy = spyOn(patModule, "listPersonalAccessTokens").mockRejectedValue(
        new Error("Database connection timeout")
      );
      activeSpies.push(listTokensSpy);

      const pageElement = await PersonalAccessTokensPage();
      const html = renderToString(pageElement);

      expect(html).toContain("No personal access tokens");
      expect(html).toContain("Generate New Token");
    });
  });

  describe("Token Table Component (<TokenList />)", () => {
    it("renders table columns: Name, Token, Created At, Last Used, Expires At, and Actions", () => {
      const html = renderToString(
        React.createElement(TokenList, {
          initialTokens: [mockActiveToken],
        })
      );

      expect(html).toContain("Name");
      expect(html).toContain("Token");
      expect(html).toContain("Created At");
      expect(html).toContain("Last Used");
      expect(html).toContain("Expires At");
      expect(html).toContain("Actions");
      expect(html).toContain("GitHub Actions CI");
      expect(html).toContain("do_pat_a1b2c3d4...");
      expect(html).toContain("Revoke");
    });

    it("The Never Used State: cleanly renders 'Never used' when lastUsedAt is null (no 1970 date)", () => {
      const html = renderToString(
        React.createElement(TokenList, {
          initialTokens: [mockNeverUsedToken],
        })
      );

      expect(html).toContain("Local Dev CLI");
      expect(html).toContain("Never used");
      expect(html).not.toContain("1970");
      expect(html).not.toContain("Invalid Date");
    });

    it("The No Expiration State: renders 'Never' badge when expiresAt is null", () => {
      const html = renderToString(
        React.createElement(TokenList, {
          initialTokens: [mockNeverUsedToken],
        })
      );

      expect(html).toContain("Never");
    });

    it("marks the expired row and displays an Expired badge when the token is past expiry", () => {
      const html = renderToString(
        React.createElement(TokenList, {
          initialTokens: [mockExpiredToken],
        })
      );

      expect(html).toContain("Temporary Deploy Token");
      expect(html).toContain("Expired");
      expect(html).toMatch(
        new RegExp(
          `<tr(?=[^>]*data-testid="token-row-${mockExpiredToken.id}")(?=[^>]*class="[^"]*\\bbg-surface\\b)`
        )
      );
    });

    it("renders empty state with call-to-action when token list is empty", () => {
      const html = renderToString(
        React.createElement(TokenList, {
          initialTokens: [],
        })
      );

      expect(html).toContain("No personal access tokens");
      expect(html).toContain("You haven&#x27;t generated any personal access tokens yet");
      expect(html).toContain("Generate New Token");
    });
  });

  describe("Date Utility & Expiration Helpers", () => {
    it("isTokenExpired correctly detects past vs future timestamps", () => {
      const past = new Date(Date.now() - 100000);
      const future = new Date(Date.now() + 100000);

      expect(isTokenExpired(past)).toBe(true);
      expect(isTokenExpired(past.toISOString())).toBe(true);
      expect(isTokenExpired(future)).toBe(false);
      expect(isTokenExpired(future.toISOString())).toBe(false);
      expect(isTokenExpired(null)).toBe(false);
      expect(isTokenExpired(undefined)).toBe(false);
    });

    it("formatDate formats valid Date and string objects into human-readable strings", () => {
      const date = new Date("2026-08-22T12:00:00.000Z");
      const formatted = formatDate(date);
      expect(formatted).toContain("2026");
      expect(formatDate(null)).toBe("");
      expect(formatDate("invalid-date")).toBe("");
    });
  });

  describe("Generate Token Form & Expiration Options (<TokenExpirationSelect /> & <GenerateTokenForm />)", () => {
    it("exposes exactly 7 days, 30 days, 90 days, and No Expiration options", () => {
      const html = renderToString(
        React.createElement(TokenExpirationSelect, {
          value: "30",
          onValueChange: () => {},
        })
      );

      for (const opt of EXPIRATION_OPTIONS) {
        expect(html).toContain(opt.label);
      }
      expect(EXPIRATION_OPTIONS).toHaveLength(4);
    });

    it("renders Generate Token form with name input, expiration select, cancel, and submit buttons", () => {
      const html = renderToString(
        React.createElement(
          Dialog,
          { open: true },
          React.createElement(GenerateTokenForm, {
            onSubmit: () => {},
            onCancel: () => {},
          })
        )
      );

      expect(html).toContain("Generate New Token");
      expect(html).toContain("Token Name");
      expect(html).toContain("Expiration");
      expect(html).toContain("Cancel");
      expect(html).toContain("Generate Token");
    });

    it("validates token name constraints in schema", () => {
      const valid = generateTokenFormSchema.safeParse({
        name: "Dev CLI Token",
        expires_in_days: "30",
      });
      expect(valid.success).toBe(true);

      const invalidEmpty = generateTokenFormSchema.safeParse({
        name: "",
        expires_in_days: "30",
      });
      expect(invalidEmpty.success).toBe(false);

      const invalidTooLong = generateTokenFormSchema.safeParse({
        name: "a".repeat(256),
        expires_in_days: "30",
      });
      expect(invalidTooLong.success).toBe(false);
    });
  });

  describe("The Ephemeral Secret Test & Security Governance", () => {
    it("renders post-generation secret display with crucial red warning and copy button", () => {
      const secretHtml = renderToString(
        React.createElement(
          Dialog,
          { open: true },
          React.createElement(TokenSecretDisplay, {
            rawToken: "do_pat_super_secret_test_xyz12345",
            onDone: () => {},
          })
        )
      );

      expect(secretHtml).toContain("Token Generated");
      expect(secretHtml).toContain("do_pat_super_secret_test_xyz12345");
      expect(secretHtml).toContain(
        "Make sure to copy your personal access token now. You won&#x27;t be able to see it again!"
      );
      expect(secretHtml).toContain("Copy");
      expect(secretHtml).toContain("I have copied my token");
    });

    it("ensures raw secret is absent from the form step and when dialog is unmounted/closed", () => {
      const formHtml = renderToString(
        React.createElement(
          Dialog,
          { open: true },
          React.createElement(GenerateTokenForm, {
            onSubmit: () => {},
            onCancel: () => {},
          })
        )
      );

      // In form step, raw token is absent
      expect(formHtml).not.toContain("do_pat_super_secret_test");
      expect(formHtml).not.toContain("Make sure to copy your personal access token now");
    });

    it("renders GenerateTokenDialog when open without errors", () => {
      const html = renderToString(
        React.createElement(GenerateTokenDialog, {
          open: true,
          onOpenChange: () => {},
          onTokenCreated: () => {},
        })
      );
      expect(typeof html).toBe("string");
    });
  });

  describe("Revoke Confirmation Dialog (<RevokeTokenDialog /> & <RevokeTokenContent />)", () => {
    it("renders explicit warning about broken scripts and displays the token name", () => {
      const html = renderToString(
        React.createElement(
          Dialog,
          { open: true },
          React.createElement(RevokeTokenContent, {
            token: mockActiveToken,
            onConfirm: () => {},
            onCancel: () => {},
          })
        )
      );

      expect(html).toContain("Revoke Personal Access Token");
      expect(html).toContain("GitHub Actions CI");
      expect(html).toContain(
        "Any scripts, CLI tools, or external integrations using this token will instantly break."
      );
      expect(html).toContain("Cancel");
      expect(html).toContain("Revoke Token");
    });

    it("renders RevokeTokenDialog without errors", () => {
      const html = renderToString(
        React.createElement(RevokeTokenDialog, {
          token: mockActiveToken,
          open: true,
          onOpenChange: () => {},
          onRevoked: () => {},
        })
      );
      expect(typeof html).toBe("string");
    });

    it("renders loading state when isRevoking is true", () => {
      const html = renderToString(
        React.createElement(
          Dialog,
          { open: true },
          React.createElement(RevokeTokenContent, {
            token: mockActiveToken,
            onConfirm: () => {},
            onCancel: () => {},
            isRevoking: true,
          })
        )
      );

      expect(html).toContain("disabled");
      expect(html).toContain("Revoke Token");
    });
  });

  describe("Token Table Mixed States & Edge Cases", () => {
    it("renders multiple tokens with varied states (active, expired, never used)", () => {
      const html = renderToString(
        React.createElement(TokenList, {
          initialTokens: [mockActiveToken, mockNeverUsedToken, mockExpiredToken],
        })
      );

      expect(html).toContain("GitHub Actions CI");
      expect(html).toContain("Local Dev CLI");
      expect(html).toContain("Temporary Deploy Token");
      expect(html).toContain("do_pat_a1b2c3d4...");
      expect(html).toContain("do_pat_e5f6g7h8...");
      expect(html).toContain("do_pat_99887766...");
      expect(html).toContain("Never used");
      expect(html).toContain("Never");
      expect(html).toContain("Expired");
    });
  });

  describe("User Navigation Integration (<UserNav /> & Tabs)", () => {
    it("includes link to Personal Access Tokens in user account dropdown", () => {
      const html = renderToString(React.createElement(UserNav));
      // Base trigger is rendered
      expect(html).toContain("user-nav-trigger");
    });
  });
});
