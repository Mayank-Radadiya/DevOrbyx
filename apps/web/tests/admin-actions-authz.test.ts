import { beforeEach, describe, expect, mock, test } from "bun:test";

const getSession = mock(async (): Promise<{ user: { id: string } } | null> => null);
const getAdminRecord = mock(async () => [{ isSuperAdmin: false }]);
const setFeatureFlag = mock(async () => {});
const setOrgFeatureOverride = mock(async () => {});
const setMaintenanceMode = mock(async () => {});
const searchOrganizations = mock(async () => []);
const getPlatformKpis = mock(async () => ({}));
const getOpsOverview = mock(async () => ({}));

mock.module("next/headers", () => ({ headers: async () => new Headers() }));
mock.module("@/lib/auth", () => ({
  auth: { api: { getSession } },
  getServerSession: getSession,
}));
mock.module("@/lib/pat", () => ({ verifyPersonalAccessToken: mock() }));
const memberships = { userId: "user_id", role: "owner" };
mock.module("@/db", () => ({
  orgMemberships: memberships,
  users: { id: "user_id", isSuperAdmin: "is_super_admin" },
  db: {
    select: () => ({
      from: (table: unknown) => ({
        where: () =>
          table === memberships ? Promise.resolve([{ role: "owner" }]) : { limit: getAdminRecord },
      }),
    }),
  },
}));
mock.module("@/lib/features", () => ({ setFeatureFlag, setOrgFeatureOverride }));
mock.module("@/lib/maintenance", () => ({
  getMaintenanceMode: async () => false,
  setMaintenanceMode,
}));
mock.module("@/lib/admin/telemetry", () => ({
  searchOrganizations,
  getPlatformKpis,
  getOpsOverview,
}));

import { toggleFeatureFlag, toggleOrgFeatureOverride } from "@/app/admin/features/actions";
import {
  refreshKpisAction,
  refreshOpsAction,
  searchOrganizationsAction,
  toggleMaintenanceModeAction,
} from "@/app/admin/overview/actions";

const targetOrgId = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  for (const fn of [
    setFeatureFlag,
    setOrgFeatureOverride,
    setMaintenanceMode,
    searchOrganizations,
    getPlatformKpis,
    getOpsOverview,
  ]) {
    fn.mockClear();
  }
  getAdminRecord.mockResolvedValue([{ isSuperAdmin: false }]);
});

describe.each([
  { caller: "signed-out user", session: null },
  { caller: "owner of a different organization", session: { user: { id: "other-owner" } } },
])("$caller", ({ session }) => {
  beforeEach(() => {
    getSession.mockResolvedValue(session);
  });

  test("cannot change a global feature flag", async () => {
    expect(await toggleFeatureFlag("preview", true)).toEqual({ ok: false });
    expect(setFeatureFlag).not.toHaveBeenCalled();
  });

  test("cannot change a feature override for the target organization", async () => {
    expect(await toggleOrgFeatureOverride("preview", targetOrgId, true)).toEqual({ ok: false });
    expect(setOrgFeatureOverride).not.toHaveBeenCalled();
  });

  test.each([
    {
      action: "toggle maintenance",
      run: () => toggleMaintenanceModeAction(true),
      dependency: setMaintenanceMode,
    },
    {
      action: "search organizations",
      run: () => searchOrganizationsAction("private"),
      dependency: searchOrganizations,
    },
    { action: "refresh KPIs", run: refreshKpisAction, dependency: getPlatformKpis },
    { action: "refresh operations", run: refreshOpsAction, dependency: getOpsOverview },
  ])("cannot $action", async ({ run, dependency }) => {
    expect(await run()).toMatchObject({ success: false });
    expect(dependency).not.toHaveBeenCalled();
  });
});

test("a database-confirmed super admin can manage flags across organizations", async () => {
  getSession.mockResolvedValue({ user: { id: "platform-admin" } });
  getAdminRecord.mockResolvedValue([{ isSuperAdmin: true }]);

  expect(await toggleFeatureFlag("preview", true)).toEqual({ ok: true });
  expect(await toggleOrgFeatureOverride("preview", targetOrgId, false)).toEqual({ ok: true });
  expect(setFeatureFlag).toHaveBeenCalledWith("preview", true);
  expect(setOrgFeatureOverride).toHaveBeenCalledWith("preview", targetOrgId, false);
});
