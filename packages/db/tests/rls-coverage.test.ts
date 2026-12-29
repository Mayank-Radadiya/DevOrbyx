import { expect, test } from "bun:test";
import { getTableName, isTable } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import journal from "../src/migrations/meta/_journal.json";
import * as schema from "../src/schema";

// These records are scoped to an identity or to the platform, independent of org selection.
const nonTenant = new Set([
  "accounts",
  "personal_access_tokens",
  "sessions",
  "user_preferences",
  "users",
  "verifications",
  "app_settings",
  "compliance_logs",
  "feature_flags",
  "waitlist_entries",
]);

// P3-01 baseline. Shrink this list as transaction-local org context and service roles roll out.
const pendingTenantPolicies = new Set([
  // Direct org_id, including org-associated feedback.
  "ai_actions",
  "audit_destinations",
  "custom_rules",
  "guardrail_logs",
  "intake_records",
  "ip_allowlists",
  "leaked_secrets",
  "org_feature_overrides",
  "org_usage",
  "pr_negotiation_queue",
  "remediation_tasks",
  "scim_deactivated_members",
  "scim_tokens",
  "slack_installations",
  "sso_connections",
  "user_feedback",
  "webhooks",
  // Via repos.
  "chat_sessions",
  "ci_failures",
  "code_embeddings",
  "code_metrics",
  "dependency_vulnerabilities",
  "deployments",
  "incidents",
  "lead_times",
  "pull_requests",
  "repo_metrics",
  "roi_metrics",
  // Via chat_sessions and webhooks respectively.
  "chat_messages",
  "webhook_deliveries",
]);

test("every tenant table outside the P3-01 backlog has RLS enabled and a policy", () => {
  const tables = new Set(
    Object.values(schema).flatMap((value) => (isTable(value) ? [getTableName(value)] : []))
  );
  const enabled = new Set<string>();
  const policies = new Map<string, Set<string>>();

  // Replay the DDL forms used by forward migrations only. This checks coverage, not policy semantics.
  for (const { tag } of journal.entries) {
    const sql = readFileSync(join(import.meta.dir, "../src/migrations", tag + ".sql"), "utf8")
      .replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, "")
      .replaceAll('"', "")
      .replace(/\s+/g, " ");
    for (const statement of sql.split(";")) {
      const rls = statement.match(
        /ALTER TABLE (?:public\.)?(\w+) (ENABLE|DISABLE) ROW LEVEL SECURITY/i
      );
      if (rls) {
        if (rls[2].toUpperCase() === "ENABLE") enabled.add(rls[1]);
        else enabled.delete(rls[1]);
      }
      const policy = statement.match(
        /(CREATE|DROP) POLICY (?:IF EXISTS )?(\w+) ON (?:public\.)?(\w+)/i
      );
      if (policy) {
        const [, action, name, table] = policy;
        const names = policies.get(table) ?? new Set<string>();
        if (action.toUpperCase() === "CREATE") names.add(name);
        else names.delete(name);
        policies.set(table, names);
      }
    }
  }

  const withPolicy = new Set(
    [...policies].filter(([, names]) => names.size).map(([table]) => table)
  );
  expect(enabled).toEqual(withPolicy);
  const uncovered = [...tables].filter((table) => !nonTenant.has(table) && !enabled.has(table));
  expect(new Set<string>(uncovered)).toEqual(pendingTenantPolicies);
});
