import { cached, fetchJson, nowIso } from "./http";
import { LEAGUE_MAP } from "./leagues";
import { anBookIndex, resolveIndexedBook, type ResolvedAnBook } from "./an-books";
import { PREFERRED_BOOKS, type PreferredBookId } from "./sportsbooks";
import type { LeagueId, PropRow, PropSide } from "./types";

const PROPS_TTL = 6 * 60_000;
const AN_HEADERS = { Origin: "https://www.actionnetwork.com", Referer: "https://www.actionnetwork.com/" };

const MARKET_PICK: Record<string, string> = {
  "passing-yards": "core_bet_type_9_passing_yards",
  "passing-tds": "core_bet_type_11_passing_tds",
  "rushing-yards": "core_bet_type_12_rushing_yards",
  "receiving-yards": "core_bet_type_16_receiving_yards",
  receptions: "core_bet_type_15_receptions",
  touchdowns: "core_bet_type_62_anytime_touchdown_scorer",
  points: "core_bet_type_27_points",
  rebounds: "core_bet_type_23_rebounds",
  assists: "core_bet_type_26_assists",
};

const BOOK_BY_AN_ID = new Map<number, PreferredBookId>();
for (const book of PREFERRED_BOOKS) {
  if (book.id === "all") continue;
  for (const id of book.anIds) BOOK_BY_AN_ID.set(id, book.id);
}

type AnTeam = { id?: number; abbr?: string; short_name?: string };
type AnGame = {
  id: number;
  status?: string;
  home_team_id?: number;
  away_team_id?: number;
  teams?: AnTeam[];
};
type AnPlayer = { id?: number; full_name?: string; team_id?: number };
type AnOutcome = {
  side?: string;
  odds?: number;
  value?: number;
  player_id?: number;
  is_alt_market?: boolean;
  is_live?: boolean;
  line_status?: string;
};

function currentPropOutcome(outcome: AnOutcome) {
  return !outcome.line_status || outcome.line_status === "normal";
}

function gameStateOf(status?: string): PropRow["gameState"] {
  const value = (status ?? "").toLowerCase();
  if (value === "complete" || value === "closed" || value === "final") return "post";
  if (value === "inprogress" || value === "halftime" || value === "live") return "in";
  return "pre";
}

function phaseOutcomes(outcomes: AnOutcome[] | undefined, state: PropRow["gameState"]) {
  return (outcomes ?? []).filter((outcome) => (state === "in" ? outcome.is_live === true : outcome.is_live !== true));
}
type AnProp = {
  player_id?: number;
  team_id?: number;
  lines?: Record<string, AnOutcome[]>;
};

function emptySide(): PropSide {
  return { line: null, odds: null, book: null };
}

function betterOdds(next: number | null, current: number | null) {
  if (next == null) return false;
  if (current == null) return true;
  return next > current;
}

function mainOutcomes(outcomes: AnOutcome[] | undefined) {
  return (outcomes ?? []).filter((outcome) => !outcome.is_alt_market && currentPropOutcome(outcome) && outcome.line_status !== "suspended");
}

function modalLine(outcomes: AnOutcome[]) {
  const counts = new Map<number, number>();
  for (const outcome of outcomes) {
    if (outcome.value == null || !Number.isFinite(outcome.value)) continue;
    counts.set(outcome.value, (counts.get(outcome.value) ?? 0) + 1);
  }
  let best: number | null = null;
  let bestCount = 0;
  for (const [line, count] of counts) {
    if (count > bestCount) {
      best = line;
      bestCount = count;
    }
  }
  return best;
}

function sideFromOutcomes(outcomes: AnOutcome[], side: "over" | "under" | "yes", book: string | null, anytime: boolean, lockedLine?: number | null): PropSide {
  const wanted = anytime ? outcomes.filter((outcome) => outcome.side === "noside" || outcome.side === "over" || !outcome.side) : outcomes.filter((outcome) => outcome.side === side);
  const line = anytime ? 0.5 : (lockedLine ?? modalLine(wanted));
  let best: AnOutcome | null = null;
  for (const outcome of wanted) {
    if (outcome.odds == null || !Number.isFinite(outcome.odds)) continue;
    if (!anytime && line != null && outcome.value != null && Math.abs(outcome.value - line) > 0.01) continue;
    if (!best || betterOdds(outcome.odds, best.odds ?? null)) best = outcome;
  }
  if (!best) return emptySide();
  const chosen = anytime ? 0.5 : (best.value ?? line);
  if (chosen == null) return emptySide();
  return { line: chosen, odds: best.odds ?? null, book };
}

function bookSide(outcomes: AnOutcome[] | undefined, book: string, anytime: boolean) {
  const main = mainOutcomes(outcomes);
  if (!main.length) return null;
  const over = sideFromOutcomes(main, anytime ? "yes" : "over", book, anytime);
  const under = anytime ? emptySide() : sideFromOutcomes(main, "under", book, false, over.line);
  if (over.odds == null && under.odds == null) return null;
  return { over, under };
}

function bestAcrossBooks(bookLines: NonNullable<PropRow["bookLines"]>, anytime: boolean) {
  const overLines = Object.values(bookLines).flatMap((lines) => (lines?.over.line != null ? [lines.over.line] : []));
  const locked = anytime ? 0.5 : modalLine(overLines.map((value) => ({ value })));
  let over = emptySide();
  let under = emptySide();
  for (const lines of Object.values(bookLines)) {
    if (!lines) continue;
    if (lines.over.odds != null && (anytime || locked == null || lines.over.line == null || Math.abs(lines.over.line - locked) < 0.01) && betterOdds(lines.over.odds, over.odds)) {
      over = lines.over;
    }
    if (!anytime && lines.under.odds != null && (over.line == null || lines.under.line == null || Math.abs((lines.under.line ?? 0) - (over.line ?? 0)) < 0.01) && betterOdds(lines.under.odds, under.odds)) {
      under = lines.under;
    }
  }
  return { over, under };
}

