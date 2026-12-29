import { SecuritySettingsLoading } from "@/components/settings/security-settings-loading";

/** Shows a skeleton while settings load. */
export default function Loading() {
  return <SecuritySettingsLoading title="IP Allowlisting" layout="allowlist" />;
}
