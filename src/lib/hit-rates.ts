import { average, median } from "./http";
import type { GameLogEntry, HitRates, HitWindow } from "./types";

export function normalizeTeamAbbr(value: string | null | undefined) {
  const abbr = (value ?? "").trim().toUpperCase();
  if (abbr === "JAC") return "JAX";
  if (abbr === "WAS") return "WSH";
  return abbr;
}

export function windowHits(values: number[], line: number, side: "over" | "under" = "over", requested = values.length): HitWindow {
  const finite = values.filter((value) => Number.isFinite(value));
  const pushes = finite.filter((value) => value === line).length;
  const decided = finite.filter((value) => value !== line);
  const hits = decided.filter((value) => (side === "over" ? value > line : value < line)).length;
  const label = finite.length < requested ? `${finite.length} available` : requested === 10 ? "Last 10" : requested === 5 ? "Last 5" : requested === 20 ? "Last 20" : `${finite.length} available`;
  return {
    hits,
    total: decided.length,
    pct: decided.length ? Math.round((hits / decided.length) * 1000) / 10 : null,
    pushes,
    available: finite.length,
    label: finite.length === 0 ? "0 available" : label,
  };
}

function dedupeGames(games: GameLogEntry[]) {
  const seen = new Set<string>();
  const unique: GameLogEntry[] = [];
  for (const game of games) {
    const key = game.eventId || `${game.date}:${game.opponentAbbr}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(game);
  }
  return unique;
}

export function valuesFor(
  games: GameLogEntry[],
  stat: string,
  filter?: { home?: boolean; opponentAbbr?: string },
) {
  const opponent = filter?.opponentAbbr ? normalizeTeamAbbr(filter.opponentAbbr) : "";
  return dedupeGames(games)
    .filter((game) => (filter?.home === undefined ? true : game.home === filter.home))
    .filter((game) => (opponent ? normalizeTeamAbbr(game.opponentAbbr) === opponent : true))
    .map((game) => game.stats[stat])
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
}

export function computeHitRates(
  games: GameLogEntry[],
  stat: string,
  line: number,
  side: "over" | "under" = "over",
  opponentAbbr?: string,
): HitRates {
  const unique = dedupeGames(games);
  const all = valuesFor(unique, stat);
  const home = valuesFor(unique, stat, { home: true });
  const away = valuesFor(unique, stat, { home: false });
  const h2h = opponentAbbr ? valuesFor(unique, stat, { opponentAbbr }) : [];
  return {
    l5: windowHits(all.slice(0, 5), line, side, 5),
    l10: windowHits(all.slice(0, 10), line, side, 10),
    l20: windowHits(all.slice(0, 20), line, side, 20),
    season: windowHits(all, line, side, all.length),
    h2h: windowHits(h2h, line, side, h2h.length),
    home: windowHits(home, line, side, home.length),
    away: windowHits(away, line, side, away.length),
  };
}

export function seriesStats(values: number[]) {
  return {
    average: average(values),
    median: median(values),
    n: values.length,
  };
}
