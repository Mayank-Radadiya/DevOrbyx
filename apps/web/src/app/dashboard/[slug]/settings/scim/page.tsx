import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { Building2, ChevronLeft, Key, Lock, Settings, Shield, Sparkles, Users } from "lucide-react";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { getScimBaseUrl, getScimTokenForOrg } from "@/lib/scim";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { ScimConfig } from "@/components/settings/scim-config";

export const dynamic = "force-dynamic";

interface ScimSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: ScimSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `SCIM 2.0 Directory Sync | ${slug} | DevOrbyx`,
    description: `Configure SCIM 2.0 automated user provisioning and directory sync for ${slug} on DevOrbyx.`,
  };
}

export default async function ScimSettingsPage({ params }: ScimSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/scim`);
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

  // 2. Check current user's membership and active role (Must be owner)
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
  if (currentUserRole !== "owner") {
    redirect(`/dashboard/${org.slug}/settings`);
  }

  const isEnterprise = org.plan === "enterprise";
  const token = isEnterprise ? await getScimTokenForOrg(org.id) : null;
  const baseUrl = `${getScimBaseUrl()}/api/scim/v2/${org.id}`;

  return (
    <div className="min-w-0 px-4 py-6 sm:px-6 sm:py-8" data-testid="scim-settings-page">
      <div className="mx-auto w-full min-w-0 max-w-5xl space-y-6">
        {/* Breadcrumb & Navigation Header */}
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
              <Key className="size-4" />
              <span>SCIM 2.0</span>
            </span>
          </nav>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
                <span>SCIM 2.0 Directory Sync</span>
                <Badge
                  variant={isEnterprise ? "default" : "secondary"}
                  className="font-normal text-xs"
                >
                  {isEnterprise ? "Enterprise" : "Upgrade Required"}
                </Badge>
              </h1>
              <p className="max-w-prose text-sm text-muted-foreground">
                Automate employee onboarding and instant de-provisioning from your Identity Provider
                (Okta, Azure AD, OneLogin).
              </p>
            </div>

            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground focus-visible:rounded-(--radius-control) focus-visible:ring-2 focus-visible:ring-ring transition-colors duration-(--duration-press) motion-reduce:transition-none"
            >
              <ChevronLeft className="size-3.5" />
              <span>Back to Settings</span>
            </Link>
          </div>
        </div>

        {/* Enterprise Upgrade Paywall Card (if not on enterprise tier) */}
        {!isEnterprise ? (
          <Card className="bg-surface" data-testid="scim-upgrade-paywall">
            <CardHeader className="pb-4">
              <div className="flex items-center gap-2">
                <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Lock className="size-5" />
                </span>
                <div>
                  <CardTitle className="text-xl font-semibold">
                    <h2>Enterprise Feature</h2>
                  </CardTitle>
                  <CardDescription>
                    SCIM 2.0 directory sync and SAML Single Sign-On are exclusive to the Enterprise
                    tier.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2">
                <div className="rounded-lg border border-border bg-background p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-primary font-medium text-sm">
                    <Users className="size-4" />
                    <span>Auto-Provisioning</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Automatically create accounts for new employees as soon as they are assigned in
                    your IdP.
                  </p>
                </div>

                <div className="rounded-lg border border-border bg-background p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-primary font-medium text-sm">
                    <Shield className="size-4" />
                    <span>Instant Offboarding</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    De-provisioning in Okta or Azure AD immediately revokes organization access and
                    invalidates tokens.
                  </p>
                </div>

                <div className="rounded-lg border border-border bg-background p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-primary font-medium text-sm">
                    <Sparkles className="size-4" />
                    <span>Unlimited Scale</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Custom compliance, dedicated audit retention, and enterprise-grade SLA support.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                <Button
                  render={<Link href={`/dashboard/${org.slug}/settings/billing`} />}
                  className="w-full sm:w-auto"
                  data-testid="upgrade-billing-link"
                >
                  <span>Upgrade to Enterprise</span>
                </Button>
                <Button
                  variant="outline"
                  render={
                    <a href="mailto:sales@devorbit.io?subject=DevOrbyx%20Enterprise%20SCIM%20Inquiry" />
                  }
                  className="w-full sm:w-auto"
                >
                  Contact Sales
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          /* Enterprise SCIM Configuration Section */
          <ScimConfig orgId={org.id} orgSlug={org.slug} initialToken={token} baseUrl={baseUrl} />
        )}
      </div>
    </div>
  );
}
