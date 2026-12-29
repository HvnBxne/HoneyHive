import { cloudStoreEnabled, redisCommand } from "./account-store";
import { getStatyxSlate, statyxOpponentAllowed, statyxScoreShift, statyxUsageFactor, type StatyxSlate } from "./statyx";
import { inhouseScoreShift } from "./inhouse-engine";
import { readInhouseRatings } from "./inhouse-ratings";
import { preferredGradeCapture, type ProjectionSnapshot } from "./projection-snapshots";
import { gradeProp, loadGradeBox } from "./grade";
import { MARKET_STAT } from "./leagues";
import { normalizeName } from "./http";
import type { LeagueId } from "./types";

export type ShadowFactorCompare = {
  playerOrTeam: string;
  kind: "depth" | "usage" | "matchup" | "defense";
  inhouse: number | null;
  statyx: number | null;
  delta: number | null;
};

export type ShadowPropCompare = {
  playerName: string;
  marketKey: string;
  line: number | null;
  lean: "over" | "under" | null;
  liveProjection: number | null;
  inhouseProjection: number | null;
  statyxProjection: number | null;
};

export type ShadowGameCompare = {
  league: LeagueId;
  date: string;
  gameId: string;
  comparedAt: string;
  statyxAvailable: boolean;
  factors: ShadowFactorCompare[];
  live: { awayScore: number | null; homeScore: number | null; total: number | null };
  inhouse: { awayScore: number | null; homeScore: number | null; total: number | null };
  statyx: { awayScore: number | null; homeScore: number | null; total: number | null };
  props: ShadowPropCompare[];
};

export type ShadowGrade = {
  liveScoreMae: number | null;
  inhouseScoreMae: number | null;
  statyxScoreMae: number | null;
  livePropMae: number | null;
  inhousePropMae: number | null;
  statyxPropMae: number | null;
  liveHits: number;
  inhouseHits: number;
  statyxHits: number;
  gradedProps: number;
};

const memory = new Map<string, ShadowGameCompare>();

export function shadowCompareKey(league: string, date: string, gameId: string) {
  return `hh:shadow:${league}:${date}:${gameId}`;
}

function delta(left: number | null, right: number | null) {
  if (left == null || right == null) return null;
  return Math.round((left - right) * 1000) / 1000;
}

function mean(values: Array<number | null>) {
  const nums = values.filter((value): value is number => value != null && Number.isFinite(value));
  if (!nums.length) return null;
  return Math.round((nums.reduce((sum, value) => sum + value, 0) / nums.length) * 100) / 100;
}

function adjustScore(live: number | null, liveShift: number, nextShift: number) {
  if (live == null) return null;
  return Math.round((live - liveShift + nextShift) * 10) / 10;
}

function adjustProp(live: number | null, liveFactor: number | null, nextFactor: number | null) {
  if (live == null) return null;
  const from = liveFactor && liveFactor > 0 ? liveFactor : 1;
  const to = nextFactor && nextFactor > 0 ? nextFactor : 1;
  return Math.round(live * (to / from) * 10) / 10;
}

export function compareShadowFactors(input: {
  inhouse: StatyxSlate;
  statyx: StatyxSlate | null;
  homeAbbr: string;
  awayAbbr: string;
  injuries?: StatyxSlate["injuries"];
}): ShadowFactorCompare[] {
  const injuries = input.injuries ?? [];
  const rows: ShadowFactorCompare[] = [];
  for (const team of [input.awayAbbr, input.homeAbbr]) {
    const inDefense = inhouseScoreShift(input.inhouse.defense, team);
    const sxDefense = input.statyx ? statyxScoreShift(input.statyx, team, team) : null;
    rows.push({ playerOrTeam: team, kind: "defense", inhouse: inDefense, statyx: sxDefense, delta: delta(inDefense, sxDefense) });
  }
  const names = [...new Set([...input.inhouse.usage, ...(input.statyx?.usage ?? [])].map((row) => row.playerName))].slice(0, 24);
  for (const name of names) {
    const inUsage = statyxUsageFactor(input.inhouse, name, "rushing-yards", injuries);
    const sxUsage = input.statyx ? statyxUsageFactor(input.statyx, name, "rushing-yards", injuries) : null;
    if (inUsage == null && sxUsage == null) continue;
    rows.push({ playerOrTeam: name, kind: "usage", inhouse: inUsage, statyx: sxUsage, delta: delta(inUsage, sxUsage) });
    const inDepth = input.inhouse.depth.find((row) => normalizeName(row.playerName) === normalizeName(name))?.depth ?? null;
    const sxDepth = input.statyx?.depth.find((row) => normalizeName(row.playerName) === normalizeName(name))?.depth ?? null;
    rows.push({ playerOrTeam: name, kind: "depth", inhouse: inDepth, statyx: sxDepth, delta: delta(inDepth, sxDepth) });
  }
  for (const team of [input.awayAbbr, input.homeAbbr]) {
    const inDvp = statyxOpponentAllowed(input.inhouse, team, "WR", "receiving-yards") ?? statyxOpponentAllowed(input.inhouse, team, "G", "points");
    const sxDvp = input.statyx ? statyxOpponentAllowed(input.statyx, team, "WR", "receiving-yards") ?? statyxOpponentAllowed(input.statyx, team, "G", "points") : null;
    rows.push({ playerOrTeam: team, kind: "matchup", inhouse: inDvp, statyx: sxDvp, delta: delta(inDvp, sxDvp) });
  }
  return rows;
}

