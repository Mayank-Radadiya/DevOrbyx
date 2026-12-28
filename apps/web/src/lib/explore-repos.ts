import { and, count, desc, eq, ilike, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, issues, repos } from "@/db";
import { SOLVABILITY_SCORES, type SolvabilityScore } from "./solvability";

const PAGE_SIZE = 50;
const cursorSchema = z.tuple([
  z
    .string()
    .datetime({ precision: 6 })
    .refine((value) => !value.startsWith("0000-")),
  z.string().uuid(),
]);
const score = sql`${issues.aiSolvability} ->> 'score'`;

function countScore(value: SolvabilityScore) {
  return sql<number>`count(${issues.id}) filter (where ${score} = ${value})`.mapWith(Number);
}

type ExploreSearchParams = Record<string, string | string[] | undefined>;

/** Queries one page of public repositories with counts of all their open issues. */
export async function listExploreRepos(params: ExploreSearchParams) {
  const query =
    typeof params.q === "string" ? params.q.slice(0, 100).replaceAll("\0", "").trim() : "";
  const difficulty = params.difficulty === "high" ? "high" : "all";
  const cursor =
    typeof params.cursor === "string" && params.cursor.length === 64
      ? cursorSchema.safeParse(params.cursor.split(","))
      : null;
  // PostgreSQL ILIKE uses a backslash escape. Bind the escaped pattern as a parameter.
  const pattern = query ? `%${query.replace(/[%_\\]/g, "\\$&")}%` : undefined;
  const [highScore, mediumScore, lowScore] = SOLVABILITY_SCORES;
  const high = countScore(highScore);

  const rows = await db
    .select({
      id: repos.id,
      fullName: repos.fullName,
      isSponsored: repos.isSponsored,
      // JS Dates round to milliseconds. Keep the precision of the key used in ORDER BY.
      updatedAt: sql<string>`to_char(
        ${repos.updatedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      )`,
      openCount: count(issues.id),
      high,
      medium: countScore(mediumScore),
      low: countScore(lowScore),
      unscored: sql<number>`count(${issues.id}) filter (
        where (${inArray(score, SOLVABILITY_SCORES)})
        is not true
      )`.mapWith(Number),
    })
    .from(repos)
    .leftJoin(issues, and(eq(issues.repoId, repos.id), eq(issues.state, "open")))
    .where(
      and(
        eq(repos.isActive, true),
        eq(repos.isPrivate, false),
        pattern ? ilike(repos.fullName, pattern) : undefined,
        cursor?.success
          ? sql`(${repos.updatedAt}, ${repos.id}) < (${cursor.data[0]}::timestamptz, ${cursor.data[1]}::uuid)`
          : undefined
      )
    )
    .groupBy(repos.id)
    .having(difficulty === "high" ? sql`${high} > 0` : undefined)
    .orderBy(desc(repos.updatedAt), desc(repos.id))
    .limit(PAGE_SIZE + 1);

  const page = rows.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    query,
    difficulty,
    cards: page.map(({ id, fullName, isSponsored, openCount, high, medium, low, unscored }) => ({
      id,
      fullName,
      isSponsored,
      openCount,
      solvable: high + medium + low,
      breakdown: { high, medium, low, unscored },
    })),
    nextCursor: rows.length > PAGE_SIZE && last ? `${last.updatedAt},${last.id}` : null,
  };
}
