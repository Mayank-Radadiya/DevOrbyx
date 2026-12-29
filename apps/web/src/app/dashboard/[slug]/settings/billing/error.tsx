"use client";

import { BillingSettingsError } from "@/components/settings/billing-settings-error";

/** Shows a retry action when this settings route fails to load. */
export default function Error({ retry }: { retry: () => void }) {
  return <BillingSettingsError title="Billing & subscription" retry={retry} />;
}
