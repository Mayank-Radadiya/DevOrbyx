import { readdirSync } from "node:fs";
import { join } from "node:path";

type Route = { pattern: RegExp; service: boolean };
const routeFile = /^(page|route)\.[jt]sx?$/;
const metadataFile = /^(robots|sitemap|manifest)\.[jt]sx?$/;
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function routePattern(segments: string[]) {
  const path = segments.map((segment) => {
    if (segment.startsWith("[[...")) return "(?:/[^/]+)*";
    if (segment.startsWith("[...")) return "(?:/[^/]+)+";
    if (segment.startsWith("[")) return "/[^/]+";
    return `/${escapeRegExp(segment)}`;
  }).join("");
  return new RegExp(`^${path}/?$`);
}

function* files(directory: string, segments: string[] = []): Generator<{ name: string; segments: string[] }> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) yield* files(join(directory, entry.name), [...segments, entry.name]);
    if (entry.isFile()) yield { name: entry.name, segments };
  }
}

/** Builds a filesystem route manifest without loading application modules. */
export function readRouteManifest(appDirectory: string, publicDirectory: string) {
  const routes: Route[] = [];
  // Carry directory segments through the walk so nested App Router paths do not
  // depend on the runtime's recursive Dirent parent paths.
  for (const { name, segments } of files(appDirectory)) {
    if (!routeFile.test(name) && !metadataFile.test(name)) continue;
    // Private and intercepted routes don't define standalone destinations.
    if (segments.some((segment) => segment.startsWith("_") || /^\(\.+\)/.test(segment))) continue;
    const publicSegments = segments.filter((segment) => !segment.startsWith("(") && !segment.startsWith("@"));
    if (metadataFile.test(name)) {
      const [key] = name.split(".");
      publicSegments.push({ robots: "robots.txt", sitemap: "sitemap.xml", manifest: "manifest.webmanifest" }[key] ?? key);
    }
    routes.push({ pattern: routePattern(publicSegments), service: name.startsWith("route.") ||
      publicSegments.some((segment) => segment.startsWith("[")) });
  }

  const assets = new Set(Array.from(files(publicDirectory),
    ({ name, segments }) => `/${[...segments, name].map(encodeURIComponent).join("/")}`));

  return {
    assets,
    match(pathname: string) {
      if (assets.has(pathname)) return { service: false };
      const pattern = routes.find((route) => route.pattern.test(pathname));
      if (!pattern) return null;
      return { service: pattern.service || /^\/(?:admin|dashboard|settings|onboarding|legal-consent|explore|status|sign-in|developers)(?:\/|$)/.test(pathname) };
    },
  };
}
