import { Skeleton } from "@/components/ui/skeleton";

/**
 * Task 86 — instant loading state for the organization dashboard.
 * Mirrors the page's centered max-w-md stack so the swap from skeleton
 * to content causes zero layout shift.
 */
export default function OrgDashboardLoading() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
      <div className="max-w-md space-y-4">
        <Skeleton className="mx-auto h-9 w-56" />
        <div className="space-y-2">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="mx-auto h-5 w-3/4" />
        </div>
        <Skeleton className="mx-auto h-10 w-44 rounded-lg" />
      </div>
    </div>
  );
}
