import type { AskColumn, AskRow } from "@/lib/ask-types";
import type { LeagueId } from "@/lib/types";
import { PlayerHeadshot } from "./PlayerHeadshot";

export function StatTable({
  columns,
  rows,
  average,
  total,
  league = "nfl",
}: {
  columns: AskColumn[];
  rows: AskRow[];
  average?: Record<string, string>;
  total?: Record<string, string>;
  league?: LeagueId;
}) {
  if (!columns.length || !rows.length) return null;
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/10 bg-surface">
      <table className="min-w-full text-left text-sm">
        <thead className="text-[11px] uppercase tracking-wider text-muted">
          <tr>
            <th className="sticky left-0 bg-surface px-3 py-2 font-medium">Name</th>
            {columns.map((column) => (
              <th key={column.key} className="whitespace-nowrap px-3 py-2 font-medium tabular-nums">
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-white/5">
              <td className="sticky left-0 bg-surface px-3 py-2">
                <div className="flex items-center gap-2">
                  {row.kind === "player" || row.headshot || row.playerId ? (
                    <PlayerHeadshot name={row.label} league={league} playerId={row.playerId ?? row.id} headshot={row.headshot} />
                  ) : row.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={row.logo} alt="" className="h-5 w-5 object-contain" />
                  ) : null}
                  <div>
                    <div className="font-medium">{row.label}</div>
                    {row.sublabel ? <div className="text-[11px] text-muted">{row.sublabel}</div> : null}
                  </div>
                </div>
              </td>
              {columns.map((column) => (
                <td key={column.key} className="px-3 py-2 tabular-nums">
                  {row.cells[column.key] ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {(average || total) && (
          <tfoot className="border-t border-gold/30 bg-surface-2 text-sm font-semibold">
            {average ? (
              <tr>
                <td className="sticky left-0 bg-surface-2 px-3 py-2">Average</td>
                {columns.map((column) => (
                  <td key={column.key} className="px-3 py-2 tabular-nums">
                    {average[column.key] || "—"}
                  </td>
                ))}
              </tr>
            ) : null}
            {total ? (
              <tr>
                <td className="sticky left-0 bg-surface-2 px-3 py-2">Total</td>
                {columns.map((column) => (
                  <td key={column.key} className="px-3 py-2 tabular-nums">
                    {total[column.key] || "—"}
                  </td>
                ))}
              </tr>
            ) : null}
          </tfoot>
        )}
      </table>
    </div>
  );
}
