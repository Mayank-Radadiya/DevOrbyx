"use client";

import type React from "react";
// Screen-reader-only label helper (matches Tailwind v4 base-ui conventions).
import { cn } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface ColumnDef<T> {
  key: string;
  header: React.ReactNode;
  accessor: (row: T) => React.ReactNode;
  className?: string;
}

export interface DataTableProps<T> {
  columns: ColumnDef<T>[];
  data: T[];
  /** Unique row key; defaults to `id`. */
  getRowKey?: (row: T, index: number) => React.Key;
  /** Optional caption shown below the table (accessibility). */
  caption?: string;
  emptyMessage?: string;
  className?: string;
}

// ponytail: declarative filter/sort/pagination shell only. @tanstack/react-table
// is NOT installed; this covers a presentational grid. Add the real headless
// table when data actually flows through (issue list, notification list).
export function DataTable<T>({
  columns,
  data,
  getRowKey,
  caption,
  emptyMessage = "No results.",
  className,
}: DataTableProps<T>): React.ReactElement {
  return (
    <Table className={className}>
      {caption ? <caption>{caption}</caption> : null}
      <TableHeader>
        <TableRow>
          {columns.map((column) => (
            <TableHead key={column.key} className={column.className}>
              {column.header}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.length === 0 ? (
          <TableRow>
            <TableCell colSpan={columns.length} className="h-24 text-center text-muted-foreground">
              {emptyMessage}
            </TableCell>
          </TableRow>
        ) : (
          data.map((row, index) => (
            <TableRow key={getRowKey?.(row, index) ?? (row as { id?: React.Key }).id ?? index}>
              {columns.map((column) => (
                <TableCell key={column.key} className={column.className}>
                  {column.accessor(row)}
                </TableCell>
              ))}
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}

// Re-export the base table pieces so callers can build custom tables without a
// second import path.
export {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function classNames(...input: (string | false | null | undefined)[]): string {
  return cn(input);
}
