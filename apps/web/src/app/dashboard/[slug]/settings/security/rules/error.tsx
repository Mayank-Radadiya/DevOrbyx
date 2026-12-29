"use client";

import { SecuritySettingsError } from "@/components/settings/security-settings-error";

/** Shows a retry action when this settings route fails to load. */
export default function Error({ retry }: { retry: () => void }) {
  return <SecuritySettingsError title="Custom policy rules" retry={retry} />;
}
