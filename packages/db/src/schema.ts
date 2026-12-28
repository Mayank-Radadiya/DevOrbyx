import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  vector,
} from "drizzle-orm/pg-core";
import { relations, sql, type InferSelectModel, type InferInsertModel } from "drizzle-orm";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import type {
  EmbeddingMetadata,
  IssueTriageResult,
  ModelParametersPayload,
  PlanEditHistoryItem,
  PlanPayload,
  PreflightFinding,
  RagChunkPayload,
} from "@devorbyx/shared-types";
export type { IssueTriageResult };

/**
 * Organizations table — Top-level multi-tenancy hierarchy in DevOrbit.
 * Serves as the parent entity for repositories, team members, workflows, and billing.
 */
export const orgs = pgTable(
  "orgs",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    name: varchar("name", { length: 255 }).notNull(),
    slug: varchar("slug", { length: 255 }).notNull().unique(),
    githubInstallationId: varchar("github_installation_id", { length: 255 }),
    plan: varchar("plan", { length: 64 }).default("free"),
    stripeCustomerId: varchar("stripe_customer_id", { length: 255 }),
    stripeSubscriptionId: varchar("stripe_subscription_id", { length: 255 }),
    litellmKeyId: varchar("litellm_key_id", { length: 255 }),
    litellmKeyEncrypted: varchar("litellm_key_encrypted", { length: 1024 }),
    onboardingCompleted: boolean("onboarding_completed").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "date" }),
  },
  (t) => [
    index("orgs_deleted_at_idx")
      .on(t.deletedAt)
      .where(sql`deleted_at IS NOT NULL`),
    // Keep the installation reserved on soft deletion so the org can be restored safely.
    uniqueIndex("orgs_github_installation_id_unique")
      .on(t.githubInstallationId)
      .where(sql`github_installation_id IS NOT NULL`),
    // Task 159: billing identity must be unique per Stripe customer/subscription.
    // Nullable columns: Postgres treats NULLs as distinct, so multiple free-tier
    // orgs with NULL billing ids coexist while duplicates are rejected.
    uniqueIndex("orgs_stripe_customer_id_unique").on(t.stripeCustomerId),
    uniqueIndex("orgs_stripe_subscription_id_unique").on(t.stripeSubscriptionId),
  ]
);

export type Org = InferSelectModel<typeof orgs>;
export type NewOrg = InferInsertModel<typeof orgs>;

/**
 * Users table — Developer profiles, emails, and GitHub identity data across DevOrbit.
 */
export const users = pgTable(
  "users",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    githubId: varchar("github_id", { length: 255 }).notNull().unique(),
    githubUsername: varchar("github_username", { length: 255 }).notNull(),
    displayName: varchar("display_name", { length: 100 }),
    email: varchar("email", { length: 255 }),
    avatarUrl: varchar("avatar_url", { length: 1024 }),
    emailVerified: boolean("email_verified").default(false).notNull(),
    isSuperAdmin: boolean("is_super_admin").default(false).notNull(),
    tosAcceptedAt: timestamp("tos_accepted_at", { withTimezone: true, mode: "date" }),
    privacyAcceptedAt: timestamp("privacy_accepted_at", { withTimezone: true, mode: "date" }),
    legalDocumentVersion: varchar("legal_document_version", { length: 32 }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "date" }),
  },
  (t) => [
    index("users_deleted_at_idx")
      .on(t.deletedAt)
      .where(sql`deleted_at IS NOT NULL`),
  ]
);

export type User = InferSelectModel<typeof users>;
export type NewUser = InferInsertModel<typeof users>;

/**
 * Organization Role ENUM — Multi-tiered RBAC permission levels.
 */
export const orgRoleEnum = pgEnum("org_role", ["owner", "maintainer", "contributor", "viewer"]);

/**
 * Organization Memberships table — RBAC join table linking users to orgs.
 */
export const orgMemberships = pgTable(
  "org_memberships",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: orgRoleEnum("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("org_memberships_org_id_user_id_unique").on(t.orgId, t.userId),
    index("org_memberships_user_id_idx").on(t.userId),
  ]
);

export type OrgRole = (typeof orgRoleEnum.enumValues)[number];
export type OrgMembership = InferSelectModel<typeof orgMemberships>;
export type NewOrgMembership = InferInsertModel<typeof orgMemberships>;

/** SCIM reactivation records retained after a tenant membership is removed. */
export const scimDeactivatedMembers = pgTable(
  "scim_deactivated_members",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.userId] }),
    index("scim_deactivated_members_user_id_idx").on(t.userId),
  ]
);

/**
 * Organization Invites table — Pending email invitations with RBAC role and secure token.
 */
export const orgInvites = pgTable(
  "org_invites",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 255 }).notNull(),
    role: orgRoleEnum("role").notNull(),
    token: varchar("token", { length: 255 }).notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("org_invites_org_id_email_unique").on(t.orgId, t.email),
    index("org_invites_org_id_idx").on(t.orgId),
    uniqueIndex("org_invites_token_idx").on(t.token),
  ]
);

export type OrgInvite = InferSelectModel<typeof orgInvites>;
export type NewOrgInvite = InferInsertModel<typeof orgInvites>;

/**
 * Organization Usage table — Metering and quota tracking for repositories, PR reviews, and chat queries.
 */
export const orgUsage = pgTable(
  "org_usage",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .unique()
      .references(() => orgs.id, { onDelete: "cascade" }),
    activeRepos: integer("active_repos").default(0).notNull(),
    monthlyPrReviews: integer("monthly_pr_reviews").default(0).notNull(),
    monthlyChatQueries: integer("monthly_chat_queries").default(0).notNull(),
    billingCycleStart: timestamp("billing_cycle_start", {
      withTimezone: true,
      mode: "date",
    })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("org_usage_org_id_idx").on(t.orgId)]
);

export type OrgUsage = InferSelectModel<typeof orgUsage>;
export type NewOrgUsage = InferInsertModel<typeof orgUsage>;

/**
 * Repository Ingestion Status ENUM — Lifecycle state of repository codebase indexing for Project Brain.
 */
export const repoIngestionStatusEnum = pgEnum("repo_ingestion_status", [
  "pending",
  "indexing",
  "ready",
  "error",
]);

/**
 * Repositories table — Activated GitHub repositories, custom command configs, and ingestion state.
 */
export const repos = pgTable(
  "repos",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    githubRepoId: varchar("github_repo_id", { length: 255 }).notNull().unique(),
    fullName: varchar("full_name", { length: 255 }).notNull(),
    defaultBranch: varchar("default_branch", { length: 255 }).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    isPrivate: boolean("is_private").default(false).notNull(),
    // Tasks 166/169: public discovery opts in via isPrivate=false; sponsors cover compute.
    isSponsored: boolean("is_sponsored").default(false).notNull(),
    sponsorOrgId: uuid("sponsor_org_id").references(() => orgs.id, { onDelete: "set null" }),
    aiIssueTriageEnabled: boolean("ai_issue_triage_enabled").default(true).notNull(),
    aiPrReviewEnabled: boolean("ai_pr_review_enabled").default(true).notNull(),
    ingestionStatus: repoIngestionStatusEnum("ingestion_status").default("pending").notNull(),
    ingestionError: text("ingestion_error"),
    testCommand: text("test_command"),
    lintCommand: text("lint_command"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("repos_org_id_idx").on(t.orgId), index("repos_sponsored_idx").on(t.isSponsored)]
);

export type RepoIngestionStatus = (typeof repoIngestionStatusEnum.enumValues)[number];
export type Repo = InferSelectModel<typeof repos>;
export type NewRepo = InferInsertModel<typeof repos>;

/**
 * Issue State ENUM — GitHub open/closed lifecycle status.
 */
export const issueStateEnum = pgEnum("issue_state", ["open", "closed"]);

/**
 * Issues table — Synced GitHub issues, triage metadata, and dispatch records.
 */

/**
 * Shape of the ai_triage jsonb column as persisted by the Task 64 triage
 * pipeline (apps/api/app/schemas/issue_triage.py IssueTriageResult.model_dump()).
 * Defined in @devorbyx/shared-types.
 */

export const issues = pgTable(
  "issues",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    githubIssueId: varchar("github_issue_id", { length: 255 }).notNull(),
    githubIssueNumber: integer("github_issue_number").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    state: issueStateEnum("state").default("open").notNull(),
    authorGithubUsername: varchar("author_github_username", { length: 255 }).notNull(),
    assigneeGithubUsername: varchar("assignee_github_username", { length: 255 }),
    assigneeUserId: uuid("assignee_user_id").references(() => users.id, { onDelete: "set null" }),
    closedAt: timestamp("closed_at", { withTimezone: true, mode: "date" }),
    labels: jsonb("labels")
      .$type<string[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    aiTriage: jsonb("ai_triage").$type<IssueTriageResult>(),
    // Tasks 163-164: AI-solvability score {score enum, reasoning, content_hash, scored_at}. NULL = unscored.
    aiSolvability: jsonb("ai_solvability").$type<{
      score: "high" | "medium" | "low";
      reasoning: string;
      content_hash: string;
      scored_at: string;
    }>(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("issues_repo_id_github_issue_number_unique").on(t.repoId, t.githubIssueNumber),
    index("issues_assignee_user_id_idx").on(t.assigneeUserId),
    index("issues_assignee_github_username_idx").on(t.assigneeGithubUsername),
  ]
);

export type IssueState = (typeof issueStateEnum.enumValues)[number];
export type Issue = InferSelectModel<typeof issues>;
export type NewIssue = InferInsertModel<typeof issues>;

/**
 * PR Reviews table — Persisted AI pull-request review verdicts and summaries (audit trail + UI display).
 */
export const prReviews = pgTable(
  "pr_reviews",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    prNumber: integer("pr_number").notNull(),
    headSha: varchar("head_sha", { length: 40 }).notNull(),
    approvalStatus: varchar("approval_status", { length: 16 }).default("COMMENT").notNull(),
    summary: text("summary").notNull(),
    inlineCommentsCount: integer("inline_comments_count").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("pr_reviews_repo_id_pr_number_head_sha_unique").on(t.repoId, t.prNumber, t.headSha),
    index("pr_reviews_org_id_idx").on(t.orgId),
    index("pr_reviews_repo_id_created_at_idx").on(t.repoId, t.createdAt),
  ]
);

export type PRReview = InferSelectModel<typeof prReviews>;
export type NewPRReview = InferInsertModel<typeof prReviews>;

/**
 * Pull Requests table — Persisted GitHub pull requests across DevOrbit-connected repositories.
 * Tracks author attribution, merge lifecycle, linked issue, and AI run association (Task 191).
 */
export const pullRequests = pgTable(
  "pull_requests",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    prNumber: integer("pr_number").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    state: varchar("state", { length: 32 }).default("open").notNull(),
    merged: boolean("merged").default(false).notNull(),
    mergedAt: timestamp("merged_at", { withTimezone: true, mode: "date" }),
    closedAt: timestamp("closed_at", { withTimezone: true, mode: "date" }),
    authorGithubUsername: varchar("author_github_username", { length: 255 }).notNull(),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    issueId: uuid("issue_id").references(() => issues.id, { onDelete: "set null" }),
    runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
    isAiAssisted: boolean("is_ai_assisted").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("pull_requests_repo_id_pr_number_unique").on(t.repoId, t.prNumber),
    index("pull_requests_repo_id_idx").on(t.repoId),
    index("pull_requests_author_user_id_idx").on(t.authorUserId),
    index("pull_requests_author_github_username_idx").on(t.authorGithubUsername),
    index("pull_requests_run_id_idx").on(t.runId),
    index("pull_requests_issue_id_idx").on(t.issueId),
    index("pull_requests_merged_idx").on(t.merged),
  ]
);

export type PullRequest = InferSelectModel<typeof pullRequests>;
export type NewPullRequest = InferInsertModel<typeof pullRequests>;

