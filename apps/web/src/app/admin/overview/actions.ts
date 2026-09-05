"use server";

import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/auth-utils";
import { setMaintenanceMode, getMaintenanceMode } from "@/lib/maintenance";
import {
  searchOrganizations,
  getPlatformKpis,
  getOpsOverview,
  type AdminOrgSearchResult,
  type PlatformKpiMetrics,
  type OpsOverview,
} from "@/lib/admin/telemetry";

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Ignore in non-Next.js runtime / unit test environments
  }
}

/**
 * Server Action: Toggles platform-wide maintenance mode.
 * Strictly gated with requireSuperAdmin.
 */
export async function toggleMaintenanceModeAction(
  enabled: boolean
): Promise<{ success: boolean; maintenanceMode: boolean; error?: string }> {
  try {
    await requireSuperAdmin();
    await setMaintenanceMode(enabled);
    safeRevalidatePath("/admin/overview");
    safeRevalidatePath("/status");
    return { success: true, maintenanceMode: enabled };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Failed to toggle maintenance mode";
    return { success: false, maintenanceMode: await getMaintenanceMode(), error: errorMsg };
  }
}

/**
 * Server Action: Searches organizations by name or slug with read-only metrics.
 * Strictly gated with requireSuperAdmin.
 */
export async function searchOrganizationsAction(
  query: string
): Promise<{ success: boolean; results: AdminOrgSearchResult[]; error?: string }> {
  try {
    await requireSuperAdmin();
    const results = await searchOrganizations(query);
    return { success: true, results };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Search failed";
    return { success: false, results: [], error: errorMsg };
  }
}

/**
 * Server Action: Forces an eviction and refresh of the cached platform KPIs.
 * Strictly gated with requireSuperAdmin.
 */
export async function refreshKpisAction(): Promise<{
  success: boolean;
  kpis?: PlatformKpiMetrics;
  error?: string;
}> {
  try {
    await requireSuperAdmin();
    const kpis = await getPlatformKpis({ forceFresh: true });
    safeRevalidatePath("/admin/overview");
    return { success: true, kpis };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Failed to refresh KPIs";
    return { success: false, error: errorMsg };
  }
}

/**
 * Task 156: Server Action: Re-fetches the cross-tenant ops overview
 * (always fresh, lists pre-capped at OPS_PAGE_LIMIT).
 * Strictly gated with requireSuperAdmin.
 */
export async function refreshOpsAction(): Promise<{
  success: boolean;
  ops?: OpsOverview;
  error?: string;
}> {
  try {
    await requireSuperAdmin();
    const ops = await getOpsOverview();
    safeRevalidatePath("/admin/overview");
    return { success: true, ops };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Failed to refresh ops overview";
    return { success: false, error: errorMsg };
  }
}
