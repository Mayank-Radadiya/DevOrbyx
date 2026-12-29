import type { NextConfig } from "next";
import path from "path";
import { withSentryConfig } from "@sentry/nextjs";
import { assertNonProductionDatabaseIsolation } from "@devorbyx/db/nonprod-db-guard";

// Reject unsafe Vercel database targets before Next.js can prerender pages.
assertNonProductionDatabaseIsolation(process.env);

/**
 * Task 110 & Task 121 — HTTP security headers, Content Security Policy, and Sentry monitoring.
 *
 * Nonce-based CSP (via proxy.ts) is deliberately deferred: it forces dynamic
 * rendering for every page. Until then, script-src keeps 'unsafe-inline'
 * because Next.js prerendered HTML ships inline flight-data/bootstrap scripts
 * that a strict script-src would block. Development additionally needs
 * 'unsafe-eval' for React Fast Refresh/debugging evals.
 */
const securityHeaders = [
  { key: "X-DNS-Prefetch-Control", value: "on" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../../"),
  serverExternalPackages: ["postgres", "ioredis", "@boxyhq/saml-jackson"],
  async headers() {
    // Computed per call so tests can exercise both dev and prod branches.
    const isDev = process.env.NODE_ENV === "development";

    const sseOrigin = process.env.NEXT_PUBLIC_SSE_URL || (isDev ? "http://localhost:4001" : "");
    const connectSources = [
      "'self'",
      "https://api.stripe.com",
      "https://*.ingest.sentry.io",
      "https://*.ingest.us.sentry.io",
      "https://*.sentry.io",
      ...(sseOrigin ? [sseOrigin] : []),
    ];

    const csp = [
      "default-src 'self'",
      `script-src 'self' https://js.stripe.com 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
      // React attaches listeners programmatically. Bootstrap scripts need no HTML event attributes.
      "script-src-attr 'none'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https://avatars.githubusercontent.com",
      "font-src 'self'",
      "frame-src https://js.stripe.com",
      `connect-src ${connectSources.join(" ")}`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      // WebKit honors this directive even on plain http://localhost, upgrading
      // every _next/* subresource to https and killing dev/E2E hydration.
      ...(isDev ? [] : ["upgrade-insecure-requests"]),
    ].join("; ");

    return [
      {
        source: "/(.*)",
        headers: [
          // Same localhost problem as above: WebKit applies HSTS received over
          // http and then refuses to load http subresources.
          ...securityHeaders.filter((h) => !(isDev && h.key === "Strict-Transport-Security")),
          { key: "Content-Security-Policy", value: csp },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  // Upload source maps to Sentry during CI/CD deployment when auth credentials exist
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,

  // Suppress verbose logs in local development
  silent: !process.env.CI,

  // Upload larger set of source maps for wider client debugging
  widenClientFileUpload: true,

  // Automatically delete source maps after upload so source code is not exposed publicly in production
  sourcemaps: {
    deleteSourcemapsAfterUpload: true,
  },
});
