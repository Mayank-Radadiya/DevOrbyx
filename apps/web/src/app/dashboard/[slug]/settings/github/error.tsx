"use client";

import { BillingSettingsError } from "@/components/settings/billing-settings-error";

/** Presents a retry action when this settings route fails to load. */
export default function Error({ retry }: { retry: () => void }) {
  return <BillingSettingsError title="GitHub App Integration" retry={retry} />;
}
