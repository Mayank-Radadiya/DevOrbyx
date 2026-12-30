import { Table, type TableProps } from "@/components/ui/table";

interface AdminTableProps extends Omit<TableProps, "render" | "containerProps" | "aria-label"> {
  label: string;
}

/** Keeps wide admin tables scrollable with a named, keyboard-focusable region. */
export function AdminTable({ label, ...props }: AdminTableProps) {
  return (
    <Table
      {...props}
      aria-label={label}
      containerProps={{
        role: "region",
        "aria-label": label,
        tabIndex: 0,
        className:
          "max-w-full rounded-lg focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      }}
    />
  );
}
