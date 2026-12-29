import { cached, fetchJson, normalizeName, nowIso } from "./http";
import { getLeaguePlayerIndex, getLeagueRosterInjuries } from "./espn";
import { resolveHeadshot } from "./headshots";
import { formatBookName } from "./sportsbooks";
import { LEAGUE_MAP, LEAGUES } from "./leagues";
import { getBoardWithLines } from "./lines";
import { projectGame as projectInsightsGame, sharpContextForGame } from "./model/evaluate";
import { getTeamSeasonResults } from "./team-results";
import { reconcileScoreboard } from "./scoreboard";
import { compareProjections } from "./breakdown-adjust";
import { presentProjection } from "./present-projection";
import { totalSentence } from "./nfl-display";
import { compactDigest } from "./prop-quotes";
import { buildInsightsLeagueContext } from "./insights-context";
import type { PreferredBookId } from "./sportsbooks";
import { filterAvailablePropRows, getLeagueInjuries, teamInjuryFlags, type InjuryFlag } from "./model/injuries";
import { pairedOtherOdds } from "./prop-quotes";
import { findGameFromMatchup } from "./pick-legs";
import { getSplits, matchSplitToGame } from "./splits";
import {
  activeDataSources,
  classifyCaptureWindow,
  marketFromGame,
  queueProjectionSnapshot,
  saveProjectionSnapshot,
  shouldSavePregameSnapshot,
  snapshotDateForGame,
  splitsFromGame,
} from "./projection-snapshots";
import { BREAKDOWNS_MODEL_VERSION, applySymmetricHomeBump, capDefenseShifts, coachingHomeBump, propShift, splitPropLean, totalDriftCap } from "./breakdown-model";
import { marketAnchor } from "./model/sharp";
import { currentTuning } from "./tuning";
import { inferPositionFromMarket } from "./player-stats";
import { getProps } from "./props";
import { getModelRatingsSlate } from "./data-engine";
import {
  mergeStatyxInjuries,
  statyxConfigured,
  statyxDefenseNote,
  statyxDepthFor,
  statyxLeagueAllowed,
  statyxOpponentAllowed,
  statyxScoreShift,
  statyxStarter,
  statyxUsageFactor,
  type StatyxSlate,
} from "./statyx";
import type { GameBreakdown, BreakdownProp, CoachingSide, InjuryImpact } from "./breakdown-types";
import type { Game, LeagueId, PropRow } from "./types";

const STANDINGS_TTL = 30 * 60_000;
const STATS_TTL = 30 * 60_000;

type Standing = {
  teamId: string;
  abbr: string;
  name: string;
  conference: string;
  group: string;
  wins: number;
  losses: number;
  ties: number;
  games: number;
  seed: number | null;
  pointsFor: number | null;
  pointsAgainst: number | null;
  avgFor: number | null;
  avgAgainst: number | null;
  divisionWins: number | null;
  divisionLosses: number | null;
};

type TeamShape = {
  games: number;
  passRate: number | null;
  pace: number | null;
  fourthDowns: number | null;
  takeaways: number | null;
  giveaways: number | null;
  pointsFor: number | null;
  pointsAgainst: number | null;
  threeRate: number | null;
  era: number | null;
  sacksTaken: number | null;
};

type StatNode = {
  name?: string;
  abbreviation?: string;
  displayName?: string;
  children?: StatNode[];
  standings?: { entries?: { team?: { id?: string; abbreviation?: string; displayName?: string }; stats?: { name?: string; value?: number; displayValue?: string }[] }[] };
};

