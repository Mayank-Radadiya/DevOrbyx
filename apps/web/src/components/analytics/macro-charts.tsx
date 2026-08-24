"use client";

import { useState, useMemo } from "react";
import { GitPullRequest, ShieldAlert, TrendingUp, Calendar } from "lucide-react";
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

  return (
    <div className="space-y-6" data-testid="macro-charts">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 1. PR Reviews & Approvals Throughput */}
        <Card className="border-border/80 bg-card shadow-xs">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <GitPullRequest className="size-4" />
                </div>
                <div>
                  <CardTitle className="text-base font-semibold">PR Reviews & Approvals</CardTitle>
                  <CardDescription className="text-xs">
                    Daily AI pull request reviews and approved volumes
                  </CardDescription>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="flex items-center gap-1">
                  <span className="size-2.5 rounded-full bg-primary" />
                  <span className="text-muted-foreground text-[11px]">Total Reviews</span>
                </span>
                <span className="flex items-center gap-1">
                  <span className="size-2.5 rounded-full bg-emerald-500" />
                  <span className="text-muted-foreground text-[11px]">Approved</span>
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {isLoading ? (
              <div className="h-60 w-full animate-pulse rounded-lg bg-muted/40" />
            ) : timeSeries.length === 0 ? (
              <div className="flex h-60 flex-col items-center justify-center gap-2 text-muted-foreground">
                <Calendar className="size-8 text-muted-foreground/40" />
                <p className="text-sm">No review history in this time range.</p>
              </div>
            ) : (
              <div className="relative h-60 w-full" data-testid="chart-pr-reviews">
                <svg className="size-full overflow-visible" viewBox="0 0 500 200">
                  <defs>
                    <linearGradient id="prReviewsGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.3" />
                      <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0.0" />
                    </linearGradient>
                    <linearGradient id="approvedGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10b981" stopOpacity="0.25" />
                      <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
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
                          className="fill-muted-foreground text-[10px] font-mono"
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
                      stroke="hsl(var(--primary))"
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
                      stroke="#10b981"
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
                          className={`transition-all ${
                            isHovered
                              ? "fill-primary stroke-background stroke-2"
                              : "fill-primary/80"
                          }`}
                        />
                      </g>
                    );
                  })}
                </svg>

                {/* Live Hover Tooltip Badge */}
                {activePoint && (
                  <div className="mt-2 flex items-center justify-between border-t border-border/50 pt-2 text-xs text-muted-foreground">
                    <span className="font-mono">{activePoint.date}</span>
                    <span className="flex items-center gap-3">
                      <span>
                        Total:{" "}
                        <strong className="text-foreground font-mono">
                          {activePoint.totalPrReviews}
                        </strong>
                      </span>
                      <span>
                        Approved:{" "}
                        <strong className="text-emerald-500 font-mono">
                          {activePoint.approvedPrs}
                        </strong>
                      </span>
                    </span>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* 2. AI Approval Rate Trend */}
        <Card className="border-border/80 bg-card shadow-xs">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500">
                  <TrendingUp className="size-4" />
                </div>
                <div>
                  <CardTitle className="text-base font-semibold">AI Approval Rate Trend</CardTitle>
                  <CardDescription className="text-xs">
                    Weighted daily percentage of accepted PRs
                  </CardDescription>
                </div>
              </div>
              <Badge
                variant="outline"
                className="font-mono text-xs text-emerald-500 border-emerald-500/30 bg-emerald-500/10"
              >
                Target: &ge; 80%
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {isLoading ? (
              <div className="h-60 w-full animate-pulse rounded-lg bg-muted/40" />
            ) : timeSeries.length === 0 ? (
              <div className="flex h-60 flex-col items-center justify-center gap-2 text-muted-foreground">
                <Calendar className="size-8 text-muted-foreground/40" />
                <p className="text-sm">No approval data in this time range.</p>
              </div>
            ) : (
              <div className="relative h-60 w-full" data-testid="chart-approval-rate">
                <svg className="size-full overflow-visible" viewBox="0 0 500 200">
                  <defs>
                    <linearGradient id="rateGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10b981" stopOpacity="0.3" />
                      <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                    </linearGradient>
                  </defs>

                  {/* 80% Target Baseline */}
                  <line
                    x1="0"
                    y1={180 - 0.8 * 160}
                    x2="500"
                    y2={180 - 0.8 * 160}
                    stroke="#10b981"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                    opacity="0.6"
                  />
                  <text
                    x="460"
                    y={180 - 0.8 * 160 - 4}
                    className="fill-emerald-500 text-[10px] font-mono"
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
                          className="fill-muted-foreground text-[10px] font-mono"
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
                      stroke="#10b981"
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
                          className={`transition-all ${
                            isHovered
                              ? "fill-emerald-500 stroke-background stroke-2"
                              : "fill-emerald-500/80"
                          }`}
                        />
                      </g>
                    );
                  })}
                </svg>

                {/* Live Hover Tooltip */}
                {activePoint && (
                  <div className="mt-2 flex items-center justify-between border-t border-border/50 pt-2 text-xs text-muted-foreground">
                    <span className="font-mono">{activePoint.date}</span>
                    <span>
                      Approval Rate:{" "}
                      <strong className="text-emerald-500 font-mono font-semibold">
                        {activePoint.aiApprovalRate.toFixed(1)}%
                      </strong>
                    </span>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 3. Guardrail Violations Trend */}
      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-lg bg-red-500/10 text-red-500">
                <ShieldAlert className="size-4" />
              </div>
              <div>
                <CardTitle className="text-base font-semibold">
                  Guardrail Violations Trend
                </CardTitle>
                <CardDescription className="text-xs">
                  Daily security violations intercepted across all repositories
                </CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="flex items-center gap-1">
                <span className="size-2.5 rounded-full bg-amber-500" />
                <span className="text-muted-foreground text-[11px]">Total Violations</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="size-2.5 rounded-full bg-red-500" />
                <span className="text-muted-foreground text-[11px]">Critical</span>
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {isLoading ? (
            <div className="h-48 w-full animate-pulse rounded-lg bg-muted/40" />
          ) : timeSeries.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 text-muted-foreground">
              <Calendar className="size-8 text-muted-foreground/40" />
              <p className="text-sm">No guardrail violations recorded in this time range.</p>
            </div>
          ) : (
            <div className="relative h-48 w-full" data-testid="chart-guardrail-violations">
              <svg className="size-full overflow-visible" viewBox="0 0 500 160">
                <defs>
                  <linearGradient id="violGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.25" />
                    <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.0" />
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
                      <text x="4" y={y - 4} className="fill-muted-foreground text-[10px] font-mono">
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
                    stroke="#f59e0b"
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
                    stroke="#ef4444"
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
                        className={`transition-all ${
                          isHovered
                            ? "fill-amber-500 stroke-background stroke-2"
                            : "fill-amber-500/80"
                        }`}
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Live Hover Tooltip */}
              {activePoint && (
                <div className="mt-2 flex items-center justify-between border-t border-border/50 pt-2 text-xs text-muted-foreground">
                  <span className="font-mono">{activePoint.date}</span>
                  <span className="flex items-center gap-3">
                    <span>
                      Total:{" "}
                      <strong className="text-amber-500 font-mono">
                        {activePoint.totalGuardrailViolations}
                      </strong>
                    </span>
                    <span>
                      Critical:{" "}
                      <strong className="text-red-500 font-mono">
                        {activePoint.criticalViolations}
                      </strong>
                    </span>
                  </span>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
