import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { Key, Settings, Shield, Sparkles, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PrivacySettings } from "@/components/settings/privacy-settings";
import { db, users } from "@/db";
import { getServerSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Data & Privacy | GDPR Data Portability & Account Deletion | DevOrbit",
    description:
      "Export your platform metadata in compliance with GDPR/CCPA or permanently delete your account.",
  };
}

export default async function DataAndPrivacySettingsPage() {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in?callbackUrl=/settings/privacy");
  }

  let dbUser = null;
  try {
    const [found] = await db
      .select({
        id: users.id,
        githubUsername: users.githubUsername,
        email: users.email,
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
    githubUsername: dbUser?.githubUsername || session.user.name || "Developer",
    email: dbUser?.email || session.user.email || "",
  };

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8" data-testid="privacy-settings-page">
      <div className="mx-auto max-w-4xl space-y-8">
        {/* Page Header & Breadcrumbs */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-6">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Link
              href="/settings/profile"
              className="flex items-center gap-1 hover:text-foreground transition-colors"
              data-testid="breadcrumb-personal-settings"
            >
              <User className="size-3.5" />
              <span>Personal Settings</span>
            </Link>
            <span>/</span>
            <span className="flex items-center gap-1 text-foreground font-semibold">
              <Shield className="size-3.5" />
              <span>Data &amp; Privacy</span>
            </span>
          </div>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between pt-1">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
                <span>Data &amp; Privacy</span>
                <Badge
                  variant="secondary"
                  className="font-normal text-xs bg-secondary/80 text-secondary-foreground"
                >
                  Global
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm mt-1">
                Exercise your data portability rights (GDPR/CCPA) or permanently delete your
                account.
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
            className="flex items-center gap-2 px-3 py-2 text-xs sm:text-sm font-medium text-muted-foreground hover:text-foreground transition-colors border-b-2 border-transparent"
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
            className="flex items-center gap-2 px-3 py-2 text-xs sm:text-sm font-medium text-primary border-b-2 border-primary transition-colors"
            data-testid="tab-privacy-settings"
          >
            <Shield className="size-3.5" />
            <span>Data &amp; Privacy</span>
          </Link>
        </div>

        {/* Privacy Settings Form & Controls */}
        <PrivacySettings user={userProfile} />
      </div>
    </div>
  );
}
