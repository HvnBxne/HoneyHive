import { findPlayerId, getLeaguePlayerIndex, getPlayerGameLog } from "./espn";
import { resolveHeadshot } from "./headshots";
import { cached, normalizeName, nowIso } from "./http";
import { statyxLeagueAllowed, statyxOpponentAllowed, statyxUsageFactor, type StatyxSlate } from "./statyx";
import { noVigPair } from "./odds";
import { filterAvailablePropRows } from "./model/injuries";
import { findGameFromMatchup } from "./pick-legs";
import {
  activeDataSources,
  classifyCaptureWindow,
  marketFromGame,
  queueProjectionSnapshot,
  shouldSavePregameSnapshot,
  snapshotDateForGame,
  splitsFromGame,
} from "./projection-snapshots";
import { statyxConfigured } from "./statyx";
import { looksLikeAltPropLine, shortPropMarket, signedLine } from "./pick-label";
import { attachIndexQuotes, buildQuoteIndex, compactDigest, PROP_MODEL_VERSION } from "./prop-quotes";
import { evaluateRowSides, resolvePropStat } from "./prop-evaluation";
import { getBoardWithLines } from "./lines";
import { loadSnapshot, snapshotLeague } from "./snapshot";
import { deriveSignals, getSplits, matchSplitToGame } from "./splits";
import { filterPropForBook, type PreferredBookId } from "./sportsbooks";
import { mapPool, type TeamResult } from "./team-results";
import {
  clearProfileMemo,
  factorWhy,
  getLeagueInjuries,
  pointsAllowed,
  projectGame,
  scoreTeamValues,
  sharpContextForGame,
  teamAvailability,
} from "./model";
import type { GameSharpContext } from "./model/sharp";
import { rankInsightPicks } from "./insight-ranks";
import { buildTotalHistory } from "./model/total-history";
import { presentProjection } from "./present-projection";
import { buildInsightsLeagueContext } from "./insights-context";
import { normalizeTeamAbbr } from "./hit-rates";
import type {
  Game,
  GameLogEntry,
  GameOverviewCard,
  GameOverviewPayload,
  LeagueId,
  OverviewPick,
  PropRow,
  SplitGame,
  SplitSignal,
  TrackRecord,
} from "./types";

const ACTIVE: LeagueId[] = ["nfl", "nba", "ncaaf", "mlb"];
const MIN_SAMPLE = 5;

function rate(hits: number, total: number) {
  return {
    hits,
    total,
    pct: total ? Math.round((hits / total) * 1000) / 10 : null,
  };
}

function decided<T>(results: T[], test: (row: T) => boolean | null) {
  const flags: boolean[] = [];
  for (const row of results) {
    const value = test(row);
    if (value == null) continue;
    flags.push(value);
  }
  const hits = flags.filter(Boolean).length;
  return rate(hits, flags.length);
}

function windowFor(results: TeamResult[]) {
  return results.slice(0, 10);
}

function splitNote(split: SplitGame | null | undefined, market: "spread" | "total" | "moneyline", side: string) {
  const block = split?.markets.find((item) => item.market === market);
  const row = block?.sides.find((item) => item.side === side);
  if (row?.moneyPct != null && row.betsPct != null && row.moneyPct - row.betsPct >= 8) {
    return " Bigger bets are backing this side more than the crowd.";
  }
  return "";
}

function fairNote(game: Game, side: "home" | "away") {
  const mlHome = game.odds?.mlHome?.odds;
  const mlAway = game.odds?.mlAway?.odds;
  if (mlHome == null || mlAway == null) return "";
  const fair = noVigPair(mlAway, mlHome);
  const price = side === "home" ? mlHome : mlAway;
  const implied = price > 0 ? 100 / (price + 100) : Math.abs(price) / (Math.abs(price) + 100);
  const fairChance = side === "home" ? fair.fairB : fair.fairA;
  if (fairChance - implied >= 0.03) {
    return " The listed price is a bit better than the true fair chance after the sportsbook fee is removed.";
  }
  return "";
}

function teamPick(
  game: Game,
  partial: Omit<OverviewPick, "league" | "eventId" | "matchup" | "homeAbbr" | "awayAbbr" | "provenance">,
  provenance?: OverviewPick["provenance"],
): OverviewPick {
  return {
    ...partial,
    league: game.league,
    eventId: game.id,
    matchup: `${game.away.abbr} @ ${game.home.abbr}`,
    homeAbbr: game.home.abbr,
    awayAbbr: game.away.abbr,
    provenance: provenance ?? [
      { kind: "LIVE", source: game.odds?.lineLabel ?? game.odds?.provider ?? "Posted line", fetchedAt: game.provenance.fetchedAt },
      { kind: "MODEL", source: partial.basis === "player-log" ? "HoneyHive projection from ESPN game logs" : "HoneyHive projection from recent team results", fetchedAt: nowIso() },
    ],
  };
}


function sampleWindow(total: number, requested: number) {
  if (total >= requested) return requested === 10 ? "Last 10" : `${requested} decided`;
  return `${total} decided`;
}

