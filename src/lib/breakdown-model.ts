import type { LeagueId } from "./types";

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function homeEdge(league: LeagueId) {
  if (league === "nba") return 2.2;
  if (league === "mlb") return 0.12;
  if (league === "ncaaf") return 2.4;
  return 1.4;
}

export function coachingHomeBump(game: { league: LeagueId; neutral?: boolean }, marketApplied: boolean) {
  if (game.neutral) return 0;
  return homeEdge(game.league) * (marketApplied ? 0.15 : 1);
}

export function applySymmetricHomeBump(away: number, home: number, bump: number) {
  return { away: away - bump / 2, home: home + bump / 2 };
}

export function totalDriftCap(league: LeagueId, tuning?: { totalDriftNfl: number; totalDriftNba: number }) {
  if (league === "nba") return tuning?.totalDriftNba ?? 4.5;
  if (league === "mlb") return 1;
  if (league === "ncaaf") return 4.5;
  return tuning?.totalDriftNfl ?? 2.5;
}

export function propShift(
  row: { marketKey: string },
  team: { pace: number | null; passRate: number | null; pointsFor: number | null } | undefined,
  opponent: { pointsAgainst: number | null } | undefined,
  avgs: { pace: number | null; passRate: number | null; pointsAgainst: number | null },
) {
  let shift = 0;
  if (team?.pace != null && avgs.pace) shift += clamp((team.pace - avgs.pace) / avgs.pace, -0.03, 0.03);
  if (row.marketKey === "passing-yards" || row.marketKey === "passing-tds" || row.marketKey === "receiving-yards" || row.marketKey === "receptions") {
    if (team?.passRate != null && avgs.passRate) shift += clamp((team.passRate - avgs.passRate) * 0.3, -0.03, 0.03);
  }
  if (row.marketKey === "rushing-yards" && team?.passRate != null && avgs.passRate) {
    shift += clamp((avgs.passRate - team.passRate) * 0.3, -0.03, 0.03);
  }
  if (opponent?.pointsAgainst != null && avgs.pointsAgainst) {
    shift += clamp(((opponent.pointsAgainst - avgs.pointsAgainst) / Math.max(avgs.pointsAgainst, 1)) * 0.08, -0.02, 0.02);
  }
  return clamp(shift, -0.06, 0.06);
}

export const NFL_DEFENSE_SPREAD_CAP = 1;
export const BREAKDOWNS_MODEL_VERSION = "breakdowns-v2";

export function capDefenseShifts(league: LeagueId, awayShift: number, homeShift: number, cap: number) {
  const limit = league === "nfl" ? Math.min(cap, NFL_DEFENSE_SPREAD_CAP) : cap;
  let away = Math.max(-limit, Math.min(limit, awayShift));
  let home = Math.max(-limit, Math.min(limit, homeShift));
  if (league === "nfl") {
    const swing = away - home;
    if (Math.abs(swing) > NFL_DEFENSE_SPREAD_CAP) {
      const scale = NFL_DEFENSE_SPREAD_CAP / Math.abs(swing);
      away *= scale;
      home *= scale;
    }
  }
  return { away, home };
}

export function splitPropLean(projection: number, overLine: number | null | undefined, underLine: number | null | undefined) {
  if (overLine != null && projection > overLine) return { side: "over" as const, line: overLine };
  if (underLine != null && projection < underLine) return { side: "under" as const, line: underLine };
  if (overLine != null && underLine != null && overLine !== underLine) return { side: null, line: overLine };
  const line = overLine ?? underLine ?? null;
  if (line == null) return { side: null, line: null };
  return { side: projection === line ? null : projection > line ? ("over" as const) : ("under" as const), line };
}
