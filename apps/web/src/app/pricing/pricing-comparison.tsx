import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

const planColumns = ["Free", "Pro", "Enterprise"];

const comparisonRows = [
  ["Active Repositories", "1", "100", "Unlimited"],
  ["Monthly PR Reviews", "10", "500", "Unlimited"],
  ["Project Brain Chat Queries", "50", "2,000", "Unlimited"],
  ["Deterministic Security Guardrails", "Standard", "Custom Rules", "Custom + On-Prem"],
  ["Real-Time SSE Telemetry", "—", "Included", "Included"],
  ["Personal Access Tokens (PAT)", "Included", "Included", "Included"],
  ["Support Level", "Community", "Priority Email & Discord", "24/7 Dedicated SLA"],
];

/** Displays plan quotas and features in a keyboard-scrollable comparison table. */
export function PricingComparison() {
  return (
    <section aria-labelledby="pricing-comparison-title" className="space-y-4">
      <div className="space-y-2">
        <h2
          id="pricing-comparison-title"
          className="font-heading text-2xl font-semibold tracking-tight sm:text-display"
        >
          Compare Plan Features & Quotas
        </h2>
        <p className="text-sm text-muted-foreground">
          Detailed breakdown of capabilities across all tiers.
        </p>
        <p className="text-sm text-muted-foreground sm:hidden">Scroll to compare all plans.</p>
      </div>

      <div
        role="region"
        aria-labelledby="pricing-comparison-title"
        tabIndex={0}
        className="overflow-x-auto rounded-xl border border-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <div className="min-w-xl">
          <Table className="tabular-nums">
            <TableCaption className="sr-only">DevOrbyx plan features and quotas</TableCaption>
            <TableHeader className="bg-surface">
              <TableRow>
                <TableHead scope="col" className="w-1/3 px-4 text-foreground">
                  Feature
                </TableHead>
                {planColumns.map((plan) => (
                  <TableHead
                    key={plan}
                    scope="col"
                    className={cn(
                      "px-4 text-center text-foreground",
                      plan === "Pro" && "font-semibold"
                    )}
                  >
                    {plan}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {comparisonRows.map(([feature, ...values]) => (
                <TableRow key={feature}>
                  <TableHead
                    scope="row"
                    className="px-4 py-3 leading-snug whitespace-normal text-foreground"
                  >
                    {feature}
                  </TableHead>
                  {values.map((value, index) => (
                    <TableCell
                      key={planColumns[index]}
                      className={cn(
                        "px-4 py-3 text-center leading-snug whitespace-normal",
                        index === 1 && "font-semibold",
                        value === "Included" && "text-success"
                      )}
                    >
                      {value === "Included" && <span aria-hidden="true">✓ </span>}
                      {value === "—" ? (
                        <>
                          <span aria-hidden="true">—</span>
                          <span className="sr-only">Not included</span>
                        </>
                      ) : (
                        value
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </section>
  );
}