export function buildShadowGameCompare(input: {
  snapshot: ProjectionSnapshot;
  inhouse: StatyxSlate;
  statyx: StatyxSlate | null;
  homeAbbr: string;
  awayAbbr: string;
}): ShadowGameCompare {
  const capture = preferredGradeCapture(input.snapshot);
  const liveProj = capture?.breakdowns?.projection ?? capture?.insights?.projection ?? input.snapshot.projection;
  const liveShiftHome = input.statyx ? statyxScoreShift(input.statyx, input.homeAbbr, input.awayAbbr) : 0;
  const liveShiftAway = input.statyx ? statyxScoreShift(input.statyx, input.awayAbbr, input.homeAbbr) : 0;
  const inShiftHome = inhouseScoreShift(input.inhouse.defense, input.awayAbbr);
  const inShiftAway = inhouseScoreShift(input.inhouse.defense, input.homeAbbr);
  const live = {
    awayScore: liveProj.awayScore,
    homeScore: liveProj.homeScore,
    total: liveProj.total,
  };
  const inhouse = {
    awayScore: adjustScore(live.awayScore, liveShiftAway, inShiftAway),
    homeScore: adjustScore(live.homeScore, liveShiftHome, inShiftHome),
    total: null as number | null,
  };
  inhouse.total = inhouse.awayScore != null && inhouse.homeScore != null ? Math.round((inhouse.awayScore + inhouse.homeScore) * 10) / 10 : live.total;
  const statyx = {
    awayScore: live.awayScore,
    homeScore: live.homeScore,
    total: live.total,
  };
  const liveProps = capture?.breakdowns?.props ?? capture?.insights?.props ?? input.snapshot.props;
  const props = liveProps.slice(0, 16).map((prop) => {
    const inUsage = statyxUsageFactor(input.inhouse, prop.playerName, prop.marketKey, [], null, input.snapshot.league);
    const sxUsage = input.statyx ? statyxUsageFactor(input.statyx, prop.playerName, prop.marketKey, [], null, input.snapshot.league) : 1;
    return {
      playerName: prop.playerName,
      marketKey: prop.marketKey,
      line: prop.line,
      lean: prop.lean,
      liveProjection: prop.projection,
      inhouseProjection: adjustProp(prop.projection, sxUsage, inUsage),
      statyxProjection: prop.projection,
    };
  });
  return {
    league: input.snapshot.league,
    date: input.snapshot.date,
    gameId: input.snapshot.gameId,
    comparedAt: new Date().toISOString(),
    statyxAvailable: Boolean(input.statyx && (input.statyx.usage.length || input.statyx.defense.length || input.statyx.dvp.length)),
    factors: compareShadowFactors({ inhouse: input.inhouse, statyx: input.statyx, homeAbbr: input.homeAbbr, awayAbbr: input.awayAbbr }),
    live,
    inhouse,
    statyx,
    props,
  };
}

export async function writeShadowCompare(row: ShadowGameCompare) {
  const key = shadowCompareKey(row.league, row.date, row.gameId);
  memory.set(key, row);
  if (!cloudStoreEnabled()) return row;
  try {
    await redisCommand(["SET", key, JSON.stringify(row)]);
  } catch {
    // Keep memory copy.
  }
  return row;
}

export async function readShadowCompare(league: string, date: string, gameId: string) {
  const key = shadowCompareKey(league, date, gameId);
  if (cloudStoreEnabled()) {
    try {
      const raw = await redisCommand<string | ShadowGameCompare>(["GET", key]);
      if (typeof raw === "string") return JSON.parse(raw) as ShadowGameCompare;
      if (raw && typeof raw === "object") return raw;
    } catch {
      // Fall through.
    }
  }
  return memory.get(key) ?? null;
}