async function loadActionScoreboard(league: LeagueId) {
  const meta = LEAGUE_MAP[league];
  return cached(`an:props-board:${league}`, PROPS_TTL, async () => {
    const data = await fetchJson<{ games?: AnGame[] }>(
      `https://api.actionnetwork.com/web/v2/scoreboard/${meta.anLeague}?period=game&bookIds=15,30`,
      { headers: AN_HEADERS },
    );
    return data.games ?? [];
  });
}

function matchupFor(game: AnGame, teamId?: number) {
  const home = game.teams?.find((team) => team.id === game.home_team_id);
  const away = game.teams?.find((team) => team.id === game.away_team_id);
  const homeLabel = home?.abbr || home?.short_name;
  const awayLabel = away?.abbr || away?.short_name;
  if (!homeLabel || !awayLabel) return undefined;
  if (teamId && teamId === game.home_team_id) return `${homeLabel} vs ${awayLabel}`;
  return `${awayLabel} @ ${homeLabel}`;
}

function rowsFromGame(league: LeagueId, marketKey: string, marketLabel: string, game: AnGame, payload: {
  players?: Record<string, AnPlayer> | AnPlayer[];
  player_props?: Record<string, AnProp[]>;
}, books: Map<number, ResolvedAnBook>) {
  const pick = MARKET_PICK[marketKey];
  if (!pick) return [] as PropRow[];
  const players = Array.isArray(payload.players)
    ? Object.fromEntries(payload.players.map((player) => [String(player.id), player]))
    : (payload.players ?? {});
  const anytime = marketKey === "touchdowns";
  const gameState = gameStateOf(game.status);
  const rows: PropRow[] = [];
  for (const prop of payload.player_props?.[pick] ?? []) {
    const player = players[String(prop.player_id ?? "")];
    const playerName = player?.full_name?.trim();
    if (!playerName) continue;
    const bookLines: NonNullable<PropRow["bookLines"]> = {};
    for (const [bookId, outcomes] of Object.entries(prop.lines ?? {})) {
      const preferred = BOOK_BY_AN_ID.get(Number(bookId));
      const resolved = resolveIndexedBook(books, Number(bookId));
      const key = preferred ?? resolved?.id;
      const label = preferred ? PREFERRED_BOOKS.find((book) => book.id === preferred)?.name ?? preferred : resolved?.name;
      if (!key || !label) continue;
      const lines = bookSide(phaseOutcomes(outcomes, gameState), label, anytime);
      if (!lines) continue;
      const prev = bookLines[key];
      if (!prev || (lines.over.odds ?? -Infinity) > (prev.over.odds ?? -Infinity) || (lines.under.odds ?? -Infinity) > (prev.under.odds ?? -Infinity)) {
        bookLines[key] = lines;
      }
    }
    let best = bestAcrossBooks(bookLines, anytime);
    if (best.over.line == null && best.under.line == null) {
      const fallbackBook = prop.lines?.["15"] ? "consensus" : Object.keys(prop.lines ?? {})[0];
      const fallbackOutcomes = phaseOutcomes(prop.lines?.[fallbackBook === "consensus" ? "15" : fallbackBook ?? ""], gameState);
      const fallback = fallbackBook ? bookSide(fallbackOutcomes, fallbackBook as PreferredBookId, anytime) : null;
      if (fallback) best = fallback;
    }
    if (best.over.line == null && best.under.line == null) continue;
    rows.push({
      id: `${league}-${marketKey}-an-${prop.player_id ?? playerName}-${best.over.line ?? best.under.line}`,
      league,
      playerName,
      matchup: matchupFor(game, prop.team_id ?? player?.team_id),
      market: marketLabel,
      marketKey,
      over: best.over,
      under: best.under,
      bookLines,
      gameState,
      provenance: { kind: "LIVE", source: "Action Network", fetchedAt: nowIso() },
    });
  }
  return rows;
}

export async function getActionNetworkProps(league: LeagueId, marketKey: string, marketLabel: string): Promise<PropRow[]> {
  if (!MARKET_PICK[marketKey] || league === "mlb") return [];
  return cached(`an:props:${league}:${marketKey}`, PROPS_TTL, async () => {
    const [games, books] = await Promise.all([
      loadActionScoreboard(league).catch(() => [] as AnGame[]),
      anBookIndex().catch(() => new Map<number, ResolvedAnBook>()),
    ]);
    if (!games.length) return [];
    const pick = MARKET_PICK[marketKey];
    const deadline = Date.now() + 4000;
    const groups: PropRow[][] = [];
    for (let i = 0; i < games.length && Date.now() < deadline; i += 8) {
      const chunk = games.slice(i, i + 8);
      const rows = await Promise.all(
        chunk.map(async (game) => {
          try {
            const payload = await fetchJson<{
              players?: Record<string, AnPlayer> | AnPlayer[];
              player_props?: Record<string, AnProp[]>;
            }>(`https://api.actionnetwork.com/web/v2/games/${game.id}/props?stateCode=NJ&customPickType=${pick}`, {
              headers: AN_HEADERS,
              timeoutMs: 2500,
            });
            return rowsFromGame(league, marketKey, marketLabel, game, payload, books);
          } catch {
            return [] as PropRow[];
          }
        }),
      );
      groups.push(...rows);
    }
    return groups.flat();
  });
}
