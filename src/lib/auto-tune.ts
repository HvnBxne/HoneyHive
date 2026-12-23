import { cloudStoreEnabled, redisCommand } from "./account-store";
import type { AskBenchmark } from "./ask-benchmark";
import type { GradeSummary } from "./audit-grade";
import { defaultTuning, loadTuning, sanitizeTuning, saveTuning, TUNING_BOUNDS, type TuningConfig } from "./tuning";

export const AUTO_TUNE_CUTOFF_LABEL = "Friday, December 25, 2026 at 11:59 PM ET";
export const MIN_GRADED_PROPS = 40;
export const MIN_GRADED_GAMES = 8;
export const MIN_CALIBRATION_BUCKET = 12;

const SETTINGS_KEY = "hh:autotune:settings";
const RUNS_KEY = "hh:autotune:runs";

export type AutoTuneSettings = {
  enabled: boolean;
  updatedAt: string;
};

export type ShadowTuneSummary = {
  games: number;
  inhouseScoreMae: number | null;
  statyxScoreMae: number | null;
  inhousePropMae: number | null;
  statyxPropMae: number | null;
};

export type AutoTuneDecision = {
  changed: boolean;
  next: TuningConfig;
  reason: string;
  changes: string[];
};

export type AutoTuneRun = {
  ranAt: string;
  trigger: "cron" | "owner";
  full: boolean;
  captured: number;
  graded: number;
  sampleProps: number;
  sampleGames: number;
  autoTuneEnabled: boolean;
  windowOpen: boolean;
  changed: boolean;
  reason: string;
  changes: string[];
  statyx: {
    available: boolean;
    inhouseScoreMae: number | null;
    statyxScoreMae: number | null;
    inhousePropMae: number | null;
    statyxPropMae: number | null;
  };
  statmuse: {
    available: boolean;
    matched: number;
    total: number;
  };
};

let memorySettings: AutoTuneSettings = { enabled: true, updatedAt: "2026-12-23T00:00:00.000Z" };
let memoryRuns: AutoTuneRun[] = [];

