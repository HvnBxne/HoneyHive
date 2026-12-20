import { knownStatLabel } from "./pick-label";
import type { GameLogEntry, LeagueId } from "./types";

export type PlayerRole = "QB" | "RB" | "WR" | "DEF" | "PITCHER" | "BATTER" | "NBA" | "OTHER";

export type StatChoice = {
  stat: string;
  label: string;
  marketKey: string | null;
};

const QB = new Set(["QB"]);
const RB = new Set(["RB", "FB", "HB"]);
const WR = new Set(["WR", "TE"]);
const DEF = new Set(["DE", "DT", "DL", "NT", "LB", "ILB", "OLB", "MLB", "CB", "S", "FS", "SS", "DB", "EDGE"]);
const PITCHER = new Set(["P", "SP", "RP", "CP"]);
const BATTER = new Set(["C", "1B", "2B", "3B", "SS", "OF", "LF", "CF", "RF", "DH", "IF", "UT", "PH"]);

const ROLE_STATS: Record<PlayerRole, StatChoice[]> = {
  QB: [
    { stat: "passingYards", label: "passing yards", marketKey: "passing-yards" },
    { stat: "passingTouchdowns", label: "passing touchdowns", marketKey: "passing-tds" },
    { stat: "rushingYards", label: "rushing yards", marketKey: "rushing-yards" },
  ],
  RB: [
    { stat: "rushingYards", label: "rushing yards", marketKey: "rushing-yards" },
    { stat: "receivingYards", label: "receiving yards", marketKey: "receiving-yards" },
    { stat: "receptions", label: "receptions", marketKey: "receptions" },
    { stat: "anytimeTouchdowns", label: "touchdowns", marketKey: "touchdowns" },
  ],
  WR: [
    { stat: "receivingYards", label: "receiving yards", marketKey: "receiving-yards" },
    { stat: "receptions", label: "receptions", marketKey: "receptions" },
    { stat: "anytimeTouchdowns", label: "touchdowns", marketKey: "touchdowns" },
  ],
  DEF: [
    { stat: "totalTackles", label: "tackles", marketKey: null },
    { stat: "sacks", label: "sacks", marketKey: null },
    { stat: "interceptions", label: "interceptions", marketKey: null },
  ],
  PITCHER: [
    { stat: "strikeouts", label: "strikeouts", marketKey: "strikeouts" },
    { stat: "innings", label: "innings", marketKey: null },
    { stat: "earnedRuns", label: "earned runs", marketKey: null },
    { stat: "walks", label: "walks", marketKey: null },
  ],
  BATTER: [
    { stat: "hits", label: "hits", marketKey: "hits" },
    { stat: "homeRuns", label: "home runs", marketKey: "home-runs" },
    { stat: "RBIs", label: "RBIs", marketKey: "rbis" },
    { stat: "totalBases", label: "total bases", marketKey: null },
    { stat: "runs", label: "runs", marketKey: null },
  ],
  NBA: [
    { stat: "points", label: "points", marketKey: "points" },
    { stat: "totalRebounds", label: "rebounds", marketKey: "rebounds" },
    { stat: "assists", label: "assists", marketKey: "assists" },
    { stat: "threePointersMade", label: "3-pointers made", marketKey: null },
    { stat: "steals", label: "steals", marketKey: null },
    { stat: "blocks", label: "blocks", marketKey: null },
  ],
  OTHER: [],
};

