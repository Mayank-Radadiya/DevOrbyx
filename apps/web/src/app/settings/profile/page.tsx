import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { User, Settings, Sparkles, Key, Shield } from "lucide-react";
import { db, users } from "@/db";
import { getServerSession } from "@/lib/auth";
import { ProfileForm } from "@/components/settings/profile-form";
import { NotificationPreferences } from "@/components/settings/notification-preferences";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "User Settings | Profile & Preferences | DevOrbit",
    description:
      "Manage your personal developer profile, visual appearance, and granular notification preferences.",
  };
}

export default async function UserProfileSettingsPage() {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in?callbackUrl=/settings/profile");
  }

  // Fetch latest database user profile
  let dbUser = null;
  try {
    const [found] = await db
      .select({
        id: users.id,
        githubUsername: users.githubUsername,
        email: users.email,
        avatarUrl: users.avatarUrl,
        emailVerified: users.emailVerified,
      })
      .from(users)
      .where(eq(users.id, session.user.id))
      .limit(1);

    dbUser = found;
  } catch {
    // If DB read fails, fallback to session data
  }

  const userProfile = {
    id: session.user.id,
    name: dbUser?.githubUsername || session.user.name || "Developer",
    githubUsername: dbUser?.githubUsername || session.user.name || "Developer",
    email: dbUser?.email || session.user.email || "",
    avatarUrl: dbUser?.avatarUrl || session.user.image || null,
    emailVerified: dbUser?.emailVerified ?? true,
  };

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-4xl space-y-8">
        {/* Page Header & Breadcrumbs */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-6">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <span className="flex items-center gap-1 hover:text-foreground transition-colors">
              <User className="size-3.5" />
              <span>Personal Settings</span>
            </span>
            <span>/</span>
            <span className="flex items-center gap-1 text-foreground font-semibold">
              <Settings className="size-3.5" />
              <span>Profile &amp; Preferences</span>
            </span>
          </div>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between pt-1">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
                <span>User Profile &amp; Preferences</span>
                <Badge
                  variant="secondary"
                  className="font-normal text-xs bg-secondary/80 text-secondary-foreground"
                >
                  Global
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm mt-1">
                Manage your personal identity, theme appearance, and granular notification delivery
                channels.
              </p>
            </div>

            <div className="hidden sm:flex items-center gap-2 self-start sm:self-auto pt-2 sm:pt-0">
              <Badge
                variant="outline"
                className="gap-1 text-xs border-primary/30 bg-primary/5 text-primary py-1 px-2.5 font-normal"
              >
                <Sparkles className="size-3 text-primary" />
                <span>DevOrbit Core</span>
              </Badge>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 border-b border-border/60 pb-px">
          <Link
            href="/settings/profile"
            className="flex items-center gap-2 px-3 py-2 text-xs sm:text-sm font-medium text-primary border-b-2 border-primary transition-colors"
            data-testid="tab-profile-settings"
          >
            <Settings className="size-3.5" />
            <span>Profile &amp; Preferences</span>
          </Link>
          <Link
            href="/settings/tokens"
            className="flex items-center gap-2 px-3 py-2 text-xs sm:text-sm font-medium text-muted-foreground hover:text-foreground transition-colors border-b-2 border-transparent"
            data-testid="tab-tokens-settings"
          >
            <Key className="size-3.5" />
            <span>Personal Access Tokens</span>
          </Link>
          <Link
            href="/settings/privacy"
            className="flex items-center gap-2 px-3 py-2 text-xs sm:text-sm font-medium text-muted-foreground hover:text-foreground transition-colors border-b-2 border-transparent"
            data-testid="tab-privacy-settings"
          >
            <Shield className="size-3.5" />
            <span>Data &amp; Privacy</span>
          </Link>
        </div>

        {/* 1. Personal Information Form */}
        <ProfileForm user={userProfile} />

        {/* 2. Appearance & Notification Preferences */}
        <NotificationPreferences />
      </div>
    </div>
  );
}
