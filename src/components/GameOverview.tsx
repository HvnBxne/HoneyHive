"use client";

import Link from "next/link";
import { ProvenanceBadge } from "./Badges";
import { GameProjectionStrip, ModelStrip } from "./ModelStrip";
import { LiveBadge } from "./LiveBadge";
import { TeamScoreboard } from "./TeamScoreboard";
import { ParlayButton } from "./ParlayButton";
import { PregameLock } from "./PregameLock";
import { TermLabel } from "./InfoTip";
import { formatWhen } from "@/lib/client";
import { isPregameLocked } from "@/lib/game-lock";
import { formatOdds } from "@/lib/http";
import type { GameOverviewCard, OverviewPick, TrackRecord } from "@/lib/types";

function pickLeg(pick: OverviewPick) {
  return {
    id: `overview:${pick.id}`,
    league: pick.league,
    kind: pick.kind,
    title: pick.label,
    matchup: pick.matchup,
    selection: pick.selection,
    line: pick.line,
    odds: pick.odds,
    playerName: pick.playerName,
    eventId: pick.eventId,
    side: pick.side,
    statType: pick.statType,
    homeAbbr: pick.homeAbbr,
    awayAbbr: pick.awayAbbr,
    href: `/games/${pick.league}/${pick.eventId}`,
  };
}

function PickCard({
  pick,
  game,
}: {
  pick: OverviewPick;
  game: GameOverviewCard["game"] | null;
}) {
  const locked = game ? isPregameLocked(game.statusState, game.completed) : false;
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="font-semibold">
          {pick.label} ({formatOdds(pick.odds)})
        </div>
        <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-bold text-honey">
          {pick.hitRate.pct == null ? "—" : `${Math.round(pick.hitRate.pct)}%`} Hit Rate · {pick.hitRate.hits}/{pick.hitRate.total}
        </span>
        <span className="text-[10px] uppercase tracking-wide text-muted">
          {pick.basis === "player-log" ? "Player log" : "Team trend"} · {pick.hitRate.window}
        </span>
      </div>
      <ModelStrip
        projection={pick.projection}
        kind={pick.kind}
        compositeScore={pick.compositeScore}
        unit={pick.kind === "prop" ? "projected result" : undefined}
      />
      <p className="mt-2 text-sm text-muted">
        <span className="font-semibold text-text">Why this pick: </span>
        {pick.why}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {pick.provenance.map((item) => (
          <ProvenanceBadge key={`${pick.id}-${item.kind}`} provenance={item} />
        ))}
      </div>
      <div className="mt-2">
        {locked && game ? (
          <div className="flex flex-wrap items-center gap-2">
            <PregameLock statusState={game.statusState} completed={game.completed} />
            {game.statusState === "in" && (
              <Link href={`/games/${game.league}/${game.id}?live=1`} className="text-xs font-semibold text-gold">
                Open Live Picks
              </Link>
            )}
          </div>
        ) : (
          <ParlayButton compact leg={pickLeg(pick)} />
        )}
      </div>
    </div>
  );
}

