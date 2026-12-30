import type { Metadata } from "next";
import { ShieldX } from "lucide-react";

export const metadata: Metadata = {
  title: "Network Access Denied",
};

/** Explains the organization IP restriction and how to regain access. */
export default function NetworkDeniedPage() {
  return (
    <div className="grid min-h-svh place-items-center bg-bg px-4 py-8 sm:px-6">
      <section
        aria-labelledby="network-denied-title"
        className="w-full max-w-lg space-y-4 rounded-xl border border-hairline bg-panel p-4 sm:p-8"
      >
        <span className="inline-flex items-center gap-2 rounded-md bg-tint-danger px-2 py-1 text-caption font-medium text-danger">
          <ShieldX className="size-4" aria-hidden="true" />
          HTTP 403
        </span>
        <h1 id="network-denied-title" className="text-display font-medium tracking-display">
          Network Access Denied
        </h1>
        <p className="text-ui text-text-muted">
          Your current IP address is outside the allowed network ranges for this organization.
        </p>
        <div className="space-y-2 border-t border-hairline pt-4 text-ui">
          <p className="font-medium">
            Connect through an approved VPN or office network, then try again.
          </p>
          <p className="text-text-muted">
            If you believe this is a mistake, contact your organization administrator.
          </p>
        </div>
      </section>
    </div>
  );
}