function bestSide<T extends { compositeScore: number; hitRate: { pct: number | null; total: number } }>(left: T | null, right: T | null) {
  const options = [left, right].filter((item): item is T => Boolean(item && item.hitRate.pct != null && item.hitRate.total >= MIN_SAMPLE));
  return options.sort((a, b) => b.compositeScore - a.compositeScore || (b.hitRate.pct ?? 0) - (a.hitRate.pct ?? 0))[0] ?? null;
}

function allowedNote(abbr: string, allowed: number | null) {
  if (allowed == null) return `${abbr} opponent scoring defense is not available yet.`;
  return `${abbr} has allowed about ${allowed.toFixed(1)} points per game recently.`;
}

function gameLevelPicks(
  game: Game,
  awayResults: TeamResult[],
  homeResults: TeamResult[],
  split: SplitGame | null,
  leagueAvg: number,
  injuries: Awaited<ReturnType<typeof getLeagueInjuries>>,
  context: GameSharpContext,
  signals: SplitSignal[],
): OverviewPick[] {
  const picks: OverviewPick[] = [];
  const away = windowFor(awayResults);
  const home = windowFor(homeResults);
  const awayAvail = teamAvailability(game, game.away.abbr, game.away.name, injuries);
  const homeAvail = teamAvailability(game, game.home.abbr, game.home.name, injuries);
  const awayAllowed = pointsAllowed(away);
  const homeAllowed = pointsAllowed(home);

  const spreadAwayLine = game.odds?.spreadAway?.line;
  const spreadHomeLine = game.odds?.spreadHome?.line;
  const spreadCandidates: OverviewPick[] = [];
  if (!awayAvail.keyOut && spreadAwayLine != null && game.odds?.spreadAway?.odds != null) {
    const window = decided(away, (row) => {
      const margin = row.teamScore + spreadAwayLine - row.oppScore;
      return margin === 0 ? null : margin > 0;
    });
    const margins = away.map((row) => row.teamScore - row.oppScore);
    const scored = scoreTeamValues({
      game,
      values: margins,
      seasonValues: awayResults.map((row) => row.teamScore - row.oppScore),
      line: -spreadAwayLine,
      side: "over",
      empiricalPct: window.pct,
      opponentAllowed: homeAllowed,
      leagueAvgAllowed: leagueAvg,
      kind: "spread",
      memoKey: `margin:${game.league}:${game.away.id}`,
      sideOdds: game.odds.spreadAway.odds,
      otherOdds: game.odds.spreadHome?.odds,
      context,
      pickSide: game.away.abbr,
      spreadLine: spreadAwayLine,
      signals,
      split,
    });
    spreadCandidates.push(
      teamPick(game, {
        id: `${game.id}:spread:away`,
        kind: "spread",
        basis: "team-trend",
        selection: `${game.away.abbr} ${signedLine(spreadAwayLine)}`,
        label: `${game.away.abbr} ${signedLine(spreadAwayLine)}`,
        line: spreadAwayLine,
        odds: game.odds.spreadAway.odds,
        side: game.away.abbr,
        hitRate: { ...window, window: sampleWindow(window.total, 10) },
        compositeScore: scored.compositeScore,
        projection: scored.projection,
        availability: awayAvail.note,
        why: factorWhy({
          base: `${game.away.abbr} would have covered ${signedLine(spreadAwayLine)} in ${window.hits} of their last ${window.total} games.${splitNote(split, "spread", "away")}`,
          projection: scored.projection,
          compositeScore: scored.compositeScore,
          matchupNote: allowedNote(game.home.abbr, homeAllowed),
          availability: awayAvail.note,
          game,
          sharpNotes: scored.sharpNotes,
        }),
      }),
    );
  }
  if (!homeAvail.keyOut && spreadHomeLine != null && game.odds?.spreadHome?.odds != null) {
    const window = decided(home, (row) => {
      const margin = row.teamScore + spreadHomeLine - row.oppScore;
      return margin === 0 ? null : margin > 0;
    });
    const margins = home.map((row) => row.teamScore - row.oppScore);
    const scored = scoreTeamValues({
      game,
      values: margins,
      seasonValues: homeResults.map((row) => row.teamScore - row.oppScore),
      line: -spreadHomeLine,
      side: "over",
      empiricalPct: window.pct,
      opponentAllowed: awayAllowed,
      leagueAvgAllowed: leagueAvg,
      kind: "spread",
      memoKey: `margin:${game.league}:${game.home.id}`,
      sideOdds: game.odds.spreadHome.odds,
      otherOdds: game.odds.spreadAway?.odds,
      context,
      pickSide: game.home.abbr,
      spreadLine: spreadHomeLine,
      signals,
      split,
    });
    spreadCandidates.push(
      teamPick(game, {
        id: `${game.id}:spread:home`,
        kind: "spread",
        basis: "team-trend",
        selection: `${game.home.abbr} ${signedLine(spreadHomeLine)}`,
        label: `${game.home.abbr} ${signedLine(spreadHomeLine)}`,
        line: spreadHomeLine,
        odds: game.odds.spreadHome.odds,
        side: game.home.abbr,
        hitRate: { ...window, window: sampleWindow(window.total, 10) },
        compositeScore: scored.compositeScore,
        projection: scored.projection,
        availability: homeAvail.note,
        why: factorWhy({
          base: `${game.home.abbr} would have covered ${signedLine(spreadHomeLine)} in ${window.hits} of their last ${window.total} games.${splitNote(split, "spread", "home")}`,
          projection: scored.projection,
          compositeScore: scored.compositeScore,
          matchupNote: allowedNote(game.away.abbr, awayAllowed),
          availability: homeAvail.note,
          game,
          sharpNotes: scored.sharpNotes,
        }),
      }),
    );
  }

  const total = game.odds?.total;
  if (total != null && game.odds?.over?.odds != null && game.odds?.under?.odds != null) {
    const history = buildTotalHistory(game.away.id, awayResults, game.home.id, homeResults, game.startUtc, { league: game.league });
    const games = history.recent;
    const combined = games.map((row) => row.total);
    const over = decided(games, (row) => (row.total === total ? null : row.total > total));
    const under = decided(games, (row) => (row.total === total ? null : row.total < total));
    const seasonCombined = history.season.map((row) => row.total);
    const overScore = scoreTeamValues({
      game,
      values: combined,
      seasonValues: seasonCombined,
      line: total,
      side: "over",
      empiricalPct: over.pct,
      opponentAllowed: averageAllowed(awayAllowed, homeAllowed),
      leagueAvgAllowed: leagueAvg,
      kind: "total",
      memoKey: `combined:${game.league}:${game.id}`,
      sideOdds: game.odds.over.odds,
      otherOdds: game.odds.under.odds,
      context,
      pickSide: "over",
      signals,
      split,
    });
    const underScore = scoreTeamValues({
      game,
      values: combined,
      seasonValues: seasonCombined,
      line: total,
      side: "under",
      empiricalPct: under.pct,
      opponentAllowed: averageAllowed(awayAllowed, homeAllowed),
      leagueAvgAllowed: leagueAvg,
      kind: "total",
      memoKey: `combined:${game.league}:${game.id}:under`,
      sideOdds: game.odds.under.odds,
      otherOdds: game.odds.over.odds,
      context,
      pickSide: "under",
      signals,
      split,
    });
    const availability = [awayAvail.note, homeAvail.note].join(" ");
    const overPick = teamPick(game, {
      id: `${game.id}:total:over`,
      kind: "total",
      basis: "team-trend",
      selection: `Over ${total}`,
      label: `Over ${total}`,
      line: total,
      odds: game.odds.over.odds,
      side: "over",
      hitRate: { ...over, window: sampleWindow(over.total, 10) },
      compositeScore: overScore.compositeScore,
      projection: overScore.projection,
      availability,
      why: factorWhy({
        base: `Combined scores went over ${total} in ${over.hits} of the last ${over.total} games from these teams.${splitNote(split, "total", "over")}`,
        projection: overScore.projection,
        compositeScore: overScore.compositeScore,
        matchupNote: `${allowedNote(game.away.abbr, awayAllowed)} ${allowedNote(game.home.abbr, homeAllowed)}`,
        availability,
        game,
        sharpNotes: overScore.sharpNotes,
      }),
    });
    const underPick = teamPick(game, {
      id: `${game.id}:total:under`,
      kind: "total",
      basis: "team-trend",
      selection: `Under ${total}`,
      label: `Under ${total}`,
      line: total,
      odds: game.odds.under.odds,
      side: "under",
      hitRate: { ...under, window: sampleWindow(under.total, 10) },
      compositeScore: underScore.compositeScore,
      projection: underScore.projection,
      availability,
      why: factorWhy({
        base: `Combined scores stayed under ${total} in ${under.hits} of the last ${under.total} games from these teams.${splitNote(split, "total", "under")}`,
        projection: underScore.projection,
        compositeScore: underScore.compositeScore,
        matchupNote: `${allowedNote(game.away.abbr, awayAllowed)} ${allowedNote(game.home.abbr, homeAllowed)}`,
        availability,
        game,
        sharpNotes: underScore.sharpNotes,
      }),
    });
    const chosen = bestSide(overPick, underPick);
    if (chosen) picks.push(chosen);
  }

  const moneylines: OverviewPick[] = [];
  if (!awayAvail.keyOut && game.odds?.mlAway?.odds != null) {
    const window = decided(away, (row) => (row.teamScore === row.oppScore ? null : row.teamScore > row.oppScore));
    const margins = away.map((row) => row.teamScore - row.oppScore);
    const scored = scoreTeamValues({
      game,
      values: margins,
      seasonValues: awayResults.map((row) => row.teamScore - row.oppScore),
      line: 0,
      side: "over",
      empiricalPct: window.pct,
      opponentAllowed: homeAllowed,
      leagueAvgAllowed: leagueAvg,
      kind: "moneyline",
      memoKey: `margin:${game.league}:${game.away.id}`,
      sideOdds: game.odds.mlAway.odds,
      otherOdds: game.odds.mlHome?.odds,
      context,
      pickSide: game.away.abbr,
      signals,
      split,
    });
    moneylines.push(
      teamPick(game, {
        id: `${game.id}:ml:away`,
        kind: "moneyline",
        basis: "team-trend",
        selection: `${game.away.abbr} ML`,
        label: `${game.away.abbr} ML`,
        line: null,
        odds: game.odds.mlAway.odds,
        side: game.away.abbr,
        hitRate: { ...window, window: sampleWindow(window.total, 10) },
        compositeScore: scored.compositeScore,
        projection: scored.projection,
        availability: awayAvail.note,
        why: factorWhy({
          base: `${game.away.abbr} won ${window.hits} of their last ${window.total} games.${splitNote(split, "moneyline", "away")}${fairNote(game, "away")}`,
          projection: scored.projection,
          compositeScore: scored.compositeScore,
          matchupNote: allowedNote(game.home.abbr, homeAllowed),
          availability: awayAvail.note,
          game,
          sharpNotes: scored.sharpNotes,
        }),
      }),
    );
  }
  if (!homeAvail.keyOut && game.odds?.mlHome?.odds != null) {
    const window = decided(home, (row) => (row.teamScore === row.oppScore ? null : row.teamScore > row.oppScore));
    const margins = home.map((row) => row.teamScore - row.oppScore);
    const scored = scoreTeamValues({
      game,
      values: margins,
      seasonValues: homeResults.map((row) => row.teamScore - row.oppScore),
      line: 0,
      side: "over",
      empiricalPct: window.pct,
      opponentAllowed: awayAllowed,
      leagueAvgAllowed: leagueAvg,
      kind: "moneyline",
      memoKey: `margin:${game.league}:${game.home.id}`,
      sideOdds: game.odds.mlHome.odds,
      otherOdds: game.odds.mlAway?.odds,
      context,
      pickSide: game.home.abbr,
      signals,
      split,
    });
    moneylines.push(
      teamPick(game, {
        id: `${game.id}:ml:home`,
        kind: "moneyline",
        basis: "team-trend",
        selection: `${game.home.abbr} ML`,
        label: `${game.home.abbr} ML`,
        line: null,
        odds: game.odds.mlHome.odds,
        side: game.home.abbr,
        hitRate: { ...window, window: sampleWindow(window.total, 10) },
        compositeScore: scored.compositeScore,
        projection: scored.projection,
        availability: homeAvail.note,
        why: factorWhy({
          base: `${game.home.abbr} won ${window.hits} of their last ${window.total} games.${splitNote(split, "moneyline", "home")}${fairNote(game, "home")}`,
          projection: scored.projection,
          compositeScore: scored.compositeScore,
          matchupNote: allowedNote(game.away.abbr, awayAllowed),
          availability: homeAvail.note,
          game,
          sharpNotes: scored.sharpNotes,
        }),
      }),
    );
  }

  const bestSpread = bestSide(spreadCandidates[0] ?? null, spreadCandidates[1] ?? null);
  const bestMoneyline = bestSide(moneylines[0] ?? null, moneylines[1] ?? null);
  if (bestSpread) picks.push(bestSpread);
  if (bestMoneyline) picks.push(bestMoneyline);
  return picks.filter((pick) => pick.hitRate.pct != null && pick.hitRate.total >= MIN_SAMPLE);
}

