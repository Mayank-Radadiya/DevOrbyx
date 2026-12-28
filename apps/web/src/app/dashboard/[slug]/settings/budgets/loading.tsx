import {
  BillingSettingsLoading,
  SettingsPanelSkeleton,
} from "@/components/settings/billing-settings-loading";

/** Shows the budgets layout while its workspace data loads. */
export default function Loading() {
  return (
    <BillingSettingsLoading title="Budget caps">
      <SettingsPanelSkeleton className="h-44" />
      <SettingsPanelSkeleton className="h-20" />
    </BillingSettingsLoading>
  );
}
