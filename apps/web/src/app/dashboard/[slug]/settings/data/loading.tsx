import {
  BillingSettingsLoading,
  SettingsPanelSkeleton,
} from "@/components/settings/billing-settings-loading";

/** Reserves space for the settings content while the workspace data loads. */
export default function Loading() {
  return (
    <BillingSettingsLoading title="Data & Retention">
      <SettingsPanelSkeleton className="h-16" />
      <SettingsPanelSkeleton className="h-20" />
    </BillingSettingsLoading>
  );
}
