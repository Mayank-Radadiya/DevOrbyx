import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import {
  Building2,
  ChevronLeft,
  Fingerprint,
  Lock,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { getSpConfig, listConnections, type PublicSsoConnection } from "@/lib/sso/connections";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { SSOConfiguration } from "@/components/settings/sso-configuration";

export const dynamic = "force-dynamic";

interface SsoSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: SsoSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Single Sign-On | ${slug} | DevOrbyx`,
    description: `Configure SAML and OIDC Single Sign-On for ${slug} on DevOrbyx.`,
  };
}

export default async function SsoSettingsPage({ params }: SsoSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/sso`);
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
  let connections: PublicSsoConnection[] = [];
  let spConfig = { acsUrl: "", entityId: "", baseUrl: "" };

  if (isEnterprise) {
    [connections, spConfig] = await Promise.all([listConnections(org.id), getSpConfig()]);
  }

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8" data-testid="sso-settings-page">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Breadcrumb & Navigation Header */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground text-sm">
            <span className="flex items-center gap-1.5 hover:text-foreground transition-colors">
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </span>
            <span>/</span>
            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Settings className="size-4" />
              <span>Settings</span>
            </Link>
            <span>/</span>
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Fingerprint className="size-4" />
              <span>Single Sign-On</span>
            </span>
          </div>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                <span>Single Sign-On (SAML / OIDC)</span>
                <Badge
                  variant={isEnterprise ? "default" : "secondary"}
                  className="font-normal text-xs"
                >
                  {isEnterprise ? "Enterprise" : "Upgrade Required"}
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm">
                Let your team sign in through your corporate Identity Provider (Okta, Azure AD,
                Google Workspace).
              </p>
            </div>

            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <ChevronLeft className="size-3.5" />
              <span>Back to Settings</span>
            </Link>
          </div>
        </div>

        {/* Enterprise Upgrade Paywall Card (if not on enterprise tier) */}
        {!isEnterprise ? (
          <Card
            className="border-primary/20 bg-gradient-to-br from-card via-card to-primary/5 shadow-md"
            data-testid="sso-upgrade-paywall"
          >
            <CardHeader className="pb-4">
              <div className="flex items-center gap-2">
                <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Lock className="size-5" />
                </span>
                <div>
                  <CardTitle className="text-xl font-bold">Enterprise Feature</CardTitle>
                  <CardDescription>
                    SAML and OIDC Single Sign-On are exclusive to the Enterprise tier.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                <div className="rounded-lg border border-border/80 bg-background/50 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-primary font-medium text-sm">
                    <ShieldCheck className="size-4" />
                    <span>Corporate Identities</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Authenticate against Okta, Azure AD, or Google Workspace with signed SAML
                    assertions your IT team controls.
                  </p>
                </div>

                <div className="rounded-lg border border-border/80 bg-background/50 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-primary font-medium text-sm">
                    <Users className="size-4" />
                    <span>Just-In-Time Provisioning</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Employees get a DevOrbyx account on first sign-in and are attached to your
                    organization automatically.
                  </p>
                </div>

                <div className="rounded-lg border border-border/80 bg-background/50 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-primary font-medium text-sm">
                    <Sparkles className="size-4" />
                    <span>Domain Enforcement</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Require every user on your email domain to authenticate through your Identity
                    Provider.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                <Link
                  href={`/dashboard/${org.slug}/settings/billing`}
                  className="w-full sm:w-auto inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary/90"
                  data-testid="upgrade-billing-link"
                >
                  <span>Upgrade to Enterprise</span>
                </Link>
                <a
                  href="mailto:sales@devorbit.io?subject=DevOrbyx%20Enterprise%20SSO%20Inquiry"
                  className="w-full sm:w-auto inline-flex items-center justify-center rounded-lg border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground shadow-xs transition-colors hover:bg-muted"
                >
                  <span>Contact Sales</span>
                </a>
              </div>
            </CardContent>
          </Card>
        ) : (
          /* Enterprise SSO Configuration Section */
          <SSOConfiguration
            orgId={org.id}
            orgSlug={org.slug}
            initialConnections={connections}
            spConfig={spConfig}
          />
        )}
      </div>
    </div>
  );
}
