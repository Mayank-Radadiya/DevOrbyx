import { previewScreens, type PreviewRead, type PreviewSelection } from "./manifest";
import { previewHref, previewPath } from "./preview-url";
import { workspaceName, workspaceSlug } from "./fixture-data";

interface PreviewRuntime {
  path: string;
  reads: Record<string, PreviewRead>;
  links: [string, string][];
}

// This bootstrap is serialized into the preview HTML. Keep its dependencies in config.
function installPreviewRuntime({ path, reads, links }: PreviewRuntime) {
  const isPreview = (url: URL) => url.origin === location.origin &&
    url.pathname.replace(/\/$/, "") === path;
  if (!isPreview(new URL(location.href))) return;

  // Keep Bun's server-only fetch extensions out of the browser override.
  const browser: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> } = window;
  const nativeFetch = browser.fetch.bind(window);
  const root = document.documentElement;
  let pending = 0;
  root.dataset.previewReads = "0";
  browser.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (!isPreview(new URL(location.href))) return nativeFetch(request);
    if (request.signal.aborted) throw request.signal.reason;

    const read = request.method === "GET" || request.method === "HEAD";
    if (!read) return Response.json({ error: "Preview writes are disabled." }, { status: 405 });
    if (isPreview(url)) return nativeFetch(request);

    const key = url.pathname + url.search;
    const hasFixture = (url.origin === location.origin || key === "/api/auth/get-session") &&
      Object.hasOwn(reads, key);
    if (!hasFixture) return Response.json({ error: "No preview response is registered." }, { status: 404 });

    root.dataset.previewReads = String(++pending);
    // Keep the read in flight through the next client commit.
    requestAnimationFrame(() => { root.dataset.previewReads = String(--pending); });
    const { body, status = 200 } = reads[key];
    return request.method === "HEAD" || status === 204 ? new Response(null, { status }) : Response.json(body, { status });
  };

  const destinations = new Map(links);
  function routePreviewLink(event: MouseEvent) {
    if (!(event.target instanceof Element)) return;
    const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
    if (!anchor) return;
    const url = new URL(anchor.href, location.href);
    if (url.origin !== location.origin) return;
    if (isPreview(url)) {
      if (url.search === location.search || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      location.assign(url);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const target = destinations.get(url.pathname + url.search);
    if (target) {
      location.assign(target + url.hash);
    } else {
      const status = document.getElementById("preview-navigation-status");
      if (status) status.textContent = "This destination has no registered preview.";
    }
  }
  document.addEventListener("click", routePreviewLink, true);
  document.addEventListener("auxclick", routePreviewLink, true);
  document.addEventListener("change", (event) => {
    if (!(event.target instanceof HTMLSelectElement) || !event.target.value.startsWith(path + "?")) return;
    const url = new URL(event.target.value, location.href);
    if (!isPreview(url)) return;
    event.stopPropagation();
    location.assign(url);
  }, true);
  document.addEventListener("submit", (event) => {
    if (!(event.target instanceof HTMLFormElement)) return;
    if (event.target.method.toUpperCase() === "GET" && isPreview(new URL(event.target.action))) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
}

/** Returns the synthetic reads used by the preview and its browser audit. */
export function previewReads(selection: PreviewSelection | null): Record<string, PreviewRead> {
  const role = selection?.variant.role ?? "visitor";
  const workspace = { id: workspaceSlug, slug: workspaceSlug, name: workspaceName, role };
  const user = { id: "preview-user", name: "Mina Patel", email: "mina@example.invalid", emailVerified: true };
  const notifications = { notifications: [], unreadCount: 0 };
  return {
    "/api/auth/get-session": { body: role === "visitor" ? null : { user, session: { userId: user.id } } },
    "/api/orgs": { body: role === "visitor" ? [] : [workspace] },
    [`/api/orgs/${workspaceSlug}/repos`]: {
      body: [{ id: "preview-repo", fullName: "orchard-lab/orchard-hooks", isActive: true }],
    },
    "/api/notifications?limit=20&page=1": { body: notifications },
    ...selection?.variant.reads,
  };
}

/** Seeds read-only mock responses before the preview's client islands hydrate. */
export function previewBootstrap(selection: PreviewSelection | null) {
  const role = selection?.variant.role ?? "visitor";
  const links = previewScreens.flatMap(({ id, variants }) => variants.flatMap((variant) =>
    variant.appHref ? [{ ...variant, id, appHref: variant.appHref }] : []));
  // Map insertion gives the current viewer's matching role priority over fallback variants.
  const destinations: [string, string][] = links.toSorted((a, b) =>
    Number(a.role === role) - Number(b.role === role)).map(({ appHref, id, state, role }) =>
    [appHref, previewHref(id, state, role)]);
  const config = { path: previewPath, reads: previewReads(selection), links: destinations };
  return `(${installPreviewRuntime.toString()})(${JSON.stringify(config).replaceAll("<", "\\u003c")})`;
}
