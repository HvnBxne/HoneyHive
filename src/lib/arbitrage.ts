import { listArbGameBookOdds, type ArbBookGameOdds } from "./book-lines";
import { getLeaguePlayerIndex } from "./espn";
import { espnHeadshotUrl } from "./headshots";
import { cached, normalizeName, nowIso } from "./http";
import { LEAGUES } from "./leagues";
import { getBoardWithLines } from "./lines";
import { americanToDecimal } from "./parlay";
import { findGameFromMatchup } from "./pick-legs";
import { fullPropMarket, shortPropMarket, signedLine } from "./pick-label";
import { getActionNetworkProps } from "./action-props";
import { getPropsForScan } from "./props";
import { formatBookName } from "./sportsbooks";
import { getStatyxSlate, mergeStatyxPropBooks, statyxConfigured, statyxGameBooks } from "./statyx";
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
  eventId?: string;
  marketKey?: string;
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
  book: string;
  updatedAt: string;
  arbs: ArbOpportunity[];
  nearArbs: ArbOpportunity[];
  scanned: { games: number; props: number; pairs: number; books: number; bookNames: string[]; sources: string[] };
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
  eventId?: string;
  marketKey?: string;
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
    eventId: input.eventId,
    marketKey: input.marketKey,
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

function bookAllowed(item: ArbOpportunity, book: string) {
  if (!book || book === "all") return true;
  return item.side1.bookId === book || item.side2.bookId === book;
}

function openGame(game: Game) {
  return game.statusState !== "post" && !game.completed;
}

