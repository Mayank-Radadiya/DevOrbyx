import { eq, sql } from "drizzle-orm";
import {
  agentEventLogs,
  blastRadiusRules,
  budgetCaps,
  byokKeys,
  client,
  db,
  issues,
  modelConfigs,
  noGoZones,
  notifications,
  orgMemberships,
  orgs,
  orgUsage,
  repos,
  runs,
  runSnapshots,
  users,
} from "./index";

export async function seedDatabase() {
  console.log("🌱 Starting idempotent database seeding for DevOrbit...");

  // 1. Seed Demo Organization
  const orgSlug = "acme-corp";
  let [org] = await db.select().from(orgs).where(eq(orgs.slug, orgSlug));
  if (!org) {
    [org] = await db
      .insert(orgs)
      .values({
        name: "Acme Corporation",
        slug: orgSlug,
        githubInstallationId: "gh_inst_123456",
      })
      .returning();
    console.log(`  + Created Org: ${org.name} (${org.id})`);
  } else {
    console.log(`  = Existing Org: ${org.name} (${org.id})`);
  }

  // Seed Org Usage
  await db
    .insert(orgUsage)
    .values({
      orgId: org.id,
      activeRepos: 1,
      monthlyPrReviews: 0,
      monthlyChatQueries: 0,
      billingCycleStart: new Date(),
    })
    .onConflictDoNothing();

  // 2. Seed Demo Admin User
  const githubId = "devorbyx_admin";
  let [user] = await db.select().from(users).where(eq(users.githubId, githubId));
  if (!user) {
    [user] = await db
      .insert(users)
      .values({
        githubId,
        githubUsername: "devorbyx-admin",
        email: "admin@devorbyx.local",
        avatarUrl: "https://avatars.githubusercontent.com/u/9919?v=4",
        isSuperAdmin: true,
      })
      .returning();
    console.log(`  + Created User: ${user.githubUsername} (${user.id})`);
  } else {
    console.log(`  = Existing User: ${user.githubUsername} (${user.id})`);
  }

  // 3. Seed Org Membership
  const [membership] = await db
    .insert(orgMemberships)
    .values({
      orgId: org.id,
      userId: user.id,
      role: "owner",
    })
    .onConflictDoNothing()
    .returning();
  if (membership) {
    console.log(`  + Assigned ${user.githubUsername} as owner of ${org.name}`);
  }

  // 4. Seed Demo Repository
  const githubRepoId = "gh_repo_acme_core";
  let [repo] = await db.select().from(repos).where(eq(repos.githubRepoId, githubRepoId));
  if (!repo) {
    [repo] = await db
      .insert(repos)
      .values({
        orgId: org.id,
        githubRepoId,
        fullName: "acme-corp/core-service",
        defaultBranch: "main",
        isActive: true,
        ingestionStatus: "ready",
        testCommand: "bun test",
        lintCommand: "bun run lint",
      })
      .returning();
    console.log(`  + Created Repo: ${repo.fullName} (${repo.id})`);
  } else {
    console.log(`  = Existing Repo: ${repo.fullName} (${repo.id})`);
  }

  // 5. Seed Guardrails: No-Go Zones
  await db
    .insert(noGoZones)
    .values([
      {
        repoId: repo.id,
        filePattern: ".env*",
        reason: "Environment secrets and credentials must never be modified by AI agents.",
        createdByUserId: user.id,
      },
      {
        repoId: repo.id,
        filePattern: "infra/k8s/secrets/**",
        reason: "Kubernetes production manifests require human SRE review.",
        createdByUserId: user.id,
      },
    ])
    .onConflictDoNothing();
  console.log("  + Seeded No-Go Zone guardrails");

  // 6. Seed Blast Radius Rules
  await db
    .insert(blastRadiusRules)
    .values({
      repoId: repo.id,
      maxFilesChanged: 10,
      maxLinesChanged: 350,
      createdByUserId: user.id,
    })
    .onConflictDoNothing();
  console.log("  + Seeded Blast Radius guardrails");

  // 7. Seed Model Configuration
  await db
    .insert(modelConfigs)
    .values([
      {
        repoId: repo.id,
        provider: "anthropic",
        modelName: "claude-3-7-sonnet",
        isDefault: true,
      },
      {
        repoId: repo.id,
        provider: "openai",
        modelName: "gpt-4o",
        isDefault: false,
      },
    ])
    .onConflictDoUpdate({
      target: [modelConfigs.repoId, modelConfigs.provider],
      set: {
        modelName: sql`excluded.model_name`,
        isDefault: sql`excluded.is_default`,
        updatedAt: new Date(),
      },
    });
  console.log("  + Seeded Model Configurations");

  // 8. Seed Budget Caps
  await db
    .insert(budgetCaps)
    .values([
      {
        orgId: org.id,
        repoId: repo.id,
        capType: "per_repo_monthly",
        capAmount: "50.00",
        currentSpend: "1.250000",
        createdByUserId: user.id,
      },
      {
        orgId: org.id,
        repoId: null,
        capType: "per_org_monthly",
        capAmount: "250.00",
        currentSpend: "14.820000",
        createdByUserId: user.id,
      },
    ])
    .onConflictDoNothing();
  console.log("  + Seeded Budget Caps");

  // 9. Seed BYOK Keys
  await db
    .insert(byokKeys)
    .values({
      orgId: org.id,
      provider: "anthropic",
      vaultSecretPath: "devorbyx/dev/keys/anthropic",
      isActive: true,
      createdByUserId: user.id,
    })
    .onConflictDoNothing();
  console.log("  + Seeded BYOK Vault Paths");

  // 10. Seed Demo Issue
  let [issue] = await db.select().from(issues).where(eq(issues.githubIssueId, "gh_issue_acme_101"));
  if (!issue) {
    [issue] = await db
      .insert(issues)
      .values({
        repoId: repo.id,
        githubIssueId: "gh_issue_acme_101",
        githubIssueNumber: 101,
        title: "Fix JWT session expiration handling in SSE Relay",
        body: "When an auth token expires mid-stream, client reconnections trigger unhandled 401s.",
        state: "open",
        authorGithubUsername: "devorbyx-admin",
        labels: ["bug", "security", "p1"],
        aiTriage: {
          classification: "bug",
          suggested_labels: ["bug", "security", "p1"],
          priority: "high",
          missing_information: ["reproduction steps"],
          initial_response:
            "Thanks for the report — we're looking into the JWT session expiration handling.",
          potential_culprit_files: ["services/sse-relay/src/index.ts"],
          likely_files: ["services/sse-relay/src/index.ts"],
        },
      })
      .returning();
    console.log(`  + Created Issue #${issue.githubIssueNumber}: ${issue.title}`);
  }

  // 11. Seed Demo Run
  let [run] = await db.select().from(runs).where(eq(runs.issueId, issue.id));
  if (!run) {
    [run] = await db
      .insert(runs)
      .values({
        repoId: repo.id,
        issueId: issue.id,
        triggeredByUserId: user.id,
        approvedByUserId: user.id,
        status: "completed",
        plan: {
          summary: "Implement token renewal retry middleware on SSE disconnection",
          steps: [
            {
              id: "step-1",
              description: "Add token refresh interceptor in SSE client connection handler",
              files: ["services/sse-relay/src/index.ts"],
              status: "completed",
              estimatedCost: 0.015,
            },
            {
              id: "step-2",
              description: "Add reconnect unit tests",
              files: ["services/sse-relay/tests/sse.test.ts"],
              status: "completed",
              estimatedCost: 0.01,
            },
          ],
          testingStrategy: "Run reconnect unit tests and verify token refresh middleware",
          estimatedTotalFiles: 2,
          estimatedTotalLines: 40,
          riskAssessment: {
            blastRadius: "low",
            modifiedFilesCount: 2,
            criticalFilesCount: 0,
          },
          confidence: 0.98,
        },
        modelName: "claude-3-7-sonnet",
        totalCost: "0.025400",
        prUrl: "https://github.com/acme-corp/core-service/pull/42",
        prNumber: 42,
        branchName: "devorbyx/fix-sse-token-refresh",
      })
      .returning();
    console.log(`  + Created Completed Run (${run.id})`);

    // 12. Seed Agent Event Log
    const [eventLog] = await db
      .insert(agentEventLogs)
      .values({
        runId: run.id,
        eventType: "plan_execution_completed",
        summaryText: "Agent successfully generated and validated patch for JWT refresh.",
        actorId: user.id,
        costDelta: "0.025400",
      })
      .returning();

    // 13. Seed Run Snapshot
    await db.insert(runSnapshots).values({
      eventId: eventLog.id,
      runId: run.id,
      stepNumber: 1,
      repoCommitSha: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4",
      fullSystemPrompt: "You are DevOrbit autonomous coding agent...",
      fullUserPrompt: "Fix JWT session expiration handling in SSE Relay",
      retrievedRagChunks: [
        {
          chunkId: "chk_sse_01",
          filePath: "services/sse-relay/src/index.ts",
          similarity: 0.96,
          content: "export async function handleConnection(req: Request) { ... }",
          startLine: 10,
          endLine: 40,
        },
      ],
      modelName: "claude-3-7-sonnet",
      modelParameters: {
        model: "claude-3-7-sonnet",
        temperature: 0.2,
        maxTokens: 4096,
      },
      rawLlmResponse: "Here is the unified diff patch resolving token renewal...",
    });

    // 14. Seed Notification
    await db.insert(notifications).values({
      userId: user.id,
      orgId: org.id,
      type: "success",
      title: "Run Completed for Issue #101",
      message: "PR #42 has been opened for acme-corp/core-service.",
      actionUrl: "/repos/acme-corp/core-service/runs/" + run.id,
      isRead: false,
      relatedRunId: run.id,
    });
    console.log("  + Seeded Events, Snapshots, and Notifications");
  }

  // 15. Seed Status Fixture Runs (awaiting_approval / test_failed / paused_rogue_agent_rollback)
  const statusFixtures = [
    {
      branchName: "devorbyx/fixture-awaiting-approval",
      status: "awaiting_approval" as const,
      rejectionReason: null,
      events: [
        {
          eventType: "plan_generated",
          summaryText: "[Fixture] Work plan generated and awaiting human approval.",
          costDelta: "0.001200",
        },
      ],
    },
    {
      branchName: "devorbyx/fixture-test-failed",
      status: "test_failed" as const,
      rejectionReason: "2 of 14 sandbox tests failed: auth.refresh.test.ts, sse.reconnect.test.ts",
      events: [
        {
          eventType: "test_run",
          summaryText: "[Fixture] Sandbox tests failed — run paused for retry_tests signal.",
          costDelta: "0.000000",
        },
      ],
    },
    {
      branchName: "devorbyx/fixture-gate-b-rollback",
      status: "paused_rogue_agent_rollback" as const,
      rejectionReason: "Gate B flagged unauthorized changes to payment routing logic.",
      events: [
        {
          eventType: "gate_b_rejected",
          summaryText: "[Fixture] Gate B rejected patch — rogue-agent rollback applied.",
          costDelta: "0.004700",
        },
      ],
    },
  ];

  for (const fx of statusFixtures) {
    const [existing] = await db.select().from(runs).where(eq(runs.branchName, fx.branchName));
    if (existing) continue;

    const [fxRun] = await db
      .insert(runs)
      .values({
        repoId: repo.id,
        issueId: issue.id,
        triggeredByUserId: user.id,
        status: fx.status,
        branchName: fx.branchName,
        rejectionReason: fx.rejectionReason,
        modelName: "gpt-4o-mini",
        plan: {
          summary: `[Fixture] ${fx.status} demo run`,
          steps: [
            {
              id: "step-1",
              status: "completed",
              description: "Fixture step for demo review UI",
              files: ["services/sse-relay/src/index.ts"],
            },
          ],
          testingStrategy: "Sandbox test suite",
          estimatedTotalFiles: 1,
          estimatedTotalLines: 30,
          confidence: 0.9,
        },
      })
      .returning();
    for (const ev of fx.events) {
      await db.insert(agentEventLogs).values({
        runId: fxRun.id,
        eventType: ev.eventType,
        summaryText: ev.summaryText,
        actorId: user.id,
        costDelta: ev.costDelta,
      });
    }
    console.log(`  + Created ${fx.status} fixture run (${fxRun.id})`);
  }

  console.log("🎉 Database seeding complete!");
}

if (import.meta.main || process.argv[1]?.includes("seed.ts")) {
  seedDatabase()
    .then(async () => {
      await client.end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("❌ Seeding failed:", err);
      await client.end();
      process.exit(1);
    });
}
