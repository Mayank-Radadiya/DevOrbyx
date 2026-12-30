import { PageHeader } from "@/components/redesign/page-header";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { getServerSession } from "@/lib/auth";
import { PersonalSettingsNav, ProfileForm } from "@/components/settings/profile-form";
import { NotificationPreferences } from "@/components/settings/notification-preferences";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "User Settings | Profile & Preferences",
    description:
      "Manage your personal developer profile, visual appearance, and granular notification preferences.",
  };
}

/** Loads the signed-in account’s profile settings. */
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
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <PersonalSettingsNav active="profile" />
      <PageHeader
        title="User Profile & Preferences"
        description="Update your developer profile, appearance, and notifications."
      />
      <ProfileForm user={userProfile} />
      <NotificationPreferences />
    </div>
  );
}
