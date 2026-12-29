import { datesAround, listGradedGames, readAuditSummary, saveAuditSummary, summarizeGradedProps, type GradedProp } from "./audit-grade";
import { listProjectionSnapshots } from "./projection-snapshots";
import { readInhouseRatings, refreshInhouseRatings } from "./inhouse-ratings";
import { gradeShadowGame, listShadowCompares, summarizeShadowGrades, type ShadowGrade } from "./shadow-compare";
import { readAskBenchmark, runAskBenchmarkStep } from "./ask-benchmark";
import { applyAutoTunePass, loadAutoTuneView } from "./auto-tune";
import { CAPTURE_BATCH_SIZE, CAPTURE_STAGE_BUDGET_MS, GRADE_BATCH_SIZE, captureLeagueBatch, gradeLeagueBatch } from "./audit-capture";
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
  done?: boolean;
  nextCursor?: number;
  autoTune?: {
    changed: boolean;
    reason: string;
    changes: string[];
  };
};

let memoryCursor = 0;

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
  cursor?: number;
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
    const cursor = Number.isFinite(options.index) ? Number(options.index) : 0;
    const result = await withBudget(captureLeagueBatch(league, cursor), {
      captured: 0,
      early: 0,
      closing: 0,
      done: false,
      nextCursor: cursor + CAPTURE_BATCH_SIZE,
      total: 0,
    }, CAPTURE_STAGE_BUDGET_MS);
    return {
      ...emptyResult(full, "capture", league),
      captured: result.captured,
      windows: { early: result.early, closing: result.closing },
      done: result.done,
      nextCursor: result.nextCursor,
      note: result.captured
        ? `Saved ${result.captured} upcoming ${league.toUpperCase()} games (${Math.min(result.nextCursor, result.total)} of ${result.total || result.nextCursor}).`
        : result.done
          ? `No new ${league.toUpperCase()} snapshots were needed in this step.`
          : `${league.toUpperCase()} snapshots ran out of time and will continue on the next batch.`,
    };
  }

  if (options.stage === "grade") {
    if (!league) return { ...emptyResult(full, "grade"), note: "Pick a league for this grading step." };
    const cursor = Number.isFinite(options.index) ? Number(options.index) : 0;
    const result = await withBudget(gradeLeagueBatch(league, cursor, Boolean(options.forceGrade)), {
      graded: 0,
      skipped: 0,
      done: false,
      nextCursor: cursor + GRADE_BATCH_SIZE,
      total: 0,
    });
    return {
      ...emptyResult(full, "grade", league),
      graded: result.graded,
      skipped: result.skipped,
      done: result.done,
      nextCursor: result.nextCursor,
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
    return { ...emptyResult(true, "ask"), note: `Checked Ask question ${index + 1}.` };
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
  cursor?: number;
}): Promise<AuditJobResult> {
  const full = Boolean(options?.full);
  if (options?.stage) {
    return runPrivateAuditStage({
      stage: options.stage,
      league: options.league ?? options.leagues?.[0],
      index: options.cursor ?? options.index,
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

export async function runPrivateAuditDrain(options?: {
  full?: boolean;
  trigger?: "cron" | "owner";
  budgetMs?: number;
}): Promise<AuditJobResult> {
  const full = Boolean(options?.full);
  const started = Date.now();
  const budgetMs = options?.budgetMs ?? 110_000;
  const plan = auditStepPlan(full);
  let captured = 0;
  let graded = 0;
  let skipped = 0;
  let early = 0;
  let closing = 0;
  const notes: string[] = [];
  for (const step of plan) {
    if (Date.now() - started > budgetMs) {
      notes.push("Stopped before the Hobby time limit.");
      break;
    }
    if ((step.stage === "capture" || step.stage === "grade") && step.league) {
      let cursor = 0;
      for (let guard = 0; guard < 24; guard += 1) {
        if (Date.now() - started > budgetMs) break;
        const result = await runPrivateAuditStage({
          stage: step.stage,
          league: step.league,
          index: cursor,
          full,
          trigger: options?.trigger,
        });
        captured += result.captured;
        graded += result.graded;
        skipped += result.skipped;
        early += result.windows.early;
        closing += result.windows.closing;
        if (result.note) notes.push(result.note);
        if (result.done !== false) break;
        const next = result.nextCursor ?? cursor;
        if (next <= cursor) break;
        cursor = next;
      }
      continue;
    }
    const result = await runPrivateAuditStage({
      stage: step.stage,
      league: step.league,
      index: step.index,
      full,
      trigger: options?.trigger,
    });
    captured += result.captured;
    graded += result.graded;
    skipped += result.skipped;
    if (result.note) notes.push(result.note);
  }
  return {
    captured,
    graded,
    skipped,
    leagues: ACTIVE,
    windows: { early, closing },
    full,
    done: Date.now() - started <= budgetMs,
    note: notes.slice(-4).join(" ") || "Finished the private refresh steps.",
  };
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
