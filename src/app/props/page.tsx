"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { BetSlipHint } from "@/components/BetSlipHint";
import { FiltersMenu } from "@/components/FiltersMenu";
import { GameLinesBoard } from "@/components/GameLinesBoard";
import { PropBoardList } from "@/components/PropBoardList";
import { SportPageTitle } from "@/components/SportPageTitle";
import { api } from "@/lib/client";
import { useLoad } from "@/lib/use-load";
import { bookDisplayName, bookQuery, PREFERRED_BOOKS, savePreferredBook } from "@/lib/sportsbooks";
import { noteSport } from "@/lib/traffic-client";
import { usePreferredBook } from "@/lib/use-preferred-book";
import { MissingBookNote } from "@/components/SportsbookFilter";
import { parseLeague } from "@/lib/leagues";
import { positionMatchesFilter } from "@/lib/player-stats";
import { PROP_MARKETS, PROP_POSITIONS, PROP_SORTS, sortPropRows, type PropBoardRow, type PropSort } from "@/lib/prop-board";
import {
  buildGameLineCards,
  cardHasPostedLines,
  filterGameLineCards,
  LINES_VIEWS,
  sortGameLineCards,
  type LinesView,
} from "@/lib/game-lines";
import type { BreakdownsPayload } from "@/lib/breakdown-types";
import type { Game, LeagueId } from "@/lib/types";

