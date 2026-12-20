import type { LeagueId } from "../types";

export function sportSD(league: LeagueId) {
  if (league === "ncaaf") return 16;
  if (league === "nba") return 12;
  if (league === "mlb") return 3.1;
  return 13.5;
}

export function clipMargin(margin: number, league: LeagueId) {
  const cap = league === "ncaaf" ? 32 : 2 * sportSD(league);
  return Math.max(-cap, Math.min(cap, margin));
}

export function shrinkMean(recentMean: number, sample: number, baseline: number | null, k: number) {
  if (baseline == null || !Number.isFinite(baseline) || sample <= 0) return recentMean;
  return (sample * recentMean + k * baseline) / (sample + k);
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function round1(value: number) {
  return Math.round(value * 10) / 10;
}