function averageAllowed(left: number | null, right: number | null) {
  if (left == null) return right;
  if (right == null) return left;
  return (left + right) / 2;
}

function opponentAllowedForProp(game: Game, row: PropRow, awayAllowed: number | null, homeAllowed: number | null) {
  const blob = `${row.matchup ?? ""} ${row.teamHint ?? ""}`.toUpperCase();
  if (blob.includes(game.away.abbr)) return homeAllowed;
  if (blob.includes(game.home.abbr)) return awayAllowed;
  return averageAllowed(awayAllowed, homeAllowed);
}

function propPick(
  game: Game,
  row: PropRow,
  log: { games: GameLogEntry[] },
  injuries: Awaited<ReturnType<typeof getLeagueInjuries>>,
  leagueAvg: number,
  awayAllowed: number | null,
  homeAllowed: number | null,
  playerId?: string | null,
  statyx?: StatyxSlate,
  index?: ReturnType<typeof buildQuoteIndex>,
): OverviewPick | null {
  const overLine = row.over.line;
  const underLine = row.under.line;
  const altPair = looksLikeAltPropLine(overLine, underLine);
  const mainLine = overLine != null && underLine != null ? Math.max(overLine, underLine) : (overLine ?? underLine);
  const useOver = overLine != null && (!altPair || overLine === mainLine);
  const useUnder = underLine != null && (!altPair || underLine === mainLine);
  if (!useOver && !useUnder) return null;
  const stat = resolvePropStat(row.marketKey, row.market);
  if (!stat) return null;
  const unit = shortPropMarket(row.market, row.marketKey);
  const teamHint = normalizeTeamAbbr(row.teamHint);
  const opponentAbbr = teamHint && normalizeTeamAbbr(game.home.abbr) === teamHint ? normalizeTeamAbbr(game.away.abbr) : teamHint && normalizeTeamAbbr(game.away.abbr) === teamHint ? normalizeTeamAbbr(game.home.abbr) : "";
  const dvpAllowed = statyx && opponentAbbr ? statyxOpponentAllowed(statyx, opponentAbbr, row.position, row.marketKey) : null;
  const opponentAllowed = dvpAllowed ?? opponentAllowedForProp(game, row, awayAllowed, homeAllowed);
  const usageFactor = statyx ? statyxUsageFactor(statyx, row.playerName, row.marketKey, injuries, row.teamHint, game.league) : null;
  const dvpLeague = statyx ? statyxLeagueAllowed(statyx, row.marketKey, row.position) : null;
  const sides = evaluateRowSides(
    { ...row, espnPlayerId: playerId ?? row.espnPlayerId, eventId: row.eventId || game.id },
    {
      league: game.league,
      games: log.games,
      stat,
      marketKey: row.marketKey,
      playerName: row.playerName,
      game,
      injuries,
      opponentAllowed,
      leagueAvgAllowed: dvpLeague ?? leagueAvg,
      opponentAbbr: opponentAbbr || undefined,
      teamHint: row.teamHint ?? undefined,
      playerId: playerId ?? row.espnPlayerId,
      usageFactor,
      snapshotId: index?.snapshotId,
      modelVersion: PROP_MODEL_VERSION,
      memoKey: `prop:${game.league}:${row.playerName}:${stat}`,
    },
    index,
  );
  const overEval = useOver ? sides.over : null;
  const underEval = useUnder ? sides.under : null;
  const overModel = overEval?.model ? { blocked: !overEval.model.eligible, view: overEval.model, projection: { mean: overEval.model.mean, median: overEval.model.median, p10: overEval.model.p10, p90: overEval.model.p90, hitProbability: overEval.model.hitProbability, sample: overEval.model.sample }, sharpNotes: [] as string[] } : null;
  const underModel = underEval?.model ? { blocked: !underEval.model.eligible, view: underEval.model, projection: { mean: underEval.model.mean, median: underEval.model.median, p10: underEval.model.p10, p90: underEval.model.p90, hitProbability: underEval.model.hitProbability, sample: underEval.model.sample }, sharpNotes: [] as string[] } : null;
  const overRates = overEval?.hitRates ?? null;
  const underRates = underEval?.hitRates ?? null;
  const overWindow = overRates ? (overRates.l10.total >= MIN_SAMPLE ? overRates.l10 : overRates.season) : null;
  const underWindow = underRates ? (underRates.l10.total >= MIN_SAMPLE ? underRates.l10 : underRates.season) : null;
  const overLabel = overEval?.sampleUsed === "season" ? "Season" : overRates ? overRates.l10.label ?? sampleWindow(overRates.l10.total, 10) : "Season";
  const underLabel = underEval?.sampleUsed === "season" ? "Season" : underRates ? underRates.l10.label ?? sampleWindow(underRates.l10.total, 10) : "Season";
  if ((!overModel || overModel.blocked) && (!underModel || underModel.blocked)) return null;
  const over =
    overModel && !overModel.blocked && overLine != null && row.over.odds != null && overWindow?.pct != null
      ? teamPick(game, {
          id: `${game.id}:prop:${row.id}:over`,
          kind: "prop",
          basis: "player-log",
          selection: `${row.playerName} Over ${overLine} ${unit}`,
          label: `${row.playerName} Over ${overLine} ${unit}`,
          line: overLine,
          odds: row.over.odds,
          side: "over",
          playerName: row.playerName,
          playerId: playerId ?? row.espnPlayerId,
          headshot: row.headshot ?? resolveHeadshot(game.league, { playerId: playerId ?? row.espnPlayerId }),
          statType: stat,
          hitRate: { hits: overWindow.hits, total: overWindow.total, pct: overWindow.pct, window: overLabel },
          compositeScore: overModel.view.compositeScore,
          projection: overModel.projection,
          availability: overModel.view.availability,
          why: factorWhy({
            base: `${row.playerName} has gone over ${overLine} ${unit} in ${overWindow.hits} of the last ${overWindow.total} games.`,
            projection: overModel.projection,
            compositeScore: overModel.view.compositeScore,
            workloadNote: overModel.view.eligibility,
            matchupNote: allowedNote("The opponent", opponentAllowed),
            availability: overModel.view.availability,
            game,
            sharpNotes: overModel.sharpNotes,
          }),
        }, [
          { kind: "LIVE", source: row.over.book || row.provenance.source, fetchedAt: row.provenance.fetchedAt },
          { kind: "MODEL", source: "HoneyHive projection from ESPN game logs", fetchedAt: nowIso() },
        ])
      : null;
  const under =
    underModel && !underModel.blocked && underLine != null && row.under.odds != null && underWindow?.pct != null
      ? teamPick(game, {
          id: `${game.id}:prop:${row.id}:under`,
          kind: "prop",
          basis: "player-log",
          selection: `${row.playerName} Under ${underLine} ${unit}`,
          label: `${row.playerName} Under ${underLine} ${unit}`,
          line: underLine,
          odds: row.under.odds,
          side: "under",
          playerName: row.playerName,
          playerId: playerId ?? row.espnPlayerId,
          headshot: row.headshot ?? resolveHeadshot(game.league, { playerId: playerId ?? row.espnPlayerId }),
          statType: stat,
          hitRate: { hits: underWindow.hits, total: underWindow.total, pct: underWindow.pct, window: underLabel },
          compositeScore: underModel.view.compositeScore,
          projection: underModel.projection,
          availability: underModel.view.availability,
          why: factorWhy({
            base: `${row.playerName} has stayed under ${underLine} ${unit} in ${underWindow.hits} of the last ${underWindow.total} games.`,
            projection: underModel.projection,
            compositeScore: underModel.view.compositeScore,
            workloadNote: underModel.view.eligibility,
            matchupNote: allowedNote("The opponent", opponentAllowed),
            availability: underModel.view.availability,
            game,
            sharpNotes: underModel.sharpNotes,
          }),
        }, [
          { kind: "LIVE", source: row.under.book || row.provenance.source, fetchedAt: row.provenance.fetchedAt },
          { kind: "MODEL", source: "HoneyHive projection from ESPN game logs", fetchedAt: nowIso() },
        ])
      : null;
  const chosen = bestSide(over, under);
  if (!chosen || chosen.hitRate.total < MIN_SAMPLE) return null;
  return chosen;
}

