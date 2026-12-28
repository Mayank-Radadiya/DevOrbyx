import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, repos } from "@/db";
import { requireUser, createUnauthorizedResponse } from "@/lib/auth-utils";
import { createForbiddenResponse, type RouteParams } from "@/lib/api-middlewares";
import { enforceOrgIpAllowlist } from "@/lib/ip-allowlist";
import { getUserOrgRole, hasRequiredRole, isValidUuid } from "@/lib/rbac";
import { logAuditAction } from "@/lib/audit-logger";
import { createConfigPullRequest, type PartialDevOrbitConfig } from "@/lib/github/config-pr";

export const dynamic = "force-dynamic";

const updateConfigPayloadSchema = z.object({
  no_go_zones: z.array(z.string()).optional(),
  noGoZones: z.array(z.string()).optional(),
  blast_radius: z
    .object({
      max_files: z.number().int().positive().nullable().optional(),
      max_lines: z.number().int().positive().nullable().optional(),
      maxFiles: z.number().int().positive().nullable().optional(),
      maxLines: z.number().int().positive().nullable().optional(),
    })
    .optional(),
  blastRadius: z
    .object({
      max_files: z.number().int().positive().nullable().optional(),
      max_lines: z.number().int().positive().nullable().optional(),
      maxFiles: z.number().int().positive().nullable().optional(),
      maxLines: z.number().int().positive().nullable().optional(),
    })
    .optional(),
  testing: z
    .object({
      test_command: z.string().nullable().optional(),
      lint_command: z.string().nullable().optional(),
      testCommand: z.string().nullable().optional(),
      lintCommand: z.string().nullable().optional(),
    })
    .optional(),
  model: z
    .object({
      provider: z.string().optional(),
      name: z.string().optional(),
    })
    .optional(),
  style_guide_paths: z.array(z.string()).optional(),
  styleGuidePaths: z.array(z.string()).optional(),
  title: z.string().max(255).optional(),
  body: z.string().max(5000).optional(),
});

/**
 * Normalizes camelCase or snake_case payload into standard PartialDevOrbitConfig shape.
 */
function normalizeConfigPayload(
  parsed: z.infer<typeof updateConfigPayloadSchema>
): PartialDevOrbitConfig {
  const normalized: PartialDevOrbitConfig = {};

  const zones = parsed.no_go_zones ?? parsed.noGoZones;
  if (zones !== undefined) {
    normalized.no_go_zones = zones;
  }

  const blast = parsed.blast_radius ?? parsed.blastRadius;
  if (blast !== undefined) {
    const max_files = blast.max_files !== undefined ? blast.max_files : blast.maxFiles;
    const max_lines = blast.max_lines !== undefined ? blast.max_lines : blast.maxLines;
    normalized.blast_radius = {
      ...(max_files !== undefined && max_files !== null ? { max_files } : {}),
      ...(max_lines !== undefined && max_lines !== null ? { max_lines } : {}),
    };
  }

  if (parsed.testing !== undefined) {
    const test_cmd =
      parsed.testing.test_command !== undefined
        ? parsed.testing.test_command
        : parsed.testing.testCommand;
    const lint_cmd =
      parsed.testing.lint_command !== undefined
        ? parsed.testing.lint_command
        : parsed.testing.lintCommand;
    normalized.testing = {
      ...(test_cmd ? { test_command: test_cmd } : {}),
      ...(lint_cmd ? { lint_command: lint_cmd } : {}),
    };
  }

  if (parsed.model !== undefined) {
    normalized.model = {
      provider: parsed.model.provider || "anthropic",
      name: parsed.model.name || "claude-3-5-sonnet",
    };
  }

  const styles = parsed.style_guide_paths ?? parsed.styleGuidePaths;
  if (styles !== undefined) {
    normalized.style_guide_paths = styles;
  }

  return normalized;
}

/**
 * POST /api/repos/[repoId]/settings/config
 *
 * Translates UI configuration changes into a GitOps Pull Request against .devorbit.yml
 * on the default branch.
 *
 * Security:
 * - Requires authentication (401 if missing).
 * - Requires organization membership and a Maintainer+ role.
 * - Validates payload against Zod schema (400 if malformed).
 */
export async function POST(
  req: NextRequest,
  routeProps?: { params?: RouteParams }
): Promise<Response> {
  // 1. Session Authentication Check
  let user;
  try {
    const authData = await requireUser(req);
    user = authData.user;
  } catch {
    return createUnauthorizedResponse("Unauthorized: Authentication required");
  }

  // 2. Resolve repoId from route parameters
  const resolvedParams = routeProps?.params ? await Promise.resolve(routeProps.params) : {};
  const rawRepoId = resolvedParams?.repoId;
  const repoId = Array.isArray(rawRepoId) ? rawRepoId[0] : rawRepoId;

  if (!repoId || !isValidUuid(repoId)) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  // 3. Lookup repo to find owning orgId
  const [repo] = await db
    .select({ id: repos.id, orgId: repos.orgId, fullName: repos.fullName })
    .from(repos)
    .where(eq(repos.id, repoId))
    .limit(1);

  const expectedOrgId = resolvedParams.orgId;
  if (!repo || (expectedOrgId !== undefined && expectedOrgId !== repo.orgId)) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }

  // Only organization members may learn whether the repository exists.
  const userRole = await getUserOrgRole(user.id, repo.orgId);
  if (!userRole) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }
  if (!hasRequiredRole(userRole, "maintainer")) {
    return createForbiddenResponse("Forbidden: Maintainer permission required");
  }

  const denial = await enforceOrgIpAllowlist(req, repo.orgId);
  if (denial) return denial;

  // 5. Parse and validate payload
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = updateConfigPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const normalizedConfig = normalizeConfigPayload(parsed.data);

  // 6. Create GitOps Pull Request via Octokit
  try {
    const result = await createConfigPullRequest({
      repoId: repo.id,
      orgId: repo.orgId,
      incomingConfig: normalizedConfig,
      title: parsed.data.title,
      body: parsed.data.body,
      userId: user.id,
    });

    // 7. Audit log the config proposal
    await logAuditAction({
      orgId: repo.orgId,
      actorId: user.id,
      action: "repo.config_pr_created",
      targetType: "repo",
      targetId: repo.id,
      metadata: {
        repoFullName: repo.fullName,
        prUrl: result.prUrl,
        prNumber: result.prNumber,
        branch: result.branch,
        sectionsModified: Object.keys(normalizedConfig),
      },
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Failed to create config PR for repo ${repo.id}:`, message);
    return NextResponse.json(
      { error: message || "Failed to create configuration Pull Request" },
      { status: 502 }
    );
  }
}
