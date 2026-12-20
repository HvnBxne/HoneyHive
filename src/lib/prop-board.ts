import { MARKET_STAT } from "./leagues";
import { shortPropMarket } from "./pick-label";
import { gameMatchesMatchup } from "./pick-legs";
import { propRowSide, propSideView, type SidedPropRow } from "./prop-side";
import type { ParlayLeg } from "./parlay";
import type { Game, LeagueId } from "./types";

export const PROP_MARKETS: Record<LeagueId, { key: string; label: string }[]> = {
  nfl: [
    { key: "passing-yards", label: "Pass Yds" },
    { key: "rushing-yards", label: "Rush Yds" },
    { key: "receiving-yards", label: "Rec Yds" },
    { key: "receptions", label: "Receptions" },
    { key: "touchdowns", label: "Touchdowns" },
    { key: "all", label: "All" },
  ],
  ncaaf: [
    { key: "passing-yards", label: "Pass Yds" },
    { key: "rushing-yards", label: "Rush Yds" },
    { key: "receiving-yards", label: "Rec Yds" },
    { key: "all", label: "All" },
  ],
  nba: [
    { key: "points", label: "Points" },
    { key: "rebounds", label: "Rebounds" },
    { key: "assists", label: "Assists" },
    { key: "all", label: "All" },
  ],
  mlb: [
    { key: "hits", label: "Hits" },
    { key: "home-runs", label: "HR" },
    { key: "strikeouts", label: "Ks" },
    { key: "rbis", label: "RBIs" },
    { key: "all", label: "All" },
  ],
};

export const PROP_POSITIONS: Record<LeagueId, string[]> = {
  nfl: ["All", "QB", "RB", "WR", "TE"],
  ncaaf: ["All", "QB", "RB", "WR", "TE"],
  nba: ["All", "G", "F", "C"],
  mlb: ["All", "Pitchers", "Batters"],
};

export type PropSort = "default" | "hit" | "edge" | "odds";

export const PROP_SORTS: { key: PropSort; label: string }[] = [
  { key: "default", label: "Default" },
  { key: "hit", label: "Highest Hit Chance" },
  { key: "edge", label: "Highest Composite Score" },
  { key: "odds", label: "Best Odds" },
];

export type PropBoardRow = SidedPropRow & { espnPlayerId?: string; stat?: string };

export function selectedSide(row: PropBoardRow, chosen?: "over" | "under") {
  if (chosen === "under" && (row.under.line != null || row.sides?.under)) return "under";
  if (chosen === "over" && (row.over.line != null || row.sides?.over)) return "over";
  return propRowSide(row);
}

export function touchdownHitNote(row: PropBoardRow, side: "over" | "under" = propRowSide(row)) {
  const window = propSideView(row, side).hitRates?.l10;
  if (!window || window.total <= 0) return null;
  if (row.marketKey === "touchdowns") return `Scored a TD in ${window.hits} of last ${window.total}`;
  if (row.marketKey === "passing-tds") {
    const line = side === "over" ? row.over.line : row.under.line;
    if (line == null) return null;
    return `${Math.floor(line) + 1}+ Pass TDs in ${window.hits} of last ${window.total}`;
  }
  return null;
}

function propSelection(row: PropBoardRow, side: "over" | "under") {
  if (row.marketKey === "touchdowns") return "Anytime TD";
  const line = side === "over" ? row.over.line : row.under.line;
  const unit = shortPropMarket(row.market, row.marketKey);
  return `${side === "over" ? "Over" : "Under"} ${line ?? ""} ${unit}`.trim();
}

export function propHref(row: PropBoardRow, side: "over" | "under", matched: Game | null) {
  if (!row.espnPlayerId) return `/props?league=${row.league}&q=${encodeURIComponent(row.playerName)}`;
  const offer = side === "over" ? row.over : row.under;
  const params = new URLSearchParams({
    stat: row.stat ?? "",
    line: offer.line == null ? "" : String(offer.line),
    side,
    name: row.playerName,
    book: offer.book ?? "",
    odds: offer.odds == null ? "" : String(offer.odds),
    event: matched?.id ?? row.eventId ?? "",
    player: row.espnPlayerId,
    period: "game",
    market: row.marketKey,
  });
  return `/props/${row.league}/${row.espnPlayerId}?${params.toString()}`;
}

