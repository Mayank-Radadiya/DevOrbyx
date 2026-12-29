import { SecuritySettingsLoading } from "@/components/settings/security-settings-loading";

/** Reserves the security settings layout while workspace data loads. */
export default function Loading() {
  return <SecuritySettingsLoading title="Custom Policy Engine & Rules" layout="rules" />;
}
