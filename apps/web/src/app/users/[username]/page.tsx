import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getContributorProfileByUsername } from "@/lib/users/stats";
import { ProfileDetails, ProfileView } from "./profile-view";

export const dynamic = "force-dynamic";

interface ProfilePageProps {
  params: Promise<{ username: string }>;
}

/** Identifies the requested public contributor in page metadata. */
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

  return (
    <ProfileView>
      <ProfileDetails {...profile} />
    </ProfileView>
  );
}
