import { average } from "../http";
import { currentTuning } from "../tuning";
import type { Game, GameLogEntry, GameProjection, LeagueId, PickProjection, PropModelView, SplitGame, SplitSignal } from "../types";
import type { TeamResult } from "../team-results";
import { compositeScore, workloadFloor } from "./composite";
import {
  blendedHitProbability,
  modelHitProbability,
  projectDistribution,
  recenterDistribution,
  scaleDistribution,
  shiftDistribution,
  type OutcomeDistribution,
} from "./distribution";
import { checkEligibility } from "./eligibility";
import { passingSample } from "../nfl-display";
import { valuesFor } from "../hit-rates";
import {
  availabilityConfidence,
  availabilityNote,
  injuryBlocksPick,
  injuryForPlayer,
  keyPlayerUnavailable,
  teamInjuryFlags,
  type InjuryFlag,
} from "./injuries";
import { buildTeamProfile, type TeamProfile } from "./profile";
import {
  buildGameSharpContext,
  cappedShift,
  footballHitProbability,
  keyNumberBonus,
  marketAnchor,
  propShrinkK,
  propUsageBump,
  signalTiebreak,
  situationalScore,
  shrunkRecentMean,
  topWhyLines,
  type GameSharpContext,
  type SharpNote,
} from "./sharp";
import { clipMargin } from "./sharp-math";
import { buildTotalHistory } from "./total-history";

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

function windowValues(values: number[], limit = 10) {
  return values.filter((value) => Number.isFinite(value)).slice(0, limit);
}

function shrinkDistribution(dist: OutcomeDistribution, values: number[], baseline: number | null, k: number) {
  const recent = windowValues(values);
  const recentMean = average(recent) ?? dist.mean;
  const shrunk = shrunkRecentMean(recentMean, recent.length, baseline, k);
  return recenterDistribution(dist, shrunk);
}

function hitFromDist(
  dist: OutcomeDistribution,
  line: number,
  side: "over" | "under",
  league: LeagueId,
  kind: "spread" | "total" | "moneyline" | "prop",
) {
  if ((league === "nfl" || league === "ncaaf") && (kind === "spread" || kind === "moneyline")) {
    return footballHitProbability(dist.mean, line, side, league);
  }
  return modelHitProbability(dist, line, side);
}

export function profilesForGame(
  game: Game,
  awayResults: TeamResult[],
  homeResults: TeamResult[],
): { away: TeamProfile; home: TeamProfile } {
  return {
    away: buildTeamProfile({
      league: game.league,
      teamId: game.away.id,
      teamAbbr: game.away.abbr,
      results: awayResults,
      asOf: game.startUtc,
    }),
    home: buildTeamProfile({
      league: game.league,
      teamId: game.home.id,
      teamAbbr: game.home.abbr,
      results: homeResults,
      asOf: game.startUtc,
    }),
  };
}

export function sharpContextForGame(
  game: Game,
  awayResults: TeamResult[],
  homeResults: TeamResult[],
  leagueAvg: number,
  injuries: InjuryFlag[],
): GameSharpContext {
  const profiles = profilesForGame(game, awayResults, homeResults);
  return buildGameSharpContext({ game, away: profiles.away, home: profiles.home, leagueAvg, injuries });
}

