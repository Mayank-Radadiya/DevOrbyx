import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db, readDb, repos, deployments, incidents, type Incident, type Repo } from "@/db";
import { isValidUuid } from "@/lib/rbac";
import { verifyInternalApiSecret } from "@/lib/internal-auth";

export const dynamic = "force-dynamic";

/**
 * Normalizes input status string into one of the allowed IncidentStatus enum values.
 */
function normalizeIncidentStatus(
  rawStatus?: unknown,
  action?: unknown
): "investigating" | "identified" | "resolved" {
  const candidate = String(rawStatus || action || "")
    .toLowerCase()
    .trim();

  if (
    candidate === "resolved" ||
    candidate === "closed" ||
    candidate === "fixed" ||
    candidate === "resolve" ||
    candidate === "close" ||
    candidate === "completed"
  ) {
    return "resolved";
  }

  if (
    candidate === "identified" ||
    candidate === "acknowledged" ||
    candidate === "ack" ||
    candidate === "monitoring"
  ) {
    return "identified";
  }

  return "investigating";
}

/**
 * Normalizes input severity string into one of the allowed IncidentSeverity enum values.
 */
function normalizeIncidentSeverity(
  rawSeverity?: unknown,
  rawUrgency?: unknown,
  rawPriority?: unknown
): "sev1" | "sev2" | "sev3" {
  const candidate = String(rawSeverity || rawUrgency || rawPriority || "")
    .toLowerCase()
    .trim();

  if (
    candidate === "sev1" ||
    candidate === "critical" ||
    candidate === "p1" ||
    candidate === "high_urgency" ||
    candidate === "fatal" ||
    candidate === "urgent"
  ) {
    return "sev1";
  }

  if (
    candidate === "sev3" ||
    candidate === "minor" ||
    candidate === "p3" ||
    candidate === "low_urgency" ||
    candidate === "low" ||
    candidate === "info"
  ) {
    return "sev3";
  }

  // Default to sev2 for standard/major/medium issues
  return "sev2";
}

/**
 * Safely parse a date or fallback.
 */
function parseDate(rawDate?: unknown): Date | null {
  if (!rawDate) return null;
  const d = new Date(String(rawDate));
  return isNaN(d.getTime()) ? null : d;
}

