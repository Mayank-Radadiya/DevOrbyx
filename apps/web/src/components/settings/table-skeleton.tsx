import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const TABLE_SKELETON_ROWS = 5;

/**
 * Task 86 — Suspense fallback for settings data tables. Built from the real
 * table primitives so header/row dimensions match the loaded tables exactly.
 */
export function TableSkeleton({
  columns = 5,
  rows = TABLE_SKELETON_ROWS,
}: {
  columns?: number;
  rows?: number;
}) {
  return (
    <Table aria-busy="true" aria-label="Loading table">
      <TableHeader>
        <TableRow>
          {Array.from({ length: columns }).map((_, i) => (
            <TableHead key={i}>
              <Skeleton className="h-4 w-20" />
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {Array.from({ length: rows }).map((_, row) => (
          <TableRow key={row}>
            {Array.from({ length: columns }).map((_, col) => (
              <TableCell key={col}>
                <Skeleton className={col === 0 ? "h-3.5 w-28" : "h-3.5 w-full max-w-32"} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
