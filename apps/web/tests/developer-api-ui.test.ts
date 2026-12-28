import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import * as navigation from "next/navigation";
import DeveloperApiPage, { metadata } from "../src/app/developers/api/page";
import { AuthGuide } from "../src/components/developers/auth-guide";
import { SwaggerViewer } from "../src/components/developers/swagger-viewer";

describe("Task 100: Developer API Reference Page & Components (/developers/api)", () => {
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

    const pathnameSpy = spyOn(navigation, "usePathname").mockReturnValue("/developers/api");
    activeSpies.push(pathnameSpy);
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  it("exports valid SEO metadata and OpenGraph tags", () => {
    expect(metadata).toBeDefined();
    expect(metadata.title).toContain("Developer API Reference");
    expect(metadata.title).toContain("OpenAPI");
    expect(metadata.description).toContain("Personal Access Token");
    expect(metadata.openGraph?.title).toContain("DevOrbyx Developer API Reference");
  });

  it("renders the developer API page structure successfully with navigation and sections", () => {
    const html = renderToString(React.createElement(DeveloperApiPage));

    expect(html).toContain("developer-api-page");
    expect(html).toContain("Developer API Reference");
    expect(html).toContain("OpenAPI 3.0.3");
    expect(html).toContain("auth-guide-section");
    expect(html).toContain("api-reference");
    expect(html).toContain("openapi.yaml");
    expect(html).toContain("/settings/tokens");
  });

  it("validates AuthGuide component structure, token format, curl example, and link to /settings/tokens", () => {
    const html = renderToString(React.createElement(AuthGuide));

    // Section title & identifier
    expect(html).toContain("auth-guide-section");
    expect(html).toContain("Authentication");

    // Token format instruction
    expect(html).toContain("do_pat_");
    expect(html).toContain("Bearer");

    // Code examples
    expect(html).toContain("curl");
    expect(html).toContain("Authorization: Bearer");
    expect(html).toContain("https://api.devorbit.dev/api/orgs/");

    // Link to Personal Access Tokens settings
    expect(html).toContain('href="/settings/tokens"');
    expect(html).toContain("Generate Personal Access Token");
  });

  it("validates SwaggerViewer component renders container, toolbar, and spec links", () => {
    const html = renderToString(React.createElement(SwaggerViewer, { specUrl: "/openapi.yaml" }));

    expect(html).toContain("swagger-viewer-container");
    expect(html).toContain("Interactive API Explorer");
    expect(html).toContain("OAS 3.0.3");
    expect(html).toContain("Download Spec");
    expect(html).toContain("Raw YAML");
    expect(html).toContain("/openapi.yaml");
    expect(html).toContain("swagger-loading-skeleton");
  });
});
