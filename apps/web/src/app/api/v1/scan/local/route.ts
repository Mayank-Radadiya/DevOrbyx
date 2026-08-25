import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { NextResponse } from "next/server";
import type {
  GuardrailSeverityValue,
  LocalScanResponse,
  LocalScanSkippedFile,
  LocalScanViolation,
} from "@devorbyx/shared-types";
import { db, guardrails } from "@/db";
import { createUnauthorizedResponse, requireUser, UnauthorizedError } from "@/lib/auth-utils";
import { getUserOrgRole, hasRequiredRole } from "@/lib/rbac";
import { logGuardrailViolations } from "@/lib/security/guardrail-logger";
import { findSecrets } from "@/lib/security/scan-secrets";

export const dynamic = "force-dynamic";

const SEVERITIES: GuardrailSeverityValue[] = ["info", "warning", "strict"];

interface FileSpec {
  path: string;
  patch: string;
}

const scanSchema = z
  .object({
    orgId: z.string().uuid(),
    branch: z.string().max(255).optional(),
    files: z
      .array(z.object({ path: z.string().min(1).max(1024), patch: z.string().max(80_000) }))
      .max(200),
    skippedFiles: z
      .array(z.object({ path: z.string(), reason: z.unknown() }))
      .max(500)
      .optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const totalPatchChars = val.files.reduce((sum, f) => sum + f.patch.length, 0);
    if (totalPatchChars > 1_000_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Total payload exceeds 1MB",
      });
    }
  });

async function evaluateWithAi(
  specs: Array<{ id: string; name: string; severity: string; description: string }>,
  files: FileSpec[]
): Promise<LocalScanViolation[]> {
  const proxyUrl = process.env.LITELLM_PROXY_URL ?? "http://localhost:4000";
  const masterKey = process.env.LITELLM_MASTER_KEY;
  if (!masterKey) throw new Error("LITELLM_MASTER_KEY not configured");

  const res = await fetch(`${proxyUrl}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${masterKey}` },
    body: JSON.stringify({
      model: process.env.LITELLM_MODEL ?? "gpt-4o-mini",
      temperature: 0,
      messages: [
        {
          role: "system",
          content:
            'You enforce a software team\'s guardrails on code diffs. Respond ONLY with JSON: {"violations":[{"file":"<path>","line":<number|null>,"message":"<why>","severity":"info"|"warning"|"strict"}]} using only the given guardrails and their severities. No markdown fences.',
        },
        {
          role: "user",
          content: JSON.stringify({
            guardrails: specs,
            diff: files
              .map((f) => `--- FILE: ${f.path}\n${f.patch}`)
              .join("\n\n")
              .slice(0, 120_000),
          }),
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`LLM responded ${res.status}`);

  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content ?? "";
  const parsed = JSON.parse(
    content.replace(/^```(?:json)?\s*/m, "").replace(/\s*```\s*$/m, "")
  ) as {
    violations?: { file?: string; line?: number | null; message?: string; severity?: string }[];
  };

  return (parsed.violations ?? [])
    .filter((v) => v.file && v.message)
    .map((v) => ({
      guardrailId: null,
      guardrailName: "AI review",
      severity: SEVERITIES.includes(v.severity as GuardrailSeverityValue)
        ? (v.severity as GuardrailSeverityValue)
        : "warning",
      file: v.file!,
      line: typeof v.line === "number" ? v.line : null,
      message: v.message!,
    }));
}

function heuristicCheck(files: FileSpec[]): LocalScanViolation[] {
  const out: LocalScanViolation[] = [];
  for (const f of files) {
    const added = f.patch.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++"));
    added.forEach((line, i) => {
      for (const label of findSecrets(line)) {
        out.push({
          guardrailId: null,
          guardrailName: `Secret detected (${label})`,
          severity: "strict",
          file: f.path,
          line: i + 1,
          message: `Possible ${label} in added code`,
        });
      }
    });
  }
  return out;
}

function emptyResult(
  scannedFiles: number,
  skippedFiles: LocalScanSkippedFile[]
): LocalScanResponse {
  return {
    engine: "none",
    clean: true,
    summary: { strict: 0, warning: 0, info: 0 },
    violations: [],
    scannedFiles,
    skippedFiles,
  };
}

/**
 * POST /api/v1/scan/local
 * CLI-facing local scan: authenticates via Bearer PAT (or session), checks org
 * membership, loads active org-wide guardrails, evaluates uploaded patches via
 * LiteLLM with a deterministic secret-pattern fallback.
 */
export async function POST(req: Request): Promise<Response> {
  let session: Awaited<ReturnType<typeof requireUser>>;
  try {
    session = await requireUser(req);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return createUnauthorizedResponse(error.message);
    }
    return createUnauthorizedResponse();
  }

  const parsed = scanSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const { orgId, branch, files, skippedFiles } = parsed.data;

  try {
    const role = await getUserOrgRole(session.user.id, orgId);
    if (!role || !hasRequiredRole(role, "viewer")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const rails = await db
      .select()
      .from(guardrails)
      .where(
        and(eq(guardrails.orgId, orgId), eq(guardrails.isActive, true), isNull(guardrails.repoId))
      );
    if (rails.length === 0) {
      return NextResponse.json(
        emptyResult(
          files.length,
          (skippedFiles ?? []).map((s) => ({ path: s.path, reason: String(s.reason) }))
        )
      );
    }

    let violations: LocalScanViolation[];
    let engine: LocalScanResponse["engine"] = "ai";
    try {
      violations = await evaluateWithAi(
        rails.map((g) => ({
          id: g.id,
          name: g.name,
          severity: g.severity,
          description: g.description,
        })),
        files
      );
    } catch (e) {
      console.warn("[/api/v1/scan/local] AI unavailable, falling back to heuristics:", e);
      violations = heuristicCheck(files);
      engine = "heuristic-fallback";
    }

    const result: LocalScanResponse = {
      engine,
      clean: violations.length === 0,
      summary: {
        strict: violations.filter((v) => v.severity === "strict").length,
        warning: violations.filter((v) => v.severity === "warning").length,
        info: violations.filter((v) => v.severity === "info").length,
      },
      violations,
      scannedFiles: files.length,
      skippedFiles: (skippedFiles ?? []).map((s) => ({ path: s.path, reason: String(s.reason) })),
    };

    // Best-effort audit trail; never blocks the scan result.
    try {
      await logGuardrailViolations(
        violations.map((v) => ({
          orgId,
          filePath: v.file,
          message: `[local${branch ? `:${branch}` : ""}] ${v.message}`,
          severity: v.severity,
          metadata: { source: "cli-local-scan", guardrailName: v.guardrailName },
        }))
      );
    } catch (e) {
      console.warn("[/api/v1/scan/local] violation logging failed:", e);
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error("[/api/v1/scan/local]", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
