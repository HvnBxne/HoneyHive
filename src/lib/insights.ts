import { applyPreferredBookToGames } from "./book-lines";
import { getBoardWithLines, getMlbResearchWithLines } from "./lines";
import { bookDisplayName, type PreferredBookId } from "./sportsbooks";
import { computeHitRates } from "./hit-rates";
import { getPlayerGameLog, findPlayerId } from "./espn";
import { LEAGUE_MAP, MARKET_STAT } from "./leagues";
import { americanToImplied, nowIso } from "./http";
import { noVigPair } from "./odds";
import { fullPropMarket } from "./pick-label";
import { findGameFromMatchup } from "./pick-legs";
import { getProps } from "./props";
import { deriveSignals, getSplits, matchSplitToGame } from "./splits";
import type { EdgeRow, InsightCard, LeagueId, SplitSignal } from "./types";

const ACTIVE: LeagueId[] = ["nfl", "nba", "ncaaf", "mlb"];

function moneylineOddsForLabel(game: { home: { abbr: string; name: string; shortName: string }; away: { abbr: string; name: string; shortName: string }; odds?: { mlHome?: { odds?: number | null }; mlAway?: { odds?: number | null } } | null }, label: string) {
  const needle = label.toLowerCase();
  if ([game.home.abbr, game.home.name, game.home.shortName].some((value) => value && needle.includes(value.toLowerCase()))) {
    return game.odds?.mlHome?.odds ?? null;
  }
  if ([game.away.abbr, game.away.name, game.away.shortName].some((value) => value && needle.includes(value.toLowerCase()))) {
    return game.odds?.mlAway?.odds ?? null;
  }
  return null;
}

export function pickInsightSignal(game: { home: { abbr: string; name: string; shortName: string }; away: { abbr: string; name: string; shortName: string }; odds?: { mlHome?: { odds?: number | null }; mlAway?: { odds?: number | null } } | null }, signals: SplitSignal[]) {
  const usable = signals.filter((signal) => {
    if (signal.type !== "SHARP_DIVERGENCE" || signal.market !== "moneyline") return true;
    const odds = moneylineOddsForLabel(game, signal.side ?? "");
    return odds == null || odds <= 180;
  });
  return usable.find((s) => s.type === "SHARP_DIVERGENCE") ?? usable.find((s) => s.type === "REVERSE_LINE_MOVE") ?? usable[0];
}

async function insightsForLeague(lg: LeagueId): Promise<InsightCard[]> {
  const cards: InsightCard[] = [];
  if (lg === "mlb") {
    const current = await getBoardWithLines("mlb");
    if (current.offseason) {
      cards.push({
        id: "mlb-offseason",
        league: "mlb",
        title: "MLB is in the offseason",
        body: "Live MLB games, props, and public splits are paused. You can still research 2026 player game logs, last-season results, and saved picks.",
        href: "/breakdowns?league=mlb",
        tags: ["offseason"],
        provenance: { kind: "LIVE", source: "ESPN", fetchedAt: current.fetchedAt },
      });
      return cards;
    }
  }
  const [board, splits] = await Promise.all([getBoardWithLines(lg), getSplits(lg)]);
  for (const game of board.games.slice(0, 12)) {
    const split = matchSplitToGame(game, splits.games);
    const signals = deriveSignals(game, split);
    const featured = pickInsightSignal(game, signals);
    if (featured) {
      cards.push({
        id: `${game.id}-${featured.type}-${featured.market}`,
        league: lg,
        title: `${featured.label}: ${game.away.abbr} @ ${game.home.abbr}`,
        body: featured.detail,
        href: `/games/${lg}/${game.id}`,
        tags: [featured.type, "splits"],
        provenance: { kind: "MODEL", source: "HoneyHive", fetchedAt: nowIso(), note: "Derived from live splits and ESPN lines" },
        matchup: `${game.away.abbr} @ ${game.home.abbr}`,
        startUtc: game.startUtc,
        eventId: game.id,
        homeAbbr: game.home.abbr,
        awayAbbr: game.away.abbr,
      });
    }
    if (game.statusState === "pre" && game.odds?.spreadAway?.openLine != null && game.odds.spreadAway.line != null) {
      const move = game.odds.spreadAway.line - game.odds.spreadAway.openLine;
      if (Math.abs(move) >= 1) {
        const open = game.odds.spreadAway.openLine;
        const close = game.odds.spreadAway.line;
        cards.push({
          id: `${game.id}-move`,
          league: lg,
          title: `Line move: ${game.away.abbr} spread`,
          body: `${game.away.abbr} opened ${open > 0 ? "+" : ""}${open} and is now ${close > 0 ? "+" : ""}${close} (${game.odds.provider}). The current line already reflects that move, so this is context rather than a fresh edge.`,
          href: `/games/${lg}/${game.id}`,
          tags: ["line-move"],
          provenance: { kind: "LIVE", source: "ESPN / DraftKings", fetchedAt: board.fetchedAt },
          matchup: `${game.away.abbr} @ ${game.home.abbr}`,
          startUtc: game.startUtc,
          eventId: game.id,
          homeAbbr: game.home.abbr,
          awayAbbr: game.away.abbr,
          kind: "spread",
          side: game.away.abbr,
          line: close,
          odds: game.odds.spreadAway.odds ?? null,
          pickLabel: `${game.away.abbr} ${close > 0 ? "+" : ""}${close}`,
          book: game.odds.provider ?? null,
        });
      }
    }
  }

  const market = LEAGUE_MAP[lg].propMarkets[0];
  try {
    const props = await getProps(lg, market.key);
    const sample = props.rows.slice(0, 8);
    const propCards = await Promise.all(
      sample.map(async (prop) => {
        const line = prop.over.line ?? prop.under.line;
        if (line == null) return null;
        const playerId = await findPlayerId(lg, prop.playerName);
        if (!playerId) return null;
        const log = await getPlayerGameLog(lg, playerId);
        const stat = MARKET_STAT[prop.marketKey] ?? MARKET_STAT[prop.market] ?? MARKET_STAT[market.key] ?? market.stat;
        const rates = computeHitRates(log.games, stat, line, "over");
        if ((rates.l10.pct ?? 0) >= 80 && rates.l10.total >= 8) {
          const game = findGameFromMatchup(board.games, prop.matchup);
          const card: InsightCard = {
            id: `${prop.id}-l10`,
            league: lg,
            title: `${prop.playerName} ${fullPropMarket(prop.market, prop.marketKey)} Over ${line}`,
            body: `${prop.playerName} has cleared ${line} in ${rates.l10.hits} of the last ${rates.l10.total} games.`,
            href: `/props/${lg}/${playerId}?stat=${encodeURIComponent(stat)}&line=${line}&name=${encodeURIComponent(prop.playerName)}`,
            tags: ["hit-rate", "prop"],
            provenance: { kind: "MODEL", source: "HoneyHive + ESPN game log", fetchedAt: nowIso() },
            playerName: prop.playerName,
            playerId,
            headshot: prop.headshot,
            matchup: prop.matchup ?? (game ? `${game.away.abbr} @ ${game.home.abbr}` : undefined),
            startUtc: game?.startUtc,
            eventId: game?.id,
            homeAbbr: game?.home.abbr,
            awayAbbr: game?.away.abbr,
            pickLabel: `Over ${line}`,
            hitPct: rates.l10.pct,
            line,
            odds: prop.over.odds,
            side: "over",
            statType: prop.marketKey,
            book: prop.over.book,
            kind: "prop",
          };
          return card;
        }
        return null;
      }),
    );
    for (const card of propCards) {
      if (card) cards.push(card);
    }
  } catch {
    // props optional for insights
  }
  return cards;
}

