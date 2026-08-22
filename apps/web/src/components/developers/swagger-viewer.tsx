"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Download, FileCode, ExternalLink, Layers } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import "swagger-ui-react/swagger-ui.css";
import "@/styles/swagger-theme.css";

// Dynamically import SwaggerUI to prevent SSR window/document reference issues
const SwaggerUI = dynamic(() => import("swagger-ui-react"), {
  ssr: false,
  loading: () => <SwaggerLoadingSkeleton />,
});

function SwaggerLoadingSkeleton() {
  return (
    <div
      data-testid="swagger-loading-skeleton"
      className="space-y-6 rounded-2xl border border-border/80 bg-card p-6 sm:p-8"
    >
      <div className="space-y-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-full max-w-md" />
      </div>
      <div className="space-y-4 pt-4">
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
      </div>
    </div>
  );
}

export interface SwaggerViewerProps {
  specUrl?: string;
  className?: string;
}

export function SwaggerViewer({ specUrl = "/openapi.yaml", className }: SwaggerViewerProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div
      data-testid="swagger-viewer-container"
      className={cn(
        "swagger-ui-container rounded-2xl border border-border/80 bg-card p-4 sm:p-8 shadow-xs",
        className
      )}
    >
      {/* Spec Control Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 mb-4 border-b border-border/60">
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/20">
            <Layers className="size-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-base text-foreground">Interactive API Explorer</h3>
              <Badge variant="secondary" className="font-mono text-xs">
                OAS 3.0.3
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Explore live schemas, parameter specifications, and sample responses.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={specUrl}
            target="_blank"
            rel="noopener noreferrer"
            download="openapi.yaml"
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className:
                "h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground border-border/70",
            })}
          >
            <Download className="size-3.5" />
            <span>Download Spec</span>
          </a>

          <a
            href={specUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className:
                "h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground border-border/70",
            })}
          >
            <FileCode className="size-3.5" />
            <span>Raw YAML</span>
            <ExternalLink className="size-3 opacity-60" />
          </a>
        </div>
      </div>

      {/* Swagger UI Renderer */}
      {mounted ? (
        <div data-testid="swagger-ui-wrapper" className="devorbit-swagger-wrapper">
          <SwaggerUI
            url={specUrl}
            docExpansion="list"
            filter={true}
            showExtensions={true}
            showCommonExtensions={true}
            displayRequestDuration={true}
            tryItOutEnabled={true}
          />
        </div>
      ) : (
        <SwaggerLoadingSkeleton />
      )}
    </div>
  );
}
