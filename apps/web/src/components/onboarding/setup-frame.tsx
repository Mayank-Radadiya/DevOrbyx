import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ThemeToggle } from "@/components/motion/theme-toggle";

/** Gives standalone setup and invitation flows a quiet header and a readable form width. */
export function SetupFrame({
  children,
  backLabel = "Home",
}: {
  children: ReactNode;
  backLabel?: string;
}) {
  return (
    <div className="flex min-h-svh flex-col bg-bg text-text">
      <header className="border-b border-hairline">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-2 sm:px-6">
          <Link
            href="/"
            className="inline-flex min-h-(--target) items-center gap-2 rounded-md px-2 text-ui font-medium text-text-muted hover:bg-surface-hover hover:text-text"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            {backLabel}
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <div className="grid flex-1 place-items-center px-4 py-8 sm:px-6 sm:py-12">
        <div className="w-full min-w-0 max-w-lg">{children}</div>
      </div>
    </div>
  );
}