function propsForBook(rows: PropRow[], bookId: PreferredBookId) {
  if (bookId === "all") return rows;
  return rows.map((row) => filterPropForBook(row, bookId)).filter((row): row is PropRow => Boolean(row));
}

type LeagueOverview = {
  cards: GameOverviewCard[];
  leftovers: OverviewPick[];
  results: Map<string, TeamResult[]>;
};

async function overviewForLeague(league: LeagueId, bookId: PreferredBookId): Promise<LeagueOverview> {
  const snapshot = await loadSnapshot();
  const saved = snapshotLeague(snapshot, league);
  const leagueContext = await buildInsightsLeagueContext(league, bookId);
  if (league === "mlb" && !leagueContext.slate.length && !leagueContext.games.length) return { cards: [], leftovers: [], results: new Map() };
  const slate = leagueContext.slate;
  const props = leagueContext.props;
  const mergedInjuries = leagueContext.mergedInjuries;
  const statyx = leagueContext.statyx;
  const seasonResults = leagueContext.seasonResults;
  const results = leagueContext.allowanceResults;
  const leagueAvg = leagueContext.leagueAvg;

  const splitsPayload = await getSplits(league).catch(() => ({ games: saved?.splits ?? [] }));
  const splits = splitsPayload.games.length ? splitsPayload.games : saved?.splits ?? [];

  const slateProps = props.filter((row) => slate.some((game) => findGameFromMatchup([game], row.matchup)));
  const playerIndex = await getLeaguePlayerIndex(league).catch(() => ({}) as Record<string, { id: string; position: string; team: string }>);
  const playerNames = [...new Set(slateProps.map((row) => row.playerName))];
  const playerIds = await mapPool(playerNames, 8, async (name) => {
    const indexed = playerIndex[normalizeName(name)]?.id;
    if (indexed) return [name, indexed] as const;
    return [name, await findPlayerId(league, name).catch(() => null)] as const;
  });
  const idByName = new Map(playerIds);
  const identified = slateProps.map((row) => ({ ...row, espnPlayerId: row.espnPlayerId || idByName.get(row.playerName) || undefined }));
  const quoteIndex = buildQuoteIndex(identified, { games: slate, snapshotAt: leagueContext.dataCutoff });
  const indexedProps = attachIndexQuotes(identified, quoteIndex);
  const visibleProps = propsForBook(indexedProps, bookId);
  const matchedProps = filterAvailablePropRows(visibleProps, mergedInjuries);
  const uniqueIds = [...new Set(matchedProps.map((row) => row.espnPlayerId).filter((id): id is string => Boolean(id)))];
  const logs = await mapPool(uniqueIds, 18, async (id) => [id, await getPlayerGameLog(league, id).catch(() => null)] as const);
  const logById = new Map(logs);

  const cards: GameOverviewCard[] = [];
  const leftovers: OverviewPick[] = [];
  for (const game of slate) {
    const split = matchSplitToGame(game, splits) ?? null;
    const awayResults = seasonResults.get(game.away.id) ?? [];
    const homeResults = seasonResults.get(game.home.id) ?? [];
    const context = sharpContextForGame(game, awayResults, homeResults, leagueAvg, mergedInjuries);
    const signals = deriveSignals(game, split ?? undefined);
    const teamPicks = gameLevelPicks(game, awayResults, homeResults, split, leagueAvg, mergedInjuries, context, signals);
    const propPicks = matchedProps
      .filter((row) => findGameFromMatchup([game], row.matchup))
      .map((row) => {
        const id = idByName.get(row.playerName);
        const log = id ? logById.get(id) : null;
        return log
          ? propPick(game, row, log, mergedInjuries, leagueAvg, pointsAllowed(awayResults), pointsAllowed(homeResults), id, statyx, quoteIndex)
          : null;
      })
      .filter((pick): pick is OverviewPick => Boolean(pick));
    const ranked = [...teamPicks, ...propPicks].sort(
      (a, b) => b.compositeScore - a.compositeScore || (b.hitRate.pct ?? 0) - (a.hitRate.pct ?? 0) || b.hitRate.total - a.hitRate.total,
    );
    const bookLabel = bookId === "all" ? game.odds?.provider || game.odds?.lineLabel || "all books" : bookId;
    cards.push({
      game,
      picks: ranked.slice(0, 4),
      projection: presentProjection(projectGame(game, awayResults, homeResults, context)),
      context: {
        modelName: "HoneyHive Insights",
        modelVersion: "insights-v1",
        eventId: game.id,
        book: bookLabel,
        dataCutoff: leagueContext.dataCutoff,
        fingerprint: compactDigest([game.id, bookLabel, leagueContext.dataCutoff, leagueAvg, game.odds?.total ?? ""].join("|")),
      },
    });
    leftovers.push(...ranked.slice(4));
    if (shouldSavePregameSnapshot(game.statusState, game.completed, game.startUtc)) {
      const date = snapshotDateForGame(game.startUtc);
      const projection = cards[cards.length - 1]?.projection;
      queueProjectionSnapshot({
        league: game.league,
        date,
        gameId: game.id,
        startUtc: game.startUtc,
        window: classifyCaptureWindow(game.startUtc),
        model: "insights",
        modelVersion: cards[cards.length - 1]?.context?.modelVersion ?? "insights-v1",
        sources: activeDataSources({
          espn: true,
          statyx: statyxConfigured(),
          splitsSource: split?.source ?? null,
          propsSource: props[0]?.provenance.source ?? "ScoresAndOdds",
        }),
        market: marketFromGame(game),
        splits: splitsFromGame(split),
        projection: {
          awayScore: projection?.displayAway ?? projection?.awayMean ?? null,
          homeScore: projection?.displayHome ?? projection?.homeMean ?? null,
          total: projection?.totalMean ?? null,
          spreadHome:
            projection?.displayAway != null && projection?.displayHome != null
              ? Math.round((projection.displayAway - projection.displayHome) * 10) / 10
              : projection?.awayMean != null && projection?.homeMean != null
                ? Math.round((projection.awayMean - projection.homeMean) * 10) / 10
                : null,
        },
        props: ranked
          .filter((pick) => pick.kind === "prop")
          .map((pick) => ({
            playerName: pick.playerName ?? pick.selection,
            playerId: pick.playerId,
            marketKey: pick.statType ?? "prop",
            line: pick.line ?? null,
            overOdds: pick.side === "over" ? pick.odds : null,
            underOdds: pick.side === "under" ? pick.odds : null,
            book: null,
            projection: pick.projection?.mean ?? null,
            hitChance: pick.projection?.hitProbability ?? pick.hitRate.pct,
            lean: pick.side === "under" ? "under" : pick.side === "over" ? "over" : null,
          })),
      });
    }
  }
  return { cards, leftovers, results };
}

