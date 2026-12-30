import { previewScreens, type PreviewRead, type PreviewSelection } from "./manifest";
import { previewHref, previewPath } from "./preview-url";
import { workspaceName, workspaceSlug } from "./fixture-data";

import { installPreviewRuntime, type PreviewRuntimeConfig } from "./preview-browser-runtime";

/** Returns the synthetic reads used by the preview and its browser audit. */
export function previewReads(selection: PreviewSelection | null): Record<string, PreviewRead> {
  const role = selection?.variant.role ?? "visitor";
  const workspace = { id: workspaceSlug, slug: workspaceSlug, name: workspaceName, role };
  const user = {
    id: "preview-user",
    name: "Mina Patel",
    email: "mina@example.invalid",
    emailVerified: true,
  };
  const notifications = { notifications: [], unreadCount: 0 };
  return {
    "/api/auth/get-session": {
      body:
        role === "visitor" ? null : { user, session: { id: "preview-session", userId: user.id } },
    },
    "/api/orgs": { body: role === "visitor" ? [] : [workspace] },
    [`/api/orgs/${workspaceSlug}/repos`]: {
      body: [{ id: "preview-repo", fullName: "orchard-lab/orchard-hooks", isActive: true }],
    },
    "/api/notifications?limit=20&page=1": { body: notifications },
    ...selection?.variant.reads,
  };
}

/** Supplies the same fixture responses to the bootstrap and the client lifecycle. */
export function previewRuntimeConfig(selection: PreviewSelection | null): PreviewRuntimeConfig {
  const role = selection?.variant.role ?? "visitor";
  const links = previewScreens.flatMap(({ id, variants }) =>
    variants.flatMap((variant) =>
      variant.appHref ? [{ ...variant, id, appHref: variant.appHref }] : []
    )
  );
  // Map insertion gives the current viewer's matching role priority over fallback variants.
  const destinations: [string, string][] = links
    .toSorted((a, b) => Number(a.role === role) - Number(b.role === role))
    .map(({ appHref, id, state, role }) => [appHref, previewHref(id, state, role)]);
  destinations.push(["/dashboard", previewHref("workspace-overview", "populated", "owner")]);
  return { path: previewPath, reads: previewReads(selection), links: destinations };
}

/** Seeds mocks before modules like Better Auth capture fetch on a fresh document. */
export function previewBootstrapHtml(config: PreviewRuntimeConfig) {
  const serialized = JSON.stringify(config).replaceAll("<", "\\u003c");
  // The document parser runs this once on direct loads. App Router inserts it as
  // inert HTML during client navigation, where PreviewReady installs the runtime.
  return `<script>(${installPreviewRuntime.toString()})(${serialized}, true)</script>`;
}
