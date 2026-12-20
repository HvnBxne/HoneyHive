"use client";

import Link from "next/link";
import { useState } from "react";
import { InfoTip, TermLabel } from "./InfoTip";
import { LiveBadge } from "./LiveBadge";
import { TeamScoreboard } from "./TeamScoreboard";
import { ParlayButton } from "./ParlayButton";
import { PlayerHeadshot } from "./PlayerHeadshot";
import { formatWhen } from "@/lib/client";
import type { LiveGameCard, LivePick, LivePicksPayload } from "@/lib/types";

export function liveLeg(pick: LivePick) {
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
    playerId: pick.playerId ?? pick.espnPlayerId,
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

function scoreNumber(value?: string) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function TeamLogo({ src, abbr }: { src?: string; abbr: string }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return (
      // ESPN team logos come from the live scoreboard payload.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" width={18} height={18} className="h-[18px] w-[18px] shrink-0 object-contain" onError={() => setFailed(true)} />
    );
  }
  return (
    <span className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-surface-2 text-[8px] font-bold text-honey">
      {abbr.slice(0, 3)}
    </span>
  );
}

function MiniScoreboard({ pick }: { pick: LivePick }) {
  const awayScore = scoreNumber(pick.awayScore);
  const homeScore = scoreNumber(pick.homeScore);
  const decided = awayScore != null && homeScore != null && awayScore !== homeScore;
  const awayLeading = Boolean(decided && awayScore! > homeScore!);
  const homeLeading = Boolean(decided && homeScore! > awayScore!);
  return (
    <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 rounded-xl bg-surface-2 px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <TeamLogo src={pick.awayLogo} abbr={pick.awayAbbr} />
        <span className="truncate text-sm font-semibold">{pick.awayAbbr}</span>
      </div>
      <span className={`tabular-nums text-sm ${awayLeading ? "font-bold text-honey" : "font-semibold text-muted"}`}>
        {awayLeading ? "▸ " : ""}
        {pick.awayScore ?? "—"}
      </span>
      <div className="flex min-w-0 items-center gap-2">
        <TeamLogo src={pick.homeLogo} abbr={pick.homeAbbr} />
        <span className="truncate text-sm font-semibold">{pick.homeAbbr}</span>
      </div>
      <span className={`tabular-nums text-sm ${homeLeading ? "font-bold text-honey" : "font-semibold text-muted"}`}>
        {homeLeading ? "▸ " : ""}
        {pick.homeScore ?? "—"}
      </span>
    </div>
  );
}

export function LivePickCard({ pick }: { pick: LivePick }) {
  const playerId = pick.playerId ?? pick.espnPlayerId;
  return (
    <div className="rounded-2xl border border-white/5 bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <LiveBadge />
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${pick.conviction === "High" ? "bg-gold text-bg" : "bg-surface-2 text-honey"}`}>
          {pick.conviction}
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-gold">{pick.league}</span>
        <span className="text-[11px] text-muted">{pick.liveClock}</span>
      </div>
      <div className="mt-2 flex items-center gap-2 font-semibold">
        {pick.playerName ? (
          <PlayerHeadshot name={pick.playerName} league={pick.league} playerId={playerId} headshot={pick.headshot} />
        ) : null}
        <span className="min-w-0">{pick.selection}</span>
      </div>
      <MiniScoreboard pick={pick} />
      <p className="mt-2 text-sm leading-5 text-muted">
        {pick.why}{" "}
        <InfoTip compact term={pick.kind === "total" ? "livePace" : pick.kind === "prop" ? "livePicks" : "liveWinChance"} />
      </p>
      <div className="mt-2 text-[11px] leading-4 text-muted">LIVE · ESPN live scoreboard · MODEL · HoneyHive</div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {pick.odds != null && pick.selection ? <ParlayButton compact leg={liveLeg(pick)} /> : null}
        <Link href={`/games/${pick.league}/${pick.eventId}?live=1`} className="text-xs font-semibold text-gold">
          Open live game
        </Link>
      </div>
    </div>
  );
}

export function LiveGameHeader({
  card,
  highlightPlayer,
}: {
  card: LiveGameCard;
  highlightPlayer?: string | null;
}) {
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
      <div id={`live-game-${game.id}`} />
      <div className="mt-1 text-sm text-gold">{game.statusDetail}</div>
      {game.situation && <div className="mt-1 text-xs text-muted">{game.situation}</div>}
      <div className="mt-2 text-xs text-muted">
        Live total {game.odds?.total ?? "—"}
        {card.projectedTotal != null ? ` · pace projects ${card.projectedTotal}` : ""}
        {awayWp != null && homeWp != null ? ` · Live win chance ${game.away.abbr} ${awayWp}% / ${game.home.abbr} ${homeWp}%` : ""}
      </div>
      <LiveGamePickActions picks={card.picks} highlightPlayer={highlightPlayer} />
    </div>
  );
}

export function LiveGamePickActions({
  picks,
  loading = false,
  highlightPlayer,
}: {
  picks: LivePick[];
  loading?: boolean;
  highlightPlayer?: string | null;
}) {
  const props = picks.filter((pick) => pick.kind === "prop" && pick.odds != null && pick.selection);
  const leans = picks.filter((pick) => pick.kind !== "prop");
  if (loading && !picks.length) {
    return <div className="mt-3 text-xs text-muted">Loading live picks…</div>;
  }
  if (!props.length && !leans.length) return null;
  return (
    <div className="mt-3 space-y-2">
      {!!props.length && (
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted">Live player props</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {props.map((pick) => {
              const highlighted = Boolean(highlightPlayer && pick.playerName && pick.playerName.toLowerCase() === highlightPlayer.toLowerCase());
              return (
                <span
                  key={pick.id}
                  id={pick.playerName ? `live-prop-${pick.playerName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : undefined}
                  className={highlighted ? "rounded-xl ring-2 ring-gold" : undefined}
                >
                  <ParlayButton compact leg={liveLeg(pick)} />
                </span>
              );
            })}
          </div>
        </div>
      )}
      {!!leans.length && (
        <div className="space-y-1.5">
          {leans.map((pick) => (
            <div key={pick.id} className="rounded-xl bg-surface-2 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">{pick.selection}</span>
                {pick.odds != null ? <ParlayButton compact leg={liveLeg(pick)} /> : null}
              </div>
              <p className="mt-1 text-xs leading-4 text-muted">{pick.why}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function LivePicksBoard({
  data,
  loading,
  error,
  onRefresh,
  refreshing,
  highlightEventId,
  highlightPlayer,
}: {
  data: LivePicksPayload | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  refreshing: boolean;
  highlightEventId?: string | null;
  highlightPlayer?: string | null;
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
          <TermLabel term="livePicks" compact />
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
            <div key={card.game.id} className={highlightEventId === card.game.id ? "rounded-2xl ring-2 ring-gold" : undefined}>
              <LiveGameHeader card={card} highlightPlayer={highlightPlayer} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
