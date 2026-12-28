import { SecuritySettingsLoading } from "@/components/settings/security-settings-loading";

/** Shows a skeleton while settings load. */
export default function Loading() {
  return <SecuritySettingsLoading title="SCIM 2.0 Directory Sync" layout="identity" />;
}