function emptyTrackRecord(): TrackRecord {
  return {
    provenance: "MODEL",
    sample: 0,
    winRate: null,
    avgScoreError: null,
    avgTotalError: null,
    calibration: null,
    note: "Not enough finished games yet to grade the model. This stays pending instead of showing a made-up record.",
  };
}

export async function buildGameOverview(leagueParam: string, bookId: PreferredBookId = "all"): Promise<GameOverviewPayload> {
  const key = `overview:${leagueParam || "all"}:${bookId}`;
  return cached(key, 45_000, async () => {
    clearProfileMemo();
    const leagues = leagueParam === "all" || !leagueParam ? ACTIVE : ACTIVE.filter((league) => league === leagueParam);
    const groups = await Promise.all(
      leagues.map((league) => overviewForLeague(league, bookId).catch(() => ({ cards: [], leftovers: [], results: new Map() }) as LeagueOverview)),
    );
    const cards = groups.flatMap((group) => group.cards);
    const shown = new Set(cards.flatMap((card) => card.picks.map((pick) => pick.id)));
    const statusByEvent = new Map(cards.map((card) => [card.game.id, card.game.statusState]));
    const reserve = groups.flatMap((group) =>
      group.leftovers
        .filter((pick) => !shown.has(pick.id))
        .sort((a, b) => {
          const aPre = statusByEvent.get(a.eventId) === "pre" ? 0 : 1;
          const bPre = statusByEvent.get(b.eventId) === "pre" ? 0 : 1;
          return aPre - bPre || b.compositeScore - a.compositeScore;
        })
        .slice(0, 5),
    );
    const openEvents = new Set(cards.filter((card) => card.game.statusState === "pre").map((card) => card.game.id));
    const pool = new Map<string, OverviewPick>();
    for (const group of groups) {
      for (const card of group.cards) {
        for (const pick of card.picks) pool.set(pick.id, pick);
      }
      for (const pick of group.leftovers) pool.set(pick.id, pick);
    }
    const rankPool = [...pool.values()].filter((pick) => openEvents.has(pick.eventId));
    const ranked = rankInsightPicks(rankPool);
    return {
      league: leagueParam || "all",
      updatedAt: nowIso(),
      games: cards,
      reserve,
      rankPool,
      spotlight: ranked.spotlight,
      valuePlays: ranked.valuePlays,
      trackRecord: emptyTrackRecord(),
    };
  });
}