/**
 * PR Negotiation Queue table (Tasks 170-171) — Human review comments on
 * DevOrbit-created PRs awaiting AI processing. Webhook handler enqueues;
 * sweep cron / inline worker drains. Dedupe via comment_github_id unique.
 */
export const prNegotiationQueue = pgTable(
  "pr_negotiation_queue",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    prNumber: integer("pr_number").notNull(),
    commentGithubId: varchar("comment_github_id", { length: 64 }).notNull().unique(),
    commentBody: text("comment_body").notNull(),
    commentAuthor: varchar("comment_author", { length: 255 }).notNull(),
    commentUrl: text("comment_url"),
    status: varchar("status", { length: 32 }).default("queued").notNull(),
    runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("pr_negotiation_queue_repo_id_status_idx").on(t.repoId, t.status),
    index("pr_negotiation_queue_status_created_at_idx").on(t.status, t.createdAt),
  ]
);

export type PrNegotiationQueueRow = InferSelectModel<typeof prNegotiationQueue>;
export type NewPrNegotiationQueueRow = InferInsertModel<typeof prNegotiationQueue>;

/**
 * Repository Metrics table — Daily rollup aggregations of AI pull-request reviews,
 * approval rates, and guardrail violations for analytics and insights (Tasks 102, 104).
 */
export const repoMetrics = pgTable(
  "repo_metrics",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    date: timestamp("date", { withTimezone: true, mode: "date" }).notNull(),
    totalPrReviews: integer("total_pr_reviews").default(0).notNull(),
    approvedPrs: integer("approved_prs").default(0).notNull(),
    aiApprovalRate: numeric("ai_approval_rate", { precision: 5, scale: 2 }).default("0").notNull(),
    totalGuardrailViolations: integer("total_guardrail_violations").default(0).notNull(),
    criticalViolations: integer("critical_violations").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("repo_metrics_repo_id_date_unique").on(t.repoId, t.date),
    index("repo_metrics_repo_id_idx").on(t.repoId),
    index("repo_metrics_date_idx").on(t.date),
  ]
);

export type RepoMetric = InferSelectModel<typeof repoMetrics>;
export type NewRepoMetric = InferInsertModel<typeof repoMetrics>;

/**
 * Deployments table — Successful production deployments captured from GitHub
 * `deployment_status` webhooks for DORA deployment-frequency metrics (Task 133).
 */
export const deployments = pgTable(
  "deployments",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    environment: varchar("environment", { length: 32 }).notNull(),
    deployedAt: timestamp("deployed_at", { withTimezone: true, mode: "date" }).notNull(),
    commitSha: varchar("commit_sha", { length: 40 }).notNull(),
  },
  (t) => [
    unique("deployments_repo_env_sha_deployed_at_unique").on(
      t.repoId,
      t.environment,
      t.commitSha,
      t.deployedAt
    ),
    index("deployments_repo_id_idx").on(t.repoId),
    index("deployments_deployed_at_idx").on(t.deployedAt),
  ]
);

export type Deployment = InferSelectModel<typeof deployments>;
export type NewDeployment = InferInsertModel<typeof deployments>;

/**
 * Lead Times table — PR cycle time records captured from merged GitHub pull
 * request webhooks for DORA lead-time-for-changes metrics (Task 133).
 */
export const leadTimes = pgTable(
  "lead_times",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    prNumber: integer("pr_number").notNull(),
    // created_at = when the PR was opened (per Task 133 spec)
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
    mergedAt: timestamp("merged_at", { withTimezone: true, mode: "date" }).notNull(),
    leadTimeMinutes: integer("lead_time_minutes").notNull(),
  },
  (t) => [
    unique("lead_times_repo_id_pr_number_unique").on(t.repoId, t.prNumber),
    index("lead_times_repo_id_idx").on(t.repoId),
    index("lead_times_merged_at_idx").on(t.mergedAt),
  ]
);

export type LeadTime = InferSelectModel<typeof leadTimes>;
export type NewLeadTime = InferInsertModel<typeof leadTimes>;

/**
 * Code Metrics table — Per-PR size/review/churn records captured from GitHub
 * `pull_request` (merged) and `pull_request_review` webhooks for code quality
 * analytics (Task 135). One row per merged PR; review_duration_minutes is null
 * for self-merged PRs with no reviews and excluded from review-time averages.
 */
export const codeMetrics = pgTable(
  "code_metrics",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    prNumber: integer("pr_number").notNull(),
    linesAdded: integer("lines_added").default(0).notNull(),
    linesDeleted: integer("lines_deleted").default(0).notNull(),
    reviewDurationMinutes: integer("review_duration_minutes"),
    isRevert: boolean("is_revert").default(false).notNull(),
    isBot: boolean("is_bot").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("code_metrics_repo_id_pr_number_unique").on(t.repoId, t.prNumber),
    index("code_metrics_repo_id_idx").on(t.repoId),
    index("code_metrics_created_at_idx").on(t.createdAt),
  ]
);

export type CodeMetric = InferSelectModel<typeof codeMetrics>;
export type NewCodeMetric = InferInsertModel<typeof codeMetrics>;

/**
 * ROI Metrics table — One row per AI-assisted merged PR capturing the actual
 * AI inference cost and estimated human-hours saved for ROI reporting
 * (Task 197). Written by the PR-merge webhook path; upserted idempotently on
 * (repo_id, pr_number).
 */
export const roiMetrics = pgTable(
  "roi_metrics",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    prNumber: integer("pr_number").notNull(),
    prTitle: text("pr_title").default("").notNull(),
    mergedAt: timestamp("merged_at", { withTimezone: true, mode: "date" }),
    runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
    issueId: uuid("issue_id").references(() => issues.id, { onDelete: "set null" }),
    aiCostUsd: numeric("ai_cost_usd", { precision: 10, scale: 6 }).default("0.000000").notNull(),
    humanHoursSaved: numeric("human_hours_saved", { precision: 8, scale: 2 }),
    hourlyRateUsd: numeric("hourly_rate_usd", { precision: 10, scale: 2 })
      .default("150.00")
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("roi_metrics_repo_id_pr_number_unique").on(t.repoId, t.prNumber),
    index("roi_metrics_repo_id_idx").on(t.repoId),
    index("roi_metrics_created_at_idx").on(t.createdAt),
  ]
);

export type RoiMetric = InferSelectModel<typeof roiMetrics>;
export type NewRoiMetric = InferInsertModel<typeof roiMetrics>;

/**
 * Incident Status ENUM — Lifecycle stages of a production outage or incident.
 */
export const incidentStatusEnum = pgEnum("incident_status", [
  "investigating",
  "identified",
  "resolved",
]);

export type IncidentStatus = (typeof incidentStatusEnum.enumValues)[number];

/**
 * Incident Severity ENUM — Impact classification for incidents.
 */
export const incidentSeverityEnum = pgEnum("incident_severity", ["sev1", "sev2", "sev3"]);

export type IncidentSeverity = (typeof incidentSeverityEnum.enumValues)[number];

/**
 * Incidents table — Outages and service degradations for DORA MTTR and CFR calculation (Task 134).
 */
export const incidents = pgTable(
  "incidents",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull(),
    status: incidentStatusEnum("status").default("investigating").notNull(),
    severity: incidentSeverityEnum("severity").default("sev2").notNull(),
    causedByDeploymentId: uuid("caused_by_deployment_id").references(() => deployments.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: "date" }),
  },
  (t) => [
    index("incidents_repo_id_idx").on(t.repoId),
    index("incidents_created_at_idx").on(t.createdAt),
    index("incidents_status_idx").on(t.status),
    index("incidents_caused_by_deployment_id_idx").on(t.causedByDeploymentId),
  ]
);

export type Incident = InferSelectModel<typeof incidents>;
export type NewIncident = InferInsertModel<typeof incidents>;

/**
 * Run Status ENUM — 23-state lifecycle tracking for autonomous agent execution.
 */
