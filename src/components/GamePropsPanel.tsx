"use client";

import { useEffect, useMemo, useState } from "react";
import { FiltersMenu } from "@/components/FiltersMenu";
import { MissingBookNote } from "@/components/SportsbookFilter";
import { PropBoardList } from "@/components/PropBoardList";
import { loadGameProps } from "@/lib/game-props-cache";
import { positionMatchesFilter } from "@/lib/player-stats";
import {
  marketMatchesFilter,
  PROP_MARKETS,
  PROP_POSITIONS,
  PROP_SORTS,
  propBelongsToGame,
  sortPropRows,
  type PropBoardRow,
  type PropSort,
} from "@/lib/prop-board";
import { bookDisplayName, PREFERRED_BOOKS, savePreferredBook } from "@/lib/sportsbooks";
import { usePreferredBook } from "@/lib/use-preferred-book";
import type { GameBreakdown } from "@/lib/breakdown-types";
import type { Game } from "@/lib/types";

function gameFromBreakdown(item: GameBreakdown): Game {
  return {
    id: item.id,
    league: item.league,
    name: item.matchup,
    shortName: item.matchup,
    startUtc: item.startUtc,
    status: item.statusDetail,
    statusState: item.statusState,
    statusDetail: item.statusDetail,
    completed: item.statusState === "post",
    home: { id: "", abbr: item.home.abbr, name: item.home.name, shortName: item.home.name, logo: item.home.logo },
    away: { id: "", abbr: item.away.abbr, name: item.away.name, shortName: item.away.name, logo: item.away.logo },
    provenance: { kind: "LIVE", source: "HoneyHive breakdown" },
  };
}

export function GamePropsPanel({ item }: { item: GameBreakdown }) {
  const league = item.league;
  const book = usePreferredBook();
  const [market, setMarket] = useState("all");
  const [position, setPosition] = useState("All");
  const [sort, setSort] = useState<PropSort>("default");
  const [q, setQ] = useState("");
  const [analyticsSides, setAnalyticsSides] = useState<Record<string, "over" | "under">>({});
  const requestKey = `${league}:${item.id}:${book}`;
  const [loaded, setLoaded] = useState<{ key: string; rows: PropBoardRow[]; unavailable: string | null; error: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadGameProps(league, item.id, book)
      .then((payload) => {
        if (!cancelled) setLoaded({ key: requestKey, rows: payload.rows ?? [], unavailable: payload.unavailable ?? null, error: "" });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoaded({
            key: requestKey,
            rows: [],
            unavailable: null,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [league, item.id, book, requestKey]);

  const loading = loaded?.key !== requestKey;
  const unavailable = loaded?.key === requestKey ? loaded.unavailable : null;
  const error = loaded?.key === requestKey ? loaded.error : "";

  const activeMarket = PROP_MARKETS[league].some((entry) => entry.key === market) ? market : "all";
  const activePosition = PROP_POSITIONS[league].includes(position) ? position : "All";
  const gameRows = useMemo(
    () => (loaded?.key === requestKey ? loaded.rows : []).filter((row) => propBelongsToGame(row, item)),
    [loaded, requestKey, item],
  );
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return gameRows.filter((row) => {
      if (!marketMatchesFilter(row, activeMarket)) return false;
      if (!positionMatchesFilter(league, row.position, activePosition)) return false;
      if (!needle) return true;
      return row.playerName.toLowerCase().includes(needle) || (row.matchup ?? "").toLowerCase().includes(needle);
    });
  }, [gameRows, activeMarket, activePosition, league, q]);
  const sortedRows = useMemo(() => sortPropRows(filtered, sort, analyticsSides), [filtered, sort, analyticsSides]);
  const games = useMemo(() => [gameFromBreakdown(item)], [item]);
  const note = unavailable ?? (error || null);

  return (
    <div className="mt-3 space-y-3">
      <FiltersMenu
        summary={[
          "Filters",
          PROP_MARKETS[league].find((entry) => entry.key === activeMarket)?.label,
          activePosition !== "All" ? activePosition : null,
          sort !== "default" ? PROP_SORTS.find((entry) => entry.key === sort)?.label : null,
          book !== "all" ? bookDisplayName(book) : null,
          q.trim() ? q.trim() : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        activeCount={
          Number(activeMarket !== "all") +
          Number(activePosition !== "All") +
          Number(sort !== "default") +
          Number(book !== "all") +
          Number(Boolean(q.trim()))
        }
        sections={[
          {
            id: "stat",
            label: "Stat",
            value: activeMarket,
            options: PROP_MARKETS[league].map((entry) => ({ id: entry.key, label: entry.label })),
            onChange: setMarket,
          },
          {
            id: "position",
            label: "Position",
            value: activePosition,
            options: PROP_POSITIONS[league].map((entry) => ({ id: entry, label: entry })),
            onChange: setPosition,
          },
          {
            id: "sort",
            label: "Sort",
            value: sort,
            options: PROP_SORTS.map((entry) => ({ id: entry.key, label: entry.label })),
            onChange: (id) => setSort(id as PropSort),
          },
          {
            id: "sportsbook",
            label: "Sportsbook",
            value: book,
            options: PREFERRED_BOOKS.map((entry) => ({ id: entry.id, label: entry.name })),
            onChange: (id) => savePreferredBook(id as typeof book),
          },
        ]}
        search={{ value: q, onChange: setQ, placeholder: "Filter players or matchups" }}
        onReset={() => {
          setMarket("all");
          setPosition("All");
          setSort("default");
          setQ("");
          savePreferredBook("all");
        }}
      />
      {loading ? <div className="text-sm text-muted">Loading props and hit rates…</div> : null}
      {!loading && !note ? (
        <p className="text-sm text-muted">
          Showing {sortedRows.length} prop{sortedRows.length === 1 ? "" : "s"} for {item.matchup}
          {book !== "all" ? ` with a posted ${bookDisplayName(book)} line` : ""}.
        </p>
      ) : null}
      {note ? <div className="rounded-xl bg-surface p-3 text-sm text-muted">{note}</div> : null}
      {book !== "all" && !loading && !gameRows.length && !note ? (
        <MissingBookNote bookName={bookDisplayName(book)} noun="player props" onShowAll={() => savePreferredBook("all")} />
      ) : null}
      {!loading && !note ? (
        <PropBoardList
          rows={sortedRows}
          games={games}
          analyticsSides={analyticsSides}
          onAnalyticsSide={(id, side) => setAnalyticsSides((prev) => ({ ...prev, [id]: side }))}
        />
      ) : null}
    </div>
  );
}
