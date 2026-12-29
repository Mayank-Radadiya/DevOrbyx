import type { ComponentType } from "react";
import { workspaceSlug } from "./fixture-data";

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
  load: (variant: PreviewVariant) => Promise<{
    default: ComponentType<PreviewVariant>;
    reads?: PreviewVariant["reads"];
  }>;
}

const workspaceHref = `/dashboard/${workspaceSlug}`;
const repoHref = `${workspaceHref}/repos/preview-repo`;
const repositoryStates = [
  { state: "populated", label: "Populated" },
  { state: "loading", label: "Loading" },
  { state: "empty", label: "Empty · zero repositories" },
  { state: "error", label: "Error" },
  { state: "stress", label: "Stress · long strings and 200 rows" },
];

const standardStates = [
  { state: "populated", label: "Populated" },
  { state: "loading", label: "Loading" },
  { state: "empty", label: "Empty" },
  { state: "error", label: "Error" },
];
const stressStates = [...standardStates, { state: "stress", label: "Long names and 200 rows" }];

function variantsFor(states: readonly Pick<PreviewVariant, "state" | "label">[], role: string, appHref: string) {
  return states.map((variant) => ({
    ...variant, role, appHref: variant.state === "populated" ? appHref : undefined,
  }));
}

const loadWave1b1 = () => import("./fixtures-w1b-1").then((module) => module.wave1b1PreviewScreens);
const loadWave1b2 = () => import("./fixtures-w1b-2").then((module) => module.wave1b2PreviewScreens);
const loadWave1b3 = () => import("./fixtures-w1b-3").then((module) => module.wave1b3PreviewScreens);

function wave1bScreen(
  id: string, title: string, href: string,
  loadScreens: () => Promise<readonly PreviewScreen[]>,
  states = stressStates,
  extra: PreviewVariant[] = [],
): PreviewScreen {
  return {
    id, title, wave: 1,
    variants: [...variantsFor(states, "owner", href), ...extra],
    // The standalone audit imports this registry outside Next. Load views and their
    // synthetic reads inside the gallery, where Next can resolve server action references.
    load: async (variant) => {
      const screen = (await loadScreens()).find((entry) => entry.id === id);
      const fixture = screen?.variants.find(({ state, role }) => state === variant.state && role === variant.role);
      if (!screen || !fixture) throw new Error(`Missing preview adapter for ${id}/${variant.state}/${variant.role}`);
      return { ...await screen.load(fixture), reads: fixture.reads };
    },
  };
}

const signedOutStates = [
  { state: "empty", label: "Ready" },
  { state: "loading", label: "Pending" },
  { state: "populated", label: "Success" },
  { state: "error", label: "Error" },
];

