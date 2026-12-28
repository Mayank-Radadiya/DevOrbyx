import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships } from "@/db";
import { getServerSession } from "@/lib/auth";
import { ByokKeysManager } from "@/components/settings/byok-keys-manager";

export const dynamic = "force-dynamic";

interface KeysSettingsPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: KeysSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Provider keys | ${slug} | DevOrbyx` };
}

/** Displays the organization’s provider keys settings for its owner. */
export default async function KeysSettingsPage({ params }: KeysSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/keys`);
  }

  const [org] = await db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);
  if (!org) notFound();

  const [membership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  // Owner-gated: non-owners never see key management.
  if (!membership || membership.role !== "owner") {
    redirect(`/dashboard/${slug}/settings/costs`);
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-8">
      <header className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">Provider keys</h1>
        <p className="max-w-prose text-sm text-muted-foreground">
          Use your own Anthropic or OpenAI API keys for this organization’s LLM calls. DevOrbyx
          stores the keys in Vault.
        </p>
        <p className="inline-block rounded-md bg-surface px-2 py-1 text-xs font-medium text-warning">
          Owner-only settings
        </p>
      </header>

      <ByokKeysManager orgId={org.id} />
    </div>
  );
}
