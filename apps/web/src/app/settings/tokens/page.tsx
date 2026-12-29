import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { User, Key, Sparkles, Settings, Shield } from "lucide-react";
import { getServerSession } from "@/lib/auth";
import { listPersonalAccessTokens } from "@/lib/pat";
import { Badge } from "@/components/ui/badge";
import { TokenList } from "@/components/settings/token-list";
import type { PersonalAccessTokenResponse } from "@/lib/validations/token";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Personal Access Tokens | DevOrbyx",
    description:
      "Generate, view, and revoke personal access tokens to authenticate with the DevOrbyx API and CLI tools.",
  };
}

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
      className="min-h-screen bg-background p-4 sm:p-8"
      data-testid="personal-access-tokens-page"
    >
      <div className="mx-auto max-w-4xl space-y-8">
        {/* Page Header & Breadcrumbs */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-6">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Link
              href="/settings/profile"
              className="flex items-center gap-1 hover:text-foreground transition-colors"
              data-testid="breadcrumb-personal-settings"
            >
              <User className="size-3.5" />
              <span>Personal Settings</span>
            </Link>
            <span>/</span>
            <span className="flex items-center gap-1 text-foreground font-semibold">
              <Key className="size-3.5" />
              <span>Personal Access Tokens</span>
            </span>
          </div>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between pt-1">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
                <span>Personal Access Tokens</span>
                <Badge
                  variant="secondary"
                  className="font-normal text-xs bg-secondary/80 text-secondary-foreground"
                >
                  Global
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm mt-1">
                Tokens you have generated to authenticate your CLI tools, scripts, or external
                integrations with DevOrbyx.
              </p>
            </div>

            <div className="hidden sm:flex items-center gap-2 self-start sm:self-auto pt-2 sm:pt-0">
              <Badge
                variant="outline"
                className="gap-1 text-xs border-primary/30 bg-primary/5 text-primary py-1 px-2.5 font-normal"
              >
                <Sparkles className="size-3 text-primary" />
                <span>DevOrbyx Core</span>
              </Badge>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 border-b border-border/60 pb-px">
          <Link
            href="/settings/profile"
            className="flex items-center gap-2 px-3 py-2 text-xs sm:text-sm font-medium text-muted-foreground hover:text-foreground transition-colors border-b-2 border-transparent"
            data-testid="tab-profile-settings"
          >
            <Settings className="size-3.5" />
            <span>Profile &amp; Preferences</span>
          </Link>
          <Link
            href="/settings/tokens"
            className="flex items-center gap-2 px-3 py-2 text-xs sm:text-sm font-medium text-primary border-b-2 border-primary transition-colors"
            data-testid="tab-tokens-settings"
          >
            <Key className="size-3.5" />
            <span>Personal Access Tokens</span>
          </Link>
          <Link
            href="/settings/privacy"
            className="flex items-center gap-2 px-3 py-2 text-xs sm:text-sm font-medium text-muted-foreground hover:text-foreground transition-colors border-b-2 border-transparent"
            data-testid="tab-privacy-settings"
          >
            <Shield className="size-3.5" />
            <span>Data &amp; Privacy</span>
          </Link>
        </div>

        {/* Tokens Management List */}
        <TokenList initialTokens={initialTokens} />
      </div>
    </div>
  );
}