export type TopPickSlice = {
  updatedAt: string;
  picks: OverviewPick[];
  games: { id: string; league: LeagueId; startUtc: string; statusState: string; statusDetail: string; completed: boolean }[];
  nextCursor: string | null;
};

export async function buildTopPickSlice(league: LeagueId, bookId: PreferredBookId = "all", cursor = "0"): Promise<TopPickSlice> {
  const propsOnly = cursor.startsWith("p");
  const offset = Math.max(0, Number.parseInt(propsOnly ? cursor.slice(1) : cursor, 10) || 0);
  return cached(`top-pick-slice:${league}:${bookId}:${propsOnly ? "p" : ""}${offset}`, 45_000, async () => {
    const started = Date.now();
    if (league === "mlb") {
      const board = await getBoardWithLines("mlb").catch(() => null);
      if (board?.offseason) return { updatedAt: nowIso(), picks: [], games: [], nextCursor: null };
    }
    const snapshot = await loadSnapshot();
    const saved = snapshotLeague(snapshot, league);
    const leagueContext = await buildInsightsLeagueContext(league, bookId);
    const games = leagueContext.slate.map((game) => ({
      id: game.id,
      league: game.league,
      startUtc: game.startUtc,
      statusState: game.statusState,
      statusDetail: game.statusDetail,
      completed: game.completed,
    }));
    if (!leagueContext.slate.length) {
      return { updatedAt: nowIso(), picks: [], games, nextCursor: null };
    }
    const splitsPayload = await getSplits(league).catch(() => ({ games: saved?.splits ?? [] }));
    const splits = splitsPayload.games.length ? splitsPayload.games : saved?.splits ?? [];
    const slateProps = leagueContext.props.filter((row) => leagueContext.slate.some((game) => findGameFromMatchup([game], row.matchup)));
    const playerIndex = await getLeaguePlayerIndex(league).catch(() => ({}) as Record<string, { id: string; position: string; team: string }>);
    const identified = slateProps.map((row) => ({
      ...row,
      espnPlayerId: row.espnPlayerId || playerIndex[normalizeName(row.playerName)]?.id || undefined,
    }));
    const quoteIndex = buildQuoteIndex(identified, { games: leagueContext.slate, snapshotAt: leagueContext.dataCutoff });
    const matchedProps = filterAvailablePropRows(propsForBook(attachIndexQuotes(identified, quoteIndex), bookId), leagueContext.mergedInjuries);
    const playerIds = [...new Set(matchedProps.map((row) => row.espnPlayerId).filter((id): id is string => Boolean(id)))].sort();
    const picks: OverviewPick[] = [];
    if (!propsOnly && offset === 0) {
      for (const game of leagueContext.slate) {
        if (game.statusState !== "pre") continue;
        const split = matchSplitToGame(game, splits) ?? null;
        const awayResults = leagueContext.seasonResults.get(game.away.id) ?? [];
        const homeResults = leagueContext.seasonResults.get(game.home.id) ?? [];
        const context = sharpContextForGame(game, awayResults, homeResults, leagueContext.leagueAvg, leagueContext.mergedInjuries);
        const signals = deriveSignals(game, split ?? undefined);
        picks.push(...gameLevelPicks(game, awayResults, homeResults, split, leagueContext.leagueAvg, leagueContext.mergedInjuries, context, signals));
      }
    }
    let next = offset;
    let batches = 0;
    while (next < playerIds.length && ((propsOnly && batches === 0) || Date.now() - started < 5_000)) {
      const batch = playerIds.slice(next, next + 20);
      const batchIds = new Set(batch);
      const logs = await mapPool(batch, 10, async (id) => [id, await getPlayerGameLog(league, id, undefined, 2000).catch(() => null)] as const);
      const logById = new Map(logs);
      for (const game of leagueContext.slate) {
        if (game.statusState !== "pre") continue;
        const awayResults = leagueContext.seasonResults.get(game.away.id) ?? [];
        const homeResults = leagueContext.seasonResults.get(game.home.id) ?? [];
        for (const row of matchedProps) {
          if (!row.espnPlayerId || !batchIds.has(row.espnPlayerId) || !findGameFromMatchup([game], row.matchup)) continue;
          const log = logById.get(row.espnPlayerId);
          if (!log) continue;
          const pick = propPick(
            game,
            row,
            log,
            leagueContext.mergedInjuries,
            leagueContext.leagueAvg,
            pointsAllowed(awayResults),
            pointsAllowed(homeResults),
            row.espnPlayerId,
            leagueContext.statyx,
            quoteIndex,
          );
          if (pick) picks.push(pick);
        }
      }
      next += batch.length;
      batches += 1;
    }
    return {
      updatedAt: nowIso(),
      picks,
      games,
      nextCursor: next < playerIds.length ? `p${next}` : null,
    };
  });
}
