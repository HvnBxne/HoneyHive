"use client";

import { useState } from "react";
import { playerInitials, resolveHeadshot } from "@/lib/headshots";
import type { LeagueId } from "@/lib/types";

export function PlayerHeadshot({
  name,
  league,
  playerId,
  headshot,
  size = 28,
}: {
  name?: string | null;
  league: LeagueId;
  playerId?: string | null;
  headshot?: string | null;
  size?: 28 | 32 | 40 | 44;
}) {
  const src = resolveHeadshot(league, { headshot, playerId });
  const [failed, setFailed] = useState(false);
  const dim = size === 44 ? "h-11 w-11" : size === 40 ? "h-10 w-10" : size === 32 ? "h-8 w-8" : "h-7 w-7";

  if (src && !failed) {
    return (
      // ESPN headshot URLs come from athlete feeds or the public CDN.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className={`${dim} shrink-0 rounded-full bg-surface-2 object-cover object-top ring-1 ring-white/15`}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <span
      className={`${dim} inline-flex shrink-0 items-center justify-center rounded-full bg-surface-2 text-[10px] font-bold text-honey ring-1 ring-white/15`}
      aria-hidden
    >
      {playerInitials(name)}
    </span>
  );
}

export const PlayerAvatar = PlayerHeadshot;

export function PlayerName({
  name,
  league,
  playerId,
  headshot,
  className = "",
}: {
  name: string;
  league: LeagueId;
  playerId?: string | null;
  headshot?: string | null;
  className?: string;
}) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-2 ${className}`}>
      <PlayerHeadshot name={name} league={league} playerId={playerId} headshot={headshot} />
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}
