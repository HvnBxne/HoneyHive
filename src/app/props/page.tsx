"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { BetSlipHint } from "@/components/BetSlipHint";
import { FiltersMenu, LEAGUE_OPTIONS } from "@/components/FiltersMenu";
import { TermLabel } from "@/components/InfoTip";
import { PropBoardList } from "@/components/PropBoardList";
import { api } from "@/lib/client";
import { useLoad } from "@/lib/use-load";
import { bookDisplayName, bookQuery, PREFERRED_BOOKS, savePreferredBook } from "@/lib/sportsbooks";
import { noteSport } from "@/lib/traffic-client";
import { usePreferredBook } from "@/lib/use-preferred-book";
import { MissingBookNote } from "@/components/SportsbookFilter";
import { positionMatchesFilter } from "@/lib/player-stats";
import { PROP_MARKETS, PROP_POSITIONS, PROP_SORTS, sortPropRows, type PropBoardRow, type PropSort } from "@/lib/prop-board";
import type { Game, LeagueId } from "@/lib/types";

function PropsInner() {
  const params = useSearchParams();
  const [league, setLeague] = useState<LeagueId>((params.get("league") as LeagueId) || "nfl");
  const [market, setMarket] = useState(PROP_MARKETS[league][0].key);
  const [q, setQ] = useState(params.get("q") || "");
  const [sort, setSort] = useState<PropSort>("default");
  const [position, setPosition] = useState("All");
  const [analyticsSides, setAnalyticsSides] = useState<Record<string, "over" | "under">>({});
  const book = usePreferredBook();
  useEffect(() => {
    noteSport(league);
  }, [league]);
  const activeMarket = PROP_MARKETS[league].some((m) => m.key === market) ? market : PROP_MARKETS[league][0].key;
  const { data, error, loading } = useLoad(`props:${league}:${activeMarket}:${q}:${book}`, () =>
    api<{ rows: PropBoardRow[]; unavailable: string | null }>(
      `/api/props?league=${league}&market=${activeMarket}&q=${encodeURIComponent(q)}${bookQuery(book)}`,
    ),
  );
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const activePosition = PROP_POSITIONS[league].includes(position) ? position : "All";
  const positionedRows = useMemo(
    () => rows.filter((row) => positionMatchesFilter(league, row.position, activePosition)),
    [rows, league, activePosition],
  );
  const sortedRows = useMemo(() => sortPropRows(positionedRows, sort, analyticsSides), [positionedRows, sort, analyticsSides]);
  const board = useLoad(`prop-locks:${league}`, () => api<{ games: Game[] }>(`/api/scoreboard?league=${league}`));
  const games = board.data?.games ?? [];
  const unavailable = data?.unavailable ?? error ?? null;
  const mlbSearch = useLoad(
    league === "mlb" && q.trim().length >= 2 ? `mlb-players:${q}` : "mlb-players:skip",
    async () => {
      if (league !== "mlb" || q.trim().length < 2) return { hits: [] as { id: string; name: string; league: LeagueId }[] };
      const result = await api<{ hits: { type: string; id: string; title: string; league: LeagueId }[] }>(
        `/api/search?q=${encodeURIComponent(q)}&league=mlb`,
      );
      return {
        hits: result.hits.filter((h) => h.type === "player").map((h) => ({ id: h.id, name: h.title, league: h.league })),
      };
    },
  );
  const playerHits = mlbSearch.data?.hits ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">
          <TermLabel term="prop">Player Props</TermLabel>
        </h1>
        <p className="mt-1 text-sm text-muted">
          Live player lines with hit rates from recent games: Last 5, Last 10, Last 20, Season, and Head-to-Head. Star a player to add them to your favorites.
        </p>
      </div>
      <FiltersMenu
        summary={[
          "Filters",
          league.toUpperCase(),
          PROP_MARKETS[league].find((item) => item.key === activeMarket)?.label,
          activePosition !== "All" ? activePosition : null,
          sort !== "default" ? PROP_SORTS.find((item) => item.key === sort)?.label : null,
          book !== "all" ? bookDisplayName(book) : null,
          q.trim() ? q.trim() : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        activeCount={
          Number(league !== "nfl") +
          Number(activeMarket !== PROP_MARKETS[league][0].key) +
          Number(activePosition !== "All") +
          Number(sort !== "default") +
          Number(book !== "all") +
          Number(Boolean(q.trim()))
        }
        sections={[
          {
            id: "league",
            label: "League",
            value: league,
            options: LEAGUE_OPTIONS,
            onChange: (id) => {
              const next = id as LeagueId;
              setLeague(next);
              setMarket(PROP_MARKETS[next][0].key);
              setPosition("All");
              noteSport(next);
            },
          },
          {
            id: "stat",
            label: "Stat",
            value: activeMarket,
            options: PROP_MARKETS[league].map((item) => ({ id: item.key, label: item.label })),
            onChange: setMarket,
          },
          {
            id: "position",
            label: "Position",
            value: activePosition,
            options: PROP_POSITIONS[league].map((item) => ({ id: item, label: item })),
            onChange: setPosition,
          },
          {
            id: "sort",
            label: "Sort",
            value: sort,
            options: PROP_SORTS.map((item) => ({ id: item.key, label: item.label })),
            onChange: (id) => setSort(id as PropSort),
          },
          {
            id: "sportsbook",
            label: "Sportsbook",
            value: book,
            options: PREFERRED_BOOKS.map((item) => ({ id: item.id, label: item.name })),
            onChange: (id) => savePreferredBook(id as typeof book),
          },
        ]}
        search={{ value: q, onChange: setQ, placeholder: "Filter players or matchups" }}
        onReset={() => {
          setLeague("nfl");
          setMarket(PROP_MARKETS.nfl[0].key);
          setPosition("All");
          setSort("default");
          setQ("");
          savePreferredBook("all");
          noteSport("nfl");
        }}
      />
      <BetSlipHint />
      {league === "mlb" && (
        <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
          MLB is in the offseason, so live prop lines are not posted. Search a player to open 2026 game logs and model reference lines.
          {!!playerHits.length && (
            <div className="mt-2 flex flex-wrap gap-2">
              {playerHits.map((p) => (
                <Link key={p.id} href={`/props/mlb/${p.id}?name=${encodeURIComponent(p.name)}`} className="rounded-full bg-surface px-3 py-1 text-gold">
                  {p.name}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
      {loading && <div className="text-sm text-muted">Loading props and hit rates…</div>}
      {!loading && !unavailable && (
        <p className="text-sm text-muted">
          Showing {sortedRows.length} prop{sortedRows.length === 1 ? "" : "s"}
          {book !== "all" ? ` with a posted ${bookDisplayName(book)} line` : " for the current slate"}.
        </p>
      )}
      {unavailable && <div className="rounded-xl bg-surface p-3 text-sm text-muted">{unavailable}</div>}
      {book !== "all" && !loading && !rows.length && !unavailable && (
        <MissingBookNote bookName={bookDisplayName(book)} noun="player props" onShowAll={() => savePreferredBook("all")} />
      )}
      <PropBoardList
        rows={sortedRows}
        games={games}
        analyticsSides={analyticsSides}
        onAnalyticsSide={(id, side) => setAnalyticsSides((prev) => ({ ...prev, [id]: side }))}
      />
    </div>
  );
}

export default function PropsPage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading props…</div>}>
      <PropsInner />
    </Suspense>
  );
}