export function projectGame(
  game: Game,
  awayResults: TeamResult[],
  homeResults: TeamResult[],
  context?: GameSharpContext | null,
): GameProjection | null {
  const awayScores = awayResults.map((row) => row.teamScore);
  const homeScores = homeResults.map((row) => row.teamScore);
  let away = projectDistribution(windowValues(awayScores), `team-score:${game.league}:${game.away.id}:${game.id}`);
  let home = projectDistribution(windowValues(homeScores), `team-score:${game.league}:${game.home.id}:${game.id}`);
  if (away) away = shrinkDistribution(away, awayScores, average(awayScores), 5);
  if (home) home = shrinkDistribution(home, homeScores, average(homeScores), 5);
  if (context && away) away = shiftDistribution(away, cappedShift(context.expectedAwayScore, away.mean, context.scoreCap));
  if (context && home) home = shiftDistribution(home, cappedShift(context.expectedHomeScore, home.mean, context.scoreCap));

  const history = buildTotalHistory(game.away.id, awayResults, game.home.id, homeResults, game.startUtc, { league: game.league });
  const recentTotals = history.recent.map((row) => row.total);
  const seasonTotals = history.season.map((row) => row.total);
  let totalDist = projectDistribution(recentTotals, `team-total:${game.league}:${game.id}:${history.recent.map((row) => row.eventId).join("|")}`);
  if (totalDist) totalDist = shrinkDistribution(totalDist, recentTotals, average(seasonTotals), 5);
  if (context && totalDist) totalDist = shiftDistribution(totalDist, cappedShift(context.expectedTotal, totalDist.mean, context.totalCap));
  if (!away && !home && !totalDist) return null;
  const line = game.odds?.total ?? null;
  let side: "over" | "under" | null = null;
  let hitProbability: number | null = null;
  if (totalDist && line != null) {
    const over = modelHitProbability(totalDist, line, "over");
    const anchored = marketAnchor(over, game.odds?.over?.odds, game.odds?.under?.odds, 0.06);
    side = anchored.probability >= 50 ? "over" : "under";
    hitProbability = side === "over" ? anchored.probability : Math.round((100 - anchored.probability) * 10) / 10;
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
  seasonValues?: number[];
  line: number;
  side: "over" | "under";
  empiricalPct: number | null;
  opponentAllowed: number | null;
  leagueAvgAllowed: number;
  kind: "spread" | "total" | "moneyline" | "prop";
  memoKey: string;
  questionable?: boolean;
  sideOdds?: number | null;
  otherOdds?: number | null;
  context?: GameSharpContext | null;
  pickSide?: string;
  spreadLine?: number | null;
  signals?: SplitSignal[];
  split?: SplitGame | null;
}) {
  const marginKind = input.kind === "spread" || input.kind === "moneyline";
  const recentRaw = windowValues(input.values);
  const seasonRaw = (input.seasonValues ?? input.values).filter((value) => Number.isFinite(value));
  const recent = marginKind ? recentRaw.map((value) => clipMargin(value, input.game.league)) : recentRaw;
  const season = marginKind ? seasonRaw.map((value) => clipMargin(value, input.game.league)) : seasonRaw;
  let dist = projectDistribution(recent, `${input.memoKey}:${input.game.id}:raw`);
  const notes: SharpNote[] = [];
  if (dist) {
    dist = shrinkDistribution(dist, recent, average(season), 5);
    if (input.context) {
      const homePick = input.pickSide === input.game.home.abbr || input.pickSide === "home";
      if (marginKind) {
        const expected = homePick ? input.context.expectedHomeMargin : input.context.expectedAwayMargin;
        dist = shiftDistribution(dist, cappedShift(expected, dist.mean, input.context.marginCap));
        notes.push(...(homePick ? input.context.homeNotes : input.context.awayNotes));
      } else if (input.kind === "total") {
        dist = shiftDistribution(dist, cappedShift(input.context.expectedTotal, dist.mean, input.context.totalCap));
        notes.push(...input.context.totalNotes);
      }
    }
  }
  const modelPct = dist ? hitFromDist(dist, input.line, input.side, input.game.league, input.kind) : input.empiricalPct ?? 50;
  const blended = blendedHitProbability(input.empiricalPct, modelPct);
  const anchored = marketAnchor(blended, input.sideOdds, input.otherOdds, 0.06);
  const key = input.kind === "spread" ? keyNumberBonus(input.game.league, input.spreadLine) : { bonus: 0, note: null };
  if (key.note) notes.push({ weight: key.bonus + 2, text: key.note });
  const signals = signalTiebreak({
    game: input.game,
    signals: input.signals ?? [],
    split: input.split,
    kind: input.kind,
    pickSide: input.pickSide ?? input.side,
  });
  if (signals.note) notes.push({ weight: Math.abs(signals.delta), text: signals.note });
  const homeSide = input.pickSide === input.game.home.abbr || input.pickSide === "home";
  const profile = input.context ? (homeSide ? input.context.home : input.context.away) : null;
  const scored = compositeScore({
    hitProbability: anchored.probability,
    workload: dist?.sample ?? null,
    workloadFloor: 5,
    distribution: dist,
    opponentPointsAllowed: input.side === "under" && input.opponentAllowed != null ? input.leagueAvgAllowed * 2 - input.opponentAllowed : input.opponentAllowed,
    leagueAverageAllowed: input.leagueAvgAllowed,
    game: input.game,
    side: input.side,
    kind: input.kind,
    fairP: anchored.fairP,
    situational: situationalScore(profile, homeSide && input.kind !== "total", notes),
    keyNumberBonus: key.bonus,
    signalDelta: signals.delta,
  });
  const score = input.questionable ? Math.max(0, scored.score - 8) : scored.score;
  return {
    projection: toProjection(dist, anchored.probability, input.kind !== "spread" && input.kind !== "moneyline"),
    hitProbability: anchored.probability,
    compositeScore: score,
    distribution: dist,
    usedMarket: anchored.usedMarket,
    sharpNotes: topWhyLines(notes),
  };
}

