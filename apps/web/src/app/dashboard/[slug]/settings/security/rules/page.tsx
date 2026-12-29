import { WorkspaceSettingsFrame } from "@/components/settings/workspace-settings-frame";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { customRules, db, orgMemberships, orgs, type CustomRule, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { CustomRulesView } from "@/components/security/rules/custom-rules-view";
import {
  createCustomRule,
  deleteCustomRule,
  toggleCustomRuleActive,
  updateCustomRule,
} from "./actions";

export const dynamic = "force-dynamic";

interface CustomRulesSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({
  params,
}: CustomRulesSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Custom Policy Engine & Rules | ${slug}`,
    description: `Configure deterministic regex security rules and coding standards for ${slug} on DevOrbyx.`,
  };
}

/**
 * Task 132 — Custom Policy Engine & Rule Builder UI.
 * Allows organization maintainers/owners to define, test, and enforce custom regex policy rules.
 */
export default async function CustomRulesSettingsPage({ params }: CustomRulesSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/security/rules`);
  }

  // 1. Fetch organization details
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Check current user's membership and permissions (maintainer/owner required)
  const [userMembership] = await db
    .select({
      role: orgMemberships.role,
    })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  const currentUserRole = userMembership.role as OrgRole;
  const canManage = hasRequiredRole(currentUserRole, "maintainer");

  // 3. Fetch all custom rules configured for this organization
  const rulesRows = await db
    .select()
    .from(customRules)
    .where(eq(customRules.orgId, org.id))
    .orderBy(desc(customRules.createdAt));

  const initialRules: CustomRule[] = rulesRows;

  return (
    <WorkspaceSettingsFrame org={org} path="security/rules" role={currentUserRole}>
      <CustomRulesView
        initialRules={initialRules}
        orgSlug={slug}
        canManage={canManage}
        actions={
          canManage
            ? {
                createAction: createCustomRule.bind(null, slug),
                updateAction: updateCustomRule.bind(null, slug),
                deleteAction: deleteCustomRule.bind(null, slug),
                toggleAction: toggleCustomRuleActive.bind(null, slug),
              }
            : undefined
        }
      />
    </WorkspaceSettingsFrame>
  );
}