export const runStatusEnum = pgEnum("run_status", [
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

/**
 * Runs table — Core state machine record for AI agent execution lifecycle, workflow state, and costs.
 * triggered_by_user_id is NOT NULL (every run has a human trigger) with ON DELETE CASCADE.
 */
export const runs = pgTable(
  "runs",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id").references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    issueId: uuid("issue_id").references(() => issues.id, { onDelete: "cascade" }),
    triggeredByUserId: uuid("triggered_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    status: runStatusEnum("status").default("queued").notNull(),
    temporalWorkflowId: text("temporal_workflow_id"),
    plan: jsonb("plan").$type<PlanPayload>(),
    planEditHistory: jsonb("plan_edit_history").$type<PlanEditHistoryItem[]>(),
    preflightReview: jsonb("preflight_review").$type<PreflightFinding[]>(),
    rejectionReason: text("rejection_reason"),
    prUrl: text("pr_url"),
    prNumber: integer("pr_number"),
    branchName: text("branch_name"),
    sandboxId: text("sandbox_id"),
    // Tasks 160-162: live PR preview env (isolated, never prod secrets).
    previewUrl: text("preview_url"),
    previewStatus: text("preview_status").default("none").notNull(),
    previewCreatedAt: timestamp("preview_created_at", { withTimezone: true, mode: "date" }),
    previewTeardownRetryAt: timestamp("preview_teardown_retry_at", {
      withTimezone: true,
      mode: "date",
    }),
    modelName: varchar("model_name", { length: 64 }).default("unassigned").notNull(),
    totalCost: numeric("total_cost", { precision: 10, scale: 6 }).default("0.000000").notNull(),
    // Task 163: BYOK runs bypass LiteLLM metering — flag so cost dashboards ignore them.
    isByokExecution: boolean("is_byok_execution").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("runs_org_id_idx").on(t.orgId),
    index("runs_org_id_status_idx").on(t.orgId, t.status),
    index("runs_repo_id_created_at_idx").on(t.repoId, t.createdAt),
    index("runs_repo_id_status_idx").on(t.repoId, t.status),
    index("runs_issue_id_idx").on(t.issueId),
    index("runs_status_idx").on(t.status),
    index("runs_preview_cleanup_idx")
      .on(t.previewCreatedAt, t.id)
      .where(
        sql`${t.previewCreatedAt} IS NOT NULL AND ${t.previewStatus}
          IN ('active', 'pending', 'failed', 'teardown_pending')`
      ),
  ]
);

export type RunStatusEnum = (typeof runStatusEnum.enumValues)[number];
export type Run = InferSelectModel<typeof runs>;
export type NewRun = InferInsertModel<typeof runs>;

/**
 * Agent Event Logs table — Append-only audit log powering live feeds, replay, and cost tracking.
 */
export const agentEventLogs = pgTable(
  "agent_event_logs",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    runId: uuid("run_id").references(() => runs.id, { onDelete: "cascade" }),
    orgId: uuid("org_id").references(() => orgs.id, { onDelete: "set null" }),
    repoId: uuid("repo_id").references(() => repos.id, { onDelete: "set null" }),
    timestamp: timestamp("timestamp", { withTimezone: true, mode: "date" })
      .default(sql`clock_timestamp()`)
      .notNull(),
    eventType: varchar("event_type", { length: 64 }).notNull(),
    summaryText: text("summary_text").notNull(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    costDelta: numeric("cost_delta", { precision: 10, scale: 6 }).default("0.000000").notNull(),
  },
  (t) => [
    index("agent_event_logs_run_id_idx").on(t.runId),
    index("agent_event_logs_run_id_timestamp_idx").on(t.runId, t.timestamp),
    index("agent_event_logs_org_timestamp_idx").on(t.orgId, t.timestamp.desc()),
  ]
);

export type AgentEventLog = InferSelectModel<typeof agentEventLogs>;
export type NewAgentEventLog = InferInsertModel<typeof agentEventLogs>;

/**
 * Run Snapshots table — Heavy deterministic context snapshots (prompts, RAG chunks, raw LLM responses)
 * captured for every step of an agent's execution to enable perfect replay and re-runs.
 */
export const runSnapshots = pgTable(
  "run_snapshots",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    eventId: uuid("event_id")
      .notNull()
      .references(() => agentEventLogs.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    stepNumber: integer("step_number").notNull(),
    repoCommitSha: varchar("repo_commit_sha", { length: 40 }).notNull(),
    fullSystemPrompt: text("full_system_prompt").notNull(),
    fullUserPrompt: text("full_user_prompt").notNull(),
    retrievedRagChunks: jsonb("retrieved_rag_chunks").$type<RagChunkPayload[]>().notNull(),
    modelName: varchar("model_name", { length: 64 }).notNull(),
    modelParameters: jsonb("model_parameters").$type<ModelParametersPayload>().notNull(),
    rawLlmResponse: text("raw_llm_response").notNull(),
  },
  (t) => [index("run_snapshots_run_id_step_number_idx").on(t.runId, t.stepNumber)]
);

export type RunSnapshot = InferSelectModel<typeof runSnapshots>;
export type NewRunSnapshot = InferInsertModel<typeof runSnapshots>;

/**
 * No-Go Zones table — Repository path exclusion rules defining files and paths
 * the autonomous AI agent is strictly forbidden from touching or modifying.
 */
export const noGoZones = pgTable(
  "no_go_zones",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    filePattern: text("file_pattern").notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [unique("no_go_zones_repo_id_file_pattern_unique").on(t.repoId, t.filePattern)]
);

export type NoGoZone = InferSelectModel<typeof noGoZones>;
export type NewNoGoZone = InferInsertModel<typeof noGoZones>;

/**
 * Blast Radius Rules table — Repository-level guardrail configuration capping
 * the maximum allowable files and lines an autonomous AI agent can change per task.
 */
export const blastRadiusRules = pgTable("blast_radius_rules", {
  id: uuid("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  repoId: uuid("repo_id")
    .notNull()
    .unique()
    .references(() => repos.id, { onDelete: "cascade" }),
  maxFilesChanged: integer("max_files_changed"),
  maxLinesChanged: integer("max_lines_changed"),
  createdByUserId: uuid("created_by_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
});

export type BlastRadiusRule = InferSelectModel<typeof blastRadiusRules>;
export type NewBlastRadiusRule = InferInsertModel<typeof blastRadiusRules>;

/**
 * Guardrail Severity ENUM — Impact levels for custom compliance and coding standard rules.
 */
export const guardrailSeverityEnum = pgEnum("guardrail_severity", ["info", "warning", "strict"]);

/**
 * Guardrails table — Explicit rules, coding standards, and compliance checks defined by organization maintainers
 * that the AI Project Brain must enforce during automated PR reviews and issue triage.
 */
export const guardrails = pgTable(
  "guardrails",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id").references(() => repos.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    description: text("description").notNull(),
    severity: guardrailSeverityEnum("severity").default("warning").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("guardrails_org_id_idx").on(t.orgId), index("guardrails_repo_id_idx").on(t.repoId)]
);

export type GuardrailSeverity = (typeof guardrailSeverityEnum.enumValues)[number];
export type Guardrail = InferSelectModel<typeof guardrails>;
export type NewGuardrail = InferInsertModel<typeof guardrails>;

/**
 * Budget Cap Type ENUM — Financial limits on AI compute at issue, repo monthly, or org monthly scopes.
 */
export const budgetCapTypeEnum = pgEnum("budget_cap_type", [
  "per_issue",
  "per_repo_monthly",
  "per_org_monthly",
]);

/**
 * Budget Caps table — Financial guardrails capping maximum AI model spend per organization or repository.
 */
export const budgetCaps = pgTable(
  "budget_caps",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id").references(() => repos.id, { onDelete: "cascade" }),
    issueId: uuid("issue_id").references(() => issues.id, { onDelete: "cascade" }),
    capType: budgetCapTypeEnum("cap_type").notNull(),
    capAmount: numeric("cap_amount", { precision: 10, scale: 2 }).notNull(),
    currentSpend: numeric("current_spend", { precision: 10, scale: 6 })
      .default("0.000000")
      .notNull(),
    periodStart: timestamp("period_start", { withTimezone: true, mode: "date" }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("budget_caps_org_id_repo_id_cap_type_unique").on(t.orgId, t.repoId, t.capType),
    uniqueIndex("budget_caps_org_id_cap_type_null_repo_idx")
      .on(t.orgId, t.capType)
      .where(sql`repo_id IS NULL`),
    uniqueIndex("budget_caps_per_issue_unique_idx")
      .on(t.orgId, t.issueId)
      .where(sql`cap_type = 'per_issue'`),
  ]
);

export type BudgetCapType = (typeof budgetCapTypeEnum.enumValues)[number];
export type BudgetCap = InferSelectModel<typeof budgetCaps>;
export type NewBudgetCap = InferInsertModel<typeof budgetCaps>;

/**
 * Model Provider ENUM — Supported LLM foundation providers across DevOrbit.
 */
export const modelProviderEnum = pgEnum("model_provider", [
  "anthropic",
  "openai",
  "google",
  "custom",
]);

/**
 * Model Configs table — Per-repository model configuration and override settings.
 */
export const modelConfigs = pgTable(
  "model_configs",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    provider: modelProviderEnum("provider").notNull(),
    modelName: varchar("model_name", { length: 128 }).notNull(),
    isDefault: boolean("is_default").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("model_configs_repo_provider_uniq").on(t.repoId, t.provider)]
);

export type ModelProvider = (typeof modelProviderEnum.enumValues)[number];
export type ModelConfig = InferSelectModel<typeof modelConfigs>;
export type NewModelConfig = InferInsertModel<typeof modelConfigs>;

/**
 * Bring Your Own Key (BYOK) table — Organization-level mapping of AI model providers
 * to external encrypted secret paths stored in Doppler or HashiCorp Vault.
 */
export const byokKeys = pgTable(
  "byok_keys",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    provider: modelProviderEnum("provider").notNull(),
    vaultSecretPath: text("vault_secret_path").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("byok_keys_org_id_idx").on(t.orgId)]
);

export type ByokKey = InferSelectModel<typeof byokKeys>;
export type NewByokKey = InferInsertModel<typeof byokKeys>;

/**
 * Chunk Type ENUM — Classification of tokenized codebase and knowledge artifacts for RAG search.
 */
export const chunkTypeEnum = pgEnum("chunk_type", [
  "code",
  "issue",
  "pr",
  "commit",
  "doc",
  // Task 172: reviewer standing rules extracted from PR comments.
  "standing_rule",
]);

/**
 * Embeddings table — Vector embeddings repository for the persistent "Project Brain"
 * with 1536-dimensional vectors and HNSW similarity indexing.
 */
export const embeddings = pgTable(
  "embeddings",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    chunkType: chunkTypeEnum("chunk_type").notNull(),
    filePath: text("file_path"),
    chunkText: text("chunk_text").notNull(),
    embedding: vector("embedding", { dimensions: 1536 }).notNull(),
    metadata: jsonb("metadata").$type<EmbeddingMetadata>(),
    repoCommitSha: varchar("repo_commit_sha", { length: 40 }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("embeddings_embedding_hnsw_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("embeddings_repo_id_chunk_type_idx").on(t.repoId, t.chunkType),
  ]
);

export type ChunkType = (typeof chunkTypeEnum.enumValues)[number];
export type Embedding = InferSelectModel<typeof embeddings>;
export type NewEmbedding = InferInsertModel<typeof embeddings>;

/**
 * Task 111 / 112: repoDocuments alias mapping to embeddings table for pgvector RAG
 */
export const repoDocuments = embeddings;
export type RepoDocument = Embedding;
export type NewRepoDocument = NewEmbedding;

/**
 * Code Embeddings table — Vector database and codebase embeddings for full repository RAG indexing (Task 136).
 * Columns:
 * id (uuid, pk)
 * repo_id (uuid, references repos, not null)
 * file_path (varchar, not null)
 * chunk_index (integer, not null)
 * content (text, not null)
 * embedding (vector(1536), not null)
 * commit_sha (varchar, not null)
 * updated_at (timestamp, default now)
 */
export const codeEmbeddings = pgTable(
  "code_embeddings",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    filePath: varchar("file_path", { length: 1024 }).notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    embedding: vector("embedding", { dimensions: 1536 }).notNull(),
    commitSha: varchar("commit_sha", { length: 255 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("code_embeddings_embedding_hnsw_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("code_embeddings_repo_id_idx").on(t.repoId),
    index("code_embeddings_repo_id_file_path_idx").on(t.repoId, t.filePath),
    index("code_embeddings_repo_commit_sha_idx").on(t.repoId, t.commitSha),
  ]
);

export type CodeEmbedding = InferSelectModel<typeof codeEmbeddings>;
export type NewCodeEmbedding = InferInsertModel<typeof codeEmbeddings>;

/**
 * Notification Type ENUM — Severity classifications for in-app system alerts
 * (Task 77: 'success' | 'info' | 'warning' | 'error').
 */
export const notificationTypeEnum = pgEnum("notification_type", [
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

/**
 * Notifications table — Central persistent store for in-app user alerts, approval requests, and system events.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orgId: uuid("org_id").references(() => orgs.id, { onDelete: "cascade" }),
    type: notificationTypeEnum("type").notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    message: text("message").notNull(),
    actionUrl: varchar("action_url", { length: 2048 }),
    isRead: boolean("is_read").default(false).notNull(),
    relatedRunId: uuid("related_run_id").references(() => runs.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("notifications_user_id_is_read_created_at_idx").on(t.userId, t.isRead, t.createdAt),
    index("notifications_user_id_is_read_idx").on(t.userId, t.isRead),
    index("notifications_org_id_idx").on(t.orgId),
  ]
);

export type NotificationType = (typeof notificationTypeEnum.enumValues)[number];
export type Notification = InferSelectModel<typeof notifications>;
export type NewNotification = InferInsertModel<typeof notifications>;

/**
 * User Preferences table — Per-developer notification delivery toggles and UI theme.
 * One row per user (unique user_id); absent rows fall back to column defaults (Task 83).
 */
export const userPreferences = pgTable("user_preferences", {
  id: uuid("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  emailNotifications: boolean("email_notifications").default(true).notNull(),
  inAppNotifications: boolean("in_app_notifications").default(true).notNull(),
  notifyOnPrReview: boolean("notify_on_pr_review").default(true).notNull(),
  notifyOnIssueTriage: boolean("notify_on_issue_triage").default(true).notNull(),
  theme: varchar("theme", { length: 16 }).default("system").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
});

export type UserPreference = InferSelectModel<typeof userPreferences>;
export type NewUserPreference = InferInsertModel<typeof userPreferences>;

/**
 * Personal Access Tokens (PAT) table — Developer API authentication tokens for programmatic access.
 */
export const personalAccessTokens = pgTable(
  "personal_access_tokens",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    tokenHash: varchar("token_hash", { length: 255 }).notNull().unique(),
    prefix: varchar("prefix", { length: 32 }),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("personal_access_tokens_user_id_idx").on(t.userId)]
);

export type PersonalAccessToken = InferSelectModel<typeof personalAccessTokens>;
export type NewPersonalAccessToken = InferInsertModel<typeof personalAccessTokens>;

/**
 * Organization API Keys table — Headless machine-to-machine (M2M) tokens for the Public REST API (/api/v1).
 * Unlike PATs, these are not tied to a user; they act on behalf of the organization with explicit scopes.
 */
export const ORG_API_KEY_SCOPES = ["read:repos", "write:repos", "read:guardrails"] as const;

export type OrgApiKeyScope = (typeof ORG_API_KEY_SCOPES)[number];

export const orgApiKeys = pgTable(
  "org_api_keys",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    keyHash: varchar("key_hash", { length: 255 }).notNull().unique(),
    prefix: varchar("prefix", { length: 32 }).notNull(),
    scopes: jsonb("scopes")
      .$type<OrgApiKeyScope[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("org_api_keys_org_id_idx").on(t.orgId)]
);

export type OrgApiKey = InferSelectModel<typeof orgApiKeys>;
export type NewOrgApiKey = InferInsertModel<typeof orgApiKeys>;

/**
 * SCIM API Bearer Tokens table — Authentication tokens for Enterprise Identity Providers (Okta, Azure AD, etc.).
 * Scoped strictly to directory sync and provisioning for an organization.
 */
export const scimTokens = pgTable(
  "scim_tokens",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 255 }).notNull().unique(),
    prefix: varchar("prefix", { length: 32 }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("scim_tokens_org_id_idx").on(t.orgId)]
);

export type ScimToken = InferSelectModel<typeof scimTokens>;
export type NewScimToken = InferInsertModel<typeof scimTokens>;

/**
 * Sessions table — Active user session tokens managed by Better Auth.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id")
      .primaryKey()
      .default(sql`gen_random_uuid()::text`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId), uniqueIndex("sessions_token_idx").on(t.token)]
);

export const session = sessions;
export type Session = InferSelectModel<typeof sessions>;
export type NewSession = InferInsertModel<typeof sessions>;

/**
 * Accounts table — Third-party OAuth and credential accounts managed by Better Auth.
 */
export const accounts = pgTable(
  "accounts",
  {
    id: text("id")
      .primaryKey()
      .default(sql`gen_random_uuid()::text`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    issuer: text("issuer"),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
      mode: "date",
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
      mode: "date",
    }),
    scope: text("scope"),
    idToken: text("id_token"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("accounts_user_id_idx").on(t.userId),
    unique("accounts_provider_account_unique").on(t.providerId, t.accountId),
  ]
);

export const account = accounts;
export type Account = InferSelectModel<typeof accounts>;
export type NewAccount = InferInsertModel<typeof accounts>;

/**
 * Verifications table — Verification tokens and OTPs managed by Better Auth.
 */
export const verifications = pgTable(
  "verifications",
  {
    id: text("id")
      .primaryKey()
      .default(sql`gen_random_uuid()::text`),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)]
);

export const verification = verifications;
export type Verification = InferSelectModel<typeof verifications>;
export type NewVerification = InferInsertModel<typeof verifications>;

/**
 * Organization Audit Logs table — Immutable append-only audit trail recording critical security, billing, and membership events.
 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: varchar("action", { length: 255 }).notNull(),
    targetType: varchar("target_type", { length: 255 }).notNull(),
    targetId: varchar("target_id", { length: 255 }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("audit_logs_org_id_created_at_idx").on(t.orgId, t.createdAt)]
);

export type AuditLog = InferSelectModel<typeof auditLogs>;
export type NewAuditLog = InferInsertModel<typeof auditLogs>;

/**
 * Audit Destination Provider ENUM — SIEM platforms and webhook protocols supported for audit log streaming.
 */
export const auditDestinationProviderEnum = pgEnum("audit_destination_provider", [
  "datadog",
  "splunk",
  "custom_webhook",
]);

/**
 * Audit Destinations table — Enterprise SIEM / HTTP streaming endpoints for real-time audit logs.
 */
export const auditDestinations = pgTable(
  "audit_destinations",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    provider: auditDestinationProviderEnum("provider").notNull(),
    endpointUrl: varchar("endpoint_url", { length: 2048 }).notNull(),
    authToken: text("auth_token").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("audit_destinations_org_id_idx").on(t.orgId),
    index("audit_destinations_is_active_idx").on(t.isActive),
  ]
);

export type AuditDestination = InferSelectModel<typeof auditDestinations>;
export type NewAuditDestination = InferInsertModel<typeof auditDestinations>;

/**
 * SSO Provider ENUM — Identity federation protocols supported for Enterprise Single Sign-On.
 */
export const ssoProviderEnum = pgEnum("sso_provider", ["saml", "oidc"]);

/**
 * SSO Connection Status ENUM — Lifecycle state of an organization's identity provider connection.
 */
export const ssoStatusEnum = pgEnum("sso_status", ["active", "inactive"]);

/**
 * SSO Connections table — Enterprise Single Sign-On (SAML/OIDC) configurations per organization.
 * One connection per (tenant, product); tenant is the customer's email domain.
 */
export const ssoConnections = pgTable(
  "sso_connections",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    tenant: varchar("tenant", { length: 255 }).notNull(),
    product: varchar("product", { length: 255 }).default("devorbit").notNull(),
    provider: ssoProviderEnum("provider").notNull(),
    metadataUrl: text("metadata_url"),
    metadataXml: text("metadata_xml"),
    clientId: varchar("client_id", { length: 255 }),
    clientSecret: text("client_secret"),
    enforceSso: boolean("enforce_sso").default(false).notNull(),
    status: ssoStatusEnum("status").default("active").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("sso_connections_tenant_product_unique").on(t.tenant, t.product),
    index("sso_connections_org_id_idx").on(t.orgId),
  ]
);

export type SsoConnection = InferSelectModel<typeof ssoConnections>;
export type NewSsoConnection = InferInsertModel<typeof ssoConnections>;

/**
 * AI Action Type ENUM — Kind of autonomous action the AI Project Brain published to GitHub.
 */
export const aiActionTypeEnum = pgEnum("ai_action_type", ["pr_review", "issue_triage"]);

/**
 * AI Action Status ENUM — Verdict/outcome of the recorded AI action.
 */
export const aiActionStatusEnum = pgEnum("ai_action_status", [
  "approved",
  "changes_requested",
  "commented",
  "triaged",
  "spam",
]);

/**
 * AI Actions table — Immutable append-only historical ledger of every action taken by the
 * AI Project Brain (PR reviews, issue triage), powering the in-app Activity Dashboard.
 */
export const aiActions = pgTable(
  "ai_actions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    actionType: aiActionTypeEnum("action_type").notNull(),
    githubNumber: integer("github_number").notNull(),
    githubUrl: varchar("github_url", { length: 1024 }).notNull(),
    summary: text("summary").notNull(),
    status: aiActionStatusEnum("status").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("ai_actions_org_id_created_at_idx").on(t.orgId, t.createdAt),
    index("ai_actions_repo_id_created_at_idx").on(t.repoId, t.createdAt),
  ]
);

