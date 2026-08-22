"use client";

import { useState, useMemo } from "react";
import { Building2, Search, Clock } from "lucide-react";
import type { PlatformActivityItem } from "@/lib/admin/telemetry";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

interface RecentActivityFeedProps {
  initialActivities: PlatformActivityItem[];
}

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
    <Card className="border-border/80 bg-card shadow-xs">
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base font-semibold text-foreground flex items-center gap-2">
              <Clock className="size-4 text-primary" />
              <span>Recent Platform Growth & Activity Feed</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Unified ledger of the 50 most recently created organizations and onboarded developers.
            </CardDescription>
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setFilterType("all")}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                filterType === "all"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted"
              }`}
            >
              All ({initialActivities.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterType("orgs")}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                filterType === "orgs"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted"
              }`}
            >
              Organizations
            </button>
            <button
              type="button"
              onClick={() => setFilterType("users")}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                filterType === "users"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted"
              }`}
            >
              Users
            </button>
          </div>
        </div>

        {/* Search inside feed */}
        <div className="pt-2">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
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
          <div className="flex flex-col items-center justify-center p-8 text-center border border-dashed rounded-lg">
            <p className="text-xs text-muted-foreground">
              No recent activity matching your search filters.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/60 max-h-[480px] overflow-y-auto pr-1">
            {filteredActivities.map((item) => {
              const isOrg = item.type === "organization_created";
              const formattedDate = new Date(item.timestamp).toLocaleString([], {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              });

              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between py-3 px-1 transition-colors hover:bg-muted/30 rounded-md"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {isOrg ? (
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500 ring-1 ring-emerald-500/20">
                        <Building2 className="size-4" />
                      </div>
                    ) : (
                      <Avatar className="size-9 shrink-0 ring-1 ring-border">
                        {item.avatarUrl && <AvatarImage src={item.avatarUrl} alt={item.title} />}
                        <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                          {item.title.slice(0, 2).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                    )}

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-xs text-foreground truncate">
                          {item.title}
                        </span>
                        <Badge
                          variant={item.badgeVariant ?? "outline"}
                          className="px-1.5 py-0 text-[10px] uppercase font-mono"
                        >
                          {item.badgeText}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">{item.subtitle}</p>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-2">
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {formattedDate}
                    </span>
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
