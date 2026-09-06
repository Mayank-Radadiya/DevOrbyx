import type { MetadataRoute } from "next";

/**
 * Search Engine Crawl Directives (Task 108).
 *
 * Dynamically generates robots.txt rules that Allow: / for public surface area
 * (marketing, pricing, developer docs, status) while explicitly Disallowing protected
 * app shells (/dashboard, /admin, /settings, /api) to protect tenant privacy and indexing integrity.
 */
export default function robots(): MetadataRoute.Robots {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : process.env.NODE_ENV === "production"
        ? "https://app.devorbit.io"
        : "http://localhost:3000");

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/dashboard",
          "/dashboard/",
          "/admin",
          "/admin/",
          "/settings",
          "/settings/",
          "/api",
          "/api/",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