function LinesInner() {
  const params = useSearchParams();
  const league = parseLeague(params.get("league"));
  const [view, setView] = useState<LinesView>("all");
  const [market, setMarket] = useState(PROP_MARKETS[league][0].key);
  const [q, setQ] = useState(params.get("q") || "");
  const [sort, setSort] = useState<PropSort>("default");
  const [position, setPosition] = useState("All");
  const [analyticsSides, setAnalyticsSides] = useState<Record<string, "over" | "under">>({});
  const book = usePreferredBook();
  const showGames = view !== "props";
  const showProps = view !== "games";
  useEffect(() => {
    noteSport(league);
  }, [league]);
  const activeMarket = PROP_MARKETS[league].some((m) => m.key === market) ? market : PROP_MARKETS[league][0].key;
  const { data, error, loading } = useLoad(
    showProps ? `props:${league}:${activeMarket}:${q}:${book}` : "props:skip",
    () =>
      showProps
        ? api<{ rows: PropBoardRow[]; unavailable: string | null }>(
            `/api/props?league=${league}&market=${activeMarket}&q=${encodeURIComponent(q)}${bookQuery(book)}`,
          )
        : Promise.resolve({ rows: [] as PropBoardRow[], unavailable: null }),
  );
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const activePosition = PROP_POSITIONS[league].includes(position) ? position : "All";
  const positionedRows = useMemo(
    () => rows.filter((row) => positionMatchesFilter(league, row.position, activePosition)),
    [rows, league, activePosition],
  );
  const sortedRows = useMemo(() => sortPropRows(positionedRows, sort, analyticsSides), [positionedRows, sort, analyticsSides]);
  const board = useLoad(`lines-board:${league}:${book}`, () =>
    api<{ games: Game[]; researchGames?: Game[]; offseason?: boolean }>(`/api/scoreboard?league=${league}&splits=0${bookQuery(book)}`),
  );
  const breakdowns = useLoad(
    showGames ? `lines-breakdowns:${league}:${book}` : "lines-breakdowns:skip",
    () =>
      showGames
        ? api<BreakdownsPayload>(`/api/breakdowns?league=${league}${bookQuery(book)}`)
        : Promise.resolve({ updatedAt: "", games: [] }),
  );
  const games = useMemo(() => {
    const live = board.data?.games ?? [];
    if (league === "mlb" && board.data?.offseason && board.data.researchGames?.length) return board.data.researchGames;
    return live;
  }, [board.data, league]);
  const gameCards = useMemo(() => {
    const built = buildGameLineCards(games, breakdowns.data?.games ?? []);
    return sortGameLineCards(filterGameLineCards(built, q), sort);
  }, [games, breakdowns.data, q, sort]);
  const unavailable = data?.unavailable ?? error ?? null;
  const mlbSearch = useLoad(
    showProps && league === "mlb" && q.trim().length >= 2 ? `mlb-players:${q}` : "mlb-players:skip",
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
  const postedGameCount = gameCards.filter(cardHasPostedLines).length;

  return (
    <div className="space-y-4">
      <SportPageTitle
        league={league}
        title="Lines"
        subtitle="Game spreads, totals, and moneylines alongside posted player props, with model hit rates and recent history."
      />
      <div className="grid grid-cols-3 gap-1.5">
        {LINES_VIEWS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setView(item.id)}
            className={`min-h-11 rounded-xl px-2 py-2 text-center text-xs font-semibold sm:text-sm ${
              view === item.id ? "bg-gold text-bg" : "bg-surface-2 text-text"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <FiltersMenu
        summary={[
          "Filters",
          LINES_VIEWS.find((item) => item.id === view)?.label,
          showProps ? PROP_MARKETS[league].find((item) => item.key === activeMarket)?.label : null,
          showProps && activePosition !== "All" ? activePosition : null,
          sort !== "default" ? PROP_SORTS.find((item) => item.key === sort)?.label : null,
          book !== "all" ? bookDisplayName(book) : null,
          q.trim() ? q.trim() : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        activeCount={
          Number(view !== "all") +
          Number(showProps && activeMarket !== PROP_MARKETS[league][0].key) +
          Number(showProps && activePosition !== "All") +
          Number(sort !== "default") +
          Number(book !== "all") +
          Number(Boolean(q.trim()))
        }
        sections={[
          ...(showProps
            ? [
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
              ]
            : []),
          {
            id: "sort",
            label: "Sort",
            value: sort,
            options: PROP_SORTS.map((item) => ({
              id: item.key,
              label: item.key === "name" && !showProps ? "Matchup" : item.label,
            })),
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
        search={{ value: q, onChange: setQ, placeholder: showProps ? "Filter teams, players, or matchups" : "Filter teams or matchups" }}
        onReset={() => {
          setView("all");
          setMarket(PROP_MARKETS[league][0].key);
          setPosition("All");
          setSort("default");
          setQ("");
          savePreferredBook("all");
        }}
      />
      <BetSlipHint />
      {league === "mlb" && showProps && (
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
      {showGames ? (
        <section className="space-y-3">
          {view === "all" ? <h2 className="font-[family-name:var(--font-space)] text-lg font-semibold">Game Lines</h2> : null}
          {!board.loading && !breakdowns.loading ? (
            <p className="text-sm text-muted">
              Showing {gameCards.length} game{gameCards.length === 1 ? "" : "s"}
              {book !== "all" ? ` with ${bookDisplayName(book)} lines where posted` : " with spreads, totals, and moneylines"}.
            </p>
          ) : null}
          {book !== "all" && !board.loading && !postedGameCount && (
            <MissingBookNote bookName={bookDisplayName(book)} noun="game lines" onShowAll={() => savePreferredBook("all")} />
          )}
          <GameLinesBoard
            cards={gameCards}
            loading={board.loading}
            error={board.error || null}
          />
        </section>
      ) : null}
      {showProps ? (
        <section className="space-y-3">
          {view === "all" ? <h2 className="font-[family-name:var(--font-space)] text-lg font-semibold">Player Props</h2> : null}
          {loading && <div className="text-sm text-muted">Loading props and hit rates…</div>}
          {!loading && !unavailable && (
            <p className="text-sm text-muted">
              Showing {sortedRows.length} prop{sortedRows.length === 1 ? "" : "s"}
              {book !== "all" ? ` with a posted ${bookDisplayName(book)} line` : " for this week's games"}.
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
        </section>
      ) : null}
    </div>
  );
}

export default function PropsPage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading lines…</div>}>
      <LinesInner />
    </Suspense>
  );
}
