import { cached, normalizeName } from "./http";
import { formatBookName } from "./sportsbooks";
import { injuryBlocksPick, injuryForPlayer, unavailableStatus, type InjuryFlag } from "./model/injuries";
import type { Game, LeagueId, PropRow } from "./types";

const BASE = "https://api.statyx.io/v1";
const TIMEOUT_MS = 3000;
const PAGE = 200;

type Row = Record<string, unknown>;

export type StatyxDepth = {
  playerName: string;
  teamAbbr: string;
  position: string;
  depth: number;
};

export type StatyxDvp = {
  teamAbbr: string;
  position: string;
  games: number;
  rushYds: number | null;
  recYds: number | null;
  receptions: number | null;
  pts: number | null;
  reb: number | null;
  ast: number | null;
};

export type StatyxDefense = {
  teamAbbr: string;
  passEpa: number | null;
  rushEpa: number | null;
  pressureRate: number | null;
  yardsPerCarry: number | null;
};

export type StatyxUsage = {
  playerName: string;
  teamAbbr: string;
  position: string;
  snapPct: number | null;
  targets: number | null;
  routePct: number | null;
  passingEpa: number | null;
  yardsPerRoute: number | null;
};

export type StatyxBookQuote = {
  bookId: string;
  book: string;
  overOdds: number | null;
  underOdds: number | null;
  line: number;
};

export type StatyxBoardRow = {
  playerName: string;
  marketKey: string;
  line: number;
  homeTeam: string;
  awayTeam: string;
  commenceTime: string;
  quotes: StatyxBookQuote[];
};

export type StatyxGameOdds = {
  homeName: string;
  awayName: string;
  books: {
    bookId: string;
    book: string;
    spreadHome: number | null;
    spreadHomeOdds: number | null;
    spreadAway: number | null;
    spreadAwayOdds: number | null;
    mlHome: number | null;
    mlAway: number | null;
    total: number | null;
    overOdds: number | null;
    underOdds: number | null;
  }[];
};

export type StatyxSlate = {
  injuries: InjuryFlag[];
  depth: StatyxDepth[];
  dvp: StatyxDvp[];
  defense: StatyxDefense[];
  usage: StatyxUsage[];
  starters: Set<string>;
  board: StatyxBoardRow[];
  gameOdds: StatyxGameOdds[];
};

const EMPTY: StatyxSlate = {
  injuries: [],
  depth: [],
  dvp: [],
  defense: [],
  usage: [],
  starters: new Set(),
  board: [],
  gameOdds: [],
};

export function statyxConfigured() {
  return Boolean(process.env.STATYX_API_KEY?.trim());
}

function sportPath(league: LeagueId) {
  if (league === "ncaaf") return "cfb";
  return league;
}

