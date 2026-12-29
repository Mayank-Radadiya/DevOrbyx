"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { ArrowUpRight, Download } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import "swagger-ui-react/swagger-ui.css";
import "@/styles/swagger-theme.css";

const SwaggerUI = dynamic(() => import("./swagger-embedded"), {
  ssr: false,
  loading: () => <SwaggerLoadingSkeleton />,
});

/** Reserves the space occupied by the endpoint explorer while Swagger loads. */
export function SwaggerLoadingSkeleton() {
  return (
    <div role="status" data-testid="swagger-loading-skeleton">
      <span className="sr-only">Loading API endpoints…</span>
      <div aria-hidden="true" className="space-y-3 p-4 sm:p-6">
        <Skeleton className="h-6 w-1/3 motion-reduce:animate-none" />
        <Skeleton className="mb-6 h-4 w-2/3 motion-reduce:animate-none" />
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-12 w-full motion-reduce:animate-none" />
        ))}
      </div>
    </div>
  );
}

export interface SwaggerViewerProps {
  specUrl?: string;
  className?: string;
  /** Inline fixture spec keeps preview rendering independent of live endpoints. */
  previewSpec?: object;
  children?: ReactNode;
}

/** Keeps spec links visible and loads the interactive explorer near the viewport. */
export function SwaggerViewer({
  specUrl = "/openapi.yaml",
  className,
  previewSpec,
  children,
}: SwaggerViewerProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper || previewSpec) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setInView(true);
        observer.disconnect();
      }
    }, { rootMargin: "320px 0px" });
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [previewSpec]);

  const specLinkClass = buttonVariants({
    variant: "outline",
    size: "sm",
    className: "min-h-(--target) scroll-mt-16 gap-1.5",
  });

  return (
    <div
      data-testid="swagger-viewer-container"
      className={cn("swagger-ui-container min-w-0 rounded-xl border border-hairline bg-panel", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline p-4 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="text-body font-medium wrap-anywhere">Interactive API Explorer</h3>
          <Badge variant="secondary" className="px-2 font-mono text-meta">OAS 3.0.3</Badge>
        </div>

        <div className="flex flex-wrap gap-2">
          <a href={specUrl} target="_blank" rel="noopener noreferrer" download="openapi.yaml" className={specLinkClass}>
            <Download className="size-4" aria-hidden="true" />
            Download Spec
          </a>
          <a href={specUrl} target="_blank" rel="noopener noreferrer" className={specLinkClass}>
            Raw YAML
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </a>
        </div>
      </div>

      {children ?? (
        <div
          ref={wrapperRef}
          className="min-w-0"
          data-preview-pending={previewSpec && !previewReady ? "true" : undefined}
        >
          {inView || previewSpec ? (
            <div data-testid="swagger-ui-wrapper" className="devorbit-swagger-wrapper min-w-0 p-4 sm:p-6">
              <SwaggerUI
                url={previewSpec ? undefined : specUrl}
                spec={previewSpec}
                supportedSubmitMethods={previewSpec ? [] : undefined}
                onComplete={previewSpec ? () => setPreviewReady(true) : undefined}
                docExpansion="list"
                filter={true}
                showExtensions={true}
                showCommonExtensions={true}
                displayRequestDuration={true}
                tryItOutEnabled={!previewSpec}
              />
            </div>
          ) : <SwaggerLoadingSkeleton />}
        </div>
      )}
    </div>
  );
}
