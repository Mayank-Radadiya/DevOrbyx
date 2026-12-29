import type { ReactNode } from "react";

/** Places workspace analytics inside the existing dashboard content landmark. */
export default function AnalyticsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto min-w-0 max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">{children}</div>
  );
}
