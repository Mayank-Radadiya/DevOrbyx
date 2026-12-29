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

/** Reserves table header and row space and supports a parent loading announcement. */
export function TableSkeleton({
  columns = 5,
  rows = TABLE_SKELETON_ROWS,
  announce = true,
}: {
  columns?: number;
  rows?: number;
  announce?: boolean;
}) {
  return (
    <div className="min-w-0 [&_[data-slot=skeleton]]:animate-none">
      {announce && (
        <p role="status" className="sr-only">
          Loading table
        </p>
      )}
      <div
        aria-hidden="true"
        className="overflow-hidden rounded-xl border border-hairline bg-panel"
      >
        <Table className="table-fixed">
          <TableHeader>
            <TableRow className="border-hairline bg-surface">
              {Array.from({ length: columns }, (_, column) => (
                <TableHead key={column}>
                  <Skeleton className="h-3 w-20 max-w-full bg-hairline" />
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: rows }, (_, row) => (
              <TableRow key={row} className="h-12 border-hairline">
                {Array.from({ length: columns }, (_, column) => (
                  <TableCell key={column}>
                    <Skeleton
                      className={column === 0 ? "h-3.5 w-28 max-w-full" : "h-3.5 w-full max-w-32"}
                    />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
