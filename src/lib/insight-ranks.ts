import { americanToImplied } from "./http";
import type { OverviewPick } from "./types";

const SPOTLIGHT_LIMIT = 8;
const VALUE_LIMIT = 8;
const SMALL_POOL = 8;

export function modelHitRate(pick: OverviewPick) {
  const model = pick.projection?.hitProbability;
  if (typeof model === "number" && Number.isFinite(model)) return model;
  return pick.hitRate.pct;
}

export function expectedValue(pick: OverviewPick) {
  const hit = modelHitRate(pick);
  if (hit == null || pick.odds == null || !Number.isFinite(pick.odds) || pick.odds === 0) return null;
  const decimal = pick.odds > 0 ? 1 + pick.odds / 100 : 1 + 100 / Math.abs(pick.odds);
  return (hit / 100) * decimal - 1;
}

export function modelEdge(pick: OverviewPick) {
  const hit = modelHitRate(pick);
  if (hit == null || pick.odds == null || !Number.isFinite(pick.odds) || pick.odds === 0) return null;
  return hit / 100 - americanToImplied(pick.odds);
}

function compareHit(a: OverviewPick, b: OverviewPick) {
  return (
    (modelHitRate(b) ?? -1) - (modelHitRate(a) ?? -1) ||
    (b.hitRate.pct ?? -1) - (a.hitRate.pct ?? -1) ||
    b.hitRate.total - a.hitRate.total ||
    b.compositeScore - a.compositeScore ||
    a.id.localeCompare(b.id)
  );
}

function compareValue(a: OverviewPick, b: OverviewPick) {
  return (
    (expectedValue(b) ?? Number.NEGATIVE_INFINITY) - (expectedValue(a) ?? Number.NEGATIVE_INFINITY) ||
    (modelEdge(b) ?? Number.NEGATIVE_INFINITY) - (modelEdge(a) ?? Number.NEGATIVE_INFINITY) ||
    (modelHitRate(b) ?? -1) - (modelHitRate(a) ?? -1) ||
    b.compositeScore - a.compositeScore ||
    a.id.localeCompare(b.id)
  );
}

export function rankInsightPicks(picks: OverviewPick[]) {
  const unique = [...new Map(picks.map((pick) => [pick.id, pick])).values()];
  const spotlight = [...unique].sort(compareHit).slice(0, SPOTLIGHT_LIMIT);
  const spotlightIds = new Set(spotlight.map((pick) => pick.id));
  const rankedValue = [...unique].sort(compareValue);
  const distinct = rankedValue.filter((pick) => !spotlightIds.has(pick.id));
  const valueSource = unique.length <= SMALL_POOL ? rankedValue : distinct;
  return {
    spotlight,
    valuePlays: valueSource.slice(0, VALUE_LIMIT),
  };
}
