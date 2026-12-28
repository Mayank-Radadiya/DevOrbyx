import {
  BillingSettingsLoading,
  SettingsPanelSkeleton,
} from "@/components/settings/billing-settings-loading";

/** Reserves space for the settings content while the workspace data loads. */
export default function Loading() {
  return (
    <BillingSettingsLoading title="GitHub App Integration">
      <SettingsPanelSkeleton className="h-20" />
      <SettingsPanelSkeleton className="h-24" />
    </BillingSettingsLoading>
  );
}
