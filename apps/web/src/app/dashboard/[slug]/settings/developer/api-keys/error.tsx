"use client";

import { ApiKeysSettingsError } from "@/components/settings/api-keys-settings-state";

/** Lets the user retry loading key settings. */
export default function Error({ retry }: { retry: () => void }) {
  return <ApiKeysSettingsError title="Developer API Keys" retry={retry} />;
}