export type AiActionType = (typeof aiActionTypeEnum.enumValues)[number];
export type AiActionStatus = (typeof aiActionStatusEnum.enumValues)[number];
export type AiAction = InferSelectModel<typeof aiActions>;
export type NewAiAction = InferInsertModel<typeof aiActions>;

/**
 * App Settings table — Simple key/value store for global runtime flags
 * (e.g. maintenance_mode) so operators can toggle behavior without a redeploy.
 */
export const appSettings = pgTable("app_settings", {
  key: varchar("key", { length: 64 }).primaryKey(),
  value: boolean("value").default(false).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
});

export type AppSetting = InferSelectModel<typeof appSettings>;
export type NewAppSetting = InferInsertModel<typeof appSettings>;

/**
 * Feature Flags table — Global enable/disable state for internal feature
 * previews. Unknown/unseeded flags are treated as disabled (fail-closed).
 */
export const featureFlags = pgTable("feature_flags", {
  key: varchar("key", { length: 64 }).primaryKey(),
  isEnabled: boolean("is_enabled").default(false).notNull(),
  description: varchar("description", { length: 255 }),
});

export type FeatureFlag = InferSelectModel<typeof featureFlags>;
export type NewFeatureFlag = InferInsertModel<typeof featureFlags>;

/**
 * Org Feature Overrides table — Per-org opt-in/opt-out that takes precedence
 * over the global flag value for a given feature.
 */
export const orgFeatureOverrides = pgTable(
  "org_feature_overrides",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    featureKey: varchar("feature_key", { length: 64 })
      .notNull()
      .references(() => featureFlags.key, { onDelete: "cascade" }),
    isEnabled: boolean("is_enabled").notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.orgId, t.featureKey],
      name: "org_feature_overrides_org_id_feature_key_pk",
    }),
  ]
);

export type OrgFeatureOverride = InferSelectModel<typeof orgFeatureOverrides>;
export type NewOrgFeatureOverride = InferInsertModel<typeof orgFeatureOverrides>;

/**
 * Custom Rule Severity ENUM — Impact levels for deterministic regex-based policy rules (Epic 23, Task 132).
 */
export const customRuleSeverityEnum = pgEnum("custom_rule_severity", [
  "low",
  "medium",
  "high",
  "critical",
]);

/**
 * Custom Rules table — Deterministic regex-based policy rules per organization (Epic 23, Task 132).
 */
export const customRules = pgTable(
  "custom_rules",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    description: text("description").notNull(),
    regexPattern: varchar("regex_pattern", { length: 1024 }).notNull(),
    fileGlob: varchar("file_glob", { length: 255 }).default("*").notNull(),
    severity: customRuleSeverityEnum("severity").default("medium").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("custom_rules_org_id_idx").on(t.orgId),
    index("custom_rules_org_id_is_active_idx").on(t.orgId, t.isActive),
  ]
);

export type CustomRuleSeverity = (typeof customRuleSeverityEnum.enumValues)[number];
export type CustomRule = InferSelectModel<typeof customRules>;
export type NewCustomRule = InferInsertModel<typeof customRules>;

/**
 * Guardrail Log Severity ENUM — Impact/alert levels for security policy and guardrail violations.
 */
export const guardrailLogSeverityEnum = pgEnum("guardrail_log_severity", [
  "info",
  "warning",
  "critical",
]);

/**
 * Guardrail Log Source ENUM — Source engine generating the violation (AI guardrail vs regex custom rule).
 */
export const guardrailLogSourceEnum = pgEnum("guardrail_log_source", ["ai", "custom_rule"]);

/**
 * Guardrail Logs table — Immutable append-only audit trail recording every time a security
 * guardrail or coding standard is triggered during code analysis and PR reviews.
 */
export const guardrailLogs = pgTable(
  "guardrail_logs",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    guardrailId: uuid("guardrail_id").references(() => guardrails.id, { onDelete: "cascade" }),
    customRuleId: uuid("custom_rule_id").references(() => customRules.id, { onDelete: "cascade" }),
    source: guardrailLogSourceEnum("source").default("ai").notNull(),
    pullRequestNumber: integer("pull_request_number"),
    filePath: varchar("file_path", { length: 1024 }).notNull(),
    severity: guardrailLogSeverityEnum("severity").notNull(),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("guardrail_logs_org_id_created_at_idx").on(t.orgId, t.createdAt),
    index("guardrail_logs_guardrail_id_idx").on(t.guardrailId),
    index("guardrail_logs_custom_rule_id_idx").on(t.customRuleId),
    index("guardrail_logs_repo_id_idx").on(t.repoId),
    index("guardrail_logs_repo_id_created_at_idx").on(t.repoId, t.createdAt),
  ]
);

export type GuardrailLogSeverity = (typeof guardrailLogSeverityEnum.enumValues)[number];
export type GuardrailLogSource = (typeof guardrailLogSourceEnum.enumValues)[number];
export type GuardrailLog = InferSelectModel<typeof guardrailLogs>;
export type NewGuardrailLog = InferInsertModel<typeof guardrailLogs>;

/**
 * Remediation Task Status ENUM — Lifecycle state for AI-driven code auto-fixes.
 */
export const remediationTaskStatusEnum = pgEnum("remediation_task_status", [
  "pending",
  "generating",
  "committed",
  "failed",
]);

/**
 * Remediation Tasks table — Tracks asynchronous agentic background auto-fixes triggered
 * for guardrail and security violations, linking directly to AI-generated GitHub Pull Requests.
 */
