import type { RepoMetricPoint } from "@/components/analytics/types";
import type { PreviewRead } from "./manifest";

/** Anchors date-only repository rollups to the browser's UTC reporting window. */
export interface PreviewRelativeMetricRead extends PreviewRead {
  body: { metrics: RepoMetricPoint[] };
  metricsReferenceDay: string;
}

/** Describes the mock responses and preview links for a selected fixture. */
export interface PreviewRuntimeConfig {
  path: string;
  reads: Record<string, PreviewRead | PreviewRelativeMetricRead>;
  links: [string, string][];
}

type BrowserFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

interface Installation {
  acquire(config: PreviewRuntimeConfig, bootstrap: boolean): () => void;
  fetch: BrowserFetch;
}

/** Installs the preview mock and returns a release callback for the mounted boundary. */
export function installPreviewRuntime(config: PreviewRuntimeConfig, bootstrap = false) {
  // This function is also serialized into the preview HTML. Keep its dependencies local.
  const browser: { fetch: BrowserFetch; __devorbyxPreviewRuntime?: Installation } = window;
  const { path } = config;
  const isPreviewPath = (pathname: string) => pathname === path || pathname.startsWith(path + "/");
  if (!isPreviewPath(window.location.pathname)) return () => {};

  const installed = browser.__devorbyxPreviewRuntime;
  if (installed) return installed.acquire(config, bootstrap);

  const isPreview = (url: URL) => url.origin === window.location.origin && isPreviewPath(url.pathname);
  const originalFetch = browser.fetch;
  const root = document.documentElement;
  const readsInFlight = new Set<number>();
  let reads = config.reads;
  let destinations = new Map(config.links);
  let mounts = 0;

  const previewFetch: BrowserFetch = async (input, init) => {
    const active = browser.__devorbyxPreviewRuntime;
    if (!active || !isPreviewPath(window.location.pathname)) return originalFetch.call(window, input, init);
    // Better Auth can retain the fetch function across an effect teardown and remount.
    if (active.fetch !== previewFetch) return active.fetch(input, init);

    const request = new Request(input, init);
    const url = new URL(request.url);
    if (request.signal.aborted) throw request.signal.reason;

    const read = request.method === "GET" || request.method === "HEAD";
    if (!read) return Response.json({ error: "Preview writes are disabled." }, { status: 405 });
    if (isPreview(url)) return originalFetch.call(window, request);

    const key = url.pathname + url.search;
    const hasFixture = (url.origin === window.location.origin || key === "/api/auth/get-session") &&
      Object.hasOwn(reads, key);
    if (!hasFixture) return Response.json({ error: "No preview response is registered." }, { status: 404 });

    // Keep the read in flight through the next client commit.
    const frame = requestAnimationFrame(() => {
      readsInFlight.delete(frame);
      root.dataset.previewReads = String(readsInFlight.size);
    });
    readsInFlight.add(frame);
    root.dataset.previewReads = String(readsInFlight.size);
    const response = reads[key];
    const { status = 200 } = response;
    if (request.method === "HEAD" || status === 204) return new Response(null, { status });
    if ("metricsReferenceDay" in response) {
      // Use the same UTC day as AnalyticsView, including the audit's fixed clock.
      const offset = new Date().setUTCHours(0, 0, 0, 0) - Date.parse(response.metricsReferenceDay);
      const metrics = response.body.metrics.map((point) => ({
        ...point,
        date: new Date(Date.parse(point.date) + offset).toISOString().slice(0, 10),
      }));
      return Response.json({ metrics }, { status });
    }
    return Response.json(response.body, { status });
  };

  function routePreviewLink(event: MouseEvent) {
    if (!isPreviewPath(window.location.pathname) || !(event.target instanceof Element)) return;
    const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
    if (!anchor) return;
    const url = new URL(anchor.href, window.location.href);
    if (url.origin !== window.location.origin) return;
    if (isPreview(url)) {
      if (url.search === window.location.search || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      window.location.assign(url);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const target = destinations.get(url.pathname + url.search);
    if (target) {
      window.location.assign(target + url.hash);
    } else {
      const status = document.getElementById("preview-navigation-status");
      if (status) status.textContent = "This destination has no registered preview.";
    }
  }

  function routePreviewSelect(event: Event) {
    if (!isPreviewPath(window.location.pathname) ||
        !(event.target instanceof HTMLSelectElement) || !event.target.value.startsWith(path + "?")) return;
    const url = new URL(event.target.value, window.location.href);
    if (!isPreview(url)) return;
    event.stopPropagation();
    window.location.assign(url);
  }

  function guardPreviewSubmit(event: SubmitEvent) {
    if (!isPreviewPath(window.location.pathname) || !(event.target instanceof HTMLFormElement)) return;
    if (event.target.method.toUpperCase() === "GET" && isPreview(new URL(event.target.action))) return;
    event.preventDefault();
    event.stopPropagation();
  }

  function dispose() {
    document.removeEventListener("click", routePreviewLink, true);
    document.removeEventListener("auxclick", routePreviewLink, true);
    document.removeEventListener("change", routePreviewSelect, true);
    document.removeEventListener("submit", guardPreviewSubmit, true);
    for (const frame of readsInFlight) cancelAnimationFrame(frame);
    delete root.dataset.previewReads;
    if (browser.fetch === previewFetch) browser.fetch = originalFetch;
    delete browser.__devorbyxPreviewRuntime;
  }

  const installation: Installation = {
    fetch: previewFetch,
    acquire(next: PreviewRuntimeConfig, early: boolean) {
      // The document bootstrap covers hydration. The client effect owns its lifetime.
      if (early) return () => {};
      reads = next.reads;
      destinations = new Map(next.links);
      mounts += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        mounts -= 1;
        if (mounts === 0) dispose();
      };
    },
  };

  browser.__devorbyxPreviewRuntime = installation;
  browser.fetch = previewFetch;
  root.dataset.previewReads = "0";
  document.addEventListener("click", routePreviewLink, true);
  document.addEventListener("auxclick", routePreviewLink, true);
  document.addEventListener("change", routePreviewSelect, true);
  document.addEventListener("submit", guardPreviewSubmit, true);
  return installation.acquire(config, bootstrap);
}
