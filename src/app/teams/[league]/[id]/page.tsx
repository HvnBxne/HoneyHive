"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PlayerResearchSheet } from "@/components/PlayerResearchSheet";
import { SportPageTitle } from "@/components/SportPageTitle";
import { TeamPlayfield } from "@/components/TeamPlayfield";
import { api } from "@/lib/client";
import { isLeagueId } from "@/lib/leagues";
import { sideCopy, type ResearchSide, type RosterPlayer, type TeamDirectoryEntry } from "@/lib/team-research";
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
};

export default function TeamResearchPage() {
  const params = useParams<{ league: string; id: string }>();
  const league = isLeagueId(params.league) ? params.league : "nfl";
  const teamId = params.id;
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
          <TeamPlayfield league={league} side={side} players={data.players} onSide={setSide} onPick={(player) => setPlayerId(player.id)} />
        </>
      ) : null}
      {playerId ? <PlayerResearchSheet league={league} playerId={playerId} team={data?.team.abbr} onClose={() => setPlayerId(null)} /> : null}
    </div>
  );
}
