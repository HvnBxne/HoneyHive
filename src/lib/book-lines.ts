import { cached, fetchJson, parseAmerican } from "./http";
import { LEAGUE_MAP } from "./leagues";
import { hasUsableOdds, withLineLabel } from "./lines";
import {
  ACTION_BOOK_IDS,
  PREFERRED_BOOKS,
  bookById,
  bookDisplayName,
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