const REQUESTS: { keys: string[]; stat: string; label: string; marketKey: string | null }[] = [
  { keys: ["passing touchdowns", "passing tds", "pass tds", "pass td"], stat: "passingTouchdowns", label: "passing touchdowns", marketKey: "passing-tds" },
  { keys: ["passing yards", "pass yards", "pass yds", "passing"], stat: "passingYards", label: "passing yards", marketKey: "passing-yards" },
  { keys: ["rushing yards", "rush yards", "rush yds", "rushing"], stat: "rushingYards", label: "rushing yards", marketKey: "rushing-yards" },
  { keys: ["receiving yards", "rec yards", "rec yds", "receiving"], stat: "receivingYards", label: "receiving yards", marketKey: "receiving-yards" },
  { keys: ["receptions", "catches"], stat: "receptions", label: "receptions", marketKey: "receptions" },
  { keys: ["touchdowns", "touchdown", "tds"], stat: "anytimeTouchdowns", label: "touchdowns", marketKey: "touchdowns" },
  { keys: ["tackles", "tackle"], stat: "totalTackles", label: "tackles", marketKey: null },
  { keys: ["sacks", "sack"], stat: "sacks", label: "sacks", marketKey: null },
  { keys: ["3-pointers", "three pointers", "threes", "3pm"], stat: "threePointersMade", label: "3-pointers made", marketKey: null },
  { keys: ["points", "scoring", "pts"], stat: "points", label: "points", marketKey: "points" },
  { keys: ["rebounds", "boards"], stat: "totalRebounds", label: "rebounds", marketKey: "rebounds" },
  { keys: ["assists"], stat: "assists", label: "assists", marketKey: "assists" },
  { keys: ["steals"], stat: "steals", label: "steals", marketKey: null },
  { keys: ["blocks"], stat: "blocks", label: "blocks", marketKey: null },
  { keys: ["home runs", "homers", "hrs"], stat: "homeRuns", label: "home runs", marketKey: "home-runs" },
  { keys: ["total bases"], stat: "totalBases", label: "total bases", marketKey: null },
  { keys: ["earned runs"], stat: "earnedRuns", label: "earned runs", marketKey: null },
  { keys: ["innings", "outs"], stat: "innings", label: "innings", marketKey: null },
  { keys: ["strikeouts", "ks"], stat: "strikeouts", label: "strikeouts", marketKey: "strikeouts" },
  { keys: ["walks"], stat: "walks", label: "walks", marketKey: null },
  { keys: ["rbis", "rbi"], stat: "RBIs", label: "RBIs", marketKey: "rbis" },
  { keys: ["hits"], stat: "hits", label: "hits", marketKey: "hits" },
  { keys: ["runs"], stat: "runs", label: "runs", marketKey: null },
  { keys: ["interceptions", "ints"], stat: "interceptions", label: "interceptions", marketKey: null },
];

const COLUMN_LABELS: Record<string, string> = {
  "RUSHING-YARDS": "Rush Yds",
  "RUSHING-ATTEMPTS": "Carries",
  "RUSHING-YARDSPERATTEMPT": "Yds/Att",
  "RUSHING-TOUCHDOWNS": "Rush TD",
  "RUSHING-LONG": "Long",
  "RECEIVING-YARDS": "Rec Yds",
  "RECEIVING-RECEPTIONS": "Rec",
  "RECEIVING-TARGETS": "Tgts",
  "RECEIVING-TOUCHDOWNS": "Rec TD",
  "RECEIVING-YARDSPERRECEPTION": "Yds/Rec",
  "RECEIVING-LONG": "Long",
  "PASSING-YARDS": "Pass Yds",
  "PASSING-ATTEMPTS": "Att",
  "PASSING-COMPLETIONS": "Cmp",
  "PASSING-TOUCHDOWNS": "Pass TD",
  "PASSING-INTERCEPTIONS": "INT",
  "PASSING-COMPLETIONPERCENTAGE": "Cmp%",
  "PASSING-YARDSPERATTEMPT": "Yds/Att",
  TOUCHDOWNS: "TDs",
  "TOTAL-TOUCHDOWNS": "TDs",
  TACKLES: "Tackles",
  "DEFENSIVE-TACKLES": "Tackles",
  SACKS: "Sacks",
  INTERCEPTIONS: "INT",
  POINTS: "Pts",
  REBOUNDS: "Reb",
  "TOTAL-REBOUNDS": "Reb",
  ASSISTS: "Ast",
  STEALS: "Stl",
  BLOCKS: "Blk",
  "THREE-POINTERS-MADE": "3PM",
  "THREE-POINT-FIELD-GOALS-MADE": "3PM",
  HITS: "Hits",
  "HOME-RUNS": "HR",
  RBI: "RBI",
  RBIS: "RBI",
  RUNS: "Runs",
  "TOTAL-BASES": "TB",
  STRIKEOUTS: "Ks",
  WALKS: "BB",
  "EARNED-RUNS": "ER",
  INNINGS: "IP",
  "INNINGS-PITCHED": "IP",
};

