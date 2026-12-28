import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { TestingResultsView } from "./run-review-types";

/** Shows in-progress testing or the latest sandbox lint and test output. */
export function RunReviewTesting({
  status,
  testResults,
}: {
  status: string;
  testResults: TestingResultsView | null;
}) {
  const testing = status === "testing";
  if (!testing && !testResults?.lint && !testResults?.test) return null;

  return (
    <Card data-testid="testing-section" aria-busy={testing || undefined}>
      <CardHeader className="p-4 sm:p-6">
        <h2 className="text-base font-semibold">Testing</h2>
        <CardDescription>
          {testing
            ? "Lint and test commands are running in the sandbox…"
            : "Latest lint/test runs from this run’s sandbox."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 px-4 pb-4 sm:px-6 sm:pb-6">
        {testing ? (
          <Skeleton aria-hidden="true" className="h-16 motion-reduce:animate-none" />
        ) : (
          (["lint", "test"] as const).map((kind) => {
            const result = testResults?.[kind];
            return (
              <div key={kind} className="min-w-0 space-y-2">
                <Badge
                  variant={
                    result?.passed === true
                      ? "success"
                      : result?.passed === false
                        ? "error"
                        : "secondary"
                  }
                >
                  {kind}{" "}
                  {result?.passed === true ? "pass" : result?.passed === false ? "fail" : "n/a"}
                </Badge>
                {result?.output && (
                  <pre
                    role="region"
                    aria-label={`${kind} output`}
                    tabIndex={0}
                    className="max-h-48 max-w-full overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-xs text-foreground tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {result.output}
                  </pre>
                )}
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
