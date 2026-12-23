import type { GameBreakdown } from "./breakdown-types";
import type { ParlayLeg } from "./parlay";
import { signedLine } from "./pick-label";
import type { Game, LeagueId } from "./types";

export type LinesView = "all" | "games" | "props";

export const LINES_VIEWS: { id: LinesView; label: string }[] = [
  { id: "all", label: "All" },
  { id: "games", label: "Game Lines" },
  { id: "props", label: "Player Props" },
];

export type GameLineKind = "spread" | "total" | "moneyline";

export type GameLineSide = {
  id: string;
  kind: GameLineKind;
  label: string;
  line: number | null;
  odds: number | null;
  modelHit: number | null;
  projection: number | null;
  side: string;
};

export type GameLineCard = {
  id: string;
  league: LeagueId;
  matchup: string;
  startUtc: string;
  statusState: string;
  statusDetail: string;
  completed: boolean;
  away: { abbr: string; name: string; logo?: string };
  home: { abbr: string; name: string; logo?: string };
  book: string | null;
  projection: {
    awayScore: number | null;
    homeScore: number | null;
    total: number | null;
    spreadHome: number | null;
  } | null;
  spreads: GameLineSide[];
  totals: GameLineSide[];
  moneylines: GameLineSide[];
};

export type GameLineSort = "default" | "hit" | "edge" | "odds" | "name" | "highest-hit" | "hitRate" | "modelHit" | "composite" | "l5" | "l10" | "season";

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function winScale(league: LeagueId) {
  if (league === "nba") return 7.5;
  if (league === "mlb") return 1.15;
  if (league === "ncaaf") return 7;
  return 6.2;
}

function logisticPct(margin: number, scale: number) {
  const chance = 1 / (1 + Math.exp(-margin / scale));
  return Math.round(chance * 1000) / 10;
}

function totalHitChance(projection: number, line: number, side: "over" | "under") {
  const gap = side === "over" ? projection - line : line - projection;
  const scale = Math.max(Math.abs(line) * 0.18, 1.5);
  const chance = 50 + (gap / scale) * 18;
  return Math.round(clamp(chance, 34, 68) * 10) / 10;
}

function finite(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value);
}

export function postedGameLine(side: Pick<GameLineSide, "kind" | "line" | "odds">) {
  if (!finite(side.odds) || side.odds === 0) return false;
  if (side.kind === "moneyline") return true;
  return finite(side.line);
}

function payout(odds: number | null | undefined) {
  if (!finite(odds) || odds === 0) return Number.NEGATIVE_INFINITY;
  return odds > 0 ? 1 + odds / 100 : 1 + 100 / Math.abs(odds);
}

function projectionFor(game: Game, breakdowns: GameBreakdown[]) {
  const item = breakdowns.find((row) => row.id === game.id && row.league === game.league);
  if (!item) return null;
  return {
    awayScore: item.projection.awayScore,
    homeScore: item.projection.homeScore,
    total: item.projection.total,
    spreadHome: item.projection.spreadHome,
    winProbHome: item.projection.winProbHome,
    winProbAway: item.projection.winProbAway,
  };
}

function spreadSide(
  game: Game,
  side: "away" | "home",
  projection: ReturnType<typeof projectionFor>,
): GameLineSide | null {
  const market = side === "away" ? game.odds?.spreadAway : game.odds?.spreadHome;
  if (!finite(market?.line) && !finite(market?.odds)) return null;
  const abbr = side === "away" ? game.away.abbr : game.home.abbr;
  const line = finite(market?.line) ? market.line : null;
  const odds = finite(market?.odds) ? market.odds : null;
  let modelHit: number | null = null;
  let projected: number | null = null;
  if (projection?.awayScore != null && projection.homeScore != null && line != null) {
    const homeMargin = projection.homeScore - projection.awayScore;
    const coverMargin = side === "home" ? homeMargin + line : -homeMargin + line;
    modelHit = logisticPct(coverMargin, winScale(game.league));
    projected = side === "home" ? projection.spreadHome : projection.spreadHome == null ? null : -projection.spreadHome;
  }
  return {
    id: `${game.id}:spread:${side}`,
    kind: "spread",
    label: line == null ? `${abbr} spread` : `${abbr} ${signedLine(line)}`,
    line,
    odds,
    modelHit,
    projection: projected,
    side: abbr,
  };
}

function totalSide(
  game: Game,
  side: "over" | "under",
  projection: ReturnType<typeof projectionFor>,
): GameLineSide | null {
  const market = side === "over" ? game.odds?.over : game.odds?.under;
  const line = finite(market?.line) ? market.line : finite(game.odds?.total) ? game.odds.total : null;
  const odds = finite(market?.odds) ? market.odds : null;
  if (line == null && odds == null) return null;
  const modelHit = projection?.total != null && line != null ? totalHitChance(projection.total, line, side) : null;
  return {
    id: `${game.id}:total:${side}`,
    kind: "total",
    label: line == null ? (side === "over" ? "Over" : "Under") : `${side === "over" ? "Over" : "Under"} ${line}`,
    line,
    odds,
    modelHit,
    projection: projection?.total ?? null,
    side,
  };
}