function teammateOutCount(playerName: string, injuries: InjuryFlag[], teamHint?: string) {
  const flag = injuryForPlayer({ name: playerName, teamAbbr: teamHint }, injuries);
  const abbr = flag?.teamAbbr || teamHint || "";
  const name = flag?.team || "";
  const flags = abbr || name ? teamInjuryFlags(injuries, abbr, name) : [];
  if (!flags.length) return 0;
  return flags.filter((item) => injuryBlocksPick(item) && item.name.toLowerCase() !== playerName.toLowerCase()).length;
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
  sideOdds?: number | null;
  otherOdds?: number | null;
  teamHint?: string;
  playerId?: string | null;
  usageFactor?: number | null;
}): { blocked: boolean; view: PropModelView; projection: PickProjection | null; sharpNotes: string[] } {
  const passingMarket =
    input.league === "nfl" &&
    (input.marketKey === "passing-yards" || input.marketKey === "passing-tds" || input.marketKey === "passingYards" || input.marketKey === "passingTouchdowns");
  const rolePresent = input.games.some((game) => game.role);
  let modelGames = input.games;
  let modelValues = input.values;
  let roleReason: string | null = null;
  if (passingMarket && rolePresent) {
    const latest = input.games.find((game) => game.role && game.role !== "dnp");
    const currentStarter = latest?.role === "start";
    const stat = input.marketKey === "passing-tds" || input.marketKey === "passingTouchdowns" ? "passingTouchdowns" : "passingYards";
    const sample = passingSample(
      input.games.map((game) => ({ ...game, role: game.role ?? "unknown" })),
      stat,
      currentStarter,
    );
    if (sample.reason === "role_unconfirmed") roleReason = "Starter role is unconfirmed, so this passing prop stays off the model.";
    else if (sample.reason === "insufficient_starts") roleReason = "Fewer than 5 verified starts, so this passing prop stays off the model.";
    else {
      modelGames = sample.starts;
      modelValues = valuesFor(sample.starts, stat);
    }
  }
  const eligibility = roleReason
    ? { ok: false, role: "QB" as const, workload: null, reason: roleReason }
    : checkEligibility(input.league, modelGames, input.marketKey);
  const flag = injuryForPlayer({ name: input.playerName, playerId: input.playerId, teamAbbr: input.teamHint }, input.injuries);
  const blocked = !eligibility.ok || injuryBlocksPick(flag);
  const seasonValues = modelValues.filter((value) => Number.isFinite(value));
  const recent = windowValues(seasonValues);
  let dist = projectDistribution(recent, `${input.memoKey}:raw`);
  const notes: SharpNote[] = [];
  if (dist) {
    const pitcher = input.league === "mlb" && /strikeout|pitch|earned|innings/i.test(input.marketKey);
    dist = shrinkDistribution(dist, recent, average(seasonValues), pitcher ? 10 : propShrinkK(input.marketKey));
    const outs = teammateOutCount(input.playerName, input.injuries, input.teamHint);
    const specificUsage = input.usageFactor != null && Number.isFinite(input.usageFactor) && input.usageFactor !== 1;
    const bump = specificUsage ? 0 : propUsageBump(input.league, outs);
    if (bump) {
      dist = scaleDistribution(dist, 1 + bump);
      if (input.side === "over") {
        notes.push({ weight: bump * 20, text: "A key teammate is out, so this player should get more chances." });
      }
    }
    if (specificUsage) {
      dist = scaleDistribution(dist, 1 + ((input.usageFactor as number) - 1) * currentTuning().model.usageScale);
    }
    if (input.opponentAllowed != null && input.leagueAvgAllowed > 0) {
      const cap = currentTuning().model.matchupShift;
      const defenseShift = Math.max(-cap, Math.min(cap, input.opponentAllowed / input.leagueAvgAllowed - 1));
      if (defenseShift) dist = scaleDistribution(dist, 1 + defenseShift);
    }
  }
  const hitDist = dist && Number.isFinite(input.line) ? recenterDistribution(dist, dist.mean * 0.7 + input.line * 0.3) : dist;
  const modelPct = hitDist ? modelHitProbability(hitDist, input.line, input.side) : input.empiricalPct ?? 50;
  const blended = blendedHitProbability(input.empiricalPct, modelPct);
  const anchored = marketAnchor(blended, input.sideOdds, input.otherOdds, 0.08);
  const scored = compositeScore({
    hitProbability: anchored.probability,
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
    fairP: anchored.fairP,
    situational: 50,
  });
  const questionable = Boolean(flag && /questionable/i.test(flag.status));
  const composite = blocked ? 0 : questionable ? Math.max(0, scored.score - 8) : scored.score;
  return {
    blocked,
    projection: toProjection(dist, anchored.probability, true),
    sharpNotes: topWhyLines(notes),
    view: {
      mean: Math.max(0, dist?.mean ?? 0),
      median: Math.max(0, dist?.median ?? 0),
      p10: Math.max(0, dist?.p10 ?? 0),
      p90: Math.max(0, dist?.p90 ?? 0),
      hitProbability: anchored.probability,
      compositeScore: composite,
      eligible: !blocked,
      eligibility: eligibility.reason,
      availability: availabilityNote(flag),
      sample: dist?.sample ?? 0,
      marketReference: anchored.reference,
      vigAssumption: anchored.vigAssumption,
      fairProbability: anchored.fairP == null ? null : Math.round(anchored.fairP * 1000) / 10,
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
  sharpNotes?: string[];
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
  const sharp = input.sharpNotes?.length ? ` ${input.sharpNotes.join(" ")}` : "";
  return `${input.base}${range}${workload}${matchup}${pace} ${input.availability}${sharp} Composite score ${input.compositeScore} out of 100.`;
}
