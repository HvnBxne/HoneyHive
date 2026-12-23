"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { FiltersMenu } from "@/components/FiltersMenu";
import { GameBreakdownCard } from "@/components/GameBreakdown";
import { SportPageTitle } from "@/components/SportPageTitle";
import { api } from "@/lib/client";
import type { BreakdownFilter, BreakdownsPayload } from "@/lib/breakdown-types";
import { parseLeague } from "@/lib/leagues";
import { noteSport } from "@/lib/traffic-client";
import { useLoad } from "@/lib/use-load";
import { bookQuery } from "@/lib/sportsbooks";
import { usePreferredBook } from "@/lib/use-preferred-book";

const VIEW_OPTIONS = [
  { id: "all", label: "All Games" },
  { id: "divisional", label: "Divisional" },
  { id: "stakes", label: "High Stakes" },
];

function BreakdownsPage() {
  const params = useSearchParams();
  const league = parseLeague(params.get("league"));
  const [view, setView] = useState<BreakdownFilter>("all");
  const book = usePreferredBook();
  const { data, error, loading } = useLoad(`breakdowns:${league}:${book}`, () => api<BreakdownsPayload>(`/api/breakdowns?league=${league}${bookQuery(book)}`));

  useEffect(() => {
    noteSport(league);
  }, [league]);

  const games = useMemo(() => {
    const rows = data?.games ?? [];
    if (view === "divisional") return rows.filter((game) => game.divisional);
    if (view === "stakes") return rows.filter((game) => game.stakes);
    return rows;
  }, [data, view]);

  const viewLabel = VIEW_OPTIONS.find((item) => item.id === view)?.label ?? "All Games";

  return (
    <div className="space-y-4">
      <SportPageTitle
        league={league}
        title="Game Breakdowns"
        subtitle="This week's upcoming matchups, coaching notes, and player props."
      />
      <FiltersMenu
        summary={`Filters · ${viewLabel}`}
        activeCount={Number(view !== "all")}
        sections={[
          {
            id: "view",
            label: "Games",
            value: view,
            options: VIEW_OPTIONS,
            onChange: (id) => setView(id as BreakdownFilter),
          },
        ]}
        onReset={() => {
          setView("all");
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
