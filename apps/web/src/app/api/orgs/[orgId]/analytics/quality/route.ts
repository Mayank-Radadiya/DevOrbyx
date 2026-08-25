import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getQualityMetrics } from "@/lib/quality";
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
    includeBots: z
      .enum(["true", "false"])
      .default("false")
      .transform((val) => val === "true"),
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
 * GET /api/orgs/[orgId]/analytics/quality
 *
 * Code quality & tech-debt analytics endpoint (PR size, review turnaround,
 * revert churn). Protected by withRole('maintainer').
 *
 * Query Parameters:
 * - days:       number between 1 and 365. Defaults to 30.
 * - startDate:  YYYY-MM-DD inclusive (UTC). Overrides days if provided.
 * - endDate:    YYYY-MM-DD inclusive (UTC).
 * - includeBots: "true" to include bot-authored PRs. Defaults to false.
 */
export const GET = withRole("maintainer", async (req: NextRequest, { orgId }) => {
  const { searchParams } = new URL(req.url);

  const parseResult = querySchema.safeParse({
    days: searchParams.get("days") ?? undefined,
    startDate: searchParams.get("startDate") ?? undefined,
    endDate: searchParams.get("endDate") ?? undefined,
    includeBots: searchParams.get("includeBots") ?? undefined,
  });

  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Invalid query parameters",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { days, startDate: customStart, endDate: customEnd, includeBots } = parseResult.data;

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
    const start = new Date(`${customEnd}T00:00:00.000Z`);
    start.setUTCDate(start.getUTCDate() - ((days || 30) - 1));
    startDateStr = formatIsoDate(start);
  } else {
    const windowDays = days || 30;
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    endDateStr = formatIsoDate(today);
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - (windowDays - 1));
    startDateStr = formatIsoDate(start);
  }

  try {
    const result = await getQualityMetrics({
      orgId,
      startDate: startDateStr,
      endDate: endDateStr,
      includeBots,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve code quality analytics",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