/**
 * POST /api/webhooks/incidents
 *
 * Inbound generic incident webhook endpoint for PagerDuty, Opsgenie, Datadog,
 * GitHub Issues, or custom monitoring tools.
 *
 * Requirements:
 * 1. Resolves repository by UUID, GitHub repo ID, or full name.
 * 2. Parses incident metadata (title, status, severity, timestamps).
 * 3. Auto-correlates incident to the most recent deployment within preceding 24 hours.
 * 4. Supports creating new incidents or updating/resolving existing ones.
 *
 * Security: gated via X-Internal-Secret (timing-safe compare) so external
 * monitoring tools cannot forge incidents for arbitrary repositories.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!verifyInternalApiSecret(req)) {
    return NextResponse.json(
      { error: "Unauthorized: Missing or invalid X-Internal-Secret header" },
      { status: 401 }
    );
  }

  let body: Record<string, any>;

  try {
    const rawText = await req.text();
    if (!rawText.trim()) {
      return NextResponse.json({ error: "Empty request payload" }, { status: 400 });
    }
    body = JSON.parse(rawText);
  } catch {
    return NextResponse.json({ error: "Malformed JSON payload" }, { status: 400 });
  }

  // 1. Resolve Target Repository
  const repoCandidate =
    body.repo_id ||
    body.repoId ||
    body.repository_id ||
    body.repositoryId ||
    body.repository?.id ||
    body.repository?.full_name ||
    body.repository?.name ||
    body.repo ||
    body.repo_name ||
    body.fullName;

  if (!repoCandidate) {
    return NextResponse.json(
      { error: "Missing repository identifier (repo_id or repository)" },
      { status: 400 }
    );
  }

  // Query matching repository
  let targetRepo: Repo | undefined;

  // Try by UUID
  if (isValidUuid(repoCandidate)) {
    const [found] = await readDb.select().from(repos).where(eq(repos.id, repoCandidate)).limit(1);
    targetRepo = found;
  }

  // Try by githubRepoId or fullName
  if (!targetRepo) {
    const candidateStr = String(repoCandidate);
    const [found] = await readDb
      .select()
      .from(repos)
      .where(
        sql`${repos.githubRepoId} = ${candidateStr} OR ${repos.fullName} = ${candidateStr} OR ${repos.fullName} ILIKE ${`%/${candidateStr}`}`
      )
      .limit(1);
    targetRepo = found;
  }

  if (!targetRepo) {
    return NextResponse.json(
      { error: `Repository not found for identifier: ${repoCandidate}` },
      { status: 404 }
    );
  }

  // 2. Parse Incident Fields
  const incidentIdCandidate = body.id || body.incident_id || body.incidentId;
  const rawTitle =
    body.title ||
    body.summary ||
    body.incident_title ||
    body.name ||
    body.message ||
    body.issue?.title ||
    body.event?.description ||
    body.description ||
    `Incident on ${targetRepo.fullName}`;

  const title = String(rawTitle).trim().slice(0, 255);
  const status = normalizeIncidentStatus(body.status || body.state, body.action);
  const severity = normalizeIncidentSeverity(body.severity, body.urgency, body.priority);

  const createdAt =
    parseDate(
      body.created_at ||
        body.createdAt ||
        body.started_at ||
        body.start_time ||
        body.occurred_at ||
        body.timestamp
    ) || new Date();

  let resolvedAt = parseDate(
    body.resolved_at || body.resolvedAt || body.ended_at || body.end_time || body.closed_at
  );

  // If status is marked resolved but resolvedAt is not passed, default to now
  if (status === "resolved" && !resolvedAt) {
    resolvedAt = new Date();
  }

  // 3. Deployment Correlation
  let causedByDeploymentId: string | null = null;
  const explicitDepId =
    body.caused_by_deployment_id ||
    body.causedByDeploymentId ||
    body.deployment_id ||
    body.deploymentId;

  if (isValidUuid(explicitDepId)) {
    // A deployment can only be associated with an incident in the same repository.
    const [dep] = await readDb
      .select({ id: deployments.id })
      .from(deployments)
      .where(and(eq(deployments.id, explicitDepId), eq(deployments.repoId, targetRepo.id)))
      .limit(1);

    if (dep) {
      causedByDeploymentId = dep.id;
    }
  }

  // If not explicitly provided, auto-correlate within preceding 24 hours window
  if (!causedByDeploymentId) {
    const windowStart = new Date(createdAt.getTime() - 24 * 60 * 60 * 1000);

    const [recentDep] = await readDb
      .select({ id: deployments.id, deployedAt: deployments.deployedAt })
      .from(deployments)
      .where(
        and(
          eq(deployments.repoId, targetRepo.id),
          lte(deployments.deployedAt, createdAt),
          gte(deployments.deployedAt, windowStart)
        )
      )
      .orderBy(desc(deployments.deployedAt))
      .limit(1);

    if (recentDep) {
      causedByDeploymentId = recentDep.id;
    }
  }

  // 4. Update existing or Create new incident
  let existingIncident: Incident | undefined;
  if (isValidUuid(incidentIdCandidate)) {
    const [found] = await readDb
      .select()
      .from(incidents)
      .where(and(eq(incidents.id, incidentIdCandidate), eq(incidents.repoId, targetRepo.id)))
      .limit(1);
    existingIncident = found;
  }

  if (existingIncident) {
    // Update existing incident
    const [updated] = await db
      .update(incidents)
      .set({
        title: title || existingIncident.title,
        status,
        severity,
        causedByDeploymentId: causedByDeploymentId || existingIncident.causedByDeploymentId,
        resolvedAt:
          status === "resolved"
            ? resolvedAt || new Date()
            : resolvedAt || existingIncident.resolvedAt,
      })
      .where(and(eq(incidents.id, existingIncident.id), eq(incidents.repoId, targetRepo.id)))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Incident not found" }, { status: 404 });
    }

    return NextResponse.json(
      {
        success: true,
        action: "updated",
        incident: {
          id: updated.id,
          repoId: updated.repoId,
          title: updated.title,
          status: updated.status,
          severity: updated.severity,
          causedByDeploymentId: updated.causedByDeploymentId,
          createdAt: updated.createdAt.toISOString(),
          resolvedAt: updated.resolvedAt ? updated.resolvedAt.toISOString() : null,
        },
      },
      { status: 200 }
    );
  }

  // Create new incident
  const [created] = await db
    .insert(incidents)
    .values({
      repoId: targetRepo.id,
      title,
      status,
      severity,
      causedByDeploymentId,
      createdAt,
      resolvedAt,
    })
    .returning();

  return NextResponse.json(
    {
      success: true,
      action: "created",
      incident: {
        id: created.id,
        repoId: created.repoId,
        title: created.title,
        status: created.status,
        severity: created.severity,
        causedByDeploymentId: created.causedByDeploymentId,
        createdAt: created.createdAt.toISOString(),
        resolvedAt: created.resolvedAt ? created.resolvedAt.toISOString() : null,
      },
    },
    { status: 201 }
  );
}