export const remediationTasks = pgTable(
  "remediation_tasks",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    guardrailLogId: uuid("guardrail_log_id")
      .notNull()
      .references(() => guardrailLogs.id, { onDelete: "cascade" }),
    status: remediationTaskStatusEnum("status").default("pending").notNull(),
    prUrl: varchar("pr_url", { length: 2048 }),
    prNumber: integer("pr_number"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("remediation_tasks_org_id_idx").on(t.orgId),
    index("remediation_tasks_repo_id_created_at_idx").on(t.repoId, t.createdAt),
    index("remediation_tasks_guardrail_log_id_idx").on(t.guardrailLogId),
    uniqueIndex("remediation_tasks_guardrail_log_id_unique").on(t.guardrailLogId),
  ]
);

export type RemediationTaskStatus = (typeof remediationTaskStatusEnum.enumValues)[number];
export type RemediationTask = InferSelectModel<typeof remediationTasks>;
export type NewRemediationTask = InferInsertModel<typeof remediationTasks>;

/**
 * Outbound Webhooks table — User-registered HTTP endpoints that DevOrbit pushes
 * real-time event payloads to (e.g. Slack, Discord, internal CI/CD pipelines).
 * Each webhook carries an HMAC signing secret used to authenticate deliveries.
 */
export const webhooks = pgTable(
  "webhooks",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    url: varchar("url", { length: 2048 }).notNull(),
    /** HMAC-SHA256 signing secret — generated at creation time, shown to the user exactly once. */
    secret: varchar("secret", { length: 64 }).notNull(),
    /** Array of subscribed event types, e.g. ['pr_review.completed', 'guardrail.violation']. */
    events: jsonb("events").$type<string[]>().notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("webhooks_org_id_idx").on(t.orgId)]
);

/**
 * Webhook Deliveries table — Observability ledger recording every outbound webhook
 * dispatch attempt, including the HTTP status code and response body for debugging.
 */
export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    webhookId: uuid("webhook_id")
      .notNull()
      .references(() => webhooks.id, { onDelete: "cascade" }),
    eventType: varchar("event_type", { length: 255 }).notNull(),
    statusCode: integer("status_code"),
    success: boolean("success").notNull(),
    payload: jsonb("payload"),
    responseBody: text("response_body"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("webhook_deliveries_webhook_id_idx").on(t.webhookId),
    index("webhook_deliveries_created_at_idx").on(t.createdAt),
  ]
);

export type Webhook = InferSelectModel<typeof webhooks>;
export type NewWebhook = InferInsertModel<typeof webhooks>;
export type WebhookDelivery = InferSelectModel<typeof webhookDeliveries>;
export type NewWebhookDelivery = InferInsertModel<typeof webhookDeliveries>;

/**
 * Chat Message Role ENUM — Author of a persisted chat message.
 */
export const chatMessageRoleEnum = pgEnum("chat_message_role", ["user", "assistant", "system"]);

/**
 * Chat Sessions table — Persistent AI chat conversations scoped to a repo and user.
 */
export const chatSessions = pgTable(
  "chat_sessions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull().default("New Conversation"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("chat_sessions_user_repo_idx").on(t.userId, t.repoId, t.updatedAt)]
);

export type ChatSession = InferSelectModel<typeof chatSessions>;
export type NewChatSession = InferInsertModel<typeof chatSessions>;

/**
 * Chat Messages table — Individual messages belonging to a chat session.
 */
export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    role: chatMessageRoleEnum("role").notNull(),
    content: text("content").notNull(),
    contextUsed: jsonb("context_used").$type<string[]>(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [index("chat_messages_session_idx").on(t.sessionId, t.createdAt)]
);

export type ChatMessage = InferSelectModel<typeof chatMessages>;
export type NewChatMessage = InferInsertModel<typeof chatMessages>;

/**
 * IP Allowlists table — Enterprise network restrictions. When an org has at
 * least one rule, dashboard/API access is limited to the listed CIDR blocks.
 */
export const ipAllowlists = pgTable(
  "ip_allowlists",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    cidrBlock: varchar("cidr_block", { length: 64 }).notNull(),
    description: varchar("description", { length: 255 }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("ip_allowlists_org_id_cidr_unique").on(t.orgId, t.cidrBlock),
    index("ip_allowlists_org_id_idx").on(t.orgId),
  ]
);

export type IpAllowlist = InferSelectModel<typeof ipAllowlists>;
export type NewIpAllowlist = InferInsertModel<typeof ipAllowlists>;

/**
 * User Feedback Type ENUM — Classification for in-app user feedback.
 */
export const userFeedbackTypeEnum = pgEnum("user_feedback_type", [
  "bug",
  "feature_request",
  "general",
]);
export const feedbackTypeEnum = userFeedbackTypeEnum;

/**
 * User Feedback Status ENUM — Processing lifecycle status for user feedback.
 */
export const userFeedbackStatusEnum = pgEnum("user_feedback_status", [
  "new",
  "in_progress",
  "resolved",
  "closed",
]);
export const feedbackStatusEnum = userFeedbackStatusEnum;

/**
 * User Feedback table — Persistent store for developer bug reports, feature requests, and general feedback.
 */
export const userFeedback = pgTable(
  "user_feedback",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orgId: uuid("org_id").references(() => orgs.id, { onDelete: "cascade" }),
    type: userFeedbackTypeEnum("type").notNull(),
    message: text("message").notNull(),
    pageUrl: varchar("page_url", { length: 2048 }),
    status: userFeedbackStatusEnum("status").default("new").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("user_feedback_user_id_idx").on(t.userId),
    index("user_feedback_org_id_idx").on(t.orgId),
    index("user_feedback_created_at_idx").on(t.createdAt),
  ]
);

export type UserFeedbackType = (typeof userFeedbackTypeEnum.enumValues)[number];
export type UserFeedbackStatus = (typeof userFeedbackStatusEnum.enumValues)[number];
export type UserFeedback = InferSelectModel<typeof userFeedback>;
export type NewUserFeedback = InferInsertModel<typeof userFeedback>;

/**
 * Dependency Vulnerability Severity ENUM — CVSS / advisory severity tier for SCA findings.
 */
export const dependencyVulnerabilitySeverityEnum = pgEnum("dependency_vulnerability_severity", [
  "low",
  "medium",
  "high",
  "critical",
  "unknown",
]);

/**
 * Dependency Vulnerability Status ENUM — Lifecycle state of detected dependency vulnerabilities.
 */
export const dependencyVulnerabilityStatusEnum = pgEnum("dependency_vulnerability_status", [
  "open",
  "resolved",
  "ignored",
]);

/**
 * Dependency Vulnerabilities table — Software Composition Analysis (SCA) findings from OSV.
 */
export const dependencyVulnerabilities = pgTable(
  "dependency_vulnerabilities",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    packageName: varchar("package_name", { length: 255 }).notNull(),
    version: varchar("version", { length: 255 }).notNull(),
    ecosystem: varchar("ecosystem", { length: 64 }).notNull(),
    vulnerabilityId: varchar("vulnerability_id", { length: 255 }).notNull(),
    severity: dependencyVulnerabilitySeverityEnum("severity").default("unknown").notNull(),
    fixedIn: varchar("fixed_in", { length: 255 }),
    status: dependencyVulnerabilityStatusEnum("status").default("open").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("dependency_vulnerabilities_repo_package_vuln_idx").on(
      t.repoId,
      t.packageName,
      t.vulnerabilityId
    ),
    index("dependency_vulnerabilities_repo_id_idx").on(t.repoId),
    index("dependency_vulnerabilities_repo_id_status_idx").on(t.repoId, t.status),
  ]
);

export type DependencyVulnerabilitySeverity =
  (typeof dependencyVulnerabilitySeverityEnum.enumValues)[number];
export type DependencyVulnerabilityStatus =
  (typeof dependencyVulnerabilityStatusEnum.enumValues)[number];
export type DependencyVulnerability = InferSelectModel<typeof dependencyVulnerabilities>;
export type NewDependencyVulnerability = InferInsertModel<typeof dependencyVulnerabilities>;

/**
 * Leaked Secret Status ENUM — Triage lifecycle for secret scanning findings (Epic 23, Task 130).
 */
export const leakedSecretStatusEnum = pgEnum("leaked_secret_status", [
  "open",
  "resolved",
  "false_positive",
]);

/**
 * Leaked Secrets table — Findings from the push-event secret scanner (Epic 23, Task 130).
 *
 * Zero-Retention Policy: the raw secret value is NEVER stored. Only a truncated
 * hint (e.g. 'AKIA...XXXX') is kept so developers can locate the line without
 * re-exposing the credential.
 */
export const leakedSecrets = pgTable(
  "leaked_secrets",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    commitSha: varchar("commit_sha", { length: 40 }).notNull(),
    filePath: varchar("file_path", { length: 1024 }).notNull(),
    lineNumber: integer("line_number").notNull(),
    secretType: varchar("secret_type", { length: 64 }).notNull(),
    secretHint: varchar("secret_hint", { length: 32 }),
    status: leakedSecretStatusEnum("status").default("open").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("leaked_secrets_repo_file_line_type_idx").on(
      t.repoId,
      t.filePath,
      t.lineNumber,
      t.secretType
    ),
    index("leaked_secrets_org_id_idx").on(t.orgId),
    index("leaked_secrets_repo_status_idx").on(t.repoId, t.status),
  ]
);

export type LeakedSecretStatus = (typeof leakedSecretStatusEnum.enumValues)[number];
export type LeakedSecret = InferSelectModel<typeof leakedSecrets>;
export type NewLeakedSecret = InferInsertModel<typeof leakedSecrets>;

/**
 * CI Failure Status ENUM — Triage lifecycle for external CI failures (Task 185).
 * `fixing` is set when the AI fix dispatch (Task 186) picks the failure up.
 */
export const ciFailureStatusEnum = pgEnum("ci_failure_status", [
  "unresolved",
  "fixing",
  "resolved",
]);

/**
 * CI Failures table — External CI failures ingested from GitHub `check_run`
 * and `workflow_run` webhooks (Task 185). Surfaced on the repository
 * dashboard with a "Fix with DevOrbit" call-to-action.
 *
 * Deduplication: GitHub occasionally redelivers webhooks, so inserts use
 * ON CONFLICT DO NOTHING on the unique external run id.
 */
export const ciFailures = pgTable(
  "ci_failures",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    externalRunId: varchar("external_run_id", { length: 255 }).notNull(),
    eventType: varchar("event_type", { length: 32 }).notNull(),
    jobName: varchar("job_name", { length: 255 }),
    commitSha: varchar("commit_sha", { length: 40 }).notNull(),
    branchName: varchar("branch_name", { length: 255 }),
    logUrl: varchar("log_url", { length: 2048 }),
    status: ciFailureStatusEnum("status").default("unresolved").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("ci_failures_external_run_id_unique").on(t.externalRunId),
    index("ci_failures_repo_id_idx").on(t.repoId),
    index("ci_failures_repo_status_idx").on(t.repoId, t.status),
  ]
);

export type CiFailureStatus = (typeof ciFailureStatusEnum.enumValues)[number];
export type CiFailure = InferSelectModel<typeof ciFailures>;
export type NewCiFailure = InferInsertModel<typeof ciFailures>;

// ==============================================================================
// Relational Graph Definitions (Relations API)
// ==============================================================================

export const webhooksRelations = relations(webhooks, ({ one, many }) => ({
  org: one(orgs, {
    fields: [webhooks.orgId],
    references: [orgs.id],
  }),
  deliveries: many(webhookDeliveries),
}));

export const webhookDeliveriesRelations = relations(webhookDeliveries, ({ one }) => ({
  webhook: one(webhooks, {
    fields: [webhookDeliveries.webhookId],
    references: [webhooks.id],
  }),
}));

