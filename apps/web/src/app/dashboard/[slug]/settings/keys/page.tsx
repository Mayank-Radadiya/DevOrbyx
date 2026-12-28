import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { KeyRound } from "lucide-react";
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
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <KeyRound className="text-primary size-5" /> Provider keys
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Bring your own API keys for Anthropic or OpenAI. Keys are stored in Vault and used for
          this organization&apos;s LLM calls instead of the platform key.
        </p>
        <p className="mt-2 inline-block rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-xs text-amber-700 dark:text-amber-400">
          Owner-only settings
        </p>
      </div>

      <ByokKeysManager orgId={org.id} />
    </div>
  );
}
