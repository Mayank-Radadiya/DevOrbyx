import { cn } from "@/lib/utils";

/** Keeps the invite and organization backdrops static until those pages adopt the shared frame. */
export function InfiniteGrid({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("pointer-events-none bg-surface", className)} />;
}
