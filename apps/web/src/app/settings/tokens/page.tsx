import { PageHeader } from "@/components/redesign/page-header";
import { PersonalSettingsNav } from "@/components/settings/profile-form";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth";
import { listPersonalAccessTokens } from "@/lib/pat";
import { TokenList } from "@/components/settings/token-list";
import type { PersonalAccessTokenResponse } from "@/lib/validations/token";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Personal Access Tokens",
    description:
      "Generate, view, and revoke personal access tokens to authenticate with the DevOrbyx API and CLI tools.",
  };
}

/** Loads the signed-in account’s tokens settings. */
export default async function PersonalAccessTokensPage() {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in?callbackUrl=/settings/tokens");
  }

  let initialTokens: PersonalAccessTokenResponse[] = [];
  try {
    const rawTokens = await listPersonalAccessTokens(session.user.id);
    initialTokens = rawTokens.map((t) => ({
      id: t.id,
      name: t.name,
      prefix: t.prefix,
      expiresAt: t.expiresAt ? new Date(t.expiresAt).toISOString() : null,
      lastUsedAt: t.lastUsedAt ? new Date(t.lastUsedAt).toISOString() : null,
      createdAt: new Date(t.createdAt).toISOString(),
    }));
  } catch {
    // If DB read fails, fallback to empty list
    initialTokens = [];
  }

  return (
    <div
      className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8 sm:px-6 lg:px-8"
      data-testid="personal-access-tokens-page"
    >
      <PersonalSettingsNav active="tokens" />
      <PageHeader
        title="Personal Access Tokens"
        description="Manage tokens that authenticate your API requests, CLI sessions, and integrations."
      />
      <TokenList initialTokens={initialTokens} />
    </div>
  );
}