export function propLeg(row: PropBoardRow, side: "over" | "under", href: string, matched: Game | null): ParlayLeg {
  const line = side === "over" ? row.over.line : row.under.line;
  const odds = side === "over" ? row.over.odds : row.under.odds;
  const book = side === "over" ? row.over.book : row.under.book;
  return {
    id: `${row.id}:${side}`,
    league: row.league,
    kind: "prop",
    title: `${row.playerName} ${row.market}`,
    matchup: row.matchup ?? row.playerName,
    selection: propSelection(row, side),
    line,
    odds,
    book,
    playerName: row.playerName,
    playerId: row.espnPlayerId,
    headshot: row.headshot,
    href,
    side,
    statType: row.stat ?? MARKET_STAT[row.marketKey] ?? row.marketKey,
    eventId: matched?.id,
    homeAbbr: matched?.home.abbr,
    awayAbbr: matched?.away.abbr,
  };
}

export function historicalHitRate(row: PropBoardRow, side: "over" | "under" = propRowSide(row)) {
  const rates = propSideView(row, side).hitRates;
  return rates?.l10.pct ?? rates?.season.pct ?? rates?.l20.pct ?? rates?.l5.pct ?? null;
}

function hitChance(row: PropBoardRow, side: "over" | "under" = propRowSide(row)) {
  const model = propSideView(row, side).model?.hitProbability;
  if (typeof model === "number" && Number.isFinite(model)) return model;
  return null;
}

function edgeRank(row: PropBoardRow, side: "over" | "under" = propRowSide(row)) {
  const score = propSideView(row, side).model?.compositeScore;
  return typeof score === "number" && Number.isFinite(score) ? score : null;
}

function payout(odds: number | null | undefined) {
  if (odds == null || !Number.isFinite(odds) || odds === 0) return null;
  return odds > 0 ? 1 + odds / 100 : 1 + 100 / Math.abs(odds);
}

function bestPayout(row: PropBoardRow) {
  const values = [payout(row.over.odds), payout(row.under.odds)].filter((value): value is number => value != null);
  return values.length ? Math.max(...values) : null;
}

function compareDesc(left: number | null, right: number | null) {
  return (right ?? -1) - (left ?? -1);
}

export function sortPropRows(rows: PropBoardRow[], sort: PropSort, sides: Record<string, "over" | "under">) {
  if (sort === "default") return rows;
  return [...rows].sort((a, b) => {
    const sideA = selectedSide(a, sides[a.id]);
    const sideB = selectedSide(b, sides[b.id]);
    if (sort === "hit") {
      return compareDesc(hitChance(a, sideA), hitChance(b, sideB)) || compareDesc(edgeRank(a, sideA), edgeRank(b, sideB));
    }
    if (sort === "edge") {
      return compareDesc(edgeRank(a, sideA), edgeRank(b, sideB)) || compareDesc(hitChance(a, sideA), hitChance(b, sideB));
    }
    return compareDesc(bestPayout(a), bestPayout(b)) || compareDesc(hitChance(a, sideA), hitChance(b, sideB));
  });
}

export function propBelongsToGame(
  row: Pick<PropBoardRow, "league" | "eventId" | "matchup">,
  game: { id: string; league: string; away: { abbr: string; name: string }; home: { abbr: string; name: string } },
) {
  if (row.league !== game.league) return false;
  if (row.eventId && row.eventId === game.id) return true;
  return gameMatchesMatchup(
    {
      away: { id: "", abbr: game.away.abbr, name: game.away.name, shortName: game.away.name },
      home: { id: "", abbr: game.home.abbr, name: game.home.name, shortName: game.home.name },
    },
    row.matchup,
  );
}

export function marketMatchesFilter(row: PropBoardRow, market: string) {
  if (!market || market === "all") return true;
  if (market === "touchdowns") return row.marketKey === "touchdowns" || row.marketKey === "passing-tds";
  return row.marketKey === market;
}
