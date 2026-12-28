import { ApiKeysSettingsLoading } from "@/components/settings/api-keys-settings-state";

/** Shows the key settings skeleton while the route loads. */
export default function Loading() {
  return <ApiKeysSettingsLoading title="Provider keys" providerKeys />;
}
