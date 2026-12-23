"use client";

import Link from "next/link";
import { useState } from "react";
import { formatOdds } from "@/lib/http";
import { ProvenanceBadge } from "./Badges";
import { DeepStatSearch } from "./DeepStatSearch";
import { ParlayButton } from "./ParlayButton";
import { PlayerHeadshot } from "./PlayerHeadshot";
import { PregameLock } from "./PregameLock";
import { canAddToParlay, type ParlayLeg } from "@/lib/parlay";
import type { Game, LeagueId, PickProjection, Provenance } from "@/lib/types";

export function CollapsedPickCard({
  league,
  playerName,
  playerId,
  headshot,
  matchup,
  timeLabel,
  pickTitle,
  hitPct,
  hitLabel = "Hit Rate",
  modelHitPct,
  score,
  leg,
  lockedGame,
  why,
  projection,
  availability,
  provenance,
  askQuery,
  href,
  eyebrow,
}: {
  league: LeagueId;
  playerName?: string | null;
  playerId?: string | null;
  headshot?: string | null;
  matchup?: string | null;
  timeLabel?: string | null;
  pickTitle: string;
  hitPct?: number | null;
  hitLabel?: string;
  modelHitPct?: number | null;
  score?: number | null;
  leg?: ParlayLeg | null;
  lockedGame?: Pick<Game, "statusState" | "completed" | "league" | "id"> | null;
  why?: string | null;
  projection?: PickProjection | null;
  availability?: string | null;
  provenance?: Provenance[];
  askQuery: string;
  href?: string | null;
  eyebrow?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const locked = Boolean(lockedGame && (lockedGame.statusState === "in" || lockedGame.statusState === "post" || lockedGame.completed));

  return (
    <article className="rounded-2xl border border-white/5 bg-surface p-3">
      <div className="flex items-start gap-2">
        {playerName ? <PlayerHeadshot name={playerName} league={league} playerId={playerId ?? undefined} headshot={headshot ?? undefined} /> : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {eyebrow ? <span className="text-[10px] font-semibold uppercase tracking-wide text-gold">{eyebrow}</span> : null}
            {playerName ? <span className="text-sm font-semibold tracking-tight">{playerName}</span> : null}
            {!playerName && matchup ? (
              href ? (
                <Link href={href} className="text-sm font-semibold tracking-tight hover:text-gold">
                  {matchup}
                </Link>
              ) : (
                <span className="text-sm font-semibold tracking-tight">{matchup}</span>
              )
            ) : null}
            {!playerName && timeLabel ? <span className="text-xs tabular-nums text-muted">{timeLabel}</span> : null}
            {playerName && !matchup && timeLabel ? <span className="text-xs tabular-nums text-muted">{timeLabel}</span> : null}
          </div>
          {playerName && matchup ? (
            <div className="mt-0.5 text-xs text-muted">
              {matchup}
              {timeLabel ? ` · ${timeLabel}` : ""}
            </div>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {href ? (
              <Link href={href} className="text-sm font-semibold tracking-tight hover:text-gold">
                {pickTitle}
              </Link>
            ) : (
              <span className="text-sm font-semibold tracking-tight">{pickTitle}</span>
            )}
            {hitPct != null ? (
              <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-bold tabular-nums text-honey">
                {Math.round(hitPct)}% {hitLabel}
              </span>
            ) : null}
            {modelHitPct != null ? (
              <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-bold tabular-nums text-honey">
                {Math.round(modelHitPct)}% Model Hit
              </span>
            ) : null}
            {score != null ? (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-bold tabular-nums text-honey">Score {score}</span>
            ) : null}
          </div>
          <div className="mt-2">
            {locked && lockedGame ? (
              <PregameLock
                statusState={lockedGame.statusState}
                completed={lockedGame.completed}
                league={lockedGame.league}
                eventId={lockedGame.id}
                player={playerName}
              />
            ) : leg ? (
              <>
                <ParlayButton compact leg={leg} />
                {!canAddToParlay(leg) && leg.odds != null && Number.isFinite(leg.odds) && leg.odds !== 0 ? (
                  <span className="text-xs font-semibold tabular-nums text-honey">{formatOdds(leg.odds)}</span>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </div>
      {open ? (
        <div className="mt-3 space-y-2 border-t border-white/5 pt-3">
          {projection ? (
            <p className="text-xs text-muted">
              Mean {projection.mean} · Median {projection.median} · Middle 80% {projection.p10}–{projection.p90}
              {projection.hitProbability != null ? ` · Model hit ${projection.hitProbability}%` : ""}
            </p>
          ) : null}
          {why ? (
            <p className="text-sm text-muted">
              <span className="font-semibold text-text">Why this pick: </span>
              {why}
            </p>
          ) : null}
          {availability ? <p className="text-xs text-muted">{availability}</p> : null}
          {!!provenance?.length && (
            <div className="flex flex-wrap gap-2">
              {provenance.map((item) => (
                <ProvenanceBadge key={`${item.kind}-${item.source}-${item.fetchedAt ?? ""}`} provenance={item} />
              ))}
            </div>
          )}
          <DeepStatSearch league={league} query={askQuery} label="Ask HoneyHive" />
        </div>
      ) : null}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="mt-2 flex w-full items-center justify-center gap-1 rounded-full bg-surface-2 px-3 py-2 text-xs font-semibold text-honey"
      >
        {open ? "Hide breakdown ▴" : "Show breakdown ▾"}
      </button>
    </article>
  );
}
