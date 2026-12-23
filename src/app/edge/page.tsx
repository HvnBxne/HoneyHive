"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { ProvenanceBadge } from "@/components/Badges";
import { BetSlipHint } from "@/components/BetSlipHint";
import { ParlayButton } from "@/components/ParlayButton";
import { PregameLock } from "@/components/PregameLock";
import { TermLabel } from "@/components/InfoTip";
import { MissingBookNote, SportsbookFilter } from "@/components/SportsbookFilter";
import { SportPageTitle } from "@/components/SportPageTitle";
import { api } from "@/lib/client";
import { lockedGameForMatchup } from "@/lib/game-lock";
import { formatOdds } from "@/lib/http";
import { parseLeague } from "@/lib/leagues";
import { eventIdFromHref } from "@/lib/pick-legs";
import { noteSport } from "@/lib/traffic-client";
import { useLoad } from "@/lib/use-load";
import { bookDisplayName, bookQuery, savePreferredBook } from "@/lib/sportsbooks";
import { usePreferredBook } from "@/lib/use-preferred-book";
import type { EdgeRow, Game } from "@/lib/types";

function EdgeInner() {
  const params = useSearchParams();
  const league = parseLeague(params.get("league"));
  const book = usePreferredBook();
  const { data, loading } = useLoad(`edge:${league}:${book}`, () => api<{ rows: EdgeRow[] }>(`/api/edge?league=${league}${bookQuery(book)}`));
  const board = useLoad(`edge-locks:${league}:${book}`, () => api<{ games: Game[] }>(`/api/scoreboard?league=${league}&splits=0${bookQuery(book)}`));
  const rows = data?.rows ?? [];
  const games = board.data?.games ?? [];

  useEffect(() => {
    noteSport(league);
  }, [league]);

  return (
    <div className="space-y-4">
      <SportPageTitle
        league={league}
        title="Real Value"
        subtitle="True Fair Odds come from the DraftKings moneyline after the sportsbook fee is removed. Value Edge is how much better the listed price is than those true fair odds. HoneyHive math only. No bets are placed."
      />
      <SportsbookFilter />
      <BetSlipHint />
      {league === "mlb" && (
        <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
          MLB live moneylines are paused for the offseason. Research last-season logs from Lines.
        </div>
      )}
      {loading && <div className="text-sm text-muted">Loading value edges…</div>}
      <p className="text-xs text-muted md:hidden">Swipe the table sideways to see implied chance, true fair chance, and value edge.</p>
      <div className="overflow-x-auto rounded-2xl border border-white/5">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-surface-2 text-xs tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">Game</th>
              <th className="px-3 py-2">Side</th>
              <th className="px-3 py-2">Price</th>
              <th className="px-3 py-2">
                <TermLabel term="implied">Implied chance</TermLabel>
              </th>
              <th className="px-3 py-2">
                <TermLabel term="trueFairOdds">True fair chance</TermLabel>
              </th>
              <th className="px-3 py-2">
                <TermLabel term="valueEdge">Value Edge</TermLabel>
              </th>
              <th className="px-3 py-2">Parlay</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const locked = lockedGameForMatchup(games, row.label, eventIdFromHref(row.href));
              return (
              <tr key={row.id} className="border-t border-white/5 bg-surface">
                <td className="px-3 py-2">
                  <Link href={row.href} className="hover:text-gold">
                    {row.label}
                  </Link>
                  <div>
                    <ProvenanceBadge provenance={row.provenance} />
                  </div>
                </td>
                <td className="px-3 py-2">{row.side}</td>
                <td className="px-3 py-2 tabular">{formatOdds(row.price)}</td>
                <td className="px-3 py-2 tabular">{row.implied.toFixed(1)}%</td>
                <td className="px-3 py-2 tabular">{row.fair.toFixed(1)}%</td>
                <td className={`px-3 py-2 tabular ${row.edge >= 0 ? "text-hit" : "text-miss"}`}>{row.edge.toFixed(2)}%</td>
                <td className="px-3 py-2">
                  {locked ? (
                    <PregameLock
                      statusState={locked.statusState}
                      completed={locked.completed}
                      league={locked.league}
                      eventId={locked.id}
                    />
                  ) : (
                    <ParlayButton
                      compact
                      leg={{
                        id: row.id,
                        league: row.league,
                        kind: "moneyline",
                        title: row.label,
                        matchup: row.label,
                        selection: `${row.side} ML`,
                        odds: row.price,
                        href: row.href,
                        eventId: eventIdFromHref(row.href),
                        side: row.side,
                      }}
                    />
                  )}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!loading && !rows.length && league !== "mlb" && book === "all" && (
        <div className="rounded-2xl bg-surface p-6 text-sm text-muted">No moneylines are posted for this league right now.</div>
      )}
      {!loading && !rows.length && book !== "all" && (
        <MissingBookNote bookName={bookDisplayName(book)} noun="value-edge picks" onShowAll={() => savePreferredBook("all")} />
      )}
    </div>
  );
}

export default function EdgePage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading value edges…</div>}>
      <EdgeInner />
    </Suspense>
  );
}
