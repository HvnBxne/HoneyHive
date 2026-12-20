"use client";

import { GameBreakdownCard } from "@/components/GameBreakdown";
import { api } from "@/lib/client";
import type { BreakdownsPayload } from "@/lib/breakdown-types";
import type { LeagueId } from "@/lib/types";
import { useLoad } from "@/lib/use-load";

export function GameBreakdownLoader({
  league,
  eventId,
  defaultExpanded = true,
}: {
  league: LeagueId;
  eventId: string;
  defaultExpanded?: boolean;
}) {
  const { data, error, loading } = useLoad(`breakdown:${league}:${eventId}`, () =>
    api<BreakdownsPayload>(`/api/breakdowns?league=${league}&eventId=${encodeURIComponent(eventId)}`),
  );
  const item = data?.games.find((game) => game.id === eventId) ?? data?.games[0];

  if (loading) return <div className="rounded-2xl border border-white/5 bg-surface p-3 text-sm text-muted">Loading game breakdown…</div>;
  if (error) return <div className="rounded-2xl bg-miss/10 p-3 text-sm text-miss">Game breakdown unavailable. {error}</div>;
  if (!item) return <div className="rounded-2xl border border-white/5 bg-surface p-3 text-sm text-muted">A game breakdown is not ready for this matchup yet.</div>;
  return <GameBreakdownCard item={item} defaultExpanded={defaultExpanded} />;
}