/** Registers synthetic screen variants and the adapters for their real views. */
export const previewScreens: readonly PreviewScreen[] = [
  {
    id: "public-chrome", title: "Public navigation and footer", wave: 0,
    variants: [{ state: "populated", role: "visitor", label: "Signed out" }],
    load: () => import("../../app/ui-preview/chrome-views").then(({ PublicChrome }) => ({ default: PublicChrome })),
  },
  {
    id: "app-shell", title: "Workspace shell and navigation", wave: 0,
    variants: [
      { state: "populated", role: "owner", label: "Owner" },
      { state: "populated", role: "maintainer", label: "Maintainer" },
      { state: "restricted", role: "member", label: "Member navigation" },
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
  {
    id: "landing", title: "Landing", wave: 1,
    variants: signedOutStates.map((variant) => ({
      ...variant, role: "visitor", appHref: variant.state === "empty" ? "/" : undefined,
    })),
    load: () => import("./fixtures-w1a-1").then(({ LandingFixture }) => ({ default: LandingFixture })),
  },
  {
    id: "pricing", title: "Pricing", wave: 1,
    variants: variantsFor(standardStates, "visitor", "/pricing"),
    load: () => import("./fixtures-w1a-1").then(({ PricingFixture }) => ({ default: PricingFixture })),
  },
  {
    id: "sign-in", title: "Sign in", wave: 1,
    variants: signedOutStates.map((variant) => ({
      ...variant, role: "visitor", appHref: variant.state === "empty" ? "/sign-in" : undefined,
    })),
    load: () => import("./fixtures-w1a-1").then(({ SignInFixture }) => ({ default: SignInFixture })),
  },
  {
    id: "explore", title: "Explore", wave: 1,
    variants: variantsFor(stressStates, "visitor", "/explore"),
    load: () => import("./fixtures-w1a-2").then(({ ExploreFixture }) => ({ default: ExploreFixture })),
  },
  {
    id: "explore-repo", title: "Explore repository", wave: 1,
    variants: variantsFor(stressStates, "visitor", "/explore/3d39544a-9891-42d7-9cc1-000000000001"),
    load: () => import("./fixtures-w1a-2").then(({ ExploreRepoFixture }) => ({ default: ExploreRepoFixture })),
  },
  {
    id: "developer-api", title: "API reference", wave: 1,
    variants: variantsFor(stressStates, "visitor", "/developers/api"),
    load: () => import("./fixtures-w1a-2").then(({ DeveloperApiFixture }) => ({ default: DeveloperApiFixture })),
  },
  {
    id: "status", title: "System status", wave: 1,
    variants: variantsFor([...stressStates, { state: "maintenance", label: "Maintenance" }], "visitor", "/status"),
    load: () => import("./fixtures-w1a-2").then(({ StatusFixture }) => ({ default: StatusFixture })),
  },
  {
    id: "user-profile", title: "Contributor profile", wave: 1,
    variants: variantsFor(stressStates, "visitor", "/users/mina"),
    load: () => import("./fixtures-w1a-2").then(({ UserProfileFixture }) => ({ default: UserProfileFixture })),
  },
  wave1bScreen("workspace-overview", "Workspace overview", workspaceHref, loadWave1b1, stressStates, [
    { state: "zero-cap", role: "owner", label: "Zero cap" },
    { state: "negative-headroom", role: "owner", label: "Over cap" },
  ]),
  wave1bScreen("repos-index", "Repositories", `${workspaceHref}/repos`, loadWave1b1, stressStates, [
    { state: "restricted", role: "member", label: "Member inventory", appHref: `${workspaceHref}/repos` },
  ]),
  wave1bScreen("repo-connect", "Connect repositories", `${workspaceHref}/repos/connect`, loadWave1b1, stressStates, [
    { state: "restricted", role: "member", label: "Member inventory", appHref: `${workspaceHref}/repos/connect` },
  ]),
  wave1bScreen("repo-overview", "Repository overview", repoHref, loadWave1b2, standardStates),
  wave1bScreen("runs-list", "Repository runs", `${repoHref}/runs`, loadWave1b2, standardStates, [
    { state: "stress", role: "owner", label: "200 runs" },
  ]),
  wave1bScreen("run-review", "Run Review", `${repoHref}/runs/run-1840`, loadWave1b2, standardStates, [
    { state: "gate-2-drift", role: "owner", label: "Gate 2 drift" },
    { state: "gate-2-drift", role: "viewer", label: "Gate 2 drift, read-only" },
    { state: "over-budget", role: "owner", label: "Over budget" },
  ]),
  wave1bScreen("repo-issues", "Issues", `${repoHref}/issues`, loadWave1b3),
  wave1bScreen("repo-issue", "Issue detail", `${repoHref}/issues/preview-issue`, loadWave1b3, stressStates, [
    { state: "populated", role: "viewer", label: "Viewer" },
  ]),
  wave1bScreen("repo-chat", "Project Brain", `${repoHref}/chat`, loadWave1b3),
  wave1bScreen("repo-chat-session", "Saved chat", `${repoHref}/chat/preview-session`, loadWave1b3),
  wave1bScreen("repo-ask", "Ask Project Brain", `${repoHref}/ask`, loadWave1b3),
  wave1bScreen("repo-code", "Code", `${repoHref}/code`, loadWave1b3, stressStates, [
    { state: "binary", role: "owner", label: "Binary file" },
    { state: "empty-file", role: "owner", label: "Empty file" },
  ]),
  wave1bScreen("repo-dependencies", "Dependency findings", `${repoHref}/dependencies`, loadWave1b3, stressStates, [
    { state: "populated", role: "viewer", label: "Viewer" },
  ]),
  wave1bScreen("repo-secrets", "Leaked secrets", `${repoHref}/secrets`, loadWave1b3),
  wave1bScreen("repo-remediations", "Auto-remediation", `${repoHref}/remediations`, loadWave1b3),
  wave1bScreen("repo-settings", "Repository settings", `${repoHref}/settings?tab=guardrails`, loadWave1b3, stressStates, [
    { state: "general", role: "owner", label: "General", appHref: `${repoHref}/settings` },
    { state: "populated", role: "viewer", label: "Read-only guardrails" },
    { state: "model", role: "owner", label: "Model selection", appHref: `${repoHref}/settings?tab=model` },
    { state: "danger", role: "owner", label: "Danger zone", appHref: `${repoHref}/settings?tab=danger` },
  ]),
  wave1bScreen("repo-analytics", "Repository analytics", `${repoHref}/analytics`, loadWave1b3),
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
  return bindings.findLast(({ variant }) => variant.role === role) ?? bindings.at(-1);
}