function moneylineSide(
  game: Game,
  side: "away" | "home",
  projection: ReturnType<typeof projectionFor>,
): GameLineSide | null {
  const market = side === "away" ? game.odds?.mlAway : game.odds?.mlHome;
  if (!finite(market?.odds)) return null;
  const abbr = side === "away" ? game.away.abbr : game.home.abbr;
  let modelHit = side === "home" ? projection?.winProbHome ?? null : projection?.winProbAway ?? null;
  if (modelHit == null && projection?.awayScore != null && projection.homeScore != null) {
    const homeMargin = projection.homeScore - projection.awayScore;
    modelHit = logisticPct(side === "home" ? homeMargin : -homeMargin, winScale(game.league));
  }
  return {
    id: `${game.id}:ml:${side}`,
    kind: "moneyline",
    label: `${abbr} ML`,
    line: null,
    odds: market.odds,
    modelHit,
    projection: side === "home" ? projection?.homeScore ?? null : projection?.awayScore ?? null,
    side: abbr,
  };
}

export function gameIsUpcoming(game: Pick<Game, "statusState" | "completed">) {
  return game.statusState !== "post" && !game.completed;
}

export function buildGameLineCards(games: Game[], breakdowns: GameBreakdown[] = []): GameLineCard[] {
  return games
    .filter(gameIsUpcoming)
    .sort((a, b) => a.startUtc.localeCompare(b.startUtc) || a.id.localeCompare(b.id))
    .map((game) => {
      const projection = projectionFor(game, breakdowns);
      return {
        id: game.id,
        league: game.league,
        matchup: `${game.away.abbr} @ ${game.home.abbr}`,
        startUtc: game.startUtc,
        statusState: game.statusState,
        statusDetail: game.statusDetail,
        completed: Boolean(game.completed),
        away: { abbr: game.away.abbr, name: game.away.shortName || game.away.name, logo: game.away.logo },
        home: { abbr: game.home.abbr, name: game.home.shortName || game.home.name, logo: game.home.logo },
        book: game.odds?.provider || game.odds?.lineLabel || null,
        projection: projection
          ? {
              awayScore: projection.awayScore,
              homeScore: projection.homeScore,
              total: projection.total,
              spreadHome: projection.spreadHome,
            }
          : null,
        spreads: [spreadSide(game, "away", projection), spreadSide(game, "home", projection)].filter((row): row is GameLineSide => Boolean(row)),
        totals: [totalSide(game, "over", projection), totalSide(game, "under", projection)].filter((row): row is GameLineSide => Boolean(row)),
        moneylines: [moneylineSide(game, "away", projection), moneylineSide(game, "home", projection)].filter((row): row is GameLineSide => Boolean(row)),
      };
    });
}

export function filterGameLineCards(cards: GameLineCard[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return cards;
  return cards.filter((card) =>
    [card.matchup, card.away.abbr, card.home.abbr, card.away.name, card.home.name, card.book]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(needle)),
  );
}

function bestHit(card: GameLineCard) {
  const hits = [...card.spreads, ...card.totals, ...card.moneylines]
    .map((side) => side.modelHit)
    .filter((value): value is number => value != null);
  return hits.length ? Math.max(...hits) : Number.NEGATIVE_INFINITY;
}

function bestPayout(card: GameLineCard) {
  const values = [...card.spreads, ...card.totals, ...card.moneylines].map((side) => payout(side.odds));
  return values.length ? Math.max(...values) : Number.NEGATIVE_INFINITY;
}

export function sortGameLineCards(cards: GameLineCard[], sort: GameLineSort) {
  const mode =
    sort === "highest-hit" || sort === "hitRate" || sort === "modelHit" || sort === "l5" || sort === "l10" || sort === "season"
      ? "hit"
      : sort === "composite"
        ? "edge"
        : sort;
  if (mode === "default") return cards;
  return [...cards].sort((a, b) => {
    if (mode === "hit" || mode === "edge") return bestHit(b) - bestHit(a) || a.startUtc.localeCompare(b.startUtc);
    if (mode === "odds") return bestPayout(b) - bestPayout(a) || a.startUtc.localeCompare(b.startUtc);
    if (mode === "name") return a.matchup.localeCompare(b.matchup);
    return a.startUtc.localeCompare(b.startUtc);
  });
}

export function gameLineLeg(card: GameLineCard, side: GameLineSide): ParlayLeg {
  return {
    id: side.id,
    league: card.league,
    kind: side.kind,
    title: card.matchup,
    matchup: card.matchup,
    selection: side.label,
    line: side.line,
    odds: side.odds,
    href: `/games/${card.league}/${card.id}`,
    eventId: card.id,
    homeAbbr: card.home.abbr,
    awayAbbr: card.away.abbr,
    side: side.side,
    live: card.statusState === "in",
    book: card.book,
  };
}

export function cardHasPostedLines(card: GameLineCard) {
  return [...card.spreads, ...card.totals, ...card.moneylines].some(postedGameLine);
}
