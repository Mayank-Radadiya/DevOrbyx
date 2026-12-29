import { readdirSync } from "node:fs";
import { join, sep } from "node:path";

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

/** Builds a filesystem route manifest without loading application modules. */
export function readRouteManifest(appDirectory: string, publicDirectory: string) {
  const routes: Route[] = readdirSync(appDirectory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && (routeFile.test(entry.name) || metadataFile.test(entry.name)))
    .flatMap(({ name, parentPath }) => {
      const relative = parentPath === appDirectory ? "" : parentPath.slice(appDirectory.length + 1);
      const segments = relative.split(sep).filter(Boolean);
      // Private and intercepted routes don't define standalone destinations.
      if (segments.some((segment) => segment.startsWith("_") || /^\(\.+\)/.test(segment))) return [];
      const publicSegments = segments.filter((segment) => !segment.startsWith("(") && !segment.startsWith("@"));
      if (metadataFile.test(name)) {
        const [key] = name.split(".");
        publicSegments.push({ robots: "robots.txt", sitemap: "sitemap.xml", manifest: "manifest.webmanifest" }[key] ?? key);
      }
      return [{ pattern: routePattern(publicSegments), service: name.startsWith("route.") ||
        publicSegments.some((segment) => segment.startsWith("[")) }];
    });

  const assets = new Set(readdirSync(publicDirectory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map(({ name, parentPath }) => `/${join(parentPath.slice(publicDirectory.length), name).split(sep).filter(Boolean).map(encodeURIComponent).join("/")}`));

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
