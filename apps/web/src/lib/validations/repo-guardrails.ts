import { z } from "zod";

/**
 * Task 72/73 — repo-scoped execution guardrails (No-Go Zones + Blast Radius).
 * Distinct from org-level "Custom Guardrails" feature (validations/guardrail.ts),
 * which governs PR-review rule severities at org scope.
 */

/**
 * Glob sanity validation for No-Go Zone patterns. Patterns are matched later
 * (Gate A, Python fnmatch semantics), so here we only reject patterns that are
 * syntactically broken and would silently match nothing — a silent no-op on a
 * guardrail fails open, which is unacceptable.
 */
export function isValidGlobPattern(pattern: string): boolean {
  if (!pattern || pattern.length > 500) return false;
  if (pattern.includes("//")) return false;

  // Balanced groups: {}, [], ()
  const pairs: Record<string, string> = { "}": "{", "]": "[", ")": "(" };
  const stack: string[] = [];
  for (const ch of pattern) {
    if ("{[(".includes(ch)) stack.push(ch);
    else if ("}])".includes(ch)) {
      if (stack.pop() !== pairs[ch]) return false;
    }
  }
  if (stack.length > 0) return false;

  // Empty alternatives inside groups are typos: "{,x}", "x,}", "[,a]", "a,]"
  if (/[{[(]\s*,|,\s*[\]})]/.test(pattern)) return false;
  if (/,,/.test(pattern)) return false;
  if (/\{\s*\}|\[\s*\]|\(\s*\)/.test(pattern)) return false;

  return true;
}

export const createNoGoZoneSchema = z.object({
  filePattern: z.string().trim().min(1).max(500).refine(isValidGlobPattern, {
    message: "Invalid glob pattern (check balanced {} [] () groups and non-empty alternatives)",
  }),
  reason: z.string().trim().max(1000).optional(),
});

// Task 73: partial updates supported — omit a field to leave it unchanged;
// send null to clear a limit ("no limit"). Both-null clears all caps.
export const upsertBlastRadiusSchema = z.object({
  maxFilesChanged: z.number().int().positive().max(10000).nullable().optional(),
  maxLinesChanged: z.number().int().positive().max(1000000).nullable().optional(),
});

export type CreateNoGoZoneInput = z.infer<typeof createNoGoZoneSchema>;
export type UpsertBlastRadiusInput = z.infer<typeof upsertBlastRadiusSchema>;
