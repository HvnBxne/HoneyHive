import { cached, fetchJson, parseAmerican } from "./http";
import { LEAGUE_MAP } from "./leagues";
import { hasUsableOdds, withLineLabel } from "./lines";
import {
  ACTION_BOOK_IDS,
  PREFERRED_BOOKS,
  bookById,
  bookDisplayName,
  formatBookName,
  oddsLookLikeBook,
  type PreferredBookId,
} from "./sportsbooks";
import type { Game, GameOdds, LeagueId, MarketLine } from "./types";

const BOOK_TTL = 90_000;

type AnRawOutcome = {
  side?: string;
  value?: number;
  odds?: number;
  is_live?: boolean;
  is_alt_market?: boolean;
  line_status?: string;
};

function sideLine(line?: number | null, odds?: number | null): MarketLine {
  return { line: line ?? null, odds: odds ?? null, openLine: null, openOdds: null };
}

function matchRawAnGame(game: Game, games: Record<string, unknown>[]) {
  return games.find((raw) => {
    const teams = (raw.teams as { id?: number; full_name?: string; abbr?: string }[]) ?? [];
    const home = teams.find((t) => t.id === raw.home_team_id);
    const away = teams.find((t) => t.id === raw.away_team_id);
    const homeHit = home?.abbr === game.home.abbr || (home?.full_name ?? "").includes(game.home.shortName);
    const awayHit = away?.abbr === game.away.abbr || (away?.full_name ?? "").includes(game.away.shortName);
    return Boolean(homeHit && awayHit);
  });
}

function pickOutcome(rows: AnRawOutcome[] | undefined, side: string, started: boolean, strictPhase: boolean) {
  const list = rows ?? [];
  const preferred = list.find((row) => row.side === side && row.is_live === false);
  const live = list.find((row) => row.side === side && row.is_live === true);
  const any = list.find((row) => row.side === side);
  if (strictPhase) return started ? live : (preferred ?? list.find((row) => row.side === side && row.is_live !== true));
  if (started) return live ?? preferred ?? any;
  return preferred ?? live ?? any;
}

function oddsFromBookEvent(
  game: Game,
  event: Record<string, AnRawOutcome[]> | undefined,
  provider: string,
  strictPhase = false,
): GameOdds | null {
  if (!event) return null;
  const started = game.statusState !== "pre";
  const pick = (rows: AnRawOutcome[] | undefined, side: string) => pickOutcome(rows, side, started, strictPhase);
  const spreadAway = pick(event.spread, "away");
  const spreadHome = pick(event.spread, "home");
  const over = pick(event.total, "over");
  const under = pick(event.total, "under");
  const mlAway = pick(event.moneyline, "away");
  const mlHome = pick(event.moneyline, "home");
  const odds: GameOdds = {
    provider,
    spreadAway: sideLine(spreadAway?.value, parseAmerican(spreadAway?.odds)),
    spreadHome: sideLine(spreadHome?.value, parseAmerican(spreadHome?.odds)),
    total: over?.value ?? under?.value ?? null,
    over: sideLine(over?.value, parseAmerican(over?.odds)),
    under: sideLine(under?.value, parseAmerican(under?.odds)),
    mlAway: sideLine(null, parseAmerican(mlAway?.odds)),
    mlHome: sideLine(null, parseAmerican(mlHome?.odds)),
  };
  return hasUsableOdds(odds) ? odds : null;
}

async function loadBookBoard(league: LeagueId) {
  const meta = LEAGUE_MAP[league];
  return cached(`an:books:${league}`, BOOK_TTL, async () => {
    return fetchJson<{ games?: Record<string, unknown>[] }>(
      `https://api.actionnetwork.com/web/v2/scoreboard/${meta.anLeague}?period=game&bookIds=${ACTION_BOOK_IDS}`,
      { headers: { Origin: "https://www.actionnetwork.com", Referer: "https://www.actionnetwork.com/" } },
    );
  });
}

function oddsForPreferredBook(game: Game, rawGame: Record<string, unknown> | undefined, bookId: PreferredBookId, strictPhase = false) {
  if (!rawGame) return null;
  const markets = rawGame.markets as Record<string, { event?: Record<string, AnRawOutcome[]> }> | undefined;
  if (!markets) return null;
  const book = bookById(bookId);
  for (const anId of book.anIds) {
    const odds = oddsFromBookEvent(game, markets[String(anId)]?.event, book.name, strictPhase);
    if (odds) return odds;
  }
  return null;
}

