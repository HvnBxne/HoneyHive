"use client";

import { useMemo, useState } from "react";
import { BetSlipHint } from "@/components/BetSlipHint";
import { PickCard } from "@/components/GameOverview";
import { api } from "@/lib/client";
import type { InsightsHubPayload } from "@/lib/insights-hub";
import { noteSport } from "@/lib/traffic-client";
import { usePreferredBook } from "@/lib/use-preferred-book";
import { useLoad } from "@/lib/use-load";
import type { LeagueId, OverviewPick } from "@/lib/types";

const SPORT_PILLS: { id: LeagueId | "all"; label: string }[] = [
  { id: "all", label: "All Sports" },
  { id: "nfl", label: "NFL" },
  { id: "nba", label: "NBA" },
  { id: "mlb", label: "MLB" },
  { id: "ncaaf", label: "NCAAF" },
];

export default function TopPicksPage() {
  const book = usePreferredBook();
  const [sport, setSport] = useState<LeagueId | "all">("all");
  const hub = useLoad(`top-picks:${book}`, () => api<InsightsHubPayload>(`/api/insights-hub?book=${book}`));
  const picks = useMemo(() => {
    const rows = hub.data?.bestPicks ?? [];
    return (sport === "all" ? rows : rows.filter((pick) => pick.league === sport)).slice(0, 12);
  }, [hub.data, sport]);
  const gameById = useMemo(() => new Map((hub.data?.games ?? []).map((game) => [game.id, game])), [hub.data]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Top Picks</h1>
        <p className="mt-1 text-sm text-muted">Highest-rated upcoming game lines and player props, ranked by HoneyHive model hit chance and value.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {SPORT_PILLS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setSport(item.id);
              if (item.id !== "all") noteSport(item.id);
            }}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${sport === item.id ? "bg-gold text-bg" : "bg-surface-2 text-text"}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <BetSlipHint />
      {hub.loading ? <div className="text-sm text-muted">Loading top picks…</div> : null}
      {hub.error ? <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Top picks unavailable. {hub.error}</div> : null}
      {!hub.loading && !picks.length ? (
        <div className="rounded-2xl bg-surface p-4 text-sm text-muted">No ranked picks are ready for this sport yet.</div>
      ) : null}
      <div className="grid gap-3">
        {picks.map((pick: OverviewPick) => (
          <PickCard
            key={pick.id}
            pick={pick}
            game={gameById.get(pick.eventId) ?? null}
            eyebrow={pick.league.toUpperCase()}
          />
        ))}
      </div>
    </div>
  );
}