export function GameOverviewSection({
  cards,
  reserve,
  trackRecord,
  loading,
  error,
}: {
  cards: GameOverviewCard[];
  reserve: OverviewPick[];
  trackRecord: TrackRecord | null;
  loading: boolean;
  error: string;
}) {
  const gameById = new Map(cards.map((card) => [card.game.id, card.game]));
  const anyLocked = cards.some((card) => isPregameLocked(card.game.statusState, card.game.completed));
  const stepping = reserve.filter((pick) => {
    const game = gameById.get(pick.eventId);
    return !game || !isPregameLocked(game.statusState, game.completed);
  });

  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">Game Overview — Best Picks</h2>
        <p className="mt-1 text-sm text-muted">
          Top picks for each game, ranked by overall quality. Hit rate still shows how often the same line hit recently.{" "}
          <TermLabel term="compositeScore" compact /> · <TermLabel term="hitRate" compact /> · <TermLabel term="modelRange" compact />
        </p>
      </div>
      {trackRecord && (
        <div className="rounded-2xl border border-white/5 bg-surface p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">
              <TermLabel term="trackRecord">Model Track Record</TermLabel>
            </h3>
            <ProvenanceBadge provenance={{ kind: trackRecord.provenance, source: trackRecord.provenance === "LIVE" ? "Graded results" : "Simulated from past finals" }} />
          </div>
          <div className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
            <div>Win rate: {trackRecord.winRate == null ? "Pending" : `${trackRecord.winRate}%`}</div>
            <div>Avg score error: {trackRecord.avgScoreError == null ? "Pending" : trackRecord.avgScoreError}</div>
            <div>Avg total error: {trackRecord.avgTotalError == null ? "Pending" : trackRecord.avgTotalError}</div>
          </div>
          <p className="mt-2 text-xs text-muted">
            {trackRecord.note}
            {trackRecord.winRate == null
              ? " A 50/50 coin flip is the baseline once enough games are graded."
              : ` Versus a 50/50 coin flip, this lean rate is ${trackRecord.winRate >= 50 ? "ahead" : "behind"} by ${Math.abs(Math.round((trackRecord.winRate - 50) * 10) / 10)} points.`}
            {trackRecord.calibration == null
              ? ""
              : ` Calibration gap versus the model's own expected hit rate: ${trackRecord.calibration > 0 ? "+" : ""}${trackRecord.calibration} points.`}
          </p>
        </div>
      )}
      {loading && <div className="text-sm text-muted">Loading best picks…</div>}
      {error && <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Game overview unavailable. {error}</div>}
      {!loading && !cards.length && !error && (
        <div className="rounded-2xl bg-surface p-4 text-sm text-muted">No game overview picks are ready for this filter yet.</div>
      )}
      <div className="grid gap-3">
        {cards.map((card) => {
          const { game } = card;
          return (
            <article key={game.id} className={`rounded-2xl border bg-surface p-4 ${game.statusState === "in" ? "border-miss/40" : "border-white/5"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 w-full">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-gold">{game.league}</span>
                    {game.statusState === "in" && <LiveBadge />}
                    <Link href={`/games/${game.league}/${game.id}${game.statusState === "in" ? "?live=1" : ""}`} className="font-semibold hover:text-gold">
                      {game.away.abbr} @ {game.home.abbr}
                    </Link>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {game.statusState === "pre" ? formatWhen(game.startUtc) : game.statusDetail}
                  </p>
                  {game.statusState !== "pre" && <TeamScoreboard game={game} />}
                  <GameProjectionStrip
                    projection={card.projection}
                    awayAbbr={game.away.abbr}
                    homeAbbr={game.home.abbr}
                    liveOrFinal={game.statusState !== "pre"}
                  />
                </div>
              </div>
              <div className="mt-3 space-y-3">
                {card.picks.map((pick) => (
                  <PickCard key={pick.id} pick={pick} game={game} />
                ))}
                {!card.picks.length && <p className="text-sm text-muted">No eligible pick cleared the workload, injury, and sample checks for this game yet.</p>}
              </div>
            </article>
          );
        })}
      </div>
      {!!reserve.length && (
        <div className="rounded-2xl border border-white/5 bg-surface p-4">
          <h3 className="font-semibold">Reserve picks</h3>
          <p className="mt-1 text-sm text-muted">
            Up to 5 backup picks sit behind the top board. They step in when a listed pick locks at kickoff or is no longer eligible.
          </p>
          {anyLocked && !!stepping.length && (
            <p className="mt-2 text-sm text-honey">A top pick is locked, so these still-open backups are ready to step in.</p>
          )}
          <div className="mt-3 space-y-3">
            {(anyLocked ? stepping : reserve).map((pick) => (
              <PickCard key={`reserve-${pick.id}`} pick={pick} game={gameById.get(pick.eventId) ?? null} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
