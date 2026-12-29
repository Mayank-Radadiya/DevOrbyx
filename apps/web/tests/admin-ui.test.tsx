import { beforeEach, describe, expect, mock, test } from "bun:test";
import { renderToReadableStream, renderToString } from "react-dom/server";
import {
  featureFlags,
  orgFeatureOverrides,
  orgMemberships,
  orgs,
  users,
} from "@devorbyx/db/schema";
import type {
  OpsOverview,
  PlatformActivityItem,
  PlatformKpiMetrics,
  TemporalTelemetryData,
} from "@/lib/admin/telemetry";

const timestamp = new Date("2026-01-01T00:00:00Z");
const kpis: PlatformKpiMetrics = {
  totalUsers: 1234,
  totalOrgs: 15,
  activeOrgs: 12,
  totalRepos: 45,
  syncedActiveRepos: 40,
  totalAiActions: 100,
  aiActionsBreakdown: { prReviews: 65, issueTriages: 35 },
  cachedAt: timestamp.toISOString(),
  isStale: false,
  status: "healthy",
};
const queue = {
  name: "ingestion",
  workflowType: "RepoIngestionWorkflow",
  runningCount: 0,
  status: "idle",
} as const;
const temporal: TemporalTelemetryData = {
  isConnected: true,
  clusterAddress: "temporal",
  status: "healthy",
  activeQueues: { ingestion: queue, prReview: queue, issueTriage: queue },
  totalRunningWorkflows: 0,
  latencyMs: 0,
  lastChecked: timestamp,
};
const ops: OpsOverview = {
  activeRunsCount: 0,
  totalActiveRepos: 0,
  errorRate24h: 0,
  failedRuns24h: 0,
  totalRuns24h: 0,
  activeRuns: [],
  repos: [],
  isStale: false,
  status: "healthy",
};

const orgId = "00000000-0000-4000-8000-000000000001";
const flag = { key: "repo-preview", description: "Preview repository indexing", isEnabled: true };
const override = { orgId, orgName: "Example Org", featureKey: flag.key, isEnabled: false };
const getSession = mock(async (): Promise<{ user: { id: string } } | null> => null);
const getAdminRecord = mock(async () => [{ isSuperAdmin: true }]);
const getMemberships = mock(async () => [{ role: "owner" }]);
const getFlags = mock(async (): Promise<(typeof flag)[]> => []);
const getOverrides = mock(async (): Promise<(typeof override)[]> => []);
const getPlatformKpis = mock(async () => kpis);
const getRecentPlatformActivity = mock(
  async (_limit: number): Promise<PlatformActivityItem[]> => []
);
const getTemporalTelemetry = mock(async () => temporal);
const getOpsOverview = mock(async () => ops);
const getMaintenanceMode = mock(async () => false);
const usePathname = mock(() => "/admin/overview");

mock.module("next/navigation", () => ({ usePathname }));
mock.module("@/lib/auth", () => ({ getServerSession: getSession }));
mock.module("@/db", () => ({
  featureFlags,
  orgFeatureOverrides,
  orgMemberships,
  orgs,
  users,
  db: {
    select: () => ({
      from(table: unknown) {
        if (table === users) return { where: () => ({ limit: getAdminRecord }) };
        if (table === orgMemberships) return { where: getMemberships };
        if (table === featureFlags) return { orderBy: getFlags };
        if (table === orgFeatureOverrides) return { innerJoin: () => ({ orderBy: getOverrides }) };
        throw new Error("Unexpected admin query");
      },
    }),
  },
}));
mock.module("@/app/admin/features/actions", () => ({
  toggleFeatureFlag: mock(),
  toggleOrgFeatureOverride: mock(),
}));
mock.module("@/app/admin/overview/actions", () => ({
  refreshKpisAction: mock(),
  searchOrganizationsAction: mock(),
  toggleMaintenanceModeAction: mock(),
}));
mock.module("@/lib/maintenance", () => ({ getMaintenanceMode }));
mock.module("@/lib/admin/telemetry", () => ({
  getPlatformKpis,
  getRecentPlatformActivity,
  getTemporalTelemetry,
  getOpsOverview,
}));

import AdminError from "@/app/admin/error";
import AdminFeaturesPage from "@/app/admin/features/page";
import AdminLayout from "@/app/admin/layout";
import AdminOverviewPage from "@/app/admin/overview/page";
import AdminPage from "@/app/admin/page";
import { OpsMetrics } from "@/components/admin/ops-metrics";
import { SystemHealthTab } from "@/components/admin/system-health-tab";

beforeEach(() => {
  getSession.mockResolvedValue({ user: { id: "admin" } });
  getAdminRecord.mockResolvedValue([{ isSuperAdmin: true }]);
  getMemberships.mockResolvedValue([{ role: "owner" }]);
  getFlags.mockClear().mockResolvedValue([]);
  getOverrides.mockClear().mockResolvedValue([]);
  getPlatformKpis.mockResolvedValue(kpis);
  getRecentPlatformActivity.mockClear().mockResolvedValue([]);
  usePathname.mockReturnValue("/admin/overview");
});

