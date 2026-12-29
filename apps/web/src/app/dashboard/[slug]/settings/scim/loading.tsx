import { SecuritySettingsLoading } from "@/components/settings/security-settings-loading";

/** Reserves the security settings layout while workspace data loads. */
export default function Loading() {
  return <SecuritySettingsLoading title="SCIM 2.0 Directory Sync" layout="scim" />;
}
