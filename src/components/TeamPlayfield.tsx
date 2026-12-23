"use client";

import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import {
  activeTeamPlayers,
  groupTeamPlayers,
  sideCopy,
  type ResearchSide,
  type RosterPlayer,
  type TeamDirectoryEntry,
} from "@/lib/team-research";
import type { LeagueId } from "@/lib/types";

function paint(hex: string | undefined, fallback: string) {
  const raw = (hex || fallback).replace("#", "").trim();
  return /^[0-9a-fA-F]{6}$/.test(raw) ? `#${raw}` : fallback;
}

function ink(hex: string) {
  const raw = hex.replace("#", "");
  const r = Number.parseInt(raw.slice(0, 2), 16);
  const g = Number.parseInt(raw.slice(2, 4), 16);
  const b = Number.parseInt(raw.slice(4, 6), 16);
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luma > 158 ? "#111010" : "#f7f4ec";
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
      className="flex min-h-11 w-[3.35rem] flex-col items-center gap-0.5 rounded-xl bg-black/45 px-0.5 py-1 text-center ring-1 ring-white/15 sm:w-[4.1rem]"
    >
      <span className="relative">
        <PlayerHeadshot name={player.name} league={league} playerId={player.id} headshot={player.headshot} size={28} />
        {player.injury ? (
          <span className="absolute -right-1 -top-1 rounded-full bg-miss px-1 text-[8px] font-bold leading-3 text-white">
            {player.injury.slice(0, 3).toUpperCase()}
          </span>
        ) : null}
      </span>
      <span className="w-full truncate text-[10px] font-semibold leading-tight text-text">{player.shortName}</span>
      {player.starter ? (
        <span className="rounded-full bg-gold px-1 text-[8px] font-bold uppercase leading-3 text-bg">Starter</span>
      ) : null}
      <span className="text-[9px] font-semibold uppercase tracking-wide text-honey">
        {player.slot || player.position || "—"}
      </span>
    </button>
  );
}

function FormationRows({
  league,
  groups,
  onPick,
}: {
  league: LeagueId;
  groups: { id: string; label: string; players: RosterPlayer[] }[];
  onPick: (player: RosterPlayer) => void;
}) {
  return (
    <div className="relative z-10 space-y-2">
      {groups.map((group) => (
        <div key={group.id}>
          <div className="mb-1 text-center text-[9px] font-bold uppercase tracking-wide text-white/75">{group.label}</div>
          <div className="flex flex-wrap justify-center gap-1.5">
            {group.players.map((player) => (
              <PlayerNode key={player.id} league={league} player={player} onPick={onPick} />
            ))}
          </div>
        </div>
      ))}
      {!groups.length ? <div className="rounded-xl bg-black/30 p-3 text-sm text-white/80">No active players are listed for this side yet.</div> : null}
    </div>
  );
}

function EndZone({ label, primary, alternate }: { label: string; primary: string; alternate: string }) {
  return (
    <div
      className="relative z-10 flex h-9 items-center justify-center border-y-2 text-[11px] font-black uppercase tracking-[0.28em] sm:h-11 sm:text-sm"
      style={{ background: primary, color: ink(primary), borderColor: alternate }}
    >
      {label}
    </div>
  );
}

function FootballField({
  team,
  groups,
  league,
  onPick,
}: {
  team: TeamDirectoryEntry;
  groups: { id: string; label: string; players: RosterPlayer[] }[];
  league: LeagueId;
  onPick: (player: RosterPlayer) => void;
}) {
  const primary = paint(team.color, "#1f4d32");
  const alternate = paint(team.alternateColor, "#f4f1ea");
  const endLabel = (team.nickname || team.shortName || team.abbr || "HOME").toUpperCase();
  const yards = ["10", "20", "30", "40", "50", "40", "30", "20", "10"];

  return (
    <div className="overflow-hidden rounded-2xl border border-white/15">
      <EndZone label={endLabel} primary={primary} alternate={alternate} />
      <div
        className="relative px-7 py-3"
        style={{
          backgroundImage: "repeating-linear-gradient(to bottom, #1b4d30 0 26px, #143c25 26px 52px)",
        }}
      >
        <div className="pointer-events-none absolute inset-y-0 left-2 right-2">
          {yards.map((yard, index) => (
            <div
              key={`${yard}-${index}`}
              className="absolute inset-x-0 border-t border-white/70"
              style={{ top: `${((index + 1) / (yards.length + 1)) * 100}%` }}
            >
              <span className="absolute left-0 -translate-y-1/2 text-[9px] font-bold text-white/80">{yard}</span>
              <span className="absolute right-0 -translate-y-1/2 text-[9px] font-bold text-white/80">{yard}</span>
              <span className="absolute left-[28%] top-0 h-1.5 w-px -translate-y-1/2 bg-white/80" />
              <span className="absolute right-[28%] top-0 h-1.5 w-px -translate-y-1/2 bg-white/80" />
            </div>
          ))}
        </div>
        {team.logo ? (
          // ESPN team logo painted at midfield.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={team.logo}
            alt=""
            className="pointer-events-none absolute left-1/2 top-1/2 z-0 h-20 w-20 -translate-x-1/2 -translate-y-1/2 object-contain opacity-35 sm:h-28 sm:w-28"
          />
        ) : null}
        <FormationRows league={league} groups={groups} onPick={onPick} />
      </div>
      <EndZone label={endLabel} primary={primary} alternate={alternate} />
    </div>
  );
}

