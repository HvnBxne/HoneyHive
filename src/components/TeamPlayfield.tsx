"use client";

import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { groupTeamPlayers, sideCopy, type ResearchSide, type RosterPlayer } from "@/lib/team-research";
import type { LeagueId } from "@/lib/types";

function fieldClass(league: LeagueId) {
  if (league === "nba") return "from-[#3a2414] via-[#5a3418] to-[#2a180e]";
  if (league === "mlb") return "from-[#1d3b24] via-[#245233] to-[#16301d]";
  return "from-[#16351f] via-[#1d4a2a] to-[#122818]";
}

function PlayerNode({
  league,
  player,
  onPick,
}: {
  league: LeagueId;
  player: RosterPlayer;
  onPick: (player: RosterPlayer) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onPick(player)}
      className="flex min-h-11 w-[4.6rem] flex-col items-center gap-1 rounded-xl bg-black/35 px-1 py-1.5 text-center ring-1 ring-white/10"
    >
      <span className="relative">
        <PlayerHeadshot name={player.name} league={league} playerId={player.id} headshot={player.headshot} size={40} />
        {player.injury ? (
          <span className="absolute -right-1 -top-1 rounded-full bg-miss px-1 text-[9px] font-bold leading-4 text-white">
            {player.injury.slice(0, 3).toUpperCase()}
          </span>
        ) : null}
      </span>
      <span className="w-full truncate text-[11px] font-semibold leading-tight text-text">{player.shortName}</span>
      <span className="text-[10px] font-semibold uppercase tracking-wide text-honey">
        {player.slot || player.position || "—"}
        {player.jersey ? ` · ${player.jersey}` : ""}
      </span>
    </button>
  );
}

export function TeamPlayfield({
  league,
  side,
  players,
  onSide,
  onPick,
}: {
  league: LeagueId;
  side: ResearchSide;
  players: RosterPlayer[];
  onSide: (side: ResearchSide) => void;
  onPick: (player: RosterPlayer) => void;
}) {
  const groups = groupTeamPlayers(league, players, side);
  const surface =
    league === "nba" ? "Basketball court" : league === "mlb" ? "Baseball diamond" : "Football field";

  return (
    <section className="overflow-hidden rounded-3xl border border-white/10 bg-surface">
      <div className="grid grid-cols-2 gap-2 p-2">
        {(["offense", "defense"] as const).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => onSide(item)}
            className={`min-h-11 rounded-2xl px-3 py-2 text-sm font-semibold ${
              side === item ? "bg-gold text-bg" : "bg-surface-2 text-text"
            }`}
          >
            {sideCopy(league, item)}
          </button>
        ))}
      </div>
      <div className={`relative bg-gradient-to-b ${fieldClass(league)} px-2 pb-3 pt-2`}>
        <div className="pointer-events-none absolute inset-3 rounded-[1.4rem] border border-white/20" />
        {league === "nba" ? <div className="pointer-events-none absolute left-1/2 top-8 h-16 w-16 -translate-x-1/2 rounded-full border border-white/25" /> : null}
        {league === "mlb" ? <div className="pointer-events-none absolute left-1/2 top-10 h-20 w-20 -translate-x-1/2 rotate-45 border border-white/25" /> : null}
        {league === "nfl" || league === "ncaaf" ? (
          <div className="pointer-events-none absolute inset-x-6 top-1/2 border-t border-dashed border-white/25" />
        ) : null}
        <button
          type="button"
          onClick={() => onSide(side === "offense" ? "defense" : "offense")}
          className="relative z-10 mb-2 w-full rounded-xl bg-black/25 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-honey"
        >
          {surface} · tap to switch to {side === "offense" ? "Defense" : "Offense"}
        </button>
        <div className="relative z-10 space-y-3">
          {groups.map((group) => (
            <div key={group.id}>
              <div className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wide text-white/70">{group.label}</div>
              <div className="flex flex-wrap justify-center gap-2">
                {group.players.map((player) => (
                  <PlayerNode key={player.id} league={league} player={player} onPick={onPick} />
                ))}
              </div>
            </div>
          ))}
          {!groups.length ? <div className="rounded-xl bg-black/30 p-3 text-sm text-white/80">No players are listed for this side yet.</div> : null}
        </div>
      </div>
    </section>
  );
}
