"use client";

import { useMemo, useState } from "react";
import { BetSlipHint } from "@/components/BetSlipHint";
import { PickCard } from "@/components/GameOverview";
import { api } from "@/lib/client";
import type { InsightsHubPayload } from "@/lib/insights-hub";
import { noteSport } from "@/lib/traffic-client";
import { filterTopPicks, rankAllSportsPicks } from "@/lib/top-picks-rank";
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

const SPORT_IDS: LeagueId[] = ["nfl", "nba", "mlb", "ncaaf"];

async function loadLeaguePicks(book: string, league: LeagueId): Promise<InsightsHubPayload> {
  const picks: OverviewPick[] = [];
  let games: InsightsHubPayload["games"] = [];
  let updatedAt = "";
  let cursor = "0";
  for (let step = 0; step < 24 && cursor; step += 1) {
    const path = `/api/insights-hub?book=${encodeURIComponent(book)}&league=${league}&cursor=${encodeURIComponent(cursor)}`;
    const page = await api<InsightsHubPayload>(path).catch(() => api<InsightsHubPayload>(path));
    picks.push(...(page.bestPicks ?? []));
    if (page.games?.length) games = page.games;
    updatedAt = page.updatedAt || updatedAt;
    const next = page.nextCursor || "";
    cursor = next && next !== cursor ? next : "";
  }
  return {
    updatedAt,
    bestPicks: picks,
    topGames: [],
    players: [],
    sportPlayers: { nfl: [], nba: [], ncaaf: [], mlb: [] },
    seasons: [],
    games,
  };
}

async function loadTopPicks(book: string): Promise<InsightsHubPayload> {
  const settled = await Promise.allSettled(SPORT_IDS.map((league) => loadLeaguePicks(book, league)));
  const parts = settled.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  if (!parts.length) {
    const failed = settled.find((result) => result.status === "rejected");
    const message = failed && failed.status === "rejected" && failed.reason instanceof Error ? failed.reason.message : "Try Refresh.";
    throw new Error(message);
  }
  return {
    updatedAt: parts.map((part) => part.updatedAt).sort().at(-1) || "",
    bestPicks: rankAllSportsPicks(
      parts.flatMap((part) => part.bestPicks),
      80,
    ),
    topGames: [],
    players: [],
    sportPlayers: { nfl: [], nba: [], ncaaf: [], mlb: [] },
    seasons: [],
    games: parts.flatMap((part) => part.games),
  };
}

export default function TopPicksPage() {
  const book = usePreferredBook();
  const [sport, setSport] = useState<LeagueId | "all">("all");
  const hub = useLoad(`top-picks:${book}`, () => loadTopPicks(book));
  const picks = useMemo(() => filterTopPicks(hub.data?.bestPicks ?? [], sport, 12), [hub.data, sport]);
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
      {hub.error && !picks.length ? <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Top picks unavailable. {hub.error}</div> : null}
      {!hub.loading && !hub.error && !picks.length ? (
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
