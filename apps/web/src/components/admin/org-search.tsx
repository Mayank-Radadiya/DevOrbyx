"use client";

import { useState, useTransition } from "react";
import { Search, Building2, CheckCircle2, XCircle, Eye, Shield } from "lucide-react";
import type { AdminOrgSearchResult } from "@/lib/admin/telemetry";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { searchOrganizationsAction } from "@/app/admin/overview/actions";

interface OrgSearchProps {
  initialResults?: AdminOrgSearchResult[];
}

export function OrgSearch({ initialResults = [] }: OrgSearchProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AdminOrgSearchResult[]>(initialResults);
  const [selectedOrg, setSelectedOrg] = useState<AdminOrgSearchResult | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [isPending, startTransition] = useTransition();

  const handleSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!query.trim()) {
      setResults([]);
      setHasSearched(false);
      return;
    }

    startTransition(async () => {
      const res = await searchOrganizationsAction(query);
      if (res.success) {
        setResults(res.results);
        setHasSearched(true);
      }
    });
  };

  return (
    <Card className="border-border/80 bg-card shadow-xs">
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base font-semibold text-foreground flex items-center gap-2">
              <Building2 className="size-4 text-primary" />
              <span>Organization Directory & Read-Only Tenant Inspector</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Search any organization by name or slug to inspect tenant setup status, billing tiers,
              and usage metadata.
            </CardDescription>
          </div>

          <Badge
            variant="outline"
            className="text-[10px] font-mono self-start sm:self-auto uppercase"
          >
            Strictly Read-Only
          </Badge>
        </div>

        {/* Search Bar Form */}
        <form onSubmit={handleSearch} className="flex gap-2 pt-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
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
            disabled={isPending}
            className="gap-1.5 text-xs px-4"
            data-testid="org-search-button"
          >
            {isPending ? "Searching..." : "Search"}
          </Button>
        </form>
      </CardHeader>

      <CardContent>
        {results.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center border border-dashed rounded-lg">
            <Building2 className="size-8 text-muted-foreground/50 mb-2" />
            <p className="text-sm font-semibold text-foreground">
              {hasSearched ? "No organizations found" : "Search to Inspect Tenant Metadata"}
            </p>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm">
              {hasSearched
                ? `No organizations match '${query}'. Verify the slug or organization name.`
                : "Enter an organization slug or name above to look up its connected repositories, members, and onboarding status."}
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-border/70 overflow-hidden">
            <Table>
              <TableHeader className="bg-muted/40">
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
                  const formattedCreated = new Date(org.createdAt).toLocaleDateString([], {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  });

                  return (
                    <TableRow key={org.id} className={isSelected ? "bg-muted/50" : ""}>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-semibold text-xs text-foreground">{org.name}</span>
                          <span className="font-mono text-[11px] text-muted-foreground">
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
                          className="text-[10px] font-mono uppercase"
                        >
                          {org.plan}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center">
                        {org.onboardingCompleted ? (
                          <Badge
                            variant="outline"
                            className="border-emerald-500/40 bg-emerald-500/10 text-emerald-500 text-[10px] gap-1 py-0"
                          >
                            <CheckCircle2 className="size-3" />
                            <span>Complete</span>
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="border-amber-500/40 bg-amber-500/10 text-amber-500 text-[10px] gap-1 py-0"
                          >
                            <XCircle className="size-3" />
                            <span>Pending</span>
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-center font-mono text-xs">
                        {org.repoCount}
                      </TableCell>
                      <TableCell className="text-center font-mono text-xs">
                        {org.memberCount}
                      </TableCell>
                      <TableCell className="text-center font-mono text-xs">
                        {org.aiActionsCount}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-muted-foreground">
                        {formattedCreated}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setSelectedOrg(isSelected ? null : org)}
                          className="h-7 text-xs gap-1"
                        >
                          <Eye className="size-3.5" />
                          <span>{isSelected ? "Close" : "Inspect"}</span>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        {/* Tenant Inspector Modal / Drawer Detail View */}
        {selectedOrg && (
          <div className="mt-4 rounded-xl border border-primary/40 bg-card p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Shield className="size-4" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
                    <span>{selectedOrg.name}</span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {selectedOrg.id}
                    </Badge>
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Tenant Metadata & Configuration Audit
                  </p>
                </div>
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
              <div className="rounded-lg bg-muted/40 p-3 border border-border/50">
                <p className="text-[11px] text-muted-foreground font-medium">
                  GitHub App Installation ID
                </p>
                <p className="text-xs font-mono font-semibold text-foreground mt-0.5">
                  {selectedOrg.githubInstallationId ?? "Not Connected"}
                </p>
              </div>

              <div className="rounded-lg bg-muted/40 p-3 border border-border/50">
                <p className="text-[11px] text-muted-foreground font-medium">Stripe Customer ID</p>
                <p className="text-xs font-mono font-semibold text-foreground mt-0.5">
                  {selectedOrg.stripeCustomerId
                    ? `cus_${selectedOrg.stripeCustomerId.slice(0, 8)}...`
                    : "None (Free)"}
                </p>
              </div>

              <div className="rounded-lg bg-muted/40 p-3 border border-border/50">
                <p className="text-[11px] text-muted-foreground font-medium">
                  Onboarding Lifecycle
                </p>
                <p className="text-xs font-semibold text-foreground mt-0.5">
                  {selectedOrg.onboardingCompleted ? "✅ Fully Completed" : "⏳ Pending Setup"}
                </p>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
