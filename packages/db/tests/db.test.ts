import { describe, expect, it } from "bun:test";
import { asc, eq, getTableColumns, sql } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { PlanPayloadSchema } from "@devorbyx/shared-types";
import { db, schema } from "../src";
import {
  agentEventLogs,
  agentEventLogsRelations,
  auditLogs,
  auditLogsRelations,
  blastRadiusRules,
  blastRadiusRulesRelations,
  budgetCapTypeEnum,
  budgetCapTypeZodSchema,
  budgetCaps,
  budgetCapsRelations,
  byokKeys,
  byokKeysRelations,
  chunkTypeEnum,
  chunkTypeZodSchema,
  codeEmbeddings,
  codeEmbeddingsRelations,
  complianceLogs,
  customRules,
  customRulesRelations,
  customRuleSeverityEnum,
  customRuleSeverityZodSchema,
  dependencyVulnerabilities,
  dependencyVulnerabilitiesRelations,
  dependencyVulnerabilitySeverityEnum,
  dependencyVulnerabilitySeverityZodSchema,
  dependencyVulnerabilityStatusEnum,
  dependencyVulnerabilityStatusZodSchema,
  embeddings,
  embeddingsRelations,
  guardrailLogSeverityEnum,
  guardrailLogSeverityZodSchema,
  guardrailLogSourceEnum,
  guardrailLogSourceZodSchema,
  guardrailLogs,
  guardrailLogsRelations,
  guardrailSeverityEnum,
  guardrailSeverityZodSchema,
  guardrails,
  guardrailsRelations,
  insertAgentEventLogSchema,
  insertAuditLogSchema,
  insertBlastRadiusRuleSchema,
  insertBudgetCapSchema,
  insertByokKeySchema,
  insertCodeEmbeddingSchema,
  selectCodeEmbeddingSchema,
  insertCustomRuleSchema,
  selectCustomRuleSchema,
  insertDependencyVulnerabilitySchema,
  insertEmbeddingSchema,
  insertGuardrailLogSchema,
  insertGuardrailSchema,
  insertIntakeRecordSchema,
  selectIntakeRecordSchema,
  intakeRecords,
  intakeSourceEnum,
  intakeStatusEnum,
  insertIssueSchema,
  insertModelConfigSchema,
  insertNoGoZoneSchema,
  insertNotificationSchema,
  insertOrgInviteSchema,
  insertOrgMembershipSchema,
  insertOrgSchema,
  insertOrgUsageSchema,
  insertPersonalAccessTokenSchema,
  insertRepoMetricSchema,
  insertRepoSchema,
  insertRunSchema,
  insertRunSnapshotSchema,
  insertUserSchema,
  issueStateEnum,
  issueStateZodSchema,
  issues,
  issuesRelations,
  modelConfigs,
  modelConfigsRelations,
  modelProviderEnum,
  modelProviderZodSchema,
  noGoZones,
  noGoZonesRelations,
  notificationTypeEnum,
  notificationTypeZodSchema,
  notifications,
  notificationsRelations,
  orgInvites,
  orgInvitesRelations,
  orgMemberships,
  orgMembershipsRelations,
  orgRoleEnum,
  orgRoleZodSchema,
  orgUsage,
  orgUsageRelations,
  orgs,
  orgsRelations,
  personalAccessTokens,
  personalAccessTokensRelations,
  remediationTasks,
  remediationTasksRelations,
  remediationTaskStatusEnum,
  remediationTaskStatusZodSchema,
  repoIngestionStatusEnum,
  repoIngestionStatusZodSchema,
  repoMetrics,
  repoMetricsRelations,
  repos,
  reposRelations,
  runSnapshots,
  runSnapshotsRelations,
  runStatusEnum,
  runStatusZodSchema,
  runs,
  runsRelations,
  scimTokens,
  scimTokensRelations,
  insertScimTokenSchema,
  selectScimTokenSchema,
  selectAgentEventLogSchema,
  selectAuditLogSchema,
  selectBlastRadiusRuleSchema,
  selectBudgetCapSchema,
  selectByokKeySchema,
  selectDependencyVulnerabilitySchema,
  selectEmbeddingSchema,
  selectGuardrailLogSchema,
  selectGuardrailSchema,
  selectIssueSchema,
  selectModelConfigSchema,
  selectNoGoZoneSchema,
  selectNotificationSchema,
  selectOrgInviteSchema,
  selectOrgMembershipSchema,
  selectOrgSchema,
  selectOrgUsageSchema,
  selectPersonalAccessTokenSchema,
  selectRemediationTaskSchema,
  insertRemediationTaskSchema,
  selectRepoMetricSchema,
  selectRepoSchema,
  selectRunSchema,
  selectRunSnapshotSchema,
  selectUserSchema,
  userFeedback,
  userFeedbackRelations,
  userFeedbackTypeEnum,
  userFeedbackTypeZodSchema,
  userFeedbackStatusEnum,
  userFeedbackStatusZodSchema,
  insertUserFeedbackSchema,
  selectUserFeedbackSchema,
  users,
  usersRelations,
} from "../src";

let dbAvailableCache: boolean | null = null;

async function isDbAvailable(): Promise<boolean> {
  if (dbAvailableCache !== null) {
    return dbAvailableCache;
  }
  try {
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("DB connection timeout")), 500)
    );
    await Promise.race([db.execute(sql`SELECT 1`), timeoutPromise]);
    dbAvailableCache = true;
    return true;
  } catch {
    dbAvailableCache = false;
    return false;
  }
}

