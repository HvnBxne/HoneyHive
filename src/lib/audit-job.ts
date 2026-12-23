import { getBreakdowns } from "./breakdowns";
import { buildGameOverview } from "./game-overview";
import { getScoreboard } from "./espn";
import { datesAround, gradeFinishedSnapshot, listGradedGames, readAuditSummary, saveAuditSummary, summarizeGradedProps, type GradedProp } from "./audit-grade";
import { classifyCaptureWindow, listProjectionSnapshots, readProjectionSnapshot, snapshotDateForGame } from "./projection-snapshots";
import { etDateStamp } from "./upcoming-slate";
import { readInhouseRatings, refreshInhouseRatings } from "./inhouse-ratings";
import { captureShadowForSnapshot, gradeShadowGame, listShadowCompares, summarizeShadowGrades, type ShadowGrade } from "./shadow-compare";
import { readAskBenchmark, runAskBenchmarkStep } from "./ask-benchmark";
import { applyAutoTunePass, loadAutoTuneView } from "./auto-tune";
import { AUDIT_LEAGUES, auditStepPlan, withBudget, type AuditStageName } from "./audit-steps";
import { listTuningHistory, loadTuning } from "./tuning";
import { cloudStoreEnabled, redisCommand } from "./account-store";
import type { LeagueId } from "./types";

const ACTIVE: LeagueId[] = AUDIT_LEAGUES;
const CURSOR_KEY = "hh:audit:cursor";

export type AuditJobResult = {
  captured: number;
  graded: number;
  skipped: number;
  leagues: LeagueId[];
  windows: { early: number; closing: number };
  full: boolean;
  stage?: AuditStageName;
  league?: LeagueId;
  note?: string;
  autoTune?: {
    changed: boolean;
    reason: string;
    changes: string[];
  };
};

let memoryCursor = 0;

async function boardsForLeague(league: LeagueId) {
  const stamps = [undefined, etDateStamp(0), etDateStamp(1), etDateStamp(-1), etDateStamp(-2), etDateStamp(-3)];
  const boards = await Promise.all(stamps.map((stamp) => getScoreboard(league, stamp).catch(() => null)));
  const games = boards.flatMap((board) => board?.games ?? []);
  const seen = new Set<string>();
  return games.filter((game) => {
    if (seen.has(game.id)) return false;
    seen.add(game.id);
    return true;
  });
}

async function rebuildSummary(leagues: LeagueId[]) {
  const props: Array<GradedProp & { league: string }> = [];
  for (const league of leagues) {
    for (const date of datesAround(new Date(), 14)) {
      const rows = await listGradedGames(league, date);
      for (const row of rows) props.push(...row.props.map((prop) => ({ ...prop, league })));
    }
  }
  const summary = summarizeGradedProps(props);
  const byLeague = new Map<string, Array<GradedProp & { league: string }>>();
  for (const prop of props) {
    const list = byLeague.get(prop.league) ?? [];
    list.push(prop);
    byLeague.set(prop.league, list);
  }
  summary.byLeague = [...byLeague.entries()].map(([league, leagueProps]) => {
    const part = summarizeGradedProps(leagueProps, league);
    return {
      key: league,
      hits: part.hits,
      total: part.graded,
      hitRate: part.hitRate,
      mae: part.mae,
      clv: part.clv,
      clvCount: part.clvCount,
    };
  });
  return saveAuditSummary(summary);
}

function emptyResult(full: boolean, stage?: AuditStageName, league?: LeagueId): AuditJobResult {
  return { captured: 0, graded: 0, skipped: 0, leagues: league ? [league] : ACTIVE, windows: { early: 0, closing: 0 }, full, stage, league };
}

async function captureLeague(league: LeagueId) {
  const games = await boardsForLeague(league);
  const captureIds = games
    .filter((game) => game.statusState === "pre" && !game.completed)
    .filter((game) => {
      const window = classifyCaptureWindow(game.startUtc);
      return window === "early_24h" || window === "closing";
    });
  let early = 0;
  let closing = 0;
  if (captureIds.length) {
    early = captureIds.filter((game) => classifyCaptureWindow(game.startUtc) === "early_24h").length;
    closing = captureIds.filter((game) => classifyCaptureWindow(game.startUtc) === "closing").length;
    await getBreakdowns({ league }).catch(() => null);
    await buildGameOverview(league).catch(() => null);
    for (const game of captureIds) {
      const date = snapshotDateForGame(game.startUtc);
      const snapshot = await readProjectionSnapshot(league, date, game.id).catch(() => null);
      if (snapshot) await captureShadowForSnapshot(snapshot, game.home.abbr, game.away.abbr).catch(() => null);
    }
  }
  return { captured: captureIds.length, early, closing, games };
}

