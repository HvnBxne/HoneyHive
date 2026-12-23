import type { LeagueId } from "./types";

export const AUDIT_LEAGUES: LeagueId[] = ["nfl", "nba", "ncaaf", "mlb"];
export const AUDIT_STAGE_BUDGET_MS = 6500;

export type AuditStageName = "ratings" | "capture" | "grade" | "summary" | "ask" | "tune";

export type AuditStep = {
  stage: AuditStageName;
  league?: LeagueId;
  index?: number;
  label: string;
};

export function auditStepPlan(full: boolean): AuditStep[] {
  const steps: AuditStep[] = [];
  for (const league of AUDIT_LEAGUES) {
    steps.push({ stage: "ratings", league, label: `Refreshing ${league.toUpperCase()} ratings` });
  }
  for (const league of AUDIT_LEAGUES) {
    steps.push({ stage: "capture", league, label: `Saving ${league.toUpperCase()} snapshots` });
  }
  for (const league of AUDIT_LEAGUES) {
    steps.push({ stage: "grade", league, label: `Grading finished ${league.toUpperCase()} games` });
  }
  steps.push({ stage: "summary", label: "Updating the private grade summary" });
  if (full) {
    steps.push({ stage: "ask", index: 0, label: "Checking Ask question 1 of 4" });
    steps.push({ stage: "ask", index: 1, label: "Checking Ask question 2 of 4" });
    steps.push({ stage: "ask", index: 2, label: "Checking Ask question 3 of 4" });
    steps.push({ stage: "ask", index: 3, label: "Checking Ask question 4 of 4" });
    steps.push({ stage: "tune", label: "Applying capped auto-tune" });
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