function etStamp(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function autoTuneWindowOpen(now = new Date()) {
  return etStamp(now) <= "2026-12-25T23:59";
}

function round3(value: number) {
  return Math.round(value * 1000) / 1000;
}

function step(current: number, delta: number, min: number, max: number) {
  return round3(Math.min(max, Math.max(min, current + delta)));
}

function mean(values: number[]) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function missAnswer(text: string) {
  return /no live honeyhive match|did not return|not available|could not find/i.test(text);
}

const ASK_ALIAS_HINTS: Record<string, string> = {
  lions: "Detroit Lions",
  celtics: "Boston Celtics",
  yankees: "New York Yankees",
  jags: "Jaguars",
  niners: "49ers",
};

export function computeAutoTune(input: {
  current: TuningConfig;
  summary: GradeSummary | null;
  shadow: ShadowTuneSummary | null;
  ask: AskBenchmark | null;
  now?: Date;
  enabled?: boolean;
}): AutoTuneDecision {
  const current = sanitizeTuning(input.current, input.current);
  const now = input.now ?? new Date();
  if (input.enabled === false) {
    return { changed: false, next: current, reason: "Auto-tune is turned off, so the current values were kept.", changes: [] };
  }
  if (!autoTuneWindowOpen(now)) {
    return {
      changed: false,
      next: current,
      reason: `Auto-tune stopped after ${AUTO_TUNE_CUTOFF_LABEL}. Snapshots and grading can still run.`,
      changes: [],
    };
  }

  const sampleProps = input.summary?.graded ?? 0;
  const sampleGames = input.shadow?.games ?? 0;
  if (sampleProps < MIN_GRADED_PROPS) {
    return {
      changed: false,
      next: current,
      reason: `No change needed. Only ${sampleProps} graded props are available, and auto-tune waits for at least ${MIN_GRADED_PROPS}.`,
      changes: [],
    };
  }

  const nextModel = { ...current.model };
  const nextAsk = {
    aliases: { ...current.ask.aliases },
    statIntent: { ...current.ask.statIntent },
    answerNote: current.ask.answerNote,
  };
  const changes: string[] = [];

  const buckets = (input.summary?.calibration ?? []).filter(
    (row) => row.total >= MIN_CALIBRATION_BUCKET && row.predicted != null && row.actual != null,
  );
  const gap = mean(buckets.map((row) => (row.predicted ?? 0) - (row.actual ?? 0)));
  if (gap != null && gap >= 4) {
    const value = step(nextModel.marketShrink, -0.02, TUNING_BOUNDS.marketShrink.min, TUNING_BOUNDS.marketShrink.max);
    if (value !== nextModel.marketShrink) {
      nextModel.marketShrink = value;
      changes.push("Pulled hit chances a little closer to the posted market because recent picks were too confident.");
    }
  } else if (gap != null && gap <= -4) {
    const value = step(nextModel.marketShrink, 0.02, TUNING_BOUNDS.marketShrink.min, TUNING_BOUNDS.marketShrink.max);
    if (value !== nextModel.marketShrink) {
      nextModel.marketShrink = value;
      changes.push("Let the model keep a bit more of its own hit chance because recent picks were too cautious.");
    }
  }

  if (sampleGames >= MIN_GRADED_GAMES && input.shadow) {
    const { inhouseScoreMae, statyxScoreMae, inhousePropMae, statyxPropMae } = input.shadow;
    if (inhouseScoreMae != null && statyxScoreMae != null && inhouseScoreMae > statyxScoreMae + 0.6) {
      const defense = step(nextModel.teamDefenseCap, -0.05, TUNING_BOUNDS.teamDefenseCap.min, TUNING_BOUNDS.teamDefenseCap.max);
      const nfl = step(nextModel.totalDriftNfl, -0.1, TUNING_BOUNDS.totalDriftNfl.min, TUNING_BOUNDS.totalDriftNfl.max);
      const nba = step(nextModel.totalDriftNba, -0.15, TUNING_BOUNDS.totalDriftNba.min, TUNING_BOUNDS.totalDriftNba.max);
      if (defense !== nextModel.teamDefenseCap) {
        nextModel.teamDefenseCap = defense;
        changes.push("Tightened the team-defense score move because in-house scores missed by more than Statyx.");
      }
      if (nfl !== nextModel.totalDriftNfl) {
        nextModel.totalDriftNfl = nfl;
        changes.push("Tightened the NFL total move so projected totals stay closer to the market.");
      }
      if (nba !== nextModel.totalDriftNba) {
        nextModel.totalDriftNba = nba;
        changes.push("Tightened the NBA total move so projected totals stay closer to the market.");
      }
    }
    if (inhousePropMae != null && statyxPropMae != null && inhousePropMae > statyxPropMae + 1) {
      const matchup = step(nextModel.matchupShift, -0.002, TUNING_BOUNDS.matchupShift.min, TUNING_BOUNDS.matchupShift.max);
      const usage = step(nextModel.usageScale, nextModel.usageScale > 1 ? -0.01 : 0.01, TUNING_BOUNDS.usageScale.min, TUNING_BOUNDS.usageScale.max);
      if (matchup !== nextModel.matchupShift) {
        nextModel.matchupShift = matchup;
        changes.push("Reduced the matchup shift because in-house prop misses were larger than Statyx.");
      }
      if (usage !== nextModel.usageScale && Math.abs(nextModel.usageScale - 1) > 0.001) {
        nextModel.usageScale = usage;
        changes.push("Moved the workload scale back toward the normal setting after larger prop misses.");
      }
    }
  }

  if (input.ask?.statmuseAvailable) {
    const misses = input.ask.rows.filter((row) => !row.matched && row.statmuseAnswer && missAnswer(row.inhouseAnswer));
    if (misses.length >= 2) {
      for (const row of misses) {
        const token = Object.keys(ASK_ALIAS_HINTS).find((key) => new RegExp(`\\b${key}\\b`, "i").test(row.question));
        if (!token || nextAsk.aliases[token]) continue;
        nextAsk.aliases[token] = ASK_ALIAS_HINTS[token];
        changes.push(`Added the Ask nickname “${token}” after the private StatMuse check found a gap.`);
      }
      if (/pass yds/i.test(misses.map((row) => row.question).join(" ")) && !nextAsk.statIntent["pass yds"]) {
        nextAsk.statIntent["pass yds"] = "passing yards";
        changes.push("Mapped “pass yds” to passing yards after the private Ask check.");
      }
    }
  }

  const next = sanitizeTuning({ ...current, model: nextModel, ask: nextAsk }, current);
  const changed =
    JSON.stringify(next.model) !== JSON.stringify(current.model) ||
    JSON.stringify(next.ask.aliases) !== JSON.stringify(current.ask.aliases) ||
    JSON.stringify(next.ask.statIntent) !== JSON.stringify(current.ask.statIntent);
  return {
    changed,
    next: changed ? next : current,
    reason: changed ? changes.join(" ") : "No change needed. Recent graded results stayed inside the safe tuning range.",
    changes: changed ? changes : [],
  };
}

export async function loadAutoTuneSettings() {
  if (cloudStoreEnabled()) {
    try {
      const raw = await redisCommand<string | AutoTuneSettings>(["GET", SETTINGS_KEY]);
      const parsed = typeof raw === "string" ? (JSON.parse(raw) as AutoTuneSettings) : raw;
      if (parsed && typeof parsed.enabled === "boolean") memorySettings = parsed;
    } catch {
      // Keep memory copy.
    }
  }
  return memorySettings;
}

export async function saveAutoTuneSettings(enabled: boolean) {
  memorySettings = { enabled, updatedAt: new Date().toISOString() };
  if (cloudStoreEnabled()) {
    try {
      await redisCommand(["SET", SETTINGS_KEY, JSON.stringify(memorySettings)]);
    } catch {
      // Keep memory copy.
    }
  }
  return memorySettings;
}

export async function listAutoTuneRuns() {
  if (cloudStoreEnabled()) {
    try {
      const raw = await redisCommand<string | AutoTuneRun[]>(["GET", RUNS_KEY]);
      const parsed = typeof raw === "string" ? (JSON.parse(raw) as AutoTuneRun[]) : raw;
      if (Array.isArray(parsed)) memoryRuns = parsed.slice(0, 20);
    } catch {
      // Keep memory copy.
    }
  }
  return memoryRuns;
}

export async function saveAutoTuneRun(run: AutoTuneRun) {
  const runs = [run, ...(await listAutoTuneRuns())].slice(0, 20);
  memoryRuns = runs;
  if (cloudStoreEnabled()) {
    try {
      await redisCommand(["SET", RUNS_KEY, JSON.stringify(runs)]);
    } catch {
      // Keep memory copy.
    }
  }
  return run;
}

export async function loadAutoTuneView() {
  const [settings, runs, tuning] = await Promise.all([loadAutoTuneSettings(), listAutoTuneRuns(), loadTuning()]);
  return {
    enabled: settings.enabled,
    updatedAt: settings.updatedAt,
    windowOpen: autoTuneWindowOpen(),
    cutoff: AUTO_TUNE_CUTOFF_LABEL,
    runs,
    tuning,
  };
}

export async function applyAutoTunePass(input: {
  trigger: "cron" | "owner";
  full: boolean;
  captured: number;
  graded: number;
  summary: GradeSummary | null;
  shadow: ShadowTuneSummary | null;
  ask: AskBenchmark | null;
  now?: Date;
}) {
  const settings = await loadAutoTuneSettings();
  const current = await loadTuning();
  const decision = computeAutoTune({
    current,
    summary: input.summary,
    shadow: input.shadow,
    ask: input.ask,
    now: input.now,
    enabled: settings.enabled,
  });
  if (decision.changed) {
    await saveTuning({ ...decision.next, model: decision.next.model, ask: decision.next.ask }, decision.reason);
  }
  const run: AutoTuneRun = {
    ranAt: (input.now ?? new Date()).toISOString(),
    trigger: input.trigger,
    full: input.full,
    captured: input.captured,
    graded: input.graded,
    sampleProps: input.summary?.graded ?? 0,
    sampleGames: input.shadow?.games ?? 0,
    autoTuneEnabled: settings.enabled,
    windowOpen: autoTuneWindowOpen(input.now),
    changed: decision.changed,
    reason: decision.reason,
    changes: decision.changes,
    statyx: {
      available: input.shadow?.statyxScoreMae != null || input.shadow?.statyxPropMae != null,
      inhouseScoreMae: input.shadow?.inhouseScoreMae ?? null,
      statyxScoreMae: input.shadow?.statyxScoreMae ?? null,
      inhousePropMae: input.shadow?.inhousePropMae ?? null,
      statyxPropMae: input.shadow?.statyxPropMae ?? null,
    },
    statmuse: {
      available: Boolean(input.ask?.statmuseAvailable),
      matched: input.ask?.rows.filter((row) => row.matched).length ?? 0,
      total: input.ask?.rows.length ?? 0,
    },
  };
  await saveAutoTuneRun(run);
  return { decision, run, settings };
}

export function emptyTuneBaseline() {
  return defaultTuning();
}
