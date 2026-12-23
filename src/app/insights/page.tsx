"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { BetSlipHint } from "@/components/BetSlipHint";
import { PickCard } from "@/components/GameOverview";
import { LivePicksLink } from "@/components/LivePicksLink";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { useAuth } from "@/components/AuthProvider";
import { api, formatWhen } from "@/lib/client";
import { hasFavorites } from "@/lib/favorites";
import type { InsightsHubGame, InsightsHubPayload, InsightsHubPlayer } from "@/lib/insights-hub";
import { noteSport } from "@/lib/traffic-client";
import { usePreferredBook } from "@/lib/use-preferred-book";
import { useLoad } from "@/lib/use-load";
import type { Favorites, LeagueId, OverviewPick } from "@/lib/types";

const SPORT_PILLS: { id: LeagueId | "all"; label: string }[] = [
  { id: "all", label: "All Sports" },
  { id: "nfl", label: "NFL" },
  { id: "nba", label: "NBA" },
  { id: "ncaaf", label: "NCAAF" },
  { id: "mlb", label: "MLB" },
];

function matchesFavorites(
  item: { league: LeagueId; matchup?: string; playerName?: string; homeAbbr?: string; awayAbbr?: string },
  favorites: Favorites,
) {
  const teamHit = favorites.teams.some(
    (team) =>
      team.league === item.league &&
      (team.abbr === item.homeAbbr || team.abbr === item.awayAbbr || (item.matchup ?? "").includes(team.abbr)),
  );
  if (teamHit) return true;
  if (item.playerName && favorites.players.some((player) => player.league === item.league && player.name === item.playerName)) {
    return true;
  }
  const leagueTeams = favorites.teams.some((team) => team.league === item.league);
  const leaguePlayers = favorites.players.some((player) => player.league === item.league);
  return favorites.sports.includes(item.league) && !leagueTeams && !leaguePlayers;
}

function TeamLogo({ src, label }: { src?: string; label: string }) {
  if (!src) return <span className="text-xs font-semibold text-muted">{label}</span>;
  return (
    // ESPN logo URLs come from the cached scoreboard.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="h-5 w-5 object-contain" />
  );
}

function GameCard({ game }: { game: InsightsHubGame }) {
  return (
    <article className="rounded-2xl border border-white/5 bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-gold">{game.league}</span>
            <span className="text-xs tabular-nums text-muted">{formatWhen(game.startUtc)}</span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <TeamLogo src={game.awayLogo} label={game.awayAbbr} />
            <TeamLogo src={game.homeLogo} label={game.homeAbbr} />
            <div className="truncate text-sm font-semibold">{game.matchup}</div>
          </div>
        </div>
        {game.modelHitPct != null ? (
          <span className="shrink-0 rounded-full bg-gold/15 px-2 py-1 text-[11px] font-bold tabular-nums text-honey">
            {Math.round(game.modelHitPct)}% Model Hit
          </span>
        ) : null}
      </div>
      <p className="mt-2 text-sm leading-5 text-muted">{game.summary}</p>
      <Link href={game.href} className="mt-2 inline-flex text-sm font-semibold text-gold">
        Open Game Breakdown
      </Link>
    </article>
  );
}

function PlayerRow({ player }: { player: InsightsHubPlayer }) {
  return (
    <Link href={player.href} className="flex items-center gap-3 rounded-2xl border border-white/5 bg-surface p-3">
      <span className="w-6 shrink-0 text-sm font-bold tabular-nums text-honey">{player.rank}</span>
      <PlayerHeadshot name={player.name} league={player.league} playerId={player.playerId} headshot={player.headshot} size={32} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-semibold">{player.name}</span>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-gold">{player.league}</span>
        </div>
        <div className="mt-0.5 text-xs text-muted">
          {player.team ? `${player.team} · ` : ""}
          {player.statLine}
        </div>
        <div className="text-[11px] text-muted">{player.seasonLabel}</div>
      </div>
    </Link>
  );
}

