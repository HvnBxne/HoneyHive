import type { OverviewPick } from "./types";

const SPOTLIGHT_LIMIT = 8;
const VALUE_LIMIT = 8;
const SMALL_POOL = 8;

export function decimalOdds(american: number) {
  return american > 0 ? 1 + american / 100 : 1 + 100 / Math.abs(american);
}

export function modelHitRate(pick: OverviewPick) {
  const model = pick.projection?.hitProbability;
  if (typeof model !== "number" || !Number.isFinite(model) || model < 0 || model > 100) return null;
  return model;
}

function validOdds(odds: number | null | undefined): odds is number {
  return odds != null && Number.isFinite(odds) && odds !== 0;
}

function blockedPick(pick: OverviewPick) {
  return /(?:^|\b)(out|ir|injured reserve|pup|nfi|inactive|blocked|suspended|doubtful)\b/i.test(pick.availability ?? "");
}

function marketKey(pick: OverviewPick) {
  const stat = (pick.statType ?? "").toLowerCase();
  if (stat === "anytimetouchdowns" || stat === "touchdowns") return "anytime-td";
  if (stat === "passingtouchdowns" || stat === "passing-tds") return "passing-tds";
  return stat || pick.kind;
}

function canonicalPickKey(pick: OverviewPick) {
  return `${pick.eventId}|${pick.playerId ?? pick.playerName ?? pick.selection}|${marketKey(pick)}|${pick.side}|${pick.line ?? ""}`;
}

export function expectedValue(pick: OverviewPick) {
  const hit = modelHitRate(pick);
  if (hit == null || !validOdds(pick.odds) || blockedPick(pick)) return null;
  const p = hit / 100;
  const payout = decimalOdds(pick.odds);
  const raw = p * payout - 1;
  const value = pick.pushProb != null ? (1 - pick.pushProb) * raw : raw;
  if (pick.pushProb != null && (!Number.isFinite(pick.pushProb) || pick.pushProb < 0 || pick.pushProb >= 1)) return null;
  const rounded = Math.round(value * 1e10) / 1e10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function modelEdge(pick: OverviewPick) {
  const hit = modelHitRate(pick);
  if (hit == null || !validOdds(pick.odds) || blockedPick(pick)) return null;
  const p = hit / 100;
  const edge = Math.round(100 * (p - 1 / decimalOdds(pick.odds)) * 1e10) / 1e10;
  return Object.is(edge, -0) ? 0 : edge;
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

function dedupeProviders(picks: OverviewPick[]) {
  const chosen = new Map<string, OverviewPick>();
  for (const pick of picks) {
    const key = canonicalPickKey(pick);
    const prev = chosen.get(key);
    if (!prev) {
      chosen.set(key, pick);
      continue;
    }
    chosen.set(key, compareValue(pick, prev) < 0 ? pick : prev);
  }
  return [...chosen.values()];
}

export function rankInsightPicks(picks: OverviewPick[]) {
  const unique = dedupeProviders([...new Map(picks.map((pick) => [pick.id, pick])).values()]);
  const modeled = unique.filter((pick) => modelHitRate(pick) != null && !blockedPick(pick));
  const spotlight = [...modeled].sort(compareHit).slice(0, SPOTLIGHT_LIMIT);
  const spotlightIds = new Set(spotlight.map((pick) => pick.id));
  const priced = modeled.filter((pick) => expectedValue(pick) != null);
  const rankedValue = [...priced].sort(compareValue);
  const distinct = rankedValue.filter((pick) => !spotlightIds.has(pick.id));
  const valueSource = unique.length <= SMALL_POOL ? rankedValue : distinct;
  return {
    spotlight,
    valuePlays: valueSource.slice(0, VALUE_LIMIT),
  };
}
