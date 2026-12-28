import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { Building2, ChevronLeft, Download, Settings } from "lucide-react";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AuditExportView } from "@/components/audit/audit-export-view";

export const dynamic = "force-dynamic";

interface AuditExportPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: AuditExportPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Audit Export | ${slug} | DevOrbyx`,
    description: `Preview and export the audit ledger for ${slug} on DevOrbyx.`,
  };
}

export default async function AuditExportPage({ params }: AuditExportPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/audit`);
  }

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

  // Owner-only: export API enforces the same rule — defense in depth.
  if (!hasRequiredRole(currentUserRole, "owner")) {
    redirect(`/dashboard/${org.slug}/settings`);
  }

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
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
              <Download className="size-4" />
              <span>Audit Export</span>
            </span>
          </div>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                <span>Audit Log Export</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {org.slug}
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm">
                Preview the first 20 entries for a date range, then download the full export as CSV
                or JSON.
              </p>
            </div>

            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <ChevronLeft className="size-3.5" />
              <span>Back to Organization Settings</span>
            </Link>
          </div>
        </div>

        <Card className="border-border/80 shadow-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center gap-2">
              <Download className="text-primary size-5" />
              <CardTitle className="text-lg font-semibold">Export Controls</CardTitle>
            </div>
            <CardDescription>
              Pick a date range and format. The preview below confirms data presence before you
              download.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AuditExportView orgId={org.id} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