async function gradeLeague(league: LeagueId, forceGrade = false) {
  const games = await boardsForLeague(league);
  let graded = 0;
  let skipped = 0;
  for (const game of games.filter((item) => item.completed || item.statusState === "post")) {
    const date = snapshotDateForGame(game.startUtc);
    const existing = await gradeFinishedSnapshot(league, date, game.id, forceGrade).catch(() => null);
    if (existing) graded += 1;
    else skipped += 1;
  }
  for (const date of datesAround(new Date(), 3)) {
    const snapshots = await listProjectionSnapshots(league, date);
    for (const snapshot of snapshots) {
      const already = games.find((game) => game.id === snapshot.gameId);
      if (already && (already.completed || already.statusState === "post")) continue;
      const row = await gradeFinishedSnapshot(league, date, snapshot.gameId, forceGrade).catch(() => null);
      if (row) graded += 1;
    }
  }
  return { graded, skipped };
}

async function collectShadowSummary() {
  const shadowGrades: ShadowGrade[] = [];
  for (const league of ACTIVE) {
    for (const date of datesAround(new Date(), 14)) {
      const grades = await listGradedGames(league, date);
      for (const grade of grades) {
        if (grade.shadow) shadowGrades.push(grade.shadow as ShadowGrade);
      }
    }
  }
  return summarizeShadowGrades(shadowGrades);
}

export async function runPrivateAuditStage(options: {
  stage: AuditStageName;
  league?: LeagueId;
  index?: number;
  full?: boolean;
  forceGrade?: boolean;
  trigger?: "cron" | "owner";
}): Promise<AuditJobResult> {
  const full = Boolean(options.full);
  const league = options.league && ACTIVE.includes(options.league) ? options.league : undefined;
  await loadTuning().catch(() => null);

  if (options.stage === "ratings") {
    if (!league) return { ...emptyResult(full, "ratings"), note: "Pick a league for this ratings step." };
    const refreshed = await withBudget(
      refreshInhouseRatings(league).then(() => true),
      false,
    );
    const cached = refreshed ? true : Boolean(await readInhouseRatings(league));
    return {
      ...emptyResult(full, "ratings", league),
      note: refreshed
        ? `Refreshed ${league.toUpperCase()} ratings.`
        : cached
          ? `${league.toUpperCase()} ratings took too long, so the last saved ratings were kept.`
          : `${league.toUpperCase()} ratings took too long and will retry on the next run.`,
    };
  }

  if (options.stage === "capture") {
    if (!league) return { ...emptyResult(full, "capture"), note: "Pick a league for this snapshot step." };
    const result = await withBudget(captureLeague(league), { captured: 0, early: 0, closing: 0, games: [] });
    return {
      ...emptyResult(full, "capture", league),
      captured: result.captured,
      windows: { early: result.early, closing: result.closing },
      note: result.captured
        ? `Saved ${result.captured} upcoming ${league.toUpperCase()} games.`
        : `No new ${league.toUpperCase()} snapshots were saved in this step.`,
    };
  }

  if (options.stage === "grade") {
    if (!league) return { ...emptyResult(full, "grade"), note: "Pick a league for this grading step." };
    const result = await withBudget(gradeLeague(league, Boolean(options.forceGrade)), { graded: 0, skipped: 0 });
    return {
      ...emptyResult(full, "grade", league),
      graded: result.graded,
      skipped: result.skipped,
      note: `Graded ${result.graded} finished ${league.toUpperCase()} games.`,
    };
  }

  if (options.stage === "summary") {
    await withBudget(rebuildSummary(ACTIVE).then(() => true), false);
    return { ...emptyResult(full, "summary"), note: "Updated the private grade summary." };
  }

  if (options.stage === "ask") {
    const index = Number.isFinite(options.index) ? Number(options.index) : 0;
    await withBudget(runAskBenchmarkStep(index).then(() => true), false);
    return { ...emptyResult(true, "ask"), note: `Checked Ask question ${index + 1} of 4.` };
  }

  const summary = (await readAuditSummary()) ?? (await withBudget(rebuildSummary(ACTIVE), null));
  const shadow = await withBudget(collectShadowSummary(), {
    games: 0,
    liveScoreMae: null,
    inhouseScoreMae: null,
    statyxScoreMae: null,
    livePropMae: null,
    inhousePropMae: null,
    statyxPropMae: null,
  });
  const ask = await readAskBenchmark();
  const tuned = await applyAutoTunePass({
    trigger: options.trigger ?? "cron",
    full: true,
    captured: 0,
    graded: summary?.graded ?? 0,
    summary: summary ?? null,
    shadow,
    ask,
  }).catch(() => null);
  return {
    ...emptyResult(true, "tune"),
    autoTune: tuned ? { changed: tuned.decision.changed, reason: tuned.decision.reason, changes: tuned.decision.changes } : undefined,
    note: tuned?.decision.reason ?? "Auto-tune finished.",
  };
}

