"use client";

import { BillingSettingsError } from "@/components/settings/billing-settings-error";

/** Shows the billing route error in the workspace shell. */
export default function Error({ retry }: { retry: () => void }) {
  return <BillingSettingsError title="Billing & Subscription" retry={retry} />;
}
