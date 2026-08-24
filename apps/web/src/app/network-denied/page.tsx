import type { Metadata } from "next";
import { ShieldX } from "lucide-react";

export const metadata: Metadata = {
  title: "Network Access Denied | DevOrbit",
};

/**
 * Task 119 — static 403 target for requests blocked by organization IP
 * allowlisting. The proxy rewrites denied page navigations here.
 */
export default function NetworkDeniedPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-4 rounded-xl border border-border/80 bg-card p-8 text-center shadow-sm">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10">
          <ShieldX className="size-6 text-destructive" />
        </span>
        <h1 className="text-xl font-bold tracking-tight text-foreground">Network Access Denied</h1>
        <p className="text-muted-foreground text-sm">
          Your current IP address is outside the allowed network ranges for this organization.
          Connect through an approved VPN or office network, then try again.
        </p>
        <p className="text-muted-foreground text-xs">
          If you believe this is a mistake, contact your organization administrator.
        </p>
      </div>
    </div>
  );
}
