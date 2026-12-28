import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TestingResultsView } from "./run-review-types";

/** Shows in-progress testing or the latest sandbox lint and test output. */
export function RunReviewTesting({
  status,
  testResults,
}: {
  status: string;
  testResults: TestingResultsView | null;
}) {
  return (
    <>
      {status === "testing" && (
        <Card data-testid="testing-section">
          <CardHeader>
            <CardTitle className="text-base">Testing</CardTitle>
            <CardDescription>Lint and test commands are running in the sandbox…</CardDescription>
          </CardHeader>
        </Card>
      )}

      {(testResults?.lint || testResults?.test) && status !== "testing" && (
        <Card data-testid="testing-section">
          <CardHeader>
            <CardTitle className="text-base">Testing</CardTitle>
            <CardDescription>Latest lint/test runs from this run&apos;s sandbox.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {(["lint", "test"] as const).map((kind) => {
              const r = testResults?.[kind];
              if (!r && kind === "lint" && !testResults?.test) return null;
              return (
                <div key={kind} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                        r?.passed === true
                          ? "bg-emerald-500/15 text-emerald-600"
                          : r?.passed === false
                            ? "bg-destructive/15 text-destructive"
                            : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {kind} {r?.passed === true ? "pass" : r?.passed === false ? "fail" : "n/a"}
                    </span>
                    <span className="text-muted-foreground text-xs capitalize">{kind}</span>
                  </div>
                  {r?.output ? (
                    <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-muted/50 p-2 font-mono text-[11px]">
                      {r.output}
                    </pre>
                  ) : null}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
    </>
  );
}
