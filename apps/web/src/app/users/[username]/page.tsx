import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MarketingFooter } from "@/components/marketing/marketing-footer";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { RecentActivityList } from "@/components/users/recent-activity-list";
import { StatsGrid } from "@/components/users/stats-grid";
import { getContributorProfileByUsername } from "@/lib/users/stats";

export const dynamic = "force-dynamic";

interface ProfilePageProps {
  params: Promise<{ username: string }>;
}

export async function generateMetadata({ params }: ProfilePageProps): Promise<Metadata> {
  const { username } = await params;
  const handle = decodeURIComponent(username);
  return {
    title: `@${handle} | DevOrbyx`,
    description: `AI-assisted contribution stats for @${handle} on DevOrbyx.`,
  };
}

/**
 * Public contributor profile (Task 192). No auth check — proxy leaves
 * /users/* unguarded. factual stats + recent runs/PRs only.
 */
export default async function UserProfilePage({ params }: ProfilePageProps) {
  const { username } = await params;
  const profile = await getContributorProfileByUsername(decodeURIComponent(username));

  if (!profile) {
    notFound();
  }

  const joined = new Date(profile.user.createdAt).toLocaleDateString([], {
    month: "short",
    year: "numeric",
  });

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <MarketingHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 p-4 sm:p-8">
        <div className="flex items-center gap-4 border-b border-border/60 pb-5">
          <Avatar className="size-16 ring-1 ring-border">
            {profile.user.avatarUrl && (
              <AvatarImage src={profile.user.avatarUrl} alt={profile.user.githubUsername} />
            )}
            <AvatarFallback className="bg-primary/10 text-lg font-semibold text-primary">
              {profile.user.githubUsername.slice(0, 2).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <h1
              data-testid="profile-username"
              className="truncate text-2xl font-bold tracking-tight"
            >
              @{profile.user.githubUsername}
            </h1>
            <p className="text-sm text-muted-foreground">DevOrbyx contributor · Joined {joined}</p>
          </div>
        </div>

        <StatsGrid stats={profile.stats} />
        <RecentActivityList activities={profile.recentActivity} />
      </main>
      <MarketingFooter />
    </div>
  );
}
