import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { Building2, ChevronRight, Wallet } from "lucide-react";
import { db, orgs, orgMemberships } from "@/db";
import { getServerSession } from "@/lib/auth";
import { BudgetCapsManager } from "@/components/settings/budget-caps-manager";

export const dynamic = "force-dynamic";

interface BudgetsSettingsPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: BudgetsSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Budgets | ${slug} | DevOrbyx` };
}

export default async function BudgetsSettingsPage({ params }: BudgetsSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/budgets`);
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

  // Owner-gated: non-owners never see the management UI.
  if (!membership || membership.role !== "owner") {
    redirect(`/dashboard/${slug}/settings/costs`);
  }

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
            <Link
              href={`/dashboard/${org.slug}`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="hover:text-foreground transition-colors"
            >
              Settings
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="text-foreground">Budgets</span>
          </div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <Wallet className="size-6" /> Budget caps
          </h1>
          <p className="text-muted-foreground text-sm">
            Owner-only. Limit LLM spend per issue, repository, or organization.
          </p>
        </div>

        <BudgetCapsManager orgId={org.id} />
      </div>
    </div>
  );
}
