import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDoraMetrics, parseUtcDate } from "@/lib/dora";
import { withRole } from "@/lib/api-middlewares";

export const dynamic = "force-dynamic";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Must be YYYY-MM-DD");

const querySchema = z
  .object({
    days: z
      .string()
      .optional()
      .transform((val) => (val !== undefined ? parseInt(val, 10) : undefined))
      .pipe(z.number().int().min(1).max(365).optional()),
    startDate: isoDate.optional(),
    endDate: isoDate.optional(),
    repoId: z.string().uuid("Invalid repoId UUID format").optional(),
  })
  .refine(
    (data) => {
      if (!data.startDate || !data.endDate) return true;
      return data.startDate <= data.endDate;
    },
    { message: "startDate must be on or before endDate", path: ["endDate"] }
  );

function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * GET /api/orgs/[orgId]/analytics/dora
 *
 * DORA metrics endpoint (Deployment Frequency, Lead Time, Change Failure Rate, MTTR).
 * Protected by withRole('maintainer').
 *
 * Query Parameters:
 * - days:      number between 1 and 365. Defaults to 30.
 * - startDate: YYYY-MM-DD inclusive (UTC). Overrides days if provided.
 * - endDate:   YYYY-MM-DD inclusive (UTC).
 * - repoId:    UUID string (optional filter).
 *
 * Returns Recharts-ready time series plus aggregate KPIs and recent incidents:
 * {
 *   timeSeries: [...],
 *   summary: { totalDeployments, avgDailyDeployments, medianLeadTimeMinutes, changeFailureRate, meanTimeToRecoveryMinutes, ... },
 *   recentIncidents: [...]
 * }
 */
export const GET = withRole("maintainer", async (req: NextRequest, { orgId }) => {
  const { searchParams } = new URL(req.url);

  const rawParams = {
    days: searchParams.get("days") ?? undefined,
    startDate: searchParams.get("startDate") ?? undefined,
    endDate: searchParams.get("endDate") ?? undefined,
    repoId: searchParams.get("repoId") ?? undefined,
  };

  const parseResult = querySchema.safeParse(rawParams);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Invalid query parameters",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { days, startDate: customStart, endDate: customEnd, repoId } = parseResult.data;

  let startDateStr: string;
  let endDateStr: string;

  if (customStart && customEnd) {
    startDateStr = customStart;
    endDateStr = customEnd;
  } else if (customStart && !customEnd) {
    startDateStr = customStart;
    endDateStr = formatIsoDate(new Date());
  } else if (!customStart && customEnd) {
    endDateStr = customEnd;
    const parsedEnd = parseUtcDate(customEnd) || new Date();
    const computedStart = new Date(parsedEnd);
    computedStart.setUTCDate(computedStart.getUTCDate() - ((days || 30) - 1));
    startDateStr = formatIsoDate(computedStart);
  } else {
    // Default or days parameter
    const windowDays = days || 30;
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    endDateStr = formatIsoDate(today);

    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - (windowDays - 1));
    startDateStr = formatIsoDate(start);
  }

  // Reject real-calendar-date violations (e.g. 2026-02-31)
  if (!parseUtcDate(startDateStr) || !parseUtcDate(endDateStr)) {
    return NextResponse.json(
      {
        error: "Invalid query parameters",
        details: {
          startDate: !parseUtcDate(startDateStr) ? ["Invalid calendar date"] : undefined,
          endDate: !parseUtcDate(endDateStr) ? ["Invalid calendar date"] : undefined,
        },
      },
      { status: 400 }
    );
  }

  try {
    const result = await getDoraMetrics(orgId, startDateStr, endDateStr, repoId);
    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve DORA analytics",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
