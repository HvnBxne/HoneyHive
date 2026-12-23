"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PlayerResearchSheet } from "@/components/PlayerResearchSheet";
import { SportPageTitle } from "@/components/SportPageTitle";
import { TeamPlayfield } from "@/components/TeamPlayfield";
import { api, formatWhen } from "@/lib/client";
import { isLeagueId } from "@/lib/leagues";
import {
  sideCopy,
  type NextUpcomingGame,
  type ResearchSide,
  type RosterPlayer,
  type TeamDirectoryEntry,
} from "@/lib/team-research";
import { noteSport } from "@/lib/traffic-client";
import { useLoad } from "@/lib/use-load";
import type { LeagueId } from "@/lib/types";

type TeamPayload = {
  league: LeagueId;
  team: TeamDirectoryEntry;
  seasonLabel: string;
  offenseStats: { label: string; value: string }[];
  defenseStats: { label: string; value: string }[];
  players: RosterPlayer[];
  nextGame: NextUpcomingGame | null;
};

function NextGameBanner({ game }: { game: NextUpcomingGame | null }) {
  const opponentLabel = game?.opponent.shortName || game?.opponent.name || game?.opponent.abbr || "";
  return (
    <section className="rounded-2xl border border-gold/30 bg-surface p-4">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-honey">Next Upcoming Game</div>
      {game ? (
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <div className="flex min-w-0 items-start gap-3 sm:flex-1 sm:items-center">
            {game.opponent.logo ? (
              // ESPN opponent logos come from the live team schedule feed.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={game.opponent.logo} alt="" width={48} height={48} className="h-12 w-12 shrink-0 object-contain" />
            ) : null}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-muted">{game.home ? "vs." : "@"}</span>
                {game.opponentHref ? (
                  <Link
                    href={game.opponentHref}
                    className="inline-flex min-h-11 max-w-full items-center rounded-full bg-gold px-3 py-1.5 text-sm font-semibold text-bg"
                  >
                    {opponentLabel}
                  </Link>
                ) : (
                  <span className="text-base font-semibold">{opponentLabel}</span>
                )}
              </div>
              <div className="mt-1 text-sm leading-5 text-muted">
                {game.statusState === "in" ? "Live now" : formatWhen(game.startUtc)}
              </div>
            </div>
          </div>
          {game.breakdownHref ? (
            <Link
              href={game.breakdownHref}
              className="inline-flex min-h-11 w-full shrink-0 items-center justify-center rounded-full bg-surface-2 px-3 py-1.5 text-sm font-semibold text-gold sm:w-auto"
            >
              Game Breakdown
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="mt-2 text-sm text-muted">No upcoming game is posted.</div>
      )}
    </section>
  );
}

function TeamResearchBody({ league, teamId }: { league: LeagueId; teamId: string }) {
  const [side, setSide] = useState<ResearchSide>("offense");
  const [playerId, setPlayerId] = useState<string | null>(null);
  const { data, error, loading } = useLoad(`team:${league}:${teamId}`, () =>
    api<TeamPayload>(`/api/team-research?league=${league}&team=${encodeURIComponent(teamId)}`),
  );
  const stats = side === "offense" ? data?.offenseStats ?? [] : data?.defenseStats ?? [];

  useEffect(() => {
    noteSport(league);
  }, [league]);

  return (
    <div className="space-y-4">
      <Link href={`/teams?league=${league}`} className="text-sm font-semibold text-honey">
        ← {league.toUpperCase()} Teams
      </Link>
      <SportPageTitle
        league={league}
        title="Teams"
        subtitle={data?.team ? `${data.team.name}${data.team.record ? ` · ${data.team.record}` : ""}` : "Team research"}
      />
      {data?.team ? (
        <div className="flex items-center gap-3 rounded-2xl bg-surface p-3">
          {data.team.logo ? (
            // ESPN team logos come from the public standings and teams feeds.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={data.team.logo} alt="" width={44} height={44} className="h-11 w-11 object-contain" />
          ) : null}
          <div>
            <div className="text-lg font-semibold">{data.team.name}</div>
            <div className="text-sm text-muted">
              {data.team.abbr}
              {data.seasonLabel ? ` · ${data.seasonLabel} regular season` : ""}
            </div>
          </div>
        </div>
      ) : null}
      {data ? <NextGameBanner game={data.nextGame ?? null} /> : null}
      {loading ? <div className="text-sm text-muted">Loading team research…</div> : null}
      {error ? <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Team research unavailable. {error}</div> : null}
      {data ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {stats.map((stat) => (
              <div key={stat.label} className="rounded-2xl bg-surface px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-muted">{stat.label}</div>
                <div className="text-base font-semibold tabular-nums">{stat.value}</div>
              </div>
            ))}
          </div>
          {!stats.length ? <div className="text-sm text-muted">Team {sideCopy(league, side).toLowerCase()} stats are not posted yet.</div> : null}
          <TeamPlayfield
            league={league}
            side={side}
            players={data.players}
            team={data.team}
            onSide={setSide}
            onPick={(player) => setPlayerId(player.id)}
          />
        </>
      ) : null}
      {playerId ? (
        <PlayerResearchSheet
          league={league}
          playerId={playerId}
          team={data?.team.abbr}
          opponentAbbr={data?.nextGame?.opponent.abbr}
          starter={Boolean(data?.players.find((player) => player.id === playerId)?.starter)}
          onClose={() => setPlayerId(null)}
        />
      ) : null}
    </div>
  );
}

export default function TeamResearchPage() {
  const params = useParams<{ league: string; id: string }>();
  const league = isLeagueId(params.league) ? params.league : "nfl";
  const teamId = params.id;
  return <TeamResearchBody key={`${league}:${teamId}`} league={league} teamId={teamId} />;
}
