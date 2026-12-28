import { describe, expect, it } from "bun:test";
import nextConfig from "../next.config";

type HeaderEntry = { key: string; value: string };

async function getHeaderMap(nodeEnv: string): Promise<Map<string, string>> {
  const original = process.env.NODE_ENV;
  (process.env as Record<string, string | undefined>).NODE_ENV = nodeEnv;
  try {
    const rules = (await nextConfig.headers?.()) as Array<{
      source: string;
      headers: HeaderEntry[];
    }>;
    expect(rules).toHaveLength(1);
    const [rule] = rules;
    // Next.js route `source` patterns match the literal path segments; the
    // "/(.*)" wildcard is what applies these headers to every route.
    expect(rule.source).toBe("/(.*)");
    return new Map(rule.headers.map((h) => [h.key, h.value]));
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = original;
  }
}

function directiveValue(csp: string, directive: string): string[] {
  const entry = csp
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.startsWith(`${directive} `));
  if (!entry) return [];
  return entry.split(/\s+/).slice(1);
}

describe("security headers config", () => {
  it("applies the standard security headers to all routes", async () => {
    const headers = await getHeaderMap("production");

    expect(headers.get("X-DNS-Prefetch-Control")).toBe("on");
    expect(headers.get("Strict-Transport-Security")).toBe(
      "max-age=63072000; includeSubDomains; preload"
    );
    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Referrer-Policy")).toBe("origin-when-cross-origin");
    expect(headers.get("Permissions-Policy")).toBe("camera=(), microphone=(), geolocation=()");
  });

  it("builds a CSP allowing Stripe and GitHub avatars only", async () => {
    const headers = await getHeaderMap("production");
    const csp = headers.get("Content-Security-Policy");
    expect(csp).toBeDefined();

    expect(directiveValue(csp!, "default-src")).toEqual(["'self'"]);
    expect(directiveValue(csp!, "script-src")).toContain("'self'");
    expect(directiveValue(csp!, "script-src")).toContain("https://js.stripe.com");
    expect(directiveValue(csp!, "style-src")).toContain("'unsafe-inline'");
    expect(directiveValue(csp!, "img-src")).toContain("data:");
    expect(directiveValue(csp!, "img-src")).toContain("https://avatars.githubusercontent.com");
    expect(directiveValue(csp!, "connect-src")).toEqual([
      "'self'",
      "https://api.stripe.com",
      "https://*.ingest.sentry.io",
      "https://*.ingest.us.sentry.io",
      "https://*.sentry.io",
    ]);
    expect(directiveValue(csp!, "object-src")).toEqual(["'none'"]);
  });

  it("blocks embedding and inline event handlers while retaining required sources", async () => {
    const previous = process.env.NEXT_PUBLIC_SSE_URL;
    process.env.NEXT_PUBLIC_SSE_URL = "https://relay.example.test";
    try {
      const csp = (await getHeaderMap("production")).get("Content-Security-Policy")!;
      expect(directiveValue(csp, "frame-ancestors")).toEqual(["'none'"]);
      expect(directiveValue(csp, "frame-src")).toEqual(["https://js.stripe.com"]);
      expect(directiveValue(csp, "script-src-attr")).toEqual(["'none'"]);
      expect(directiveValue(csp, "script-src")).toEqual([
        "'self'",
        "https://js.stripe.com",
        "'unsafe-inline'",
      ]);
      expect(directiveValue(csp, "base-uri")).toEqual(["'self'"]);
      expect(directiveValue(csp, "form-action")).toEqual(["'self'"]);
      expect(directiveValue(csp, "img-src")).toEqual([
        "'self'",
        "data:",
        "https://avatars.githubusercontent.com",
      ]);
      expect(directiveValue(csp, "connect-src")).toContain("https://relay.example.test");
    } finally {
      if (previous === undefined) delete process.env.NEXT_PUBLIC_SSE_URL;
      else process.env.NEXT_PUBLIC_SSE_URL = previous;
    }
  });

  it("adds unsafe-eval only in development", async () => {
    const prodCsp = (await getHeaderMap("production")).get("Content-Security-Policy")!;
    const devCsp = (await getHeaderMap("development")).get("Content-Security-Policy")!;

    expect(directiveValue(prodCsp, "script-src")).not.toContain("'unsafe-eval'");
    expect(directiveValue(devCsp, "script-src")).toContain("'unsafe-eval'");
    // Both branches keep the inline scripts Next.js prerendered HTML needs.
    expect(directiveValue(devCsp, "script-src")).toContain("'unsafe-inline'");
  });

  it("keeps HSTS and upgrade-insecure-requests out of development", async () => {
    // WebKit enforces both directives over plain http://localhost, which
    // upgrades dev-server subresources to https and breaks hydration.
    const prod = await getHeaderMap("production");
    const dev = await getHeaderMap("development");

    expect(prod.get("Strict-Transport-Security")).toBeDefined();
    expect(dev.get("Strict-Transport-Security")).toBeUndefined();
    expect(prod.get("Content-Security-Policy")).toContain("upgrade-insecure-requests");
    expect(dev.get("Content-Security-Policy")).not.toContain("upgrade-insecure-requests");
  });
});
