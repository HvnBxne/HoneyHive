import { getScoreboard } from "./espn";
import { getProps } from "./props";
import { etDateStamp } from "./upcoming-slate";
import {
  classifyCaptureWindow,
  marketFromGame,
  readProjectionSnapshot,
  saveProjectionSnapshot,
  snapshotDateForGame,
} from "./projection-snapshots";
import { captureShadowForSnapshot } from "./shadow-compare";
import { datesAround, gradeFinishedSnapshot } from "./audit-grade";
import { listProjectionSnapshots } from "./projection-snapshots";
import { AUDIT_EXTERNAL_TIMEOUT_MS, AUDIT_STAGE_BUDGET_MS } from "./audit-steps";
import type { Game, LeagueId, PropRow } from "./types";

export const CAPTURE_BATCH_SIZE = 4;
export const GRADE_BATCH_SIZE = 3;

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

function propsForGame(rows: PropRow[], game: Game) {
  const away = game.away.abbr.toUpperCase();
  const home = game.home.abbr.toUpperCase();
  return rows
    .filter((row) => {
      if (row.eventId && row.eventId === game.id) return true;
      const hint = `${row.teamHint ?? ""} ${row.matchup ?? ""}`.toUpperCase();
      return hint.includes(away) || hint.includes(home);
    })
    .slice(0, 12)
    .map((row) => ({
      playerName: row.playerName,
      playerId: row.espnPlayerId,
      marketKey: row.marketKey,
      line: row.over.line ?? row.under.line ?? null,
      overOdds: row.over.odds ?? null,
      underOdds: row.under.odds ?? null,
      book: row.over.book ?? row.under.book ?? null,
      projection: null,
      hitChance: null,
      lean: null,
    }));
}

export async function captureLeagueBatch(league: LeagueId, cursor = 0, started = Date.now()) {
  const games = captureWindowGames(await loadAuditGames(league));
  const slice = games.slice(cursor, cursor + CAPTURE_BATCH_SIZE);
  const props = await withTimeout(
    getProps(league, "all").then((payload) => payload.rows).catch(() => [] as PropRow[]),
    [] as PropRow[],
  );
  let captured = 0;
  let early = 0;
  let closing = 0;
  for (const game of slice) {
    if (Date.now() - started > AUDIT_STAGE_BUDGET_MS - 400) break;
    const window = classifyCaptureWindow(game.startUtc);
    if (window === "early_24h") early += 1;
    if (window === "closing") closing += 1;
    const date = snapshotDateForGame(game.startUtc);
    const existing = await readProjectionSnapshot(league, date, game.id).catch(() => null);
    if (!existing) {
      await saveProjectionSnapshot({
        league,
        date,
        gameId: game.id,
        startUtc: game.startUtc,
        window: window === "pageview" ? "early_24h" : window,
        model: "breakdowns",
        modelVersion: "audit-capture-v1",
        sources: ["ESPN"],
        market: marketFromGame(game),
        projection: marketProjection(game),
        props: propsForGame(props, game),
      }).catch(() => null);
    }
    const snapshot = existing ?? (await readProjectionSnapshot(league, date, game.id).catch(() => null));
    if (snapshot && Date.now() - started < AUDIT_STAGE_BUDGET_MS - 800) {
      await withTimeout(captureShadowForSnapshot(snapshot, game.home.abbr, game.away.abbr).then(() => true), false);
    }
    captured += 1;
  }
  const nextCursor = cursor + captured;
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
