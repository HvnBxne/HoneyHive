import { computeHitRates, valuesFor } from "./hit-rates";
import { MARKET_STAT } from "./leagues";
import { scorePropModel } from "./model/evaluate";
import type { InjuryFlag } from "./model/injuries";
import {
  PROP_MODEL_VERSION,
  buildQuoteIndex,
  canonicalEventId,
  canonicalPlayerId,
  marketReferenceLabel,
  offerQuoteFromRow,
  pairedQuote,
  type QuoteIndex,
} from "./prop-quotes";
import type { Evaluation, Game, GameLogEntry, HitRates, LeagueId, Offer, PropRow, Side, Sides } from "./types";

export const MIN_SAMPLE = 5;

export type PropEvalContext = {
  league: LeagueId;
  games: GameLogEntry[];
  stat: string;
  marketKey: string;
  playerName: string;
  game: Game;
  injuries: InjuryFlag[];
  opponentAllowed: number | null;
  leagueAvgAllowed: number;
  opponentAbbr?: string;
  teamHint?: string;
  playerId?: string | null;
  usageFactor?: number | null;
  otherOdds?: number | null;
  pairedCapturedAt?: string | null;
  snapshotId?: string;
  modelVersion?: string;
  memoKey: string;
};

export function resolvePropStat(marketKey: string, market?: string | null) {
  if (marketKey === "touchdowns" || market === "Anytime Touchdown") return "anytimeTouchdowns";
  if (marketKey === "passing-tds") return "passingTouchdowns";
  return MARKET_STAT[marketKey] ?? (market ? MARKET_STAT[market] : undefined) ?? MARKET_STAT[marketKey.toLowerCase()] ?? null;
}

export function finiteThreshold(line: number | null | undefined): line is number {
  return line != null && Number.isFinite(line);
}

export function validPrice(odds: number | null | undefined): odds is number {
  return odds != null && Number.isFinite(odds) && odds !== 0;
}

export function offerFromRow(row: PropRow, side: Side, games?: Pick<Game, "id" | "away" | "home">[]): Offer | null {
  const posted = side === "over" ? row.over : row.under;
  if (!finiteThreshold(posted.line) || !validPrice(posted.odds) || !posted.book) return null;
  const eventId = canonicalEventId(row, games);
  if (!eventId) return null;
  return {
    side,
    threshold: posted.line,
    odds: posted.odds,
    book: posted.book,
    eventId,
    playerId: canonicalPlayerId(row),
    period: "game",
    market: row.marketKey,
    league: row.league,
    settlementRules: "standard",
  };
}

export function empiricalWindow(hitRates: HitRates) {
  if (hitRates.l10.total >= MIN_SAMPLE) return { window: hitRates.l10, sampleUsed: "l10" as const };
  if (hitRates.season.total > 0) return { window: hitRates.season, sampleUsed: "season" as const };
  return { window: hitRates.season, sampleUsed: null };
}

export function contextKey(eventId: string, playerId: string, stat: string, snapshotId: string) {
  return `${eventId}|${playerId}|${stat}|${snapshotId}`;
}

export function evaluateOffer(offer: Offer | null, context: PropEvalContext): Evaluation | null {
  if (!offer) return null;
  if (!finiteThreshold(offer.threshold) || !validPrice(offer.odds) || !offer.book) return null;
  const hitRates = computeHitRates(context.games, context.stat, offer.threshold, offer.side, context.opponentAbbr);
  const chosen = empiricalWindow(hitRates);
  const values = valuesFor(context.games, context.stat);
  const sourceTimestamps = [context.pairedCapturedAt].filter((value): value is string => Boolean(value));
  if (values.length < MIN_SAMPLE) {
    return {
      hitRates,
      model: null,
      sampleUsed: chosen.sampleUsed,
      marketReference: "none",
      pairedOdds: context.otherOdds ?? null,
      sourceTimestamps,
      snapshotId: context.snapshotId,
      modelVersion: context.modelVersion ?? PROP_MODEL_VERSION,
      fallbackReason: "min_sample",
    };
  }
  const scored = scorePropModel({
    league: context.league,
    games: context.games,
    values,
    marketKey: context.marketKey,
    line: offer.threshold,
    side: offer.side,
    empiricalPct: chosen.window.pct,
    playerName: context.playerName,
    game: context.game,
    injuries: context.injuries,
    opponentAllowed: context.opponentAllowed,
    leagueAvgAllowed: context.leagueAvgAllowed,
    memoKey: `${context.memoKey}:${offer.side}:${offer.threshold}`,
    sideOdds: offer.odds,
    otherOdds: context.otherOdds ?? null,
    teamHint: context.teamHint,
    playerId: context.playerId,
    usageFactor: context.usageFactor,
  });
  const reference = scored.view.marketReference ?? "none";
  const roleBlocked = /Starter role is unconfirmed|Fewer than 5 verified starts/.test(scored.view.eligibility);
  return {
    hitRates,
    model: roleBlocked ? null : scored.view,
    sampleUsed: chosen.sampleUsed,
    marketReference: reference,
    pairedOdds: context.otherOdds ?? null,
    sourceTimestamps,
    snapshotId: context.snapshotId,
    modelVersion: context.modelVersion ?? PROP_MODEL_VERSION,
    fallbackReason: roleBlocked ? scored.view.eligibility : reference === "paired" ? null : reference === "single_price_estimate" ? "single_price_estimate" : "unanchored",
  };
}