async function readCursor() {
  if (cloudStoreEnabled()) {
    try {
      const raw = await redisCommand<string | number>(["GET", CURSOR_KEY]);
      const value = typeof raw === "number" ? raw : Number(raw);
      if (Number.isFinite(value) && value >= 0) memoryCursor = value;
    } catch {
      // Keep memory cursor.
    }
  }
  return memoryCursor;
}

async function writeCursor(value: number) {
  memoryCursor = value;
  if (!cloudStoreEnabled()) return;
  try {
    await redisCommand(["SET", CURSOR_KEY, String(value)]);
  } catch {
    // Keep memory cursor.
  }
}

export async function runPrivateAuditJob(options?: {
  leagues?: LeagueId[];
  forceGrade?: boolean;
  full?: boolean;
  trigger?: "cron" | "owner";
  stage?: AuditStageName;
  league?: LeagueId;
  index?: number;
}): Promise<AuditJobResult> {
  const full = Boolean(options?.full);
  if (options?.stage) {
    return runPrivateAuditStage({
      stage: options.stage,
      league: options.league ?? options.leagues?.[0],
      index: options.index,
      full,
      forceGrade: options.forceGrade,
      trigger: options.trigger,
    });
  }
  const plan = auditStepPlan(full);
  const cursor = await readCursor();
  const step = plan[cursor % plan.length] ?? plan[0];
  const result = await runPrivateAuditStage({
    stage: step.stage,
    league: step.league,
    index: step.index,
    full,
    forceGrade: options?.forceGrade,
    trigger: options?.trigger,
  });
  await writeCursor((cursor + 1) % plan.length);
  return { ...result, note: result.note ?? step.label };
}

export async function loadPrivateAuditView(league: LeagueId, date: string) {
  const [snapshots, grades, summary, shadows] = await Promise.all([
    listProjectionSnapshots(league, date),
    listGradedGames(league, date),
    readAuditSummary(),
    listShadowCompares(league, date),
  ]);
  const shadowGrades: ShadowGrade[] = [];
  for (const grade of grades) {
    if (grade.shadow) shadowGrades.push(grade.shadow as ShadowGrade);
    else {
      const row = await gradeShadowGame(league, date, grade.gameId).catch(() => null);
      if (row) shadowGrades.push(row);
    }
  }
  const [askBenchmark, tuning, tuningHistory] = await Promise.all([
    readAskBenchmark(),
    loadTuning(),
    listTuningHistory(),
  ]);
  const autoTune = await loadAutoTuneView();
  return { snapshots, grades, summary, shadows, shadowSummary: summarizeShadowGrades(shadowGrades), askBenchmark, tuning, tuningHistory, autoTune };
}

export async function loadPrivateAuditHome() {
  const [askBenchmark, tuning, tuningHistory, autoTune, summary] = await Promise.all([
    readAskBenchmark(),
    loadTuning(),
    listTuningHistory(),
    loadAutoTuneView(),
    readAuditSummary(),
  ]);
  return { askBenchmark, tuning, tuningHistory, autoTune, summary };
}
