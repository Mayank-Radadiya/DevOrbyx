import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { AuthGuide } from "@/components/developers/auth-guide";
import { PublicFooter } from "@/components/marketing/public-footer";
import { PublicHeader } from "@/components/marketing/public-header";
import { PageHeader } from "@/components/redesign/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/** Places authentication instructions before the interactive endpoint reference. */
export function ApiReferenceView({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text" data-testid="developer-api-page">
      <a
        href="#api-content"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:start-4 focus-visible:top-2 focus-visible:z-60 focus-visible:rounded-lg focus-visible:bg-bg focus-visible:px-4 focus-visible:py-2"
      >
        Skip to main content
      </a>
      <PublicHeader />
      <div
        id="api-content"
        tabIndex={-1}
        className="mx-auto w-full min-w-0 max-w-7xl flex-1 scroll-mt-16 space-y-10 px-4 py-10 sm:px-6 sm:py-14 xl:px-8"
      >
        <div className="space-y-4">
          <PageHeader
            className="gap-4 pb-6"
            title="Developer API Reference"
            description="Use the DevOrbyx REST API to query connected repositories, inspect audit logs and monitor AI activity."
            action={
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="min-h-(--target)" render={<Link href="/settings/tokens" />}>
                  Manage Tokens
                </Button>
                <Button
                  className="min-h-(--target)"
                  render={<a href="/openapi.yaml" target="_blank" rel="noopener noreferrer" />}
                >
                  OpenAPI Spec
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </Button>
              </div>
            }
          />
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge variant="secondary" className="px-2 font-mono">OpenAPI 3.0.3</Badge>
            <nav aria-label="On this page" className="flex flex-wrap items-center">
              <Button variant="link" className="min-h-(--target)" render={<a href="#authentication" />}>
                Authentication Guide
              </Button>
              <Button variant="link" className="min-h-(--target)" render={<a href="#api-reference" />}>
                Interactive Endpoints
              </Button>
            </nav>
          </div>
        </div>

        <AuthGuide />

        <section id="api-reference" aria-labelledby="api-reference-heading" data-testid="api-reference-section" className="min-w-0 scroll-mt-20 space-y-4">
          <div className="space-y-1">
            <h2 id="api-reference-heading" className="text-section font-medium tracking-tight">API Endpoints</h2>
            <p className="max-w-prose text-ui text-text-muted">
              Inspect request parameters, example responses and schemas, or send a live request.
            </p>
          </div>
          {children}
        </section>
      </div>
      <PublicFooter />
    </div>
  );
}
