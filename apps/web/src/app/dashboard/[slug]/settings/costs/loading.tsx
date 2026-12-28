import {
  BillingSettingsLoading,
  SettingsPanelSkeleton,
} from "@/components/settings/billing-settings-loading";

/** Shows the costs layout while its workspace data loads. */
export default function Loading() {
  return (
    <BillingSettingsLoading title="LLM spend">
      <SettingsPanelSkeleton className="h-10" />
      <SettingsPanelSkeleton className="h-48" />
      <div className="grid gap-4 lg:grid-cols-2">
        <SettingsPanelSkeleton className="h-20" />
        <SettingsPanelSkeleton className="h-20" />
      </div>
      <SettingsPanelSkeleton className="h-20" />
    </BillingSettingsLoading>
  );
}
