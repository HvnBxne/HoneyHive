import { getBreakdowns } from "./breakdowns";
import { buildGameOverview } from "./game-overview";
import { getScoreboard } from "./espn";
import { datesAround, gradeFinishedSnapshot, listGradedGames, readAuditSummary, saveAuditSummary, summarizeGradedProps, type GradedProp } from "./audit-grade";
import { classifyCaptureWindow, listProjectionSnapshots, readProjectionSnapshot, snapshotDateForGame } from "./projection-snapshots";
import { etDateStamp } from "./upcoming-slate";
import { refreshAllInhouseRatings } from "./inhouse-ratings";
import { captureShadowForSnapshot, gradeShadowGame, listShadowCompares, summarizeShadowGrades, type ShadowGrade } from "./shadow-compare";
import { readAskBenchmark, runAskBenchmark } from "./ask-benchmark";
import { applyAutoTunePass, loadAutoTuneView } from "./auto-tune";
import { listTuningHistory, loadTuning } from "./tuning";
import type { LeagueId } from "./types";

const ACTIVE: LeagueId[] = ["nfl", "nba", "ncaaf", "mlb"];

export type AuditJobResult = {
  captured: number;
  graded: number;
  skipped: number;
  leagues: LeagueId[];
  windows: { early: number; closing: number };
  full: boolean;
  autoTune?: {
    changed: boolean;
    reason: string;
    changes: string[];
  };
};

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

export async function runPrivateAuditJob(options?: {
  leagues?: LeagueId[];
  forceGrade?: boolean;
  full?: boolean;
  trigger?: "cron" | "owner";
}): Promise<AuditJobResult> {
  const leagues = options?.leagues?.length ? options.leagues : ACTIVE;
  const full = Boolean(options?.full);
  await loadTuning().catch(() => null);
  await refreshAllInhouseRatings(leagues);
  if (full) await runAskBenchmark().catch(() => null);
  let captured = 0;
  let graded = 0;
  let skipped = 0;
  let early = 0;
  let closing = 0;

  for (const league of leagues) {
    const games = await boardsForLeague(league);
    const captureIds = games
      .filter((game) => game.statusState === "pre" && !game.completed)
      .filter((game) => {
        const window = classifyCaptureWindow(game.startUtc);
        return window === "early_24h" || window === "closing";
      });
    if (captureIds.length) {
      early += captureIds.filter((game) => classifyCaptureWindow(game.startUtc) === "early_24h").length;
      closing += captureIds.filter((game) => classifyCaptureWindow(game.startUtc) === "closing").length;
      await getBreakdowns({ league }).catch(() => null);
      await buildGameOverview(league).catch(() => null);
      for (const game of captureIds) {
        const date = snapshotDateForGame(game.startUtc);
        const snapshot = await readProjectionSnapshot(league, date, game.id).catch(() => null);
        if (snapshot) await captureShadowForSnapshot(snapshot, game.home.abbr, game.away.abbr).catch(() => null);
      }
      captured += captureIds.length;
    }

    for (const game of games.filter((item) => item.completed || item.statusState === "post")) {
      const date = snapshotDateForGame(game.startUtc);
      const existing = await gradeFinishedSnapshot(league, date, game.id, Boolean(options?.forceGrade)).catch(() => null);
      if (existing) graded += 1;
      else skipped += 1;
    }

    for (const date of datesAround(new Date(), 3)) {
      const snapshots = await listProjectionSnapshots(league, date);
      for (const snapshot of snapshots) {
        const already = games.find((game) => game.id === snapshot.gameId);
        if (already && (already.completed || already.statusState === "post")) continue;
        const row = await gradeFinishedSnapshot(league, date, snapshot.gameId, Boolean(options?.forceGrade)).catch(() => null);
        if (row) graded += 1;
      }
    }
  }

  const summary = await rebuildSummary(ACTIVE).catch(() => readAuditSummary());
  let autoTune: AuditJobResult["autoTune"];
  if (full) {
    const shadowGrades: ShadowGrade[] = [];
    for (const league of ACTIVE) {
      for (const date of datesAround(new Date(), 14)) {
        const grades = await listGradedGames(league, date);
        for (const grade of grades) {
          if (grade.shadow) shadowGrades.push(grade.shadow as ShadowGrade);
        }
      }
    }
    const shadow = summarizeShadowGrades(shadowGrades);
    const ask = await readAskBenchmark();
    const tuned = await applyAutoTunePass({
      trigger: options?.trigger ?? "cron",
      full: true,
      captured,
      graded,
      summary: summary ?? null,
      shadow,
      ask,
    }).catch(() => null);
    if (tuned) autoTune = { changed: tuned.decision.changed, reason: tuned.decision.reason, changes: tuned.decision.changes };
  }
  return { captured, graded, skipped, leagues, windows: { early, closing }, full, autoTune };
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
