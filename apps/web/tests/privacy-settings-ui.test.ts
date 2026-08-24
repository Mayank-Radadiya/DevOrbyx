import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { PrivacySettings } from "../src/components/settings/privacy-settings";
import DataAndPrivacySettingsPage, { generateMetadata } from "../src/app/settings/privacy/page";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "u1111111-1111-4111-8111-111111111111";

describe("Privacy & Data Portability UI Suite (Task 126)", () => {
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

  describe("<PrivacySettings /> Component", () => {
    const mockUser = {
      id: testUserId,
      email: "privacy-tester@devorbit.internal",
      githubUsername: "privacytester",
    };

    it("renders the Data Export card with GDPR/CCPA portability information", () => {
      const html = renderToString(React.createElement(PrivacySettings, { user: mockUser }));

      expect(html).toContain("Export Your Platform Data");
      expect(html).toContain("GDPR (Article 20)");
      expect(html).toContain("export.json");
      expect(html).toContain("24 hours");
      expect(html).toContain("Request Data Export");
    });

    it("renders the Danger Zone with permanent account deletion controls", () => {
      const html = renderToString(React.createElement(PrivacySettings, { user: mockUser }));

      expect(html).toContain("Danger Zone: Delete Account");
      expect(html).toContain("Right to be Forgotten");
      expect(html).toContain("GDPR Article 17");
      expect(html).toContain("sole owner");
      expect(html).toContain("Delete Account");
    });
  });

  describe("Server Page Component (<DataAndPrivacySettingsPage />)", () => {
    it("generates compliant page metadata", async () => {
      const meta = await generateMetadata();
      expect(meta.title).toContain("Data & Privacy");
      expect(meta.title).toContain("DevOrbit");
      expect(meta.description).toContain("GDPR/CCPA");
    });

    it("renders the Data & Privacy settings page with global tabs", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: {
            id: testUserId,
            email: "privacy-tester@devorbit.internal",
            name: "privacytester",
          },
          session: {
            id: "sess_123",
            userId: testUserId,
          },
        })
      );

      activeSpies.push(
        spyOn(db, "select").mockImplementation((() => ({
          from: () => ({
            where: () => ({
              limit: () =>
                Promise.resolve([
                  {
                    id: testUserId,
                    githubUsername: "privacytester",
                    email: "privacy-tester@devorbit.internal",
                  },
                ]),
            }),
          }),
        })) as any)
      );

      const pageElement = await DataAndPrivacySettingsPage();
      const html = renderToString(pageElement);

      expect(html).toContain("Data &amp; Privacy");
      expect(html).toContain("Personal Settings");
      expect(html).toContain("Profile &amp; Preferences");
      expect(html).toContain("Personal Access Tokens");
      expect(html).toContain("Export Your Platform Data");
      expect(html).toContain("Danger Zone: Delete Account");
    });

    it("redirects unauthenticated users to sign-in page", async () => {
      activeSpies.push(spyOn(authApi, "getSession").mockResolvedValue(null));

      let redirectedTo = "";
      activeSpies.push(
        spyOn(navigation, "redirect").mockImplementation(((url: string) => {
          redirectedTo = url;
          throw new Error(`NEXT_REDIRECT: ${url}`);
        }) as unknown as typeof navigation.redirect)
      );

      try {
        await DataAndPrivacySettingsPage();
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedTo).toBe("/sign-in?callbackUrl=/settings/privacy");
    });
  });
});
