import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { Building2, ChevronLeft, Lock, Settings, ShieldCheck } from "lucide-react";
import { db, ipAllowlists, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { IpAllowlistManager, type IpAllowlistRule } from "./ip-allowlist-manager";

export const dynamic = "force-dynamic";

interface SecuritySettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: SecuritySettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Security | ${slug} | DevOrbyx`,
    description: `Network access restrictions for ${slug} on DevOrbyx.`,
  };
}

/**
 * Task 119 — Organization IP allowlisting (Enterprise feature).
 *
 * Gates (defense in depth — the API routes enforce the same rules):
 * 1. Owner-only: only owners may view or change network restrictions.
 * 2. Enterprise tier: the org must be on the enterprise plan.
 */
export default async function SecuritySettingsPage({ params }: SecuritySettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/security`);
  }

  // 1. Fetch organization details
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
      plan: orgs.plan,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Check current user's membership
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

  // 3. Owner gate
  if (currentUserRole !== "owner") {
    redirect(`/dashboard/${org.slug}/settings`);
  }

  // 4. Enterprise tier gate
  const isEnterprise = org.plan === "enterprise";

  let initialRules: IpAllowlistRule[] = [];
  if (isEnterprise) {
    const rows = await db
      .select({
        id: ipAllowlists.id,
        cidrBlock: ipAllowlists.cidrBlock,
        description: ipAllowlists.description,
        createdAt: ipAllowlists.createdAt,
      })
      .from(ipAllowlists)
      .where(eq(ipAllowlists.orgId, org.id))
      .orderBy(desc(ipAllowlists.createdAt));

    initialRules = rows.map((row) => ({
      id: row.id,
      cidrBlock: row.cidrBlock,
      description: row.description,
      createdAt: new Date(row.createdAt).toISOString(),
    }));
  }

  return (
    <div className="min-w-0 px-4 py-6 sm:px-6 sm:py-8">
      <div className="mx-auto w-full min-w-0 max-w-5xl space-y-6">
        {/* Page Header */}
        <div className="flex flex-col gap-2 border-b border-border pb-5">
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-2.5 text-sm text-muted-foreground"
          >
            <span className="flex min-w-0 items-center gap-1.5 wrap-anywhere">
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </span>
            <span aria-hidden="true">/</span>
            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="flex items-center gap-1.5 hover:text-foreground focus-visible:rounded-(--radius-control) focus-visible:ring-2 focus-visible:ring-ring transition-colors duration-(--duration-press) motion-reduce:transition-none"
            >
              <Settings className="size-4" />
              <span>Settings</span>
            </Link>
            <span aria-hidden="true">/</span>
            <span
              aria-current="page"
              className="flex items-center gap-1.5 font-medium text-foreground"
            >
              <ShieldCheck className="size-4" />
              <span>Network Security</span>
            </span>
          </nav>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
                <span>IP Allowlisting</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {org.slug}
                </Badge>
              </h1>
              <p className="max-w-prose text-sm text-muted-foreground">
                Restrict {org.name} dashboard and API access to trusted corporate networks.
              </p>
            </div>

            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground focus-visible:rounded-(--radius-control) focus-visible:ring-2 focus-visible:ring-ring transition-colors duration-(--duration-press) motion-reduce:transition-none"
            >
              <ChevronLeft className="size-3.5" />
              <span>Back to Organization Settings</span>
            </Link>
          </div>
        </div>

        {isEnterprise ? (
          <IpAllowlistManager orgId={org.id} initialRules={initialRules} />
        ) : (
          <Card className="border-border">
            <CardHeader className="pb-4">
              <div className="flex items-center gap-2">
                <Lock className="text-muted-foreground size-5" />
                <CardTitle className="text-lg font-semibold">
                  <h2>Enterprise Feature</h2>
                </CardTitle>
              </div>
              <CardDescription>
                IP allowlisting restricts your entire organization to specific network ranges.
                Upgrade to the Enterprise plan to enable it.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                render={<Link href={`/dashboard/${org.slug}/settings/billing`} />}
                className="w-full sm:w-auto"
              >
                <span>View Plans</span>
                <span aria-hidden="true">&rarr;</span>
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
