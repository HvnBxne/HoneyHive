"use client";

import Link from "next/link";
import { ProvenanceBadge } from "./Badges";
import { InfoTip, TermLabel } from "./InfoTip";
import { LiveBadge } from "./LiveBadge";
import { TeamScoreboard } from "./TeamScoreboard";
import { ParlayButton } from "./ParlayButton";
import { PlayerHeadshot } from "./PlayerHeadshot";
import { formatWhen } from "@/lib/client";
import { formatOdds } from "@/lib/http";
import type { LiveGameCard, LivePick, LivePicksPayload } from "@/lib/types";

function liveLeg(pick: LivePick) {
  return {
    id: pick.id,
    league: pick.league,
    kind: pick.kind,
    title: `Live Pick · ${pick.title}`,
    matchup: pick.matchup,
    selection: pick.selection,
    line: pick.line,
    odds: pick.odds,
    playerName: pick.playerName,
    playerId: pick.playerId,
    headshot: pick.headshot,
    eventId: pick.eventId,
    side: pick.side,
    statType: pick.statType,
    homeAbbr: pick.homeAbbr,
    awayAbbr: pick.awayAbbr,
    href: `/games/${pick.league}/${pick.eventId}`,
    live: true,
  };
}

export function LivePickCard({ pick }: { pick: LivePick }) {
  return (
    <div className="rounded-2xl border border-white/5 bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <LiveBadge />
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${pick.conviction === "High" ? "bg-gold text-bg" : "bg-surface-2 text-honey"}`}>
          {pick.conviction}
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-gold">{pick.league}</span>
      </div>
      <div className="mt-2 flex items-center gap-2 font-semibold">
        {pick.playerName ? (
          <PlayerHeadshot name={pick.playerName} league={pick.league} playerId={pick.playerId} headshot={pick.headshot} />
        ) : null}
        {pick.selection}
      </div>
      <div className="text-xs text-muted">
        {pick.matchup} · {pick.liveScore} · {pick.liveClock} · {formatOdds(pick.odds)}
      </div>
      <p className="mt-2 text-sm text-muted">
        {pick.why}{" "}
        <InfoTip term={pick.kind === "total" ? "livePace" : pick.kind === "prop" ? "livePicks" : "liveWinChance"} />
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {pick.provenance.map((item) => (
          <ProvenanceBadge key={`${pick.id}-${item.kind}`} provenance={item} />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {pick.odds != null && pick.selection ? <ParlayButton leg={liveLeg(pick)} /> : null}
        <Link href={`/games/${pick.league}/${pick.eventId}?live=1`} className="text-xs font-semibold text-gold">
          Open live game
        </Link>
      </div>
    </div>
  );
}

export function LiveGameHeader({ card }: { card: LiveGameCard }) {
  const { game } = card;
  const homeWp = card.winProbHome == null ? null : Math.round(card.winProbHome * 100);
  const awayWp = card.winProbAway == null ? null : Math.round(card.winProbAway * 100);
  return (
    <div className="rounded-2xl border border-miss/30 bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <LiveBadge />
        <span className="text-xs font-semibold uppercase tracking-wide text-gold">{game.league}</span>
        <Link href={`/games/${game.league}/${game.id}?live=1`} className="font-semibold hover:text-gold">
          {game.away.abbr} @ {game.home.abbr}
        </Link>
      </div>
      <TeamScoreboard game={game} />
      <div className="mt-1 text-sm text-gold">{game.statusDetail}</div>
      {game.situation && <div className="mt-1 text-xs text-muted">{game.situation}</div>}
      <div className="mt-2 text-xs text-muted">
        Live total {game.odds?.total ?? "—"}
        {card.projectedTotal != null ? ` · pace projects ${card.projectedTotal}` : ""}
        {awayWp != null && homeWp != null ? ` · Live win chance ${game.away.abbr} ${awayWp}% / ${game.home.abbr} ${homeWp}%` : ""}
      </div>
    </div>
  );
}

export function LivePicksBoard({
  data,
  loading,
  error,
  onRefresh,
  refreshing,
}: {
  data: LivePicksPayload | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="inline-flex items-center gap-1 font-semibold text-miss">
            <span className="live-pulse">●</span>
            Auto-updating · Live
          </span>
          <span>{data?.updatedAt ? `Updated ${formatWhen(data.updatedAt)}` : "Waiting for live scores"}</span>
          <TermLabel term="livePicks" />
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-bg disabled:opacity-60"
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {loading && !data && <div className="text-sm text-muted">Loading live picks…</div>}
      {error && <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Live data unavailable. {error}</div>}
      {data && data.games.length === 0 && (
        <div className="rounded-2xl bg-surface p-6 text-sm text-muted">
          No games live right now.
          {data.nextKickoff ? ` Next kickoff: ${data.nextKickoff.label} at ${formatWhen(data.nextKickoff.startUtc)}.` : ""}
        </div>
      )}
      {!!data?.picks.length && (
        <div className="space-y-3">
          <h2 className="font-semibold">Best Live Picks</h2>
          {data.picks.map((pick) => (
            <LivePickCard key={pick.id} pick={pick} />
          ))}
        </div>
      )}
      {!!data?.games.length && (
        <div className="space-y-3">
          <h2 className="font-semibold">Live games</h2>
          {data.games.map((card) => (
            <LiveGameHeader key={card.game.id} card={card} />
          ))}
        </div>
      )}
    </div>
  );
}
