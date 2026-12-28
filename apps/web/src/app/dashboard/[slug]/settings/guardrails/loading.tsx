import {
  BillingSettingsLoading,
  SettingsPanelSkeleton,
} from "@/components/settings/billing-settings-loading";

/** Reserves space for the settings content while the workspace data loads. */
export default function Loading() {
  return (
    <BillingSettingsLoading title="Custom AI Guardrails">
      <SettingsPanelSkeleton className="h-12" />
      <SettingsPanelSkeleton className="h-40" />
    </BillingSettingsLoading>
  );
}
