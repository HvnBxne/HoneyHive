"use client";

import Link from "next/link";
import { isPregameLocked } from "@/lib/game-lock";

export { isPregameLocked };

export function livePropHref({
  league,
  eventId,
  player,
}: {
  league?: string | null;
  eventId?: string | null;
  player?: string | null;
}) {
  const params = new URLSearchParams();
  if (league) params.set("league", league);
  if (eventId) params.set("eventId", eventId);
  if (player) params.set("player", player);
  const query = params.toString();
  return query ? `/live?${query}` : "/live";
}

export function PregameLock({
  statusState,
  completed,
  league,
  eventId,
  player,
}: {
  statusState?: string;
  completed?: boolean;
  league?: string | null;
  eventId?: string | null;
  player?: string | null;
}) {
  const final = statusState === "post" || Boolean(completed);
  if (final) {
    return (
      <span className="inline-flex max-w-full items-center rounded-full border border-white/15 bg-surface-2 px-2 py-1 text-[11px] font-semibold text-muted">
        Game ended
      </span>
    );
  }
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-2">
      <span className="inline-flex items-center rounded-full border border-gold/30 bg-gold/10 px-2 py-1 text-[11px] font-semibold text-honey">
        Game started
      </span>
      <Link
        href={livePropHref({ league, eventId, player })}
        className="inline-flex items-center rounded-full border border-gold/40 bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-gold hover:bg-gold/10"
      >
        View live prop →
      </Link>
    </span>
  );
}
