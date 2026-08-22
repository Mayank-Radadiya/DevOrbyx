"use client";

import { useMemo, useState } from "react";
import {
  Shield,
  Plus,
  Search,
  Filter,
  ShieldAlert,
  AlertTriangle,
  Info,
  Sparkles,
  Lightbulb,
  CheckCircle2,
} from "lucide-react";
import type { GuardrailWithRepo, GuardrailSeverity } from "@/lib/validations/guardrail";
import type { OrgRole } from "@/lib/validations/org";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { GuardrailCard } from "./guardrail-card";
import { GuardrailDialog, type RepoOption } from "./guardrail-dialog";

export interface GuardrailsManagementViewProps {
  orgId: string;
  orgSlug: string;
  currentUserRole: OrgRole;
  initialGuardrails: GuardrailWithRepo[];
  repos: RepoOption[];
}

const EXAMPLE_GUARDRAIL_TEMPLATES: Array<{
  name: string;
  severity: GuardrailSeverity;
  description: string;
}> = [
  {
    name: "Enforce Conventional Commits",
    severity: "warning",
    description:
      "Require all PR titles and commit messages to follow the Conventional Commits specification (feat, fix, docs, chore, refactor, test). If non-conforming, post actionable recommendations with the corrected format.",
  },
  {
    name: "Zero Direct Database Mutations in Migrations",
    severity: "strict",
    description:
      "Block any PR introducing DDL or table changes that does not include both forward and backward compatible rollback strategies. Prevent destructive table/column drops in production migrations.",
  },
  {
    name: "Require Unit Tests for API Endpoints",
    severity: "warning",
    description:
      "Ensure all new or modified API route handlers have corresponding test files in tests/ or __tests__/. If tests are missing or unmocked, flag with a warning and suggested test template.",
  },
  {
    name: "Public API Documentation Reminders",
    severity: "info",
    description:
      "Remind contributors to update swagger/OpenAPI definitions, README, or API docs whenever request/response schemas or new endpoints are altered.",
  },
];

