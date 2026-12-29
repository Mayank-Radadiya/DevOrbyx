"use client";

import { useState, useTransition } from "react";
import { Search, CheckCircle2, XCircle, Eye } from "lucide-react";
import type { AdminOrgSearchResult } from "@/lib/admin/telemetry";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { Alert } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { AdminTable } from "./admin-table";

interface OrgSearchProps {
  initialResults?: AdminOrgSearchResult[];
  searchAction?: (query: string) => Promise<{ success: boolean; results: AdminOrgSearchResult[] }>;
}

/** Searches organizations and displays read-only tenant details. */
export function OrgSearch({ initialResults = [], searchAction }: OrgSearchProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AdminOrgSearchResult[]>(initialResults);
  const [selectedOrg, setSelectedOrg] = useState<AdminOrgSearchResult | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [isPending, startTransition] = useTransition();

  const handleSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchAction) return;
    setSearchFailed(false);
    if (!query.trim()) {
      setResults([]);
      setHasSearched(false);
      return;
    }

    startTransition(async () => {
      const res = await searchAction(query);
      if (res.success) {
        setResults(res.results);
        setHasSearched(true);
      } else {
        setSearchFailed(true);
      }
    });
  };

  return (
    <Card variant="outline" className="min-w-0 bg-panel">
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle role="heading" aria-level={2} className="text-base leading-snug">
              Organization Directory & Read-Only Tenant Inspector
            </CardTitle>
            <CardDescription className="text-xs">
              Search any organization by name or slug to inspect tenant setup status, billing tiers,
              and usage metadata.
            </CardDescription>
          </div>

          <Badge variant="outline" className="self-start text-xs">
            Strictly Read-Only
          </Badge>
        </div>

        {/* Search Bar Form */}
        <form onSubmit={handleSearch} className="flex gap-2 pt-2">
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-label="Search organizations by name or slug"
              disabled={!searchAction}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by organization slug (e.g. acme-corp) or name..."
              className="pl-9 text-xs sm:text-sm"
              data-testid="org-search-input"
            />
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={isPending || !searchAction}
            className="gap-1.5 text-xs px-4"
            data-testid="org-search-button"
          >
            {isPending ? "Searching..." : "Search"}
          </Button>
        </form>
      </CardHeader>

      <CardContent>
        {searchFailed && (
          <Alert variant="destructive" className="mb-4">
            Organization search failed. Try searching again.
          </Alert>
        )}
        {isPending && (
          <p role="status" className="sr-only">
            Searching organizations
          </p>
        )}
        {results.length === 0 ? (
          <EmptyState
            heading="h3"
            title={hasSearched ? "No organizations found" : "Search to Inspect Tenant Metadata"}
            description={
              hasSearched
                ? `No organizations match “${query}”. Verify the slug or organization name.`
                : "Enter an organization slug or name to look up its repositories, members, and onboarding status."
            }
          />
        ) : (
          <AdminTable label="Organization search results" className="min-w-3xl">
            <TableHeader className="bg-background">
              <TableRow>
                <TableHead className="text-xs font-semibold">Organization</TableHead>
                <TableHead className="text-xs font-semibold">Plan</TableHead>
                <TableHead className="text-xs font-semibold text-center">Onboarding</TableHead>
                <TableHead className="text-xs font-semibold text-center">Repos</TableHead>
                <TableHead className="text-xs font-semibold text-center">Members</TableHead>
                <TableHead className="text-xs font-semibold text-center">AI Actions</TableHead>
                <TableHead className="text-xs font-semibold text-right">Created</TableHead>
                <TableHead className="text-xs font-semibold text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {results.map((org) => {
                const isSelected = selectedOrg?.id === org.id;
                const formattedCreated = new Date(org.createdAt).toLocaleDateString("en-US", {
                  timeZone: "UTC",
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                });

                return (
                  <TableRow key={org.id} className={isSelected ? "bg-background" : ""}>
                    <TableCell>
                      <div className="flex flex-col">
                        <span
                          className="max-w-48 min-w-0 truncate text-caption font-medium text-text"
                          title={org.name}
                        >
                          {org.name}
                        </span>
                        <span className="max-w-48 min-w-0 truncate font-mono text-caption text-text-muted">
                          {org.slug}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          org.plan === "enterprise"
                            ? "default"
                            : org.plan === "pro"
                              ? "secondary"
                              : "outline"
                        }
                        className="text-xs"
                      >
                        {org.plan}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-center">
                      {org.onboardingCompleted ? (
                        <Badge variant="success">
                          <CheckCircle2 aria-hidden="true" className="size-3" />
                          <span>Complete</span>
                        </Badge>
                      ) : (
                        <Badge variant="warning">
                          <XCircle aria-hidden="true" className="size-3" />
                          <span>Pending</span>
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-center text-xs tabular-nums">
                      {org.repoCount}
                    </TableCell>
                    <TableCell className="text-center text-xs tabular-nums">
                      {org.memberCount}
                    </TableCell>
                    <TableCell className="text-center text-xs tabular-nums">
                      {org.aiActionsCount}
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                      {formattedCreated} UTC
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={isSelected}
                        onClick={() => setSelectedOrg(isSelected ? null : org)}
                        className="h-7 text-xs gap-1"
                      >
                        <Eye aria-hidden="true" className="size-3.5" />
                        <span>{isSelected ? "Close" : "Inspect"}</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </AdminTable>
        )}

        {/* Tenant Inspector Modal / Drawer Detail View */}
        {selectedOrg && (
          <div className="mt-4 space-y-4 rounded-xl border border-hairline bg-background p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold wrap-anywhere">{selectedOrg.name}</h3>
                <p className="font-mono text-xs text-muted-foreground wrap-anywhere">
                  {selectedOrg.id}
                </p>
                <p className="text-xs text-muted-foreground">
                  Tenant Metadata & Configuration Audit
                </p>
              </div>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedOrg(null)}
                className="text-xs"
              >
                Close Inspector
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="min-w-0 rounded-lg border border-hairline bg-surface p-3">
                <p className="text-xs text-muted-foreground font-medium">
                  GitHub App Installation ID
                </p>
                <p className="mt-1 font-mono text-xs font-semibold wrap-anywhere">
                  {selectedOrg.githubInstallationId ?? "Not Connected"}
                </p>
              </div>

              <div className="min-w-0 rounded-lg border border-hairline bg-surface p-3">
                <p className="text-xs text-muted-foreground font-medium">Stripe Customer ID</p>
                <p className="mt-1 font-mono text-xs font-semibold wrap-anywhere">
                  {selectedOrg.stripeCustomerId
                    ? `cus_${selectedOrg.stripeCustomerId.slice(0, 8)}...`
                    : "None (Free)"}
                </p>
              </div>

              <div className="min-w-0 rounded-lg border border-hairline bg-surface p-3">
                <p className="text-xs text-muted-foreground font-medium">Onboarding Lifecycle</p>
                <p className="text-xs font-semibold text-foreground mt-0.5">
                  {selectedOrg.onboardingCompleted ? "Fully Completed" : "Pending Setup"}
                </p>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
