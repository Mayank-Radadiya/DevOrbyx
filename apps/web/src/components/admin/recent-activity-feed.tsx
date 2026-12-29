"use client";

import { useState, useMemo } from "react";
import { Building2, Search } from "lucide-react";
import type { PlatformActivityItem } from "@/lib/admin/telemetry";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

interface RecentActivityFeedProps {
  initialActivities: PlatformActivityItem[];
}

/** Displays and filters recent platform activity. */
export function RecentActivityFeed({ initialActivities }: RecentActivityFeedProps) {
  const [filterType, setFilterType] = useState<"all" | "orgs" | "users">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const filteredActivities = useMemo(() => {
    return initialActivities.filter((item) => {
      // Type filter
      if (filterType === "orgs" && item.type !== "organization_created") return false;
      if (filterType === "users" && item.type !== "user_registered") return false;

      // Text query
      if (searchQuery.trim() !== "") {
        const q = searchQuery.toLowerCase();
        const matchesTitle = item.title.toLowerCase().includes(q);
        const matchesSubtitle = item.subtitle.toLowerCase().includes(q);
        if (!matchesTitle && !matchesSubtitle) return false;
      }

      return true;
    });
  }, [initialActivities, filterType, searchQuery]);

  return (
    <Card variant="outline" className="min-w-0 bg-panel">
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle role="heading" aria-level={2} className="text-base leading-snug">
              Recent Platform Growth & Activity Feed
            </CardTitle>
            <CardDescription className="text-xs">
              Unified ledger of the 50 most recently created organizations and onboarded developers.
            </CardDescription>
          </div>

          <div role="group" aria-label="Activity type" className="flex flex-wrap gap-2">
            {(
              [
                ["all", `All (${initialActivities.length})`],
                ["orgs", "Organizations"],
                ["users", "Users"],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                size="sm"
                variant={filterType === value ? "default" : "outline"}
                aria-pressed={filterType === value}
                className="min-h-(--target) tabular-nums forced-colors:aria-pressed:border-[Highlight]"
                onClick={() => setFilterType(value)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>

        {/* Search inside feed */}
        <div className="pt-2">
          <div className="relative w-full max-w-sm">
            <Search
              aria-hidden="true"
              className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-label="Filter recent activity"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by name, slug, or email..."
              className="pl-8 text-xs h-8"
            />
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {filteredActivities.length === 0 ? (
          <EmptyState
            heading="h3"
            title="No recent activity matching your search filters."
            description="New organizations and onboarded developers appear here."
          />
        ) : (
          <div className="max-h-[480px] divide-y divide-border overflow-y-auto">
            {filteredActivities.map((item) => {
              const isOrg = item.type === "organization_created";
              const formattedDate = new Date(item.timestamp).toLocaleString("en-US", {
                timeZone: "UTC",
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              });

              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-1 py-3"
                >
                  <div className="flex min-w-0 flex-1 basis-52 items-center gap-3">
                    {isOrg ? (
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background text-muted-foreground ring-1 ring-border">
                        <Building2 aria-hidden="true" className="size-4" />
                      </div>
                    ) : (
                      <Avatar className="size-9 shrink-0 ring-1 ring-border">
                        {item.avatarUrl && <AvatarImage src={item.avatarUrl} alt={item.title} />}
                        <AvatarFallback className="bg-background text-foreground text-xs font-semibold">
                          {item.title.slice(0, 2).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                    )}

                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span
                          className="max-w-full min-w-0 truncate text-ui font-medium text-text"
                          title={item.title}
                        >
                          {item.title}
                        </span>
                        <Badge
                          variant={item.badgeVariant ?? "outline"}
                          className="px-1.5 py-0 text-xs"
                        >
                          {item.badgeText}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground wrap-anywhere">{item.subtitle}</p>
                    </div>
                  </div>

                  <div className="shrink-0 sm:text-right">
                    <time
                      dateTime={new Date(item.timestamp).toISOString()}
                      className="text-xs text-muted-foreground tabular-nums"
                    >
                      {formattedDate} UTC
                    </time>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
