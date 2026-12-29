import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships } from "@/db";
import { getServerSession } from "@/lib/auth";
import { BillingSettingsFrame } from "@/components/settings/billing-settings-frame";
import { BudgetCapsManager } from "@/components/settings/budget-caps-manager";

export const dynamic = "force-dynamic";

interface BudgetsSettingsPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: BudgetsSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Budgets | ${slug} | DevOrbyx` };
}

/** Shows the budget cap controls to workspace owners. */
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
    <BillingSettingsFrame
      title="Budget caps"
      description="Owner-only. Limit LLM spend per issue, repository, or organization."
      breadcrumb={{ org, current: "Budgets" }}
    >
      <BudgetCapsManager orgId={org.id} />
    </BillingSettingsFrame>
  );
}