async function renderAdmin(children: React.ReactNode) {
  // Match the single main landmark supplied by the root layout.
  const layout = await AdminLayout({ children });
  const stream = await renderToReadableStream(<main>{layout}</main>);
  await stream.allReady;
  return new Response(stream).text();
}

describe("admin route guards", () => {
  test("redirects the admin index to the overview", () => {
    expect(AdminPage).toThrow(
      expect.objectContaining({ digest: expect.stringContaining("/admin/overview") })
    );
  });

  test("redirects signed-out requests to the existing sign-in callback URLs", async () => {
    getSession.mockResolvedValue(null);
    await expect(AdminLayout({ children: null })).rejects.toMatchObject({
      digest: expect.stringContaining("/sign-in?callbackUrl=/admin/overview"),
    });
    await expect(AdminFeaturesPage()).rejects.toMatchObject({
      digest: expect.stringContaining("/sign-in?callbackUrl=/admin/features"),
    });
  });

  test("requires a database-confirmed super admin and the feature page's owner gate", async () => {
    getAdminRecord.mockResolvedValue([{ isSuperAdmin: false }]);
    await expect(AdminLayout({ children: null })).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });

    getMemberships.mockResolvedValue([{ role: "member" }]);
    await expect(AdminFeaturesPage()).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
    expect(getFlags).not.toHaveBeenCalled();
    expect(getOverrides).not.toHaveBeenCalled();
  });
});

describe("admin overview", () => {
  test("renders a single heading and landmark with the overview selected and populated", async () => {
    getRecentPlatformActivity.mockResolvedValue([
      {
        id: "org",
        type: "organization_created",
        title: "Example Org",
        subtitle: "example",
        badgeText: "New organization",
        timestamp,
      },
    ]);
    const html = await renderAdmin(<AdminOverviewPage />);

    expect(html.match(/<main[ >]/g)).toHaveLength(1);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain("DevOrbyx Admin");
    expect(html).toContain("Platform Telemetry &amp; System Health");
    expect(html).toMatch(/<a(?=[^>]*href="\/admin\/overview")(?=[^>]*aria-current="page")/);
    expect(html).toMatch(/<button(?=[^>]*data-testid="tab-overview")(?=[^>]*aria-pressed="true")/);
    expect(html).toContain("1,234");
    expect(html).toContain("Example Org");
    expect(getRecentPlatformActivity).toHaveBeenCalledWith(50);
  });

  test("shows a skeleton, an empty feed, and an alert for unavailable telemetry", async () => {
    expect(renderToString(<AdminOverviewPage />)).toContain("Loading platform telemetry");
    getPlatformKpis.mockResolvedValue({ ...kpis, status: "unavailable" });
    const html = await renderAdmin(<AdminOverviewPage />);

    expect(html).toContain("No recent activity matching your search filters.");
    expect(html).toContain('role="alert"');
    expect(html).toContain("Force Refresh to try again");
  });

  test("names the maintenance switch and provides explicit operations empty states", () => {
    const health = renderToString(
      <SystemHealthTab initialMaintenanceMode={false} initialTemporalTelemetry={temporal} />
    );
    expect(health).toMatch(/role="switch"/);
    expect(health).toContain('aria-label="Global Maintenance Mode"');

    const live = renderToString(<OpsMetrics overview={ops} temporal={temporal} />);
    expect(live).toContain("No active runs right now.");
    expect(live).toContain("No repositories indexed yet.");
  });
});

describe("admin feature flags", () => {
  test("shows the loading fallback, both empty states, and a retryable page alert", async () => {
    const page = await AdminFeaturesPage();
    expect(renderToString(page)).toContain("Loading feature flags and organization overrides");

    const html = await renderAdmin(await AdminFeaturesPage());
    expect(html).toContain("No feature flags registered yet.");
    expect(html).toContain("No organization overrides configured.");

    const error = renderToString(<AdminError retry={() => {}} />);
    expect(error).toContain('role="alert"');
    expect(error).toContain("Try again");
  });

  test("renders named switches in keyboard-scrollable tables and marks the current page", async () => {
    usePathname.mockReturnValue("/admin/features");
    getFlags.mockResolvedValue([flag]);
    getOverrides.mockResolvedValue([override]);
    const html = await renderAdmin(await AdminFeaturesPage());

    expect(html.match(/<main[ >]/g)).toHaveLength(1);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toMatch(/<a(?=[^>]*href="\/admin\/features")(?=[^>]*aria-current="page")/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain("Preview repository indexing");
    expect(html).toMatch(
      /<span(?=[^>]*role="switch")(?=[^>]*aria-label="Toggle feature flag repo-preview")(?=[^>]*aria-checked="true")/
    );
    expect(html).toMatch(
      /<span(?=[^>]*role="switch")(?=[^>]*aria-label="Toggle repo-preview for Example Org [^"]+")(?=[^>]*aria-checked="false")/
    );
    expect(html).toMatch(/<div(?=[^>]*role="region")(?=[^>]*tabindex="0")(?=[^>]*overflow-x-auto)/);
    expect(html).toContain("focus-visible:ring-ring");
  });
});
