import type { Game, LeagueId } from "../types";
import type { OutcomeDistribution } from "./distribution";

export type CompositeParts = {
  hit: number;
  workload: number;
  stability: number;
  opponent: number;
  script: number;
  prior: number;
  marketEdge: number;
  situational: number;
};

function clamp(value: number, min = 0, max = 100) {
  return Math.min(max, Math.max(min, value));
}

function typicalTotal(league: LeagueId) {
  if (league === "nba") return 224;
  if (league === "ncaaf") return 52;
  if (league === "mlb") return 8.5;
  return 44;
}

export function compositeScore(input: {
  hitProbability: number;
  workload: number | null;
  workloadFloor: number;
  distribution: OutcomeDistribution | null;
  opponentPointsAllowed: number | null;
  leagueAverageAllowed: number;
  game: Game;
  side: string;
  kind: "spread" | "total" | "moneyline" | "prop";
  fairP?: number | null;
  situational?: number | null;
  keyNumberBonus?: number;
  signalDelta?: number;
}): { score: number; parts: CompositeParts } {
  const hit = clamp(input.hitProbability);
  const workload = input.workload == null ? 55 : clamp((input.workload / Math.max(input.workloadFloor, 1)) * 70);
  const mean = input.distribution?.mean ?? 0;
  const cv = mean > 0 && input.distribution ? input.distribution.stdev / mean : 0.6;
  const stability = clamp(100 - Math.min(cv, 1) * 70);
  const allowed = input.opponentPointsAllowed;
  const opponent =
    allowed == null
      ? 50
      : clamp(50 + ((allowed - input.leagueAverageAllowed) / Math.max(input.leagueAverageAllowed, 1)) * 40);
  const total = input.game.odds?.total;
  const spread = Math.abs(input.game.odds?.spreadHome?.line ?? input.game.odds?.spreadAway?.line ?? 0);
  let script = 50;
  if (total != null) {
    const high = total >= typicalTotal(input.game.league);
    if (input.kind === "total" || input.kind === "prop") {
      if (input.side === "under") script = high ? 38 : 66;
      else script = high ? 68 : 46;
    }
  }
  if (spread >= 7 && input.kind === "spread") script = Math.min(72, script + 6);
  const prior = clamp(50 + (hit - 50) * 0.15, 42, 58);
  const edge = input.fairP == null ? hit / 100 - 0.5 : hit / 100 - input.fairP;
  const marketEdge = clamp(50 + edge * 400);
  const situational = clamp(input.situational ?? 50);
  const weighted =
    hit * 0.3 +
    workload * 0.18 +
    stability * 0.13 +
    opponent * 0.13 +
    script * 0.08 +
    prior * 0.04 +
    marketEdge * 0.08 +
    situational * 0.06;
  const score = Math.round(weighted + Math.min(3, Math.max(0, input.keyNumberBonus ?? 0)) + clamp(input.signalDelta ?? 0, -3, 3));
  return {
    score: clamp(score),
    parts: {
      hit: Math.round(hit),
      workload: Math.round(workload),
      stability: Math.round(stability),
      opponent: Math.round(opponent),
      script: Math.round(script),
      prior: Math.round(prior),
      marketEdge: Math.round(marketEdge),
      situational: Math.round(situational),
    },
  };
}

export function workloadFloor(league: LeagueId, marketKey: string) {
  if (league === "nba") return 24;
  if (league === "mlb") return 3;
  if (marketKey === "passing-yards" || marketKey === "passing-tds" || marketKey === "passingYards" || marketKey === "passingTouchdowns") {
    return league === "ncaaf" ? 20 : 24;
  }
  if (marketKey === "touchdowns" || marketKey === "anytimeTouchdowns") return 4;
  if (marketKey === "rushing-yards" || marketKey === "rushingYards") return 8;
  return 4;
}
