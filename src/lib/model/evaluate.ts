import { average } from "../http";
import type { Game, GameLogEntry, GameProjection, LeagueId, PickProjection, PropModelView } from "../types";
import type { TeamResult } from "../team-results";
import { compositeScore, workloadFloor } from "./composite";
import { blendedHitProbability, modelHitProbability, projectDistribution, type OutcomeDistribution } from "./distribution";
import { checkEligibility } from "./eligibility";
import {
  availabilityConfidence,
  availabilityNote,
  injuryBlocksPick,
  injuryFor,
  keyPlayerUnavailable,
  teamInjuryFlags,
  type InjuryFlag,
} from "./injuries";

export function pointsAllowed(results: TeamResult[]) {
  return average(results.slice(0, 10).map((row) => row.oppScore));
}

export function leagueAverageAllowed(results: Map<string, TeamResult[]>, fallback: number) {
  const values = [...results.values()].map((rows) => pointsAllowed(rows)).filter((value): value is number => value != null);
  return average(values) ?? fallback;
}

export function fallbackAllowed(league: LeagueId) {
  if (league === "nba") return 114;
  if (league === "ncaaf") return 26;
  if (league === "mlb") return 4.4;
  return 22;
}

function toProjection(dist: OutcomeDistribution | null, hitProbability: number, floorZero = false): PickProjection | null {
  if (!dist) return null;
  const clip = (value: number) => (floorZero ? Math.max(0, value) : value);
  return {
    mean: clip(dist.mean),
    median: clip(dist.median),
    p10: clip(dist.p10),
    p90: clip(dist.p90),
    hitProbability,
    sample: dist.sample,
  };
}

export function projectGame(
  game: Game,
  awayResults: TeamResult[],
  homeResults: TeamResult[],
): GameProjection | null {
  const away = projectDistribution(
    awayResults.slice(0, 10).map((row) => row.teamScore),
    `team-score:${game.league}:${game.away.id}`,
  );
  const home = projectDistribution(
    homeResults.slice(0, 10).map((row) => row.teamScore),
    `team-score:${game.league}:${game.home.id}`,
  );
  const pooled = new Map<string, number>();
  for (const row of [...awayResults, ...homeResults].slice(0, 20)) {
    pooled.set(row.eventId || `${row.date}:${row.teamScore}:${row.oppScore}`, row.teamScore + row.oppScore);
  }
  const totalDist = projectDistribution([...pooled.values()], `team-total:${game.league}:${game.id}`);
  if (!away && !home && !totalDist) return null;
  const line = game.odds?.total ?? null;
  let side: "over" | "under" | null = null;
  let hitProbability: number | null = null;
  if (totalDist && line != null) {
    const over = modelHitProbability(totalDist, line, "over");
    side = over >= 50 ? "over" : "under";
    hitProbability = side === "over" ? over : Math.round((100 - over) * 10) / 10;
  }
  return {
    awayMean: away ? Math.max(0, away.mean) : null,
    homeMean: home ? Math.max(0, home.mean) : null,
    totalMean: totalDist ? Math.max(0, totalDist.mean) : null,
    totalMedian: totalDist ? Math.max(0, totalDist.median) : null,
    totalP10: totalDist ? Math.max(0, totalDist.p10) : null,
    totalP90: totalDist ? Math.max(0, totalDist.p90) : null,
    hitProbability,
    side,
    line,
  };
}

export function scoreTeamValues(input: {
  game: Game;
  values: number[];
  line: number;
  side: "over" | "under";
  empiricalPct: number | null;
  opponentAllowed: number | null;
  leagueAvgAllowed: number;
  kind: "spread" | "total" | "moneyline" | "prop";
  memoKey: string;
  questionable?: boolean;
}) {
  const dist = projectDistribution(input.values, input.memoKey);
  const modelPct = dist ? modelHitProbability(dist, input.line, input.side) : input.empiricalPct ?? 50;
  const hitProbability = blendedHitProbability(input.empiricalPct, modelPct);
  const scored = compositeScore({
    hitProbability,
    workload: dist?.sample ?? null,
    workloadFloor: 5,
    distribution: dist,
    opponentPointsAllowed: input.side === "under" && input.opponentAllowed != null ? input.leagueAvgAllowed * 2 - input.opponentAllowed : input.opponentAllowed,
    leagueAverageAllowed: input.leagueAvgAllowed,
    game: input.game,
    side: input.side,
    kind: input.kind,
  });
  const score = input.questionable ? Math.max(0, scored.score - 8) : scored.score;
  return {
    projection: toProjection(dist, hitProbability, input.kind !== "spread" && input.kind !== "moneyline"),
    hitProbability,
    compositeScore: score,
    distribution: dist,
  };
}