export function normalizePosition(position?: string | null) {
  return (position ?? "").trim().toUpperCase();
}

export function roleFromPosition(league: LeagueId, position?: string | null): PlayerRole | null {
  const pos = normalizePosition(position);
  if (!pos) return null;
  if (league === "nba") return "NBA";
  if (league === "mlb") {
    if (PITCHER.has(pos)) return "PITCHER";
    if (BATTER.has(pos)) return "BATTER";
    return null;
  }
  if (QB.has(pos)) return "QB";
  if (RB.has(pos)) return "RB";
  if (WR.has(pos)) return "WR";
  if (DEF.has(pos)) return "DEF";
  return null;
}

function avg(games: GameLogEntry[], key: string) {
  const values = games.slice(0, 5).map((game) => game.stats[key]).filter((value): value is number => typeof value === "number");
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function roleFromGameLog(league: LeagueId, games: GameLogEntry[]): PlayerRole {
  if (league === "nba") return "NBA";
  const sample = games[0]?.stats ?? {};
  if (league === "mlb") {
    if (sample.innings != null || sample.earnedRuns != null || sample.ERA != null || sample.battersFaced != null) return "PITCHER";
    if (sample.atBats != null || sample.hits != null) return "BATTER";
    return "OTHER";
  }
  if ((avg(games, "passingAttempts") ?? 0) >= 15) return "QB";
  if ((avg(games, "rushingAttempts") ?? 0) >= 8) return "RB";
  if ((avg(games, "receivingTargets") ?? 0) >= 3 || (avg(games, "receptions") ?? 0) >= 2) return "WR";
  if ((avg(games, "rushingAttempts") ?? 0) >= 4) return "RB";
  if (sample.totalTackles != null || sample.sacks != null) return "DEF";
  return "OTHER";
}

export function roleFromColumns(columns: string[]): PlayerRole | null {
  const text = columns.join(" ").toUpperCase();
  if (/RUSHING-/.test(text) && !/PASSING-/.test(text)) return "RB";
  if (/RECEIVING-/.test(text) && !/PASSING-/.test(text) && !/RUSHING-/.test(text)) return "WR";
  if (/PASSING-/.test(text)) return "QB";
  if (/TACKLE|SACK/.test(text) && !/PASSING-|RUSHING-|RECEIVING-/.test(text)) return "DEF";
  if (/EARNED-RUN|INNINGS/.test(text)) return "PITCHER";
  if (/HOME-RUN|TOTAL-BASE|\bRBI/.test(text)) return "BATTER";
  if (/REBOUND|ASSIST|THREE-POINT|\bPOINTS\b/.test(text)) return "NBA";
  return null;
}

export function resolveRole(league: LeagueId, position: string | null | undefined, games: GameLogEntry[], columns: string[] = []): PlayerRole {
  return roleFromPosition(league, position) ?? roleFromColumns(columns) ?? roleFromGameLog(league, games);
}

export function allowedStats(role: PlayerRole) {
  return ROLE_STATS[role] ?? [];
}

export function statAllowed(role: PlayerRole, stat: string) {
  if (role === "OTHER") return true;
  return allowedStats(role).some((item) => item.stat === stat);
}

export function requestedStat(question: string) {
  const text = question.toLowerCase();
  const ranked = [...REQUESTS].sort((a, b) => Math.max(...b.keys.map((key) => key.length)) - Math.max(...a.keys.map((key) => key.length)));
  for (const item of ranked) {
    if (item.keys.some((key) => text.includes(key))) return item;
  }
  return null;
}

function hasStat(games: GameLogEntry[], stat: string) {
  return games.some((game) => typeof game.stats[stat] === "number");
}

export function choosePlayerStat(
  league: LeagueId,
  role: PlayerRole,
  question: string,
  games: GameLogEntry[],
): StatChoice {
  const requested = requestedStat(question);
  const options = allowedStats(role);
  if (requested) {
    const mapped =
      requested.stat === "anytimeTouchdowns" && role === "QB"
        ? { stat: "passingTouchdowns", label: "passing touchdowns", marketKey: "passing-tds" }
        : requested;
    if (statAllowed(role, mapped.stat) && (hasStat(games, mapped.stat) || !games.length)) {
      return { stat: mapped.stat, label: mapped.label, marketKey: mapped.marketKey };
    }
  }
  const preferred = options.find((item) => hasStat(games, item.stat)) ?? options[0];
  if (preferred) return preferred;
  if (league === "nba") return ROLE_STATS.NBA[0];
  if (league === "mlb") return ROLE_STATS.BATTER[0];
  return { stat: "rushingYards", label: "rushing yards", marketKey: "rushing-yards" };
}

export function displayPosition(league: LeagueId, position?: string | null) {
  const pos = normalizePosition(position);
  if (!pos) return "";
  if (league === "nba") {
    if (pos === "G" || pos === "PG" || pos === "SG" || pos.includes("GUARD")) return "G";
    if (pos === "F" || pos === "SF" || pos === "PF" || pos.includes("FORWARD")) return "F";
    if (pos === "C" || pos.includes("CENTER")) return "C";
  }
  if (league === "mlb") {
    if (["P", "SP", "RP", "CP"].includes(pos) || pos.includes("PITCH")) return "P";
    return pos;
  }
  if (pos === "FB" || pos === "HB") return "RB";
  return pos;
}

export function inferPositionFromMarket(league: LeagueId, marketKey: string) {
  if (league === "nfl" || league === "ncaaf") {
    if (marketKey === "passing-yards" || marketKey === "passing-tds") return "QB";
    if (marketKey === "rushing-yards") return "RB";
    if (marketKey === "receiving-yards" || marketKey === "receptions") return "WR";
    return "";
  }
  if (league === "mlb") {
    if (marketKey === "strikeouts") return "P";
    if (marketKey === "hits" || marketKey === "home-runs" || marketKey === "rbis") return "Batter";
  }
  return "";
}

export function marketFitsPosition(league: LeagueId, marketKey: string, position?: string | null) {
  const pos = displayPosition(league, position);
  if (!pos) return true;
  if (league === "nfl" || league === "ncaaf") {
    if (marketKey === "passing-yards" || marketKey === "passing-tds") return pos === "QB";
    if (marketKey === "rushing-yards") return pos === "QB" || pos === "RB" || pos === "WR";
    if (marketKey === "receiving-yards" || marketKey === "receptions") return pos === "RB" || pos === "WR" || pos === "TE";
    if (marketKey === "touchdowns") return pos === "QB" || pos === "RB" || pos === "WR" || pos === "TE";
    return true;
  }
  if (league === "mlb") {
    if (marketKey === "strikeouts") return pos === "P";
    return pos !== "P";
  }
  return true;
}

export function positionMatchesFilter(league: LeagueId, position: string | undefined, filter: string) {
  if (!filter || filter === "All") return true;
  const pos = displayPosition(league, position);
  if (league === "mlb") {
    if (filter === "Pitchers") return pos === "P";
    if (filter === "Batters") return Boolean(pos) && pos !== "P";
  }
  return pos === filter;
}

export function shortStatLabel(key: string) {
  const known = knownStatLabel(key, "short");
  if (known) return known;
  const normalized = key.trim().toUpperCase().replace(/[_\s]+/g, "-");
  if (COLUMN_LABELS[normalized]) return COLUMN_LABELS[normalized];
  if (COLUMN_LABELS[normalized.replace(/-/g, "")]) return COLUMN_LABELS[normalized.replace(/-/g, "")];
  const camel = key.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toUpperCase();
  if (COLUMN_LABELS[camel]) return COLUMN_LABELS[camel];
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function withDerivedStats(games: GameLogEntry[]): GameLogEntry[] {
  return games.map((game) => {
    const stats = { ...game.stats };
    if (stats.totalBases == null && stats.hits != null) {
      const singles = (stats.hits ?? 0) - (stats.doubles ?? 0) - (stats.triples ?? 0) - (stats.homeRuns ?? 0);
      stats.totalBases = singles + 2 * (stats.doubles ?? 0) + 3 * (stats.triples ?? 0) + 4 * (stats.homeRuns ?? 0);
    }
    const threes = stats["threePointFieldGoalsMade-threePointFieldGoalsAttempted"];
    if (stats.threePointersMade == null && typeof threes === "number") stats.threePointersMade = threes;
    return { ...game, stats };
  });
}