export function GuardrailsManagementView({
  orgId,
  orgSlug: _orgSlug,
  currentUserRole,
  initialGuardrails,
  repos,
}: GuardrailsManagementViewProps) {
  const [guardrails, setGuardrails] = useState<GuardrailWithRepo[]>(initialGuardrails);
  const [searchQuery, setSearchQuery] = useState("");
  const [severityFilter, setSeverityFilter] = useState<"all" | GuardrailSeverity>("all");
  const [scopeFilter, setScopeFilter] = useState<"all" | "global" | "repo">("all");

  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editingGuardrail, setEditingGuardrail] = useState<GuardrailWithRepo | null>(null);

  const canManage = currentUserRole === "owner" || currentUserRole === "maintainer";

  // Summary counts
  const totalCount = guardrails.length;
  const activeCount = guardrails.filter((g) => g.isActive).length;
  const strictCount = guardrails.filter((g) => g.severity === "strict" && g.isActive).length;

  // Filtered list
  const filteredGuardrails = useMemo(() => {
    return guardrails.filter((g) => {
      // Search matching (name or instructions)
      if (searchQuery.trim() !== "") {
        const query = searchQuery.toLowerCase();
        const matchesName = g.name.toLowerCase().includes(query);
        const matchesDesc = g.description.toLowerCase().includes(query);
        const matchesRepo = g.repo?.fullName.toLowerCase().includes(query) ?? false;
        if (!matchesName && !matchesDesc && !matchesRepo) return false;
      }

      // Severity matching
      if (severityFilter !== "all" && g.severity !== severityFilter) {
        return false;
      }

      // Scope matching
      if (scopeFilter === "global" && g.repoId !== null) {
        return false;
      }
      if (scopeFilter === "repo" && g.repoId === null) {
        return false;
      }

      return true;
    });
  }, [guardrails, searchQuery, severityFilter, scopeFilter]);

  // Handlers for optimistic CRUD updates
  const handleCreateOrUpdateSuccess = (saved: GuardrailWithRepo, isEdit: boolean) => {
    if (isEdit) {
      setGuardrails((prev) => prev.map((g) => (g.id === saved.id ? saved : g)));
    } else {
      setGuardrails((prev) => [saved, ...prev]);
    }
  };

  const handleToggleActive = (id: string, newActiveState: boolean) => {
    setGuardrails((prev) =>
      prev.map((g) => (g.id === id ? { ...g, isActive: newActiveState } : g))
    );
  };

  const handleDelete = (id: string) => {
    setGuardrails((prev) => prev.filter((g) => g.id !== id));
  };

  const handleUseTemplate = (template: (typeof EXAMPLE_GUARDRAIL_TEMPLATES)[number]) => {
    setEditingGuardrail({
      id: "",
      orgId,
      repoId: null,
      name: template.name,
      description: template.description,
      severity: template.severity,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    setCreateDialogOpen(true);
  };

  return (
    <div className="space-y-6">
      {/* Top Metrics Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-card p-4 shadow-xs">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Shield className="size-5" />
          </div>
          <div>
            <p className="text-muted-foreground text-xs font-medium">Configured Rules</p>
            <p className="text-xl font-bold text-foreground">{totalCount}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-card p-4 shadow-xs">
          <div className="flex size-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500">
            <CheckCircle2 className="size-5" />
          </div>
          <div>
            <p className="text-muted-foreground text-xs font-medium">Active & Enforcing</p>
            <p className="text-xl font-bold text-foreground">{activeCount}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-card p-4 shadow-xs">
          <div className="flex size-10 items-center justify-center rounded-lg bg-red-500/10 text-red-500">
            <ShieldAlert className="size-5" />
          </div>
          <div>
            <p className="text-muted-foreground text-xs font-medium">Strict Blockers</p>
            <p className="text-xl font-bold text-foreground">{strictCount}</p>
          </div>
        </div>
      </div>

      {/* Action and Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
          {/* Search Input */}
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search rules or AI instructions..."
              className="pl-9 text-xs sm:text-sm"
            />
          </div>

          {/* Severity Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            <button
              type="button"
              onClick={() => setSeverityFilter("all")}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                severityFilter === "all"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted"
              }`}
            >
              All ({guardrails.length})
            </button>
            <button
              type="button"
              onClick={() => setSeverityFilter("strict")}
              className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                severityFilter === "strict"
                  ? "bg-red-500/20 text-red-400 border border-red-500/40"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted"
              }`}
            >
              <ShieldAlert className="size-3" />
              <span>Strict</span>
            </button>
            <button
              type="button"
              onClick={() => setSeverityFilter("warning")}
              className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                severityFilter === "warning"
                  ? "bg-amber-500/20 text-amber-400 border border-amber-500/40"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted"
              }`}
            >
              <AlertTriangle className="size-3" />
              <span>Warning</span>
            </button>
            <button
              type="button"
              onClick={() => setSeverityFilter("info")}
              className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                severityFilter === "info"
                  ? "bg-blue-500/20 text-blue-400 border border-blue-500/40"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted"
              }`}
            >
              <Info className="size-3" />
              <span>Info</span>
            </button>
          </div>
        </div>

        {/* Create Guardrail Trigger Button */}
        {canManage && (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => {
                setEditingGuardrail(null);
                setCreateDialogOpen(true);
              }}
              className="gap-2 font-medium"
              data-testid="add-guardrail-button"
            >
              <Plus className="size-4" />
              <span>Create Guardrail</span>
            </Button>
          </div>
        )}
      </div>

      {/* Scope Filter Tabs */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground border-b border-border/60 pb-2">
        <span className="font-medium flex items-center gap-1">
          <Filter className="size-3.5" /> Scope:
        </span>
        <button
          type="button"
          onClick={() => setScopeFilter("all")}
          className={`hover:text-foreground transition-colors ${
            scopeFilter === "all" ? "font-semibold text-primary" : ""
          }`}
        >
          All Scope
        </button>
        <span>•</span>
        <button
          type="button"
          onClick={() => setScopeFilter("global")}
          className={`hover:text-foreground transition-colors ${
            scopeFilter === "global" ? "font-semibold text-primary" : ""
          }`}
        >
          Global Rules ({guardrails.filter((g) => g.repoId === null).length})
        </button>
        <span>•</span>
        <button
          type="button"
          onClick={() => setScopeFilter("repo")}
          className={`hover:text-foreground transition-colors ${
            scopeFilter === "repo" ? "font-semibold text-primary" : ""
          }`}
        >
          Repo-Specific ({guardrails.filter((g) => g.repoId !== null).length})
        </button>
      </div>

      {/* List / Empty State View */}
      {guardrails.length === 0 ? (
        <Card className="border-dashed border-border/80 bg-card/40">
          <CardContent className="flex flex-col items-center justify-center p-8 text-center sm:p-12">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary mb-4 ring-8 ring-primary/5">
              <Shield className="size-7" />
            </div>
            <h3 className="text-lg font-semibold text-foreground">
              No Custom Guardrails Configured
            </h3>
            <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
              Custom guardrails enable you to specify natural-language guidelines and compliance
              policies that the AI enforces during PR reviews and issue triage.
            </p>

            {canManage && (
              <div className="mt-6 flex flex-col items-center gap-4">
                <Button
                  onClick={() => {
                    setEditingGuardrail(null);
                    setCreateDialogOpen(true);
                  }}
                  className="gap-2"
                >
                  <Plus className="size-4" />
                  <span>Create Your First Guardrail</span>
                </Button>

                {/* Quick start template cards */}
                <div className="mt-6 w-full max-w-2xl text-left border-t border-border/60 pt-6">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                    <Sparkles className="size-3.5 text-primary" />
                    <span>Quick-Start Example Templates</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {EXAMPLE_GUARDRAIL_TEMPLATES.map((tmpl) => (
                      <button
                        key={tmpl.name}
                        type="button"
                        onClick={() => handleUseTemplate(tmpl)}
                        className="group flex flex-col items-start gap-1.5 rounded-lg border border-border/70 bg-card p-3 text-left transition-all hover:border-primary/50 hover:bg-accent/40"
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="font-medium text-xs text-foreground group-hover:text-primary">
                            {tmpl.name}
                          </span>
                          <Badge
                            variant="outline"
                            className="text-[10px] uppercase font-mono px-1.5 py-0"
                          >
                            {tmpl.severity}
                          </Badge>
                        </div>
                        <p className="line-clamp-2 text-[11px] text-muted-foreground leading-relaxed">
                          {tmpl.description}
                        </p>
                        <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-primary opacity-90 group-hover:underline">
                          <Lightbulb className="size-3" />
                          <span>Use this template</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      ) : filteredGuardrails.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border p-12 text-center">
          <Search className="size-8 text-muted-foreground/60 mb-2" />
          <h4 className="text-sm font-semibold text-foreground">No matching rules found</h4>
          <p className="text-xs text-muted-foreground mt-1 max-w-xs">
            No guardrails match your current search query or filter criteria.
          </p>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchQuery("");
              setSeverityFilter("all");
              setScopeFilter("all");
            }}
            className="mt-4 text-xs"
          >
            Clear all filters
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredGuardrails.map((guardrail) => (
            <GuardrailCard
              key={guardrail.id}
              guardrail={guardrail}
              orgId={orgId}
              currentUserRole={currentUserRole}
              onToggleActive={handleToggleActive}
              onEdit={(g) => {
                setEditingGuardrail(g);
                setCreateDialogOpen(true);
              }}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      {/* Create / Edit Dialog Modal */}
      {canManage && (
        <GuardrailDialog
          orgId={orgId}
          currentUserRole={currentUserRole}
          repos={repos}
          guardrail={editingGuardrail}
          open={createDialogOpen}
          onOpenChange={(isOpen) => {
            setCreateDialogOpen(isOpen);
            if (!isOpen) setEditingGuardrail(null);
          }}
          onSuccess={handleCreateOrUpdateSuccess}
        />
      )}
    </div>
  );
}
