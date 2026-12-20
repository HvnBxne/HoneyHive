"use client";

import { isPregameLocked } from "@/lib/game-lock";
import { signedLine } from "@/lib/pick-label";
import type { Game } from "@/lib/types";
import { ParlayButton } from "./ParlayButton";
import { PregameLock } from "./PregameLock";

type Market = "spread" | "total" | "moneyline";

function sharedLeg(game: Game) {
  const matchup = `${game.away.abbr} @ ${game.home.abbr}`;
  return {
    league: game.league,
    title: matchup,
    matchup,
    href: `/games/${game.league}/${game.id}`,
    eventId: game.id,
    homeAbbr: game.home.abbr,
    awayAbbr: game.away.abbr,
  };
}

export function GameMarketButtons({ game, market }: { game: Game; market: Market }) {
  if (isPregameLocked(game.statusState, game.completed)) {
    const marketLabel = market === "spread" ? "Spread" : market === "total" ? "Total" : "Moneyline";
    return (
      <div className="mt-2 min-w-0">
        <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-muted">{marketLabel}</div>
        <PregameLock statusState={game.statusState} completed={game.completed} compact />
      </div>
    );
  }

  const odds = game.odds;
  if (!odds) return null;
  const shared = sharedLeg(game);
  const buttons = [];

  if (market === "spread") {
    if (odds.spreadAway?.line != null && odds.spreadAway.odds != null) {
      buttons.push(
        <ParlayButton
          key="spread-away"
          compact
          leg={{
            ...shared,
            id: `${game.id}:spread:away`,
            kind: "spread",
            selection: `${game.away.abbr} ${signedLine(odds.spreadAway.line)}`,
            line: odds.spreadAway.line,
            odds: odds.spreadAway.odds,
            side: game.away.abbr,
          }}
        />,
      );
    }
    if (odds.spreadHome?.line != null && odds.spreadHome.odds != null) {
      buttons.push(
        <ParlayButton
          key="spread-home"
          compact
          leg={{
            ...shared,
            id: `${game.id}:spread:home`,
            kind: "spread",
            selection: `${game.home.abbr} ${signedLine(odds.spreadHome.line)}`,
            line: odds.spreadHome.line,
            odds: odds.spreadHome.odds,
            side: game.home.abbr,
          }}
        />,
      );
    }
  }

  if (market === "total" && odds.total != null && odds.over?.odds != null && odds.under?.odds != null) {
    buttons.push(
      <ParlayButton
        key="total-over"
        compact
        leg={{
          ...shared,
          id: `${game.id}:total:over`,
          kind: "total",
          selection: `Over ${odds.total}`,
          line: odds.total,
          odds: odds.over.odds,
          side: "over",
        }}
      />,
    );
    buttons.push(
      <ParlayButton
        key="total-under"
        compact
        leg={{
          ...shared,
          id: `${game.id}:total:under`,
          kind: "total",
          selection: `Under ${odds.total}`,
          line: odds.total,
          odds: odds.under.odds,
          side: "under",
        }}
      />,
    );
  }

  if (market === "moneyline") {
    if (odds.mlAway?.odds != null) {
      buttons.push(
        <ParlayButton
          key="ml-away"
          compact
          leg={{
            ...shared,
            id: `${game.id}:ml:away`,
            kind: "moneyline",
            selection: `${game.away.abbr} ML`,
            odds: odds.mlAway.odds,
            side: game.away.abbr,
          }}
        />,
      );
    }
    if (odds.mlHome?.odds != null) {
      buttons.push(
        <ParlayButton
          key="ml-home"
          compact
          leg={{
            ...shared,
            id: `${game.id}:ml:home`,
            kind: "moneyline",
            selection: `${game.home.abbr} ML`,
            odds: odds.mlHome.odds,
            side: game.home.abbr,
          }}
        />,
      );
    }
  }

  if (!buttons.length) return null;
  return <div className="mt-2 flex flex-wrap gap-1.5">{buttons}</div>;
}

export function GameMarketStrip({ game }: { game: Game }) {
  const locked = isPregameLocked(game.statusState, game.completed);
  return (
    <div className={locked ? "mt-2 grid grid-cols-3 gap-1.5 sm:gap-2" : "mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3"}>
      <div className="min-w-0">
        <GameMarketButtons game={game} market="spread" />
      </div>
      <div className="min-w-0">
        <GameMarketButtons game={game} market="total" />
      </div>
      <div className="min-w-0">
        <GameMarketButtons game={game} market="moneyline" />
      </div>
    </div>
  );
}
