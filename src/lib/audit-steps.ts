import type { LeagueId } from "./types";

export const ASK_BENCHMARK_QUERIES: Array<{ league: LeagueId; question: string }> = [
  { league: "nfl", question: "Jared Goff last 5 games" },
  { league: "nfl", question: "Lions record" },
  { league: "nba", question: "Celtics record" },
  { league: "mlb", question: "Yankees record" },
  { league: "ncaaf", question: "Alabama record" },
];

export const AUDIT_LEAGUES: LeagueId[] = ["nfl", "nba", "ncaaf", "mlb"];
export const AUDIT_STAGE_BUDGET_MS = 5500;
export const AUDIT_EXTERNAL_TIMEOUT_MS = 2500;

export type AuditStageName = "ratings" | "capture" | "grade" | "summary" | "ask" | "tune";

export type AuditStep = {
  stage: AuditStageName;
  league?: LeagueId;
  index?: number;
  label: string;
};

export function auditStepPlan(full: boolean, league?: LeagueId): AuditStep[] {
  const leagues = league && AUDIT_LEAGUES.includes(league) ? [league] : AUDIT_LEAGUES;
  const steps: AuditStep[] = [];
  for (const item of leagues) {
    steps.push({ stage: "ratings", league: item, label: `Refreshing ${item.toUpperCase()} ratings` });
  }
  for (const item of leagues) {
    steps.push({ stage: "capture", league: item, label: `Saving ${item.toUpperCase()} snapshots` });
  }
  for (const item of leagues) {
    steps.push({ stage: "grade", league: item, label: `Grading finished ${item.toUpperCase()} games` });
  }
  steps.push({ stage: "summary", label: "Updating the private grade summary" });
  if (full) {
    const asks = ASK_BENCHMARK_QUERIES.map((query, index) => ({ query, index })).filter(
      (row) => !league || row.query.league === league,
    );
    asks.forEach((row, order) => {
      steps.push({
        stage: "ask",
        league: row.query.league,
        index: row.index,
        label: `Checking ${row.query.league.toUpperCase()} Ask question ${order + 1} of ${asks.length}`,
      });
    });
    steps.push({ stage: "tune", label: league ? `Applying capped auto-tune after ${league.toUpperCase()}` : "Applying capped auto-tune" });
  }
  return steps;
}

export function todayEtDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export async function withBudget<T>(work: Promise<T>, fallback: T, ms = AUDIT_STAGE_BUDGET_MS): Promise<T> {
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
