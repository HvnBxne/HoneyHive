import { average, median } from "./http";
import type { GameLogEntry, HitRates, HitWindow } from "./types";

export function windowHits(values: number[], line: number, side: "over" | "under" = "over"): HitWindow {
  const decided = values.filter((v) => v !== line);
  const hits = decided.filter((v) => (side === "over" ? v > line : v < line)).length;
  return {
    hits,
    total: decided.length,
    pct: decided.length ? Math.round((hits / decided.length) * 1000) / 10 : null,
  };
}

export function valuesFor(
  games: GameLogEntry[],
  stat: string,
  filter?: { home?: boolean; opponentAbbr?: string },
) {
  return games
    .filter((g) => (filter?.home === undefined ? true : g.home === filter.home))
    .filter((g) => (filter?.opponentAbbr ? g.opponentAbbr === filter.opponentAbbr : true))
    .map((g) => g.stats[stat])
    .filter((v): v is number => typeof v === "number");
}

export function computeHitRates(
  games: GameLogEntry[],
  stat: string,
  line: number,
  side: "over" | "under" = "over",
  opponentAbbr?: string,
): HitRates {
  const all = valuesFor(games, stat);
  const home = valuesFor(games, stat, { home: true });
  const away = valuesFor(games, stat, { home: false });
  const h2h = opponentAbbr ? valuesFor(games, stat, { opponentAbbr }) : [];
  return {
    l5: windowHits(all.slice(0, 5), line, side),
    l10: windowHits(all.slice(0, 10), line, side),
    l20: windowHits(all.slice(0, 20), line, side),
    season: windowHits(all, line, side),
    h2h: windowHits(h2h, line, side),
    home: windowHits(home, line, side),
    away: windowHits(away, line, side),
  };
}

export function seriesStats(values: number[]) {
  return {
    average: average(values),
    median: median(values),
    n: values.length,
  };
}
