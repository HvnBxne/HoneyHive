import { cloudStoreEnabled, redisCommand } from "./account-store";
import { gradeProp, loadGradeBox, type GradeBox } from "./grade";
import { MARKET_STAT } from "./leagues";
import { americanToImplied, normalizeName } from "./http";
import {
  listProjectionSnapshots,
  preferredGradeCapture,
  readProjectionSnapshot,
  snapshotDateForGame,
  type CaptureSlice,
  type ProjectionSnapshot,
  type SnapshotModel,
  type SnapshotProp,
} from "./projection-snapshots";
import type { LeagueId, PickResult } from "./types";

export type GradedProp = {
  model: SnapshotModel;
  playerName: string;
  marketKey: string;
  statType: string;
  line: number | null;
  lean: "over" | "under" | null;
  hitChance: number | null;
  projection: number | null;
  actual: number | null;
  result: PickResult | "ungraded";
  absError: number | null;
  edge: number | null;
  edgeBucket: string;
  clv: number | null;
};

export type RateBucket = {
  key: string;
  hits: number;
  total: number;
  hitRate: number | null;
  mae: number | null;
  clv: number | null;
  clvCount: number;
};

export type CalibrationBucket = {
  key: string;
  predicted: number | null;
  actual: number | null;
  total: number;
};

export type GradeSummary = {
  graded: number;
  hits: number;
  hitRate: number | null;
  mae: number | null;
  clv: number | null;
  clvCount: number;
  byLeague: RateBucket[];
  byStatType: RateBucket[];
  byEdge: RateBucket[];
  bySide: RateBucket[];
  calibration: CalibrationBucket[];
};

export type GradedGame = {
  league: LeagueId;
  date: string;
  gameId: string;
  startUtc: string;
  gradedAt: string;
  homeScore: number | null;
  awayScore: number | null;
  windowUsed: string | null;
  props: GradedProp[];
  summary: GradeSummary;
  shadow?: {
    liveScoreMae: number | null;
    inhouseScoreMae: number | null;
    statyxScoreMae: number | null;
    livePropMae: number | null;
    inhousePropMae: number | null;
    statyxPropMae: number | null;
  } | null;
};

const gradeMemory = new Map<string, GradedGame>();
const summaryMemory = new Map<string, GradeSummary>();

export function auditGradeKey(league: string, date: string, gameId: string) {
  return `hh:audit:${league}:${date}:${gameId}`;
}

export function auditSummaryKey() {
  return "hh:audit:summary";
}

function rate(hits: number, total: number) {
  return total ? Math.round((hits / total) * 1000) / 10 : null;
}

function mean(values: number[]) {
  if (!values.length) return null;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100) / 100;
}

export function edgeBucket(edge: number | null) {
  if (edge == null || !Number.isFinite(edge)) return "unknown";
  if (edge < 0) return "below market";
  if (edge < 3) return "0-3 pts";
  if (edge < 6) return "3-6 pts";
  return "6+ pts";
}

export function calibrationBucket(hitChance: number | null) {
  if (hitChance == null || !Number.isFinite(hitChance)) return null;
  if (hitChance < 50) return "under 50%";
  if (hitChance < 55) return "50-55%";
  if (hitChance < 60) return "55-60%";
  if (hitChance < 65) return "60-65%";
  if (hitChance < 70) return "65-70%";
  return "70%+";
}

export function propLineClv(lean: "over" | "under" | null, earlyLine: number | null, closeLine: number | null) {
  if (!lean || earlyLine == null || closeLine == null) return null;
  return lean === "over" ? closeLine - earlyLine : earlyLine - closeLine;
}

export function marketEdge(hitChance: number | null, odds: number | null | undefined) {
  if (hitChance == null || !Number.isFinite(hitChance)) return null;
  if (odds == null || !Number.isFinite(odds) || odds === 0) return Math.round((hitChance - 50) * 10) / 10;
  return Math.round((hitChance - americanToImplied(odds) * 100) * 10) / 10;
}

function addRate(map: Map<string, { hits: number; total: number; errors: number[]; clvs: number[] }>, key: string, prop: GradedProp) {
  const row = map.get(key) ?? { hits: 0, total: 0, errors: [], clvs: [] };
  if (prop.result === "win" || prop.result === "loss") {
    row.total += 1;
    if (prop.result === "win") row.hits += 1;
  }
  if (prop.absError != null) row.errors.push(prop.absError);
  if (prop.clv != null) row.clvs.push(prop.clv);
  map.set(key, row);
}

