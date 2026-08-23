import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";

const testLintConfigSchema = z.object({
  testCommand: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v === "" ? null : v)),
  lintCommand: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v === "" ? null : v)),
});

function resolveTargetRepoId(raw: string | string[] | undefined): string | null {
  if (!raw) return null;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value ?? null;
}

/**
 * Task 95 — Testing guardrail configuration. Maintainers set the commands the
 * sandbox runner executes after Gate B. Empty string clears a command.
 */
export const PUT = withRole("maintainer", async (req: NextRequest, { user, orgId, params }) => {
  const resolved = (await params) ?? {};
  const repoId = resolveTargetRepoId(resolved.repoId);
  if (!repoId || !/^[0-9a-f-]{36}$/i.test(repoId)) {
    return NextResponse.json({ error: "Invalid repository identifier" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad Request: Invalid JSON" }, { status: 400 });
  }

  const parsed = testLintConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Bad Request: Invalid payload structure",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const values: Record<string, string | null> = {};
  if ("testCommand" in parsed.data) values.testCommand = parsed.data.testCommand ?? null;
  if ("lintCommand" in parsed.data) values.lintCommand = parsed.data.lintCommand ?? null;

  const [updated] = await db
    .update(repos)
    .set(values)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, orgId)))
    .returning({
      id: repos.id,
      testCommand: repos.testCommand,
      lintCommand: repos.lintCommand,
    });
  if (!updated) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }

  await logAuditAction({
    orgId,
    actorId: user.id,
    action: "repo.testing_updated",
    targetType: "repo",
    targetId: repoId,
    metadata: values,
  });

  return NextResponse.json({ testing: updated });
});
