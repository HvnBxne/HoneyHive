"use client";

import { formatOdds } from "@/lib/http";
import type { Game } from "@/lib/types";
import { ParlayButton } from "./ParlayButton";

function signed(value: number | null | undefined) {
  if (value == null) return "";
  return value > 0 ? `+${value}` : `${value}`;
}

export function GameParlayButtons({ game }: { game: Game }) {
  const odds = game.odds;
  if (!odds) return null;
  const matchup = `${game.away.abbr} @ ${game.home.abbr}`;
  const href = `/games/${game.league}/${game.id}`;
  const shared = {
    league: game.league,
    title: matchup,
    matchup,
    href,
    eventId: game.id,
    homeAbbr: game.home.abbr,
    awayAbbr: game.away.abbr,
  };
  const buttons = [];

  if (odds.spreadAway?.line != null) {
    buttons.push(
      <ParlayButton
        key="spread-away"
        compact
        leg={{
          ...shared,
          id: `${game.id}:spread:away`,
          kind: "spread",
          selection: `${game.away.abbr} ${signed(odds.spreadAway.line)}`,
          line: odds.spreadAway.line,
          odds: odds.spreadAway.odds ?? -110,
          side: game.away.abbr,
        }}
      />,
    );
  }
  if (odds.spreadHome?.line != null) {
    buttons.push(
      <ParlayButton
        key="spread-home"
        compact
        leg={{
          ...shared,
          id: `${game.id}:spread:home`,
          kind: "spread",
          selection: `${game.home.abbr} ${signed(odds.spreadHome.line)}`,
          line: odds.spreadHome.line,
          odds: odds.spreadHome.odds ?? -110,
          side: game.home.abbr,
        }}
      />,
    );
  }
  if (odds.total != null) {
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
          odds: odds.over?.odds ?? -110,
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
          odds: odds.under?.odds ?? -110,
          side: "under",
        }}
      />,
    );
  }
  if (odds.mlAway?.odds != null) {
    buttons.push(
      <ParlayButton
        key="ml-away"
        compact
        leg={{
          ...shared,
          id: `${game.id}:ml:away`,
          kind: "moneyline",
          selection: `${game.away.abbr} ML ${formatOdds(odds.mlAway.odds)}`,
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
          selection: `${game.home.abbr} ML ${formatOdds(odds.mlHome.odds)}`,
          odds: odds.mlHome.odds,
          side: game.home.abbr,
        }}
      />,
    );
  }

  if (!buttons.length) return null;
  return <div className="mt-2 flex flex-wrap gap-1.5">{buttons}</div>;
}
