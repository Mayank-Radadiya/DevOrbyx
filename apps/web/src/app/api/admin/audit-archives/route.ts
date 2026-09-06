import { NextResponse } from "next/server";
import { z } from "zod";
import { withSuperAdmin } from "@/lib/auth-utils";
import { archiveKeysForRange, buildArchiveDownloadUrl } from "@/lib/audit-archives";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  org_id: z
    .string()
    .trim()
    .min(1)
    .regex(/^[0-9a-fA-F-]+$/, "Invalid org_id"),
  start_date: z.string().trim(),
  end_date: z.string().trim(),
});

/**
 * GET /api/admin/audit-archives?org_id=...&start_date=YYYY-MM&end_date=YYYY-MM
 *
 * Superadmin/compliance-only endpoint that returns pre-signed S3 download URLs
 * for archived audit/compliance log files covering the requested time range.
 *
 * The archive bucket is immutable (Object Lock / WORM); these URLs let an
 * auditor download historical evidence for SOC 2 Type II. Credentials are
 * read/write-separated: the web tier signs with GetObject-scoped creds only.
 */
export const GET = withSuperAdmin(async (req) => {
  const { searchParams } = new URL(req.url);
  const raw = {
    org_id: searchParams.get("org_id") ?? "",
    start_date: searchParams.get("start_date") ?? "",
    end_date: searchParams.get("end_date") ?? "",
  };

  const parsed = querySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid query parameters", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { org_id, start_date, end_date } = parsed.data;
  const start = new Date(`${start_date}-01T00:00:00.000Z`);
  const end = new Date(`${end_date}-01T00:00:00.000Z`);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return NextResponse.json(
      { error: "start_date and end_date must be in YYYY-MM format" },
      { status: 400 }
    );
  }
  if (start > end) {
    return NextResponse.json(
      { error: "start_date must be on or before end_date" },
      { status: 400 }
    );
  }

  // Bucket not 404 when archiving disabled in local/dev; still let superadmins
  // enumerate what would be available (harmless in dev).
  const keys = archiveKeysForRange(org_id, start, end);
  const archives = keys.map((key) => ({
    key,
    url: buildArchiveDownloadUrl(key),
    expiresInSeconds: Number(process.env.AUDIT_ARCHIVE_PRESIGN_EXPIRES_SECONDS || 86400),
  }));

  return NextResponse.json({
    org_id,
    start_date,
    end_date,
    archives,
  });
});
