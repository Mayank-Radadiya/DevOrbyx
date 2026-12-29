import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHead,
  TableRow,
  type TableProps,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

/** Gives keyboard users access to the same horizontal scrolling as pointer users. */
export function AuditSettingsTable({ label, className, ...props }: TableProps & { label: string }) {
  return (
    <Table
      {...props}
      aria-label={label}
      className={cn("bg-background", className)}
      render={
        <div
          role="region"
          aria-label={`${label} table scroll area`}
          tabIndex={0}
          className="max-w-full rounded-xl border border-hairline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        />
      }
    />
  );
}

/** Keeps table columns and row spacing stable while the data loads. */
export function AuditSettingsTableSkeleton({
  columns,
  label,
  withToolbar = false,
}: {
  columns: readonly string[];
  label: string;
  withToolbar?: boolean;
}) {
  return (
    <div className="min-w-0">
      <span className="sr-only" role="status">
        {label}
      </span>
      {withToolbar && (
        <div aria-hidden="true" className="mb-4 flex items-center justify-between gap-3">
          <Skeleton className="h-4 w-32 bg-background motion-reduce:animate-none" />
          <Skeleton className="h-8 w-32 bg-background motion-reduce:animate-none" />
        </div>
      )}
      <AuditSettingsTable aria-busy="true" label={label}>
        <TableHeader className="bg-surface">
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column} scope="col">
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: 3 }, (_, index) => (
            <TableRow key={index} aria-hidden="true">
              {columns.map((column) => (
                <TableCell key={column}>
                  <Skeleton className="h-5 min-w-12 bg-muted motion-reduce:animate-none" />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </AuditSettingsTable>
    </div>
  );
}

export const AUDIT_LOG_COLUMNS = ["Timestamp", "Actor", "Action", "Target", "Details"];
export const AUDIT_PREVIEW_COLUMNS = [
  "Authorizer",
  "Plan summary",
  "Changed",
  "Cost",
  "Outcome",
  "Timestamp",
];
export const AUDIT_STREAMING_COLUMNS = [
  "Provider",
  "Endpoint Ingest URL",
  "Auth Token",
  "Status",
  "Configured",
  "Actions",
];
export const WEBHOOK_COLUMNS = ["Payload URL", "Events", "Created", "Actions"];
