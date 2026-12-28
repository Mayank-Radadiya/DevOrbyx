"use client";

import { useState, useMemo, type KeyboardEvent } from "react";
import { GitPullRequest, ShieldAlert, TrendingUp } from "lucide-react";
import { ChartLoading } from "@/components/ui/chart-loading";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export interface MetricTimePoint {
  date: string;
  totalPrReviews: number;
  approvedPrs: number;
  aiApprovalRate: number;
  totalGuardrailViolations: number;
  criticalViolations: number;
}

export interface MacroChartsProps {
  timeSeries: MetricTimePoint[];
  isLoading?: boolean;
}

/** Shows workspace review and guardrail trends with keyboard-accessible daily values. */
export function MacroCharts({ timeSeries = [], isLoading = false }: MacroChartsProps) {
  const [activeHoverIndex, setActiveHoverIndex] = useState<number | null>(null);

  // Compute maximum values for SVG scaling
  const { maxPrs, maxViolations } = useMemo(() => {
    let maxP = 10;
    let maxV = 10;

    for (const point of timeSeries) {
      if (point.totalPrReviews > maxP) maxP = point.totalPrReviews;
      if (point.totalGuardrailViolations > maxV) maxV = point.totalGuardrailViolations;
    }

    return {
      maxPrs: Math.ceil(maxP * 1.15),
      maxViolations: Math.ceil(maxV * 1.15),
    };
  }, [timeSeries]);

  const activePoint =
    activeHoverIndex !== null && timeSeries[activeHoverIndex]
      ? timeSeries[activeHoverIndex]
      : timeSeries[timeSeries.length - 1] || null;

  function handleChartKey(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;

    event.preventDefault();
    const lastIndex = timeSeries.length - 1;
    const step = event.key === "ArrowLeft" ? -1 : 1;
    setActiveHoverIndex((current) =>
      Math.min(lastIndex, Math.max(0, (current ?? lastIndex) + step))
    );
  }

  return (
    <div className="space-y-6" data-testid="macro-charts">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 1. PR Reviews & Approvals Throughput */}
        <Card className="min-w-0 bg-surface">
          <CardHeader className="gap-2 px-4 pb-2 pt-4 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-primary">
                  <GitPullRequest className="size-4" />
                </div>
                <div>
                  <CardTitle role="heading" aria-level={2} className="text-base leading-snug">
                    PR Reviews & Approvals
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Daily AI pull request reviews and approved volumes
                  </CardDescription>
                </div>
              </div>
              <div className="flex min-w-0 items-start gap-2 text-xs">
                <span className="flex items-center gap-1">
                  <span className="w-4 border-t-2 border-primary" />
                  <span className="text-muted-foreground text-xs">Total Reviews</span>
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-4 border-t-2 border-dashed border-success" />
                  <span className="text-muted-foreground text-xs">Approved</span>
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-4 pt-4 sm:px-6 [&_[data-slot=skeleton]]:bg-border">
            {isLoading ? (
              <div className="h-68 pb-8">
                <ChartLoading />
              </div>
            ) : timeSeries.length === 0 ? (
              <EmptyState
                heading="h3"
                className="h-68 justify-center"
                title="No review history in this time range."
              />
            ) : (
              <figure className="min-w-0" data-testid="chart-pr-reviews">
                <svg
                  className="h-60 w-full rounded-md focus-visible:outline-2 focus-visible:outline-ring"
                  viewBox="0 0 500 200"
                  role="application"
                  aria-label="Daily pull request reviews and approvals. Use the arrow keys to explore each day."
                  tabIndex={0}
                  onKeyDown={handleChartKey}
                  onBlur={() => setActiveHoverIndex(null)}
                >
                  <defs>
                    <linearGradient id="prReviewsGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.3" />
                      <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.0" />
                    </linearGradient>
                    <linearGradient id="approvedGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--success)" stopOpacity="0.25" />
                      <stop offset="100%" stopColor="var(--success)" stopOpacity="0.0" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal grid lines */}
                  {[0, 0.25, 0.5, 0.75, 1].map((pct, i) => {
                    const y = 180 - pct * 160;
                    return (
                      <g key={`grid-y-${i}`}>
                        <line
                          x1="0"
                          y1={y}
                          x2="500"
                          y2={y}
                          stroke="currentColor"
                          className="text-border/40"
                          strokeDasharray="4 4"
                        />
                        <text
                          x="4"
                          y={y - 4}
                          className="fill-muted-foreground text-[14px] tabular-nums"
                        >
                          {Math.round(pct * maxPrs)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Area fill for Total PR Reviews */}
                  {timeSeries.length > 1 && (
                    <polygon
                      points={`0,180 ${timeSeries
                        .map((pt, i) => {
                          const x = (i / (timeSeries.length - 1)) * 500;
                          const y = 180 - (pt.totalPrReviews / maxPrs) * 160;
                          return `${x},${y}`;
                        })
                        .join(" ")} 500,180`}
                      fill="url(#prReviewsGradient)"
                    />
                  )}

                  {/* Line for Total PR Reviews */}
                  {timeSeries.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={timeSeries
                        .map((pt, i) => {
                          const x = (i / (timeSeries.length - 1)) * 500;
                          const y = 180 - (pt.totalPrReviews / maxPrs) * 160;
                          return `${x},${y}`;
                        })
                        .join(" ")}
                    />
                  )}

                  {/* Line for Approved PRs */}
                  {timeSeries.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="var(--success)"
                      strokeWidth="2"
                      strokeDasharray="2 2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={timeSeries
                        .map((pt, i) => {
                          const x = (i / (timeSeries.length - 1)) * 500;
                          const y = 180 - (pt.approvedPrs / maxPrs) * 160;
                          return `${x},${y}`;
                        })
                        .join(" ")}
                    />
                  )}

                  {/* Data points & hover triggers */}
                  {timeSeries.map((pt, i) => {
                    const x = timeSeries.length === 1 ? 250 : (i / (timeSeries.length - 1)) * 500;
                    const y = 180 - (pt.totalPrReviews / maxPrs) * 160;
                    const isHovered = activeHoverIndex === i;

                    return (
                      <g
                        key={`pr-point-${i}`}
                        className="cursor-pointer"
                        onMouseEnter={() => setActiveHoverIndex(i)}
                        onMouseLeave={() => setActiveHoverIndex(null)}
                      >
                        <circle
                          cx={x}
                          cy={y}
                          r={isHovered ? 5 : 3}
                          className={`${
                            isHovered ? "fill-primary stroke-background stroke-2" : "fill-primary"
                          }`}
                        />
                      </g>
                    );
                  })}
                </svg>

                {/* Live Hover Tooltip Badge */}
                {activePoint && (
                  <figcaption
                    aria-live="polite"
                    aria-atomic="true"
                    className="mt-2 flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-t border-border pt-2 text-xs text-muted-foreground tabular-nums"
                  >
                    <span className="tabular-nums">{activePoint.date}</span>
                    <span className="flex items-center gap-3">
                      <span>
                        Total:{" "}
                        <strong className="text-foreground tabular-nums">
                          {activePoint.totalPrReviews}
                        </strong>
                      </span>
                      <span>
                        Approved:{" "}
                        <strong className="text-success tabular-nums">
                          {activePoint.approvedPrs}
                        </strong>
                      </span>
                    </span>
                  </figcaption>
                )}
              </figure>
            )}
          </CardContent>
        </Card>

        {/* 2. AI Approval Rate Trend */}
        <Card className="min-w-0 bg-surface">
          <CardHeader className="gap-2 px-4 pb-2 pt-4 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-success">
                  <TrendingUp className="size-4" />
                </div>
                <div>
                  <CardTitle role="heading" aria-level={2} className="text-base leading-snug">
                    AI Approval Rate Trend
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Weighted daily percentage of accepted PRs
                  </CardDescription>
                </div>
              </div>
              <Badge
                variant="outline"
                className="tabular-nums text-xs text-success border-success/30 bg-success/10"
              >
                Target: &ge; 80%
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="px-4 pt-4 sm:px-6 [&_[data-slot=skeleton]]:bg-border">
            {isLoading ? (
              <div className="h-68 pb-8">
                <ChartLoading />
              </div>
            ) : timeSeries.length === 0 ? (
              <EmptyState
                heading="h3"
                className="h-68 justify-center"
                title="No approval data in this time range."
              />
            ) : (
              <figure className="min-w-0" data-testid="chart-approval-rate">
                <svg
                  className="h-60 w-full rounded-md focus-visible:outline-2 focus-visible:outline-ring"
                  viewBox="0 0 500 200"
                  role="application"
                  aria-label="Daily AI approval rate. Use the arrow keys to explore each day."
                  tabIndex={0}
                  onKeyDown={handleChartKey}
                  onBlur={() => setActiveHoverIndex(null)}
                >
                  <defs>
                    <linearGradient id="rateGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--success)" stopOpacity="0.3" />
                      <stop offset="100%" stopColor="var(--success)" stopOpacity="0.0" />
                    </linearGradient>
                  </defs>

                  {/* 80% Target Baseline */}
                  <line
                    x1="0"
                    y1={180 - 0.8 * 160}
                    x2="500"
                    y2={180 - 0.8 * 160}
                    stroke="var(--success)"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                  <text
                    x="458"
                    y={180 - 0.8 * 160 - 4}
                    className="fill-success text-[14px] tabular-nums"
                  >
                    80%
                  </text>

                  {/* Grid Lines */}
                  {[0, 0.5, 1].map((pct, i) => {
                    const y = 180 - pct * 160;
                    return (
                      <g key={`rate-grid-${i}`}>
                        <line
                          x1="0"
                          y1={y}
                          x2="500"
                          y2={y}
                          stroke="currentColor"
                          className="text-border/40"
                          strokeDasharray="4 4"
                        />
                        <text
                          x="4"
                          y={y - 4}
                          className="fill-muted-foreground text-[14px] tabular-nums"
                        >
                          {pct * 100}%
                        </text>
                      </g>
                    );
                  })}

                  {/* Area fill */}
                  {timeSeries.length > 1 && (
                    <polygon
                      points={`0,180 ${timeSeries
                        .map((pt, i) => {
                          const x = (i / (timeSeries.length - 1)) * 500;
                          const y = 180 - (pt.aiApprovalRate / 100) * 160;
                          return `${x},${y}`;
                        })
                        .join(" ")} 500,180`}
                      fill="url(#rateGradient)"
                    />
                  )}

                  {/* Line */}
                  {timeSeries.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="var(--success)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={timeSeries
                        .map((pt, i) => {
                          const x = (i / (timeSeries.length - 1)) * 500;
                          const y = 180 - (pt.aiApprovalRate / 100) * 160;
                          return `${x},${y}`;
                        })
                        .join(" ")}
                    />
                  )}

                  {/* Data Points */}
                  {timeSeries.map((pt, i) => {
                    const x = timeSeries.length === 1 ? 250 : (i / (timeSeries.length - 1)) * 500;
                    const y = 180 - (pt.aiApprovalRate / 100) * 160;
                    const isHovered = activeHoverIndex === i;

                    return (
                      <g
                        key={`rate-point-${i}`}
                        className="cursor-pointer"
                        onMouseEnter={() => setActiveHoverIndex(i)}
                        onMouseLeave={() => setActiveHoverIndex(null)}
                      >
                        <circle
                          cx={x}
                          cy={y}
                          r={isHovered ? 5 : 3}
                          className={`${
                            isHovered ? "fill-success stroke-background stroke-2" : "fill-success"
                          }`}
                        />
                      </g>
                    );
                  })}
                </svg>

                {/* Live Hover Tooltip */}
                {activePoint && (
                  <figcaption
                    aria-live="polite"
                    aria-atomic="true"
                    className="mt-2 flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-t border-border pt-2 text-xs text-muted-foreground tabular-nums"
                  >
                    <span className="tabular-nums">{activePoint.date}</span>
                    <span>
                      Approval Rate:{" "}
                      <strong className="text-success tabular-nums font-semibold">
                        {activePoint.aiApprovalRate.toFixed(1)}%
                      </strong>
                    </span>
                  </figcaption>
                )}
              </figure>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 3. Guardrail Violations Trend */}
      <Card className="min-w-0 bg-surface">
        <CardHeader className="gap-2 px-4 pb-2 pt-4 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-danger">
                <ShieldAlert className="size-4" />
              </div>
              <div>
                <CardTitle role="heading" aria-level={2} className="text-base leading-snug">
                  Guardrail Violations Trend
                </CardTitle>
                <CardDescription className="text-xs">
                  Daily security violations intercepted across all repositories
                </CardDescription>
              </div>
            </div>
            <div className="flex min-w-0 items-start gap-2 text-xs">
              <span className="flex items-center gap-1">
                <span className="w-4 border-t-2 border-warning" />
                <span className="text-muted-foreground text-xs">Total Violations</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="w-4 border-t-2 border-dashed border-danger" />
                <span className="text-muted-foreground text-xs">Critical</span>
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="px-4 pt-4 sm:px-6 [&_[data-slot=skeleton]]:bg-border">
          {isLoading ? (
            <div className="h-56 pb-8">
              <ChartLoading />
            </div>
          ) : timeSeries.length === 0 ? (
            <EmptyState
              heading="h3"
              className="h-56 justify-center"
              title="No guardrail violations recorded in this time range."
            />
          ) : (
            <figure className="min-w-0" data-testid="chart-guardrail-violations">
              <svg
                className="h-48 w-full rounded-md focus-visible:outline-2 focus-visible:outline-ring"
                viewBox="0 0 500 160"
                role="application"
                aria-label="Daily guardrail violations. Use the arrow keys to explore each day."
                tabIndex={0}
                onKeyDown={handleChartKey}
                onBlur={() => setActiveHoverIndex(null)}
              >
                <defs>
                  <linearGradient id="violGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--warning)" stopOpacity="0.25" />
                    <stop offset="100%" stopColor="var(--warning)" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Grid */}
                {[0, 0.5, 1].map((pct, i) => {
                  const y = 140 - pct * 120;
                  return (
                    <g key={`viol-grid-${i}`}>
                      <line
                        x1="0"
                        y1={y}
                        x2="500"
                        y2={y}
                        stroke="currentColor"
                        className="text-border/40"
                        strokeDasharray="4 4"
                      />
                      <text
                        x="4"
                        y={y - 4}
                        className="fill-muted-foreground text-[14px] tabular-nums"
                      >
                        {Math.round(pct * maxViolations)}
                      </text>
                    </g>
                  );
                })}

                {/* Total Violations Area */}
                {timeSeries.length > 1 && (
                  <polygon
                    points={`0,140 ${timeSeries
                      .map((pt, i) => {
                        const x = (i / (timeSeries.length - 1)) * 500;
                        const y = 140 - (pt.totalGuardrailViolations / maxViolations) * 120;
                        return `${x},${y}`;
                      })
                      .join(" ")} 500,140`}
                    fill="url(#violGradient)"
                  />
                )}

                {/* Total Violations Line */}
                {timeSeries.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="var(--warning)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={timeSeries
                      .map((pt, i) => {
                        const x = (i / (timeSeries.length - 1)) * 500;
                        const y = 140 - (pt.totalGuardrailViolations / maxViolations) * 120;
                        return `${x},${y}`;
                      })
                      .join(" ")}
                  />
                )}

                {/* Critical Violations Line */}
                {timeSeries.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="var(--danger)"
                    strokeWidth="2"
                    strokeDasharray="3 3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={timeSeries
                      .map((pt, i) => {
                        const x = (i / (timeSeries.length - 1)) * 500;
                        const y = 140 - (pt.criticalViolations / maxViolations) * 120;
                        return `${x},${y}`;
                      })
                      .join(" ")}
                  />
                )}

                {/* Data points */}
                {timeSeries.map((pt, i) => {
                  const x = timeSeries.length === 1 ? 250 : (i / (timeSeries.length - 1)) * 500;
                  const y = 140 - (pt.totalGuardrailViolations / maxViolations) * 120;
                  const isHovered = activeHoverIndex === i;

                  return (
                    <g
                      key={`viol-point-${i}`}
                      className="cursor-pointer"
                      onMouseEnter={() => setActiveHoverIndex(i)}
                      onMouseLeave={() => setActiveHoverIndex(null)}
                    >
                      <circle
                        cx={x}
                        cy={y}
                        r={isHovered ? 5 : 3}
                        className={`${
                          isHovered ? "fill-warning stroke-background stroke-2" : "fill-warning"
                        }`}
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Live Hover Tooltip */}
              {activePoint && (
                <figcaption
                  aria-live="polite"
                  aria-atomic="true"
                  className="mt-2 flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-t border-border pt-2 text-xs text-muted-foreground tabular-nums"
                >
                  <span className="tabular-nums">{activePoint.date}</span>
                  <span className="flex items-center gap-3">
                    <span>
                      Total:{" "}
                      <strong className="text-warning tabular-nums">
                        {activePoint.totalGuardrailViolations}
                      </strong>
                    </span>
                    <span>
                      Critical:{" "}
                      <strong className="text-danger tabular-nums">
                        {activePoint.criticalViolations}
                      </strong>
                    </span>
                  </span>
                </figcaption>
              )}
            </figure>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