export async function applyPreferredBookToGames(league: LeagueId, games: Game[], bookId: PreferredBookId): Promise<Game[]> {
  if (bookId === "all") return games;
  const raw = await loadBookBoard(league).catch(() => null);
  const rawGames = raw?.games ?? [];
  const name = bookDisplayName(bookId);
  return games.map((game) => {
    const fromBook = oddsForPreferredBook(game, matchRawAnGame(game, rawGames), bookId);
    if (fromBook) {
      const odds = withLineLabel(game, fromBook, name);
      return {
        ...game,
        odds,
        provenance: { ...game.provenance, source: odds.lineLabel ?? name, note: odds.lineLabel },
      };
    }
    if (game.odds && hasUsableOdds(game.odds) && oddsLookLikeBook(game.odds.provider, game.odds.lineLabel, bookId)) {
      const odds = withLineLabel(game, game.odds, name);
      return {
        ...game,
        odds,
        provenance: { ...game.provenance, source: odds.lineLabel ?? name, note: odds.lineLabel },
      };
    }
    return {
      ...game,
      odds: null,
      provenance: { ...game.provenance, note: `No ${name} line in the current public feed` },
    };
  });
}

export async function applyPreferredBookToGame(game: Game, bookId: PreferredBookId): Promise<Game> {
  const [next] = await applyPreferredBookToGames(game.league, [game], bookId);
  return next ?? game;
}

export function gamesHaveBookLines(games: Game[]) {
  return games.some((game) => hasUsableOdds(game.odds));
}

export type GameBookOdds = {
  bookId: PreferredBookId;
  book: string;
  odds: GameOdds;
};

function currentOutcome(row: AnRawOutcome, started: boolean) {
  if (row.line_status && row.line_status !== "normal") return false;
  if (row.odds == null || !Number.isFinite(row.odds) || row.odds === 0) return false;
  return started ? row.is_live === true : row.is_live !== true;
}

export type ArbBookGameOdds = {
  bookId: string;
  book: string;
  moneylines: { side: "away" | "home"; odds: number }[];
  spreads: { side: "away" | "home"; line: number; odds: number }[];
  totals: { side: "over" | "under"; line: number; odds: number }[];
};

async function loadArbBookBoard(league: LeagueId, fresh: boolean) {
  const meta = LEAGUE_MAP[league];
  const { arbBookIds } = await import("./an-books");
  const ids = (await arbBookIds().catch(() => "")) || ACTION_BOOK_IDS;
  const load = () =>
    fetchJson<{ games?: Record<string, unknown>[] }>(
      `https://api.actionnetwork.com/web/v2/scoreboard/${meta.anLeague}?period=game&bookIds=${ids}`,
      { headers: { Origin: "https://www.actionnetwork.com", Referer: "https://www.actionnetwork.com/" }, timeoutMs: 5000 },
    );
  const loadWithFallback = async () => {
    try {
      return await load();
    } catch {
      return fetchJson<{ games?: Record<string, unknown>[] }>(
        `https://api.actionnetwork.com/web/v2/scoreboard/${meta.anLeague}?period=game&bookIds=${ACTION_BOOK_IDS}`,
        { headers: { Origin: "https://www.actionnetwork.com", Referer: "https://www.actionnetwork.com/" }, timeoutMs: 5000 },
      );
    }
  };
  if (fresh) return loadWithFallback();
  return cached(`an:arb-books:${league}`, 45_000, loadWithFallback);
}

function quotesForBook(
  game: Game,
  event: Record<string, AnRawOutcome[]> | undefined,
  bookId: string,
  book: string,
): ArbBookGameOdds | null {
  if (!event) return null;
  const started = game.statusState !== "pre";
  const take = (rows: AnRawOutcome[] | undefined, side: string) =>
    (rows ?? []).filter((row) => row.side === side && currentOutcome(row, started));
  const moneylines: ArbBookGameOdds["moneylines"] = [];
  const spreads: ArbBookGameOdds["spreads"] = [];
  const totals: ArbBookGameOdds["totals"] = [];
  for (const side of ["away", "home"] as const) {
    const ml = take(event.moneyline, side).find((row) => !row.is_alt_market) ?? take(event.moneyline, side)[0];
    const odds = parseAmerican(ml?.odds);
    if (odds != null) moneylines.push({ side, odds });
    for (const row of take(event.spread, side)) {
      const line = row.value;
      const price = parseAmerican(row.odds);
      if (line == null || !Number.isFinite(line) || price == null) continue;
      spreads.push({ side, line, odds: price });
    }
  }
  for (const side of ["over", "under"] as const) {
    for (const row of take(event.total, side)) {
      const line = row.value;
      const price = parseAmerican(row.odds);
      if (line == null || !Number.isFinite(line) || price == null) continue;
      totals.push({ side, line, odds: price });
    }
  }
  if (!moneylines.length && !spreads.length && !totals.length) return null;
  return { bookId, book, moneylines, spreads, totals };
}

function betterPrice(next: number, current: number | undefined) {
  return current == null || next > current;
}