function seasonYear(league: LeagueId, now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  if (league === "nba") return month >= 8 ? year : year - 1;
  if (league === "mlb") return year;
  return month >= 3 ? year : year - 1;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function text(value: unknown) {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function rowsOf(payload: unknown): Row[] {
  if (!payload || typeof payload !== "object") return [];
  const data = (payload as { data?: unknown }).data;
  return Array.isArray(data) ? data.filter((row): row is Row => Boolean(row) && typeof row === "object") : [];
}

async function statyxGet(path: string, query: Record<string, string | number | undefined> = {}) {
  const key = process.env.STATYX_API_KEY?.trim();
  if (!key) return null;
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value == null || value === "") continue;
    params.set(name, String(value));
  }
  const url = `${BASE}${path}${params.size ? `?${params}` : ""}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "x-api-key": key, Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (res.status === 401 || res.status === 403 || res.status === 404) return null;
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function statyxList(path: string, query: Record<string, string | number | undefined>, maxPages: number) {
  const first = await statyxGet(path, { ...query, limit: PAGE, offset: 0 });
  if (!first) return [] as Row[];
  const rows = rowsOf(first);
  const meta = first && typeof first === "object" ? (first as { meta?: { count?: unknown } }).meta : undefined;
  const count = num(meta?.count);
  const pages = Math.min(maxPages, count != null ? Math.ceil(count / PAGE) : rows.length < PAGE ? 1 : maxPages);
  if (pages <= 1) return rows;
  const rest = await Promise.all(
    Array.from({ length: pages - 1 }, (_, index) => statyxGet(path, { ...query, limit: PAGE, offset: (index + 1) * PAGE })),
  );
  for (const page of rest) rows.push(...rowsOf(page));
  return rows;
}

function injuryRows(league: LeagueId, rows: Row[]): InjuryFlag[] {
  const flags: InjuryFlag[] = [];
  for (const row of rows) {
    const name = text(row.player_name);
    const status = text(row.status);
    if (!name || !status || /^active$/i.test(status)) continue;
    flags.push({
      name,
      status,
      teamAbbr: text(row.team_abbreviation) || undefined,
      position: text(row.position) || undefined,
      playerId: text(row.espn_id) || text(row.player_id) || text(row.athlete_id) || undefined,
    });
  }
  return flags;
}

function marketKeyFromStatyx(market: string, rawMarket: string) {
  const blob = `${market} ${rawMarket}`.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  if (blob.includes("anytime") && blob.includes("touchdown")) return "touchdowns";
  if (blob.includes("passing_touchdown") || blob.includes("pass_touchdown")) return "passing-tds";
  if (blob.includes("passing_yard") || blob.includes("pass_yard")) return "passing-yards";
  if (blob.includes("rushing_yard") || blob.includes("rush_yard")) return "rushing-yards";
  if (blob.includes("receiving_yard") || blob.includes("reception_yard")) return "receiving-yards";
  if (blob.includes("reception")) return "receptions";
  if (blob.includes("player_points") || /(^|_)points(_|$)/.test(blob)) return "points";
  if (blob.includes("rebound")) return "rebounds";
  if (blob.includes("assist")) return "assists";
  if (blob.includes("three")) return "threes";
  if (blob.includes("strikeout")) return "strikeouts";
  if (blob.includes("home_run")) return "home-runs";
  if (blob.includes("rbi")) return "rbis";
  if (/(^|_)hits(_|$)/.test(blob)) return "hits";
  return "";
}

function freshQuote(updatedAt: string, status: string, fetchedAt: string) {
  if (status && status !== "active") return false;
  const stamp = Date.parse(updatedAt || fetchedAt);
  if (!Number.isFinite(stamp)) return true;
  return Date.now() - stamp <= 15 * 60_000;
}

function boardRows(rows: Row[]): StatyxBoardRow[] {
  const out: StatyxBoardRow[] = [];
  for (const row of rows) {
    const playerName = text(row.player_name);
    const marketKey = marketKeyFromStatyx(text(row.market), text(row.raw_market));
    const line = num(row.line);
    if (!playerName || !marketKey || line == null) continue;
    const fetchedAt = text(row.fetched_at);
    const books = Array.isArray(row.books) ? row.books : [];
    const quotes: StatyxBookQuote[] = [];
    for (const item of books) {
      if (!item || typeof item !== "object") continue;
      const book = item as Row;
      const status = text(book.status);
      const updatedAt = text(book.updatedAt);
      if (!freshQuote(updatedAt, status, fetchedAt)) continue;
      const bookId = text(book.book).toLowerCase().replace(/[^a-z0-9]+/g, "-");
      if (!bookId) continue;
      const quoted = num(book.quotedLine) ?? num(book.line) ?? line;
      quotes.push({
        bookId,
        book: formatBookName(text(book.book)) || text(book.book),
        overOdds: num(book.overPrice),
        underOdds: num(book.underPrice),
        line: marketKey === "touchdowns" ? 0.5 : quoted,
      });
    }
    if (!quotes.length) continue;
    out.push({
      playerName,
      marketKey,
      line: marketKey === "touchdowns" ? 0.5 : line,
      homeTeam: text(row.home_team),
      awayTeam: text(row.away_team),
      commenceTime: text(row.commence_time),
      quotes,
    });
  }
  return out;
}

async function nflWeek(season: number) {
  const games = await statyxList("/nfl/schedule", { season, season_type: "REG" }, 3);
  const now = Date.now();
  let best: { week: number; delta: number } | null = null;
  for (const row of games) {
    const week = num(row.week);
    const start = Date.parse(text(row.start_time));
    if (week == null || !Number.isFinite(start)) continue;
    const delta = Math.abs(start - now);
    if (!best || delta < best.delta) best = { week, delta };
  }
  return best?.week ?? null;
}

async function loadSlate(league: LeagueId): Promise<StatyxSlate> {
  if (!statyxConfigured()) return EMPTY;
  const season = seasonYear(league);
  const sport = sportPath(league);
  const boardPromise = statyxList(`/odds/${sport}/board`, {}, 6);
  if (league === "nfl") {
    const week = await nflWeek(season);
    const usageWeek = week && week > 1 ? week - 1 : week;
    const [injuries, depth, dvp, defense, usage, board] = await Promise.all([
      statyxList("/nfl/injuries", { status: "Out,Doubtful,Questionable,Injured Reserve" }, 3),
      statyxList("/nfl/depth-charts", {}, 8),
      statyxList("/nfl/defense-vs-position", { season, season_type: "REG" }, 2),
      statyxList("/nfl/team-defense", { season }, 1),
      usageWeek ? statyxList("/nfl/weekly-usage", { season, week: usageWeek, season_type: "REG" }, 6) : Promise.resolve([] as Row[]),
      boardPromise,
    ]);
    return {
      injuries: injuryRows(league, injuries),
      depth: depth.flatMap((row) => {
        const playerName = text(row.player_name);
        const depthValue = num(row.depth);
        if (!playerName || depthValue == null) return [];
        return [{ playerName, teamAbbr: text(row.team_abbreviation), position: text(row.depth_position) || text(row.player_position), depth: depthValue }];
      }),
      dvp: dvp.flatMap((row) => {
        const teamAbbr = text(row.team_abbr);
        const games = num(row.games);
        if (!teamAbbr || !games) return [];
        return [{ teamAbbr, position: text(row.vs_position), games, rushYds: num(row.rush_yds), recYds: num(row.rec_yds), receptions: num(row.receptions), pts: null, reb: null, ast: null }];
      }),
      defense: defense.flatMap((row) => {
        const teamAbbr = text(row.team_abbreviation);
        if (!teamAbbr) return [];
        return [{
          teamAbbr,
          passEpa: num(row.pass_epa_per_play_allowed),
          rushEpa: num(row.rush_epa_per_play_allowed),
          pressureRate: num(row.pressure_rate),
          yardsPerCarry: num(row.yards_per_carry_allowed),
        }];
      }),
      usage: usage.flatMap((row) => {
        const playerName = text(row.player_name);
        if (!playerName) return [];
        return [{
          playerName,
          teamAbbr: text(row.team_abbreviation),
          position: text(row.position),
          snapPct: num(row.offense_snap_pct),
          targets: num(row.targets),
          routePct: num(row.route_participation_pct),
          passingEpa: num(row.passing_epa),
          yardsPerRoute: num(row.yards_per_route_run),
        }];
      }),
      starters: new Set(depth.filter((row) => num(row.depth) === 1).map((row) => normalizeName(text(row.player_name)))),
      board: boardRows(board),
      gameOdds: [],
    };
  }
  if (league === "nba") {
    const since = new Date(Date.now() - 14 * 24 * 60 * 60_000).toISOString().slice(0, 10);
    const [injuries, dvp, starters, board] = await Promise.all([
      statyxList("/nba/injuries", {}, 3),
      statyxList("/nba/defense-vs-position", { window: "l30", season }, 2),
      statyxList("/nba/starters", { season, since }, 4),
      boardPromise,
    ]);
    return {
      ...EMPTY,
      injuries: injuryRows(league, injuries),
      dvp: dvp.flatMap((row) => {
        const teamAbbr = text(row.team);
        const games = num(row.games);
        if (!teamAbbr || !games) return [];
        return [{ teamAbbr, position: text(row.pos), games, rushYds: null, recYds: null, receptions: null, pts: num(row.pts), reb: num(row.reb), ast: num(row.ast) }];
      }),
      starters: new Set(starters.map((row) => normalizeName(text(row.player_name))).filter(Boolean)),
      board: boardRows(board),
    };
  }
  if (league === "mlb") {
    const [injuries, board] = await Promise.all([statyxList("/mlb/injuries", {}, 3), boardPromise]);
    return { ...EMPTY, injuries: injuryRows(league, injuries), board: boardRows(board) };
  }
  const [teams, schedule, odds, board] = await Promise.all([
    statyxList("/cfb/teams", {}, 4),
    statyxList("/cfb/schedule", { season }, 4),
    statyxList("/cfb/odds", { season }, 4),
    boardPromise,
  ]);
  const teamName = new Map(teams.map((row) => [num(row.team_id), text(row.full_name) || text(row.abbreviation)]));
  const games = new Map(schedule.map((row) => [num(row.game_id), row]));
  const grouped = new Map<number, StatyxGameOdds>();
  for (const row of odds) {
    const gameId = num(row.game_id);
    const observed = text(row.observed_at);
    if (gameId == null || !freshQuote(observed, "", observed)) continue;
    const game = games.get(gameId);
    if (!game) continue;
    const homeName = text(game.home_team_name) || teamName.get(num(game.home_team_id)) || "";
    const awayName = text(game.away_team_name) || teamName.get(num(game.away_team_id)) || "";
    const bookRaw = text(row.sportsbook);
    const bookId = bookRaw.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    if (!homeName || !awayName || !bookId) continue;
    const entry = grouped.get(gameId) ?? { homeName, awayName, books: [] };
    entry.books.push({
      bookId,
      book: formatBookName(bookRaw) || bookRaw,
      spreadHome: num(row.spread_home_value),
      spreadHomeOdds: num(row.spread_home_odds),
      spreadAway: num(row.spread_away_value),
      spreadAwayOdds: num(row.spread_away_odds),
      mlHome: num(row.moneyline_home_odds),
      mlAway: num(row.moneyline_away_odds),
      total: num(row.total_value),
      overOdds: num(row.total_over_odds),
      underOdds: num(row.total_under_odds),
    });
    grouped.set(gameId, entry);
  }
  return { ...EMPTY, board: boardRows(board), gameOdds: [...grouped.values()] };
}

export async function getStatyxSlate(league: LeagueId): Promise<StatyxSlate> {
  if (!statyxConfigured()) return EMPTY;
  return cached(`statyx:slate:${league}`, 90_000, () => loadSlate(league).catch(() => EMPTY));
}

export function mergeStatyxInjuries(base: InjuryFlag[], extra: InjuryFlag[]) {
  if (!extra.length) return base;
  const merged = base.map((flag) => ({ ...flag }));
  const index = new Map<string, number>();
  const remember = (flag: InjuryFlag, at: number) => {
    if (flag.playerId) index.set(`id:${flag.playerId}`, at);
    index.set(`name:${normalizeName(flag.name)}`, at);
  };
  merged.forEach((flag, i) => remember(flag, i));
  for (const flag of extra) {
    const at = (flag.playerId ? index.get(`id:${flag.playerId}`) : undefined) ?? index.get(`name:${normalizeName(flag.name)}`);
    if (at == null) {
      remember(flag, merged.length);
      merged.push(flag);
      continue;
    }
    const current = merged[at].status;
    const incoming = flag.status || current;
    merged[at] = {
      ...merged[at],
      status: unavailableStatus(current) && !unavailableStatus(incoming) ? current : incoming,
      position: merged[at].position || flag.position,
      teamAbbr: merged[at].teamAbbr || flag.teamAbbr,
      playerId: merged[at].playerId || flag.playerId,
    };
  }
  return merged;
}

export function statyxDepthFor(slate: StatyxSlate, playerName: string) {
  const key = normalizeName(playerName);
  return slate.depth.find((row) => normalizeName(row.playerName) === key) ?? null;
}

export function statyxStarter(slate: StatyxSlate, playerName: string) {
  return slate.starters.has(normalizeName(playerName));
}

function dvpRate(row: StatyxDvp, marketKey: string) {
  if (marketKey === "rushing-yards" && row.rushYds != null) return row.rushYds / row.games;
  if (marketKey === "receiving-yards" && row.recYds != null) return row.recYds / row.games;
  if (marketKey === "receptions" && row.receptions != null) return row.receptions / row.games;
  if (marketKey === "points" && row.pts != null) return row.pts;
  if (marketKey === "rebounds" && row.reb != null) return row.reb;
  if (marketKey === "assists" && row.ast != null) return row.ast;
  return null;
}

export function statyxOpponentAllowed(slate: StatyxSlate, opponentAbbr: string, position: string | undefined, marketKey: string) {
  const pos = (position || "").toUpperCase();
  const rows = slate.dvp.filter((row) => row.teamAbbr === opponentAbbr && (!pos || row.position === pos) && row.games > 0);
  let statSum = 0;
  let gameSum = 0;
  for (const row of rows) {
    const rate = dvpRate(row, marketKey);
    if (rate == null || !Number.isFinite(rate) || row.games <= 0) continue;
    statSum += rate * row.games;
    gameSum += row.games;
  }
  if (gameSum <= 0) return null;
  return statSum / gameSum;
}

function dvpStat(row: StatyxDvp, marketKey: string) {
  if (marketKey === "rushing-yards") return row.rushYds;
  if (marketKey === "receiving-yards") return row.recYds;
  if (marketKey === "receptions") return row.receptions;
  if (marketKey === "points") return row.pts;
  if (marketKey === "rebounds") return row.reb;
  if (marketKey === "assists") return row.ast;
  return null;
}

export function statyxLeagueAllowed(slate: StatyxSlate, marketKey: string, position?: string) {
  const pos = (position || "").toUpperCase();
  const rows = slate.dvp.filter((row) => (!pos || row.position === pos) && row.games > 0);
  let statSum = 0;
  let gameSum = 0;
  for (const row of rows) {
    const stat = dvpStat(row, marketKey);
    if (stat == null || !Number.isFinite(stat) || !Number.isFinite(row.games) || row.games <= 0) continue;
    const counting = marketKey === "rushing-yards" || marketKey === "receiving-yards" || marketKey === "receptions";
    statSum += counting ? stat : stat * row.games;
    gameSum += row.games;
  }
  if (gameSum <= 0) return null;
  return statSum / gameSum;
}

function snapShare(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value) || value <= 0) return 0;
  return value > 1 ? Math.min(1, value / 100) : Math.min(1, value);
}

function skillGroup(position: string) {
  const pos = position.toUpperCase();
  if (pos === "RB" || pos === "FB" || pos === "HB") return "RB";
  if (pos === "WR" || pos === "TE" || pos === "QB") return pos;
  return "";
}

function snapCeiling(group: string) {
  if (group === "RB") return 0.78;
  if (group === "TE") return 0.9;
  if (group === "QB") return 1;
  return 0.98;
}

function roleWeight(depth: number | null, starter: boolean) {
  if (depth != null && Number.isFinite(depth) && depth >= 1) return 1 / depth;
  return starter ? 1 : 0.45;
}

function seasonWeight(row: StatyxUsage, marketKey: string, targetTotal: number) {
  const snap = snapShare(row.snapPct);
  const receiving = marketKey === "receiving-yards" || marketKey === "receptions" || marketKey === "touchdowns";
  if (!receiving) return Math.max(0.02, snap || 0.02);
  const targets = row.targets != null && targetTotal > 0 ? row.targets / targetTotal : snap;
  return Math.max(0.02, snap * 0.55 + targets * 0.45);
}

export type SnapAllocation = {
  playerName: string;
  position: string;
  depth: number | null;
  snapPct: number;
  allocatedSnapPct: number;
  available: boolean;
};

export function allocateOffensiveSnaps(
  slate: Pick<StatyxSlate, "usage" | "depth" | "starters">,
  teamAbbr: string,
  injuries: InjuryFlag[],
  marketKey = "rushing-yards",
): SnapAllocation[] {
  const team = teamAbbr.toUpperCase();
  const rows = slate.usage.filter((row) => row.teamAbbr.toUpperCase() === team && skillGroup(row.position));
  const targetTotal = rows.reduce((sum, row) => sum + (row.targets ?? 0), 0);
  const players = rows.map((row) => {
    const depth = slate.depth.find((item) => normalizeName(item.playerName) === normalizeName(row.playerName) && (!item.teamAbbr || item.teamAbbr.toUpperCase() === team))?.depth ?? null;
    const available = !injuryBlocksPick(injuryForPlayer({ name: row.playerName, teamAbbr: team }, injuries));
    const snap = snapShare(row.snapPct);
    return {
      row,
      depth,
      available,
      snap,
      group: skillGroup(row.position),
      weight: seasonWeight(row, marketKey, targetTotal) * roleWeight(depth, slate.starters.has(normalizeName(row.playerName))),
      allocated: available ? snap : 0,
    };
  });
  for (const group of ["QB", "RB", "WR", "TE"]) {
    const members = players.filter((item) => item.group === group);
    let leftover = members.filter((item) => !item.available).reduce((sum, item) => sum + item.snap, 0);
    const ceiling = snapCeiling(group);
    for (let pass = 0; pass < 2 && leftover > 1e-6; pass += 1) {
      const open = members.filter((item) => item.available && item.allocated < ceiling - 1e-6);
      const weightSum = open.reduce((sum, item) => sum + item.weight, 0);
      if (!open.length || weightSum <= 0) break;
      let used = 0;
      for (const item of open) {
        const gain = Math.min(ceiling - item.allocated, leftover * (item.weight / weightSum));
        item.allocated += gain;
        used += gain;
      }
      leftover -= used;
    }
  }
  return players
    .map((item) => ({
      playerName: item.row.playerName,
      position: item.row.position,
      depth: item.depth,
      snapPct: item.snap,
      allocatedSnapPct: Math.round(item.allocated * 1000) / 1000,
      available: item.available,
    }))
    .sort((a, b) => a.playerName.localeCompare(b.playerName));
}

function basketballUsage(position: string, league?: string | null) {
  if (league === "nba") return true;
  const pos = position.toUpperCase();
  return pos === "PG" || pos === "SG" || pos === "SF" || pos === "PF";
}

export function statyxUsageFactor(
  slate: Pick<StatyxSlate, "usage" | "depth" | "starters">,
  playerName: string,
  marketKey: string,
  injuries: InjuryFlag[] = [],
  teamAbbr?: string | null,
  league?: string | null,
) {
  const row = slate.usage.find((item) => normalizeName(item.playerName) === normalizeName(playerName));
  if (!row) return null;
  let factor = 1;
  if (basketballUsage(row.position, league)) {
    // NBA snapPct is a minutes share of team minutes, usually near 0.12 for a starter.
    // The football 65% snap baseline was cutting every NBA prop by about 5%.
    if (row.snapPct != null) factor += Math.max(-0.02, Math.min(0.02, (snapShare(row.snapPct) - 0.125) * 0.08));
  } else if (row.snapPct != null) {
    factor += Math.max(-0.05, Math.min(0.05, (snapShare(row.snapPct) - 0.65) * 0.12));
  }
  if ((marketKey === "receiving-yards" || marketKey === "receptions") && row.routePct != null) {
    factor += Math.max(-0.04, Math.min(0.04, (row.routePct - 0.7) * 0.1));
  }
  if (marketKey === "passing-yards" && row.passingEpa != null) {
    factor += Math.max(-0.04, Math.min(0.04, row.passingEpa / 80));
  }
  if ((marketKey === "receiving-yards" || marketKey === "receptions") && row.yardsPerRoute != null) {
    factor += Math.max(-0.03, Math.min(0.03, (row.yardsPerRoute - 1.4) * 0.03));
  }
  const base = Math.max(0.92, Math.min(1.08, factor));
  const team = (teamAbbr || row.teamAbbr || "").toUpperCase();
  if (!injuries.length || !team) return base;
  const allocated = allocateOffensiveSnaps(slate, team, injuries, marketKey).find((item) => normalizeName(item.playerName) === normalizeName(playerName));
  if (!allocated || !allocated.available || allocated.snapPct <= 0) return base;
  const depthCap = allocated.depth != null && allocated.depth >= 3 ? 1.18 : 1.32;
  const bump = Math.max(1, Math.min(depthCap, allocated.allocatedSnapPct / allocated.snapPct));
  return Math.max(0.92, Math.min(1.32, base * bump));
}

export function statyxDefenseNote(slate: StatyxSlate, teamAbbr: string, opponentAbbr: string) {
  const defense = slate.defense.find((row) => row.teamAbbr === opponentAbbr);
  const wr = slate.dvp.find((row) => row.teamAbbr === opponentAbbr && row.position === "WR");
  const bits: string[] = [];
  if (defense?.passEpa != null) {
    bits.push(
      defense.passEpa < 0
        ? `${opponentAbbr} has allowed ${defense.passEpa.toFixed(2)} EPA per pass play, a tougher passing defense than a neutral unit`
        : `${opponentAbbr} has allowed ${defense.passEpa.toFixed(2)} EPA per pass play, so ${teamAbbr} gets a friendlier passing matchup`,
    );
  }
  if (defense?.yardsPerCarry != null) {
    bits.push(`${opponentAbbr} is allowing ${defense.yardsPerCarry.toFixed(1)} yards per carry`);
  }
  if (wr?.recYds != null && wr.games) {
    bits.push(`${opponentAbbr} has allowed ${(wr.recYds / wr.games).toFixed(0)} receiving yards per game to wide receivers`);
  }
  const nba = slate.dvp.filter((row) => row.teamAbbr === opponentAbbr && row.pts != null);
  if (nba.length) {
    const pts = nba.reduce((sum, row) => sum + (row.pts ?? 0), 0) / nba.length;
    bits.push(`${opponentAbbr} has allowed about ${pts.toFixed(1)} points per game across the listed positions over the last 30 days`);
  }
  return bits.length ? bits.join(". ") + "." : "";
}

export function statyxScoreShift(slate: StatyxSlate, offenseAbbr: string, defenseAbbr: string) {
  const defense = slate.defense.find((row) => row.teamAbbr === defenseAbbr);
  if (!defense || (defense.passEpa == null && defense.rushEpa == null)) return 0;
  const leaguePass = average(slate.defense.map((row) => row.passEpa));
  const leagueRush = average(slate.defense.map((row) => row.rushEpa));
  let shift = 0;
  if (defense.passEpa != null && leaguePass != null) shift += (defense.passEpa - leaguePass) * 8;
  if (defense.rushEpa != null && leagueRush != null) shift += (defense.rushEpa - leagueRush) * 6;
  void offenseAbbr;
  return Math.max(-1.6, Math.min(1.6, shift));
}

function average(values: Array<number | null>) {
  const nums = values.filter((value): value is number => value != null && Number.isFinite(value));
  if (!nums.length) return null;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

function teamMatches(label: string, game: Game, side: "home" | "away") {
  const team = side === "home" ? game.home : game.away;
  const needle = label.toLowerCase();
  if (!needle) return false;
  return [team.abbr, team.name, team.shortName].some((value) => value && needle.includes(value.toLowerCase()));
}

export function mergeStatyxPropBooks(rows: PropRow[], slate: StatyxSlate) {
  if (!slate.board.length) return rows;
  return rows.map((row) => {
    const line = row.over.line ?? row.under.line;
    if (line == null) return row;
    const matches = slate.board.filter((item) => {
      if (normalizeName(item.playerName) !== normalizeName(row.playerName)) return false;
      if (item.marketKey !== row.marketKey) return false;
      const itemLine = row.marketKey === "touchdowns" ? 0.5 : item.line;
      return Math.abs(itemLine - line) < 0.001;
    });
    if (!matches.length) return row;
    const bookLines = { ...(row.bookLines ?? {}) };
    for (const match of matches) {
      for (const quote of match.quotes) {
        if (bookLines[quote.bookId]) continue;
        bookLines[quote.bookId] = {
          over: { line: quote.line, odds: quote.overOdds, book: quote.book },
          under: { line: quote.underOdds == null ? null : quote.line, odds: quote.underOdds, book: quote.book },
        };
      }
    }
    return { ...row, bookLines };
  });
}

export function statyxGameBooks(game: Game, slate: StatyxSlate) {
  return slate.gameOdds
    .filter((row) => teamMatches(row.homeName, game, "home") && teamMatches(row.awayName, game, "away"))
    .flatMap((row) => row.books);
}
