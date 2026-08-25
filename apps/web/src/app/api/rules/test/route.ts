import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/auth";

const testRulePayloadSchema = z.object({
  pattern: z.string().min(1, "Regex pattern is required").max(1024, "Regex pattern too long"),
  text: z.string().max(100000, "Sample text exceeds 100KB limit"),
  flags: z.string().optional().default("g"),
});

export interface MatchHighlight {
  match: string;
  index: number;
  length: number;
  line: number;
  column: number;
}

const MAX_EXECUTION_TIME_MS = 800; // 800ms ReDoS guard limit
const MAX_MATCHES_LIMIT = 200; // Cap total matches to prevent UI slowdowns

/**
 * POST /api/rules/test — Regex sandbox evaluator for the Rule Builder UI (Task 132).
 *
 * Tests a candidate regex pattern against user-provided sample text with ReDoS timeout protection.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized: Please sign in." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = testRulePayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { valid: false, error: parsed.error.issues[0]?.message || "Validation failed" },
      { status: 400 }
    );
  }

  const { pattern, text, flags } = parsed.data;

  // 1. Compile RegExp to validate syntax
  let regex: RegExp;
  try {
    // Ensure 'g' flag is present for finditer-like matching
    const combinedFlags = flags.includes("g") ? flags : `${flags}g`;
    regex = new RegExp(pattern, combinedFlags);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Invalid regular expression pattern";
    return NextResponse.json({
      valid: false,
      error: errorMsg,
      matches: [],
      count: 0,
    });
  }

  // 2. Safe execution loop with ReDoS timestamp timeout guard
  const matches: MatchHighlight[] = [];
  const startTime = Date.now();
  let match: RegExpExecArray | null = null;
  let hasTimedOut = false;

  try {
    while ((match = regex.exec(text)) !== null) {
      // ReDoS Timeout check
      if (Date.now() - startTime > MAX_EXECUTION_TIME_MS) {
        hasTimedOut = true;
        break;
      }

      const matchStr = match[0];
      const matchIndex = match.index;
      const textUpToIndex = text.slice(0, matchIndex);
      const lineNo = (textUpToIndex.match(/\n/g) || []).length + 1;
      const lastNewlinePos = textUpToIndex.lastIndexOf("\n");
      const colNo = lastNewlinePos === -1 ? matchIndex + 1 : matchIndex - lastNewlinePos;

      matches.push({
        match: matchStr,
        index: matchIndex,
        length: matchStr.length,
        line: lineNo,
        column: colNo,
      });

      // Avoid infinite loops on zero-length matches (e.g., /(?:)/)
      if (match.index === regex.lastIndex) {
        regex.lastIndex++;
      }

      if (matches.length >= MAX_MATCHES_LIMIT) {
        break;
      }
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Execution failed";
    return NextResponse.json({
      valid: false,
      error: errorMsg,
      matches: [],
      count: 0,
    });
  }

  if (hasTimedOut) {
    return NextResponse.json({
      valid: true,
      timedOut: true,
      error: "Regex evaluation timed out (potential catastrophic backtracking / ReDoS).",
      matches,
      count: matches.length,
    });
  }

  return NextResponse.json({
    valid: true,
    timedOut: false,
    matches,
    count: matches.length,
  });
}
