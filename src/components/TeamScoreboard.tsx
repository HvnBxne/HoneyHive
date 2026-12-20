"use client";

import { useState } from "react";
import type { Game, TeamRef } from "@/lib/types";

function scoreNumber(value?: string) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function TeamMark({ team }: { team: TeamRef }) {
  const [failed, setFailed] = useState(false);
  const color = team.color ? `#${team.color.replace("#", "")}` : "#F5B301";
  if (team.logo && !failed) {
    return (
      // ESPN logo URLs are already on the scoreboard payload.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={team.logo}
        alt=""
        width={22}
        height={22}
        className="h-[22px] w-[22px] shrink-0 object-contain"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span
      className="inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
      style={{ backgroundColor: color }}
      aria-hidden
    >
      {(team.abbr || "?").slice(0, 3)}
    </span>
  );
}

function TeamRow({
  team,
  leading,
  finished,
  showScore,
}: {
  team: TeamRef;
  leading: boolean;
  finished: boolean;
  showScore: boolean;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <TeamMark team={team} />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-text">
            {team.abbr}
            <span className="ml-1.5 font-medium text-muted">{team.shortName || team.name}</span>
          </div>
          <div className="text-[11px] text-muted">{team.record ? `Record ${team.record}` : "Record —"}</div>
        </div>
      </div>
      {showScore && (
        <div className="flex items-center gap-2">
          {leading && (
            <span className="text-[10px] font-bold uppercase tracking-wider text-honey">{finished ? "Win" : "Leading"}</span>
          )}
          <span className={`tabular-nums text-xl ${leading ? "font-bold text-honey" : "font-semibold text-muted"}`}>
            {leading ? "▸ " : ""}
            {team.score ?? "—"}
          </span>
        </div>
      )}
    </div>
  );
}

export function TeamScoreboard({ game }: { game: Game }) {
  const showScore = game.statusState !== "pre";
  const awayScore = scoreNumber(game.away.score);
  const homeScore = scoreNumber(game.home.score);
  const decided = showScore && awayScore != null && homeScore != null && awayScore !== homeScore;
  const finished = game.completed || game.statusState === "post";
  return (
    <div className="mt-2 rounded-xl bg-surface-2 px-3 py-1.5">
      <TeamRow team={game.away} leading={Boolean(decided && awayScore! > homeScore!)} finished={finished} showScore={showScore} />
      <div className="border-t border-white/5" />
      <TeamRow team={game.home} leading={Boolean(decided && homeScore! > awayScore!)} finished={finished} showScore={showScore} />
    </div>
  );
}
