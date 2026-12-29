"use client";

import { SecuritySettingsError } from "@/components/settings/security-settings-error";

/** Lets the user retry loading settings. */
export default function Error({ retry }: { retry: () => void }) {
  return <SecuritySettingsError title="Custom Policy Engine & Rules" retry={retry} />;
}
