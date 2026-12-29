import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/** Keeps spend amounts visible as repository and run names wrap on narrow screens. */
export function CostBreakdown({
  id,
  title,
  nameHeading,
  rows,
}: {
  id: string;
  title: string;
  nameHeading: string;
  rows: { id: string; name: string | null; spend: number }[];
}) {
  return (
    <Card variant="outline" className="min-w-0">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id={id}>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 sm:px-6">
        {rows.length === 0 ? (
          <EmptyState title="No spend recorded." heading="h3" />
        ) : (
          <Table aria-labelledby={id} className="table-fixed">
            <TableHeader>
              <TableRow className="border-hairline">
                <TableHead scope="col" className="px-1">
                  {nameHeading}
                </TableHead>
                <TableHead scope="col" className="w-[45%] px-1 text-right">
                  Spend (USD)
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ id, name, spend }) => (
                <TableRow key={id} className="border-hairline">
                  <TableCell className="px-1 leading-normal wrap-anywhere whitespace-normal">
                    {name}
                  </TableCell>
                  <TableCell className="px-1 text-right leading-normal break-all whitespace-normal tabular-nums">
                    ${spend.toFixed(6)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