export const orgsRelations = relations(orgs, ({ one, many }) => ({
  memberships: many(orgMemberships),
  invites: many(orgInvites),
  repos: many(repos),
  budgetCaps: many(budgetCaps),
  byokKeys: many(byokKeys),
  notifications: many(notifications),
  guardrails: many(guardrails),
  customRules: many(customRules),
  auditLogs: many(auditLogs),
  usage: one(orgUsage),
  aiActions: many(aiActions),
  guardrailLogs: many(guardrailLogs),
  remediationTasks: many(remediationTasks),
  scimTokens: many(scimTokens),
  apiKeys: many(orgApiKeys),
  auditDestinations: many(auditDestinations),
  ssoConnections: many(ssoConnections),
  feedback: many(userFeedback),
}));

export const auditDestinationsRelations = relations(auditDestinations, ({ one }) => ({
  org: one(orgs, {
    fields: [auditDestinations.orgId],
    references: [orgs.id],
  }),
}));

export const scimTokensRelations = relations(scimTokens, ({ one }) => ({
  org: one(orgs, {
    fields: [scimTokens.orgId],
    references: [orgs.id],
  }),
}));

export const orgApiKeysRelations = relations(orgApiKeys, ({ one }) => ({
  org: one(orgs, {
    fields: [orgApiKeys.orgId],
    references: [orgs.id],
  }),
  creator: one(users, {
    fields: [orgApiKeys.createdBy],
    references: [users.id],
  }),
}));

export const ssoConnectionsRelations = relations(ssoConnections, ({ one }) => ({
  org: one(orgs, {
    fields: [ssoConnections.orgId],
    references: [orgs.id],
  }),
}));

