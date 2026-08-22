import { eq } from "drizzle-orm";
import { db } from "@/db";
import { appSettings } from "@/db";

/**
 * Maintenance mode flag helpers (Task 90).
 *
 * The flag lives in the `app_settings` table so operators can toggle it at
 * runtime via /api/internal/status without redeploying. `MAINTENANCE_MODE=true`
 * acts as a static bootstrap/kill-switch that wins over the DB value.
 *
 * Fail-open contract: any database lookup error resolves to `false` so a
 * transient status-store outage never blocks legitimate traffic.
 */

export const MAINTENANCE_MODE_KEY = "maintenance_mode";

const CACHE_TTL_MS = 30_000;

let cachedValue: boolean | null = null;
let cachedAt = 0;

/** Reset the in-memory flag cache (used by tests and admin toggles). */
export function resetMaintenanceModeCache(): void {
  cachedValue = null;
  cachedAt = 0;
}

/**
 * Paths that must stay reachable while maintenance mode is active:
 * the status page itself (avoids redirect loops), internal/API routes
 * (lets the team toggle the flag and keeps programmatic access alive),
 * and Next.js internals.
 */
export function isMaintenanceExemptPath(pathname: string): boolean {
  return (
    pathname === "/status" ||
    pathname.startsWith("/status/") ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/")
  );
}

export async function getMaintenanceMode(opts?: { maxAgeMs?: number }): Promise<boolean> {
  const maxAgeMs = opts?.maxAgeMs ?? CACHE_TTL_MS;
  if (cachedValue !== null && Date.now() - cachedAt < maxAgeMs) {
    return cachedValue;
  }

  if (process.env.MAINTENANCE_MODE === "true") {
    cachedValue = true;
    cachedAt = Date.now();
    return true;
  }

  try {
    const rows = await db
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, MAINTENANCE_MODE_KEY))
      .limit(1);
    cachedValue = rows[0]?.value ?? false;
  } catch {
    // Fail-open: never block user traffic because of a status-store hiccup.
    cachedValue = false;
  }
  cachedAt = Date.now();
  return cachedValue;
}

export async function setMaintenanceMode(enabled: boolean): Promise<void> {
  await db
    .insert(appSettings)
    .values({ key: MAINTENANCE_MODE_KEY, value: enabled, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: enabled, updatedAt: new Date() },
    });
  resetMaintenanceModeCache();
}
