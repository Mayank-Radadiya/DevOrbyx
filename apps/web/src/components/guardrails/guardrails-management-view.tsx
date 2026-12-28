"use client";

import { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import type { GuardrailWithRepo, GuardrailSeverity } from "@/lib/validations/guardrail";
import type { OrgRole } from "@/lib/validations/org";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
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

/** Lists guardrails and exposes filtering and role-gated rule management. */
export function GuardrailsManagementView({
  orgId,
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

  function openCreateDialog() {
    setEditingGuardrail(null);
    setCreateDialogOpen(true);
  }

  return (
    <section aria-labelledby="guardrail-rules" className="min-w-0 space-y-4">
      <dl className="grid gap-x-6 gap-y-3 rounded-(--radius-panel) border border-border bg-surface p-4 sm:grid-cols-3">
        {[
          ["Configured Rules", totalCount],
          ["Active & Enforcing", activeCount],
          ["Strict Blockers", strictCount],
        ].map(([label, count]) => (
          <div key={label} className="min-w-0">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <h2 id="guardrail-rules" className="text-xl font-semibold">
          Rules
        </h2>
        {canManage && (
          <Button onClick={openCreateDialog} data-testid="add-guardrail-button">
            <Plus aria-hidden="true" className="size-4" />
            Create Guardrail
          </Button>
        )}
      </div>

      <div className="space-y-3 border-b border-border pb-4">
        <div className="relative w-full max-w-sm">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search rules or AI instructions"
            placeholder="Search rules or AI instructions..."
            className="pl-9"
          />
        </div>

        <div
          role="group"
          aria-label="Filter by severity"
          className="flex flex-wrap items-center gap-2"
        >
          <span aria-hidden="true" className="text-sm text-muted-foreground">
            Severity
          </span>
          {(
            [
              ["all", `All (${guardrails.length})`],
              ["strict", "Strict"],
              ["warning", "Warning"],
              ["info", "Info"],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              size="sm"
              variant={severityFilter === value ? "default" : "outline"}
              aria-pressed={severityFilter === value}
              onClick={() => setSeverityFilter(value)}
              className="tabular-nums"
            >
              {label}
            </Button>
          ))}
        </div>

        <div
          role="group"
          aria-label="Filter by repository scope"
          className="flex flex-wrap items-center gap-2"
        >
          <span aria-hidden="true" className="text-sm text-muted-foreground">
            Scope
          </span>
          {(
            [
              ["all", "All Scope"],
              ["global", `Global Rules (${guardrails.filter((g) => g.repoId === null).length})`],
              ["repo", `Repo-Specific (${guardrails.filter((g) => g.repoId !== null).length})`],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              size="sm"
              variant={scopeFilter === value ? "default" : "outline"}
              aria-pressed={scopeFilter === value}
              onClick={() => setScopeFilter(value)}
              className="tabular-nums"
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      {guardrails.length === 0 ? (
        <div className="space-y-4">
          <EmptyState
            heading="h3"
            className="rounded-(--radius-panel) border border-dashed border-border"
            title="No Custom Guardrails Configured"
            description="Guardrails define the rules DevOrbyx checks during pull request reviews and issue triage."
            action={
              canManage && <Button onClick={openCreateDialog}>Create Your First Guardrail</Button>
            }
          />
          {canManage && (
            <section aria-labelledby="guardrail-templates" className="space-y-3">
              <h3 id="guardrail-templates" className="text-base font-semibold">
                Quick-Start Example Templates
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {EXAMPLE_GUARDRAIL_TEMPLATES.map((tmpl) => (
                  <button
                    key={tmpl.name}
                    type="button"
                    onClick={() => handleUseTemplate(tmpl)}
                    className="group flex min-w-0 cursor-pointer flex-col items-start gap-2 rounded-(--radius-control) border border-input bg-background p-3 text-left hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{tmpl.name}</span>
                      <Badge variant="outline" className="capitalize">
                        {tmpl.severity}
                      </Badge>
                    </div>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{tmpl.description}</p>
                    <span className="mt-auto text-xs font-medium text-primary group-hover:underline">
                      Use this template
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : filteredGuardrails.length === 0 ? (
        <EmptyState
          heading="h3"
          className="rounded-(--radius-panel) border border-dashed border-border"
          title="No matching rules found"
          description="No guardrails match your current search query or filter criteria."
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchQuery("");
                setSeverityFilter("all");
                setScopeFilter("all");
              }}
            >
              Clear all filters
            </Button>
          }
        />
      ) : (
        <div className="grid min-w-0 gap-4">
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
    </section>
  );
}
