import type { Game, LeagueId, PickLeg, PickMarket } from "./types";

type LegLike = {
  id: string;
  league: LeagueId;
  kind: "spread" | "total" | "moneyline" | "prop" | "insight";
  title: string;
  matchup: string;
  selection: string;
  line?: number | null;
  odds?: number | null;
  href?: string;
  playerName?: string;
  playerId?: string;
  headshot?: string;
  eventId?: string;
  side?: string;
  statType?: string;
  homeAbbr?: string;
  awayAbbr?: string;
};

const ABBR_ALIAS: Record<string, string> = {
  LA: "LAR",
  JAC: "JAX",
  WAS: "WSH",
  WF: "WAKE",
  NY: "NYK",
  GS: "GSW",
  NO: "NOP",
  SA: "SAS",
  UTAH: "UTA",
  PHO: "PHX",
  BK: "BKN",
  BRK: "BKN",
};

export function normalizeAbbr(value: string) {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function abbrEquals(a?: string | null, b?: string | null) {
  if (!a || !b) return false;
  const left = normalizeAbbr(a);
  const right = normalizeAbbr(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const leftAlias = ABBR_ALIAS[left];
  const rightAlias = ABBR_ALIAS[right];
  return leftAlias === right || rightAlias === left || (leftAlias != null && leftAlias === rightAlias);
}

function nameEquals(a?: string | null, b?: string | null) {
  if (!a || !b) return false;
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  return left === right || left.includes(right) || right.includes(left);
}

export function parseMatchup(matchup?: string | null): { away?: string; home?: string; unordered?: [string, string] } | null {
  if (!matchup) return null;
  const at = matchup.split(/\s+@\s+/);
  if (at.length === 2) {
    return { away: at[0].trim(), home: at[1].trim() };
  }
  const vs = matchup.split(/\s+vs\.?\s+/i);
  if (vs.length === 2) {
    return { home: vs[0].trim(), away: vs[1].trim(), unordered: [vs[0].trim(), vs[1].trim()] };
  }
  return null;
}

export function gameMatchesMatchup(game: Pick<Game, "away" | "home">, matchup?: string | null) {
  const parsed = parseMatchup(matchup);
  if (parsed?.away && parsed.home) {
    if (abbrEquals(game.away.abbr, parsed.away) && abbrEquals(game.home.abbr, parsed.home)) return true;
    if (nameEquals(game.away.name, parsed.away) && nameEquals(game.home.name, parsed.home)) return true;
  }
  if (parsed?.unordered) {
    const [a, b] = parsed.unordered;
    if (
      (abbrEquals(game.home.abbr, a) && abbrEquals(game.away.abbr, b)) ||
      (abbrEquals(game.home.abbr, b) && abbrEquals(game.away.abbr, a))
    ) {
      return true;
    }
  }
  if (matchup) {
    const text = matchup.toUpperCase();
    const awayHit = [game.away.abbr, game.away.shortName, game.away.name].some((token) => token && text.includes(token.toUpperCase()));
    const homeHit = [game.home.abbr, game.home.shortName, game.home.name].some((token) => token && text.includes(token.toUpperCase()));
    if (awayHit && homeHit) return true;
  }
  return false;
}

export function findGameFromMatchup<T extends Pick<Game, "id" | "away" | "home">>(games: T[], matchup?: string | null) {
  return games.find((game) => gameMatchesMatchup(game, matchup));
}

export function eventIdFromHref(href?: string) {
  const match = href?.match(/\/games\/(?:ncaaf|nba|mlb|nfl)\/(\d+)/);
  return match?.[1];
}

export function marketFromKind(kind: LegLike["kind"]): PickLeg["market"] {
  if (kind === "spread" || kind === "total" || kind === "moneyline" || kind === "prop") return kind;
  return "insight";
}

export function inferSide(leg: Pick<LegLike, "kind" | "side" | "selection" | "playerName">) {
  if (leg.side) return leg.side;
  const selection = leg.selection.trim();
  if (leg.kind === "total" || leg.kind === "prop") {
    if (/\bunder\b/i.test(selection)) return "under";
    if (/\bover\b/i.test(selection)) return "over";
  }
  const token = selection.split(/\s+/)[0];
  return token || undefined;
}

export function toPickLeg(leg: LegLike): PickLeg {
  return {
    id: leg.id,
    league: leg.league,
    eventId: leg.eventId ?? eventIdFromHref(leg.href),
    matchup: leg.matchup,
    market: marketFromKind(leg.kind),
    side: inferSide(leg),
    line: leg.line ?? null,
    playerName: leg.playerName,
    playerId: leg.playerId,
    headshot: leg.headshot,
    statType: leg.statType,
    odds: leg.odds ?? null,
    selection: leg.selection,
    title: leg.title,
    homeAbbr: leg.homeAbbr,
    awayAbbr: leg.awayAbbr,
    result: "pending",
  };
}

export function toPickLegs(legs: LegLike[]): PickLeg[] {
  return legs.map(toPickLeg);
}

export function slipKey(legs: { id: string }[]) {
  return legs
    .map((leg) => leg.id)
    .slice()
    .sort()
    .join("|");
}

export function isGradableMarket(market?: string): market is PickMarket {
  return market === "spread" || market === "total" || market === "moneyline" || market === "prop";
}

export function canAutoGradePick(pick: {
  result?: string;
  market?: string;
  gameId?: string;
  matchup?: string;
  legs?: PickLeg[];
  league?: LeagueId;
}) {
  if (pick.result && pick.result !== "pending") return false;
  if (pick.legs?.length) {
    return pick.legs.some((leg) => isGradableMarket(leg.market) && (leg.eventId || leg.matchup || leg.playerName));
  }
  return isGradableMarket(pick.market) && Boolean(pick.gameId || pick.matchup);
}