function num(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function statValue(stats: { name?: string; value?: number; displayValue?: string }[] | undefined, names: string[]) {
  for (const name of names) {
    const hit = stats?.find((stat) => stat.name === name);
    const value = num(hit?.value ?? hit?.displayValue);
    if (value != null) return value;
  }
  return null;
}

export function standingRecordFromStats(stats: { name?: string; value?: number; displayValue?: string }[] | undefined) {
  const overall = stats?.find((stat) => stat.name === "overall" || stat.name === "record");
  const parsed = String(overall?.displayValue ?? "").match(/(\d+)\s*-\s*(\d+)(?:\s*-\s*(\d+))?/);
  const wins = statValue(stats, ["wins"]) ?? (parsed ? Number(parsed[1]) : 0);
  const losses = statValue(stats, ["losses"]) ?? (parsed ? Number(parsed[2]) : 0);
  const ties = statValue(stats, ["ties"]) ?? (parsed?.[3] ? Number(parsed[3]) : 0);
  const games = statValue(stats, ["gamesPlayed"]) ?? wins + losses + ties;
  return { wins, losses, ties, games };
}

function walkStandings(node: StatNode, conference: string, group: string, out: Standing[]) {
  const nextConference = node.children?.length && !conference ? node.name || node.abbreviation || conference : conference;
  const nextGroup = node.standings?.entries?.length ? node.name || node.abbreviation || group : group;
  for (const entry of node.standings?.entries ?? []) {
    const team = entry.team ?? {};
    const record = standingRecordFromStats(entry.stats);
    const wins = record.wins;
    const losses = record.losses;
    const ties = record.ties;
    const games = record.games;
    const pointsFor = statValue(entry.stats, ["pointsFor", "points"]);
    const pointsAgainst = statValue(entry.stats, ["pointsAgainst"]);
    out.push({
      teamId: String(team.id ?? ""),
      abbr: team.abbreviation ?? "",
      name: team.displayName ?? "",
      conference: nextConference || conference,
      group: nextGroup || group || nextConference || conference,
      wins,
      losses,
      ties,
      games,
      seed: statValue(entry.stats, ["playoffSeed"]),
      pointsFor,
      pointsAgainst,
      avgFor: statValue(entry.stats, ["avgPointsFor"]) ?? (pointsFor != null && games ? pointsFor / games : null),
      avgAgainst: statValue(entry.stats, ["avgPointsAgainst"]) ?? (pointsAgainst != null && games ? pointsAgainst / games : null),
      divisionWins: statValue(entry.stats, ["divisionWins"]),
      divisionLosses: statValue(entry.stats, ["divisionLosses"]),
    });
  }
  for (const child of node.children ?? []) {
    const childConference = conference || node.name || node.abbreviation || "";
    const childGroup = child.children?.length ? child.name || "" : child.name || child.abbreviation || "";
    walkStandings(child, childConference, childGroup, out);
  }
}

async function loadStandings(league: LeagueId) {
  const meta = LEAGUE_MAP[league];
  return cached(`espn:standings:${league}`, STANDINGS_TTL, async () => {
    const data = await fetchJson<StatNode>(
      `https://site.api.espn.com/apis/v2/sports/${meta.espnSport}/${meta.espnLeague}/standings?level=3`,
      { timeoutMs: 3500 },
    );
    const rows: Standing[] = [];
    walkStandings(data, "", "", rows);
    return rows;
  });
}

type Byteam = {
  categories?: { name?: string; names?: string[] | null }[];
  teams?: { team?: { id?: string; abbreviation?: string }; categories?: { name?: string; values?: number[] }[] }[];
};

function categoryNames(payload: Byteam) {
  const names = new Map<string, string[]>();
  for (const category of payload.categories ?? []) {
    if (category.name && category.names?.length && !names.has(category.name)) names.set(category.name, category.names);
  }
  return names;
}

function readTeamStats(payload: Byteam, league: LeagueId) {
  const names = categoryNames(payload);
  const shapes = new Map<string, TeamShape>();
  for (const row of payload.teams ?? []) {
    const id = String(row.team?.id ?? "");
    const abbr = row.team?.abbreviation ?? "";
    const seen = new Map<string, number>();
    const values: Record<string, number> = {};
    for (const category of row.categories ?? []) {
      const key = category.name ?? "";
      const index = seen.get(key) ?? 0;
      seen.set(key, index + 1);
      const labels = names.get(key) ?? [];
      labels.forEach((label, i) => {
        const value = category.values?.[i];
        if (value == null || !Number.isFinite(value)) return;
        values[index === 0 ? label : `opp:${label}`] = value;
      });
    }
    const games = values.gamesPlayed ?? 0;
    const passAtt = values.passingAttempts ?? null;
    const rushAtt = values.rushingAttempts ?? null;
    const plays = passAtt != null && rushAtt != null ? passAtt + rushAtt : null;
    const shape: TeamShape = {
      games,
      passRate: plays && passAtt != null ? passAtt / plays : null,
      pace:
        league === "nba"
          ? (values["avgFieldGoalsAttempted"] ?? 0) + (values["avgFreeThrowsAttempted"] ?? 0) * 0.44 || null
          : plays && games
            ? plays / games
            : null,
      fourthDowns: values.fourthDownAttempts != null && games ? values.fourthDownAttempts / games : null,
      takeaways: values.totalTakeaways != null && games ? values.totalTakeaways / games : values.avgSteals ?? null,
      giveaways: values.totalGiveaways != null && games ? values.totalGiveaways / games : values.avgTurnovers ?? null,
      pointsFor: values.avgPoints ?? (values.runs != null && games ? values.runs / games : values.totalPointsPerGame ?? null),
      pointsAgainst: values["opp:avgPoints"] ?? values["opp:totalPointsPerGame"] ?? null,
      threeRate:
        values.avgThreePointFieldGoalsAttempted != null && values.avgFieldGoalsAttempted
          ? values.avgThreePointFieldGoalsAttempted / values.avgFieldGoalsAttempted
          : null,
      era: values.ERA ?? null,
      sacksTaken: values.sacks ?? null,
    };
    if (id) shapes.set(id, shape);
    if (abbr) shapes.set(abbr, shape);
  }
  return shapes;
}

async function loadTeamShapes(league: LeagueId) {
  const meta = LEAGUE_MAP[league];
  return cached(`espn:byteam:${league}`, STATS_TTL, async () => {
    const data = await fetchJson<Byteam>(
      `https://site.web.api.espn.com/apis/common/v3/sports/${meta.espnSport}/${meta.espnLeague}/statistics/byteam?region=us&lang=en&limit=400`,
      { timeoutMs: 4000 },
    );
    return readTeamStats(data, league);
  });
}

function average(values: Array<number | null | undefined>) {
  const nums = values.filter((value): value is number => value != null && Number.isFinite(value));
  if (!nums.length) return null;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function recordText(row: Standing | undefined, fallback?: string) {
  if (row) return row.ties ? `${row.wins}-${row.losses}-${row.ties}` : `${row.wins}-${row.losses}`;
  return fallback;
}

function findStanding(rows: Standing[], team: { id: string; abbr: string }) {
  const matches = rows.filter((row) => (row.teamId && row.teamId === team.id) || row.abbr === team.abbr);
  return matches.sort((a, b) => b.games - a.games || b.wins - a.wins)[0];
}

function sameGroup(a?: Standing, b?: Standing) {
  return Boolean(a?.group && b?.group && a.group === b.group);
}

function winScale(league: LeagueId) {
  if (league === "nba") return 7.5;
  if (league === "mlb") return 1.15;
  if (league === "ncaaf") return 7;
  return 6.2;
}

function marketScores(game: Game) {
  const total = game.odds?.total;
  const spreadHome = game.odds?.spreadHome?.line;
  if (total == null || spreadHome == null) return null;
  const home = (total - spreadHome) / 2;
  const away = total - home;
  return { away, home, total, spreadHome };
}

function scoringBase(league: LeagueId, standing: Standing | undefined, shape: TeamShape | undefined, opponent: Standing | undefined, oppShape: TeamShape | undefined) {
  const own = shape?.pointsFor ?? standing?.avgFor;
  const allowed = oppShape?.pointsAgainst ?? opponent?.avgAgainst;
  if (own == null && allowed == null) return null;
  if (own == null) return allowed;
  if (allowed == null) return own;
  return (own + allowed) / 2;
}

function dnaShift(league: LeagueId, offense: TeamShape | undefined, defense: TeamShape | undefined, oppOffense: TeamShape | undefined, oppDefense: TeamShape | undefined, avgs: { pace: number | null; passRate: number | null; pointsAgainst: number | null; takeaways: number | null; era: number | null }) {
  let own = 0;
  let total = 0;
  const notes: string[] = [];
  if (offense?.pace != null && avgs.pace) {
    const paceGap = (offense.pace - avgs.pace) / avgs.pace;
    total += clamp(paceGap * (league === "nba" ? 4 : 3), -2.2, 2.2);
    if (Math.abs(paceGap) >= 0.04) notes.push(paceGap > 0 ? "plays faster than a typical team" : "plays slower than a typical team");
  }
  if ((league === "nfl" || league === "ncaaf") && offense?.passRate != null && avgs.passRate) {
    const passGap = offense.passRate - avgs.passRate;
    own += clamp(passGap * 6, -1.4, 1.4);
    total += clamp(passGap * 4, -1.2, 1.2);
    if (Math.abs(passGap) >= 0.03) notes.push(passGap > 0 ? "leans toward the pass" : "leans toward the run");
  }
  if (league === "nba" && offense?.threeRate != null) {
    total += clamp((offense.threeRate - 0.4) * 8, -1.2, 1.2);
  }
  if (offense?.fourthDowns != null && offense.fourthDowns >= 1.6) {
    total += 0.4;
    notes.push("goes for it on fourth down more often");
  }
  if (defense?.takeaways != null && avgs.takeaways) {
    const takeGap = defense.takeaways - avgs.takeaways;
    if (Math.abs(takeGap) >= 0.15) notes.push(takeGap > 0 ? "creates extra takeaways" : "forces fewer takeaways than most");
  }
  if (league === "mlb" && defense?.era != null && avgs.era) {
    own += clamp((avgs.era - defense.era) * 0.35, -0.6, 0.6);
  }
  void oppDefense;
  void oppOffense;
  return { own: clamp(own, -2.5, 2.5), total: clamp(total, -3, 3), notes };
}

function describeSide(league: LeagueId, teamName: string, abbr: string, offense: TeamShape | undefined, defense: TeamShape | undefined, standing: Standing | undefined, avgs: { pace: number | null; passRate: number | null; pointsAgainst: number | null }): CoachingSide {
  const notes: string[] = [];
  let offenseText = `${teamName}'s staff profile is still filling in from this season's games.`;
  let defenseText = `${abbr}'s defensive staff profile is still filling in.`;
  if (league === "nfl" || league === "ncaaf") {
    if (offense?.passRate != null) {
      const lean = offense.passRate >= (avgs.passRate ?? 0.56) + 0.02 ? "pass-first" : offense.passRate <= (avgs.passRate ?? 0.56) - 0.02 ? "run-first" : "balanced";
      const pace = offense.pace != null && avgs.pace ? (offense.pace > avgs.pace * 1.03 ? "quicker pace" : offense.pace < avgs.pace * 0.97 ? "slower pace" : "average pace") : "a steady pace";
      offenseText = `${teamName}'s offensive staff has been ${lean}, with ${Math.round(offense.passRate * 100)}% of snaps going to the pass and a ${pace}.`;
      if (offense.fourthDowns != null) notes.push(`They have gone for it on fourth down about ${offense.fourthDowns.toFixed(1)} times a game.`);
    }
    const allowed = standing?.avgAgainst ?? defense?.pointsAgainst;
    if (allowed != null) {
      const stingy = avgs.pointsAgainst != null && allowed < avgs.pointsAgainst - 1.5;
      const loose = avgs.pointsAgainst != null && allowed > avgs.pointsAgainst + 1.5;
      defenseText = `${teamName}'s defense has allowed ${allowed.toFixed(1)} points a game${stingy ? ", a tighter mark than most teams" : loose ? ", more than a typical defense" : ""}.`;
      if (defense?.takeaways != null) notes.push(`The defense is creating about ${defense.takeaways.toFixed(1)} takeaways a game.`);
    }
  } else if (league === "nba") {
    if (offense?.pointsFor != null) {
      offenseText = `${teamName}'s offensive staff is scoring ${offense.pointsFor.toFixed(1)} points a game${offense.threeRate != null ? ` and taking ${Math.round(offense.threeRate * 100)}% of shots from three` : ""}.`;
    }
    const allowed = standing?.avgAgainst ?? defense?.pointsAgainst;
    if (allowed != null) defenseText = `${teamName}'s defense has allowed ${allowed.toFixed(1)} points a game.`;
    if (defense?.takeaways != null) notes.push(`They average ${defense.takeaways.toFixed(1)} steals a game.`);
  } else {
    if (offense?.pointsFor != null) offenseText = `${teamName}'s offense is scoring ${offense.pointsFor.toFixed(2)} runs a game.`;
    if (defense?.era != null) defenseText = `${teamName}'s pitching staff has a ${defense.era.toFixed(2)} ERA.`;
  }
  return {
    teamAbbr: abbr,
    teamName,
    staff: `${teamName} coaching staff`,
    offense: offenseText,
    defense: defenseText,
    notes,
  };
}

function stakesFor(league: LeagueId, divisional: boolean, away?: Standing, home?: Standing) {
  if (!away || !home) return { stakes: false, label: null as string | null, why: "" };
  const gamesLeftish = league === "nfl" || league === "ncaaf";
  const closeRecord = Math.abs(away.wins - home.wins) <= 2;
  const bothSeeded = away.seed != null && home.seed != null && away.seed > 0 && home.seed > 0;
  const seedBattle = bothSeeded && Math.abs((away.seed ?? 0) - (home.seed ?? 0)) <= 3;
  const hunt = (away.seed != null && away.seed <= 10) || (home.seed != null && home.seed <= 10) || away.wins >= away.losses || home.wins >= home.losses;
  if (divisional && closeRecord) {
    return { stakes: true, label: "Division race", why: "These teams are close in the same division, so this game can swing the division race." };
  }
  if (seedBattle && hunt) {
    return { stakes: true, label: "Seeding battle", why: "Both clubs are in the playoff picture, and the result can change who hosts or who stays in." };
  }
  if (divisional && gamesLeftish) {
    return { stakes: true, label: "Divisional stakes", why: "A division game still matters for tiebreakers and the path into the postseason." };
  }
  if (bothSeeded && hunt && closeRecord) {
    return { stakes: true, label: "Standings stakes", why: "The standings are tight enough that this result can move both teams." };
  }
  return { stakes: false, label: null, why: "" };
}

function narrativeFor(game: Game, away: Standing | undefined, home: Standing | undefined, divisional: boolean, stakesWhy: string, awayShape: TeamShape | undefined, homeShape: TeamShape | undefined) {
  const awayRec = recordText(away, game.away.record) ?? "an incomplete record";
  const homeRec = recordText(home, game.home.record) ?? "an incomplete record";
  const group = divisional ? ` This is a ${game.league === "ncaaf" ? "conference" : "division"} game.` : "";
  const style =
    awayShape?.passRate != null && homeShape?.passRate != null
      ? ` ${game.away.shortName} has thrown on ${Math.round(awayShape.passRate * 100)}% of snaps, while ${game.home.shortName} has thrown on ${Math.round(homeShape.passRate * 100)}%.`
      : "";
  const why = stakesWhy || "Even without a tight standings race, the styles still decide how the afternoon can unfold.";
  return `${game.away.name} (${awayRec}) visit ${game.home.name} (${homeRec}).${group} ${why}${style}`;
}

function projectGame(game: Game, awayStanding: Standing | undefined, homeStanding: Standing | undefined, awayShape: TeamShape | undefined, homeShape: TeamShape | undefined, avgs: { pace: number | null; passRate: number | null; pointsAgainst: number | null; takeaways: number | null; era: number | null }) {
  const market = marketScores(game);
  const seasonAway = scoringBase(game.league, awayStanding, awayShape, homeStanding, homeShape);
  const seasonHome = scoringBase(game.league, homeStanding, homeShape, awayStanding, awayShape);
  let away = market?.away ?? seasonAway;
  let home = market?.home ?? seasonHome;
  const hasSeason = seasonAway != null && seasonHome != null;
  let totalAway = away;
  let totalHome = home;
  if (market && hasSeason) {
    away = market.away * 0.62 + seasonAway * 0.38;
    home = market.home * 0.62 + seasonHome * 0.38;
    totalAway = market.away * 0.7 + seasonAway * 0.3;
    totalHome = market.home * 0.7 + seasonHome * 0.3;
  }
  if (away == null || home == null || totalAway == null || totalHome == null) {
    return {
      awayScore: null,
      homeScore: null,
      spreadHome: null,
      total: null,
      winProbHome: null,
      winProbAway: null,
      explanation: "There is not enough live scoring context yet to post a coaching-adjusted projection.",
      fallback: "unavailable",
    };
  }
  const bumped = applySymmetricHomeBump(away, home, coachingHomeBump(game, Boolean(market)));
  away = bumped.away;
  home = bumped.home;
  const awayDna = dnaShift(game.league, awayShape, awayShape, homeShape, homeShape, avgs);
  const homeDna = dnaShift(game.league, homeShape, homeShape, awayShape, awayShape, avgs);
  away = Math.max(0, away + awayDna.own - homeDna.own * 0.35 + (awayDna.total + homeDna.total) / 4);
  home = Math.max(0, home + homeDna.own - awayDna.own * 0.35 + (awayDna.total + homeDna.total) / 4);
  const margin = home - away;
  let total = totalAway + totalHome;
  if (market?.total != null || (market?.away != null && market?.home != null)) {
    const marketTotal = market.total ?? market.away + market.home;
    const driftCap = totalDriftCap(game.league, currentTuning().model);
    total = marketTotal + Math.max(-driftCap, Math.min(driftCap, total - marketTotal));
  }
  home = (total + margin) / 2;
  away = (total - margin) / 2;
  const spreadHome = away - home;
  const winHome = 1 / (1 + Math.exp(-margin / winScale(game.league)));
  const awayNotes = awayDna.notes.slice(0, 2).join(" and ");
  const homeNotes = homeDna.notes.slice(0, 2).join(" and ");
  const coachBit = [awayNotes ? `${game.away.abbr} ${awayNotes}` : "", homeNotes ? `${game.home.abbr} ${homeNotes}` : ""].filter(Boolean).join("; ");
  const weightBit = market && hasSeason
    ? "Spreads stay 62% market and 38% season, totals stay closer to the market, then home-field and style adjustments are applied."
    : market
      ? "Seasonal scoring was unavailable, so the projection used the market scores plus home-field and style adjustments."
      : "Market scores were unavailable, so the projection used seasonal scoring plus home-field and style adjustments.";
  return {
    awayScore: round1(away),
    homeScore: round1(home),
    spreadHome: round1(spreadHome),
    total: round1(total),
    winProbHome: Math.round(winHome * 1000) / 10,
    winProbAway: Math.round((1 - winHome) * 1000) / 10,
    explanation: `${weightBit}${coachBit ? ` ${coachBit}.` : " The staff tendencies were close to average, so the projection stays near the recent scoring level."}`,
    marketWeight: market && hasSeason ? 0.62 : market ? 1 : hasSeason ? 0 : 0,
    seasonalWeight: market && hasSeason ? 0.38 : market ? 0 : hasSeason ? 1 : 0,
    fallback: market && hasSeason ? null : market ? "seasonal_unavailable" : hasSeason ? "market_unavailable" : "unavailable",
  };
}

function hitChance(projection: number, line: number, side: "over" | "under") {
  const gap = side === "over" ? projection - line : line - projection;
  const scale = Math.max(Math.abs(line) * 0.18, 1.5);
  const chance = 50 + (gap / scale) * 18;
  return Math.round(clamp(chance, 34, 68) * 10) / 10;
}

function anchoredHitChance(heuristic: number, sideOdds: number | null, otherOdds: number | null) {
  return marketAnchor(heuristic, sideOdds, otherOdds, 0.05).probability;
}

function anytimeProp(row: PropRow) {
  return row.marketKey === "touchdowns" || /anytime/i.test(row.market);
}

function impliedProb(odds: number) {
  return odds > 0 ? 100 / (odds + 100) : Math.abs(odds) / (Math.abs(odds) + 100);
}

function selectPropRows(rows: PropRow[]) {
  const buckets = new Map<string, PropRow[]>();
  for (const row of rows) {
    const line = row.over.line ?? row.under.line;
    if (line == null && !anytimeProp(row)) continue;
    if (anytimeProp(row) && row.over.odds == null) continue;
    const list = buckets.get(row.marketKey) ?? [];
    list.push(row);
    buckets.set(row.marketKey, list);
  }
  const order = ["passing-yards", "rushing-yards", "receiving-yards", "receptions", "passing-tds", "points", "rebounds", "assists", "hits", "strikeouts"];
  const picked: PropRow[] = [];
  const seen = new Set<string>();
  const take = (row: PropRow) => {
    const key = `${row.playerName}:${row.marketKey}`;
    if (seen.has(key)) return;
    seen.add(key);
    picked.push(row);
  };
  const limits: Record<string, number> = { "passing-yards": 2, "rushing-yards": 1, "receiving-yards": 2, receptions: 1 };
  for (const market of order) {
    for (const row of (buckets.get(market) ?? []).slice(0, limits[market] ?? 1)) take(row);
  }
  const touchdowns = [...(buckets.get("touchdowns") ?? [])].sort((a, b) => Math.abs(a.over.odds ?? 9999) - Math.abs(b.over.odds ?? 9999));
  const yardage = picked.slice(0, 6);
  const mixed = [...yardage];
  for (const row of touchdowns.slice(0, 2)) {
    const key = `${row.playerName}:${row.marketKey}`;
    if (seen.has(key) && mixed.some((item) => item.playerName === row.playerName && item.marketKey === row.marketKey)) continue;
    mixed.push(row);
  }
  return mixed.slice(0, 8);
}

function buildProps(game: Game, rows: PropRow[], shapes: Map<string, TeamShape>, avgs: { pace: number | null; passRate: number | null; pointsAgainst: number | null }, players: Record<string, { id: string; position: string; team: string }>, statyx: StatyxSlate | undefined, injuries: InjuryFlag[]) {
  const matched = filterAvailablePropRows(
    rows.filter((row) => row.gameState !== "post" && findGameFromMatchup([game], row.matchup)),
    injuries,
  );
  const picked: BreakdownProp[] = [];
  for (const row of selectPropRows(matched)) {
    const anytime = anytimeProp(row);
    const postedLine = anytime ? (row.over.line ?? 0.5) : (row.over.line ?? row.under.line);
    if (postedLine == null) continue;
    const teamHint = row.teamHint;
    const teamShape = (teamHint && (shapes.get(teamHint) || shapes.get(teamHint.toUpperCase()))) || undefined;
    const homeShape = shapes.get(game.home.id) ?? shapes.get(game.home.abbr);
    const awayShape = shapes.get(game.away.id) ?? shapes.get(game.away.abbr);
    const opponent = teamHint && teamHint === game.home.abbr ? awayShape : teamHint && teamHint === game.away.abbr ? homeShape : homeShape;
    const blended = teamShape ?? {
      games: 0,
      passRate: average([homeShape?.passRate, awayShape?.passRate]),
      pace: average([homeShape?.pace, awayShape?.pace]),
      fourthDowns: null,
      takeaways: null,
      giveaways: null,
      pointsFor: average([homeShape?.pointsFor, awayShape?.pointsFor]),
      pointsAgainst: average([homeShape?.pointsAgainst, awayShape?.pointsAgainst]),
      threeRate: null,
      era: null,
      sacksTaken: null,
    };
    let shift = propShift(row, blended, opponent, avgs);
    if (statyx) {
      const opponentAbbr = teamHint === game.home.abbr ? game.away.abbr : teamHint === game.away.abbr ? game.home.abbr : "";
      const allowed = opponentAbbr ? statyxOpponentAllowed(statyx, opponentAbbr, row.position, row.marketKey) : null;
      const leagueAllowed = statyxLeagueAllowed(statyx, row.marketKey, row.position);
      if (allowed != null && leagueAllowed) shift += Math.max(-0.025, Math.min(0.025, ((allowed - leagueAllowed) / leagueAllowed) * 0.08));
      const usage = statyxUsageFactor(statyx, row.playerName, row.marketKey, injuries, teamHint, game.league);
      if (usage != null) shift += usage - 1;
      shift = clamp(shift, -0.06, 0.06);
    }
    const logo = teamHint === game.away.abbr ? game.away.logo : teamHint === game.home.abbr ? game.home.logo : undefined;
    let projection: number | null;
    let lean: "over" | "under" | null;
    let chance: number | null;
    let line = postedLine;
    if (anytime) {
      const odds = row.over.odds;
      if (odds == null || !Number.isFinite(odds) || odds === 0) continue;
      const fair = clamp((impliedProb(odds) / 1.04) * (1 + shift), 0.08, 0.72);
      projection = Math.round(-Math.log(1 - fair) * 100) / 100;
      lean = "over";
      chance = Math.round(fair * 1000) / 10;
    } else {
      projection = round1(postedLine * (1 + shift));
      const chosen = splitPropLean(projection, row.over.line, row.under.line);
      lean = chosen.side;
      line = chosen.line ?? postedLine;
      const side = lean ?? "over";
      const heuristic = lean ? hitChance(projection, line, lean) : 50;
      chance = anchoredHitChance(
        heuristic,
        side === "over" ? row.over.odds : row.under.odds,
        pairedOtherOdds(row, side) ?? (row.over.line != null && row.under.line != null && row.over.line === row.under.line ? (side === "over" ? row.under.odds : row.over.odds) : null),
      );
    }
    const indexed = players[normalizeName(row.playerName)];
    const playerId = row.espnPlayerId || indexed?.id;
    picked.push({
      id: row.id,
      playerName: row.playerName,
      playerId,
      headshot: resolveHeadshot(game.league, { headshot: row.headshot, playerId }),
      teamAbbr: teamHint,
      teamLogo: logo,
      position: row.position || indexed?.position || inferPositionFromMarket(game.league, row.marketKey) || undefined,
      market: anytime ? "Anytime Touchdown" : row.market,
      marketKey: row.marketKey,
      line,
      projection,
      hitChance: chance,
      lean: anytime ? null : lean,
      overOdds: row.over.odds,
      underOdds: anytime ? null : row.under.odds,
      book: formatBookName(row.over.book || row.under.book) || row.over.book || row.under.book,
    });
  }
  return picked;
}

function withStanding(shape: TeamShape | undefined, standing: Standing | undefined): TeamShape | undefined {
  if (!shape && !standing) return undefined;
  return {
    games: shape?.games || standing?.games || 0,
    passRate: shape?.passRate ?? null,
    pace: shape?.pace ?? null,
    fourthDowns: shape?.fourthDowns ?? null,
    takeaways: shape?.takeaways ?? null,
    giveaways: shape?.giveaways ?? null,
    pointsFor: shape?.pointsFor ?? standing?.avgFor ?? null,
    pointsAgainst: shape?.pointsAgainst ?? standing?.avgAgainst ?? null,
    threeRate: shape?.threeRate ?? null,
    era: shape?.era ?? null,
    sacksTaken: shape?.sacksTaken ?? null,
  };
}

function leagueAverages(standings: Standing[], shapes: Map<string, TeamShape>) {
  const unique = [...new Map([...shapes.entries()].filter(([key]) => /^\d+$/.test(key)).map(([, shape]) => [shape, shape])).values()];
  const pool = unique.length ? unique : [...shapes.values()];
  const fullest = standings.reduce<Standing[]>((rows, row) => {
    const key = row.teamId || row.abbr;
    const current = rows.find((item) => (item.teamId || item.abbr) === key);
    if (!current) return [...rows, row];
    if (row.games > current.games) return rows.map((item) => ((item.teamId || item.abbr) === key ? row : item));
    return rows;
  }, []);
  return {
    pace: average(pool.map((shape) => shape.pace)),
    passRate: average(pool.map((shape) => shape.passRate)),
    pointsAgainst: average(fullest.map((row) => row.avgAgainst)) ?? average(pool.map((shape) => shape.pointsAgainst)),
    takeaways: average(pool.map((shape) => shape.takeaways)),
    era: average(pool.map((shape) => shape.era)),
  };
}

type UsageIndex = {
  leaders: Map<string, Set<string>>;
  props: Set<string>;
};

function listedOut(status: string) {
  return /out|doubtful|injured reserve|questionable|suspension/i.test(status);
}

function roleOf(position?: string) {
  const pos = (position ?? "").toUpperCase();
  if (pos === "QB") return "qb";
  if (["WR", "TE", "RB", "FB", "HB"].includes(pos)) return "skill";
  if (["OT", "T", "LT", "RT", "G", "C", "OL", "OG"].includes(pos)) return "line";
  if (["CB", "S", "FS", "SS", "DB"].includes(pos)) return "secondary";
  if (["DE", "EDGE", "DT", "NT", "DL"].includes(pos)) return "front";
  return "other";
}

async function loadUsage(league: LeagueId, props: PropRow[]): Promise<UsageIndex> {
  const leaders = await cached(`espn:leader-names:${league}`, STATS_TTL, async () => {
    const meta = LEAGUE_MAP[league];
    const data = await fetchJson<{
      leaders?: { categories?: { name?: string; leaders?: { athlete?: { displayName?: string }; team?: { abbreviation?: string } }[] }[] };
    }>(`https://site.api.espn.com/apis/site/v3/sports/${meta.espnSport}/${meta.espnLeague}/leaders`, { timeoutMs: 3500 });
    const map: Record<string, string[]> = {};
    for (const category of data.leaders?.categories ?? []) {
      const key = category.name ?? "";
      map[key] = (category.leaders ?? []).map((leader) => normalizeName(leader.athlete?.displayName ?? "")).filter(Boolean);
    }
    return map;
  }).catch(() => ({} as Record<string, string[]>));
  const leaderMap = new Map(Object.entries(leaders).map(([key, names]) => [key, new Set(names)]));
  const propNames = new Set(props.filter((row) => row.over.line != null || row.under.line != null).map((row) => normalizeName(row.playerName)));
  return { leaders: leaderMap, props: propNames };
}

function inLeaders(usage: UsageIndex, name: string, categories: string[]) {
  const key = normalizeName(name);
  return categories.some((category) => usage.leaders.get(category)?.has(key));
}

function skillUsage(usage: UsageIndex, flag: InjuryFlag) {
  const pos = (flag.position ?? "").toUpperCase();
  const cats = pos === "RB" || pos === "FB" || pos === "HB" ? ["rushingYards", "rushingTouchdowns"] : ["receivingYards", "receptions", "receivingTouchdowns"];
  return usage.props.has(normalizeName(flag.name)) || inLeaders(usage, flag.name, cats);
}

function absorbers(game: Game, flag: InjuryFlag, props: PropRow[], injuries: InjuryFlag[]) {
  const pos = (flag.position ?? "").toUpperCase();
  const markets = pos === "RB" || pos === "FB" || pos === "HB" ? ["rushing-yards"] : pos === "TE" || pos === "WR" ? ["receiving-yards", "receptions"] : [];
  if (!markets.length) return [] as string[];
  const blocked = new Set(injuries.filter((item) => listedOut(item.status)).map((item) => normalizeName(item.name)));
  const names: string[] = [];
  for (const row of props) {
    if (!findGameFromMatchup([game], row.matchup)) continue;
    if (!markets.includes(row.marketKey)) continue;
    if (normalizeName(row.playerName) === normalizeName(flag.name) || blocked.has(normalizeName(row.playerName))) continue;
    if (row.teamHint && flag.teamAbbr && row.teamHint !== flag.teamAbbr) continue;
    if (!row.teamHint) continue;
    if (!names.includes(row.playerName)) names.push(row.playerName);
    if (names.length >= 2) break;
  }
  return names;
}

function usageQuery(flag: InjuryFlag) {
  const pos = (flag.position ?? "").toUpperCase();
  if (pos === "QB") return `${flag.name} passing yards this season`;
  if (pos === "RB" || pos === "FB" || pos === "HB") return `${flag.name} rushing yards and touches this season`;
  if (pos === "WR" || pos === "TE") return `${flag.name} targets and receptions this season`;
  if (["CB", "S", "FS", "SS", "DB"].includes(pos)) return `${flag.name} tackles and passes defended this season`;
  if (["DE", "EDGE", "DT", "NT", "DL"].includes(pos)) return `${flag.name} sacks this season`;
  if (["OT", "T", "LT", "RT", "G", "C", "OL", "OG"].includes(pos)) return `${flag.team ?? flag.teamAbbr ?? "team"} sacks allowed this season`;
  return `${flag.name} stats this season`;
}

function basketballGroup(position?: string) {
  const pos = (position ?? "").toUpperCase();
  if (pos === "PG" || pos === "SG" || pos === "G") return "guard";
  if (pos === "SF" || pos === "PF" || pos === "F") return "wing";
  if (pos === "C") return "center";
  return "other";
}

export function nbaAbsencePoints(flag: InjuryFlag, statyx?: Pick<StatyxSlate, "usage" | "depth" | "starters">) {
  const usage = statyx?.usage.find((row) => normalizeName(row.playerName) === normalizeName(flag.name));
  const share = usage?.snapPct == null ? null : usage.snapPct > 1 ? Math.min(1, usage.snapPct / 100) : usage.snapPct;
  const starter = Boolean(
    statyx &&
      (statyx.starters.has(normalizeName(flag.name)) ||
        statyx.depth.some((row) => normalizeName(row.playerName) === normalizeName(flag.name) && row.depth === 1)),
  );
  const group = basketballGroup(flag.position);
  const minutesShare = share ?? (starter ? 0.13 : 0.06);
  const positionBump = group === "center" ? 0.35 : group === "guard" ? 0.2 : 0.1;
  return Math.max(0.25, Math.min(4.2, minutesShare * 22 + positionBump));
}

function injuryContext(game: Game, injuries: InjuryFlag[], props: PropRow[], usage: UsageIndex, awayShape: TeamShape | undefined, homeShape: TeamShape | undefined, statyx?: StatyxSlate) {
  const notes: InjuryImpact[] = [];
  let awayDelta = 0;
  let homeDelta = 0;
  const sides = [
    { team: game.away, opp: game.home, shape: awayShape, sign: "away" as const },
    { team: game.home, opp: game.away, shape: homeShape, sign: "home" as const },
  ];
  for (const side of sides) {
    const flags = teamInjuryFlags(injuries, side.team.abbr, side.team.name).filter((flag) => listedOut(flag.status));
    if (game.league === "nba") {
      const ranked = flags
        .map((flag) => ({ flag, group: basketballGroup(flag.position) }))
        .filter((item) => item.group !== "other")
        .slice(0, 6);
      for (const { flag, group } of ranked) {
        const status = flag.status;
        const uncertain = /questionable/i.test(status);
        const weight = uncertain ? 0.45 : 1;
        const impact = nbaAbsencePoints(flag, statyx) * weight;
        const share = statyx?.usage.find((row) => normalizeName(row.playerName) === normalizeName(flag.name))?.snapPct;
        const minutesBit = share != null ? ` His recent minutes share is about ${Math.round((share > 1 ? share : share * 100))}% of the team.` : "";
        const note = `${flag.name} (${flag.position || group}, ${status}) is a ${group} absence. The hit is based on his basketball role and minutes, not a football position group.${minutesBit}`;
        notes.push({
          teamAbbr: side.team.abbr,
          playerName: flag.name,
          position: flag.position ?? "",
          status,
          note,
          askQuery: `${flag.name} minutes usage and points this season`,
        });
        if (side.sign === "away") awayDelta -= impact;
        else homeDelta -= impact;
      }
      continue;
    }
    const ranked = flags
      .map((flag) => ({ flag, role: roleOf(flag.position) }))
      .filter((item) => item.role !== "other")
      .slice(0, 6);
    for (const { flag, role } of ranked) {
      const status = flag.status;
      const uncertain = /questionable/i.test(status);
      const weight = uncertain ? 0.45 : 1;
      let note = "";
      let own = 0;
      let opp = 0;
      if (role === "qb") {
        note = `${flag.name} is listed ${status} at quarterback. That is a direct hit to how this offense can run its usual plan.`;
        own = -2.4 * weight;
      } else if (role === "secondary") {
        const usageKnown = inLeaders(usage, flag.name, ["interceptions", "passesDefended"]);
        note = usageKnown
          ? `${flag.name} (${flag.position}, ${status}) shows up among league coverage leaders, so the secondary is thinner and ${side.opp.shortName}'s passing game and receivers get a cleaner matchup.`
          : `${flag.name} (${flag.position}, ${status}) is a secondary absence. The current feeds do not list him among league coverage leaders, so this is not treated as a confirmed shutdown-corner absence, but the opponent still has one fewer coverage option.`;
        opp = (usageKnown ? 0.9 : 0.35) * weight;
      } else if (role === "skill") {
        const used = skillUsage(usage, flag);
        const next = absorbers(game, flag, props, injuries);
        if (used) {
          note = `${flag.name} (${flag.position}, ${status}) has a posted prop line or a league-leader role, so this is meaningful usage. ${next.length ? `${next.join(" and ")} are the healthy teammates with posted lines who can absorb some of that volume.` : "The feed does not name a clear teammate with a posted line to absorb the volume."}`;
          own = -0.8 * weight;
        } else {
          note = `${flag.name} (${flag.position}, ${status}) has no posted prop line and is not on the current league leader lists, so the feeds do not confirm starter usage. This is treated as a depth or reserve absence, not a full offensive reshuffle.`;
          own = -0.15 * weight;
        }
      } else if (role === "line") {
        const tackle = ["OT", "T", "LT", "RT"].includes((flag.position ?? "").toUpperCase());
        const left = (flag.position ?? "").toUpperCase() === "LT";
        const sacks = side.shape?.sacksTaken;
        const sackBit = sacks != null ? ` This offense has already allowed ${sacks} sacks this season.` : " A team sack rate is not posted in the current team feed, so this note stays with the injury itself.";
        note = `${flag.name} is listed ${status} at ${left ? "left tackle" : tackle ? "tackle" : flag.position || "offensive line"}. That adds pass-protection stress: quicker throws, chip help, or extra bodies kept in to block.${sackBit}`;
        own = -(tackle ? 0.8 : 0.45) * weight;
      } else if (role === "front") {
        const rusher = inLeaders(usage, flag.name, ["sacks"]);
        note = rusher
          ? `${flag.name} (${flag.position}, ${status}) is among the league sack leaders, so ${side.opp.shortName}'s quarterback should see a cleaner pocket and less pressure.`
          : `${flag.name} (${flag.position}, ${status}) is a defensive-front absence. He is not on the current league sack-leader list, so the pressure drop is treated as modest rather than a lost top rusher.`;
        opp = (rusher ? 0.8 : 0.3) * weight;
      }
      if (!note) continue;
      const depth = statyx ? statyxDepthFor(statyx, flag.name) : null;
      const starter = statyx ? statyxStarter(statyx, flag.name) || depth?.depth === 1 : false;
      if (starter) {
        note = `${note} The depth chart lists ${flag.name} as a starter, so this absence hits the first unit.`;
      } else if (depth && depth.depth > 1) {
        note = `${note} The depth chart lists ${flag.name} at depth ${depth.depth}, so this is treated as a backup or depth absence.`;
        own *= 0.45;
        opp *= 0.45;
      }
      notes.push({
        teamAbbr: side.team.abbr,
        playerName: flag.name,
        position: flag.position ?? "",
        status,
        note,
        askQuery: usageQuery(flag),
      });
      if (side.sign === "away") {
        awayDelta += own;
        homeDelta += opp;
      } else {
        homeDelta += own;
        awayDelta += opp;
      }
    }
  }
  const summary = notes.length
    ? game.league === "nba"
      ? "NBA injuries are folded into the projection by role, minutes share, and position."
      : "Key injuries are folded into the coaching-adjusted projection by role: coverage, skill usage, pass protection, and pass rush."
    : "No key Out, Doubtful, Questionable, or Injured Reserve roles are listed for these teams on the current injury report.";
  return { notes: notes.slice(0, 8), awayDelta: clamp(awayDelta, -3.5, 2.5), homeDelta: clamp(homeDelta, -3.5, 2.5), summary };
}

async function breakdownLeague(league: LeagueId, eventId?: string, bookId: PreferredBookId = "all", persist: "queue" | "await" = "queue") {
  const [board, standings, shapes, props, injuries, players, statyx] = await Promise.all([
    getBoardWithLines(league).catch(() => null),
    loadStandings(league).catch(() => [] as Standing[]),
    loadTeamShapes(league).catch(() => new Map<string, TeamShape>()),
    getProps(league, "all").catch(() => ({ rows: [] as PropRow[], fetchedAt: nowIso() })),
    getLeagueInjuries(league).catch(() => [] as InjuryFlag[]),
    getLeaguePlayerIndex(league).catch(() => ({}) as Record<string, { id: string; position: string; team: string }>),
    getModelRatingsSlate(league),
  ]);
  const insights = await buildInsightsLeagueContext(league, bookId);
  const splitsPayload = await getSplits(league).catch(() => ({ games: [] }));
  const rosterInjuries = insights.mergedInjuries.length ? [] : await getLeagueRosterInjuries(league).catch(() => [] as InjuryFlag[]);
  const mergedInjuries = insights.mergedInjuries.length
    ? insights.mergedInjuries
    : mergeStatyxInjuries(mergeStatyxInjuries(injuries, rosterInjuries), statyx.injuries);
  const usage = await loadUsage(league, props.rows).catch(() => ({ leaders: new Map<string, Set<string>>(), props: new Set<string>() }));
  const avgs = leagueAverages(standings, shapes);
  const booked = insights.games.length ? insights.games : board?.games ?? [];
  const slate = booked.filter((game) => game.statusState !== "post" && !game.completed);
  const teamIds = [...new Set(slate.flatMap((game) => [game.away.id, game.home.id]).filter(Boolean))];
  const missing = teamIds.filter((teamId) => !insights.seasonResults.has(teamId));
  const extraRows = await Promise.all(missing.map(async (teamId) => [teamId, await getTeamSeasonResults(league, teamId).catch(() => [])] as const));
  const seasonResults = new Map([...insights.seasonResults.entries(), ...extraRows]);
  const leagueAvg = insights.leagueAvg;
  const dataCutoff = insights.dataCutoff;
  const games = eventId ? slate.filter((game) => game.id === eventId) : slate;
  const built = games.map((game) => {
    const awayStanding = findStanding(standings, game.away);
    const homeStanding = findStanding(standings, game.home);
    const awayShape = withStanding(shapes.get(game.away.id) ?? shapes.get(game.away.abbr), awayStanding);
    const homeShape = withStanding(shapes.get(game.home.id) ?? shapes.get(game.home.abbr), homeStanding);
    const divisional = sameGroup(awayStanding, homeStanding);
    const stakes = stakesFor(league, divisional, awayStanding, homeStanding);
    const projection = projectGame(game, awayStanding, homeStanding, awayShape, homeShape, avgs);
    const injuriesForGame = injuryContext(game, mergedInjuries, props.rows, usage, awayShape, homeShape, statyx);
    if (projection.awayScore != null && projection.homeScore != null) {
      const cap = currentTuning().model.teamDefenseCap;
      const shifts = capDefenseShifts(
        game.league,
        statyxScoreShift(statyx, game.away.abbr, game.home.abbr),
        statyxScoreShift(statyx, game.home.abbr, game.away.abbr),
        cap,
      );
      const awayShift = shifts.away;
      const homeShift = shifts.home;
      projection.awayScore = round1(Math.max(0, projection.awayScore + injuriesForGame.awayDelta + awayShift));
      projection.homeScore = round1(Math.max(0, projection.homeScore + injuriesForGame.homeDelta + homeShift));
      const total = round1(projection.awayScore + projection.homeScore);
      const margin = round1(projection.awayScore - projection.homeScore);
      const displayed = reconcileScoreboard(total, margin);
      projection.awayScore = displayed.away ?? projection.awayScore;
      projection.homeScore = displayed.home ?? projection.homeScore;
      projection.total = displayed.away != null && displayed.home != null ? round1(displayed.away + displayed.home) : total;
      projection.spreadHome = displayed.away != null && displayed.home != null ? round1(displayed.away - displayed.home) : margin;
      const homeMargin = (projection.homeScore ?? 0) - (projection.awayScore ?? 0);
      const winHome = 1 / (1 + Math.exp(-homeMargin / winScale(game.league)));
      projection.winProbHome = Math.round(winHome * 1000) / 10;
      projection.winProbAway = Math.round((1 - winHome) * 1000) / 10;
      const awayNote = statyxDefenseNote(statyx, game.away.abbr, game.home.abbr);
      const homeNote = statyxDefenseNote(statyx, game.home.abbr, game.away.abbr);
      const styleText = projection.explanation;
      projection.explanation = [
        totalSentence(marketScores(game)?.total ?? game.odds?.total ?? null, projection.total),
        styleText,
        injuriesForGame.notes.length ? injuriesForGame.summary : "",
        awayNote,
        homeNote,
      ]
        .filter(Boolean)
        .join(" ");
    }
    const awayResults = seasonResults.get(game.away.id) ?? [];
    const homeResults = seasonResults.get(game.home.id) ?? [];
    const insightsShown = presentProjection(projectInsightsGame(game, awayResults, homeResults, sharpContextForGame(game, awayResults, homeResults, leagueAvg, mergedInjuries)));
    const insights = insightsShown?.displayAway != null && insightsShown.displayHome != null ? { awayScore: insightsShown.displayAway, homeScore: insightsShown.displayHome } : null;
    const comparison = compareProjections(
      insights ? { away: insights.awayScore, home: insights.homeScore } : null,
      { away: projection.awayScore, home: projection.homeScore },
    );
    const market = marketScores(game);
    const tied = projection.homeScore != null && projection.awayScore != null && projection.homeScore === projection.awayScore;
    const favorite = projection.homeScore != null && projection.awayScore != null && !tied ? (projection.homeScore > projection.awayScore ? game.home.shortName : game.away.shortName) : null;
    const bookLabel = bookId === "all" ? game.odds?.provider || game.odds?.lineLabel || "all books" : bookId;
    return {
      id: game.id,
      league,
      startUtc: game.startUtc,
      statusState: game.statusState,
      statusDetail: game.statusDetail,
      matchup: `${game.away.abbr} @ ${game.home.abbr}`,
      away: { abbr: game.away.abbr, name: game.away.shortName || game.away.name, logo: game.away.logo, record: recordText(awayStanding, game.away.record) },
      home: { abbr: game.home.abbr, name: game.home.shortName || game.home.name, logo: game.home.logo, record: recordText(homeStanding, game.home.record) },
      divisional,
      divisionLabel: divisional ? (league === "ncaaf" ? "Conference" : "Divisional") : null,
      stakes: stakes.stakes,
      stakesLabel: stakes.label,
      narrative: narrativeFor(game, awayStanding, homeStanding, divisional, stakes.why, awayShape, homeShape),
      howItCouldGo: tied
        ? "The coaching-adjusted scores are tied, so neither side projects as the more likely winner. A faster or more pass-heavy script would push the scoring up, while a slower, run-leaning script would keep it closer to the market."
        : favorite
          ? `${favorite} project as the more likely winner if the coaching tendencies hold. A faster or more pass-heavy script would push the scoring up, while a slower, run-leaning script would keep it closer to the market.`
          : "The projection is still waiting on enough live scoring context to say how this game is most likely to go.",
      market: {
        spreadHome: market?.spreadHome ?? game.odds?.spreadHome?.line ?? null,
        total: market?.total ?? game.odds?.total ?? null,
        label: game.odds?.lineLabel || game.odds?.provider || "Market line",
      },
      projection,
      insights,
      comparison,
      coaching: {
        away: describeSide(league, game.away.name || game.away.shortName, game.away.abbr, awayShape, awayShape, awayStanding, avgs),
        home: describeSide(league, game.home.name || game.home.shortName, game.home.abbr, homeShape, homeShape, homeStanding, avgs),
      },
      injuries: injuriesForGame.notes,
      injurySummary: injuriesForGame.summary,
      schemeQueries: [
        { label: `${game.away.abbr} sacks`, query: `${game.away.name} sacks this season` },
        { label: `${game.home.abbr} sacks`, query: `${game.home.name} sacks this season` },
        { label: `${game.away.abbr} pass defense`, query: `${game.away.name} passing yards allowed this season` },
        { label: `${game.home.abbr} pass defense`, query: `${game.home.name} passing yards allowed this season` },
      ],
      props: buildProps(game, props.rows, shapes, avgs, players, statyx, mergedInjuries),
      context: {
        modelName: "HoneyHive Game Breakdowns",
        modelVersion: BREAKDOWNS_MODEL_VERSION,
        eventId: game.id,
        book: bookLabel,
        dataCutoff,
        fingerprint: compactDigest([game.id, bookLabel, dataCutoff, projection.total, projection.awayScore, projection.homeScore, leagueAvg].join("|")),
      },
    } satisfies GameBreakdown;
  });
  await Promise.all(
    built.map(async (item, index) => {
      const game = games[index];
      if (!game || !shouldSavePregameSnapshot(game.statusState, game.completed, game.startUtc)) return;
      const split = matchSplitToGame(game, splitsPayload.games) ?? null;
      const payload = {
        league,
        date: snapshotDateForGame(game.startUtc),
        gameId: game.id,
        startUtc: game.startUtc,
        window: classifyCaptureWindow(game.startUtc),
        model: "breakdowns" as const,
        modelVersion: item.context.modelVersion,
        sources: activeDataSources({
          espn: true,
          statyx: statyxConfigured(),
          splitsSource: split?.source ?? null,
          propsSource: props.rows[0]?.provenance.source ?? "ScoresAndOdds",
        }),
        market: marketFromGame(game),
        splits: splitsFromGame(split),
        projection: {
          awayScore: item.projection.awayScore,
          homeScore: item.projection.homeScore,
          total: item.projection.total,
          spreadHome: item.projection.spreadHome,
        },
        props: item.props.map((prop) => ({
          playerName: prop.playerName,
          playerId: prop.playerId,
          marketKey: prop.marketKey,
          line: prop.line,
          overOdds: prop.overOdds,
          underOdds: prop.underOdds,
          book: prop.book,
          projection: prop.projection,
          hitChance: prop.hitChance,
          lean: prop.lean,
        })),
      };
      if (persist === "await") await saveProjectionSnapshot(payload).catch(() => null);
      else queueProjectionSnapshot(payload);
    }),
  );
  return built;
}

export async function getBreakdowns(input: { league?: LeagueId | "all"; eventId?: string; book?: PreferredBookId; persist?: "queue" | "await" }) {
  const leagues = !input.league || input.league === "all" ? LEAGUES.map((league) => league.id) : [input.league];
  const groups = await Promise.all(leagues.map((league) => breakdownLeague(league, input.eventId, input.book ?? "all", input.persist ?? "queue").catch(() => [] as GameBreakdown[])));
  const games = groups.flat().sort((a, b) => Number(b.stakes) - Number(a.stakes) || Number(b.divisional) - Number(a.divisional) || a.startUtc.localeCompare(b.startUtc));
  return { updatedAt: nowIso(), games };
}