export function evaluateResearchLine(context: PropEvalContext, side: Side, line: number): Evaluation {
  if (!finiteThreshold(line)) throw new RangeError("Invalid threshold");
  const hitRates = computeHitRates(context.games, context.stat, line, side, context.opponentAbbr);
  const chosen = empiricalWindow(hitRates);
  const values = valuesFor(context.games, context.stat);
  const base = {
    hitRates,
    sampleUsed: chosen.sampleUsed,
    marketReference: "none" as const,
    pairedOdds: null,
    sourceTimestamps: [] as string[],
    snapshotId: context.snapshotId,
    modelVersion: context.modelVersion ?? PROP_MODEL_VERSION,
  };
  if (values.length < MIN_SAMPLE || chosen.window.total < MIN_SAMPLE) {
    return { ...base, model: null, fallbackReason: "min_sample" };
  }
  const scored = scorePropModel({
    league: context.league,
    games: context.games,
    values,
    marketKey: context.marketKey,
    line,
    side,
    empiricalPct: chosen.window.pct,
    playerName: context.playerName,
    game: context.game,
    injuries: context.injuries,
    opponentAllowed: context.opponentAllowed,
    leagueAvgAllowed: context.leagueAvgAllowed,
    memoKey: [context.memoKey, context.game.id, context.snapshotId, context.stat, "research", side, line].join("|"),
    sideOdds: null,
    otherOdds: null,
    teamHint: context.teamHint,
    playerId: context.playerId,
    usageFactor: context.usageFactor,
  });
  if (!scored.view.eligible) {
    return { ...base, model: null, fallbackReason: "blocked" };
  }
  return {
    ...base,
    model: {
      ...scored.view,
      eligible: false,
      eligibility: `Research only. No matching priced offer. ${scored.view.eligibility}`,
    },
    fallbackReason: "hypothetical",
  };
}

export function evaluateRowSides(
  row: PropRow,
  context: Omit<PropEvalContext, "otherOdds" | "pairedCapturedAt" | "memoKey"> & { memoKey?: string },
  index?: QuoteIndex,
  games?: Pick<Game, "id" | "away" | "home">[],
): Sides {
  const quoteIndex = index ?? buildQuoteIndex([row], { games });
  const sides: Sides = { over: null, under: null };
  for (const side of ["over", "under"] as const) {
    const offer = offerFromRow(row, side, games);
    if (!offer) {
      sides[side] = null;
      continue;
    }
    const paired = pairedQuote(row, side, quoteIndex, games);
    sides[side] = evaluateOffer(offer, {
      ...context,
      memoKey: context.memoKey ?? `prop:${row.league}:${offer.playerId}:${context.stat}`,
      otherOdds: paired?.odds ?? null,
      pairedCapturedAt: paired?.capturedAt ?? null,
      snapshotId: context.snapshotId ?? quoteIndex.snapshotId,
      modelVersion: context.modelVersion ?? PROP_MODEL_VERSION,
    });
  }
  return sides;
}

export function legacySideFields(row: PropRow, sides: Sides) {
  const overAvailable = sides.over != null;
  const underAvailable = sides.under != null;
  const side: Side = !overAvailable && underAvailable ? "under" : "over";
  const evaluation = sides[side];
  return {
    side,
    hitRates: evaluation?.hitRates ?? null,
    model: evaluation?.model ?? null,
    sampleUsed: evaluation?.sampleUsed ?? null,
    marketReference: evaluation?.marketReference ?? "none",
    marketReferenceLabel: marketReferenceLabel(evaluation?.marketReference),
  };
}

export function quoteFromOffer(row: PropRow, side: Side) {
  return offerQuoteFromRow(row, side);
}
