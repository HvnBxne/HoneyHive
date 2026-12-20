import { normalizeName } from "./http";
import { MARKET_STAT } from "./leagues";
import { resolveStatKey, statDisplayLabel } from "./pick-label";
import type { PropBoardRow } from "./prop-board";
import { canonicalSportsbookId, filterPropForBook, type PreferredBookId } from "./sportsbooks";
import type { Game, LivePick, Provenance } from "./types";

const EMPTY_SIDE = { line: null, odds: null, book: null };

const STAT_MARKET: Record<string, string> = {
  passingYards: "passing-yards",
  rushingYards: "rushing-yards",
  receivingYards: "receiving-yards",
  receptions: "receptions",
  anytimeTouchdowns: "touchdowns",
  passingTouchdowns: "passing-tds",
  points: "points",
  totalRebounds: "rebounds",
  rebounds: "rebounds",
  assists: "assists",
  hits: "hits",
  homeRuns: "home-runs",
  strikeouts: "strikeouts",
  RBIs: "rbis",
  rbis: "rbis",
};

export function livePropAnchor(playerName: string) {
  return `live-prop-${playerName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

export function livePropSideKey(pick: Pick<LivePick, "playerName" | "statType" | "marketKey" | "side" | "line" | "book">) {
  return [
    normalizeName(pick.playerName ?? ""),
    pick.marketKey || pick.statType || "",
    pick.side ?? "",
    pick.line ?? "",
    canonicalSportsbookId(pick.book) || "",
  ].join(":");
}

export function dedupeLivePropPicks(picks: LivePick[]) {
  const seen = new Set<string>();
  const unique: LivePick[] = [];
  for (const pick of picks) {
    if (pick.kind !== "prop" || pick.odds == null || !pick.selection) continue;
    const key = livePropSideKey(pick);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(pick);
  }
  return unique;
}

function marketKeyFor(pick: LivePick) {
  if (pick.marketKey) return pick.marketKey;
  if (pick.statType && STAT_MARKET[pick.statType]) return STAT_MARKET[pick.statType];
  const resolved = resolveStatKey(pick.statType);
  if (resolved && STAT_MARKET[resolved]) return STAT_MARKET[resolved];
  return pick.statType || "prop";
}

function marketLabel(pick: LivePick) {
  return statDisplayLabel(pick.marketKey || pick.statType || pick.market, "full");
}

function rowGroupKey(pick: LivePick) {
  if (pick.propRowId) return pick.propRowId;
  const line = pick.line ?? "";
  return `${normalizeName(pick.playerName ?? "")}:${marketKeyFor(pick)}:${line}:${canonicalSportsbookId(pick.book) || ""}`;
}

function provenanceOf(pick: LivePick): Provenance {
  return pick.provenance[0] ?? { kind: "LIVE", source: "HoneyHive live props" };
}

export function groupLivePropRows(picks: LivePick[], game?: Game | null): PropBoardRow[] {
  const unique = dedupeLivePropPicks(picks);
  const groups = new Map<string, LivePick[]>();
  for (const pick of unique) {
    const key = rowGroupKey(pick);
    const list = groups.get(key);
    if (list) list.push(pick);
    else groups.set(key, [pick]);
  }

  const rows: Array<{ row: PropBoardRow; score: number }> = [];
  for (const [key, group] of groups) {
    const first = group[0];
    if (!first?.playerName) continue;
    const over = group.find((pick) => pick.side === "over");
    const under = group.find((pick) => pick.side === "under");
    const marketKey = marketKeyFor(first);
    rows.push({
      score: Math.max(...group.map((pick) => pick.score)),
      row: {
        id: `live-prop:${first.eventId}:${key}`,
        eventId: first.eventId,
        league: first.league,
        playerName: first.playerName,
        espnPlayerId: first.espnPlayerId ?? first.playerId,
        headshot: first.headshot,
        teamHint: first.teamHint,
        position: first.position,
        matchup: first.matchup || (game ? `${game.away.abbr} @ ${game.home.abbr}` : undefined),
        market: marketLabel(first),
        marketKey,
        stat: first.statType ?? MARKET_STAT[marketKey] ?? marketKey,
        over: over ? { line: over.line ?? null, odds: over.odds ?? null, book: over.book ?? null } : EMPTY_SIDE,
        under: under ? { line: under.line ?? null, odds: under.odds ?? null, book: under.book ?? null } : EMPTY_SIDE,
        gameState: "in",
        provenance: provenanceOf(first),
      },
    });
  }

  return rows
    .sort((a, b) => b.score - a.score || a.row.playerName.localeCompare(b.row.playerName))
    .map((entry) => entry.row);
}

function samePlayerMarket(left: PropBoardRow, right: PropBoardRow) {
  return normalizeName(left.playerName) === normalizeName(right.playerName) && left.marketKey === right.marketKey;
}

function lineDistance(row: PropBoardRow, live: PropBoardRow) {
  const liveLine = live.over.line ?? live.under.line;
  const rowLine = row.over.line ?? row.under.line;
  if (liveLine == null || rowLine == null) return Number.POSITIVE_INFINITY;
  return Math.abs(liveLine - rowLine);
}

function keepOpenSide(
  live: { line: number | null; odds: number | null; book: string | null },
  enriched: { line: number | null; odds: number | null; book: string | null },
) {
  if (live.odds == null) return EMPTY_SIDE;
  return {
    line: live.line ?? enriched.line,
    odds: live.odds ?? enriched.odds,
    book: live.book ?? enriched.book,
  };
}

export function mergeLivePropEnrichment(liveRows: PropBoardRow[], enrichedRows: PropBoardRow[]) {
  return liveRows.map((live) => {
    const candidates = enrichedRows.filter((row) => samePlayerMarket(row, live));
    const match = [...candidates].sort((a, b) => lineDistance(a, live) - lineDistance(b, live))[0];
    if (!match) return live;
    const overOpen = live.over.odds != null;
    const underOpen = live.under.odds != null;
    return {
      ...match,
      ...live,
      espnPlayerId: live.espnPlayerId || match.espnPlayerId,
      headshot: live.headshot || match.headshot,
      teamHint: live.teamHint || match.teamHint,
      position: live.position || match.position,
      market: statDisplayLabel(live.marketKey || match.marketKey || match.market || live.market, "full"),
      marketKey: live.marketKey || match.marketKey,
      stat: live.stat || match.stat,
      over: keepOpenSide(live.over, match.over),
      under: keepOpenSide(live.under, match.under),
      bookLines: match.bookLines,
      hitRates: match.hitRates,
      model: match.model,
      sides: {
        over: overOpen ? match.sides?.over ?? null : null,
        under: underOpen ? match.sides?.under ?? null : null,
      },
    } satisfies PropBoardRow;
  });
}

export function filterLivePropRowForBook(row: PropBoardRow, bookId: PreferredBookId) {
  const filtered = filterPropForBook(row, bookId);
  if (!filtered) return null;
  const over = row.over.odds != null && filtered.over.odds != null ? filtered.over : EMPTY_SIDE;
  const under = row.under.odds != null && filtered.under.odds != null ? filtered.under : EMPTY_SIDE;
  if (over.odds == null && under.odds == null) return null;
  return { ...filtered, over, under };
}