function scanGame(game: Game, books: ArbBookGameOdds[], fetchedAt: string) {
  const found: ArbOpportunity[] = [];
  const matchup = `${game.away.abbr} @ ${game.home.abbr}`;
  const live = game.statusState === "in";
  const base = {
    league: game.league,
    matchup,
    live,
    fetchedAt,
    eventId: game.id,
    awayLogo: game.away.logo,
    homeLogo: game.home.logo,
    awayAbbr: game.away.abbr,
    homeAbbr: game.home.abbr,
  };

  const mlAway: Quote[] = [];
  const mlHome: Quote[] = [];
  for (const book of books) {
    const away = book.moneylines.find((row) => row.side === "away");
    const home = book.moneylines.find((row) => row.side === "home");
    const awayQuote = quote(book.bookId, book.book, away?.odds ?? NaN, null);
    const homeQuote = quote(book.bookId, book.book, home?.odds ?? NaN, null);
    if (awayQuote) mlAway.push(awayQuote);
    if (homeQuote) mlHome.push(homeQuote);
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
    for (const row of book.spreads) {
      if (row.side === "away") spreadLines.add(row.line);
      else spreadLines.add(-row.line);
    }
  }
  for (const awayLine of spreadLines) {
    const awayQuotes: Quote[] = [];
    const homeQuotes: Quote[] = [];
    for (const book of books) {
      const away = book.spreads.find((row) => row.side === "away" && sameLine(row.line, awayLine));
      const home = book.spreads.find((row) => row.side === "home" && sameLine(row.line, -awayLine));
      const awayQuote = quote(book.bookId, book.book, away?.odds ?? NaN, awayLine);
      const homeQuote = quote(book.bookId, book.book, home?.odds ?? NaN, -awayLine);
      if (awayQuote) awayQuotes.push(awayQuote);
      if (homeQuote) homeQuotes.push(homeQuote);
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
    for (const row of book.totals) totals.add(row.line);
  }
  for (const total of totals) {
    const overQuotes: Quote[] = [];
    const underQuotes: Quote[] = [];
    for (const book of books) {
      const over = book.totals.find((row) => row.side === "over" && sameLine(row.line, total));
      const under = book.totals.find((row) => row.side === "under" && sameLine(row.line, total));
      const overQuote = quote(book.bookId, book.book, over?.odds ?? NaN, total);
      const underQuote = quote(book.bookId, book.book, under?.odds ?? NaN, total);
      if (overQuote) overQuotes.push(overQuote);
      if (underQuote) underQuotes.push(underQuote);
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
      const name = formatBookName(lines.over.book || lines.under.book) || bookId;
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
      eventId: game?.id,
      marketKey: row.marketKey,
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

async function scanLeague(league: LeagueId, market: ArbMarketFilter, fresh: boolean) {
  const board = await getBoardWithLines(league).catch(() => null);
  const games = (board?.games ?? []).filter(openGame);
  const fetchedAt = nowIso();
  const found: ArbOpportunity[] = [];
  const bookNames = new Set<string>();
  let propCount = 0;

  if (market !== "props") {
    const [books, statyx] = await Promise.all([listArbGameBookOdds(league, games, fresh), getStatyxSlate(league)]);
    for (const game of games) {
      const rows = [...(books.get(game.id) ?? [])];
      for (const extra of statyxGameBooks(game, statyx)) {
        if (rows.some((book) => book.bookId === extra.bookId)) continue;
        rows.push({
          bookId: extra.bookId,
          book: extra.book,
          moneylines: [
            ...(extra.mlAway != null ? [{ side: "away" as const, odds: extra.mlAway }] : []),
            ...(extra.mlHome != null ? [{ side: "home" as const, odds: extra.mlHome }] : []),
          ],
          spreads: [
            ...(extra.spreadAway != null && extra.spreadAwayOdds != null ? [{ side: "away" as const, line: extra.spreadAway, odds: extra.spreadAwayOdds }] : []),
            ...(extra.spreadHome != null && extra.spreadHomeOdds != null ? [{ side: "home" as const, line: extra.spreadHome, odds: extra.spreadHomeOdds }] : []),
          ],
          totals: [
            ...(extra.total != null && extra.overOdds != null ? [{ side: "over" as const, line: extra.total, odds: extra.overOdds }] : []),
            ...(extra.total != null && extra.underOdds != null ? [{ side: "under" as const, line: extra.total, odds: extra.underOdds }] : []),
          ],
        });
      }
      for (const book of rows) bookNames.add(book.book);
      found.push(...scanGame(game, rows, fetchedAt));
    }
  }

  if (market !== "game") {
    const [props, statyx] = await Promise.all([
      getPropsForScan(league).catch(() => ({ rows: [] as PropRow[], fetchedAt })),
      getStatyxSlate(league),
    ]);
    const extra = league === "ncaaf" ? await getActionNetworkProps(league, "receptions", "Receptions").catch(() => [] as PropRow[]) : [];
    const rows = mergeStatyxPropBooks([...props.rows, ...extra], statyx);
    propCount = rows.length;
    for (const row of rows) {
      for (const lines of Object.values(row.bookLines ?? {})) {
        const name = formatBookName(lines?.over.book || lines?.under.book);
        if (name) bookNames.add(name);
      }
      const game = findGameFromMatchup(board?.games ?? [], row.matchup);
      found.push(...scanProp(row, game, fetchedAt));
    }
  }

  return { found, games: games.length, props: propCount, fetchedAt, bookNames: [...bookNames] };
}

export async function scanArbitrage(input: {
  league?: LeagueId | "all";
  market?: ArbMarketFilter;
  book?: string;
  fresh?: boolean;
}): Promise<ArbitragePayload> {
  const league = input.league ?? "all";
  const market = input.market ?? "all";
  const book = input.book || "all";
  const fresh = Boolean(input.fresh);
  const run = async () => {
    const leagues = league === "all" ? LEAGUE_IDS : [league];
    const scans = await Promise.all(leagues.map((id) => scanLeague(id, market, fresh)));
    const pairs = scans.flatMap((scan) => scan.found).filter((item) => bookAllowed(item, book));
    const arbs = pairs.filter((item) => item.arb).sort((a, b) => b.returnPct - a.returnPct || a.implied - b.implied);
    const nearArbs = pairs
      .filter((item) => !item.arb)
      .sort((a, b) => a.implied - b.implied || b.returnPct - a.returnPct)
      .slice(0, 12);
    const shownArbs = await withPlayerHeadshots(arbs);
    const shownNear = arbs.length ? [] : await withPlayerHeadshots(nearArbs);
    const bookNames = [...new Set(scans.flatMap((scan) => scan.bookNames))].sort((a, b) => a.localeCompare(b));
    return {
      league,
      market,
      book,
      updatedAt: nowIso(),
      arbs: shownArbs,
      nearArbs: shownNear,
      scanned: {
        games: scans.reduce((sum, scan) => sum + scan.games, 0),
        props: scans.reduce((sum, scan) => sum + scan.props, 0),
        pairs: pairs.length,
        books: bookNames.length,
        bookNames,
        sources: statyxConfigured()
          ? ["Action Network odds", "Action Network props", "ESPN scoreboard", "Statyx odds board"]
          : ["Action Network odds", "Action Network props", "ESPN scoreboard"],
      },
    };
  };
  if (fresh) return run();
  return cached(`arbitrage:${league}:${market}:${book}`, 45_000, run);
}