export function scorePropModel(input: {
  league: LeagueId;
  games: GameLogEntry[];
  values: number[];
  marketKey: string;
  line: number;
  side: "over" | "under";
  empiricalPct: number | null;
  playerName: string;
  game: Game;
  injuries: InjuryFlag[];
  opponentAllowed: number | null;
  leagueAvgAllowed: number;
  memoKey: string;
}): { blocked: boolean; view: PropModelView; projection: PickProjection | null } {
  const eligibility = checkEligibility(input.league, input.games, input.marketKey);
  const flag = injuryFor(input.playerName, input.injuries);
  const blocked = !eligibility.ok || injuryBlocksPick(flag);
  const dist = projectDistribution(input.values, input.memoKey);
  const modelPct = dist ? modelHitProbability(dist, input.line, input.side) : input.empiricalPct ?? 50;
  const hitProbability = blendedHitProbability(input.empiricalPct, modelPct);
  const scored = compositeScore({
    hitProbability,
    workload: eligibility.workload,
    workloadFloor: workloadFloor(input.league, input.marketKey),
    distribution: dist,
    opponentPointsAllowed:
      input.side === "under" && input.opponentAllowed != null
        ? input.leagueAvgAllowed * 2 - input.opponentAllowed
        : input.opponentAllowed,
    leagueAverageAllowed: input.leagueAvgAllowed,
    game: input.game,
    side: input.side,
    kind: "prop",
  });
  const questionable = Boolean(flag && /questionable/i.test(flag.status));
  const composite = blocked ? 0 : questionable ? Math.max(0, scored.score - 8) : scored.score;
  return {
    blocked,
    projection: toProjection(dist, hitProbability, true),
    view: {
      mean: Math.max(0, dist?.mean ?? 0),
      median: Math.max(0, dist?.median ?? 0),
      p10: Math.max(0, dist?.p10 ?? 0),
      p90: Math.max(0, dist?.p90 ?? 0),
      hitProbability,
      compositeScore: composite,
      eligible: !blocked,
      eligibility: eligibility.reason,
      availability: availabilityNote(flag),
      sample: dist?.sample ?? 0,
    },
  };
}

export function teamAvailability(game: Game, abbr: string, name: string, injuries: InjuryFlag[]) {
  const flags = teamInjuryFlags(injuries, abbr, name);
  const keyOut = keyPlayerUnavailable(game.league, flags);
  return {
    flags,
    keyOut,
    note: keyOut
      ? `${keyOut.name} is listed ${keyOut.status}, so ${abbr} team picks are withheld.`
      : `${abbr}: ${availabilityConfidence(flags)}`,
  };
}

export function factorWhy(input: {
  base: string;
  projection: PickProjection | null;
  compositeScore: number;
  workloadNote?: string;
  matchupNote?: string;
  availability: string;
  game: Game;
}) {
  const range = input.projection
    ? ` Projection: mean ${input.projection.mean}, median ${input.projection.median}, middle 80% range ${input.projection.p10}–${input.projection.p90}. Model hit chance ${input.projection.hitProbability}%.`
    : "";
  const total = input.game.odds?.total;
  const pace =
    total == null
      ? ""
      : ` Game pace: the posted total is ${total}, which sets a ${total >= (input.game.league === "nba" ? 224 : input.game.league === "ncaaf" ? 52 : input.game.league === "mlb" ? 8.5 : 44) ? "higher-scoring" : "more balanced"} backdrop.`;
  const workload = input.workloadNote ? ` Workload: ${input.workloadNote}` : "";
  const matchup = input.matchupNote ? ` Matchup: ${input.matchupNote}` : "";
  return `${input.base}${range}${workload}${matchup}${pace} ${input.availability} Composite score ${input.compositeScore} out of 100.`;
}
