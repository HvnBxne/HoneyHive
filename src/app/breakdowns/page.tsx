"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { FiltersMenu, LEAGUE_OPTIONS } from "@/components/FiltersMenu";
import { GameBreakdownCard } from "@/components/GameBreakdown";
import { api } from "@/lib/client";
import type { BreakdownFilter, BreakdownsPayload } from "@/lib/breakdown-types";
import type { LeagueId } from "@/lib/types";
import { useLoad } from "@/lib/use-load";
import { bookQuery } from "@/lib/sportsbooks";
import { usePreferredBook } from "@/lib/use-preferred-book";

const VIEW_OPTIONS = [
  { id: "all", label: "All Games" },
  { id: "divisional", label: "Divisional" },
  { id: "stakes", label: "High Stakes" },
];

function leagueFromQuery(value: string | null): LeagueId | "all" {
  return value === "nfl" || value === "nba" || value === "mlb" || value === "ncaaf" ? value : "all";
}

function BreakdownsPage() {
  const params = useSearchParams();
  const [view, setView] = useState<BreakdownFilter>("all");
  const [league, setLeague] = useState<LeagueId | "all">(() => leagueFromQuery(params.get("league")));
  const book = usePreferredBook();
  const { data, error, loading } = useLoad(`breakdowns:${league}:${book}`, () => api<BreakdownsPayload>(`/api/breakdowns?league=${league}${bookQuery(book)}`));

  const games = useMemo(() => {
    const rows = data?.games ?? [];
    if (view === "divisional") return rows.filter((game) => game.divisional);
    if (view === "stakes") return rows.filter((game) => game.stakes);
    return rows;
  }, [data, view]);

  const sport = league === "all" ? "All Sports" : league.toUpperCase();
  const viewLabel = VIEW_OPTIONS.find((item) => item.id === view)?.label ?? "All Games";
  const activeCount = Number(view !== "all") + Number(league !== "all");

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Game Breakdowns</h1>
        <p className="mt-1 text-sm text-muted">
          This week&apos;s upcoming matchups, coaching notes, and player props.
        </p>
      </div>
      <FiltersMenu
        summary={`Filters · ${viewLabel} · ${sport}`}
        activeCount={activeCount}
        sections={[
          {
            id: "view",
            label: "Games",
            value: view,
            options: VIEW_OPTIONS,
            onChange: (id) => setView(id as BreakdownFilter),
          },
          {
            id: "sport",
            label: "Sport",
            value: league,
            options: [{ id: "all", label: "All" }, ...LEAGUE_OPTIONS],
            onChange: (id) => setLeague(id as LeagueId | "all"),
          },
        ]}
        onReset={() => {
          setView("all");
          setLeague("all");
        }}
      />
      {loading ? <div className="text-sm text-muted">Loading game breakdowns…</div> : null}
      {error ? <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Game breakdowns unavailable. {error}</div> : null}
      {!loading && !error && games.length === 0 ? (
        <div className="rounded-2xl border border-white/5 bg-surface p-4 text-sm text-muted">No games match this filter right now.</div>
      ) : null}
      <div className="space-y-3">
        {games.map((game) => (
          <GameBreakdownCard key={`${game.league}-${game.id}`} item={game} />
        ))}
      </div>
    </div>
  );
}

export default function BreakdownsRoute() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading game breakdowns…</div>}>
      <BreakdownsPage />
    </Suspense>
  );
}
