import { getBreakdowns } from "./breakdowns";
import { BREAKDOWNS_MODEL_VERSION } from "./breakdown-model";
import { getScoreboard } from "./espn";
import { etDateStamp } from "./upcoming-slate";
import {
  classifyCaptureWindow,
  marketFromGame,
  readProjectionSnapshot,
  saveProjectionSnapshot,
  snapshotDateForGame,
  type ProjectionSnapshot,
} from "./projection-snapshots";
import { captureShadowForSnapshot } from "./shadow-compare";
import { datesAround, gradeFinishedSnapshot } from "./audit-grade";
import { listProjectionSnapshots } from "./projection-snapshots";
import { AUDIT_EXTERNAL_TIMEOUT_MS, AUDIT_STAGE_BUDGET_MS } from "./audit-steps";
import type { Game, LeagueId } from "./types";
import type { GameBreakdown } from "./breakdown-types";

export const CAPTURE_BATCH_SIZE = 4;
export const GRADE_BATCH_SIZE = 3;
export const CAPTURE_STAGE_BUDGET_MS = 25_000;

function marketProjection(game: Game) {
  const total = game.odds?.total ?? null;
  const spreadHome = game.odds?.spreadHome?.line ?? null;
  if (total == null || spreadHome == null) {
    return { awayScore: null, homeScore: null, total, spreadHome };
  }
  const homeScore = Math.round(((total - spreadHome) / 2) * 10) / 10;
  const awayScore = Math.round((total - homeScore) * 10) / 10;
  return { awayScore, homeScore, total, spreadHome };
}

export function snapshotNeedsRealProjection(snapshot: ProjectionSnapshot | null, window: "early_24h" | "closing" | "pageview") {
  if (!snapshot) return true;
  const slice = snapshot.captures?.[window] ?? snapshot.captures?.pageview;
  const model = slice?.breakdowns;
  if (!model) return true;
  if (model.modelVersion === "audit-capture-v1" || model.modelVersion !== BREAKDOWNS_MODEL_VERSION) return true;
  if (model.projection.awayScore == null || model.projection.homeScore == null || model.projection.spreadHome == null) return true;
  if (model.props.length > 0 && model.props.every((prop) => prop.projection == null)) return true;
  const market = marketProjection({
    odds: {
      total: slice?.market.total ?? null,
      spreadHome: slice?.market.spreadHome == null ? undefined : { line: slice.market.spreadHome },
    },
  } as Game);
  if (
    market.awayScore != null &&
    model.projection.awayScore === market.awayScore &&
    model.projection.homeScore === market.homeScore &&
    model.projection.spreadHome === market.spreadHome
  ) {
    return true;
  }
  return false;
}

