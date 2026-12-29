import type { ComponentType } from "react";

/** Describes an exact read-only response seeded by a fixture. */
export interface PreviewRead {
  body: unknown;
  status?: number;
}

interface PreviewVariant {
  state: string;
  role: string;
  label: string;
  /** Concrete app URL represented by this fixture, including query bindings if needed. */
  appHref?: string;
  reads?: Record<string, PreviewRead>;
}

/** Registers explicit state and role pairs with one lazily loaded real view adapter. */
interface PreviewScreen {
  id: string;
  title: string;
  wave: 0 | 1 | 2;
  variants: readonly PreviewVariant[];
  load: () => Promise<{ default: ComponentType<PreviewVariant> }>;
}

const workspaceHref = "/dashboard/preview-workspace";
const repositoryStates = [
  { state: "populated", label: "Populated" },
  { state: "loading", label: "Loading" },
  { state: "empty", label: "Empty · zero repositories" },
  { state: "error", label: "Error" },
  { state: "stress", label: "Stress · long strings and 200 rows" },
];

/**
 * Add Wave 1 and 2 entries here with owning view adapters that supply synthetic props.
 * Adapters import split views, never their route page or layout loaders.
 */
export const previewScreens: readonly PreviewScreen[] = [
  {
    id: "public-chrome", title: "Public navigation and footer", wave: 0,
    variants: [{ state: "populated", role: "visitor", label: "Signed out", appHref: "/" }],
    load: () => import("../../app/ui-preview/chrome-views").then(({ PublicChrome }) => ({ default: PublicChrome })),
  },
  {
    id: "app-shell", title: "Workspace shell and navigation", wave: 0,
    variants: [
      { state: "populated", role: "owner", label: "Owner", appHref: workspaceHref },
      { state: "populated", role: "maintainer", label: "Maintainer", appHref: workspaceHref },
      { state: "restricted", role: "member", label: "Member navigation", appHref: workspaceHref },
      { state: "stress", role: "owner", label: "Unbroken workspace name" },
    ],
    load: () => import("../../app/ui-preview/chrome-views").then(({ WorkspaceChrome }) => ({ default: WorkspaceChrome })),
  },
  {
    id: "settings-shell", title: "Settings shell", wave: 0,
    variants: [
      { state: "populated", role: "owner", label: "Budget settings" },
      { state: "restricted", role: "member", label: "Restricted budget settings" },
    ],
    load: () => import("../../app/ui-preview/chrome-views").then(({ SettingsChrome }) => ({ default: SettingsChrome })),
  },
  {
    id: "run-track", title: "Run Track", wave: 0,
    variants: [
      { state: "safe-change", role: "visitor", label: "Safe change" },
      { state: "no-go-zone", role: "visitor", label: "No-Go Zone" },
      { state: "over-budget", role: "visitor", label: "Over budget" },
      { state: "diff-drift", role: "visitor", label: "Diff drift" },
      { state: "gate-2-blocked", role: "member", label: "Blocked at Gate 2" },
      { state: "redacted-summary", role: "initiator", label: "Initiator-only summary" },
    ],
    load: () => import("../../app/ui-preview/run-track-view"),
  },
  {
    id: "evidence-spend", title: "Diff evidence and spend", wave: 0,
    variants: [
      { state: "populated", role: "maintainer", label: "Diff and available headroom" },
      { state: "stress", role: "maintainer", label: "Long paths, large spend, zero cap and overage" },
    ],
    load: () => import("../../app/ui-preview/evidence-view"),
  },
  {
    id: "primitives", title: "Repository primitives", wave: 0,
    variants: [
      ...repositoryStates.map((variant) => ({ ...variant, role: "maintainer" })),
      { state: "success", role: "maintainer", label: "Repository saved" },
      { state: "controls", role: "maintainer", label: "Repository controls" },
    ],
    load: () => import("../../app/ui-preview/primitives-view"),
  },
];

/** Carries a validated screen and variant through the gallery and audit. */
export type PreviewSelection = { screen: PreviewScreen; variant: PreviewVariant };

/** Resolves exact manifest tuples, rejecting duplicate, extra and missing parameters. */
export function resolvePreview(params: URLSearchParams): PreviewSelection | "index" | null {
  const entries = Array.from(params);
  if (entries.length === 0) return "index";
  if (entries.length !== 3) return null;
  const screen = previewScreens.find(({ id }) => id === params.get("screen"));
  const variant = screen?.variants.find(({ state, role }) =>
    state === params.get("state") && role === params.get("role"));
  return screen && variant ? { screen, variant } : null;
}

/** Finds a preview equivalent for a concrete app URL without invoking its loader. */
export function findPreviewBinding(href: string, role: string) {
  const bindings = previewScreens.flatMap((screen) =>
    screen.variants.filter(({ appHref }) => appHref === href).map((variant) => ({ screen, variant })));
  return bindings.find(({ variant }) => variant.role === role) ?? bindings[0];
}