function mergeBookOdds(current: ArbBookGameOdds | undefined, next: ArbBookGameOdds): ArbBookGameOdds {
  if (!current) return next;
  const moneylines = [...current.moneylines];
  for (const row of next.moneylines) {
    const prev = moneylines.find((item) => item.side === row.side);
    if (!prev) moneylines.push(row);
    else if (betterPrice(row.odds, prev.odds)) prev.odds = row.odds;
  }
  const spreads = [...current.spreads];
  for (const row of next.spreads) {
    const prev = spreads.find((item) => item.side === row.side && Math.abs(item.line - row.line) < 0.001);
    if (!prev) spreads.push(row);
    else if (betterPrice(row.odds, prev.odds)) prev.odds = row.odds;
  }
  const totals = [...current.totals];
  for (const row of next.totals) {
    const prev = totals.find((item) => item.side === row.side && Math.abs(item.line - row.line) < 0.001);
    if (!prev) totals.push(row);
    else if (betterPrice(row.odds, prev.odds)) prev.odds = row.odds;
  }
  return { ...current, moneylines, spreads, totals };
}

export async function listArbGameBookOdds(league: LeagueId, games: Game[], fresh = false): Promise<Map<string, ArbBookGameOdds[]>> {
  const [{ anBookIndex, resolveIndexedBook }, raw] = await Promise.all([
    import("./an-books"),
    loadArbBookBoard(league, fresh).catch(() => null),
  ]);
  const index = await anBookIndex().catch(() => new Map());
  const rawGames = raw?.games ?? [];
  const byGame = new Map<string, ArbBookGameOdds[]>();
  for (const game of games) {
    const rawGame = matchRawAnGame(game, rawGames);
    const markets = (rawGame?.markets ?? {}) as Record<string, { event?: Record<string, AnRawOutcome[]> }>;
    const merged = new Map<string, ArbBookGameOdds>();
    for (const [rawId, payload] of Object.entries(markets)) {
      const resolved = resolveIndexedBook(index, Number(rawId));
      if (!resolved) continue;
      const quotes = quotesForBook(game, payload?.event, resolved.id, resolved.name);
      if (!quotes) continue;
      merged.set(resolved.id, mergeBookOdds(merged.get(resolved.id), quotes));
    }
    const provider = formatBookName(game.odds?.provider || game.odds?.lineLabel);
    if (provider && game.odds && hasUsableOdds(game.odds)) {
      const id = provider.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      if (!merged.has(id)) {
        const fallback = quotesFromGameOdds(game, id, provider);
        if (fallback) merged.set(id, fallback);
      }
    }
    byGame.set(game.id, [...merged.values()]);
  }
  return byGame;
}

function quotesFromGameOdds(game: Game, bookId: string, book: string): ArbBookGameOdds | null {
  const odds = game.odds;
  if (!odds) return null;
  const moneylines: ArbBookGameOdds["moneylines"] = [];
  const spreads: ArbBookGameOdds["spreads"] = [];
  const totals: ArbBookGameOdds["totals"] = [];
  if (odds.mlAway?.odds != null) moneylines.push({ side: "away", odds: odds.mlAway.odds });
  if (odds.mlHome?.odds != null) moneylines.push({ side: "home", odds: odds.mlHome.odds });
  if (odds.spreadAway?.line != null && odds.spreadAway.odds != null) spreads.push({ side: "away", line: odds.spreadAway.line, odds: odds.spreadAway.odds });
  if (odds.spreadHome?.line != null && odds.spreadHome.odds != null) spreads.push({ side: "home", line: odds.spreadHome.line, odds: odds.spreadHome.odds });
  const total = odds.over?.line ?? odds.under?.line ?? odds.total;
  if (total != null && odds.over?.odds != null) totals.push({ side: "over", line: odds.over.line ?? total, odds: odds.over.odds });
  if (total != null && odds.under?.odds != null) totals.push({ side: "under", line: odds.under.line ?? total, odds: odds.under.odds });
  if (!moneylines.length && !spreads.length && !totals.length) return null;
  return { bookId, book, moneylines, spreads, totals };
}

export async function listGameBookOdds(league: LeagueId, games: Game[]): Promise<Map<string, GameBookOdds[]>> {
  const raw = await loadBookBoard(league).catch(() => null);
  const rawGames = raw?.games ?? [];
  const byGame = new Map<string, GameBookOdds[]>();
  for (const game of games) {
    const rawGame = matchRawAnGame(game, rawGames);
    const books: GameBookOdds[] = [];
    for (const book of PREFERRED_BOOKS) {
      if (book.id === "all") continue;
      const odds = oddsForPreferredBook(game, rawGame, book.id, true);
      if (odds) books.push({ bookId: book.id, book: book.name, odds });
    }
    byGame.set(game.id, books);
  }
  return byGame;
}
