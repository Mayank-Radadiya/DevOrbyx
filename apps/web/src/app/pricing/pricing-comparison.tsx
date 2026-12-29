import type { ReactNode } from "react";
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
export function PricingComparison({ children }: { children?: ReactNode } = {}) {
  return (
    <section aria-labelledby="pricing-comparison-title" className="space-y-4">
      <div className="space-y-2">
        <h2
          id="pricing-comparison-title"
          className="text-title font-medium tracking-tight text-balance sm:text-display sm:tracking-display"
        >
          Compare Plan Features & Quotas
        </h2>
        <p className="text-ui text-text-muted">
          Detailed breakdown of capabilities across all tiers.
        </p>
        {!children && (
          <p className="text-ui text-text-muted sm:hidden">Scroll to compare all plans.</p>
        )}
      </div>

      {children ?? (
        <div
          role="region"
          aria-labelledby="pricing-comparison-title"
          tabIndex={0}
          className="overflow-x-auto rounded-xl border border-hairline bg-panel focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <div className="min-w-xl">
            <Table className="tabular-nums">
              <TableCaption className="sr-only">DevOrbyx plan features and quotas</TableCaption>
              <TableHeader className="bg-surface">
                <TableRow>
                  <TableHead scope="col" className="w-1/3 px-4 text-text">
                    Feature
                  </TableHead>
                  {planColumns.map((plan) => (
                    <TableHead
                      key={plan}
                      scope="col"
                      className={cn("px-4 text-center text-text", plan === "Pro" && "font-medium")}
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
                      className="px-4 py-3 leading-snug whitespace-normal text-text"
                    >
                      {feature}
                    </TableHead>
                    {values.map((value, index) => (
                      <TableCell
                        key={planColumns[index]}
                        className={cn(
                          "px-4 py-3 text-center leading-snug whitespace-normal",
                          index === 1 && "font-medium",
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
      )}
    </section>
  );
}
