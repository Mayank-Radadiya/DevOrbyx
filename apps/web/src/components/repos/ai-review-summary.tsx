import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Loose on purpose: backend may send unknown categories; they bucket to Potential Issue. */
export interface AiReviewFinding {
  category: string;
  message: string;
  file_path?: string;
  line_number?: number;
}

type Finding = AiReviewFinding;

const MAX_ITEMS = 10;

const GROUPS = [
  { key: "style", label: "Style" },
  { key: "convention", label: "Convention" },
  { key: "potential_issue", label: "Potential Issue" },
] as const;

function groupOf(category: string): (typeof GROUPS)[number]["key"] {
  return category === "style" || category === "convention" ? category : "potential_issue";
}

function locationOf(f: Finding): string | null {
  if (!f.file_path) return null;
  return typeof f.line_number === "number" ? `${f.file_path}:${f.line_number}` : f.file_path;
}

/**
 * Task 182 — AI Review card. Presentational only; React escapes all
 * finding text by default (no dangerouslySetInnerHTML anywhere).
 */
export function AiReviewSummary({ findings }: { findings: Finding[] | null | undefined }) {
  const items = Array.isArray(findings) ? findings : [];
  if (items.length === 0) {
    return (
      <Card data-testid="ai-review-section">
        <CardHeader>
          <CardTitle className="text-base">AI Review</CardTitle>
          <CardDescription>Pre-flight style and convention check.</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">No style or convention deviations found.</p>
        </CardContent>
      </Card>
    );
  }
  const visible = items.slice(0, MAX_ITEMS);
  const overflow = items.length - visible.length;
  return (
    <Card data-testid="ai-review-section">
      <CardHeader>
        <CardTitle className="text-base">AI Review</CardTitle>
        <CardDescription>Pre-flight style and convention check.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {GROUPS.map(({ key, label }) => {
          const group = visible.filter((f) => groupOf(f.category) === key);
          if (group.length === 0) return null;
          return (
            <div key={key} className="space-y-1.5">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {`${label} (${group.length})`}
              </p>
              <ul className="space-y-1.5">
                {group.map((f, i) => {
                  const loc = locationOf(f);
                  return (
                    <li
                      // ponytail: index key, list is static render-only
                      key={`${key}-${i}`}
                      className="rounded-lg border border-border/60 p-2.5 text-sm"
                    >
                      <p className="text-foreground">{f.message}</p>
                      {loc && (
                        <p className="mt-1 font-mono text-[11px] text-muted-foreground">{loc}</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        {overflow > 0 && (
          <p className="text-xs text-muted-foreground">{`+${overflow} more — see the PR body.`}</p>
        )}
      </CardContent>
    </Card>
  );
}