async function withTimeout<T>(work: Promise<T>, fallback: T, ms = AUDIT_EXTERNAL_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function loadAuditGames(league: LeagueId) {
  const stamps = [undefined, etDateStamp(0), etDateStamp(1), etDateStamp(-1), etDateStamp(-2), etDateStamp(-3)];
  const boards = await Promise.all(stamps.map((stamp) => withTimeout(getScoreboard(league, stamp).catch(() => null), null)));
  const games = boards.flatMap((board) => board?.games ?? []);
  const seen = new Set<string>();
  return games.filter((game) => {
    if (seen.has(game.id)) return false;
    seen.add(game.id);
    return true;
  });
}

function captureWindowGames(games: Game[]) {
  return games
    .filter((game) => game.statusState === "pre" && !game.completed)
    .filter((game) => {
      const window = classifyCaptureWindow(game.startUtc);
      return window === "early_24h" || window === "closing";
    });
}

function snapshotFromBreakdown(game: Game, item: GameBreakdown, window: "early_24h" | "closing") {
  return {
    league: game.league,
    date: snapshotDateForGame(game.startUtc),
    gameId: game.id,
    startUtc: game.startUtc,
    window,
    model: "breakdowns" as const,
    modelVersion: item.context?.modelVersion || BREAKDOWNS_MODEL_VERSION,
    sources: ["ESPN", "HoneyHive"],
    market: marketFromGame(game),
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
}

let breakdownCache: { league: LeagueId; at: number; games: GameBreakdown[] } | null = null;

async function leagueBreakdowns(league: LeagueId) {
  if (breakdownCache && breakdownCache.league === league && Date.now() - breakdownCache.at < 30_000 && breakdownCache.games.length) {
    return breakdownCache.games;
  }
  const built = await withTimeout(
    getBreakdowns({ league, persist: "await" }).catch(() => ({ games: [] as GameBreakdown[] })),
    { games: [] as GameBreakdown[] },
    CAPTURE_STAGE_BUDGET_MS - 1500,
  );
  if (built.games.length) breakdownCache = { league, at: Date.now(), games: built.games };
  return built.games;
}

export async function captureLeagueBatch(league: LeagueId, cursor = 0, started = Date.now()) {
  const games = captureWindowGames(await loadAuditGames(league));
  const slice = games.slice(cursor, cursor + CAPTURE_BATCH_SIZE);
  let captured = 0;
  let early = 0;
  let closing = 0;
  const pending: Game[] = [];
  for (const game of slice) {
    const window = classifyCaptureWindow(game.startUtc);
    if (window !== "early_24h" && window !== "closing") continue;
    const existing = await readProjectionSnapshot(league, snapshotDateForGame(game.startUtc), game.id).catch(() => null);
    if (window === "closing" || snapshotNeedsRealProjection(existing, window)) pending.push(game);
    else captured += 1;
  }
  const builtGames = pending.length ? await leagueBreakdowns(league) : [];
  for (const game of pending) {
    if (Date.now() - started > CAPTURE_STAGE_BUDGET_MS - 400) break;
    const window = classifyCaptureWindow(game.startUtc);
    if (window !== "early_24h" && window !== "closing") continue;
    if (window === "early_24h") early += 1;
    if (window === "closing") closing += 1;
    const item = builtGames.find((row) => row.id === game.id);
    if (!item || item.projection.awayScore == null || item.projection.homeScore == null || item.projection.spreadHome == null) continue;
    if (item.props.length > 0 && item.props.every((prop) => prop.projection == null)) continue;
    await saveProjectionSnapshot(snapshotFromBreakdown(game, item, window)).catch(() => null);
    const snapshot = await readProjectionSnapshot(league, snapshotDateForGame(game.startUtc), game.id).catch(() => null);
    if (snapshot && Date.now() - started < CAPTURE_STAGE_BUDGET_MS - 800) {
      await withTimeout(captureShadowForSnapshot(snapshot, game.home.abbr, game.away.abbr).then(() => true), false);
    }
    captured += 1;
  }
  const nextCursor = cursor + slice.length;
  return {
    captured,
    early,
    closing,
    done: nextCursor >= games.length,
    nextCursor,
    total: games.length,
  };
}

export async function gradeLeagueBatch(league: LeagueId, cursor = 0, forceGrade = false, started = Date.now()) {
  const games = await loadAuditGames(league);
  const finished = games.filter((game) => game.completed || game.statusState === "post");
  const extras: Array<{ date: string; gameId: string }> = [];
  for (const date of datesAround(new Date(), 3)) {
    const snapshots = await listProjectionSnapshots(league, date);
    for (const snapshot of snapshots) {
      if (finished.some((game) => game.id === snapshot.gameId)) continue;
      extras.push({ date, gameId: snapshot.gameId });
    }
  }
  const queue = [
    ...finished.map((game) => ({ date: snapshotDateForGame(game.startUtc), gameId: game.id })),
    ...extras,
  ];
  const slice = queue.slice(cursor, cursor + GRADE_BATCH_SIZE);
  let graded = 0;
  let skipped = 0;
  for (const item of slice) {
    if (Date.now() - started > AUDIT_STAGE_BUDGET_MS - 400) break;
    const row = await withTimeout(gradeFinishedSnapshot(league, item.date, item.gameId, forceGrade).catch(() => null), null, 2500);
    if (row) graded += 1;
    else skipped += 1;
  }
  const advanced = graded + skipped;
  const nextCursor = cursor + advanced;
  return { graded, skipped, done: nextCursor >= queue.length, nextCursor, total: queue.length };
}