export default function InsightsPage() {
  const { user, favorites, openAuth } = useAuth();
  const book = usePreferredBook();
  const [sport, setSport] = useState<LeagueId | "all">("all");
  const [forYou, setForYou] = useState(false);
  const hub = useLoad(`insights-hub:${book}`, () => api<InsightsHubPayload>(`/api/insights-hub?book=${book}`));

  const bestPicks = useMemo(() => {
    let rows = hub.data?.bestPicks ?? [];
    if (sport !== "all") rows = rows.filter((pick) => pick.league === sport);
    if (forYou && user && hasFavorites(favorites)) rows = rows.filter((pick) => matchesFavorites(pick, favorites));
    return rows.slice(0, 10);
  }, [hub.data, sport, forYou, user, favorites]);

  const topGames = useMemo(() => {
    let rows = hub.data?.topGames ?? [];
    if (sport !== "all") rows = rows.filter((game) => game.league === sport);
    if (forYou && user && hasFavorites(favorites)) rows = rows.filter((game) => matchesFavorites(game, favorites));
    return rows.slice(0, 8);
  }, [hub.data, sport, forYou, user, favorites]);

  const players = useMemo(() => {
    if (sport === "all") return hub.data?.players ?? [];
    return hub.data?.sportPlayers?.[sport] ?? [];
  }, [hub.data, sport]);

  const gameById = useMemo(() => new Map((hub.data?.games ?? []).map((game) => [game.id, game])), [hub.data]);

  const seasonNote = (hub.data?.seasons ?? [])
    .filter((item) => sport === "all" || item.league === sport)
    .map((item) => `${item.league.toUpperCase()} ${item.label}`)
    .join(" · ");

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Insights</h1>
        <p className="mt-1 text-sm text-muted">Best picks, top games, and season leaders across every active sport.</p>
        <div className="mt-3">
          <LivePicksLink />
        </div>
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
        <button
          type="button"
          onClick={() => setForYou((value) => !value)}
          className={`rounded-full px-3 py-1.5 text-sm font-semibold ${forYou ? "bg-gold text-bg" : "bg-surface-2 text-text"}`}
        >
          For You
        </button>
      </div>
      <BetSlipHint />

      {forYou && !user ? (
        <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
          Sign in to filter Insights to your favorite teams and players.
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => openAuth("signup")} className="rounded-full bg-gold px-4 py-2 text-sm font-semibold text-bg">
              Create Account
            </button>
            <button type="button" onClick={() => openAuth("login")} className="rounded-full bg-surface px-4 py-2 text-sm font-semibold">
              Sign In
            </button>
          </div>
        </div>
      ) : null}
      {forYou && user && !hasFavorites(favorites) ? (
        <div className="rounded-2xl border border-gold/30 bg-gold/10 p-4 text-sm">
          Pick your favorite teams and players so HoneyHive can narrow this feed.
          <div className="mt-3">
            <Link href="/account" className="inline-flex rounded-full bg-gold px-4 py-2 text-sm font-semibold text-bg">
              Choose favorites
            </Link>
          </div>
        </div>
      ) : null}

      {hub.loading ? <div className="text-sm text-muted">Loading all-sports insights…</div> : null}
      {hub.error ? <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Insights unavailable. {hub.error}</div> : null}

      <section className="space-y-3">
        <div>
          <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">Best Picks Across All Sports</h2>
          <p className="mt-1 text-sm text-muted">Upcoming picks ranked by HoneyHive model hit chance and edge.</p>
        </div>
        {!hub.loading && !bestPicks.length ? (
          <div className="rounded-2xl bg-surface p-4 text-sm text-muted">No ranked picks are ready for this filter yet.</div>
        ) : null}
        <div className="grid gap-3">
          {bestPicks.map((pick: OverviewPick) => (
            <PickCard
              key={pick.id}
              pick={pick}
              game={gameById.get(pick.eventId) ?? null}
              eyebrow={pick.league.toUpperCase()}
            />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">Top Games to Bet On Across All Sports</h2>
          <p className="mt-1 text-sm text-muted">Upcoming games ranked by the strongest model edge on the spread, total, or moneyline.</p>
        </div>
        {!hub.loading && !topGames.length ? (
          <div className="rounded-2xl bg-surface p-4 text-sm text-muted">No upcoming games with a model edge are ready for this filter yet.</div>
        ) : null}
        <div className="grid gap-3">
          {topGames.map((game) => (
            <GameCard key={`${game.league}-${game.eventId}`} game={game} />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">Top 10 Players of the Year Across All Sports</h2>
          <p className="mt-1 text-sm text-muted">
            Season leaders from live ESPN stats. {seasonNote || "Season labels appear when the live feeds load."}
          </p>
        </div>
        {!hub.loading && !players.length ? (
          <div className="rounded-2xl bg-surface p-4 text-sm text-muted">Season leaders are unavailable right now.</div>
        ) : null}
        <div className="grid gap-2">
          {players.map((player) => (
            <PlayerRow key={`${player.league}-${player.playerId}-${player.rank}`} player={player} />
          ))}
        </div>
      </section>
    </div>
  );
}
