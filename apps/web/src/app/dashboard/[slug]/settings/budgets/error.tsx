"use client";

import { BillingSettingsError } from "@/components/settings/billing-settings-error";

/** Shows the budgets route error in the workspace shell. */
export default function Error({ retry }: { retry: () => void }) {
  return <BillingSettingsError title="Budget caps" retry={retry} />;
}
