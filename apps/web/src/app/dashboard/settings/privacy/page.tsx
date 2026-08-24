import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * Global User Privacy Settings Compatibility Route
 *
 * Redirects to the global user settings page at /settings/privacy.
 */
export default function DashboardPrivacySettingsPage() {
  redirect("/settings/privacy");
}