export const orgUsageRelations = relations(orgUsage, ({ one }) => ({
  org: one(orgs, {
    fields: [orgUsage.orgId],
    references: [orgs.id],
  }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  memberships: many(orgMemberships),
  sessions: many(sessions),
  accounts: many(accounts),
  personalAccessTokens: many(personalAccessTokens),
  authoredPullRequests: many(pullRequests),
  triggeredRuns: many(runs, { relationName: "triggeredRuns" }),
  approvedRuns: many(runs, { relationName: "approvedRuns" }),
  eventLogs: many(agentEventLogs),
  createdNoGoZones: many(noGoZones),
  createdBlastRadiusRules: many(blastRadiusRules),
  createdBudgetCaps: many(budgetCaps),
  createdByokKeys: many(byokKeys),
  notifications: many(notifications),
  auditLogs: many(auditLogs),
  feedback: many(userFeedback),
}));

export const userFeedbackRelations = relations(userFeedback, ({ one }) => ({
  user: one(users, {
    fields: [userFeedback.userId],
    references: [users.id],
  }),
  org: one(orgs, {
    fields: [userFeedback.orgId],
    references: [orgs.id],
  }),
}));

export const personalAccessTokensRelations = relations(personalAccessTokens, ({ one }) => ({
  user: one(users, {
    fields: [personalAccessTokens.userId],
    references: [users.id],
  }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, {
    fields: [accounts.userId],
    references: [users.id],
  }),
}));

export const orgMembershipsRelations = relations(orgMemberships, ({ one }) => ({
  org: one(orgs, {
    fields: [orgMemberships.orgId],
    references: [orgs.id],
  }),
  user: one(users, {
    fields: [orgMemberships.userId],
    references: [users.id],
  }),
}));

export const orgInvitesRelations = relations(orgInvites, ({ one }) => ({
  org: one(orgs, {
    fields: [orgInvites.orgId],
    references: [orgs.id],
  }),
}));

export const reposRelations = relations(repos, ({ one, many }) => ({
  org: one(orgs, {
    fields: [repos.orgId],
    references: [orgs.id],
  }),
  issues: many(issues),
  runs: many(runs),
  noGoZones: many(noGoZones),
  blastRadiusRules: many(blastRadiusRules),
  budgetCaps: many(budgetCaps),
  modelConfigs: many(modelConfigs),
  embeddings: many(embeddings),
  codeEmbeddings: many(codeEmbeddings),
  guardrails: many(guardrails),
  aiActions: many(aiActions),
  guardrailLogs: many(guardrailLogs),
  remediationTasks: many(remediationTasks),
  metrics: many(repoMetrics),
  dependencyVulnerabilities: many(dependencyVulnerabilities),
  deployments: many(deployments),
  leadTimes: many(leadTimes),
  incidents: many(incidents),
  codeMetrics: many(codeMetrics),
  roiMetrics: many(roiMetrics),
  ciFailures: many(ciFailures),
  pullRequests: many(pullRequests),
}));

export const deploymentsRelations = relations(deployments, ({ one, many }) => ({
  repo: one(repos, {
    fields: [deployments.repoId],
    references: [repos.id],
  }),
  incidents: many(incidents),
}));

export const leadTimesRelations = relations(leadTimes, ({ one }) => ({
  repo: one(repos, {
    fields: [leadTimes.repoId],
    references: [repos.id],
  }),
}));

export const codeMetricsRelations = relations(codeMetrics, ({ one }) => ({
  repo: one(repos, {
    fields: [codeMetrics.repoId],
    references: [repos.id],
  }),
}));

export const roiMetricsRelations = relations(roiMetrics, ({ one }) => ({
  repo: one(repos, {
    fields: [roiMetrics.repoId],
    references: [repos.id],
  }),
}));

export const ciFailuresRelations = relations(ciFailures, ({ one }) => ({
  repo: one(repos, {
    fields: [ciFailures.repoId],
    references: [repos.id],
  }),
}));

export const incidentsRelations = relations(incidents, ({ one }) => ({
  repo: one(repos, {
    fields: [incidents.repoId],
    references: [repos.id],
  }),
  causedByDeployment: one(deployments, {
    fields: [incidents.causedByDeploymentId],
    references: [deployments.id],
  }),
}));

export const dependencyVulnerabilitiesRelations = relations(
  dependencyVulnerabilities,
  ({ one }) => ({
    repo: one(repos, {
      fields: [dependencyVulnerabilities.repoId],
      references: [repos.id],
    }),
  })
);

export const repoMetricsRelations = relations(repoMetrics, ({ one }) => ({
  repo: one(repos, {
    fields: [repoMetrics.repoId],
    references: [repos.id],
  }),
}));

export const issuesRelations = relations(issues, ({ one, many }) => ({
  repo: one(repos, {
    fields: [issues.repoId],
    references: [repos.id],
  }),
  runs: many(runs),
  pullRequests: many(pullRequests),
}));

export const runsRelations = relations(runs, ({ one, many }) => ({
  org: one(orgs, {
    fields: [runs.orgId],
    references: [orgs.id],
  }),
  repo: one(repos, {
    fields: [runs.repoId],
    references: [repos.id],
  }),
  issue: one(issues, {
    fields: [runs.issueId],
    references: [issues.id],
  }),
  triggeredByUser: one(users, {
    fields: [runs.triggeredByUserId],
    references: [users.id],
    relationName: "triggeredRuns",
  }),
  approvedByUser: one(users, {
    fields: [runs.approvedByUserId],
    references: [users.id],
    relationName: "approvedRuns",
  }),
  eventLogs: many(agentEventLogs),
  snapshots: many(runSnapshots),
  notifications: many(notifications),
  pullRequests: many(pullRequests),
}));

export const pullRequestsRelations = relations(pullRequests, ({ one }) => ({
  repo: one(repos, {
    fields: [pullRequests.repoId],
    references: [repos.id],
  }),
  authorUser: one(users, {
    fields: [pullRequests.authorUserId],
    references: [users.id],
  }),
  issue: one(issues, {
    fields: [pullRequests.issueId],
    references: [issues.id],
  }),
  run: one(runs, {
    fields: [pullRequests.runId],
    references: [runs.id],
  }),
}));

export const agentEventLogsRelations = relations(agentEventLogs, ({ one, many }) => ({
  run: one(runs, {
    fields: [agentEventLogs.runId],
    references: [runs.id],
  }),
  actor: one(users, {
    fields: [agentEventLogs.actorId],
    references: [users.id],
  }),
  snapshots: many(runSnapshots),
}));

export const runSnapshotsRelations = relations(runSnapshots, ({ one }) => ({
  event: one(agentEventLogs, {
    fields: [runSnapshots.eventId],
    references: [agentEventLogs.id],
  }),
  run: one(runs, {
    fields: [runSnapshots.runId],
    references: [runs.id],
  }),
}));

export const noGoZonesRelations = relations(noGoZones, ({ one }) => ({
  repo: one(repos, {
    fields: [noGoZones.repoId],
    references: [repos.id],
  }),
  createdByUser: one(users, {
    fields: [noGoZones.createdByUserId],
    references: [users.id],
  }),
}));

export const blastRadiusRulesRelations = relations(blastRadiusRules, ({ one }) => ({
  repo: one(repos, {
    fields: [blastRadiusRules.repoId],
    references: [repos.id],
  }),
  createdByUser: one(users, {
    fields: [blastRadiusRules.createdByUserId],
    references: [users.id],
  }),
}));

export const budgetCapsRelations = relations(budgetCaps, ({ one }) => ({
  org: one(orgs, {
    fields: [budgetCaps.orgId],
    references: [orgs.id],
  }),
  repo: one(repos, {
    fields: [budgetCaps.repoId],
    references: [repos.id],
  }),
  createdByUser: one(users, {
    fields: [budgetCaps.createdByUserId],
    references: [users.id],
  }),
}));

export const modelConfigsRelations = relations(modelConfigs, ({ one }) => ({
  repo: one(repos, {
    fields: [modelConfigs.repoId],
    references: [repos.id],
  }),
}));

export const byokKeysRelations = relations(byokKeys, ({ one }) => ({
  org: one(orgs, {
    fields: [byokKeys.orgId],
    references: [orgs.id],
  }),
  createdByUser: one(users, {
    fields: [byokKeys.createdByUserId],
    references: [users.id],
  }),
}));

export const embeddingsRelations = relations(embeddings, ({ one }) => ({
  repo: one(repos, {
    fields: [embeddings.repoId],
    references: [repos.id],
  }),
}));

export const codeEmbeddingsRelations = relations(codeEmbeddings, ({ one }) => ({
  repo: one(repos, {
    fields: [codeEmbeddings.repoId],
    references: [repos.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
  org: one(orgs, {
    fields: [notifications.orgId],
    references: [orgs.id],
  }),
  relatedRun: one(runs, {
    fields: [notifications.relatedRunId],
    references: [runs.id],
  }),
}));

export const guardrailsRelations = relations(guardrails, ({ one, many }) => ({
  org: one(orgs, {
    fields: [guardrails.orgId],
    references: [orgs.id],
  }),
  repo: one(repos, {
    fields: [guardrails.repoId],
    references: [repos.id],
  }),
  logs: many(guardrailLogs),
}));

export const customRulesRelations = relations(customRules, ({ one, many }) => ({
  org: one(orgs, {
    fields: [customRules.orgId],
    references: [orgs.id],
  }),
  logs: many(guardrailLogs),
}));

export const guardrailLogsRelations = relations(guardrailLogs, ({ one, many }) => ({
  org: one(orgs, {
    fields: [guardrailLogs.orgId],
    references: [orgs.id],
  }),
  repo: one(repos, {
    fields: [guardrailLogs.repoId],
    references: [repos.id],
  }),
  guardrail: one(guardrails, {
    fields: [guardrailLogs.guardrailId],
    references: [guardrails.id],
  }),
  customRule: one(customRules, {
    fields: [guardrailLogs.customRuleId],
    references: [customRules.id],
  }),
  remediationTasks: many(remediationTasks),
}));

export const remediationTasksRelations = relations(remediationTasks, ({ one }) => ({
  org: one(orgs, {
    fields: [remediationTasks.orgId],
    references: [orgs.id],
  }),
  repo: one(repos, {
    fields: [remediationTasks.repoId],
    references: [repos.id],
  }),
  guardrailLog: one(guardrailLogs, {
    fields: [remediationTasks.guardrailLogId],
    references: [guardrailLogs.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  org: one(orgs, {
    fields: [auditLogs.orgId],
    references: [orgs.id],
  }),
  actor: one(users, {
    fields: [auditLogs.actorId],
    references: [users.id],
  }),
}));

export const aiActionsRelations = relations(aiActions, ({ one }) => ({
  org: one(orgs, {
    fields: [aiActions.orgId],
    references: [orgs.id],
  }),
  repo: one(repos, {
    fields: [aiActions.repoId],
    references: [repos.id],
  }),
}));

export const chatSessionsRelations = relations(chatSessions, ({ one, many }) => ({
  repo: one(repos, { fields: [chatSessions.repoId], references: [repos.id] }),
  user: one(users, { fields: [chatSessions.userId], references: [users.id] }),
  messages: many(chatMessages),
}));

export const chatMessagesRelations = relations(chatMessages, ({ one }) => ({
  session: one(chatSessions, { fields: [chatMessages.sessionId], references: [chatSessions.id] }),
}));

export const ipAllowlistsRelations = relations(ipAllowlists, ({ one }) => ({
  org: one(orgs, { fields: [ipAllowlists.orgId], references: [orgs.id] }),
}));

// ==============================================================================
// Enums & Drizzle-Zod Schemas & Inferred Types
// ==============================================================================

export const orgRoleZodSchema = z.enum(orgRoleEnum.enumValues);
export const repoIngestionStatusZodSchema = z.enum(repoIngestionStatusEnum.enumValues);
export const issueStateZodSchema = z.enum(issueStateEnum.enumValues);
export const runStatusZodSchema = z.enum(runStatusEnum.enumValues);
export const budgetCapTypeZodSchema = z.enum(budgetCapTypeEnum.enumValues);
export const modelProviderZodSchema = z.enum(modelProviderEnum.enumValues);
export const chunkTypeZodSchema = z.enum(chunkTypeEnum.enumValues);
export const notificationTypeZodSchema = z.enum(notificationTypeEnum.enumValues);
export const guardrailSeverityZodSchema = z.enum(guardrailSeverityEnum.enumValues);
export const remediationTaskStatusZodSchema = z.enum(remediationTaskStatusEnum.enumValues);

// Orgs
export const insertOrgSchema = createInsertSchema(orgs);
export const selectOrgSchema = createSelectSchema(orgs);
export type InsertOrg = InferInsertModel<typeof orgs>;
export type SelectOrg = InferSelectModel<typeof orgs>;

// Users
export const insertUserSchema = createInsertSchema(users);
export const selectUserSchema = createSelectSchema(users);
export type InsertUser = InferInsertModel<typeof users>;
export type SelectUser = InferSelectModel<typeof users>;

// Org Memberships (RBAC)
export const insertOrgMembershipSchema = createInsertSchema(orgMemberships);
export const selectOrgMembershipSchema = createSelectSchema(orgMemberships);
export type InsertOrgMembership = InferInsertModel<typeof orgMemberships>;
export type SelectOrgMembership = InferSelectModel<typeof orgMemberships>;

// Org Invites
export const insertOrgInviteSchema = createInsertSchema(orgInvites);
export const selectOrgInviteSchema = createSelectSchema(orgInvites);
export type InsertOrgInvite = InferInsertModel<typeof orgInvites>;
export type SelectOrgInvite = InferSelectModel<typeof orgInvites>;

// Repos
export const insertRepoSchema = createInsertSchema(repos);
export const selectRepoSchema = createSelectSchema(repos);
export type InsertRepo = InferInsertModel<typeof repos>;
export type SelectRepo = InferSelectModel<typeof repos>;

// Issues
export const insertIssueSchema = createInsertSchema(issues);
export const selectIssueSchema = createSelectSchema(issues);
export type InsertIssue = InferInsertModel<typeof issues>;
export type SelectIssue = InferSelectModel<typeof issues>;

// Runs
export const insertRunSchema = createInsertSchema(runs);
export const selectRunSchema = createSelectSchema(runs);
export type InsertRun = InferInsertModel<typeof runs>;
export type SelectRun = InferSelectModel<typeof runs>;

// Agent Event Logs
export const insertAgentEventLogSchema = createInsertSchema(agentEventLogs);
export const selectAgentEventLogSchema = createSelectSchema(agentEventLogs);
export type InsertAgentEventLog = InferInsertModel<typeof agentEventLogs>;
export type SelectAgentEventLog = InferSelectModel<typeof agentEventLogs>;

// Run Snapshots
export const insertRunSnapshotSchema = createInsertSchema(runSnapshots);
export const selectRunSnapshotSchema = createSelectSchema(runSnapshots);
export type InsertRunSnapshot = InferInsertModel<typeof runSnapshots>;
export type SelectRunSnapshot = InferSelectModel<typeof runSnapshots>;

// No Go Zones
export const insertNoGoZoneSchema = createInsertSchema(noGoZones);
export const selectNoGoZoneSchema = createSelectSchema(noGoZones);
export type InsertNoGoZone = InferInsertModel<typeof noGoZones>;
export type SelectNoGoZone = InferSelectModel<typeof noGoZones>;

// Blast Radius Rules
export const insertBlastRadiusRuleSchema = createInsertSchema(blastRadiusRules);
export const selectBlastRadiusRuleSchema = createSelectSchema(blastRadiusRules);
export type InsertBlastRadiusRule = InferInsertModel<typeof blastRadiusRules>;
export type SelectBlastRadiusRule = InferSelectModel<typeof blastRadiusRules>;

// Budget Caps
export const insertBudgetCapSchema = createInsertSchema(budgetCaps);
export const selectBudgetCapSchema = createSelectSchema(budgetCaps);
export type InsertBudgetCap = InferInsertModel<typeof budgetCaps>;
export type SelectBudgetCap = InferSelectModel<typeof budgetCaps>;

// Model Configs
export const insertModelConfigSchema = createInsertSchema(modelConfigs);
export const selectModelConfigSchema = createSelectSchema(modelConfigs);
export type InsertModelConfig = InferInsertModel<typeof modelConfigs>;
export type SelectModelConfig = InferSelectModel<typeof modelConfigs>;

// BYOK Keys
export const insertByokKeySchema = createInsertSchema(byokKeys);
export const selectByokKeySchema = createSelectSchema(byokKeys);
export type InsertByokKey = InferInsertModel<typeof byokKeys>;
export type SelectByokKey = InferSelectModel<typeof byokKeys>;

// Embeddings
export const insertEmbeddingSchema = createInsertSchema(embeddings);
export const selectEmbeddingSchema = createSelectSchema(embeddings);
export type InsertEmbedding = InferInsertModel<typeof embeddings>;
export type SelectEmbedding = InferSelectModel<typeof embeddings>;

// Code Embeddings (Task 136)
export const insertCodeEmbeddingSchema = createInsertSchema(codeEmbeddings);
export const selectCodeEmbeddingSchema = createSelectSchema(codeEmbeddings);
export type InsertCodeEmbedding = InferInsertModel<typeof codeEmbeddings>;
export type SelectCodeEmbedding = InferSelectModel<typeof codeEmbeddings>;

// Notifications
export const insertNotificationSchema = createInsertSchema(notifications);
export const selectNotificationSchema = createSelectSchema(notifications);
export type InsertNotification = InferInsertModel<typeof notifications>;
export type SelectNotification = InferSelectModel<typeof notifications>;

// Sessions (Better Auth)
export const insertSessionSchema = createInsertSchema(sessions);
export const selectSessionSchema = createSelectSchema(sessions);
export type InsertSession = InferInsertModel<typeof sessions>;
export type SelectSession = InferSelectModel<typeof sessions>;

// Accounts (Better Auth)
export const insertAccountSchema = createInsertSchema(accounts);
export const selectAccountSchema = createSelectSchema(accounts);
export type InsertAccount = InferInsertModel<typeof accounts>;
export type SelectAccount = InferSelectModel<typeof accounts>;

// Verifications (Better Auth)
export const insertVerificationSchema = createInsertSchema(verifications);
export const selectVerificationSchema = createSelectSchema(verifications);
export type InsertVerification = InferInsertModel<typeof verifications>;
export type SelectVerification = InferSelectModel<typeof verifications>;

// Guardrails
export const insertGuardrailSchema = createInsertSchema(guardrails);
export const selectGuardrailSchema = createSelectSchema(guardrails);
export type InsertGuardrail = InferInsertModel<typeof guardrails>;
export type SelectGuardrail = InferSelectModel<typeof guardrails>;

// Org Usage
export const insertOrgUsageSchema = createInsertSchema(orgUsage);
export const selectOrgUsageSchema = createSelectSchema(orgUsage);
export type InsertOrgUsage = InferInsertModel<typeof orgUsage>;
export type SelectOrgUsage = InferSelectModel<typeof orgUsage>;

// Audit Logs
export const insertAuditLogSchema = createInsertSchema(auditLogs);
export const selectAuditLogSchema = createSelectSchema(auditLogs);
export type InsertAuditLog = InferInsertModel<typeof auditLogs>;
export type SelectAuditLog = InferSelectModel<typeof auditLogs>;

// AI Actions
export const aiActionTypeZodSchema = z.enum(aiActionTypeEnum.enumValues);
export const aiActionStatusZodSchema = z.enum(aiActionStatusEnum.enumValues);
export const insertAiActionSchema = createInsertSchema(aiActions);
export const selectAiActionSchema = createSelectSchema(aiActions);
export type InsertAiAction = InferInsertModel<typeof aiActions>;
export type SelectAiAction = InferSelectModel<typeof aiActions>;

// Guardrail Logs
export const guardrailLogSeverityZodSchema = z.enum(guardrailLogSeverityEnum.enumValues);
export const insertGuardrailLogSchema = createInsertSchema(guardrailLogs);
export const selectGuardrailLogSchema = createSelectSchema(guardrailLogs);
export type InsertGuardrailLog = InferInsertModel<typeof guardrailLogs>;
export type SelectGuardrailLog = InferSelectModel<typeof guardrailLogs>;

// Outbound Webhooks
export const insertWebhookSchema = createInsertSchema(webhooks);
export const selectWebhookSchema = createSelectSchema(webhooks);
export type InsertWebhook = InferInsertModel<typeof webhooks>;
export type SelectWebhook = InferSelectModel<typeof webhooks>;

// Webhook Deliveries
export const insertWebhookDeliverySchema = createInsertSchema(webhookDeliveries);
export const selectWebhookDeliverySchema = createSelectSchema(webhookDeliveries);
export type InsertWebhookDelivery = InferInsertModel<typeof webhookDeliveries>;
export type SelectWebhookDelivery = InferSelectModel<typeof webhookDeliveries>;

// Feature Flags
export const insertFeatureFlagSchema = createInsertSchema(featureFlags);
export const selectFeatureFlagSchema = createSelectSchema(featureFlags);
export type InsertFeatureFlag = InferInsertModel<typeof featureFlags>;
export type SelectFeatureFlag = InferSelectModel<typeof featureFlags>;

// Org Feature Overrides
export const insertOrgFeatureOverrideSchema = createInsertSchema(orgFeatureOverrides);
export const selectOrgFeatureOverrideSchema = createSelectSchema(orgFeatureOverrides);
export type InsertOrgFeatureOverride = InferInsertModel<typeof orgFeatureOverrides>;
export type SelectOrgFeatureOverride = InferSelectModel<typeof orgFeatureOverrides>;

// Personal Access Tokens
export const insertPersonalAccessTokenSchema = createInsertSchema(personalAccessTokens);
export const selectPersonalAccessTokenSchema = createSelectSchema(personalAccessTokens);
export type InsertPersonalAccessToken = InferInsertModel<typeof personalAccessTokens>;
export type SelectPersonalAccessToken = InferSelectModel<typeof personalAccessTokens>;

// Repo Metrics
export const insertRepoMetricSchema = createInsertSchema(repoMetrics);
export const selectRepoMetricSchema = createSelectSchema(repoMetrics);
export type InsertRepoMetric = InferInsertModel<typeof repoMetrics>;
export type SelectRepoMetric = InferSelectModel<typeof repoMetrics>;

// Deployments
export const insertDeploymentSchema = createInsertSchema(deployments);
export const selectDeploymentSchema = createSelectSchema(deployments);
export type InsertDeployment = InferInsertModel<typeof deployments>;
export type SelectDeployment = InferSelectModel<typeof deployments>;

// Lead Times
export const insertLeadTimeSchema = createInsertSchema(leadTimes);
export const selectLeadTimeSchema = createSelectSchema(leadTimes);
export type InsertLeadTime = InferInsertModel<typeof leadTimes>;
export type SelectLeadTime = InferSelectModel<typeof leadTimes>;

// Code Metrics
export const insertCodeMetricSchema = createInsertSchema(codeMetrics);
export const selectCodeMetricSchema = createSelectSchema(codeMetrics);
export type InsertCodeMetric = InferInsertModel<typeof codeMetrics>;
export type SelectCodeMetric = InferSelectModel<typeof codeMetrics>;

// ROI Metrics (Task 197)
export const insertRoiMetricSchema = createInsertSchema(roiMetrics);
export const selectRoiMetricSchema = createSelectSchema(roiMetrics);
export type InsertRoiMetric = InferInsertModel<typeof roiMetrics>;
export type SelectRoiMetric = InferSelectModel<typeof roiMetrics>;

// CI Failures (Task 185)
export const ciFailureStatusZodSchema = z.enum(ciFailureStatusEnum.enumValues);
export const insertCiFailureSchema = createInsertSchema(ciFailures);
export const selectCiFailureSchema = createSelectSchema(ciFailures);
export type InsertCiFailure = InferInsertModel<typeof ciFailures>;
export type SelectCiFailure = InferSelectModel<typeof ciFailures>;

// Incidents
export const incidentStatusZodSchema = z.enum(incidentStatusEnum.enumValues);
export const incidentSeverityZodSchema = z.enum(incidentSeverityEnum.enumValues);
export const insertIncidentSchema = createInsertSchema(incidents);
export const selectIncidentSchema = createSelectSchema(incidents);
export type InsertIncident = InferInsertModel<typeof incidents>;
export type SelectIncident = InferSelectModel<typeof incidents>;

// Remediation Tasks
export const insertRemediationTaskSchema = createInsertSchema(remediationTasks);
export const selectRemediationTaskSchema = createSelectSchema(remediationTasks);
export type InsertRemediationTask = InferInsertModel<typeof remediationTasks>;
export type SelectRemediationTask = InferSelectModel<typeof remediationTasks>;

// Chat Sessions
export const chatMessageRoleZodSchema = z.enum(chatMessageRoleEnum.enumValues);
export const insertChatSessionSchema = createInsertSchema(chatSessions);
export const selectChatSessionSchema = createSelectSchema(chatSessions);

// Chat Messages
export const insertChatMessageSchema = createInsertSchema(chatMessages);
export const selectChatMessageSchema = createSelectSchema(chatMessages);

// SCIM Tokens
export const insertScimTokenSchema = createInsertSchema(scimTokens);
export const selectScimTokenSchema = createSelectSchema(scimTokens);
export type InsertScimToken = InferInsertModel<typeof scimTokens>;
export type SelectScimToken = InferSelectModel<typeof scimTokens>;

// Audit Destinations
export const auditDestinationProviderZodSchema = z.enum(auditDestinationProviderEnum.enumValues);
export const insertAuditDestinationSchema = createInsertSchema(auditDestinations);
export const selectAuditDestinationSchema = createSelectSchema(auditDestinations);
export type InsertAuditDestination = InferInsertModel<typeof auditDestinations>;
export type SelectAuditDestination = InferSelectModel<typeof auditDestinations>;

// SSO Connections
export const ssoProviderZodSchema = z.enum(ssoProviderEnum.enumValues);
export const ssoStatusZodSchema = z.enum(ssoStatusEnum.enumValues);
export const insertSsoConnectionSchema = createInsertSchema(ssoConnections);
export const selectSsoConnectionSchema = createSelectSchema(ssoConnections);
export type InsertSsoConnection = InferInsertModel<typeof ssoConnections>;
export type SelectSsoConnection = InferSelectModel<typeof ssoConnections>;

// User Feedback
export const userFeedbackTypeZodSchema = z.enum(userFeedbackTypeEnum.enumValues);
export const userFeedbackStatusZodSchema = z.enum(userFeedbackStatusEnum.enumValues);
export const insertUserFeedbackSchema = createInsertSchema(userFeedback);
export const selectUserFeedbackSchema = createSelectSchema(userFeedback);
export type InsertUserFeedback = InferInsertModel<typeof userFeedback>;
export type SelectUserFeedback = InferSelectModel<typeof userFeedback>;

// Dependency Vulnerabilities
export const dependencyVulnerabilitySeverityZodSchema = z.enum(
  dependencyVulnerabilitySeverityEnum.enumValues
);
export const dependencyVulnerabilityStatusZodSchema = z.enum(
  dependencyVulnerabilityStatusEnum.enumValues
);
export const insertDependencyVulnerabilitySchema = createInsertSchema(dependencyVulnerabilities);
export const selectDependencyVulnerabilitySchema = createSelectSchema(dependencyVulnerabilities);
export type InsertDependencyVulnerability = InferInsertModel<typeof dependencyVulnerabilities>;
export type SelectDependencyVulnerability = InferSelectModel<typeof dependencyVulnerabilities>;

// Organization API Keys
export const orgApiKeyScopeZodSchema = z.enum(ORG_API_KEY_SCOPES);
export const insertOrgApiKeySchema = createInsertSchema(orgApiKeys);
export const selectOrgApiKeySchema = createSelectSchema(orgApiKeys);
export type InsertOrgApiKey = InferInsertModel<typeof orgApiKeys>;
export type SelectOrgApiKey = InferSelectModel<typeof orgApiKeys>;

// Custom Rules
export const customRuleSeverityZodSchema = z.enum(customRuleSeverityEnum.enumValues);
export const guardrailLogSourceZodSchema = z.enum(guardrailLogSourceEnum.enumValues);
export const insertCustomRuleSchema = createInsertSchema(customRules);
export const selectCustomRuleSchema = createSelectSchema(customRules);
export type InsertCustomRule = InferInsertModel<typeof customRules>;
export type SelectCustomRule = InferSelectModel<typeof customRules>;

/**
 * Task 164: Slack Installations — one row per org holding the workspace bot
 * credentials. Bot tokens are stored AES-256-GCM encrypted (never plaintext).
 * Reinstalls / scope upgrades upsert on org_id (no duplicate rows).
 */
export const slackInstallations = pgTable(
  "slack_installations",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .unique()
      .references(() => orgs.id, { onDelete: "cascade" }),
    teamId: varchar("team_id", { length: 64 }).notNull(),
    teamName: varchar("team_name", { length: 255 }).notNull(),
    botUserId: varchar("bot_user_id", { length: 64 }).notNull(),
    botTokenEncrypted: text("bot_token_encrypted").notNull(),
    defaultChannelId: varchar("default_channel_id", { length: 64 }),
    defaultChannelName: varchar("default_channel_name", { length: 255 }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("slack_installations_org_id_unique").on(t.orgId)]
);

export const insertSlackInstallationSchema = createInsertSchema(slackInstallations);
export const selectSlackInstallationSchema = createSelectSchema(slackInstallations);
export type InsertSlackInstallation = InferInsertModel<typeof slackInstallations>;
export type SelectSlackInstallation = InferSelectModel<typeof slackInstallations>;

/**
 * Task 177: Waitlist Entries — lightweight lead-capture ledger for staged
 * rollout / Enterprise sales contact. One row per email; duplicates are
 * swallowed via onConflictDoNothing so the API never leaks enumeration.
 */
export const waitlistEntries = pgTable(
  "waitlist_entries",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    email: varchar("email", { length: 255 }).notNull().unique(),
    source: varchar("source", { length: 64 }).default("hero_banner").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("waitlist_entries_email_idx").on(t.email)]
);

export type WaitlistEntry = InferSelectModel<typeof waitlistEntries>;
export type NewWaitlistEntry = InferInsertModel<typeof waitlistEntries>;
export const insertWaitlistEntrySchema = createInsertSchema(waitlistEntries);
export const selectWaitlistEntrySchema = createSelectSchema(waitlistEntries);
export type InsertWaitlistEntry = InferInsertModel<typeof waitlistEntries>;
export type SelectWaitlistEntry = InferSelectModel<typeof waitlistEntries>;

/**
 * Task 182: Compliance Logs table — Anonymous system-level compliance audit trail
 * for GDPR/CCPA "Right to be Forgotten" erasures and statutory audit proofs.
 * Security invariant: NEVER store PII in this table.
 */
export const complianceLogs = pgTable(
  "compliance_logs",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    action: varchar("action", { length: 64 }).notNull(),
    status: varchar("status", { length: 64 }).notNull().default("completed"),
    timestamp: timestamp("timestamp", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("compliance_logs_action_idx").on(t.action),
    index("compliance_logs_timestamp_idx").on(t.timestamp),
  ]
);

export type ComplianceLog = InferSelectModel<typeof complianceLogs>;
export type NewComplianceLog = InferInsertModel<typeof complianceLogs>;
export const insertComplianceLogSchema = createInsertSchema(complianceLogs);
export const selectComplianceLogSchema = createSelectSchema(complianceLogs);
export type InsertComplianceLog = InferInsertModel<typeof complianceLogs>;
export type SelectComplianceLog = InferSelectModel<typeof complianceLogs>;

/**
 * Task 179: Inbound Intake Records table — Asynchronous intake pipeline converting
 * unstructured emails and Slack messages into structured pending intake records awaiting human confirmation.
 * Strictly stops short of creating anything in GitHub.
 */
export const intakeSourceEnum = pgEnum("intake_source", ["email", "slack"]);
export const intakeStatusEnum = pgEnum("intake_status", ["pending", "confirmed", "discarded"]);

export const intakeRecords = pgTable(
  "intake_records",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: intakeSourceEnum("source").notNull(),
    sourceMessageId: text("source_message_id"),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().notNull(),
    extractedTitle: text("extracted_title"),
    extractedDescription: text("extracted_description"),
    suggestedRepoId: uuid("suggested_repo_id").references(() => repos.id, {
      onDelete: "set null",
    }),
    referencedFiles: jsonb("referenced_files").$type<string[]>(),
    referencedErrors: jsonb("referenced_errors").$type<string[]>(),
    status: intakeStatusEnum("status").default("pending").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    index("intake_records_org_id_idx").on(t.orgId),
    index("intake_records_user_id_idx").on(t.userId),
    index("intake_records_status_idx").on(t.status),
    index("intake_records_source_message_id_idx").on(t.sourceMessageId),
  ]
);

export type IntakeSource = (typeof intakeSourceEnum.enumValues)[number];
export type IntakeStatus = (typeof intakeStatusEnum.enumValues)[number];
export type IntakeRecord = InferSelectModel<typeof intakeRecords>;
export type NewIntakeRecord = InferInsertModel<typeof intakeRecords>;
export const insertIntakeRecordSchema = createInsertSchema(intakeRecords);
export const selectIntakeRecordSchema = createSelectSchema(intakeRecords);
export type InsertIntakeRecord = InferInsertModel<typeof intakeRecords>;
export type SelectIntakeRecord = InferSelectModel<typeof intakeRecords>;