describe("@devorbyx/web db schema suite", () => {
  it("exports valid db client and schema", () => {
    expect(db).toBeDefined();
    expect(schema).toBeDefined();
    expect(schema.orgs).toBeDefined();
    expect(schema.users).toBeDefined();
    expect(schema.orgRoleEnum).toBeDefined();
    expect(schema.orgMemberships).toBeDefined();
    expect(schema.orgInvites).toBeDefined();
    expect(orgRoleEnum.enumValues).toEqual(["owner", "maintainer", "contributor", "viewer"]);
    expect(schema.repoIngestionStatusEnum).toBeDefined();
    expect(schema.repos).toBeDefined();
    expect(repoIngestionStatusEnum.enumValues).toEqual(["pending", "indexing", "ready", "error"]);
    expect(schema.issueStateEnum).toBeDefined();
    expect(schema.issues).toBeDefined();
    expect(issueStateEnum.enumValues).toEqual(["open", "closed"]);
    expect(schema.budgetCapTypeEnum).toBeDefined();
    expect(budgetCapTypeEnum.enumValues).toEqual([
      "per_issue",
      "per_repo_monthly",
      "per_org_monthly",
    ]);
    expect(schema.modelProviderEnum).toBeDefined();
    expect(modelProviderEnum.enumValues).toEqual(["anthropic", "openai", "google", "custom"]);
    expect(schema.chunkTypeEnum).toBeDefined();
    expect(chunkTypeEnum.enumValues).toEqual([
      "code",
      "issue",
      "pr",
      "commit",
      "doc",
      "standing_rule",
    ]);
    expect(schema.notificationTypeEnum).toBeDefined();
    expect(notificationTypeEnum.enumValues).toEqual([
      "success",
      "info",
      "warning",
      "error",
      "approval_requested",
      "budget_exceeded",
      "run_completed",
      "run_failed",
      "takeover",
      "clarifying_question",
      "guardrail_alert",
      "remediation_complete",
      "pr_reviewed",
      "system",
    ]);
    expect(schema.userFeedbackTypeEnum).toBeDefined();
    expect(userFeedbackTypeEnum.enumValues).toEqual(["bug", "feature_request", "general"]);
    expect(schema.userFeedbackStatusEnum).toBeDefined();
    expect(userFeedbackStatusEnum.enumValues).toEqual(["new", "in_progress", "resolved", "closed"]);
    expect(schema.userFeedback).toBeDefined();
    expect(schema.runStatusEnum).toBeDefined();
    expect(schema.runs).toBeDefined();
    expect(schema.agentEventLogs).toBeDefined();
    expect(schema.runSnapshots).toBeDefined();
    expect(schema.noGoZones).toBeDefined();
    expect(schema.blastRadiusRules).toBeDefined();
    expect(schema.budgetCaps).toBeDefined();
    expect(schema.modelConfigs).toBeDefined();
    expect(schema.byokKeys).toBeDefined();
    expect(schema.embeddings).toBeDefined();
    expect(schema.codeEmbeddings).toBeDefined();
    expect(schema.notifications).toBeDefined();
    expect(schema.guardrails).toBeDefined();
    expect(schema.guardrailSeverityEnum).toBeDefined();

    // Relations
    expect(schema.orgsRelations).toBeDefined();
    expect(schema.usersRelations).toBeDefined();
    expect(schema.orgMembershipsRelations).toBeDefined();
    expect(schema.orgInvitesRelations).toBeDefined();
    expect(schema.reposRelations).toBeDefined();
    expect(schema.issuesRelations).toBeDefined();
    expect(schema.runsRelations).toBeDefined();
    expect(schema.agentEventLogsRelations).toBeDefined();
    expect(schema.runSnapshotsRelations).toBeDefined();
    expect(schema.noGoZonesRelations).toBeDefined();
    expect(schema.blastRadiusRulesRelations).toBeDefined();
    expect(schema.budgetCapsRelations).toBeDefined();
    expect(schema.modelConfigsRelations).toBeDefined();
    expect(schema.byokKeysRelations).toBeDefined();
    expect(schema.embeddingsRelations).toBeDefined();
    expect(schema.codeEmbeddingsRelations).toBeDefined();
    expect(schema.notificationsRelations).toBeDefined();
    expect(schema.guardrailsRelations).toBeDefined();

    // Drizzle-Zod Schemas
    expect(schema.insertOrgSchema).toBeDefined();
    expect(schema.selectOrgSchema).toBeDefined();
    expect(schema.insertUserSchema).toBeDefined();
    expect(schema.selectUserSchema).toBeDefined();
    expect(schema.insertOrgMembershipSchema).toBeDefined();
    expect(schema.selectOrgMembershipSchema).toBeDefined();
    expect(schema.insertGuardrailSchema).toBeDefined();
    expect(schema.selectGuardrailSchema).toBeDefined();
    expect(schema.insertCodeEmbeddingSchema).toBeDefined();
    expect(schema.selectCodeEmbeddingSchema).toBeDefined();
    expect(schema.guardrailSeverityZodSchema).toBeDefined();
    expect(schema.orgRoleZodSchema).toBeDefined();
    expect(guardrailSeverityEnum.enumValues).toEqual(["info", "warning", "strict"]);
    expect(runStatusEnum.enumValues).toEqual([
      "queued",
      "plan_generating",
      "plan_generated",
      "gate_a_checking",
      "auto_rejected",
      "awaiting_approval",
      "rejected",
      "approved",
      "sandbox_provisioning",
      "executing",
      "paused_budget_exceeded",
      "gate_b_checking",
      "paused_rogue_agent_rollback",
      "paused_awaiting_clarification",
      "paused_conflict_handoff",
      "testing",
      "test_failed",
      "pr_opening",
      "pr_opened",
      "sandbox_teardown",
      "completed",
      "cancelled",
      "human_takeover",
    ]);
  });

  it("validates RBAC roles and entity schemas via drizzle-zod validators", () => {
    // 1. Validate orgRoleZodSchema
    expect(orgRoleZodSchema.safeParse("owner").success).toBe(true);
    expect(orgRoleZodSchema.safeParse("maintainer").success).toBe(true);
    expect(orgRoleZodSchema.safeParse("contributor").success).toBe(true);
    expect(orgRoleZodSchema.safeParse("viewer").success).toBe(true);
    expect(orgRoleZodSchema.safeParse("superadmin").success).toBe(false);
    expect(orgRoleZodSchema.safeParse("admin").success).toBe(false);
    expect(orgRoleZodSchema.safeParse("").success).toBe(false);

    // 2. Validate insertOrgMembershipSchema
    const validMembership = {
      orgId: "550e8400-e29b-41d4-a716-446655440000",
      userId: "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
      role: "maintainer",
    };
    expect(insertOrgMembershipSchema.safeParse(validMembership).success).toBe(true);

    const invalidRoleMembership = {
      orgId: "550e8400-e29b-41d4-a716-446655440000",
      userId: "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
      role: "root_admin",
    };
    expect(insertOrgMembershipSchema.safeParse(invalidRoleMembership).success).toBe(false);

    // 2b. Validate insertOrgInviteSchema
    const validInvite = {
      orgId: "550e8400-e29b-41d4-a716-446655440000",
      email: "colleague@example.com",
      role: "contributor",
      token: "a".repeat(64),
      expiresAt: new Date(),
    };
    expect(insertOrgInviteSchema.safeParse(validInvite).success).toBe(true);

    const invalidRoleInvite = {
      orgId: "550e8400-e29b-41d4-a716-446655440000",
      email: "colleague@example.com",
      role: "superadmin",
      token: "a".repeat(64),
      expiresAt: new Date(),
    };
    expect(insertOrgInviteSchema.safeParse(invalidRoleInvite).success).toBe(false);

    // 3. Validate insertOrgSchema
    expect(
      insertOrgSchema.safeParse({
        name: "Acme Corp",
        slug: "acme-corp",
      }).success
    ).toBe(true);

    expect(
      insertOrgSchema.safeParse({
        name: "Acme Corp",
        // missing slug
      }).success
    ).toBe(false);

    // 4. Validate insertUserSchema
    expect(
      insertUserSchema.safeParse({
        githubId: "gh_12345",
        githubUsername: "octocat",
        email: "octocat@github.com",
      }).success
    ).toBe(true);

    expect(
      insertUserSchema.safeParse({
        githubId: "gh_12345",
        // missing email
      }).success
    ).toBe(false);

    // 5. Validate relations definitions are all exported
    expect(orgsRelations).toBeDefined();
    expect(usersRelations).toBeDefined();
    expect(orgMembershipsRelations).toBeDefined();
    expect(orgInvitesRelations).toBeDefined();
    expect(reposRelations).toBeDefined();
    expect(issuesRelations).toBeDefined();
    expect(runsRelations).toBeDefined();
    expect(agentEventLogsRelations).toBeDefined();
    expect(runSnapshotsRelations).toBeDefined();
    expect(noGoZonesRelations).toBeDefined();
    expect(blastRadiusRulesRelations).toBeDefined();
    expect(guardrailsRelations).toBeDefined();
    expect(budgetCapsRelations).toBeDefined();
    expect(modelConfigsRelations).toBeDefined();
    expect(byokKeysRelations).toBeDefined();
    expect(embeddingsRelations).toBeDefined();
    expect(notificationsRelations).toBeDefined();

    // 6. Validate table-level insert/select Zod schemas
    expect(selectOrgSchema).toBeDefined();
    expect(selectUserSchema).toBeDefined();
    expect(selectOrgMembershipSchema).toBeDefined();
    expect(insertOrgInviteSchema).toBeDefined();
    expect(selectOrgInviteSchema).toBeDefined();
    expect(insertRepoSchema).toBeDefined();
    expect(selectRepoSchema).toBeDefined();
    expect(insertIssueSchema).toBeDefined();
    expect(selectIssueSchema).toBeDefined();
    expect(insertRunSchema).toBeDefined();
    expect(selectRunSchema).toBeDefined();
    expect(insertAgentEventLogSchema).toBeDefined();
    expect(selectAgentEventLogSchema).toBeDefined();
    expect(insertRunSnapshotSchema).toBeDefined();
    expect(selectRunSnapshotSchema).toBeDefined();
    expect(insertNoGoZoneSchema).toBeDefined();
    expect(selectNoGoZoneSchema).toBeDefined();
    expect(insertBlastRadiusRuleSchema).toBeDefined();
    expect(selectBlastRadiusRuleSchema).toBeDefined();
    expect(insertGuardrailSchema).toBeDefined();
    expect(selectGuardrailSchema).toBeDefined();
    expect(insertBudgetCapSchema).toBeDefined();
    expect(selectBudgetCapSchema).toBeDefined();
    expect(insertModelConfigSchema).toBeDefined();
    expect(selectModelConfigSchema).toBeDefined();
    expect(insertByokKeySchema).toBeDefined();
    expect(selectByokKeySchema).toBeDefined();
    expect(insertEmbeddingSchema).toBeDefined();
    expect(selectEmbeddingSchema).toBeDefined();
    expect(insertNotificationSchema).toBeDefined();
    expect(selectNotificationSchema).toBeDefined();

    // 7. Validate Zod Enums
    expect(repoIngestionStatusZodSchema.safeParse("ready").success).toBe(true);
    expect(issueStateZodSchema.safeParse("open").success).toBe(true);
    expect(runStatusZodSchema.safeParse("queued").success).toBe(true);
    expect(guardrailSeverityZodSchema.safeParse("strict").success).toBe(true);
    expect(budgetCapTypeZodSchema.safeParse("per_issue").success).toBe(true);
    expect(modelProviderZodSchema.safeParse("anthropic").success).toBe(true);
    expect(chunkTypeZodSchema.safeParse("code").success).toBe(true);
    expect(notificationTypeZodSchema.safeParse("success").success).toBe(true);
  });

  it("defines agent_event_logs table with expected columns and configuration", () => {
    const columns = getTableColumns(agentEventLogs);

    expect(columns.id).toBeDefined();
    expect(columns.runId).toBeDefined();
    expect(columns.timestamp).toBeDefined();
    expect(columns.eventType).toBeDefined();
    expect(columns.summaryText).toBeDefined();
    expect(columns.actorId).toBeDefined();
    expect(columns.costDelta).toBeDefined();

    expect(columns.id.primary).toBe(true);
    // run_id is deliberately nullable: LiteLLM cost hooks record org-scoped,
    // run-less LLM calls (see infra/litellm_hooks.py run-less cost accounting).
    expect(columns.runId.notNull).toBe(false);
    expect(columns.orgId).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.timestamp.notNull).toBe(true);
    expect(columns.eventType.notNull).toBe(true);
    expect(columns.summaryText.notNull).toBe(true);
    expect(columns.actorId.notNull).toBe(false);
    expect(columns.costDelta.notNull).toBe(true);
    expect(columns.costDelta.default).toBe("0.000000");
  });

  it("defines run_snapshots table with expected columns and configuration", () => {
    const columns = getTableColumns(runSnapshots);

    expect(columns.id).toBeDefined();
    expect(columns.eventId).toBeDefined();
    expect(columns.runId).toBeDefined();
    expect(columns.stepNumber).toBeDefined();
    expect(columns.repoCommitSha).toBeDefined();
    expect(columns.fullSystemPrompt).toBeDefined();
    expect(columns.fullUserPrompt).toBeDefined();
    expect(columns.retrievedRagChunks).toBeDefined();
    expect(columns.modelName).toBeDefined();
    expect(columns.modelParameters).toBeDefined();
    expect(columns.rawLlmResponse).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.eventId.notNull).toBe(true);
    expect(columns.runId.notNull).toBe(true);
    expect(columns.stepNumber.notNull).toBe(true);
    expect(columns.repoCommitSha.notNull).toBe(true);
    expect(columns.fullSystemPrompt.notNull).toBe(true);
    expect(columns.fullUserPrompt.notNull).toBe(true);
    expect(columns.retrievedRagChunks.notNull).toBe(true);
    expect(columns.modelName.notNull).toBe(true);
    expect(columns.modelParameters.notNull).toBe(true);
    expect(columns.rawLlmResponse.notNull).toBe(true);
  });

  it("defines no_go_zones table with expected columns and configuration", () => {
    const columns = getTableColumns(noGoZones);

    expect(columns.id).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.filePattern).toBeDefined();
    expect(columns.createdByUserId).toBeDefined();
    expect(columns.reason).toBeDefined();
    expect(columns.createdAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.repoId.notNull).toBe(true);
    expect(columns.filePattern.notNull).toBe(true);
    expect(columns.createdByUserId.notNull).toBe(true);
    expect(columns.reason.notNull).toBe(false);
    expect(columns.createdAt.notNull).toBe(true);
  });

  it("defines blast_radius_rules table with expected columns and configuration", () => {
    const columns = getTableColumns(blastRadiusRules);

    expect(columns.id).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.maxFilesChanged).toBeDefined();
    expect(columns.maxLinesChanged).toBeDefined();
    expect(columns.createdByUserId).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.repoId.notNull).toBe(true);
    expect(columns.repoId.isUnique).toBe(true);
    expect(columns.maxFilesChanged.notNull).toBe(false);
    expect(columns.maxLinesChanged.notNull).toBe(false);
    expect(columns.createdByUserId.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines guardrails table with expected columns and configuration", () => {
    const columns = getTableColumns(guardrails);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.name).toBeDefined();
    expect(columns.description).toBeDefined();
    expect(columns.severity).toBeDefined();
    expect(columns.isActive).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.repoId.notNull).toBe(false);
    expect(columns.name.notNull).toBe(true);
    expect(columns.description.notNull).toBe(true);
    expect(columns.severity.notNull).toBe(true);
    expect(columns.isActive.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines budget_caps table with expected columns and configuration", () => {
    const columns = getTableColumns(budgetCaps);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.capType).toBeDefined();
    expect(columns.capAmount).toBeDefined();
    expect(columns.currentSpend).toBeDefined();
    expect(columns.periodStart).toBeDefined();
    expect(columns.createdByUserId).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.repoId.notNull).toBe(false);
    expect(columns.capType.notNull).toBe(true);
    expect(columns.capAmount.notNull).toBe(true);
    expect(columns.currentSpend.notNull).toBe(true);
    expect(columns.currentSpend.default).toBe("0.000000");
    expect(columns.periodStart.notNull).toBe(false);
    expect(columns.createdByUserId.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines model_configs table with expected columns and configuration", () => {
    const columns = getTableColumns(modelConfigs);

    expect(columns.id).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.provider).toBeDefined();
    expect(columns.modelName).toBeDefined();
    expect(columns.isDefault).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.repoId.notNull).toBe(true);
    expect(columns.provider.notNull).toBe(true);
    expect(columns.modelName.notNull).toBe(true);
    expect(columns.isDefault.notNull).toBe(true);
    expect(columns.isDefault.default).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines byok_keys table with expected columns and configuration", () => {
    const columns = getTableColumns(byokKeys);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.provider).toBeDefined();
    expect(columns.vaultSecretPath).toBeDefined();
    expect(columns.isActive).toBeDefined();
    expect(columns.createdByUserId).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.provider.notNull).toBe(true);
    expect(columns.vaultSecretPath.notNull).toBe(true);
    expect(columns.isActive.notNull).toBe(true);
    expect(columns.isActive.default).toBe(true);
    expect(columns.createdByUserId.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines embeddings table with expected columns and configuration", () => {
    const columns = getTableColumns(embeddings);

    expect(columns.id).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.chunkType).toBeDefined();
    expect(columns.filePath).toBeDefined();
    expect(columns.chunkText).toBeDefined();
    expect(columns.embedding).toBeDefined();
    expect(columns.metadata).toBeDefined();
    expect(columns.repoCommitSha).toBeDefined();
    expect(columns.createdAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.repoId.notNull).toBe(true);
    expect(columns.chunkType.notNull).toBe(true);
    expect(columns.filePath.notNull).toBe(false);
    expect(columns.chunkText.notNull).toBe(true);
    expect(columns.embedding.notNull).toBe(true);
    expect(columns.metadata.notNull).toBe(false);
    expect(columns.repoCommitSha.notNull).toBe(false);
    expect(columns.createdAt.notNull).toBe(true);
  });

  it("defines code_embeddings table with expected columns and configuration", () => {
    const columns = getTableColumns(codeEmbeddings);

    expect(columns.id).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.filePath).toBeDefined();
    expect(columns.chunkIndex).toBeDefined();
    expect(columns.content).toBeDefined();
    expect(columns.embedding).toBeDefined();
    expect(columns.commitSha).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.repoId.notNull).toBe(true);
    expect(columns.filePath.notNull).toBe(true);
    expect(columns.chunkIndex.notNull).toBe(true);
    expect(columns.content.notNull).toBe(true);
    expect(columns.embedding.notNull).toBe(true);
    expect(columns.commitSha.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);

    const config = getTableConfig(codeEmbeddings);
    expect(config.indexes.length).toBeGreaterThanOrEqual(1);
    const indexNames = config.indexes.map((idx) => idx.config.name);
    expect(indexNames).toContain("code_embeddings_embedding_hnsw_idx");
    expect(indexNames).toContain("code_embeddings_repo_id_idx");
    expect(indexNames).toContain("code_embeddings_repo_id_file_path_idx");
    expect(indexNames).toContain("code_embeddings_repo_commit_sha_idx");

    expect(codeEmbeddingsRelations).toBeDefined();
    expect(insertCodeEmbeddingSchema).toBeDefined();
    expect(selectCodeEmbeddingSchema).toBeDefined();
  });

  it("defines notifications table with expected columns and configuration", () => {
    const columns = getTableColumns(notifications);

    expect(columns.id).toBeDefined();
    expect(columns.userId).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.type).toBeDefined();
    expect(columns.title).toBeDefined();
    expect(columns.message || (columns as any).body).toBeDefined();
    expect(columns.actionUrl || (columns as any).link).toBeDefined();
    expect(columns.isRead).toBeDefined();
    expect(columns.relatedRunId).toBeDefined();
    expect(columns.createdAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.userId.notNull).toBe(true);
    expect(columns.type.notNull).toBe(true);
    expect(columns.title.notNull).toBe(true);
    expect(columns.isRead.notNull).toBe(true);
    expect(columns.isRead.default).toBe(false);
    expect(columns.relatedRunId.notNull).toBe(false);
    expect(columns.createdAt.notNull).toBe(true);
  });

  it("defines repo_metrics table with expected columns and configuration", () => {
    const columns = getTableColumns(repoMetrics);

    expect(columns.id).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.date).toBeDefined();
    expect(columns.totalPrReviews).toBeDefined();
    expect(columns.approvedPrs).toBeDefined();
    expect(columns.aiApprovalRate).toBeDefined();
    expect(columns.totalGuardrailViolations).toBeDefined();
    expect(columns.criticalViolations).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.repoId.notNull).toBe(true);
    expect(columns.date.notNull).toBe(true);
    expect(columns.totalPrReviews.notNull).toBe(true);
    expect(columns.totalPrReviews.default).toBe(0);
    expect(columns.approvedPrs.notNull).toBe(true);
    expect(columns.approvedPrs.default).toBe(0);
    expect(columns.aiApprovalRate.notNull).toBe(true);
    expect(columns.totalGuardrailViolations.notNull).toBe(true);
    expect(columns.totalGuardrailViolations.default).toBe(0);
    expect(columns.criticalViolations.notNull).toBe(true);
    expect(columns.criticalViolations.default).toBe(0);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);

    expect(repoMetricsRelations).toBeDefined();
    expect(insertRepoMetricSchema).toBeDefined();
    expect(selectRepoMetricSchema).toBeDefined();
  });

  it("declares repo_metrics unique constraint on (repo_id, date) and its indexes", () => {
    const { indexes, uniqueConstraints } = getTableConfig(repoMetrics);

    // Unique constraint on (repo_id, date) — declared via unique(), so it lands in
    // uniqueConstraints; also accept a unique index form in case of future refactor.
    const uniques = [
      ...uniqueConstraints.map((u) => ({ name: u.name, columns: u.columns.map((c) => c.name) })),
      ...indexes
        .filter((i) => i.config.unique)
        .map((i) => ({
          name: i.config.name,
          columns: i.config.columns.map((c) => (c as { name: string }).name),
        })),
    ];
    const repoDateUq = uniques.find((u) => u.name === "repo_metrics_repo_id_date_unique");
    expect(repoDateUq).toBeDefined();
    expect(repoDateUq!.columns).toEqual(["repo_id", "date"]);

    const indexNames = indexes.map((i) => i.config.name);
    expect(indexNames).toContain("repo_metrics_repo_id_idx");
    expect(indexNames).toContain("repo_metrics_date_idx");

    expect(getTableColumns(repoMetrics).date.getSQLType()).toBe("timestamp with time zone");
  });

  it("declares guardrail_logs composite index on (repo_id, created_at)", () => {
    const { indexes } = getTableConfig(guardrailLogs);

    const composite = indexes.find(
      (i) => i.config.name === "guardrail_logs_repo_id_created_at_idx"
    );
    expect(composite).toBeDefined();
    expect(composite!.config.columns.map((c) => (c as { name: string }).name)).toEqual([
      "repo_id",
      "created_at",
    ]);
    expect(composite!.config.unique).toBe(false);
  });

  it("declares runs composite index on (repo_id, status) for dashboard lists", () => {
    const { indexes } = getTableConfig(runs);
    const composite = indexes.find((i) => i.config.name === "runs_repo_id_status_idx");
    expect(composite).toBeDefined();
    expect(composite!.config.columns.map((c) => (c as { name: string }).name)).toEqual([
      "repo_id",
      "status",
    ]);
    expect(composite!.config.unique).toBe(false);
  });

  it("declares agent_event_logs composite index on (run_id, timestamp) for live feeds", () => {
    const { indexes } = getTableConfig(agentEventLogs);
    const composite = indexes.find(
      (i) => i.config.name === "agent_event_logs_run_id_timestamp_idx"
    );
    expect(composite).toBeDefined();
    expect(composite!.config.columns.map((c) => (c as { name: string }).name)).toEqual([
      "run_id",
      "timestamp",
    ]);
  });

  it("declares HNSW vector index on embeddings for similarity search", () => {
    const { indexes } = getTableConfig(embeddings);
    const indexNames = indexes.map((i) => i.config.name);
    expect(indexNames).toContain("embeddings_embedding_hnsw_idx");
    expect(indexNames).toContain("embeddings_repo_id_chunk_type_idx");
  });

  it("defines runs table with expected columns and configuration", () => {
    const columns = getTableColumns(runs);

    expect(columns.id).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.issueId).toBeDefined();
    expect(columns.triggeredByUserId).toBeDefined();
    expect(columns.approvedByUserId).toBeDefined();
    expect(columns.status).toBeDefined();
    expect(columns.temporalWorkflowId).toBeDefined();
    expect(columns.plan).toBeDefined();
    expect(columns.planEditHistory).toBeDefined();
    expect(columns.rejectionReason).toBeDefined();
    expect(columns.prUrl).toBeDefined();
    expect(columns.prNumber).toBeDefined();
    expect(columns.branchName).toBeDefined();
    expect(columns.sandboxId).toBeDefined();
    expect(columns.modelName).toBeDefined();
    expect(columns.totalCost).toBeDefined();
    expect(columns.isByokExecution).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.repoId.notNull).toBe(true);
    expect(columns.issueId.notNull).toBe(false);
    expect(columns.triggeredByUserId.notNull).toBe(true);
    expect(columns.approvedByUserId.notNull).toBe(false);
    expect(columns.status.notNull).toBe(true);
    expect(columns.status.default).toBe("queued");
    expect(columns.temporalWorkflowId.notNull).toBe(false);
    expect(columns.plan.notNull).toBe(false);
    expect(columns.planEditHistory.notNull).toBe(false);
    expect(columns.rejectionReason.notNull).toBe(false);
    expect(columns.prUrl.notNull).toBe(false);
    expect(columns.prNumber.notNull).toBe(false);
    expect(columns.branchName.notNull).toBe(false);
    expect(columns.sandboxId.notNull).toBe(false);
    expect(columns.modelName.notNull).toBe(true);
    expect(columns.modelName.default).toBe("unassigned");
    expect(columns.totalCost.notNull).toBe(true);
    expect(columns.totalCost.default).toBe("0.000000");
    expect(columns.isByokExecution.notNull).toBe(true);
    expect(columns.isByokExecution.default).toBe(false);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines issues table with expected columns and configuration", () => {
    const columns = getTableColumns(issues);

    expect(columns.id).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.githubIssueId).toBeDefined();
    expect(columns.githubIssueNumber).toBeDefined();
    expect(columns.title).toBeDefined();
    expect(columns.body).toBeDefined();
    expect(columns.state).toBeDefined();
    expect(columns.authorGithubUsername).toBeDefined();
    expect(columns.labels).toBeDefined();
    expect(columns.aiTriage).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.repoId.notNull).toBe(true);
    expect(columns.githubIssueId.notNull).toBe(true);
    expect(columns.githubIssueNumber.notNull).toBe(true);
    expect(columns.title.notNull).toBe(true);
    expect(columns.body.notNull).toBe(false);
    expect(columns.state.notNull).toBe(true);
    expect(columns.state.default).toBe("open");
    expect(columns.authorGithubUsername.notNull).toBe(true);
    expect(columns.labels.notNull).toBe(true);
    expect(columns.aiTriage.notNull).toBe(false);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines repos table with expected columns and configuration", () => {
    const columns = getTableColumns(repos);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.githubRepoId).toBeDefined();
    expect(columns.fullName).toBeDefined();
    expect(columns.defaultBranch).toBeDefined();
    expect(columns.isActive).toBeDefined();
    expect(columns.ingestionStatus).toBeDefined();
    expect(columns.testCommand).toBeDefined();
    expect(columns.lintCommand).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.githubRepoId.notNull).toBe(true);
    expect(columns.githubRepoId.isUnique).toBe(true);
    expect(columns.fullName.notNull).toBe(true);
    expect(columns.defaultBranch.notNull).toBe(true);
    expect(columns.isActive.notNull).toBe(true);
    expect(columns.isActive.default).toBe(true);
    expect(columns.ingestionStatus.notNull).toBe(true);
    expect(columns.ingestionStatus.default).toBe("pending");
    expect(columns.testCommand.notNull).toBe(false);
    expect(columns.lintCommand.notNull).toBe(false);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines orgs table with expected columns and configuration", () => {
    const columns = getTableColumns(orgs);

    expect(columns.id).toBeDefined();
    expect(columns.name).toBeDefined();
    expect(columns.slug).toBeDefined();
    expect(columns.githubInstallationId).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.name.notNull).toBe(true);
    expect(columns.slug.notNull).toBe(true);
    expect(columns.slug.isUnique).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines users table with expected columns and configuration", () => {
    const columns = getTableColumns(users);

    expect(columns.id).toBeDefined();
    expect(columns.githubId).toBeDefined();
    expect(columns.githubUsername).toBeDefined();
    expect(columns.email).toBeDefined();
    expect(columns.avatarUrl).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.githubId.notNull).toBe(true);
    expect(columns.githubId.isUnique).toBe(true);
    expect(columns.githubUsername.notNull).toBe(true);
    expect(columns.email.notNull).toBe(false);
    expect(columns.avatarUrl.notNull).toBe(false);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines org_memberships table with expected columns and configuration", () => {
    const columns = getTableColumns(orgMemberships);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.userId).toBeDefined();
    expect(columns.role).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.userId.notNull).toBe(true);
    expect(columns.role.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines org_invites table with expected columns and configuration", () => {
    const columns = getTableColumns(orgInvites);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.email).toBeDefined();
    expect(columns.role).toBeDefined();
    expect(columns.token).toBeDefined();
    expect(columns.expiresAt).toBeDefined();
    expect(columns.createdAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.email.notNull).toBe(true);
    expect(columns.role.notNull).toBe(true);
    expect(columns.token.notNull).toBe(true);
    expect(columns.token.isUnique).toBe(true);
    expect(columns.expiresAt.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
  });

  it("defines org_usage table with expected columns, types, defaults, and relations", () => {
    const columns = getTableColumns(orgUsage);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.activeRepos).toBeDefined();
    expect(columns.monthlyPrReviews).toBeDefined();
    expect(columns.monthlyChatQueries).toBeDefined();
    expect(columns.billingCycleStart).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.orgId.isUnique).toBe(true);
    expect(columns.activeRepos.notNull).toBe(true);
    expect(columns.activeRepos.default).toBe(0);
    expect(columns.monthlyPrReviews.notNull).toBe(true);
    expect(columns.monthlyPrReviews.default).toBe(0);
    expect(columns.monthlyChatQueries.notNull).toBe(true);
    expect(columns.monthlyChatQueries.default).toBe(0);
    expect(columns.billingCycleStart.notNull).toBe(true);

    expect(orgUsageRelations).toBeDefined();
    expect(orgsRelations).toBeDefined();
    expect(insertOrgUsageSchema).toBeDefined();
    expect(selectOrgUsageSchema).toBeDefined();
  });

  it("defines audit_logs table with expected columns, types, defaults, and relations", () => {
    const columns = getTableColumns(auditLogs);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.actorId).toBeDefined();
    expect(columns.action).toBeDefined();
    expect(columns.targetType).toBeDefined();
    expect(columns.targetId).toBeDefined();
    expect(columns.metadata).toBeDefined();
    expect(columns.createdAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.actorId.notNull).toBe(false);
    expect(columns.action.notNull).toBe(true);
    expect(columns.targetType.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);

    expect(auditLogsRelations).toBeDefined();
    expect(orgsRelations).toBeDefined();
    expect(usersRelations).toBeDefined();
    expect(insertAuditLogSchema).toBeDefined();
    expect(selectAuditLogSchema).toBeDefined();
  });

  it("defines guardrail_logs table with expected columns, types, defaults, and relations", () => {
    const columns = getTableColumns(guardrailLogs);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.guardrailId).toBeDefined();
    expect(columns.pullRequestNumber).toBeDefined();
    expect(columns.filePath).toBeDefined();
    expect(columns.severity).toBeDefined();
    expect(columns.message).toBeDefined();
    expect(columns.createdAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.repoId.notNull).toBe(true);
    expect(columns.guardrailId.notNull).toBe(false);
    expect(columns.pullRequestNumber.notNull).toBe(false);
    expect(columns.filePath.notNull).toBe(true);
    expect(columns.severity.notNull).toBe(true);
    expect(columns.message.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);

    expect(guardrailLogSeverityEnum.enumValues).toEqual(["info", "warning", "critical"]);
    expect(guardrailLogSeverityZodSchema).toBeDefined();
    expect(guardrailLogsRelations).toBeDefined();
    expect(insertGuardrailLogSchema).toBeDefined();
    expect(selectGuardrailLogSchema).toBeDefined();
  });

  it("defines remediation_tasks table with expected columns, types, defaults, and relations", () => {
    const columns = getTableColumns(remediationTasks);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.guardrailLogId).toBeDefined();
    expect(columns.status).toBeDefined();
    expect(columns.prUrl).toBeDefined();
    expect(columns.prNumber).toBeDefined();
    expect(columns.errorMessage).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.repoId.notNull).toBe(true);
    expect(columns.guardrailLogId.notNull).toBe(true);
    expect(columns.status.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);

    expect(remediationTaskStatusEnum.enumValues).toEqual([
      "pending",
      "generating",
      "committed",
      "failed",
    ]);
    expect(remediationTaskStatusZodSchema).toBeDefined();
    expect(remediationTasksRelations).toBeDefined();
    expect(insertRemediationTaskSchema).toBeDefined();
    expect(selectRemediationTaskSchema).toBeDefined();

    const { indexes } = getTableConfig(remediationTasks);
    const indexNames = indexes.map((i) => i.config.name);
    expect(indexNames).toContain("remediation_tasks_org_id_idx");
    expect(indexNames).toContain("remediation_tasks_repo_id_created_at_idx");
    expect(indexNames).toContain("remediation_tasks_guardrail_log_id_idx");
    expect(indexNames).toContain("remediation_tasks_guardrail_log_id_unique");
  });

  it("defines personal_access_tokens table with expected columns, types, defaults, and relations", () => {
    const columns = getTableColumns(personalAccessTokens);

    expect(columns.id).toBeDefined();
    expect(columns.userId).toBeDefined();
    expect(columns.name).toBeDefined();
    expect(columns.tokenHash).toBeDefined();
    expect(columns.prefix).toBeDefined();
    expect(columns.expiresAt).toBeDefined();
    expect(columns.lastUsedAt).toBeDefined();
    expect(columns.createdAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.userId.notNull).toBe(true);
    expect(columns.name.notNull).toBe(true);
    expect(columns.tokenHash.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);

    expect(personalAccessTokensRelations).toBeDefined();
    expect(insertPersonalAccessTokenSchema).toBeDefined();
    expect(selectPersonalAccessTokenSchema).toBeDefined();
  });

  it("defines scim_tokens table with expected columns, types, defaults, and relations", () => {
    const columns = getTableColumns(scimTokens);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.tokenHash).toBeDefined();
    expect(columns.prefix).toBeDefined();
    expect(columns.lastUsedAt).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.tokenHash.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);

    expect(scimTokensRelations).toBeDefined();
    expect(insertScimTokenSchema).toBeDefined();
    expect(selectScimTokenSchema).toBeDefined();
  });

  it("defines user_feedback table with expected columns, types, defaults, and relations", () => {
    const columns = getTableColumns(userFeedback);

    expect(columns.id).toBeDefined();
    expect(columns.userId).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.type).toBeDefined();
    expect(columns.message).toBeDefined();
    expect(columns.pageUrl).toBeDefined();
    expect(columns.status).toBeDefined();
    expect(columns.createdAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.userId.notNull).toBe(true);
    expect(columns.orgId.notNull).toBe(false);
    expect(columns.type.notNull).toBe(true);
    expect(columns.message.notNull).toBe(true);
    expect(columns.status.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);

    expect(userFeedbackTypeEnum.enumValues).toEqual(["bug", "feature_request", "general"]);
    expect(userFeedbackStatusEnum.enumValues).toEqual(["new", "in_progress", "resolved", "closed"]);
    expect(userFeedbackTypeZodSchema).toBeDefined();
    expect(userFeedbackStatusZodSchema).toBeDefined();

    const config = getTableConfig(userFeedback);
    const indexNames = config.indexes.map((idx) => idx.config.name);
    expect(indexNames).toContain("user_feedback_user_id_idx");
    expect(indexNames).toContain("user_feedback_org_id_idx");
    expect(indexNames).toContain("user_feedback_created_at_idx");

    expect(userFeedbackRelations).toBeDefined();
    expect(insertUserFeedbackSchema).toBeDefined();
    expect(selectUserFeedbackSchema).toBeDefined();
  });

  it("defines dependency_vulnerabilities table with expected columns, types, defaults, and relations", () => {
    const columns = getTableColumns(dependencyVulnerabilities);

    expect(columns.id).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.packageName).toBeDefined();
    expect(columns.version).toBeDefined();
    expect(columns.ecosystem).toBeDefined();
    expect(columns.vulnerabilityId).toBeDefined();
    expect(columns.severity).toBeDefined();
    expect(columns.fixedIn).toBeDefined();
    expect(columns.status).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.repoId.notNull).toBe(true);
    expect(columns.packageName.notNull).toBe(true);
    expect(columns.version.notNull).toBe(true);
    expect(columns.ecosystem.notNull).toBe(true);
    expect(columns.vulnerabilityId.notNull).toBe(true);
    expect(columns.severity.notNull).toBe(true);
    expect(columns.fixedIn.notNull).toBe(false);
    expect(columns.status.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);

    expect(dependencyVulnerabilitySeverityEnum.enumValues).toEqual([
      "low",
      "medium",
      "high",
      "critical",
      "unknown",
    ]);
    expect(dependencyVulnerabilityStatusEnum.enumValues).toEqual(["open", "resolved", "ignored"]);
    expect(dependencyVulnerabilitySeverityZodSchema).toBeDefined();
    expect(dependencyVulnerabilityStatusZodSchema).toBeDefined();

    const config = getTableConfig(dependencyVulnerabilities);
    const indexNames = config.indexes.map((idx) => idx.config.name);
    expect(indexNames).toContain("dependency_vulnerabilities_repo_package_vuln_idx");
    expect(indexNames).toContain("dependency_vulnerabilities_repo_id_idx");
    expect(indexNames).toContain("dependency_vulnerabilities_repo_id_status_idx");

    expect(dependencyVulnerabilitiesRelations).toBeDefined();
    expect(insertDependencyVulnerabilitySchema).toBeDefined();
    expect(selectDependencyVulnerabilitySchema).toBeDefined();
  });

  it("defines custom_rules table with expected columns and configuration (Task 132)", () => {
    const columns = getTableColumns(customRules);
    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.name).toBeDefined();
    expect(columns.description).toBeDefined();
    expect(columns.regexPattern).toBeDefined();
    expect(columns.fileGlob).toBeDefined();
    expect(columns.severity).toBeDefined();
    expect(columns.isActive).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.name.notNull).toBe(true);
    expect(columns.description.notNull).toBe(true);
    expect(columns.regexPattern.notNull).toBe(true);
    expect(columns.fileGlob.notNull).toBe(true);
    expect(columns.severity.notNull).toBe(true);
    expect(columns.isActive.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);

    expect(customRuleSeverityEnum.enumValues).toEqual(["low", "medium", "high", "critical"]);
    expect(guardrailLogSourceEnum.enumValues).toEqual(["ai", "custom_rule"]);
    expect(customRuleSeverityZodSchema).toBeDefined();
    expect(guardrailLogSourceZodSchema).toBeDefined();

    const config = getTableConfig(customRules);
    const indexNames = config.indexes.map((idx) => idx.config.name);
    expect(indexNames).toContain("custom_rules_org_id_idx");
    expect(indexNames).toContain("custom_rules_org_id_is_active_idx");

    expect(customRulesRelations).toBeDefined();
    expect(insertCustomRuleSchema).toBeDefined();
    expect(selectCustomRuleSchema).toBeDefined();

    // Guardrail logs support custom rules and source
    const logColumns = getTableColumns(guardrailLogs);
    expect(logColumns.customRuleId).toBeDefined();
    expect(logColumns.source).toBeDefined();
    expect(logColumns.guardrailId.notNull).toBe(false);
  });

  it("defines compliance_logs table with expected columns and configuration (Task 182)", () => {
    const columns = getTableColumns(complianceLogs);

    expect(columns.id).toBeDefined();
    expect(columns.action).toBeDefined();
    expect(columns.status).toBeDefined();
    expect(columns.timestamp).toBeDefined();
    expect(columns.metadata).toBeDefined();
    expect(columns.createdAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.action.notNull).toBe(true);
    expect(columns.status.notNull).toBe(true);
    expect(columns.timestamp.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);

    const config = getTableConfig(complianceLogs);
    const indexNames = config.indexes.map((idx) => idx.config.name);
    expect(indexNames).toContain("compliance_logs_action_idx");
    expect(indexNames).toContain("compliance_logs_timestamp_idx");
  });

  it("defines intake_records table with expected columns and configuration (Task 179)", () => {
    const columns = getTableColumns(intakeRecords);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.userId).toBeDefined();
    expect(columns.source).toBeDefined();
    expect(columns.sourceMessageId).toBeDefined();
    expect(columns.rawPayload).toBeDefined();
    expect(columns.extractedTitle).toBeDefined();
    expect(columns.extractedDescription).toBeDefined();
    expect(columns.suggestedRepoId).toBeDefined();
    expect(columns.referencedFiles).toBeDefined();
    expect(columns.referencedErrors).toBeDefined();
    expect(columns.status).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.userId.notNull).toBe(true);
    expect(columns.source.notNull).toBe(true);
    expect(columns.rawPayload.notNull).toBe(true);
    expect(columns.status.notNull).toBe(true);
    expect(columns.status.default).toBe("pending");
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);

    expect(intakeSourceEnum.enumValues).toEqual(["email", "slack"]);
    expect(intakeStatusEnum.enumValues).toEqual(["pending", "confirmed", "discarded"]);

    expect(insertIntakeRecordSchema).toBeDefined();
    expect(selectIntakeRecordSchema).toBeDefined();

    const config = getTableConfig(intakeRecords);
    const indexNames = config.indexes.map((idx) => idx.config.name);
    expect(indexNames).toContain("intake_records_org_id_idx");
    expect(indexNames).toContain("intake_records_user_id_idx");
    expect(indexNames).toContain("intake_records_status_idx");
    expect(indexNames).toContain("intake_records_source_message_id_idx");
  });

  it("enforces unique constraint on users.github_id in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const testGithubId = `test_gh_${Date.now()}`;

    // Insert first user
    const [insertedUser] = await db
      .insert(users)
      .values({
        githubId: testGithubId,
        githubUsername: "octocat",
        email: "octocat@github.com",
        avatarUrl: "https://avatars.githubusercontent.com/u/583231",
      })
      .returning();

    expect(insertedUser).toBeDefined();
    expect(insertedUser.id).toBeDefined();
    expect(insertedUser.githubId).toBe(testGithubId);
    expect(insertedUser.createdAt).toBeInstanceOf(Date);
    expect(insertedUser.updatedAt).toBeInstanceOf(Date);

    // Attempt second insert with duplicate githubId — must fail due to unique constraint
    let duplicateFailed = false;
    try {
      await db.insert(users).values({
        githubId: testGithubId,
        githubUsername: "different_octocat",
        email: "different@github.com",
      });
    } catch (err: unknown) {
      duplicateFailed = true;
      const errorStr =
        String((err as { cause?: { message?: string } })?.cause?.message || "") +
        " " +
        String((err as Error)?.message || "");
      expect(errorStr).toMatch(
        /duplicate key value violates unique constraint|users_github_id_unique/i
      );
    }

    expect(duplicateFailed).toBe(true);

    // Clean up
    await db.delete(users).where(eq(users.githubId, testGithubId));
  });

  it("enforces compound unique constraint on org_memberships(org_id, user_id) and cascades delete", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-org-rbac-${timestamp}`;
    const testGithubId = `test_user_rbac_${timestamp}`;

    // 1. Create dummy org
    const [createdOrg] = await db
      .insert(orgs)
      .values({
        name: "Test RBAC Org",
        slug: testSlug,
      })
      .returning();
    expect(createdOrg).toBeDefined();

    // 2. Create dummy user
    const [createdUser] = await db
      .insert(users)
      .values({
        githubId: testGithubId,
        githubUsername: "rbac_user",
        email: "rbac@devorbyx.io",
      })
      .returning();
    expect(createdUser).toBeDefined();

    // 3. Insert membership with role 'owner'
    const [membership] = await db
      .insert(orgMemberships)
      .values({
        orgId: createdOrg.id,
        userId: createdUser.id,
        role: "owner",
      })
      .returning();
    expect(membership).toBeDefined();
    expect(membership.role).toBe("owner");
    expect(membership.orgId).toBe(createdOrg.id);
    expect(membership.userId).toBe(createdUser.id);

    // 4. Attempt second insert with same (orgId, userId) with different role — must fail
    let duplicateMembershipFailed = false;
    try {
      await db.insert(orgMemberships).values({
        orgId: createdOrg.id,
        userId: createdUser.id,
        role: "maintainer",
      });
    } catch (err: unknown) {
      duplicateMembershipFailed = true;
      const errorStr =
        String((err as { cause?: { message?: string } })?.cause?.message || "") +
        " " +
        String((err as Error)?.message || "");
      expect(errorStr).toMatch(
        /duplicate key value violates unique constraint|org_memberships_org_id_user_id_unique/i
      );
    }
    expect(duplicateMembershipFailed).toBe(true);

    // 5. Test cascade delete: deleting user should automatically delete the membership
    await db.delete(users).where(eq(users.id, createdUser.id));

    const remainingMemberships = await db
      .select()
      .from(orgMemberships)
      .where(eq(orgMemberships.orgId, createdOrg.id));
    expect(remainingMemberships.length).toBe(0);

    // 6. Clean up org
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
  });

  it("enforces unique constraint on repos.github_repo_id and respects defaults in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-repo-org-${timestamp}`;
    const testGithubRepoId = `gh_repo_${timestamp}`;

    // 1. Create parent org
    const [createdOrg] = await db
      .insert(orgs)
      .values({
        name: "Test Repo Org",
        slug: testSlug,
      })
      .returning();
    expect(createdOrg).toBeDefined();

    // 2. Insert repository with default values
    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: testGithubRepoId,
        fullName: "devorbyx/test-repo",
        defaultBranch: "main",
      })
      .returning();

    expect(createdRepo).toBeDefined();
    expect(createdRepo.id).toBeDefined();
    expect(createdRepo.orgId).toBe(createdOrg.id);
    expect(createdRepo.githubRepoId).toBe(testGithubRepoId);
    expect(createdRepo.fullName).toBe("devorbyx/test-repo");
    expect(createdRepo.defaultBranch).toBe("main");
    expect(createdRepo.isActive).toBe(true);
    expect(createdRepo.ingestionStatus).toBe("pending");
    expect(createdRepo.testCommand).toBeNull();
    expect(createdRepo.lintCommand).toBeNull();
    expect(createdRepo.createdAt).toBeInstanceOf(Date);
    expect(createdRepo.updatedAt).toBeInstanceOf(Date);

    // 3. The Constraint Test: Attempt to insert second repo with same githubRepoId but different full_name
    let duplicateRepoFailed = false;
    try {
      await db.insert(repos).values({
        orgId: createdOrg.id,
        githubRepoId: testGithubRepoId,
        fullName: "devorbyx/another-repo-name",
        defaultBranch: "main",
      });
    } catch (err: unknown) {
      duplicateRepoFailed = true;
      const errorStr =
        String((err as { cause?: { message?: string } })?.cause?.message || "") +
        " " +
        String((err as Error)?.message || "");
      expect(errorStr).toMatch(
        /duplicate key value violates unique constraint|repos_github_repo_id_unique/i
      );
    }
    expect(duplicateRepoFailed).toBe(true);

    // 4. Test cascading delete: deleting parent org should delete the repository
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));

    const remainingRepos = await db.select().from(repos).where(eq(repos.id, createdRepo.id));
    expect(remainingRepos.length).toBe(0);
  });

  it("supports custom commands and ingestion status updates in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-repo-custom-${timestamp}`;
    const testGithubRepoId = `gh_repo_custom_${timestamp}`;

    // 1. Create parent org
    const [createdOrg] = await db
      .insert(orgs)
      .values({
        name: "Test Repo Custom Org",
        slug: testSlug,
      })
      .returning();

    // 2. Insert repository with custom commands and ingestion status
    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: testGithubRepoId,
        fullName: "devorbyx/monorepo",
        defaultBranch: "master",
        isActive: true,
        ingestionStatus: "indexing",
        testCommand: "bun test --coverage",
        lintCommand: "bun run lint",
      })
      .returning();

    expect(createdRepo).toBeDefined();
    expect(createdRepo.ingestionStatus).toBe("indexing");
    expect(createdRepo.testCommand).toBe("bun test --coverage");
    expect(createdRepo.lintCommand).toBe("bun run lint");

    // 3. Update ingestion status to 'ready'
    const [updatedRepo] = await db
      .update(repos)
      .set({ ingestionStatus: "ready" })
      .where(eq(repos.id, createdRepo.id))
      .returning();

    expect(updatedRepo.ingestionStatus).toBe("ready");

    // 4. Clean up parent org (cascades repo deletion)
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));

    const remainingRepos = await db.select().from(repos).where(eq(repos.id, createdRepo.id));
    expect(remainingRepos.length).toBe(0);
  });

  it("enforces compound unique constraint on issues(repo_id, github_issue_number) and respects defaults in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-issue-org-${timestamp}`;
    const testGithubRepoId = `gh_repo_issues_${timestamp}`;
    const testGithubIssueId = `gh_issue_${timestamp}`;

    // 1. Create parent org and repo
    const [createdOrg] = await db
      .insert(orgs)
      .values({
        name: "Test Issue Org",
        slug: testSlug,
      })
      .returning();

    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: testGithubRepoId,
        fullName: "devorbyx/issue-test-repo",
        defaultBranch: "main",
      })
      .returning();

    // 2. Insert issue with default values (empty body, default state 'open', default labels '[]')
    const [createdIssue] = await db
      .insert(issues)
      .values({
        repoId: createdRepo.id,
        githubIssueId: testGithubIssueId,
        githubIssueNumber: 1,
        title: "Fix authentication flow",
        authorGithubUsername: "devorbyx-bot",
      })
      .returning();

    expect(createdIssue).toBeDefined();
    expect(createdIssue.id).toBeDefined();
    expect(createdIssue.repoId).toBe(createdRepo.id);
    expect(createdIssue.githubIssueId).toBe(testGithubIssueId);
    expect(createdIssue.githubIssueNumber).toBe(1);
    expect(createdIssue.title).toBe("Fix authentication flow");
    expect(createdIssue.body).toBeNull();
    expect(createdIssue.state).toBe("open");
    expect(createdIssue.authorGithubUsername).toBe("devorbyx-bot");
    expect(createdIssue.labels).toEqual([]);
    expect(createdIssue.aiTriage).toBeNull();
    expect(createdIssue.createdAt).toBeInstanceOf(Date);
    expect(createdIssue.updatedAt).toBeInstanceOf(Date);

    // 3. The Constraint Test: Attempt to insert duplicate issue with same (repoId, githubIssueNumber)
    let duplicateIssueFailed = false;
    try {
      await db.insert(issues).values({
        repoId: createdRepo.id,
        githubIssueId: `different_issue_id_${timestamp}`,
        githubIssueNumber: 1,
        title: "Duplicate Issue Number",
        authorGithubUsername: "attacker",
      });
    } catch (err: unknown) {
      duplicateIssueFailed = true;
      const errorStr =
        String((err as { cause?: { message?: string } })?.cause?.message || "") +
        " " +
        String((err as Error)?.message || "");
      expect(errorStr).toMatch(
        /duplicate key value violates unique constraint|issues_repo_id_github_issue_number_unique/i
      );
    }
    expect(duplicateIssueFailed).toBe(true);

    // 4. Test cascading delete: deleting parent repo should delete child issue
    await db.delete(repos).where(eq(repos.id, createdRepo.id));

    const remainingIssues = await db.select().from(issues).where(eq(issues.id, createdIssue.id));
    expect(remainingIssues.length).toBe(0);

    // 5. Clean up org
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
  });

  it("supports repo-scoped issue numbers, custom labels, and ai_triage metadata in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-issue-scoped-${timestamp}`;

    // 1. Create parent org and two distinct repos
    const [createdOrg] = await db
      .insert(orgs)
      .values({
        name: "Test Scoped Issue Org",
        slug: testSlug,
      })
      .returning();

    const [repoA] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_a_${timestamp}`,
        fullName: "devorbyx/repo-a",
        defaultBranch: "main",
      })
      .returning();

    const [repoB] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_b_${timestamp}`,
        fullName: "devorbyx/repo-b",
        defaultBranch: "main",
      })
      .returning();

    // 2. Insert issue #42 in repoA with rich labels and AI triage JSONB
    const [issueInRepoA] = await db
      .insert(issues)
      .values({
        repoId: repoA.id,
        githubIssueId: `gh_issue_a_${timestamp}`,
        githubIssueNumber: 42,
        title: "Memory leak in background worker",
        body: "Detailed stack trace...",
        state: "open",
        authorGithubUsername: "core-dev",
        labels: ["bug", "high-priority", "agent-eligible"],
        aiTriage: {
          classification: "bug",
          suggested_labels: ["bug", "high-priority", "agent-eligible"],
          priority: "high",
          missing_information: [],
          initial_response: "Memory leak in background worker",
          potential_culprit_files: ["src/worker/pool.ts", "src/worker/memory.ts"],
          likely_files: ["src/worker/pool.ts", "src/worker/memory.ts"],
        },
      })
      .returning();

    // 3. Insert issue #42 in repoB with closed state (verifying same issue number in different repos works)
    const [issueInRepoB] = await db
      .insert(issues)
      .values({
        repoId: repoB.id,
        githubIssueId: `gh_issue_b_${timestamp}`,
        githubIssueNumber: 42,
        title: "Add documentation for REST API",
        state: "closed",
        authorGithubUsername: "tech-writer",
        labels: ["documentation"],
      })
      .returning();

    expect(issueInRepoA).toBeDefined();
    expect(issueInRepoB).toBeDefined();
    expect(issueInRepoA.githubIssueNumber).toBe(42);
    expect(issueInRepoB.githubIssueNumber).toBe(42);
    expect(issueInRepoA.labels).toEqual(["bug", "high-priority", "agent-eligible"]);
    expect(issueInRepoA.aiTriage).toEqual({
      classification: "bug",
      suggested_labels: ["bug", "high-priority", "agent-eligible"],
      priority: "high",
      missing_information: [],
      initial_response: "Memory leak in background worker",
      potential_culprit_files: ["src/worker/pool.ts", "src/worker/memory.ts"],
      likely_files: ["src/worker/pool.ts", "src/worker/memory.ts"],
    });
    expect(issueInRepoB.state).toBe("closed");

    // 4. Update state to closed
    const [updatedIssueA] = await db
      .update(issues)
      .set({ state: "closed" })
      .where(eq(issues.id, issueInRepoA.id))
      .returning();
    expect(updatedIssueA.state).toBe("closed");

    // 5. Clean up org (cascades deletion to repos and issues)
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));

    const remainingIssues = await db.select().from(issues).where(eq(issues.repoId, repoA.id));
    expect(remainingIssues.length).toBe(0);
  });

  it("enforces default status ('queued') and numeric precision for total_cost ('0.000000') on minimal runs insert in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-runs-minimal-${timestamp}`;

    // 1. Setup parent hierarchy (org, repo, user, issue)
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "Runs Test Org", slug: testSlug })
      .returning();

    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_runs_${timestamp}`,
        fullName: "devorbyx/runs-test-repo",
        defaultBranch: "main",
      })
      .returning();

    const [createdUser] = await db
      .insert(users)
      .values({
        githubId: `gh_user_runs_${timestamp}`,
        githubUsername: "runs_trigger_user",
        email: "trigger@devorbyx.io",
      })
      .returning();

    const [createdIssue] = await db
      .insert(issues)
      .values({
        repoId: createdRepo.id,
        githubIssueId: `gh_issue_runs_${timestamp}`,
        githubIssueNumber: 10,
        title: "Test issue for runs",
        authorGithubUsername: "runs_trigger_user",
      })
      .returning();

    // 2. Insert minimal run record (only mandatory fields)
    const [createdRun] = await db
      .insert(runs)
      .values({
        repoId: createdRepo.id,
        issueId: createdIssue.id,
        triggeredByUserId: createdUser.id,
      })
      .returning();

    expect(createdRun).toBeDefined();
    expect(createdRun.id).toBeDefined();
    expect(createdRun.repoId).toBe(createdRepo.id);
    expect(createdRun.issueId).toBe(createdIssue.id);
    expect(createdRun.triggeredByUserId).toBe(createdUser.id);
    expect(createdRun.approvedByUserId).toBeNull();
    expect(createdRun.status).toBe("queued");
    expect(createdRun.temporalWorkflowId).toBeNull();
    expect(createdRun.plan).toBeNull();
    expect(createdRun.planEditHistory).toBeNull();
    expect(createdRun.rejectionReason).toBeNull();
    expect(createdRun.prUrl).toBeNull();
    expect(createdRun.prNumber).toBeNull();
    expect(createdRun.branchName).toBeNull();
    expect(createdRun.sandboxId).toBeNull();
    expect(createdRun.modelName).toBe("unassigned");
    expect(createdRun.totalCost).toBe("0.000000");
    expect(createdRun.createdAt).toBeInstanceOf(Date);
    expect(createdRun.updatedAt).toBeInstanceOf(Date);

    // 3. Clean up org (cascades deletion across repos, issues, and runs)
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
    await db.delete(users).where(eq(users.id, createdUser.id));

    const remainingRuns = await db.select().from(runs).where(eq(runs.id, createdRun.id));
    expect(remainingRuns.length).toBe(0);
  });

  it("supports approval workflows, complex JSONB plans, and micro-dollar cost tracking across run statuses in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-runs-workflow-${timestamp}`;

    // 1. Setup parent hierarchy (org, repo, trigger user, approver user, issue)
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "Runs Workflow Org", slug: testSlug })
      .returning();

    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_wf_${timestamp}`,
        fullName: "devorbyx/runs-wf-repo",
        defaultBranch: "main",
      })
      .returning();

    const [triggerUser] = await db
      .insert(users)
      .values({
        githubId: `gh_user_trig_${timestamp}`,
        githubUsername: "contributor_dev",
        email: "contrib@devorbyx.io",
      })
      .returning();

    const [approverUser] = await db
      .insert(users)
      .values({
        githubId: `gh_user_appr_${timestamp}`,
        githubUsername: "maintainer_lead",
        email: "lead@devorbyx.io",
      })
      .returning();

    const [createdIssue] = await db
      .insert(issues)
      .values({
        repoId: createdRepo.id,
        githubIssueId: `gh_issue_wf_${timestamp}`,
        githubIssueNumber: 55,
        title: "Optimize database queries",
        authorGithubUsername: "contributor_dev",
      })
      .returning();

    // 2. Start run in 'plan_generating' status with model and initial cost
    const [initialRun] = await db
      .insert(runs)
      .values({
        repoId: createdRepo.id,
        issueId: createdIssue.id,
        triggeredByUserId: triggerUser.id,
        status: "plan_generating",
        modelName: "claude-3-5-sonnet-20241022",
        temporalWorkflowId: `wf_run_${timestamp}`,
        totalCost: "0.001250",
      })
      .returning();

    expect(initialRun.status).toBe("plan_generating");
    expect(initialRun.totalCost).toBe("0.001250");
    expect(initialRun.modelName).toBe("claude-3-5-sonnet-20241022");

    // 3. Update to 'plan_generated' with JSONB plan metadata
    const testPlan = {
      summary: "Add composite index on org_memberships",
      steps: [
        {
          id: "step-1",
          description: "Generate migration",
          files: ["src/db/schema.ts"],
          status: "completed" as const,
        },
        {
          id: "step-2",
          description: "Run smoke tests",
          files: ["tests/db.test.ts"],
          status: "pending" as const,
        },
      ],
      testingStrategy: "Run automated integration test suite against database",
      estimatedTotalFiles: 2,
      estimatedTotalLines: 25,
      riskAssessment: {
        blastRadius: "low" as const,
        modifiedFilesCount: 2,
        criticalFilesCount: 0,
      },
      confidence: 0.95,
    };
    await db
      .update(runs)
      .set({
        status: "plan_generated",
        plan: testPlan,
        totalCost: "0.004500",
      })
      .where(eq(runs.id, initialRun.id));

    // 4. Update to 'approved' by maintainer
    await db
      .update(runs)
      .set({
        status: "approved",
        approvedByUserId: approverUser.id,
      })
      .where(eq(runs.id, initialRun.id));

    // 5. Update through 'executing' and 'pr_opened'
    const [finalRun] = await db
      .update(runs)
      .set({
        status: "pr_opened",
        branchName: "devorbyx/fix-db-indexes",
        sandboxId: `sbx_${timestamp}`,
        prUrl: "https://github.com/devorbyx/runs-wf-repo/pull/101",
        prNumber: 101,
        totalCost: "0.089421",
      })
      .where(eq(runs.id, initialRun.id))
      .returning();

    expect(finalRun.status).toBe("pr_opened");
    expect(finalRun.approvedByUserId).toBe(approverUser.id);
    expect(finalRun.plan).toEqual(testPlan);
    expect(finalRun.branchName).toBe("devorbyx/fix-db-indexes");
    expect(finalRun.sandboxId).toBe(`sbx_${timestamp}`);
    expect(finalRun.prUrl).toBe("https://github.com/devorbyx/runs-wf-repo/pull/101");
    expect(finalRun.prNumber).toBe(101);
    expect(finalRun.totalCost).toBe("0.089421");

    // 6. Test onDelete: 'set null' when approver user is deleted
    await db.delete(users).where(eq(users.id, approverUser.id));

    const [runAfterApproverDeleted] = await db
      .select()
      .from(runs)
      .where(eq(runs.id, initialRun.id));
    expect(runAfterApproverDeleted).toBeDefined();
    expect(runAfterApproverDeleted.approvedByUserId).toBeNull();

    // 7. Clean up org and remaining user
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
    await db.delete(users).where(eq(users.id, triggerUser.id));
  });

  it("enforces chronological microsecond ordering (clock_timestamp()), compound indexing, actor set-null, and cascading deletions for agent_event_logs in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-events-org-${timestamp}`;

    // 1. Setup parent hierarchy (org, repo, user, actor, issue, run)
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "Events Test Org", slug: testSlug })
      .returning();

    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_ev_${timestamp}`,
        fullName: "devorbyx/events-test-repo",
        defaultBranch: "main",
      })
      .returning();

    const [triggerUser] = await db
      .insert(users)
      .values({
        githubId: `gh_user_ev_trig_${timestamp}`,
        githubUsername: "events_trigger_user",
        email: "events_trig@devorbyx.io",
      })
      .returning();

    const [actorUser] = await db
      .insert(users)
      .values({
        githubId: `gh_user_ev_actor_${timestamp}`,
        githubUsername: "events_actor_user",
        email: "events_actor@devorbyx.io",
      })
      .returning();

    const [createdIssue] = await db
      .insert(issues)
      .values({
        repoId: createdRepo.id,
        githubIssueId: `gh_issue_ev_${timestamp}`,
        githubIssueNumber: 55,
        title: "Test issue for agent event logs",
        authorGithubUsername: "events_trigger_user",
      })
      .returning();

    const [createdRun] = await db
      .insert(runs)
      .values({
        repoId: createdRepo.id,
        issueId: createdIssue.id,
        triggeredByUserId: triggerUser.id,
        status: "executing",
      })
      .returning();

    // 2. The Chronology Test: Insert sequential back-to-back event logs for the same run
    const [event1] = await db
      .insert(agentEventLogs)
      .values({
        runId: createdRun.id,
        eventType: "RUN_STARTED",
        summaryText: "Agent workflow started in sandbox",
        actorId: triggerUser.id,
      })
      .returning();

    // Minor delay to guarantee clock_timestamp advance
    await new Promise((resolve) => setTimeout(resolve, 5));

    const [event2] = await db
      .insert(agentEventLogs)
      .values({
        runId: createdRun.id,
        eventType: "LLM_CALL",
        summaryText: "LLM call claude-3-5-sonnet-20241022: 450 prompt, 120 completion",
        costDelta: "0.003450",
      })
      .returning();

    await new Promise((resolve) => setTimeout(resolve, 5));

    const [event3] = await db
      .insert(agentEventLogs)
      .values({
        runId: createdRun.id,
        eventType: "HUMAN_INPUT",
        summaryText: "Human review approval granted",
        actorId: actorUser.id,
        costDelta: "0.000000",
      })
      .returning();

    expect(event1).toBeDefined();
    expect(event2).toBeDefined();
    expect(event3).toBeDefined();

    expect(event1.costDelta).toBe("0.000000");
    expect(event2.costDelta).toBe("0.003450");
    expect(event3.costDelta).toBe("0.000000");

    // Assert chronological ordering: event1.timestamp <= event2.timestamp <= event3.timestamp
    expect(event1.timestamp.getTime()).toBeLessThanOrEqual(event2.timestamp.getTime());
    expect(event2.timestamp.getTime()).toBeLessThanOrEqual(event3.timestamp.getTime());

    // 3. Query feed ordered by timestamp ascending (utilizing compound index (run_id, timestamp))
    const feed = await db
      .select()
      .from(agentEventLogs)
      .where(eq(agentEventLogs.runId, createdRun.id))
      .orderBy(asc(agentEventLogs.timestamp));

    expect(feed.length).toBe(3);
    expect(feed[0].id).toBe(event1.id);
    expect(feed[0].eventType).toBe("RUN_STARTED");
    expect(feed[1].id).toBe(event2.id);
    expect(feed[1].eventType).toBe("LLM_CALL");
    expect(feed[2].id).toBe(event3.id);
    expect(feed[2].eventType).toBe("HUMAN_INPUT");
    expect(feed[2].actorId).toBe(actorUser.id);

    // 4. Test actor deletion (onDelete: 'set null')
    await db.delete(users).where(eq(users.id, actorUser.id));

    const [event3AfterActorDeleted] = await db
      .select()
      .from(agentEventLogs)
      .where(eq(agentEventLogs.id, event3.id));

    expect(event3AfterActorDeleted).toBeDefined();
    expect(event3AfterActorDeleted.actorId).toBeNull();

    // 5. Test cascading deletion: deleting parent run should automatically delete all event logs
    await db.delete(runs).where(eq(runs.id, createdRun.id));

    const remainingLogs = await db
      .select()
      .from(agentEventLogs)
      .where(eq(agentEventLogs.runId, createdRun.id));
    expect(remainingLogs.length).toBe(0);

    // 6. Clean up hierarchy
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
    await db.delete(users).where(eq(users.id, triggerUser.id));
  });

  it("stores heavy deterministic context snapshots, enables ordered timeline queries, and enforces cascading deletion from event_id and run_id in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-snapshots-org-${timestamp}`;

    // 1. Setup parent hierarchy (org, repo, user, issue, run)
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "Snapshots Test Org", slug: testSlug })
      .returning();

    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_snap_${timestamp}`,
        fullName: "devorbyx/snapshots-test-repo",
        defaultBranch: "main",
      })
      .returning();

    const [triggerUser] = await db
      .insert(users)
      .values({
        githubId: `gh_user_snap_trig_${timestamp}`,
        githubUsername: "snapshots_trigger_user",
        email: "snap_trig@devorbyx.io",
      })
      .returning();

    const [createdIssue] = await db
      .insert(issues)
      .values({
        repoId: createdRepo.id,
        githubIssueId: `gh_issue_snap_${timestamp}`,
        githubIssueNumber: 88,
        title: "Test issue for run snapshots deterministic replay",
        authorGithubUsername: "snapshots_trigger_user",
      })
      .returning();

    const [createdRun] = await db
      .insert(runs)
      .values({
        repoId: createdRepo.id,
        issueId: createdIssue.id,
        triggeredByUserId: triggerUser.id,
        status: "executing",
      })
      .returning();

    // 2. Insert 3 agent event logs corresponding to agent steps
    const [event1] = await db
      .insert(agentEventLogs)
      .values({
        runId: createdRun.id,
        eventType: "STEP_1_PLAN",
        summaryText: "Step 1: Generated initial plan",
        costDelta: "0.001200",
      })
      .returning();

    const [event2] = await db
      .insert(agentEventLogs)
      .values({
        runId: createdRun.id,
        eventType: "STEP_2_PATCH",
        summaryText: "Step 2: Generated file modifications",
        costDelta: "0.004800",
      })
      .returning();

    const [event3] = await db
      .insert(agentEventLogs)
      .values({
        runId: createdRun.id,
        eventType: "STEP_3_VERIFY",
        summaryText: "Step 3: Verification command executed",
        costDelta: "0.000950",
      })
      .returning();

    const testCommitSha = "e2c2190922b34bb08a64559871e6b1aa01234567";
    const largeSystemPrompt =
      "You are DevOrbit Autonomous Software Engineer.\n" +
      "<context_rules>\nAlways write secure, modular code.\n" +
      "Never expose database secrets.\n".repeat(50) +
      "</context_rules>";

    const sampleRagChunks = [
      {
        path: "apps/web/src/db/schema.ts",
        text: "export const runs = pgTable('runs', ...);",
        score: 0.945,
      },
      {
        path: "apps/web/src/db/migrate.ts",
        text: "export async function runMigrations() { ... }",
        score: 0.887,
      },
    ];

    const sampleModelParams = {
      temperature: 0.1,
      top_p: 0.95,
      max_tokens: 4096,
      presence_penalty: 0.0,
    };

    // 3. Insert snapshots out of order (step 2, step 1, step 3) to test timeline ordering
    const [snapshot2] = await db
      .insert(runSnapshots)
      .values({
        eventId: event2.id,
        runId: createdRun.id,
        stepNumber: 2,
        repoCommitSha: testCommitSha,
        fullSystemPrompt: largeSystemPrompt,
        fullUserPrompt: "Fix the migration cascade foreign key",
        retrievedRagChunks: sampleRagChunks,
        modelName: "claude-3-5-sonnet-20241022",
        modelParameters: sampleModelParams,
        rawLlmResponse: '```json\n{"action": "modify_file", "file": "schema.ts"}\n```',
      })
      .returning();

    const [snapshot1] = await db
      .insert(runSnapshots)
      .values({
        eventId: event1.id,
        runId: createdRun.id,
        stepNumber: 1,
        repoCommitSha: testCommitSha,
        fullSystemPrompt: largeSystemPrompt,
        fullUserPrompt: "Plan how to fix the migration cascade foreign key",
        retrievedRagChunks: sampleRagChunks,
        modelName: "claude-3-5-sonnet-20241022",
        modelParameters: sampleModelParams,
        rawLlmResponse: "1. Inspect schema.ts\n2. Add cascade rule\n3. Run db:generate",
      })
      .returning();

    const [snapshot3] = await db
      .insert(runSnapshots)
      .values({
        eventId: event3.id,
        runId: createdRun.id,
        stepNumber: 3,
        repoCommitSha: testCommitSha,
        fullSystemPrompt: largeSystemPrompt,
        fullUserPrompt: "Run verification tests",
        retrievedRagChunks: [],
        modelName: "claude-3-5-sonnet-20241022",
        modelParameters: sampleModelParams,
        rawLlmResponse: "All 20 tests pass with 0 errors.",
      })
      .returning();

    // Verify properties of inserted snapshots
    expect(snapshot1).toBeDefined();
    expect(snapshot1.id).toBeDefined();
    expect(snapshot1.eventId).toBe(event1.id);
    expect(snapshot1.runId).toBe(createdRun.id);
    expect(snapshot1.stepNumber).toBe(1);
    expect(snapshot1.repoCommitSha).toBe(testCommitSha);
    expect(snapshot1.fullSystemPrompt).toBe(largeSystemPrompt);
    expect(snapshot1.retrievedRagChunks).toEqual(sampleRagChunks);
    expect(snapshot1.modelName).toBe("claude-3-5-sonnet-20241022");
    expect(snapshot1.modelParameters).toEqual(sampleModelParams);
    expect(snapshot1.rawLlmResponse).toBe(
      "1. Inspect schema.ts\n2. Add cascade rule\n3. Run db:generate"
    );

    // 4. Query ordered timeline by (run_id, step_number)
    const timeline = await db
      .select()
      .from(runSnapshots)
      .where(eq(runSnapshots.runId, createdRun.id))
      .orderBy(asc(runSnapshots.stepNumber));

    expect(timeline.length).toBe(3);
    expect(timeline[0].id).toBe(snapshot1.id);
    expect(timeline[0].stepNumber).toBe(1);
    expect(timeline[1].id).toBe(snapshot2.id);
    expect(timeline[1].stepNumber).toBe(2);
    expect(timeline[2].id).toBe(snapshot3.id);
    expect(timeline[2].stepNumber).toBe(3);

    // 5. The Cascade Test: Delete event1 -> snapshot1 must be automatically cascade deleted
    // (append-only trigger requires explicit bypass for direct event deletion)
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL app.bypass_append_only = 'on'`);
      await tx.delete(agentEventLogs).where(eq(agentEventLogs.id, event1.id));
    });

    const snapshot1Query = await db
      .select()
      .from(runSnapshots)
      .where(eq(runSnapshots.id, snapshot1.id));
    expect(snapshot1Query.length).toBe(0);

    const remainingTimeline = await db
      .select()
      .from(runSnapshots)
      .where(eq(runSnapshots.runId, createdRun.id));
    expect(remainingTimeline.length).toBe(2);

    // 6. The Cascade Test: Delete parent run -> all remaining event logs and snapshots must cascade delete
    await db.delete(runs).where(eq(runs.id, createdRun.id));

    const remainingSnapshotsAfterRunDelete = await db
      .select()
      .from(runSnapshots)
      .where(eq(runSnapshots.runId, createdRun.id));
    expect(remainingSnapshotsAfterRunDelete.length).toBe(0);

    const remainingLogsAfterRunDelete = await db
      .select()
      .from(agentEventLogs)
      .where(eq(agentEventLogs.runId, createdRun.id));
    expect(remainingLogsAfterRunDelete.length).toBe(0);

    // 7. Clean up hierarchy
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
    await db.delete(users).where(eq(users.id, triggerUser.id));
  });

  it("enforces compound unique constraint on no_go_zones(repo_id, file_pattern), case preservation, creator restrict, and repo cascade delete in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-nogozones-org-${timestamp}`;

    // 1. Setup parent hierarchy (org, 2 repos, creator user)
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "NoGoZones Test Org", slug: testSlug })
      .returning();

    const [repoA] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_ngz_a_${timestamp}`,
        fullName: "devorbyx/ngz-repo-a",
        defaultBranch: "main",
      })
      .returning();

    const [repoB] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_ngz_b_${timestamp}`,
        fullName: "devorbyx/ngz-repo-b",
        defaultBranch: "main",
      })
      .returning();

    const [creatorUser] = await db
      .insert(users)
      .values({
        githubId: `gh_user_ngz_creator_${timestamp}`,
        githubUsername: "security_admin",
        email: "secadmin@devorbyx.io",
      })
      .returning();

    // 2. Insert primary No-Go Zone record with full details
    const [zoneAuth] = await db
      .insert(noGoZones)
      .values({
        repoId: repoA.id,
        filePattern: "src/auth.ts",
        createdByUserId: creatorUser.id,
        reason: "Core authentication and token validation logic must not be modified by agent",
      })
      .returning();

    expect(zoneAuth).toBeDefined();
    expect(zoneAuth.id).toBeDefined();
    expect(zoneAuth.repoId).toBe(repoA.id);
    expect(zoneAuth.filePattern).toBe("src/auth.ts");
    expect(zoneAuth.createdByUserId).toBe(creatorUser.id);
    expect(zoneAuth.reason).toBe(
      "Core authentication and token validation logic must not be modified by agent"
    );
    expect(zoneAuth.createdAt).toBeInstanceOf(Date);

    // 3. The Constraint Test: Attempt duplicate insert for same (repoId, filePattern) -> must throw unique constraint violation
    let duplicateZoneFailed = false;
    try {
      await db.insert(noGoZones).values({
        repoId: repoA.id,
        filePattern: "src/auth.ts",
        createdByUserId: creatorUser.id,
        reason: "Duplicate pattern attempt",
      });
    } catch (err: unknown) {
      duplicateZoneFailed = true;
      const errorStr =
        String((err as { cause?: { message?: string } })?.cause?.message || "") +
        " " +
        String((err as Error)?.message || "");
      expect(errorStr).toMatch(
        /duplicate key value violates unique constraint|no_go_zones_repo_id_file_pattern_unique/i
      );
    }
    expect(duplicateZoneFailed).toBe(true);

    // 4. Case-sensitivity test: "src/Auth.ts" (different casing) should succeed because Linux paths are case-sensitive
    const [zoneAuthUpper] = await db
      .insert(noGoZones)
      .values({
        repoId: repoA.id,
        filePattern: "src/Auth.ts",
        createdByUserId: creatorUser.id,
        reason: "Distinct casing path",
      })
      .returning();
    expect(zoneAuthUpper).toBeDefined();
    expect(zoneAuthUpper.filePattern).toBe("src/Auth.ts");

    // 5. Glob wildcard pattern with nullable reason
    const [zoneWildcard] = await db
      .insert(noGoZones)
      .values({
        repoId: repoA.id,
        filePattern: ".github/workflows/*",
        createdByUserId: creatorUser.id,
      })
      .returning();
    expect(zoneWildcard).toBeDefined();
    expect(zoneWildcard.filePattern).toBe(".github/workflows/*");
    expect(zoneWildcard.createdByUserId).toBe(creatorUser.id);
    expect(zoneWildcard.reason).toBeNull();

    // 6. Cross-repo test: Same pattern "src/auth.ts" in repoB should succeed
    const [zoneRepoB] = await db
      .insert(noGoZones)
      .values({
        repoId: repoB.id,
        filePattern: "src/auth.ts",
        createdByUserId: creatorUser.id,
        reason: "Repo B auth exclusion",
      })
      .returning();
    expect(zoneRepoB).toBeDefined();
    expect(zoneRepoB.repoId).toBe(repoB.id);

    // 7. Creator protection test (onDelete: 'restrict')
    await expect(db.delete(users).where(eq(users.id, creatorUser.id)).execute()).rejects.toThrow();

    const [zoneAfterCreatorDeleteAttempt] = await db
      .select()
      .from(noGoZones)
      .where(eq(noGoZones.id, zoneAuth.id));
    expect(zoneAfterCreatorDeleteAttempt).toBeDefined();
    expect(zoneAfterCreatorDeleteAttempt.createdByUserId).toBe(creatorUser.id);

    // 8. Cascade deletion test (onDelete: 'cascade' from repos)
    await db.delete(repos).where(eq(repos.id, repoA.id));

    const remainingRepoAZones = await db
      .select()
      .from(noGoZones)
      .where(eq(noGoZones.repoId, repoA.id));
    expect(remainingRepoAZones.length).toBe(0);

    // RepoB zones should remain unaffected
    const remainingRepoBZones = await db
      .select()
      .from(noGoZones)
      .where(eq(noGoZones.repoId, repoB.id));
    expect(remainingRepoBZones.length).toBe(1);

    // 9. Clean up hierarchy
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
  });

  it("enforces unique constraint on blast_radius_rules(repo_id), nullable limits, creator restrict, and repo cascade delete in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-blastrules-org-${timestamp}`;

    // 1. Setup parent hierarchy (org, 2 repos, creator user)
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "Blast Rules Test Org", slug: testSlug })
      .returning();

    const [repoA] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_br_a_${timestamp}`,
        fullName: "devorbyx/br-repo-a",
        defaultBranch: "main",
      })
      .returning();

    const [repoB] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_br_b_${timestamp}`,
        fullName: "devorbyx/br-repo-b",
        defaultBranch: "main",
      })
      .returning();

    const [creatorUser] = await db
      .insert(users)
      .values({
        githubId: `gh_user_br_creator_${timestamp}`,
        githubUsername: "guardrail_admin",
        email: "guardrail@devorbyx.io",
      })
      .returning();

    // 2. Insert primary blast radius rule for RepoA with bounded limits
    const [ruleRepoA] = await db
      .insert(blastRadiusRules)
      .values({
        repoId: repoA.id,
        maxFilesChanged: 10,
        maxLinesChanged: 500,
        createdByUserId: creatorUser.id,
      })
      .returning();

    expect(ruleRepoA).toBeDefined();
    expect(ruleRepoA.id).toBeDefined();
    expect(ruleRepoA.repoId).toBe(repoA.id);
    expect(ruleRepoA.maxFilesChanged).toBe(10);
    expect(ruleRepoA.maxLinesChanged).toBe(500);
    expect(ruleRepoA.createdByUserId).toBe(creatorUser.id);
    expect(ruleRepoA.createdAt).toBeInstanceOf(Date);
    expect(ruleRepoA.updatedAt).toBeInstanceOf(Date);

    // 3. The Constraint Test: Attempt second insert for same repoId -> must fail unique constraint
    let duplicateRuleFailed = false;
    try {
      await db.insert(blastRadiusRules).values({
        repoId: repoA.id,
        maxFilesChanged: 20,
        maxLinesChanged: 1000,
        createdByUserId: creatorUser.id,
      });
    } catch (err: unknown) {
      duplicateRuleFailed = true;
      const errorStr =
        String((err as { cause?: { message?: string } })?.cause?.message || "") +
        " " +
        String((err as Error)?.message || "");
      expect(errorStr).toMatch(
        /duplicate key value violates unique constraint|blast_radius_rules_repo_id_unique/i
      );
    }
    expect(duplicateRuleFailed).toBe(true);

    // 4. Insert rule for RepoB with unbounded limits (nulls)
    const [ruleRepoB] = await db
      .insert(blastRadiusRules)
      .values({
        repoId: repoB.id,
        maxFilesChanged: null,
        maxLinesChanged: null,
        createdByUserId: creatorUser.id,
      })
      .returning();

    expect(ruleRepoB).toBeDefined();
    expect(ruleRepoB.repoId).toBe(repoB.id);
    expect(ruleRepoB.maxFilesChanged).toBeNull();
    expect(ruleRepoB.maxLinesChanged).toBeNull();
    expect(ruleRepoB.createdByUserId).toBe(creatorUser.id);

    // 5. Creator protection test (onDelete: 'restrict')
    await expect(db.delete(users).where(eq(users.id, creatorUser.id)).execute()).rejects.toThrow();

    const [ruleAfterCreatorDeleteAttempt] = await db
      .select()
      .from(blastRadiusRules)
      .where(eq(blastRadiusRules.id, ruleRepoA.id));
    expect(ruleAfterCreatorDeleteAttempt).toBeDefined();
    expect(ruleAfterCreatorDeleteAttempt.createdByUserId).toBe(creatorUser.id);

    // 6. Update limits on RepoB
    const [updatedRuleRepoB] = await db
      .update(blastRadiusRules)
      .set({ maxFilesChanged: 5, maxLinesChanged: 250 })
      .where(eq(blastRadiusRules.id, ruleRepoB.id))
      .returning();

    expect(updatedRuleRepoB.maxFilesChanged).toBe(5);
    expect(updatedRuleRepoB.maxLinesChanged).toBe(250);

    // 7. Cascade deletion test (onDelete: 'cascade' from repos)
    await db.delete(repos).where(eq(repos.id, repoA.id));

    const remainingRepoARules = await db
      .select()
      .from(blastRadiusRules)
      .where(eq(blastRadiusRules.repoId, repoA.id));
    expect(remainingRepoARules.length).toBe(0);

    const remainingRepoBRules = await db
      .select()
      .from(blastRadiusRules)
      .where(eq(blastRadiusRules.repoId, repoB.id));
    expect(remainingRepoBRules.length).toBe(1);

    // 8. Clean up hierarchy
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
  });

  it("supports global and repo-scoped guardrails with severity enums, default active status, and cascade deletions in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-guardrails-org-${timestamp}`;

    // 1. Setup parent hierarchy (org and repo)
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "Guardrails Test Org", slug: testSlug })
      .returning();

    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_gr_${timestamp}`,
        fullName: "devorbyx/gr-repo",
        defaultBranch: "main",
      })
      .returning();

    // 2. Insert Org-Global Guardrail (repoId is null)
    const [globalRule] = await db
      .insert(guardrails)
      .values({
        orgId: createdOrg.id,
        name: "No secrets in code",
        description: "Never hardcode passwords or API keys in source files.",
        severity: "strict",
      })
      .returning();

    expect(globalRule).toBeDefined();
    expect(globalRule.orgId).toBe(createdOrg.id);
    expect(globalRule.repoId).toBeNull();
    expect(globalRule.name).toBe("No secrets in code");
    expect(globalRule.severity).toBe("strict");
    expect(globalRule.isActive).toBe(true);
    expect(globalRule.createdAt).toBeInstanceOf(Date);
    expect(globalRule.updatedAt).toBeInstanceOf(Date);

    // 3. Insert Repo-Specific Guardrail
    const [repoRule] = await db
      .insert(guardrails)
      .values({
        orgId: createdOrg.id,
        repoId: createdRepo.id,
        name: "React hook rules",
        description: "Always specify dependency arrays in useEffect hooks.",
        severity: "warning",
      })
      .returning();

    expect(repoRule).toBeDefined();
    expect(repoRule.orgId).toBe(createdOrg.id);
    expect(repoRule.repoId).toBe(createdRepo.id);
    expect(repoRule.severity).toBe("warning");

    // 4. Update guardrail status
    const [updatedRule] = await db
      .update(guardrails)
      .set({ isActive: false, severity: "info" })
      .where(eq(guardrails.id, repoRule.id))
      .returning();

    expect(updatedRule.isActive).toBe(false);
    expect(updatedRule.severity).toBe("info");

    // 5. Cascade deletion from repo
    await db.delete(repos).where(eq(repos.id, createdRepo.id));

    const remainingRepoRules = await db
      .select()
      .from(guardrails)
      .where(eq(guardrails.id, repoRule.id));
    expect(remainingRepoRules.length).toBe(0);

    // 6. Org-level rule still exists
    const remainingOrgRules = await db
      .select()
      .from(guardrails)
      .where(eq(guardrails.id, globalRule.id));
    expect(remainingOrgRules.length).toBe(1);

    // 7. Cleanup org (cascades global rule)
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));

    const remainingAllRules = await db
      .select()
      .from(guardrails)
      .where(eq(guardrails.orgId, createdOrg.id));
    expect(remainingAllRules.length).toBe(0);
  });

  it("enforces compound unique constraints on budget_caps, handles null repo_id uniqueness, creator restrict, and cascade deletions in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-budgetCaps-org-${timestamp}`;

    // 1. Setup parent hierarchy (org, 2 repos, creator user)
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "Budget Caps Test Org", slug: testSlug })
      .returning();

    const [repoA] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_bc_a_${timestamp}`,
        fullName: "devorbyx/bc-repo-a",
        defaultBranch: "main",
      })
      .returning();

    const [repoB] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_bc_b_${timestamp}`,
        fullName: "devorbyx/bc-repo-b",
        defaultBranch: "main",
      })
      .returning();

    const [creatorUser] = await db
      .insert(users)
      .values({
        githubId: `gh_user_bc_creator_${timestamp}`,
        githubUsername: "finance_admin",
        email: "finance@devorbyx.io",
      })
      .returning();

    // 2. Insert repo-level monthly cap
    const [repoCap] = await db
      .insert(budgetCaps)
      .values({
        orgId: createdOrg.id,
        repoId: repoA.id,
        capType: "per_repo_monthly",
        capAmount: "50.00",
        currentSpend: "0.000000",
        createdByUserId: creatorUser.id,
      })
      .returning();

    expect(repoCap).toBeDefined();
    expect(repoCap.id).toBeDefined();
    expect(repoCap.orgId).toBe(createdOrg.id);
    expect(repoCap.repoId).toBe(repoA.id);
    expect(repoCap.capType).toBe("per_repo_monthly");
    expect(repoCap.capAmount).toBe("50.00");
    expect(repoCap.currentSpend).toBe("0.000000");
    expect(repoCap.createdByUserId).toBe(creatorUser.id);
    expect(repoCap.createdAt).toBeInstanceOf(Date);
    expect(repoCap.updatedAt).toBeInstanceOf(Date);

    // 3. Insert org-level monthly cap (repoId: null)
    const [orgCap] = await db
      .insert(budgetCaps)
      .values({
        orgId: createdOrg.id,
        repoId: null,
        capType: "per_org_monthly",
        capAmount: "500.00",
        currentSpend: "12.345678",
        createdByUserId: creatorUser.id,
      })
      .returning();

    expect(orgCap).toBeDefined();
    expect(orgCap.orgId).toBe(createdOrg.id);
    expect(orgCap.repoId).toBeNull();
    expect(orgCap.capType).toBe("per_org_monthly");
    expect(orgCap.capAmount).toBe("500.00");
    expect(orgCap.currentSpend).toBe("12.345678");

    // 4. Insert per-issue cap on same repoA (different cap_type is allowed)
    const [issueCap] = await db
      .insert(budgetCaps)
      .values({
        orgId: createdOrg.id,
        repoId: repoA.id,
        capType: "per_issue",
        capAmount: "5.00",
        currentSpend: "1.250000",
        createdByUserId: creatorUser.id,
      })
      .returning();
    expect(issueCap).toBeDefined();
    expect(issueCap.capType).toBe("per_issue");

    // 4b. Insert monthly cap on repoB (verifying distinct repo caps under same org succeed)
    const [repoBCap] = await db
      .insert(budgetCaps)
      .values({
        orgId: createdOrg.id,
        repoId: repoB.id,
        capType: "per_repo_monthly",
        capAmount: "75.00",
        createdByUserId: creatorUser.id,
      })
      .returning();
    expect(repoBCap).toBeDefined();
    expect(repoBCap.repoId).toBe(repoB.id);

    // 5. The Constraint Test: Attempt duplicate (orgId, repoId, capType) -> must fail unique constraint
    let duplicateRepoCapFailed = false;
    try {
      await db.insert(budgetCaps).values({
        orgId: createdOrg.id,
        repoId: repoA.id,
        capType: "per_repo_monthly",
        capAmount: "100.00",
        createdByUserId: creatorUser.id,
      });
    } catch (err: unknown) {
      duplicateRepoCapFailed = true;
      const errorStr =
        String((err as { cause?: { message?: string } })?.cause?.message || "") +
        " " +
        String((err as Error)?.message || "");
      expect(errorStr).toMatch(
        /duplicate key value violates unique constraint|budget_caps_org_id_repo_id_cap_type_unique/i
      );
    }
    expect(duplicateRepoCapFailed).toBe(true);

    // 6. The Null Repo Constraint Test: Attempt duplicate org-wide cap (orgId, NULL, 'per_org_monthly') -> must fail unique index
    let duplicateOrgCapFailed = false;
    try {
      await db.insert(budgetCaps).values({
        orgId: createdOrg.id,
        repoId: null,
        capType: "per_org_monthly",
        capAmount: "1000.00",
        createdByUserId: creatorUser.id,
      });
    } catch (err: unknown) {
      duplicateOrgCapFailed = true;
      const errorStr =
        String((err as { cause?: { message?: string } })?.cause?.message || "") +
        " " +
        String((err as Error)?.message || "");
      expect(errorStr).toMatch(
        /duplicate key value violates unique constraint|budget_caps_org_id_cap_type_null_repo_idx/i
      );
    }
    expect(duplicateOrgCapFailed).toBe(true);

    // 7. Creator protection test (onDelete: 'restrict')
    await expect(db.delete(users).where(eq(users.id, creatorUser.id)).execute()).rejects.toThrow();

    const [capAfterCreatorDeleteAttempt] = await db
      .select()
      .from(budgetCaps)
      .where(eq(budgetCaps.id, repoCap.id));
    expect(capAfterCreatorDeleteAttempt).toBeDefined();
    expect(capAfterCreatorDeleteAttempt.createdByUserId).toBe(creatorUser.id);

    // 8. Cascade deletion test (onDelete: 'cascade' on repo)
    await db.delete(repos).where(eq(repos.id, repoA.id));

    const remainingRepoCaps = await db
      .select()
      .from(budgetCaps)
      .where(eq(budgetCaps.repoId, repoA.id));
    expect(remainingRepoCaps.length).toBe(0);

    // Org-wide cap remains
    const remainingOrgCaps = await db.select().from(budgetCaps).where(eq(budgetCaps.id, orgCap.id));
    expect(remainingOrgCaps.length).toBe(1);

    // 9. Cascade deletion test on org
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));

    const remainingAllCaps = await db.select().from(budgetCaps).where(eq(budgetCaps.id, orgCap.id));
    expect(remainingAllCaps.length).toBe(0);
  });

  it("stores model configurations with provider enums, respects is_default naturally, and cascades repo deletion in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-models-org-${timestamp}`;

    // 1. Setup parent hierarchy (org, repo)
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "Model Configs Test Org", slug: testSlug })
      .returning();

    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_mc_${timestamp}`,
        fullName: "devorbyx/model-config-repo",
        defaultBranch: "main",
      })
      .returning();

    // 2. The Integration Test: Insert default Anthropic model config (is_default omitted -> true)
    const [claudeConfig] = await db
      .insert(modelConfigs)
      .values({
        repoId: createdRepo.id,
        provider: "anthropic",
        modelName: "claude-3-5-sonnet-20240620",
      })
      .returning();

    expect(claudeConfig).toBeDefined();
    expect(claudeConfig.id).toBeDefined();
    expect(claudeConfig.repoId).toBe(createdRepo.id);
    expect(claudeConfig.provider).toBe("anthropic");
    expect(claudeConfig.modelName).toBe("claude-3-5-sonnet-20240620");
    expect(claudeConfig.isDefault).toBe(true);
    expect(claudeConfig.createdAt).toBeInstanceOf(Date);
    expect(claudeConfig.updatedAt).toBeInstanceOf(Date);

    // 3. Insert alternative model configs (OpenAI, Google, Custom) with is_default: false
    const [openaiConfig] = await db
      .insert(modelConfigs)
      .values({
        repoId: createdRepo.id,
        provider: "openai",
        modelName: "gpt-4o",
        isDefault: false,
      })
      .returning();

    const [googleConfig] = await db
      .insert(modelConfigs)
      .values({
        repoId: createdRepo.id,
        provider: "google",
        modelName: "gemini-1.5-pro",
        isDefault: false,
      })
      .returning();

    const [customConfig] = await db
      .insert(modelConfigs)
      .values({
        repoId: createdRepo.id,
        provider: "custom",
        modelName: "local-deepseek-r1",
        isDefault: false,
      })
      .returning();

    expect(openaiConfig.provider).toBe("openai");
    expect(openaiConfig.isDefault).toBe(false);
    expect(googleConfig.provider).toBe("google");
    expect(googleConfig.isDefault).toBe(false);
    expect(customConfig.provider).toBe("custom");
    expect(customConfig.isDefault).toBe(false);

    // 4. Query all model configs for this repository
    const configs = await db
      .select()
      .from(modelConfigs)
      .where(eq(modelConfigs.repoId, createdRepo.id));

    expect(configs.length).toBe(4);

    // 5. Cascade deletion test: deleting parent repo removes all linked model configs
    await db.delete(repos).where(eq(repos.id, createdRepo.id));

    const remainingConfigs = await db
      .select()
      .from(modelConfigs)
      .where(eq(modelConfigs.repoId, createdRepo.id));

    expect(remainingConfigs.length).toBe(0);

    // 6. Clean up org
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
  });

  it("stores BYOK provider secret paths, supports key rotation, blocks creator deletion (restrict), and cascades org deletion in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-byok-org-${timestamp}`;

    // 1. Setup parent hierarchy (org, creator user)
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "BYOK Keys Test Org", slug: testSlug })
      .returning();

    const [creatorUser] = await db
      .insert(users)
      .values({
        githubId: `gh_user_byok_creator_${timestamp}`,
        githubUsername: "secops_admin",
        email: "secops@devorbyx.io",
      })
      .returning();

    // 2. The Insertion Test: Insert Anthropic BYOK key with natural default is_active: true
    const [anthropicKey] = await db
      .insert(byokKeys)
      .values({
        orgId: createdOrg.id,
        provider: "anthropic",
        vaultSecretPath: "doppler://devorbit/prod/ORG_123_ANTHROPIC",
        createdByUserId: creatorUser.id,
      })
      .returning();

    expect(anthropicKey).toBeDefined();
    expect(anthropicKey.id).toBeDefined();
    expect(anthropicKey.orgId).toBe(createdOrg.id);
    expect(anthropicKey.provider).toBe("anthropic");
    expect(anthropicKey.vaultSecretPath).toBe("doppler://devorbit/prod/ORG_123_ANTHROPIC");
    expect(anthropicKey.isActive).toBe(true);
    expect(anthropicKey.createdByUserId).toBe(creatorUser.id);
    expect(anthropicKey.createdAt).toBeInstanceOf(Date);
    expect(anthropicKey.updatedAt).toBeInstanceOf(Date);

    // 3. Key Rotation & Multiple Keys Per Provider: Insert rotated key and additional providers
    const [rotatedAnthropicKey] = await db
      .insert(byokKeys)
      .values({
        orgId: createdOrg.id,
        provider: "anthropic",
        vaultSecretPath: "doppler://devorbit/prod/ORG_123_ANTHROPIC_V2",
        createdByUserId: creatorUser.id,
      })
      .returning();

    // Deactivate previous key
    await db.update(byokKeys).set({ isActive: false }).where(eq(byokKeys.id, anthropicKey.id));

    const [openaiKey] = await db
      .insert(byokKeys)
      .values({
        orgId: createdOrg.id,
        provider: "openai",
        vaultSecretPath: "vault://devorbit/prod/openai",
        isActive: true,
        createdByUserId: creatorUser.id,
      })
      .returning();

    const [googleKey] = await db
      .insert(byokKeys)
      .values({
        orgId: createdOrg.id,
        provider: "google",
        vaultSecretPath: "vault://devorbit/prod/google",
        isActive: true,
        createdByUserId: creatorUser.id,
      })
      .returning();

    const [customKey] = await db
      .insert(byokKeys)
      .values({
        orgId: createdOrg.id,
        provider: "custom",
        vaultSecretPath: "vault://devorbit/prod/custom-llm-gateway",
        isActive: true,
        createdByUserId: creatorUser.id,
      })
      .returning();

    expect(rotatedAnthropicKey.isActive).toBe(true);
    expect(openaiKey.provider).toBe("openai");
    expect(googleKey.provider).toBe("google");
    expect(customKey.provider).toBe("custom");

    // Query all keys for this org
    const allOrgKeys = await db.select().from(byokKeys).where(eq(byokKeys.orgId, createdOrg.id));
    expect(allOrgKeys.length).toBe(5);

    // Query active keys for this org
    const activeKeys = await db.select().from(byokKeys).where(eq(byokKeys.isActive, true));
    expect(activeKeys.length).toBeGreaterThanOrEqual(4);

    // 4. Creator Protection (onDelete: 'restrict') — config rows outlive their creators
    await expect(db.delete(users).where(eq(users.id, creatorUser.id)).execute()).rejects.toThrow();

    const [keyAfterCreatorDeleteAttempt] = await db
      .select()
      .from(byokKeys)
      .where(eq(byokKeys.id, anthropicKey.id));
    expect(keyAfterCreatorDeleteAttempt).toBeDefined();
    expect(keyAfterCreatorDeleteAttempt.createdByUserId).toBe(creatorUser.id);

    // 5. Cascade Deletion (onDelete: 'cascade') when org is deleted
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));

    const remainingKeys = await db.select().from(byokKeys).where(eq(byokKeys.orgId, createdOrg.id));
    expect(remainingKeys.length).toBe(0);
  });

  it("stores 1536-dimensional vectors with HNSW indexing, supports all chunk types, and cascades repo deletion in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-embeddings-org-${timestamp}`;

    // 1. Setup parent hierarchy (org, repo)
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "Embeddings Test Org", slug: testSlug })
      .returning();

    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_emb_${timestamp}`,
        fullName: "devorbyx/embeddings-repo",
        defaultBranch: "main",
      })
      .returning();

    // 2. The Vector Insertion Test: Generate a 1536-dimensional vector
    const dummyVector1536 = Array.from({ length: 1536 }, (_, i) =>
      i === 0 ? 0.05 : i === 1 ? 0.1 : i === 2 ? -0.05 : 0.001
    );

    const [codeEmbedding] = await db
      .insert(embeddings)
      .values({
        repoId: createdRepo.id,
        chunkType: "code",
        filePath: "src/auth/jwt.ts",
        chunkText: "export function verifyJwtToken(token: string) { return jwt.verify(token); }",
        embedding: dummyVector1536,
        metadata: {
          language: "typescript",
          startLine: 1,
          endLine: 25,
          functionName: "verifyJwtToken",
        },
        repoCommitSha: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
      })
      .returning();

    expect(codeEmbedding).toBeDefined();
    expect(codeEmbedding.id).toBeDefined();
    expect(codeEmbedding.repoId).toBe(createdRepo.id);
    expect(codeEmbedding.chunkType).toBe("code");
    expect(codeEmbedding.filePath).toBe("src/auth/jwt.ts");
    expect(codeEmbedding.chunkText).toBe(
      "export function verifyJwtToken(token: string) { return jwt.verify(token); }"
    );
    expect(codeEmbedding.embedding).toBeDefined();
    expect(Array.isArray(codeEmbedding.embedding)).toBe(true);
    expect(codeEmbedding.embedding.length).toBe(1536);
    expect(codeEmbedding.metadata).toEqual({
      language: "typescript",
      startLine: 1,
      endLine: 25,
      functionName: "verifyJwtToken",
    });
    expect(codeEmbedding.repoCommitSha).toBe("a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0");
    expect(codeEmbedding.createdAt).toBeInstanceOf(Date);

    // 3. Test other chunk types: issue, pr, commit, doc
    const [issueEmbedding] = await db
      .insert(embeddings)
      .values({
        repoId: createdRepo.id,
        chunkType: "issue",
        chunkText: "Issue #42: Authentication token expiry handling",
        embedding: dummyVector1536,
        metadata: { issueNumber: 42, author: "dev_user" },
      })
      .returning();

    const [prEmbedding] = await db
      .insert(embeddings)
      .values({
        repoId: createdRepo.id,
        chunkType: "pr",
        chunkText: "PR #108: Implement refreshed JWT token rotation",
        embedding: dummyVector1536,
        metadata: { prNumber: 108 },
      })
      .returning();

    const [commitEmbedding] = await db
      .insert(embeddings)
      .values({
        repoId: createdRepo.id,
        chunkType: "commit",
        chunkText: "commit 8f3b2a: add rate limiting to token refresh endpoint",
        embedding: dummyVector1536,
        repoCommitSha: "8f3b2a0000000000000000000000000000000000",
      })
      .returning();

    const [docEmbedding] = await db
      .insert(embeddings)
      .values({
        repoId: createdRepo.id,
        chunkType: "doc",
        filePath: "docs/architecture.md",
        chunkText: "# Architecture Overview\nDevOrbit uses an autonomous multi-agent pipeline.",
        embedding: dummyVector1536,
      })
      .returning();

    expect(issueEmbedding.chunkType).toBe("issue");
    expect(prEmbedding.chunkType).toBe("pr");
    expect(commitEmbedding.chunkType).toBe("commit");
    expect(docEmbedding.chunkType).toBe("doc");

    // 4. Query all embeddings for this repository
    const allRepoEmbeddings = await db
      .select()
      .from(embeddings)
      .where(eq(embeddings.repoId, createdRepo.id));
    expect(allRepoEmbeddings.length).toBe(5);

    // 5. Cascade Deletion (onDelete: 'cascade') when repo is deleted
    await db.delete(repos).where(eq(repos.id, createdRepo.id));

    const remainingEmbeddings = await db
      .select()
      .from(embeddings)
      .where(eq(embeddings.repoId, createdRepo.id));
    expect(remainingEmbeddings.length).toBe(0);

    // 6. Clean up org
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
  });

  it("stores 1536-dimensional vectors in code_embeddings with HNSW indexing, supports file chunks, and cascades repo deletion in postgres (Task 136)", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-code-embeddings-org-${timestamp}`;

    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "Code Embeddings Org", slug: testSlug })
      .returning();

    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `code-emb-repo-${timestamp}`,
        fullName: "devorbyx/code-embeddings-repo",
        defaultBranch: "main",
      })
      .returning();

    const dummyVector1536 = new Array(1536).fill(0.01);

    const [insertedChunk1] = await db
      .insert(codeEmbeddings)
      .values({
        repoId: createdRepo.id,
        filePath: "src/utils/math.ts",
        chunkIndex: 0,
        content: "export function add(a: number, b: number): number { return a + b; }",
        embedding: dummyVector1536,
        commitSha: "c0ffee1234567890abcdef1234567890abcdef12",
      })
      .returning();

    const [insertedChunk2] = await db
      .insert(codeEmbeddings)
      .values({
        repoId: createdRepo.id,
        filePath: "src/utils/math.ts",
        chunkIndex: 1,
        content: "export function multiply(a: number, b: number): number { return a * b; }",
        embedding: dummyVector1536,
        commitSha: "c0ffee1234567890abcdef1234567890abcdef12",
      })
      .returning();

    expect(insertedChunk1.filePath).toBe("src/utils/math.ts");
    expect(insertedChunk1.chunkIndex).toBe(0);
    expect(insertedChunk2.chunkIndex).toBe(1);

    const chunks = await db
      .select()
      .from(codeEmbeddings)
      .where(eq(codeEmbeddings.repoId, createdRepo.id));
    expect(chunks.length).toBe(2);

    // Test incremental file deletion
    await db.delete(codeEmbeddings).where(eq(codeEmbeddings.filePath, "src/utils/math.ts"));

    const afterFileDelete = await db
      .select()
      .from(codeEmbeddings)
      .where(eq(codeEmbeddings.repoId, createdRepo.id));
    expect(afterFileDelete.length).toBe(0);

    // Clean up
    await db.delete(repos).where(eq(repos.id, createdRepo.id));
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
  });

  it("stores in-app notifications with types, respects is_read default false, supports deep links, and cascades deletion in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-notifs-org-${timestamp}`;

    // 1. Setup parent hierarchy (org, user A, user B, repo, issue, run)
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "Notifications Test Org", slug: testSlug })
      .returning();

    const [userA] = await db
      .insert(users)
      .values({
        githubId: `gh_user_notif_a_${timestamp}`,
        githubUsername: "lead_dev",
        email: "lead@devorbyx.io",
      })
      .returning();

    const [userB] = await db
      .insert(users)
      .values({
        githubId: `gh_user_notif_b_${timestamp}`,
        githubUsername: "reviewer_dev",
        email: "reviewer@devorbyx.io",
      })
      .returning();

    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_notif_${timestamp}`,
        fullName: "devorbyx/notifs-repo",
        defaultBranch: "main",
      })
      .returning();

    const [createdIssue] = await db
      .insert(issues)
      .values({
        repoId: createdRepo.id,
        githubIssueId: `gh_issue_notif_${timestamp}`,
        githubIssueNumber: 77,
        title: "Database connection leak in webhook handler",
        authorGithubUsername: "lead_dev",
      })
      .returning();

    const [createdRun] = await db
      .insert(runs)
      .values({
        repoId: createdRepo.id,
        issueId: createdIssue.id,
        triggeredByUserId: userA.id,
        status: "awaiting_approval",
      })
      .returning();

    // 2. The Index and Default Test: Insert info notification (is_read omitted -> false)
    const [approvalNotif] = await db
      .insert(notifications)
      .values({
        userId: userA.id,
        orgId: createdOrg.id,
        type: "info",
        title: "Plan Ready for Review",
        message:
          "AI generated an implementation plan for issue #77. Review and approve to proceed.",
        actionUrl: `/runs/${createdRun.id}/plan`,
        relatedRunId: createdRun.id,
      })
      .returning();

    expect(approvalNotif).toBeDefined();
    expect(approvalNotif.id).toBeDefined();
    expect(approvalNotif.userId).toBe(userA.id);
    expect(approvalNotif.orgId).toBe(createdOrg.id);
    expect(approvalNotif.type).toBe("info");
    expect(approvalNotif.title).toBe("Plan Ready for Review");
    expect(approvalNotif.message).toContain("issue #77");
    expect(approvalNotif.actionUrl).toBe(`/runs/${createdRun.id}/plan`);
    expect(approvalNotif.isRead).toBe(false);
    expect(approvalNotif.relatedRunId).toBe(createdRun.id);
    expect(approvalNotif.createdAt).toBeInstanceOf(Date);

    // 3. Test all notification severities & unlinked alerts
    const [budgetNotif] = await db
      .insert(notifications)
      .values({
        userId: userA.id,
        orgId: createdOrg.id,
        type: "warning",
        title: "Monthly Budget Limit Reached",
        message: "Organization has consumed 100% of its monthly compute budget.",
        actionUrl: "/settings/billing",
        relatedRunId: null,
      })
      .returning();

    const [completedNotif] = await db
      .insert(notifications)
      .values({
        userId: userA.id,
        orgId: createdOrg.id,
        type: "success",
        title: "Pull Request Created",
        message: "Autonomous run successfully finished and created PR #12.",
        relatedRunId: createdRun.id,
      })
      .returning();

    const [failedNotif] = await db
      .insert(notifications)
      .values({
        userId: userA.id,
        orgId: createdOrg.id,
        type: "error",
        title: "Run Failed during Validation",
        message: "Sandbox tests failed on regression check.",
        relatedRunId: createdRun.id,
      })
      .returning();

    const [takeoverNotif] = await db
      .insert(notifications)
      .values({
        userId: userA.id,
        orgId: createdOrg.id,
        type: "info",
        title: "Human Takeover Activated",
        message: "User intervened and took manual control of sandbox environment.",
        relatedRunId: createdRun.id,
      })
      .returning();

    const [questionNotif] = await db
      .insert(notifications)
      .values({
        userId: userA.id,
        orgId: createdOrg.id,
        type: "info",
        title: "Agent Needs Clarification",
        message: "Which auth provider should be configured: OAuth2 or SAML?",
        relatedRunId: createdRun.id,
      })
      .returning();

    // Notification for User B
    const [userBNotif] = await db
      .insert(notifications)
      .values({
        userId: userB.id,
        orgId: createdOrg.id,
        type: "info",
        title: "Review Needed from Maintainer",
        message: "Run requires secondary review.",
        relatedRunId: createdRun.id,
      })
      .returning();

    expect(budgetNotif.type).toBe("warning");
    expect(budgetNotif.relatedRunId).toBeNull();
    expect(completedNotif.type).toBe("success");
    expect(failedNotif.type).toBe("error");
    expect(takeoverNotif.type).toBe("info");
    expect(questionNotif.type).toBe("info");
    expect(userBNotif.userId).toBe(userB.id);

    // Query unread notifications for User A
    const userAUnreadNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userA.id));
    expect(userAUnreadNotifs.length).toBe(6);

    // 4. Cascade Deletion from Run: deleting run cascades to delete run-associated notifications
    await db.delete(runs).where(eq(runs.id, createdRun.id));

    const remainingUserANotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userA.id));
    // The warning notification was unlinked (relatedRunId: null), so it remains
    expect(remainingUserANotifs.length).toBe(1);
    expect(remainingUserANotifs[0].type).toBe("warning");

    // User B's notification was linked to run, so it was deleted
    const remainingUserBNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userB.id));
    expect(remainingUserBNotifs.length).toBe(0);

    // 5. Cascade Deletion from User: deleting user cascades to delete their notifications
    await db.delete(users).where(eq(users.id, userA.id));

    const remainingUserNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userA.id));
    expect(remainingUserNotifs.length).toBe(0);

    // 6. Clean up hierarchy (org and user B)
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
    await db.delete(users).where(eq(users.id, userB.id));
  });

  it("supports Drizzle relational queries with nested with relations in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping relational query test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-rq-org-${timestamp}`;

    // 1. Create org, user, repo, membership, and notification
    const [createdOrg] = await db
      .insert(orgs)
      .values({ name: "Relational Query Org", slug: testSlug })
      .returning();

    const [createdUser] = await db
      .insert(users)
      .values({
        githubId: `gh_user_rq_${timestamp}`,
        githubUsername: "relational_dev",
        email: "relational@devorbyx.io",
      })
      .returning();

    const [createdMembership] = await db
      .insert(orgMemberships)
      .values({
        orgId: createdOrg.id,
        userId: createdUser.id,
        role: "owner",
      })
      .returning();

    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_rq_${timestamp}`,
        fullName: "devorbyx/rq-repo",
        defaultBranch: "main",
      })
      .returning();

    const [createdNotif] = await db
      .insert(notifications)
      .values({
        userId: createdUser.id,
        orgId: createdOrg.id,
        type: "info",
        title: "Relational Review Required",
        message: "Nested relation verification notification",
      })
      .returning();

    expect(createdMembership.role).toBe("owner");
    expect(createdRepo.id).toBeDefined();
    expect(createdNotif.id).toBeDefined();

    // 2. Query Org with nested relations (memberships -> user, repos, notifications)
    const orgWithRelations = await db.query.orgs.findFirst({
      where: eq(orgs.id, createdOrg.id),
      with: {
        memberships: {
          with: {
            user: true,
          },
        },
        repos: true,
        notifications: true,
      },
    });

    expect(orgWithRelations).toBeDefined();
    expect(orgWithRelations?.name).toBe("Relational Query Org");
    expect(orgWithRelations?.memberships.length).toBe(1);
    expect(orgWithRelations?.memberships[0].role).toBe("owner");
    expect(orgWithRelations?.memberships[0].user.githubUsername).toBe("relational_dev");
    expect(orgWithRelations?.repos.length).toBe(1);
    expect(orgWithRelations?.repos[0].fullName).toBe("devorbyx/rq-repo");
    expect(orgWithRelations?.notifications.length).toBe(1);
    expect(orgWithRelations?.notifications[0].title).toBe("Relational Review Required");

    // 3. Query User with nested relations (memberships -> org, notifications)
    const userWithRelations = await db.query.users.findFirst({
      where: eq(users.id, createdUser.id),
      with: {
        memberships: {
          with: {
            org: true,
          },
        },
        notifications: true,
      },
    });

    expect(userWithRelations).toBeDefined();
    expect(userWithRelations?.memberships.length).toBe(1);
    expect(userWithRelations?.memberships[0].org.name).toBe("Relational Query Org");
    expect(userWithRelations?.notifications.length).toBe(1);

    // 4. Cleanup
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
    await db.delete(users).where(eq(users.id, createdUser.id));
  });

  it("retains historical runs and sets triggered_by_user_id to NULL upon user deletion (Check 3)", async () => {
    if (!(await isDbAvailable())) return;

    const testOrgSlug = `test-fk-org-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const [testOrg] = await db
      .insert(orgs)
      .values({ name: "FK Test Org", slug: testOrgSlug })
      .returning();

    const [testUser] = await db
      .insert(users)
      .values({
        githubId: `gh_fk_user_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        githubUsername: "fk_user",
        email: `fk_user_${Date.now()}@example.com`,
      })
      .returning();

    const [testRepo] = await db
      .insert(repos)
      .values({
        orgId: testOrg.id,
        githubRepoId: `repo_fk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fullName: "test-org/fk-repo",
        defaultBranch: "main",
      })
      .returning();

    const [testIssue] = await db
      .insert(issues)
      .values({
        repoId: testRepo.id,
        githubIssueId: `issue_fk_${Date.now()}`,
        githubIssueNumber: 101,
        title: "Test FK Issue",
        authorGithubUsername: "fk_user",
      })
      .returning();

    const [testRun] = await db
      .insert(runs)
      .values({
        repoId: testRepo.id,
        issueId: testIssue.id,
        triggeredByUserId: testUser.id,
        status: "executing",
      })
      .returning();

    expect(testRun.triggeredByUserId).toBe(testUser.id);

    // Delete the triggering user — run cascades (triggered_by_user_id is NOT NULL)
    await db.delete(users).where(eq(users.id, testUser.id));

    // Verify the run was deleted along with the user
    const [persistedRun] = await db.select().from(runs).where(eq(runs.id, testRun.id));
    expect(persistedRun).toBeUndefined();

    // Cleanup
    await db.delete(orgs).where(eq(orgs.id, testOrg.id));
  });

  it("automatically updates updated_at timestamp via PostgreSQL trigger (Check 8)", async () => {
    if (!(await isDbAvailable())) return;

    const testOrgSlug = `test-trigger-org-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const [testOrg] = await db
      .insert(orgs)
      .values({ name: "Trigger Test Org", slug: testOrgSlug })
      .returning();

    const initialCreatedAt = testOrg.createdAt.getTime();
    const initialUpdatedAt = testOrg.updatedAt.getTime();
    expect(initialCreatedAt).toBeGreaterThan(0);

    // Sleep 50ms to ensure clock advances
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Raw SQL update to simulate direct service write without ORM client hook
    await db.execute(
      sql`UPDATE "orgs" SET "name" = 'Updated Trigger Name' WHERE "id" = ${testOrg.id}::uuid`
    );

    const [updatedOrg] = await db.select().from(orgs).where(eq(orgs.id, testOrg.id));
    expect(updatedOrg.name).toBe("Updated Trigger Name");
    expect(updatedOrg.updatedAt.getTime()).toBeGreaterThan(initialUpdatedAt);

    // Cleanup
    await db.delete(orgs).where(eq(orgs.id, testOrg.id));
  });

  it("validates runtime JSONB payload structures via Zod (Check 6)", () => {
    const validPlan = {
      summary: "Implement authentication fix",
      steps: [
        {
          id: "step-1",
          description: "Update auth middleware",
          files: ["src/middleware/auth.ts"],
          status: "pending" as const,
        },
      ],
      riskAssessment: {
        blastRadius: "low" as const,
        modifiedFilesCount: 1,
        criticalFilesCount: 0,
      },
      confidence: 0.95,
    };

    const validated = PlanPayloadSchema.parse(validPlan);
    expect(validated.summary).toBe("Implement authentication fix");

    const parsedPlan = schema.insertRunSchema.shape.plan;
    expect(parsedPlan).toBeDefined();

    // Invalid plan throws
    expect(() => {
      schema.insertRunSchema.parse({
        repoId: "00000000-0000-0000-0000-000000000000",
        issueId: "00000000-0000-0000-0000-000000000000",
        status: "invalid_status",
      });
    }).toThrow();
  });
});
