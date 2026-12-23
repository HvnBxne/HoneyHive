"use client";

import Link from "next/link";
import { CollapsedPickCard } from "./CollapsedPickCard";
import { GameProjectionStrip } from "./ModelStrip";
import { LiveBadge } from "./LiveBadge";
import { TeamScoreboard } from "./TeamScoreboard";
import { TermLabel } from "./InfoTip";
import { LineSummary } from "./LineSummary";
import { GameMarketStrip } from "./GameParlayButtons";
import { LiveGamePickActions } from "./LivePicksPanel";
import { DeepStatSearch } from "./DeepStatSearch";
import { api, formatWhen } from "@/lib/client";
import { isPregameLocked } from "@/lib/game-lock";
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

function compactPickTitle(pick: OverviewPick) {
  if (pick.playerName && pick.label.toLowerCase().startsWith(pick.playerName.toLowerCase())) {
    return pick.label.slice(pick.playerName.length).trim() || pick.label;
  }
  return pick.label;
}

export function PickCard({
  pick,
  game,
  eyebrow,
}: {
  pick: OverviewPick;
  game: {
    id?: string;
    league?: OverviewPick["league"];
    startUtc: string;
    statusState: string;
    statusDetail?: string;
    completed?: boolean;
  } | null;
  eyebrow?: string | null;
}) {
  const timeLabel = game ? (game.statusState === "pre" ? formatWhen(game.startUtc) : game.statusDetail || null) : null;
  return (
    <CollapsedPickCard
      league={pick.league}
      playerName={pick.playerName}
      playerId={pick.playerId}
      headshot={pick.headshot}
      matchup={pick.matchup}
      timeLabel={timeLabel}
      pickTitle={compactPickTitle(pick)}
      hitPct={pick.hitRate.pct}
      hitLabel={`Hit Rate · ${pick.hitRate.hits}/${pick.hitRate.total}`}
      modelHitPct={pick.projection?.hitProbability ?? null}
      score={pick.compositeScore}
      leg={pickLeg(pick)}
      lockedGame={
        game?.id && game.league
          ? { id: game.id, league: game.league, statusState: game.statusState, completed: Boolean(game.completed) }
          : null
      }
      why={pick.why}
      projection={pick.projection}
      availability={pick.availability}
      provenance={pick.provenance}
      askQuery={pick.playerName ? `${pick.playerName} last 5 games` : `${pick.awayAbbr} vs ${pick.homeAbbr}`}
      href={`/games/${pick.league}/${pick.eventId}`}
      eyebrow={eyebrow}
    />
  );
}

export function InsightRankSections({
  spotlight,
  valuePlays,
  games,
  loading,
}: {
  spotlight: OverviewPick[];
  valuePlays: OverviewPick[];
  games: GameOverviewCard["game"][];
  loading: boolean;
}) {
  const gameById = new Map(games.map((game) => [game.id, game]));
  return (
    <div className="space-y-4">
      <section className="space-y-3">
        <div>
          <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">Spotlight</h2>
          <p className="mt-1 text-sm text-muted">Highest hit-rate picks for this week.</p>
        </div>
        {loading && <div className="text-sm text-muted">Loading highest hit-rate picks…</div>}
        {!loading && !spotlight.length && <div className="rounded-2xl bg-surface p-4 text-sm text-muted">No spotlight picks are ready for this filter yet.</div>}
        <div className="grid gap-3">
          {spotlight.map((pick) => (
            <PickCard key={`spotlight-${pick.id}`} pick={pick} game={gameById.get(pick.eventId) ?? null} />
          ))}
        </div>
      </section>
      <section className="space-y-3">
        <div>
          <h2 className="font-[family-name:var(--font-space)] text-xl font-semibold">Highest Value</h2>
          <p className="mt-1 text-sm text-muted">Best value plays for this week.</p>
        </div>
        {loading && <div className="text-sm text-muted">Loading highest value plays…</div>}
        {!loading && !valuePlays.length && <div className="rounded-2xl bg-surface p-4 text-sm text-muted">No value plays are ready for this filter yet.</div>}
        <div className="grid gap-3">
          {valuePlays.map((pick) => (
            <PickCard key={`value-${pick.id}`} pick={pick} game={gameById.get(pick.eventId) ?? null} />
          ))}
        </div>
      </section>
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
          Top picks for each game. Hit rate shows how often the same line hit recently.{" "}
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
                  {card.context?.book ? <p className="mt-1 text-[11px] text-muted">{card.context.book}</p> : null}
                </div>
              </div>
              {live ? (
                <div className="mt-3">
                  <LineSummary game={game} />
                  <GameMarketStrip game={game} />
                  <LiveGamePickActions
                    picks={liveBoard.data?.games.find((card) => card.game.id === game.id)?.picks ?? (liveBoard.data?.picks ?? []).filter((pick) => pick.eventId === game.id)}
                    game={game}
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
            Up to 5 backup picks wait behind the listed picks. They step in when a listed pick locks at kickoff or is no longer eligible.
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
