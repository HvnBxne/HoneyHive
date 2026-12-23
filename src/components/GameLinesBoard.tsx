"use client";

import Link from "next/link";
import { LineSourceBadge } from "@/components/Badges";
import { ParlayButton } from "@/components/ParlayButton";
import { formatWhen } from "@/lib/client";
import { isPregameLocked } from "@/lib/game-lock";
import { gameLineLeg, postedGameLine, type GameLineCard, type GameLineSide } from "@/lib/game-lines";
import { formatOdds } from "@/lib/http";

function score(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return (Math.round(value * 10) / 10).toFixed(1);
}

function MarketColumn({
  title,
  sides,
  card,
}: {
  title: string;
  sides: GameLineSide[];
  card: GameLineCard;
}) {
  const locked = isPregameLocked(card.statusState, card.completed);
  return (
    <div className="min-w-0 rounded-xl bg-surface-2 px-2.5 py-2">
      <div className="text-[11px] font-medium uppercase tracking-wider text-muted">{title}</div>
      <div className="mt-1.5 grid grid-cols-2 gap-2 md:grid-cols-1">
        {sides.length ? (
          sides.map((side) => (
            <div key={side.id} className="min-w-0">
              <div className="truncate text-sm font-semibold tabular-nums leading-5">{side.label}</div>
              <div className="text-[11px] tabular-nums text-muted">
                {side.odds != null ? formatOdds(side.odds) : "No price"}
                {side.modelHit != null ? ` · ${Math.round(side.modelHit)}%` : ""}
              </div>
              {side.projection != null && side.kind !== "moneyline" ? (
                <div className="text-[11px] tabular-nums text-honey">Proj {score(side.projection)}</div>
              ) : null}
              {locked ? null : postedGameLine(side) ? (
                <div className="mt-1">
                  <ParlayButton compact leg={gameLineLeg(card, side)} />
                </div>
              ) : null}
            </div>
          ))
        ) : (
          <div className="col-span-2 text-xs text-muted md:col-span-1">—</div>
        )}
      </div>
    </div>
  );
}

export function GameLinesBoard({
  cards,
  loading,
  error,
}: {
  cards: GameLineCard[];
  loading: boolean;
  error?: string | null;
}) {
  if (loading) return <div className="text-sm text-muted">Loading game lines…</div>;
  if (error) return <div className="rounded-xl bg-miss/10 p-3 text-sm text-miss">Game lines unavailable. {error}</div>;
  if (!cards.length) {
    return <div className="rounded-2xl border border-white/5 bg-surface p-4 text-sm text-muted">No upcoming game lines match this filter right now.</div>;
  }
  return (
    <div className="space-y-3">
      {cards.map((card) => {
        const live = card.statusState === "in";
        const locked = isPregameLocked(card.statusState, card.completed);
        return (
          <article key={`${card.league}-${card.id}`} className={`rounded-2xl border bg-surface p-3 ${live ? "border-miss/40" : "border-white/5"}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <Link href={`/games/${card.league}/${card.id}`} className="text-base font-semibold tracking-tight hover:text-gold">
                  {card.matchup}
                </Link>
                <div className="mt-0.5 text-xs font-medium tabular-nums text-muted">
                  {live ? card.statusDetail || "Live" : formatWhen(card.startUtc)}
                </div>
              </div>
              {card.book ? <LineSourceBadge label={card.book} /> : null}
            </div>
            {card.projection?.awayScore != null && card.projection.homeScore != null ? (
              <p className="mt-2 text-xs tabular-nums text-honey">
                Model {card.away.abbr} {score(card.projection.awayScore)} · {card.home.abbr} {score(card.projection.homeScore)}
                {card.projection.total != null ? ` · Total ${score(card.projection.total)}` : ""}
              </p>
            ) : (
              <p className="mt-2 text-xs text-muted">Model projection is still loading for this game.</p>
            )}
            {locked ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full border border-gold/30 bg-gold/10 px-2 py-1 text-[11px] font-semibold text-honey">
                  {card.statusState === "post" || card.completed ? "Game ended" : "Game started"}
                </span>
                {live ? (
                  <Link
                    href={`/live?league=${card.league}&eventId=${card.id}`}
                    className="inline-flex items-center rounded-full border border-gold/40 bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-gold hover:bg-gold/10"
                  >
                    View live →
                  </Link>
                ) : null}
              </div>
            ) : null}
            <div className="mt-3 grid grid-cols-1 gap-1.5 md:grid-cols-3">
              <MarketColumn title="Spread" sides={card.spreads} card={card} />
              <MarketColumn title="Total" sides={card.totals} card={card} />
              <MarketColumn title="Moneyline" sides={card.moneylines} card={card} />
            </div>
          </article>
        );
      })}
    </div>
  );
}
