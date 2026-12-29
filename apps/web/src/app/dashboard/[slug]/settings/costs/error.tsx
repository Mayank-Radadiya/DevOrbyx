"use client";

import { BillingSettingsError } from "@/components/settings/billing-settings-error";

/** Shows the costs route error in the workspace shell. */
export default function Error({ retry }: { retry: () => void }) {
  return <BillingSettingsError title="LLM spend" retry={retry} />;
}
