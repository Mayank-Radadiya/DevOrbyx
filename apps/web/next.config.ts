import type { NextConfig } from "next";
import path from "path";

/**
 * Task 110 — HTTP security headers + Content Security Policy.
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
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname, "../../"),
  async headers() {
    // Computed per call so tests can exercise both dev and prod branches.
    const isDev = process.env.NODE_ENV === "development";

    const csp = [
      "default-src 'self'",
      `script-src 'self' https://js.stripe.com 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https://avatars.githubusercontent.com",
      "font-src 'self'",
      "frame-src https://js.stripe.com",
      "connect-src 'self' https://api.stripe.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self'",
      "upgrade-insecure-requests",
    ].join("; ");

    return [
      {
        source: "/(.*)",
        headers: [...securityHeaders, { key: "Content-Security-Policy", value: csp }],
      },
    ];
  },
};

export default nextConfig;