export async function listShadowCompares(league: string, date: string) {
  const prefix = `hh:shadow:${league}:${date}:`;
  const found = new Map<string, ShadowGameCompare>();
  for (const [key, value] of memory) {
    if (key.startsWith(prefix)) found.set(key, value);
  }
  if (cloudStoreEnabled()) {
    try {
      const keys = (await redisCommand<string[]>(["KEYS", `${prefix}*`])) ?? [];
      for (const key of keys) {
        const raw = await redisCommand<string | ShadowGameCompare>(["GET", key]);
        const parsed = typeof raw === "string" ? (JSON.parse(raw) as ShadowGameCompare) : raw;
        if (parsed && typeof parsed === "object") found.set(key, parsed);
      }
    } catch {
      // Memory remains.
    }
  }
  return [...found.values()];
}

export async function captureShadowForSnapshot(snapshot: ProjectionSnapshot, homeAbbr: string, awayAbbr: string) {
  const inhouse = await readInhouseRatings(snapshot.league);
  if (!inhouse) return null;
  const statyx = await getStatyxSlate(snapshot.league).catch(() => null);
  const compare = buildShadowGameCompare({ snapshot, inhouse, statyx, homeAbbr, awayAbbr });
  await writeShadowCompare(compare);
  return compare;
}

export function gradeShadowCompare(compare: ShadowGameCompare, box: { homeScore: number | null; awayScore: number | null; players: { name: string; stats: Record<string, number> }[] }): ShadowGrade {
  const actualTotal = box.homeScore != null && box.awayScore != null ? box.homeScore + box.awayScore : null;
  const scoreMae = (proj: { total: number | null; homeScore: number | null; awayScore: number | null }) => {
    if (actualTotal == null || proj.total == null) return null;
    return Math.round(Math.abs(proj.total - actualTotal) * 100) / 100;
  };
  let liveHits = 0;
  let inhouseHits = 0;
  let statyxHits = 0;
  let gradedProps = 0;
  const liveErrors: number[] = [];
  const inhouseErrors: number[] = [];
  const statyxErrors: number[] = [];
  for (const prop of compare.props) {
    const player = box.players.find((row) => normalizeName(row.name) === normalizeName(prop.playerName));
    const statKey = MARKET_STAT[prop.marketKey] ?? prop.marketKey;
    const actual = player?.stats[statKey];
    if (actual == null) continue;
    if (prop.liveProjection != null) liveErrors.push(Math.abs(prop.liveProjection - actual));
    if (prop.inhouseProjection != null) inhouseErrors.push(Math.abs(prop.inhouseProjection - actual));
    if (prop.statyxProjection != null) statyxErrors.push(Math.abs(prop.statyxProjection - actual));
    if (prop.line == null || !prop.lean) continue;
    gradedProps += 1;
    if (prop.liveProjection != null && gradeProp(actual, prop.line, prop.liveProjection >= prop.line ? "over" : "under") === "win") liveHits += 1;
    if (prop.inhouseProjection != null && gradeProp(actual, prop.line, prop.inhouseProjection >= prop.line ? "over" : "under") === "win") inhouseHits += 1;
    if (prop.statyxProjection != null && gradeProp(actual, prop.line, prop.statyxProjection >= prop.line ? "over" : "under") === "win") statyxHits += 1;
  }
  return {
    liveScoreMae: scoreMae(compare.live),
    inhouseScoreMae: scoreMae(compare.inhouse),
    statyxScoreMae: scoreMae(compare.statyx),
    livePropMae: mean(liveErrors),
    inhousePropMae: mean(inhouseErrors),
    statyxPropMae: mean(statyxErrors),
    liveHits,
    inhouseHits,
    statyxHits,
    gradedProps,
  };
}

export async function gradeShadowGame(league: LeagueId, date: string, gameId: string) {
  const compare = await readShadowCompare(league, date, gameId);
  if (!compare) return null;
  const box = await loadGradeBox(league, gameId);
  if (!box.completed && box.statusState !== "post") return null;
  return gradeShadowCompare(compare, box);
}

export function summarizeShadowGrades(rows: ShadowGrade[]) {
  return {
    games: rows.length,
    liveScoreMae: mean(rows.map((row) => row.liveScoreMae)),
    inhouseScoreMae: mean(rows.map((row) => row.inhouseScoreMae)),
    statyxScoreMae: mean(rows.map((row) => row.statyxScoreMae)),
    livePropMae: mean(rows.map((row) => row.livePropMae)),
    inhousePropMae: mean(rows.map((row) => row.inhousePropMae)),
    statyxPropMae: mean(rows.map((row) => row.statyxPropMae)),
  };
}
