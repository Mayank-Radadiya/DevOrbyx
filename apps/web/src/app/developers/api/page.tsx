import type { Metadata } from "next";
import Link from "next/link";

// swagger-ui-react ships client-only CSS; prevent static prerendering
export const dynamic = "force-dynamic";
import { Header } from "@/components/layout/header";
import { AuthGuide } from "@/components/developers/auth-guide";
import { SwaggerViewer } from "@/components/developers/swagger-viewer";
import { Badge } from "@/components/ui/badge";
import { Code2, BookOpen, Key, Layers, ExternalLink } from "lucide-react";

export const metadata: Metadata = {
  title: "Developer API Reference | OpenAPI Specification | DevOrbyx",
  description:
    "Explore DevOrbyx's public developer REST APIs, OpenAPI 3.0 specification, Personal Access Token authentication, and interactive playground.",
  openGraph: {
    title: "DevOrbyx Developer API Reference",
    description:
      "Interactive OpenAPI 3.0 specification and Personal Access Token guides for the DevOrbyx developer platform.",
  },
};

export default function DeveloperApiPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background" data-testid="developer-api-page">
      {/* Top Persistent Global Navigation */}
      <Header />

      {/* Main Documentation Container */}
      <main className="flex-1 pb-20">
        <div className="mx-auto max-w-(--breakpoint-2xl) px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-10">
          {/* Breadcrumbs & Page Hero Header */}
          <div className="space-y-4 border-b border-border/60 pb-8">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Link href="/dashboard" className="hover:text-foreground transition-colors">
                DevOrbyx
              </Link>
              <span>/</span>
              <span className="text-muted-foreground">Developers</span>
              <span>/</span>
              <span className="text-foreground font-semibold flex items-center gap-1">
                <Code2 className="size-3.5 text-primary" />
                <span>API Reference</span>
              </span>
            </div>

            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-2 max-w-3xl">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
                    Developer API Reference
                  </h1>
                  <Badge
                    variant="outline"
                    className="border-primary/30 bg-primary/5 text-primary text-xs font-mono py-0.5 px-2.5"
                  >
                    OpenAPI 3.0.3
                  </Badge>
                  <Badge
                    variant="secondary"
                    className="text-xs bg-secondary/80 text-secondary-foreground"
                  >
                    REST
                  </Badge>
                </div>

                <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                  Interact programmatically with DevOrbyx. Query active repositories, inspect
                  security audit logs, monitor AI actions, and manage programmatic credentials with
                  Personal Access Tokens.
                </p>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <Link
                  href="/settings/tokens"
                  className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg border border-border/70 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
                >
                  <Key className="size-3.5" />
                  <span>Manage Tokens</span>
                </Link>

                <a
                  href="/openapi.yaml"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors"
                >
                  <span>OpenAPI Spec</span>
                  <ExternalLink className="size-3.5 opacity-80" />
                </a>
              </div>
            </div>

            {/* Quick Links Pills */}
            <div className="flex items-center gap-2 pt-2 flex-wrap text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">Quick Jumps:</span>
              <a
                href="#authentication"
                className="px-2.5 py-1 rounded-md bg-muted/60 hover:bg-muted text-foreground transition-colors flex items-center gap-1 border border-border/50"
              >
                <Key className="size-3 text-primary" />
                <span>Authentication Guide</span>
              </a>
              <a
                href="#api-reference"
                className="px-2.5 py-1 rounded-md bg-muted/60 hover:bg-muted text-foreground transition-colors flex items-center gap-1 border border-border/50"
              >
                <Layers className="size-3 text-chart-1" />
                <span>Interactive Endpoints</span>
              </a>
            </div>
          </div>

          {/* Section 1: Authentication Guide */}
          <AuthGuide />

          {/* Section 2: Interactive API Reference (Swagger UI) */}
          <section id="api-reference" data-testid="api-reference-section" className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
                  <BookOpen className="size-5 text-primary" />
                  <span>API Endpoints</span>
                </h2>
                <p className="text-xs text-muted-foreground">
                  Execute live requests directly against the API or inspect payload contracts.
                </p>
              </div>
            </div>

            <SwaggerViewer specUrl="/openapi.yaml" />
          </section>
        </div>
      </main>
    </div>
  );
}
