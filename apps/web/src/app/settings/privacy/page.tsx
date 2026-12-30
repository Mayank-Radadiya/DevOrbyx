import { PageHeader } from "@/components/redesign/page-header";
import { PersonalSettingsNav } from "@/components/settings/profile-form";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { PrivacySettings } from "@/components/settings/privacy-settings";
import { db, users } from "@/db";
import { getServerSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Data & Privacy | GDPR Data Portability & Account Deletion",
    description:
      "Export your platform metadata in compliance with GDPR/CCPA or permanently delete your account.",
  };
}

/** Loads the signed-in account’s privacy settings. */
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
    <div
      className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8 sm:px-6 lg:px-8"
      data-testid="privacy-settings-page"
    >
      <PersonalSettingsNav active="privacy" />
      <PageHeader
        title="Data & Privacy"
        description="Export your personal data or manage account deletion."
      />
      <PrivacySettings user={userProfile} />
    </div>
  );
}
