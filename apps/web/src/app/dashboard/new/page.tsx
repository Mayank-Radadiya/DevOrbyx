import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { InfiniteGrid } from "@/components/motion/infinite-grid-integration";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { NewOrgCard } from "./new-org-card";

export const metadata: Metadata = {
  title: "Create Organization | DevOrbyx",
  description: "Create a new organization workspace for your engineering team on DevOrbyx.",
};

export default function NewOrganizationPage() {
  return (
    <div className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-zinc-50 text-foreground selection:bg-blue-500/20 selection:text-blue-900 transition-colors duration-300 dark:bg-[#050506] dark:selection:text-blue-200">
      {/* Full-Bleed Interactive Infinite Grid Background Canvas */}
      <InfiniteGrid className="fixed inset-0 z-0" />

      {/* Subtle Dynamic Vignette Overlay for Depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-1 bg-[radial-gradient(ellipse_80%_70%_at_50%_50%,rgba(248,249,250,0.4)_0%,rgba(228,231,236,0.92)_100%)] dark:bg-[radial-gradient(ellipse_80%_70%_at_50%_50%,rgba(5,5,6,0.25)_0%,rgba(5,5,6,0.92)_100%)]"
      />

      {/* Fine Film Grain Noise Layer */}
      <div
        aria-hidden="true"
        className="signin-noise pointer-events-none fixed inset-0 z-2 opacity-30 dark:opacity-70"
      />

      {/* Top Navigation Bar: Back to Site (Left) & Theme Toggle (Right) */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between p-6">
        <Link
          href="/"
          className="pointer-events-auto group inline-flex items-center gap-2 rounded-full border border-zinc-200/80 bg-white/80 px-3.5 py-1.5 text-xs font-medium text-zinc-600 shadow-xs backdrop-blur-xl transition-all duration-200 hover:border-zinc-300 hover:bg-white hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-white/5 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:bg-white/6 dark:hover:text-zinc-200"
        >
          <ArrowLeft className="size-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
          <span>Back to site</span>
        </Link>

        {/* Theme Toggle Button */}
        <div className="pointer-events-auto">
          <ThemeToggle
            className="flex size-9 items-center justify-center rounded-xl border border-zinc-200/80 bg-white/80 text-zinc-600 shadow-xs backdrop-blur-xl transition-all duration-200 hover:border-zinc-300 hover:bg-white hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:bg-white/6 dark:hover:text-zinc-200"
            iconClassName="size-4"
            start="top-right"
            variant="circle-blur"
          />
        </div>
      </header>

      {/* Centered Organization Creation Container */}
      <main className="relative z-10 flex w-full items-center justify-center px-4 py-16 sm:py-20">
        <NewOrgCard />
      </main>
    </div>
  );
}
