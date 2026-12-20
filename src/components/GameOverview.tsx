"use client";

import Link from "next/link";
import { ProvenanceBadge } from "./Badges";
import { GameProjectionStrip, ModelStrip } from "./ModelStrip";
import { LiveBadge } from "./LiveBadge";
import { TeamScoreboard } from "./TeamScoreboard";
import { ParlayButton } from "./ParlayButton";
import { PlayerHeadshot } from "./PlayerHeadshot";
import { PregameLock } from "./PregameLock";
import { TermLabel } from "./InfoTip";
import { LineSummary } from "./LineSummary";
import { GameMarketStrip } from "./GameParlayButtons";
import { LiveGamePickActions } from "./LivePicksPanel";
import { DeepStatSearch } from "./DeepStatSearch";
import { api, formatWhen } from "@/lib/client";
import { isPregameLocked } from "@/lib/game-lock";
import { formatOdds } from "@/lib/http";
import { useLoad } from "@/lib/use-load";
import type { GameOverviewCard, LivePicksPayload, OverviewPick } from "@/lib/types";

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
    playerId: pick.playerId,
    headshot: pick.headshot,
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
        {pick.playerName ? (
          <PlayerHeadshot name={pick.playerName} league={pick.league} playerId={pick.playerId} headshot={pick.headshot} />
        ) : null}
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
          <PregameLock statusState={game.statusState} completed={game.completed} />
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
  loading,
  error,
}: {
  cards: GameOverviewCard[];
  reserve: OverviewPick[];
  loading: boolean;
  error: string;
}) {
  const gameById = new Map(cards.map((card) => [card.game.id, card.game]));
  const anyLive = cards.some((card) => card.game.statusState === "in");
  const liveBoard = useLoad(anyLive ? "overview-live:all" : "overview-live:skip", () =>
    anyLive ? api<LivePicksPayload>("/api/live-picks?league=all") : Promise.resolve(null),
  );
  const anyLocked = cards.some((card) => card.game.statusState === "post" || card.game.completed);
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
      {loading && <div className="text-sm text-muted">Loading best picks…</div>}
      {error && <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Game overview unavailable. {error}</div>}
      {!loading && !cards.length && !error && (
        <div className="rounded-2xl bg-surface p-4 text-sm text-muted">No game overview picks are ready for this filter yet.</div>
      )}
      <div className="grid gap-3">
        {cards.map((card) => {
          const { game } = card;
          const live = game.statusState === "in";
          const final = game.statusState === "post" || game.completed;
          return (
            <article key={game.id} className={`rounded-2xl border bg-surface p-4 ${live ? "border-miss/40" : "border-white/5"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 w-full">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-gold">{game.league}</span>
                    {live && <LiveBadge />}
                    <Link href={`/games/${game.league}/${game.id}`} className="font-semibold hover:text-gold">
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
              {live ? (
                <div className="mt-3">
                  <LineSummary game={game} />
                  <GameMarketStrip game={game} />
                  <LiveGamePickActions
                    picks={(liveBoard.data?.picks ?? []).filter((pick) => pick.eventId === game.id)}
                    loading={liveBoard.loading}
                  />
                </div>
              ) : final ? (
                <p className="mt-3 text-sm text-muted">Final score is on the board above.</p>
              ) : (
                <div className="mt-3 space-y-3">
                  {card.picks.map((pick) => (
                    <PickCard key={pick.id} pick={pick} game={game} />
                  ))}
                  {!card.picks.length && <p className="text-sm text-muted">No eligible pick cleared the workload, injury, and sample checks for this game yet.</p>}
                </div>
              )}
              <div className="mt-3">
                <DeepStatSearch
                  league={game.league}
                  query={`${game.away.shortName || game.away.abbr} vs ${game.home.shortName || game.home.abbr}`}
                  label="Ask HoneyHive"
                />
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
            <p className="mt-2 text-sm text-honey">A finished game freed a spot, so these still-open backups are ready to step in.</p>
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
