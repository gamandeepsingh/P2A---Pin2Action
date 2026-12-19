import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LeaderboardRow } from "@/lib/map-api";

export function LeaderboardTable({
  title,
  rows,
  keyLabel,
}: {
  title: string;
  rows: LeaderboardRow[];
  keyLabel: string;
}) {
  return (
    <section aria-label={title} className="space-y-2">
      <h2 className="text-lg font-bold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">No reports yet.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{keyLabel}</TableHead>
              <TableHead className="text-right">Open</TableHead>
              <TableHead className="text-right">Resolved</TableHead>
              <TableHead className="text-right">Resolution rate</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell className="font-medium">
                  {r.label}
                  {keyLabel === "Ward" && <span className="text-muted-foreground ml-1 text-xs">({r.corporation})</span>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{r.open}</TableCell>
                <TableCell className="text-right tabular-nums">{r.resolved}</TableCell>
                <TableCell className="text-right tabular-nums">{Math.round(r.resolution_rate * 100)}%</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