function BasketballCourt({
  team,
  groups,
  league,
  onPick,
}: {
  team: TeamDirectoryEntry;
  groups: { id: string; label: string; players: RosterPlayer[] }[];
  league: LeagueId;
  onPick: (player: RosterPlayer) => void;
}) {
  const primary = paint(team.color, "#8a4b24");
  const alternate = paint(team.alternateColor, "#f4f1ea");
  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-[#5a341c] px-2 py-3">
      <div className="pointer-events-none absolute inset-3 rounded-[1.2rem] border border-white/35" />
      <div className="pointer-events-none absolute left-1/2 top-3 h-16 w-24 -translate-x-1/2 rounded-b-full border border-white/40" style={{ background: `${primary}99` }} />
      <div className="pointer-events-none absolute bottom-3 left-1/2 h-16 w-24 -translate-x-1/2 rounded-t-full border border-white/40" style={{ background: `${primary}99` }} />
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-full border-2" style={{ borderColor: alternate }} />
      {team.logo ? (
        // ESPN team logo painted at center court.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={team.logo}
          alt=""
          className="pointer-events-none absolute left-1/2 top-1/2 z-0 h-14 w-14 -translate-x-1/2 -translate-y-1/2 object-contain opacity-30 sm:h-20 sm:w-20"
        />
      ) : null}
      <FormationRows league={league} groups={groups} onPick={onPick} />
    </div>
  );
}

function BaseballDiamond({
  team,
  groups,
  league,
  onPick,
}: {
  team: TeamDirectoryEntry;
  groups: { id: string; label: string; players: RosterPlayer[] }[];
  league: LeagueId;
  onPick: (player: RosterPlayer) => void;
}) {
  const primary = paint(team.color, "#1d4a2c");
  const alternate = paint(team.alternateColor, "#c4a574");
  return (
    <div
      className="relative overflow-hidden rounded-2xl border border-white/15 px-2 py-3"
      style={{ backgroundImage: "repeating-linear-gradient(to bottom, #1d4a2c 0 24px, #173d24 24px 48px)" }}
    >
      <div className="pointer-events-none absolute left-1/2 top-8 h-28 w-28 -translate-x-1/2 rotate-45 border-2" style={{ borderColor: alternate, background: `${primary}55` }} />
      <div className="pointer-events-none absolute left-1/2 top-[4.6rem] h-8 w-8 -translate-x-1/2 rounded-full" style={{ background: alternate }} />
      {team.logo ? (
        // ESPN team logo as a home-field accent.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={team.logo}
          alt=""
          className="pointer-events-none absolute left-1/2 top-10 z-0 h-12 w-12 -translate-x-1/2 object-contain opacity-30"
        />
      ) : null}
      <FormationRows league={league} groups={groups} onPick={onPick} />
    </div>
  );
}

export function TeamPlayfield({
  league,
  side,
  players,
  team,
  onSide,
  onPick,
}: {
  league: LeagueId;
  side: ResearchSide;
  players: RosterPlayer[];
  team: TeamDirectoryEntry;
  onSide: (side: ResearchSide) => void;
  onPick: (player: RosterPlayer) => void;
}) {
  const grouped = groupTeamPlayers(league, activeTeamPlayers(players), side);
  const formationOrder =
    league === "nfl" || league === "ncaaf"
      ? side === "offense"
        ? ["WR", "TE", "OL", "QB", "RB", "other"]
        : ["DL", "LB", "CB", "S", "other"]
      : [];
  const groups = formationOrder.length
    ? [...grouped].sort((a, b) => formationOrder.indexOf(a.id) - formationOrder.indexOf(b.id))
    : grouped;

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
      <div className="px-2 pb-3">
        <button
          type="button"
          onClick={() => onSide(side === "offense" ? "defense" : "offense")}
          className="mb-1 w-full px-1 py-0.5 text-left text-[10px] font-medium tracking-wide text-white/40"
        >
          Tap to switch to {side === "offense" ? "Defense" : "Offense"}
        </button>
        {league === "nba" ? (
          <BasketballCourt team={team} groups={groups} league={league} onPick={onPick} />
        ) : league === "mlb" ? (
          <BaseballDiamond team={team} groups={groups} league={league} onPick={onPick} />
        ) : (
          <FootballField team={team} groups={groups} league={league} onPick={onPick} />
        )}
      </div>
    </section>
  );
}
