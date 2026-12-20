import { getScoreboard } from "./espn";
import { cached, fetchJson, normalizeName } from "./http";
import { LEAGUE_MAP, MARKET_STAT } from "./leagues";
import {
  abbrEquals,
  canAutoGradePick,
  findGameFromMatchup,
  isGradableMarket,
  parseMatchup,
} from "./pick-legs";
import type { LeagueId, PickLeg, PickResult, UserPick } from "./types";

const GRADE_TTL = 45_000;

export type GradeBox = {
  eventId: string;
  league: LeagueId;
  completed: boolean;
  statusState: string;
  statusDetail: string;
  homeAbbr: string;
  awayAbbr: string;
  homeName: string;
  awayName: string;
  homeScore: number | null;
  awayScore: number | null;
  players: { name: string; stats: Record<string, number> }[];
};

const STAT_ALIASES: Record<string, string[]> = {
  passingYards: ["passingYards", "passing-yards", "passing_yards", "passing yards", "pass yds", "pass yards"],
  rushingYards: ["rushingYards", "rushing-yards", "rushing_yards", "rushing yards", "rush yds"],
  receivingYards: ["receivingYards", "receiving-yards", "receiving_yards", "receiving yards", "rec yds"],
  receptions: ["receptions", "reception"],
  passingTouchdowns: ["passingTouchdowns", "passing-tds", "passing_tds", "passing tds", "passing touchdowns", "pass tds"],
  anytimeTouchdowns: ["anytimeTouchdowns", "touchdowns", "anytime touchdown", "anytime td"],
  points: ["points", "pts"],
  totalRebounds: ["totalRebounds", "rebounds", "reb", "rebound"],
  rebounds: ["rebounds", "totalRebounds", "reb"],
  assists: ["assists", "ast"],
  hits: ["hits"],
  homeRuns: ["homeRuns", "home-runs", "home runs", "hr"],
  strikeouts: ["strikeouts", "ks"],
  RBIs: ["RBIs", "rbis", "rbi"],
};

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && value !== "--") {
    const n = Number(value.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function almostEqual(a: number, b: number) {
  return Math.abs(a - b) < 1e-9;
}

export function gradeMoneyline(teamScore: number, opponentScore: number): PickResult {
  if (teamScore > opponentScore) return "win";
  if (teamScore < opponentScore) return "loss";
  return "push";
}

export function gradeSpread(teamScore: number, opponentScore: number, line: number): PickResult {
  const adjusted = teamScore + line;
  if (adjusted > opponentScore) return "win";
  if (adjusted < opponentScore) return "loss";
  return "push";
}

export function gradeTotal(homeScore: number, awayScore: number, line: number, side: string): PickResult {
  const total = homeScore + awayScore;
  if (almostEqual(total, line)) return "push";
  const over = side.toLowerCase() !== "under";
  if (over) return total > line ? "win" : "loss";
  return total < line ? "win" : "loss";
}

export function gradeProp(actual: number, line: number, side: string): PickResult {
  if (almostEqual(actual, line)) return "push";
  const over = side.toLowerCase() !== "under";
  if (over) return actual > line ? "win" : "loss";
  return actual < line ? "win" : "loss";
}

export function rollupParlay(results: PickResult[]): PickResult {
  if (!results.length) return "pending";
  if (results.some((result) => result === "loss")) return "loss";
  if (results.every((result) => result === "push")) return "push";
  if (results.every((result) => result === "win" || result === "push") && results.some((result) => result === "win")) {
    return "win";
  }
  return "pending";
}

function scoreText(box: GradeBox) {
  const prefix = box.completed || box.statusState === "post" ? "Final" : box.statusDetail || "Live";
  return `${prefix}: ${box.awayAbbr} ${box.awayScore ?? "—"} - ${box.homeAbbr} ${box.homeScore ?? "—"}`;
}

function canonicalStat(value: string) {
  if (value === "totalRebounds") return "rebounds";
  if (value === "RBIs") return "RBIs";
  return value;
}

function aliasMatches(raw: string, alias: string) {
  const needle = alias.toLowerCase();
  if (!needle) return false;
  if (raw === needle) return true;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(raw);
}

function resolveStatKey(statType?: string, title?: string) {
  const explicit = (statType ?? "").trim();
  if (explicit) {
    if (MARKET_STAT[explicit]) return canonicalStat(MARKET_STAT[explicit]);
    if (STAT_ALIASES[explicit]) return canonicalStat(explicit);
    const lowered = explicit.toLowerCase();
    for (const [canonical, aliases] of Object.entries(STAT_ALIASES)) {
      if (canonical.toLowerCase() === lowered || aliases.some((alias) => alias.toLowerCase() === lowered)) {
        return canonicalStat(canonical);
      }
    }
  }
  const raw = `${statType ?? ""} ${title ?? ""}`.trim().toLowerCase();
  if (!raw) return null;
  const ranked = Object.entries(STAT_ALIASES).flatMap(([canonical, aliases]) =>
    [canonical, ...aliases].map((alias) => ({ canonical, alias })),
  );
  ranked.sort((a, b) => b.alias.length - a.alias.length);
  for (const item of ranked) {
    if (aliasMatches(raw, item.alias)) return canonicalStat(item.canonical);
  }
  return explicit || null;
}

function playerStat(player: { stats: Record<string, number> }, statKey: string) {
  if (typeof player.stats[statKey] === "number") return player.stats[statKey];
  if (statKey === "rebounds" && typeof player.stats.totalRebounds === "number") return player.stats.totalRebounds;
  if (statKey === "totalRebounds" && typeof player.stats.rebounds === "number") return player.stats.rebounds;
  if (statKey === "anytimeTouchdowns") {
    const parts = ["rushingTouchdowns", "receivingTouchdowns", "kickReturnTouchdowns", "puntReturnTouchdowns"];
    if (parts.some((key) => typeof player.stats[key] === "number")) {
      return parts.reduce((sum, key) => sum + (player.stats[key] ?? 0), 0);
    }
  }
  return null;
}

function findPlayer(players: GradeBox["players"], name?: string) {
  if (!name) return null;
  const target = normalizeName(name);
  const exact = players.find((player) => normalizeName(player.name) === target);
  if (exact) return exact;
  const parts = target.split(" ");
  const last = parts[parts.length - 1];
  const first = parts[0];
  const candidates = players.filter((player) => {
    const n = normalizeName(player.name).split(" ");
    return n[n.length - 1] === last && (!first || n[0]?.[0] === first[0]);
  });
  return candidates.length === 1 ? candidates[0] : null;
}

function parseBox(league: LeagueId, eventId: string, data: Record<string, unknown>): GradeBox {
  const header = data.header as { competitions?: Record<string, unknown>[] } | undefined;
  const comp = header?.competitions?.[0] ?? {};
  const status = (comp.status as { type?: Record<string, unknown> } | undefined)?.type ?? {};
  const competitors = (comp.competitors as Record<string, unknown>[]) ?? [];
  const homeC = competitors.find((c) => c.homeAway === "home") ?? competitors[0];
  const awayC = competitors.find((c) => c.homeAway === "away") ?? competitors[1];
  const homeTeam = homeC?.team as { abbreviation?: string; displayName?: string } | undefined;
  const awayTeam = awayC?.team as { abbreviation?: string; displayName?: string } | undefined;
  const players: GradeBox["players"] = [];
  const groups = ((data.boxscore as { players?: Record<string, unknown>[] } | undefined)?.players ?? []) as Record<
    string,
    unknown
  >[];
  for (const team of groups) {
    for (const group of (team.statistics as Record<string, unknown>[]) ?? []) {
      const keys = ((group.keys as string[]) ?? (group.labels as string[]) ?? []).map(String);
      for (const athlete of (group.athletes as Record<string, unknown>[]) ?? []) {
        const name = String((athlete.athlete as { displayName?: string } | undefined)?.displayName ?? "");
        if (!name) continue;
        const values = (athlete.stats as unknown[]) ?? [];
        let row = players.find((player) => player.name === name);
        if (!row) {
          row = { name, stats: {} };
          players.push(row);
        }
        keys.forEach((key, index) => {
          const value = num(values[index]);
          if (value != null) row!.stats[key] = value;
        });
      }
    }
  }
  return {
    eventId,
    league,
    completed: Boolean(status.completed) || String(status.state ?? "") === "post",
    statusState: String(status.state ?? "pre"),
    statusDetail: String(status.shortDetail ?? status.detail ?? ""),
    homeAbbr: homeTeam?.abbreviation ?? "",
    awayAbbr: awayTeam?.abbreviation ?? "",
    homeName: homeTeam?.displayName ?? "",
    awayName: awayTeam?.displayName ?? "",
    homeScore: num(homeC?.score),
    awayScore: num(awayC?.score),
    players,
  };
}

export async function loadGradeBox(league: LeagueId, eventId: string): Promise<GradeBox> {
  const meta = LEAGUE_MAP[league];
  return cached(`espn:grade:${league}:${eventId}`, GRADE_TTL, async () => {
    const data = await fetchJson<Record<string, unknown>>(
      `https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/summary?event=${eventId}`,
    );
    return parseBox(league, eventId, data);
  });
}

function etDateStamp(daysAgo: number) {
  const date = new Date(Date.now() - daysAgo * 24 * 3600_000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  return parts.replace(/-/g, "");
}

async function boardsFor(league: LeagueId) {
  const stamps = [undefined, etDateStamp(0), etDateStamp(1), etDateStamp(2), etDateStamp(3)];
  const boards = await Promise.all(stamps.map((stamp) => getScoreboard(league, stamp).catch(() => null)));
  const games = boards.flatMap((board) => board?.games ?? []);
  const seen = new Set<string>();
  return games.filter((game) => {
    if (seen.has(game.id)) return false;
    seen.add(game.id);
    return true;
  });
}

async function resolveEventId(leg: PickLeg): Promise<string | null> {
  if (leg.eventId) return leg.eventId;
  const games = await boardsFor(leg.league);
  const byMatchup = findGameFromMatchup(games, leg.matchup);
  if (byMatchup) return byMatchup.id;
  if (leg.homeAbbr && leg.awayAbbr) {
    const hit = games.find((game) => abbrEquals(game.home.abbr, leg.homeAbbr) && abbrEquals(game.away.abbr, leg.awayAbbr));
    if (hit) return hit.id;
  }
  if (leg.market === "prop" && leg.playerName) {
    for (const game of games.filter((item) => item.completed || item.statusState === "post" || item.statusState === "in")) {
      try {
        const box = await loadGradeBox(leg.league, game.id);
        if (findPlayer(box.players, leg.playerName)) return game.id;
      } catch {
        // Keep searching remaining games.
      }
    }
  }
  return null;
}

function teamSide(leg: PickLeg, box: GradeBox): "home" | "away" | null {
  const side = (leg.side ?? "").trim();
  if (abbrEquals(side, box.homeAbbr) || abbrEquals(side, box.homeName) || abbrEquals(leg.homeAbbr, side)) return "home";
  if (abbrEquals(side, box.awayAbbr) || abbrEquals(side, box.awayName) || abbrEquals(leg.awayAbbr, side)) return "away";
  const parsed = parseMatchup(leg.matchup);
  if (parsed?.home && abbrEquals(side, parsed.home)) return "home";
  if (parsed?.away && abbrEquals(side, parsed.away)) return "away";
  const token = leg.selection.split(/\s+/)[0];
  if (abbrEquals(token, box.homeAbbr) || abbrEquals(token, box.homeName)) return "home";
  if (abbrEquals(token, box.awayAbbr) || abbrEquals(token, box.awayName)) return "away";
  return null;
}

function pendingLeg(leg: PickLeg, actualValue?: string): PickLeg {
  return { ...leg, result: "pending", actualValue: actualValue ?? leg.actualValue };
}

export async function gradeLeg(leg: PickLeg): Promise<PickLeg> {
  if (!isGradableMarket(leg.market)) {
    return pendingLeg(leg, "Needs a manual grade");
  }
  try {
    const eventId = await resolveEventId(leg);
    if (!eventId) return pendingLeg(leg, "Game not matched yet");
    const box = await loadGradeBox(leg.league, eventId);
    const liveText = scoreText(box);
    if (!box.completed && box.statusState !== "post") {
      return pendingLeg({ ...leg, eventId }, liveText);
    }
    if (box.homeScore == null || box.awayScore == null) {
      return pendingLeg({ ...leg, eventId }, liveText);
    }

    if (leg.market === "moneyline") {
      const side = teamSide(leg, box);
      if (!side) return pendingLeg({ ...leg, eventId }, liveText);
      const teamScore = side === "home" ? box.homeScore : box.awayScore;
      const oppScore = side === "home" ? box.awayScore : box.homeScore;
      return { ...leg, eventId, result: gradeMoneyline(teamScore, oppScore), actualValue: liveText };
    }

    if (leg.market === "spread") {
      const side = teamSide(leg, box);
      const line = leg.line;
      if (!side || line == null) return pendingLeg({ ...leg, eventId }, liveText);
      const teamScore = side === "home" ? box.homeScore : box.awayScore;
      const oppScore = side === "home" ? box.awayScore : box.homeScore;
      return { ...leg, eventId, result: gradeSpread(teamScore, oppScore, line), actualValue: liveText };
    }

    if (leg.market === "total") {
      const line = leg.line;
      const side = (leg.side ?? inferTotalSide(leg.selection)).toLowerCase();
      if (line == null || (side !== "over" && side !== "under")) return pendingLeg({ ...leg, eventId }, liveText);
      return {
        ...leg,
        eventId,
        result: gradeTotal(box.homeScore, box.awayScore, line, side),
        actualValue: `${liveText} · Total ${box.homeScore + box.awayScore}`,
      };
    }

    const player = findPlayer(box.players, leg.playerName ?? leg.selection);
    const statKey = resolveStatKey(leg.statType, leg.title ?? leg.selection);
    const line = leg.line;
    const side = (leg.side ?? inferTotalSide(leg.selection)).toLowerCase();
    if (!player || !statKey || line == null || (side !== "over" && side !== "under")) {
      return pendingLeg({ ...leg, eventId }, "Stat could not be matched automatically");
    }
    const actual = playerStat(player, statKey);
    if (actual == null) {
      return pendingLeg({ ...leg, eventId }, "Stat could not be matched automatically");
    }
    return {
      ...leg,
      eventId,
      result: gradeProp(actual, line, side),
      actualValue: `Final: ${actual} ${statKey}`,
    };
  } catch {
    return pendingLeg(leg, "Live result unavailable");
  }
}

function inferTotalSide(selection: string) {
  if (/\bunder\b/i.test(selection)) return "under";
  if (/\bover\b/i.test(selection)) return "over";
  return "";
}

function legsFromPick(pick: UserPick): PickLeg[] {
  if (pick.legs?.length) return pick.legs;
  if (!isGradableMarket(pick.market)) return [];
  return [
    {
      id: pick.id,
      league: pick.league,
      eventId: pick.gameId,
      matchup: pick.matchup,
      market: pick.market,
      side: pick.market === "prop" ? inferTotalSide(pick.selection) : pick.selection.split(/\s+/)[0],
      line: pick.line,
      playerName: pick.playerName,
      statType: pick.propStat,
      odds: pick.odds,
      selection: pick.selection,
      result: pick.result,
    },
  ];
}

export async function gradePick(pick: UserPick): Promise<UserPick> {
  if (pick.result !== "pending" || !canAutoGradePick(pick)) {
    return { ...pick, status: pick.status ?? pick.result };
  }
  const legs = await Promise.all(legsFromPick(pick).map((leg) => gradeLeg(leg)));
  if (!legs.length) return { ...pick, status: "pending" };
  const result = pick.market === "parlay" || legs.length > 1 ? rollupParlay(legs.map((leg) => leg.result ?? "pending")) : (legs[0].result ?? "pending");
  return {
    ...pick,
    legs,
    result,
    status: result,
    gradedAt: new Date().toISOString(),
  };
}

export async function gradePicks(picks: UserPick[]) {
  const graded: UserPick[] = [];
  for (const pick of picks) {
    graded.push(await gradePick(pick));
  }
  return graded;
}
