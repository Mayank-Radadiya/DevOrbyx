import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { renderToString } from "react-dom/server";
import StatusPage from "../src/app/status/page";
import { getServices, STATUS_LABELS, type ServiceStatus } from "@/lib/service-status";
import { resetMaintenanceModeCache } from "@/lib/maintenance";
import { db } from "@/db";

type MockDbClient = {
  select: (fields?: unknown) => unknown;
};
const dbMock = db as unknown as MockDbClient;

function buildDbChain(rows: unknown[]): Promise<unknown[]> & Record<string, unknown> {
  const promise = Promise.resolve(rows);
  const chain: Record<string, unknown> = {};
  chain.from = () => promise;
  chain.where = () => promise;
  chain.limit = () => promise;
  return Object.assign(promise, chain) as never;
}

describe("Task 90: System status page", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];
  const savedMaintenance = process.env.MAINTENANCE_MODE;

  beforeEach(() => {
    delete process.env.MAINTENANCE_MODE;
    resetMaintenanceModeCache();
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    if (savedMaintenance === undefined) delete process.env.MAINTENANCE_MODE;
    else process.env.MAINTENANCE_MODE = savedMaintenance;
    resetMaintenanceModeCache();
  });

  async function renderWithDbFlag(value: boolean): Promise<string> {
    const spy = spyOn(dbMock, "select").mockReturnValue(
      buildDbChain(value ? [{ key: "maintenance_mode", value: true }] : []) as never
    );
    activeSpies.push(spy);
    const jsx = await StatusPage();
    return renderToString(jsx);
  }

  it("lists all core services with human-readable statuses", async () => {
    const services = getServices(false);
    expect(services.map((s) => s.name)).toEqual(["AI Chat", "GitHub Integration", "Billing"]);
    expect(services.every((s) => STATUS_LABELS[s.status as ServiceStatus])).toBe(true);
  });

  it("renders operational indicators and success banner when maintenance is off", async () => {
    const html = await renderWithDbFlag(false);
    expect(html).toContain("All systems operational");
    expect(html).toContain("Manual baseline");
    expect(html).not.toContain("healthy and responding normally");
    expect(html).toContain("AI Chat");
    expect(html).toContain("GitHub Integration");
    expect(html).toContain("Billing");
    expect(html).toContain(STATUS_LABELS.operational);
    expect(html).not.toContain(STATUS_LABELS.maintenance);
  });

  it("renders the maintenance banner when the flag is on", async () => {
    const html = await renderWithDbFlag(true);
    expect(html).toContain("Scheduled maintenance in progress");
    expect(html).toContain("Manual baseline");
    expect(html).toContain(STATUS_LABELS.maintenance);
  });
});
