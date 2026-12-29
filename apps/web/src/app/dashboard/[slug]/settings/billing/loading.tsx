import {
  BillingSettingsLoading,
  SettingsPanelSkeleton,
} from "@/components/settings/billing-settings-loading";

/** Shows the billing layout while its workspace data loads. */
export default function Loading() {
  return (
    <BillingSettingsLoading title="Billing & Subscription">
      <SettingsPanelSkeleton className="h-16" />
      <SettingsPanelSkeleton className="h-32" />
      <div className="grid gap-4 lg:grid-cols-3">
        <SettingsPanelSkeleton className="h-52" />
        <SettingsPanelSkeleton className="h-52" />
        <SettingsPanelSkeleton className="h-52" />
      </div>
    </BillingSettingsLoading>
  );
}