export async function buildInsights(league?: LeagueId): Promise<InsightCard[]> {
  const leagues = league ? [league] : ACTIVE;
  const groups = await Promise.all(leagues.map((lg) => insightsForLeague(lg).catch(() => [] as InsightCard[])));
  return groups.flat().slice(0, 40);
}

export async function buildEdges(league?: LeagueId, bookId: PreferredBookId = "all"): Promise<EdgeRow[]> {
  const leagues = league ? [league] : (["nfl", "nba", "ncaaf"] as LeagueId[]);
  const groups = await Promise.all(
    leagues.map(async (lg) => {
      const rows: EdgeRow[] = [];
      const board = lg === "mlb" ? await getMlbResearchWithLines() : await getBoardWithLines(lg);
      const games = await applyPreferredBookToGames(lg, board.games, bookId);
      const bookNote =
        bookId === "all"
          ? "True fair chance from the DraftKings moneyline after removing the sportsbook fee"
          : `True fair chance from the ${bookDisplayName(bookId)} moneyline after removing the sportsbook fee`;
      for (const game of games) {
        const mlHome = game.odds?.mlHome?.odds;
        const mlAway = game.odds?.mlAway?.odds;
        if (mlHome == null || mlAway == null) continue;
        const fair = noVigPair(mlAway, mlHome);
        const awayImplied = americanToImplied(mlAway);
        const homeImplied = americanToImplied(mlHome);
        const awayEdge = (fair.fairA - awayImplied) * 100;
        const homeEdge = (fair.fairB - homeImplied) * 100;
        rows.push({
          id: `${game.id}-ml-away`,
          league: lg,
          label: `${game.away.abbr} @ ${game.home.abbr}`,
          market: "Moneyline",
          side: game.away.abbr,
          price: mlAway,
          implied: awayImplied * 100,
          fair: fair.fairA * 100,
          edge: awayEdge,
          href: `/games/${lg}/${game.id}`,
          provenance: { kind: "MODEL", source: "HoneyHive true fair odds", fetchedAt: nowIso(), note: bookNote },
        });
        rows.push({
          id: `${game.id}-ml-home`,
          league: lg,
          label: `${game.away.abbr} @ ${game.home.abbr}`,
          market: "Moneyline",
          side: game.home.abbr,
          price: mlHome,
          implied: homeImplied * 100,
          fair: fair.fairB * 100,
          edge: homeEdge,
          href: `/games/${lg}/${game.id}`,
          provenance: { kind: "MODEL", source: "HoneyHive true fair odds", fetchedAt: nowIso() },
        });
      }
      return rows;
    }),
  );
  return groups.flat().sort((a, b) => b.edge - a.edge).slice(0, 40);
}
