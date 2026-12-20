import { listGameBookOdds } from "./book-lines";
import { getLeaguePlayerIndex } from "./espn";
import { espnHeadshotUrl } from "./headshots";
import { cached, normalizeName, nowIso } from "./http";
import { LEAGUES } from "./leagues";
import { getBoardWithLines } from "./lines";
import { americanToDecimal } from "./parlay";
import { findGameFromMatchup } from "./pick-legs";
import { fullPropMarket, shortPropMarket, signedLine } from "./pick-label";
import { getProps } from "./props";
import { bookDisplayName, formatBookName, type PreferredBookId } from "./sportsbooks";
import type { Game, LeagueId, PropRow } from "./types";

export type ArbMarketFilter = "all" | "game" | "props";

export type ArbSide = {
  label: string;
  line: number | null;
  odds: number;
  book: string;
  bookId: string;
  splitPct: number;
};

export type ArbOpportunity = {
  id: string;
  league: LeagueId;
  kind: "moneyline" | "spread" | "total" | "prop";
  title: string;
  matchup: string;
  marketLabel: string;
  playerName?: string;
  playerId?: string;
  headshot?: string;
  awayLogo?: string;
  homeLogo?: string;
  awayAbbr?: string;
  homeAbbr?: string;
  side1: ArbSide;
  side2: ArbSide;
  implied: number;
  returnPct: number;
  arb: boolean;
  live: boolean;
  fetchedAt: string;
};

export type ArbitragePayload = {
  league: string;
  market: ArbMarketFilter;
  book: PreferredBookId;
  updatedAt: string;
  arbs: ArbOpportunity[];
  nearArbs: ArbOpportunity[];
  scanned: { games: number; props: number; pairs: number };
};

type Quote = {
  bookId: string;
  book: string;
  odds: number;
  line: number | null;
  decimal: number;
};

const LEAGUE_IDS = LEAGUES.map((league) => league.id);

function usableOdds(odds: number | null | undefined): odds is number {
  return odds != null && Number.isFinite(odds) && odds !== 0;
}

function sameLine(a: number | null | undefined, b: number | null | undefined) {
  return a != null && b != null && Math.abs(a - b) < 0.001;
}

function quote(bookId: string, book: string, odds: number, line: number | null): Quote | null {
  if (!usableOdds(odds)) return null;
  const decimal = americanToDecimal(odds);
  if (!(decimal > 1)) return null;
  return { bookId, book: formatBookName(book) || book, odds, line, decimal };
}