function finishRates(map: Map<string, { hits: number; total: number; errors: number[]; clvs: number[] }>): RateBucket[] {
  return [...map.entries()]
    .map(([key, row]) => ({
      key,
      hits: row.hits,
      total: row.total,
      hitRate: rate(row.hits, row.total),
      mae: mean(row.errors),
      clv: mean(row.clvs),
      clvCount: row.clvs.length,
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

export function summarizeGradedProps(props: GradedProp[], league?: string): GradeSummary {
  const decided = props.filter((prop) => prop.result === "win" || prop.result === "loss");
  const hits = decided.filter((prop) => prop.result === "win").length;
  const byLeague = new Map<string, { hits: number; total: number; errors: number[]; clvs: number[] }>();
  const byStatType = new Map<string, { hits: number; total: number; errors: number[]; clvs: number[] }>();
  const byEdge = new Map<string, { hits: number; total: number; errors: number[]; clvs: number[] }>();
  const bySide = new Map<string, { hits: number; total: number; errors: number[]; clvs: number[] }>();
  const calibration = new Map<string, { predicted: number[]; hits: number; total: number }>();
  for (const prop of props) {
    addRate(byLeague, league ?? "all", prop);
    addRate(byStatType, prop.statType || prop.marketKey, prop);
    addRate(byEdge, prop.edgeBucket, prop);
    addRate(bySide, prop.lean ?? "none", prop);
    const bucket = calibrationBucket(prop.hitChance);
    if (bucket && (prop.result === "win" || prop.result === "loss")) {
      const row = calibration.get(bucket) ?? { predicted: [], hits: 0, total: 0 };
      row.predicted.push(prop.hitChance ?? 0);
      row.total += 1;
      if (prop.result === "win") row.hits += 1;
      calibration.set(bucket, row);
    }
  }
  const order = ["under 50%", "50-55%", "55-60%", "60-65%", "65-70%", "70%+"];
  return {
    graded: decided.length,
    hits,
    hitRate: rate(hits, decided.length),
    mae: mean(props.map((prop) => prop.absError).filter((value): value is number => value != null)),
    clv: mean(props.map((prop) => prop.clv).filter((value): value is number => value != null)),
    clvCount: props.filter((prop) => prop.clv != null).length,
    byLeague: finishRates(byLeague),
    byStatType: finishRates(byStatType),
    byEdge: finishRates(byEdge),
    bySide: finishRates(bySide),
    calibration: order
      .filter((key) => calibration.has(key))
      .map((key) => {
        const row = calibration.get(key)!;
        return { key, predicted: mean(row.predicted), actual: rate(row.hits, row.total), total: row.total };
      }),
  };
}

function findBoxPlayer(box: GradeBox, name: string) {
  const target = normalizeName(name);
  const exact = box.players.find((player) => normalizeName(player.name) === target);
  if (exact) return exact;
  const parts = target.split(" ");
  const last = parts[parts.length - 1];
  const first = parts[0];
  const candidates = box.players.filter((player) => {
    const n = normalizeName(player.name).split(" ");
    return n[n.length - 1] === last && (!first || n[0]?.[0] === first[0]);
  });
  return candidates.length === 1 ? candidates[0] : null;
}

function playerStatValue(player: { stats: Record<string, number> }, statKey: string) {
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

function propKey(prop: SnapshotProp) {
  return `${normalizeName(prop.playerName)}:${prop.marketKey}`;
}

function clvForProp(snapshot: ProjectionSnapshot, model: SnapshotModel, prop: SnapshotProp) {
  const early = snapshot.captures?.early_24h?.[model]?.props.find((row) => propKey(row) === propKey(prop));
  const close = snapshot.captures?.closing?.[model]?.props.find((row) => propKey(row) === propKey(prop));
  return propLineClv(prop.lean, early?.line ?? null, close?.line ?? null);
}

function gradeModelProps(snapshot: ProjectionSnapshot, capture: CaptureSlice, model: SnapshotModel, box: GradeBox): GradedProp[] {
  const slice = capture[model];
  if (!slice) return [];
  return slice.props.map((prop) => {
    const statType = MARKET_STAT[prop.marketKey] ?? prop.marketKey;
    const player = findBoxPlayer(box, prop.playerName);
    const actual = player ? playerStatValue(player, statType) : null;
    const lean = prop.lean;
    const odds = lean === "under" ? prop.underOdds : prop.overOdds;
    const edge = marketEdge(prop.hitChance, odds ?? null);
    let result: GradedProp["result"] = "ungraded";
    if (actual != null && prop.line != null && lean) result = gradeProp(actual, prop.line, lean);
    return {
      model,
      playerName: prop.playerName,
      marketKey: prop.marketKey,
      statType,
      line: prop.line,
      lean,
      hitChance: prop.hitChance,
      projection: prop.projection,
      actual,
      result,
      absError: actual != null && prop.projection != null ? Math.round(Math.abs(prop.projection - actual) * 100) / 100 : null,
      edge,
      edgeBucket: edgeBucket(edge),
      clv: clvForProp(snapshot, model, prop),
    };
  });
}

export function gradeSnapshotAgainstBox(snapshot: ProjectionSnapshot, box: GradeBox): GradedGame {
  const capture = preferredGradeCapture(snapshot);
  const props = capture
    ? [...gradeModelProps(snapshot, capture, "insights", box), ...gradeModelProps(snapshot, capture, "breakdowns", box)]
    : [];
  return {
    league: snapshot.league,
    date: snapshot.date,
    gameId: snapshot.gameId,
    startUtc: snapshot.startUtc,
    gradedAt: new Date().toISOString(),
    homeScore: box.homeScore,
    awayScore: box.awayScore,
    windowUsed: capture?.window ?? null,
    props,
    summary: summarizeGradedProps(props, snapshot.league),
  };
}

async function writeGrade(grade: GradedGame) {
  const key = auditGradeKey(grade.league, grade.date, grade.gameId);
  gradeMemory.set(key, grade);
  if (!cloudStoreEnabled()) return grade;
  try {
    await redisCommand(["SET", key, JSON.stringify(grade)]);
  } catch {
    // Keep the in-memory copy when Redis is unavailable.
  }
  return grade;
}

export async function readGradedGame(league: string, date: string, gameId: string) {
  const key = auditGradeKey(league, date, gameId);
  if (cloudStoreEnabled()) {
    try {
      const raw = await redisCommand<string | GradedGame>(["GET", key]);
      if (typeof raw === "string") return JSON.parse(raw) as GradedGame;
      if (raw && typeof raw === "object") return raw;
    } catch {
      // Fall through to memory.
    }
  }
  return gradeMemory.get(key) ?? null;
}

export async function listGradedGames(league: string, date: string) {
  const prefix = `hh:audit:${league}:${date}:`;
  const found = new Map<string, GradedGame>();
  for (const [key, value] of gradeMemory) {
    if (key.startsWith(prefix)) found.set(key, value);
  }
  if (cloudStoreEnabled()) {
    try {
      const keys = (await redisCommand<string[]>(["KEYS", `${prefix}*`])) ?? [];
      for (const key of keys) {
        const raw = await redisCommand<string | GradedGame>(["GET", key]);
        const parsed = typeof raw === "string" ? (JSON.parse(raw) as GradedGame) : raw;
        if (parsed && typeof parsed === "object") found.set(key, parsed);
      }
    } catch {
      // Memory remains the fallback.
    }
  }
  return [...found.values()].sort((a, b) => a.startUtc.localeCompare(b.startUtc) || a.gameId.localeCompare(b.gameId));
}

export async function saveAuditSummary(summary: GradeSummary) {
  summaryMemory.set(auditSummaryKey(), summary);
  if (!cloudStoreEnabled()) return summary;
  try {
    await redisCommand(["SET", auditSummaryKey(), JSON.stringify(summary)]);
  } catch {
    // Keep memory copy.
  }
  return summary;
}

export async function readAuditSummary() {
  if (cloudStoreEnabled()) {
    try {
      const raw = await redisCommand<string | GradeSummary>(["GET", auditSummaryKey()]);
      if (typeof raw === "string") return JSON.parse(raw) as GradeSummary;
      if (raw && typeof raw === "object") return raw;
    } catch {
      // Fall through.
    }
  }
  return summaryMemory.get(auditSummaryKey()) ?? null;
}

export async function gradeFinishedSnapshot(league: LeagueId, date: string, gameId: string, force = false) {
  const existing = await readGradedGame(league, date, gameId);
  if (existing && !force) return existing;
  const snapshot = await readProjectionSnapshot(league, date, gameId);
  if (!snapshot) return null;
  const box = await loadGradeBox(league, gameId);
  if (!box.completed && box.statusState !== "post") return existing;
  if (box.homeScore == null || box.awayScore == null) return existing;
  const graded = gradeSnapshotAgainstBox(snapshot, box);
  const { gradeShadowGame } = await import("./shadow-compare");
  graded.shadow = await gradeShadowGame(league, date, gameId).catch(() => null);
  return writeGrade(graded);
}

export async function gradeLeagueDate(league: LeagueId, date: string, force = false) {
  const snapshots = await listProjectionSnapshots(league, date);
  const graded: GradedGame[] = [];
  for (const snapshot of snapshots) {
    const row = await gradeFinishedSnapshot(league, date, snapshot.gameId, force).catch(() => null);
    if (row) graded.push(row);
  }
  return graded;
}

export function datesAround(now = new Date(), daysBack = 3) {
  const dates: string[] = [];
  for (let i = 0; i <= daysBack; i += 1) {
    dates.push(snapshotDateForGame(new Date(now.getTime() - i * 86_400_000).toISOString()));
  }
  return [...new Set(dates)];
}
