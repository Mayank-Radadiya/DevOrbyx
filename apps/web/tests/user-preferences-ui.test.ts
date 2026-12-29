import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { auth } from "../src/lib/auth";
import * as authClient from "../src/lib/auth-client";
import { db } from "../src/db";
import { ProfileForm } from "../src/components/settings/profile-form";
import { NotificationPreferences } from "../src/components/settings/notification-preferences";
import { UserNav } from "../src/components/settings/user-nav";
import SettingsLayout from "../src/app/settings/layout";
import UserProfileSettingsPage, { generateMetadata } from "../src/app/settings/profile/page";
import { DEFAULT_USER_PREFERENCES } from "../src/lib/validations/user-preferences";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  where: (condition?: unknown) => MockDbChain;
  limit: (n: number) => Promise<unknown[]>;
};
type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
  update: (table?: unknown) => {
    set: (values: unknown) => {
      where: (condition: unknown) => {
        returning: (fields?: unknown) => Promise<unknown[]>;
      };
    };
  };
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "u1111111-1111-4111-8111-111111111111";

describe("Task 84: User Profile & Notification Preferences UI Suite", () => {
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

  describe("Personal Information Section (<ProfileForm />)", () => {
    it("renders user avatar, display name, and read-only email address", () => {
      const html = renderToString(
        React.createElement(ProfileForm, {
          user: {
            id: testUserId,
            name: "Alex Dev",
            githubUsername: "alexdev",
            email: "alex@devorbit.internal",
            avatarUrl: "https://github.com/alexdev.png",
          },
        })
      );

      expect(html).toContain("Personal Information");
      expect(html).toContain("alex@devorbit.internal");
      expect(html).toContain("Alex Dev");
      expect(html).toContain("Read-only");
      expect(html).toContain("Managed by your external GitHub OAuth provider");
      expect(html).toContain("Save Changes");
    });

    it("renders fallback initials when avatarUrl is missing", () => {
      const html = renderToString(
        React.createElement(ProfileForm, {
          user: {
            name: "Taylor Swift",
            email: "taylor@devorbit.internal",
            avatarUrl: null,
          },
        })
      );

      expect(html).toContain("TS");
    });

    it("ensures email input is readOnly and disabled to prevent unauthorized client modifications", () => {
      const html = renderToString(
        React.createElement(ProfileForm, {
          user: {
            name: "Security Lead",
            email: "security@company.com",
          },
        })
      );

      expect(html).toContain('id="email-address"');
      expect(html).toContain("security@company.com");
      expect(html).toContain("disabled");
    });
  });

  describe("Notification Preferences & Smart Interaction (<NotificationPreferences />)", () => {
    it("initializes cleanly with default fallback preferences when no initial preferences are provided", () => {
      const html = renderToString(React.createElement(NotificationPreferences));

      expect(html).toContain("Notification Channels &amp; Delivery");
      expect(html).toContain("Enable In-App Notifications");
      expect(html).toContain("Enable Email Notifications");
      expect(html).toContain("Notify on AI PR Reviews");
      expect(html).toContain("Notify on AI Issue Triage");
      expect(html).toContain("Appearance &amp; Theme");
    });

    it("The Master Toggle Test: disables dependent switches when in-app notifications is OFF", () => {
      // 1. When master toggle is ON (true):
      const htmlEnabled = renderToString(
        React.createElement(NotificationPreferences, {
          initialPreferences: {
            enableInAppNotifications: true,
            enableEmailNotifications: true,
            notifyOnAiPrReviews: true,
            notifyOnAiIssueTriage: true,
          },
        })
      );

      expect(htmlEnabled).not.toContain("Requires In-App Notifications");

      // 2. When master toggle is OFF (false):
      const htmlDisabled = renderToString(
        React.createElement(NotificationPreferences, {
          initialPreferences: {
            enableInAppNotifications: false,
            enableEmailNotifications: true,
            notifyOnAiPrReviews: true,
            notifyOnAiIssueTriage: true,
          },
        })
      );

      // The dependent switches MUST be rendered with disabled state in DOM
      expect(htmlDisabled).toContain("Requires In-App Notifications");
      expect(htmlDisabled).toContain("opacity-50 pointer-events-none");
    });

    it("renders appearance and theme options (Light, Dark, System)", () => {
      const html = renderToString(
        React.createElement(NotificationPreferences, {
          initialPreferences: { theme: "dark" },
        })
      );

      expect(html).toContain("Interface Theme");
      expect(html).toContain("Light");
      expect(html).toContain("Dark");
      expect(html).toContain("System");
    });
  });

  describe("Global User Navigation & Header (<UserNav />)", () => {
    it("renders user avatar button in header and contains settings navigation links", () => {
      const html = renderToString(React.createElement(UserNav));
      expect(html).toContain("user-nav-trigger");
    });

    it("renders the same initial avatar even when the client session is already loaded", () => {
      const initialHtml = renderToString(React.createElement(UserNav));
      const sessionSpy = spyOn(authClient, "useSession").mockReturnValue({
        data: { user: { name: "Early Session" } },
        isPending: false,
        error: null,
      } as ReturnType<typeof authClient.useSession>);
      activeSpies.push(sessionSpy);

      expect(renderToString(React.createElement(UserNav))).toBe(initialHtml);
    });
  });

  describe("Server Route Isolation & Layout (/settings/profile)", () => {
    it("generates correct metadata without orgSlug dependency", async () => {
      const meta = await generateMetadata();
      expect(meta.title).toBe("User Settings | Profile & Preferences | DevOrbyx");
      expect(meta.description).toContain("personal developer profile");
    });

    it("SettingsLayout redirects unauthenticated user to /sign-in", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      let redirectedUrl = "";
      const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);
      activeSpies.push(navSpy);

      try {
        await SettingsLayout({ children: React.createElement("div", null, "Protected Content") });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/sign-in?callbackUrl=/settings/profile");
    });

    it("UserProfileSettingsPage redirects unauthenticated user to /sign-in", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      let redirectedUrl = "";
      const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);
      activeSpies.push(navSpy);

      try {
        await UserProfileSettingsPage();
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/sign-in?callbackUrl=/settings/profile");
    });

    it("UserProfileSettingsPage renders successfully for authenticated user", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: {
          id: testUserId,
          name: "Dev Lead",
          email: "lead@devorbit.internal",
          image: "https://avatar.dev/lead.png",
        },
        session: { id: "sess_123", userId: testUserId },
      });
      activeSpies.push(authSpy);

      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        const chain: MockDbChain = {
          from: () => chain,
          where: () => chain,
          limit: async () => [
            {
              id: testUserId,
              githubUsername: "devlead",
              email: "lead@devorbit.internal",
              avatarUrl: "https://avatar.dev/lead.png",
              emailVerified: true,
            },
          ],
        };
        return chain;
      });
      activeSpies.push(dbSpy);

      const pageComponent = await UserProfileSettingsPage();
      const html = renderToString(pageComponent);

      expect(html).toContain("User Profile &amp; Preferences");
      expect(html).toContain("Personal Information");
      expect(html).toContain("Notification Channels &amp; Delivery");
      expect(html).toContain("devlead");
      expect(html).toContain("lead@devorbit.internal");
      expect(html).toContain("Global");
    });
  });

  describe("Fallback Defaults & Data Integrity", () => {
    it("exports complete default preferences with all toggles enabled and system theme", () => {
      expect(DEFAULT_USER_PREFERENCES.theme).toBe("system");
      expect(DEFAULT_USER_PREFERENCES.enableInAppNotifications).toBe(true);
      expect(DEFAULT_USER_PREFERENCES.enableEmailNotifications).toBe(true);
      expect(DEFAULT_USER_PREFERENCES.notifyOnAiPrReviews).toBe(true);
      expect(DEFAULT_USER_PREFERENCES.notifyOnAiIssueTriage).toBe(true);
    });
  });
});