function impliedProb(quote: Quote) {
  return 1 / quote.decimal;
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function dropStaleLiveQuotes(quotes: Quote[], live: boolean) {
  if (!live || quotes.length < 3) return quotes;
  const center = median(quotes.map(impliedProb));
  return quotes.filter((quote) => Math.abs(impliedProb(quote) - center) <= 0.12);
}

function bestQuote(quotes: Quote[]) {
  return quotes.reduce<Quote | null>((best, item) => (!best || item.decimal > best.decimal ? item : best), null);
}

function bestOtherBook(quotes: Quote[], bookId: string) {
  return bestQuote(quotes.filter((item) => item.bookId !== bookId));
}

function pairQuotes(side1: Quote[], side2: Quote[]) {
  const best1 = bestQuote(side1);
  const best2 = bestQuote(side2);
  if (!best1 || !best2) return null;
  if (best1.bookId !== best2.bookId) return { side1: best1, side2: best2 };
  const alt2 = bestOtherBook(side2, best1.bookId);
  const alt1 = bestOtherBook(side1, best2.bookId);
  const options = [
    alt2 ? { side1: best1, side2: alt2 } : null,
    alt1 ? { side1: alt1, side2: best2 } : null,
  ].filter((item): item is { side1: Quote; side2: Quote } => Boolean(item));
  if (!options.length) return null;
  return options.sort((a, b) => impliedOf(a.side1, a.side2) - impliedOf(b.side1, b.side2))[0];
}

function impliedOf(side1: Quote, side2: Quote) {
  return 1 / side1.decimal + 1 / side2.decimal;
}

function opportunity(input: {
  id: string;
  league: LeagueId;
  kind: ArbOpportunity["kind"];
  title: string;
  matchup: string;
  marketLabel: string;
  side1: Quote;
  side2: Quote;
  label1: string;
  label2: string;
  live: boolean;
  fetchedAt: string;
  playerName?: string;
  playerId?: string;
  headshot?: string;
  awayLogo?: string;
  homeLogo?: string;
  awayAbbr?: string;
  homeAbbr?: string;
}): ArbOpportunity | null {
  const implied = impliedOf(input.side1, input.side2);
  if (!Number.isFinite(implied) || implied <= 0) return null;
  const split1 = (1 / input.side1.decimal) / implied;
  const split2 = (1 / input.side2.decimal) / implied;
  return {
    id: input.id,
    league: input.league,
    kind: input.kind,
    title: input.title,
    matchup: input.matchup,
    marketLabel: input.marketLabel,
    playerName: input.playerName,
    playerId: input.playerId,
    headshot: input.headshot,
    awayLogo: input.awayLogo,
    homeLogo: input.homeLogo,
    awayAbbr: input.awayAbbr,
    homeAbbr: input.homeAbbr,
    side1: {
      label: input.label1,
      line: input.side1.line,
      odds: input.side1.odds,
      book: input.side1.book,
      bookId: input.side1.bookId,
      splitPct: Math.round(split1 * 1000) / 10,
    },
    side2: {
      label: input.label2,
      line: input.side2.line,
      odds: input.side2.odds,
      book: input.side2.book,
      bookId: input.side2.bookId,
      splitPct: Math.round(split2 * 1000) / 10,
    },
    implied: Math.round(implied * 10000) / 10000,
    returnPct: Math.round(((1 / implied) - 1) * 10000) / 100,
    arb: implied < 1,
    live: input.live,
    fetchedAt: input.fetchedAt,
  };
}

async function withPlayerHeadshots(items: ArbOpportunity[]) {
  const leagues = [...new Set(items.filter((item) => item.kind === "prop" && item.playerName).map((item) => item.league))];
  if (!leagues.length) return items;
  const indexes = new Map(
    await Promise.all(
      leagues.map(async (league) => [league, await getLeaguePlayerIndex(league).catch(() => ({} as Record<string, { id: string }>))] as const),
    ),
  );
  return items.map((item) => {
    if (item.kind !== "prop" || !item.playerName) return item;
    const found = indexes.get(item.league)?.[normalizeName(item.playerName)];
    const playerId = item.playerId || found?.id;
    if (!playerId) return item;
    return {
      ...item,
      playerId,
      headshot: item.headshot || espnHeadshotUrl(item.league, playerId),
    };
  });
}

function bookAllowed(item: ArbOpportunity, book: PreferredBookId) {
  if (book === "all") return true;
  return item.side1.bookId === book || item.side2.bookId === book;
}

function openGame(game: Game) {
  return game.statusState !== "post" && !game.completed;
}

function scanGame(game: Game, books: { bookId: string; book: string; odds: NonNullable<Game["odds"]> }[], fetchedAt: string) {
  const found: ArbOpportunity[] = [];
  const matchup = `${game.away.abbr} @ ${game.home.abbr}`;
  const live = game.statusState === "in";
  const base = {
    league: game.league,
    matchup,
    live,
    fetchedAt,
    awayLogo: game.away.logo,
    homeLogo: game.home.logo,
    awayAbbr: game.away.abbr,
    homeAbbr: game.home.abbr,
  };

  const mlAway: Quote[] = [];
  const mlHome: Quote[] = [];
  for (const book of books) {
    const away = quote(book.bookId, book.book, book.odds.mlAway?.odds ?? NaN, null);
    const home = quote(book.bookId, book.book, book.odds.mlHome?.odds ?? NaN, null);
    if (away) mlAway.push(away);
    if (home) mlHome.push(home);
  }
  const mlPair = pairQuotes(dropStaleLiveQuotes(mlAway, live), dropStaleLiveQuotes(mlHome, live));
  if (mlPair) {
    const item = opportunity({
      ...base,
      id: `${game.id}:ml`,
      kind: "moneyline",
      title: matchup,
      marketLabel: "Moneyline",
      side1: mlPair.side1,
      side2: mlPair.side2,
      label1: `${game.away.abbr} ML`,
      label2: `${game.home.abbr} ML`,
    });
    if (item) found.push(item);
  }

  const spreadLines = new Set<number>();
  for (const book of books) {
    if (book.odds.spreadAway?.line != null) spreadLines.add(book.odds.spreadAway.line);
    if (book.odds.spreadHome?.line != null) spreadLines.add(-book.odds.spreadHome.line);
  }
  for (const awayLine of spreadLines) {
    const awayQuotes: Quote[] = [];
    const homeQuotes: Quote[] = [];
    for (const book of books) {
      if (sameLine(book.odds.spreadAway?.line, awayLine)) {
        const item = quote(book.bookId, book.book, book.odds.spreadAway?.odds ?? NaN, awayLine);
        if (item) awayQuotes.push(item);
      }
      if (sameLine(book.odds.spreadHome?.line, -awayLine)) {
        const item = quote(book.bookId, book.book, book.odds.spreadHome?.odds ?? NaN, -awayLine);
        if (item) homeQuotes.push(item);
      }
    }
    const pair = pairQuotes(dropStaleLiveQuotes(awayQuotes, live), dropStaleLiveQuotes(homeQuotes, live));
    if (!pair) continue;
    const item = opportunity({
      ...base,
      id: `${game.id}:spread:${awayLine}`,
      kind: "spread",
      title: matchup,
      marketLabel: "Spread",
      side1: pair.side1,
      side2: pair.side2,
      label1: `${game.away.abbr} ${signedLine(awayLine)}`,
      label2: `${game.home.abbr} ${signedLine(-awayLine)}`,
    });
    if (item) found.push(item);
  }

  const totals = new Set<number>();
  for (const book of books) {
    const line = book.odds.over?.line ?? book.odds.under?.line ?? book.odds.total;
    if (line != null) totals.add(line);
  }
  for (const total of totals) {
    const overQuotes: Quote[] = [];
    const underQuotes: Quote[] = [];
    for (const book of books) {
      const overLine = book.odds.over?.line ?? book.odds.total;
      const underLine = book.odds.under?.line ?? book.odds.total;
      if (sameLine(overLine, total)) {
        const item = quote(book.bookId, book.book, book.odds.over?.odds ?? NaN, total);
        if (item) overQuotes.push(item);
      }
      if (sameLine(underLine, total)) {
        const item = quote(book.bookId, book.book, book.odds.under?.odds ?? NaN, total);
        if (item) underQuotes.push(item);
      }
    }
    const pair = pairQuotes(dropStaleLiveQuotes(overQuotes, live), dropStaleLiveQuotes(underQuotes, live));
    if (!pair) continue;
    const item = opportunity({
      ...base,
      id: `${game.id}:total:${total}`,
      kind: "total",
      title: matchup,
      marketLabel: "Total",
      side1: pair.side1,
      side2: pair.side2,
      label1: `Over ${total}`,
      label2: `Under ${total}`,
    });
    if (item) found.push(item);
  }

  return found;
}

function propQuotes(row: PropRow) {
  const overs = new Map<number, Quote[]>();
  const unders = new Map<number, Quote[]>();
  const add = (map: Map<number, Quote[]>, line: number, item: Quote | null) => {
    if (!item) return;
    const list = map.get(line) ?? [];
    list.push(item);
    map.set(line, list);
  };

  const books = row.bookLines ? Object.entries(row.bookLines) : [];
  if (books.length) {
    for (const [bookId, lines] of books) {
      if (!lines) continue;
      const name = bookDisplayName(bookId as PreferredBookId) || formatBookName(lines.over.book || lines.under.book);
      if (lines.over.line != null) add(overs, lines.over.line, quote(bookId, name, lines.over.odds ?? NaN, lines.over.line));
      if (lines.under.line != null) add(unders, lines.under.line, quote(bookId, name, lines.under.odds ?? NaN, lines.under.line));
    }
  } else {
    const overBook = formatBookName(row.over.book) || row.over.book || "";
    const underBook = formatBookName(row.under.book) || row.under.book || "";
    if (row.over.line != null && overBook) add(overs, row.over.line, quote(overBook, overBook, row.over.odds ?? NaN, row.over.line));
    if (row.under.line != null && underBook) add(unders, row.under.line, quote(underBook, underBook, row.under.odds ?? NaN, row.under.line));
  }
  return { overs, unders };
}

function scanProp(row: PropRow, game: Game | undefined, fetchedAt: string) {
  if (row.gameState === "post") return [] as ArbOpportunity[];
  if (game && !openGame(game)) return [] as ArbOpportunity[];
  if (!game && !row.gameState) return [] as ArbOpportunity[];
  const live = row.gameState === "in" || game?.statusState === "in";
  if (live && !Object.keys(row.bookLines ?? {}).length) return [] as ArbOpportunity[];
  const { overs, unders } = propQuotes(row);
  const found: ArbOpportunity[] = [];
  const market = fullPropMarket(row.market, row.marketKey);
  const short = shortPropMarket(row.market, row.marketKey);
  for (const [line, overQuotes] of overs) {
    const underQuotes = unders.get(line) ?? [...unders.entries()].find(([underLine]) => sameLine(underLine, line))?.[1] ?? [];
    const pair = pairQuotes(dropStaleLiveQuotes(overQuotes, live), dropStaleLiveQuotes(underQuotes, live));
    if (!pair) continue;
    const item = opportunity({
      id: `${row.league}:${row.playerName}:${row.marketKey}:${line}`,
      league: row.league,
      kind: "prop",
      title: `${row.playerName} ${short}`,
      matchup: game ? `${game.away.abbr} @ ${game.home.abbr}` : row.matchup || row.playerName,
      marketLabel: market,
      side1: pair.side1,
      side2: pair.side2,
      label1: `Over ${line} ${short}`,
      label2: `Under ${line} ${short}`,
      live,
      fetchedAt: row.provenance.fetchedAt || fetchedAt,
      playerName: row.playerName,
      playerId: row.espnPlayerId,
      headshot: row.headshot,
      awayLogo: game?.away.logo,
      homeLogo: game?.home.logo,
      awayAbbr: game?.away.abbr,
      homeAbbr: game?.home.abbr,
    });
    if (item) found.push(item);
  }
  return found;
}

async function scanLeague(league: LeagueId, market: ArbMarketFilter) {
  const board = await getBoardWithLines(league).catch(() => null);
  const games = (board?.games ?? []).filter(openGame);
  const fetchedAt = board?.fetchedAt || nowIso();
  const found: ArbOpportunity[] = [];
  let propCount = 0;

  if (market !== "props") {
    const books = await listGameBookOdds(league, games);
    for (const game of games) found.push(...scanGame(game, books.get(game.id) ?? [], fetchedAt));
  }

  if (market !== "game") {
    const props = await getProps(league, "all").catch(() => ({ rows: [] as PropRow[], fetchedAt }));
    propCount = props.rows.length;
    for (const row of props.rows) {
      const game = findGameFromMatchup(board?.games ?? [], row.matchup);
      found.push(...scanProp(row, game, props.fetchedAt || fetchedAt));
    }
  }

  return { found, games: games.length, props: propCount, fetchedAt };
}

export async function scanArbitrage(input: {
  league?: LeagueId | "all";
  market?: ArbMarketFilter;
  book?: PreferredBookId;
}): Promise<ArbitragePayload> {
  const league = input.league ?? "all";
  const market = input.market ?? "all";
  const book = input.book ?? "all";
  return cached(`arbitrage:${league}:${market}:${book}`, 45_000, async () => {
    const leagues = league === "all" ? LEAGUE_IDS : [league];
    const scans = await Promise.all(leagues.map((id) => scanLeague(id, market)));
    const pairs = scans.flatMap((scan) => scan.found).filter((item) => bookAllowed(item, book));
    const arbs = pairs.filter((item) => item.arb).sort((a, b) => b.returnPct - a.returnPct || a.implied - b.implied);
    const nearArbs = pairs
      .filter((item) => !item.arb)
      .sort((a, b) => a.implied - b.implied || b.returnPct - a.returnPct)
      .slice(0, 12);
    const stamps = scans.map((scan) => scan.fetchedAt).filter(Boolean).sort();
    const shownArbs = await withPlayerHeadshots(arbs);
    const shownNear = arbs.length ? [] : await withPlayerHeadshots(nearArbs);
    return {
      league,
      market,
      book,
      updatedAt: stamps.at(-1) || nowIso(),
      arbs: shownArbs,
      nearArbs: shownNear,
      scanned: {
        games: scans.reduce((sum, scan) => sum + scan.games, 0),
        props: scans.reduce((sum, scan) => sum + scan.props, 0),
        pairs: pairs.length,
      },
    };
  });
}
