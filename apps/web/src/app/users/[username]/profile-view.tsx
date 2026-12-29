import type { ReactNode } from "react";
import { PublicFooter } from "@/components/marketing/public-footer";
import { PublicHeader } from "@/components/marketing/public-header";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { RecentActivityList } from "@/components/users/recent-activity-list";
import { StatsGrid } from "@/components/users/stats-grid";
import type { ContributorProfile } from "@/lib/users/stats";

/** Frames a contributor profile with the public navigation. */
export function ProfileView({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text">
      <a
        href="#profile-content"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:start-4 focus-visible:top-2 focus-visible:z-60 focus-visible:rounded-lg focus-visible:bg-bg focus-visible:px-4 focus-visible:py-2"
      >
        Skip to main content
      </a>
      <PublicHeader />
      <div
        id="profile-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-5xl flex-1 scroll-mt-16 space-y-8 px-4 py-10 sm:px-6 sm:py-14 xl:px-8"
      >
        {children}
      </div>
      <PublicFooter />
    </div>
  );
}

/** Displays a public identity, four contribution counts and recent activity. */
export function ProfileDetails({ user, stats, recentActivity }: Omit<ContributorProfile, "user"> & {
  user: Omit<ContributorProfile["user"], "id">;
}) {
  const joined = new Date(user.createdAt).toLocaleDateString([], {
    month: "short",
    year: "numeric",
  });

  return (
    <>
      <header className="flex items-start gap-4 border-b border-hairline pb-6 sm:items-center">
        <Avatar className="size-14 shrink-0 ring-1 ring-hairline sm:size-16">
          {user.avatarUrl ? <AvatarImage src={user.avatarUrl} alt="" /> : null}
          <AvatarFallback className="bg-surface text-title font-medium text-text-muted">
            {user.githubUsername.slice(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 space-y-1">
          <h1 data-testid="profile-username" className="text-display font-medium tracking-display wrap-anywhere" translate="no">
            @{user.githubUsername}
          </h1>
          <p className="text-caption text-text-muted">
            DevOrbyx contributor · Joined <time dateTime={user.createdAt}>{joined}</time>
          </p>
        </div>
      </header>
      <StatsGrid stats={stats} />
      <RecentActivityList activities={recentActivity} />
    </>
  );
}
