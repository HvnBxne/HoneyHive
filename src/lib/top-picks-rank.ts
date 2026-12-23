import { expectedValue, modelEdge, modelHitRate } from "./insight-ranks";
import type { LeagueId, OverviewPick } from "./types";

const BEST_PICK_LIMIT = 10;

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

function compareBestPicks(a: OverviewPick, b: OverviewPick) {
  return (
    (modelHitRate(b) ?? -1) - (modelHitRate(a) ?? -1) ||
    (modelEdge(b) ?? Number.NEGATIVE_INFINITY) - (modelEdge(a) ?? Number.NEGATIVE_INFINITY) ||
    (expectedValue(b) ?? Number.NEGATIVE_INFINITY) - (expectedValue(a) ?? Number.NEGATIVE_INFINITY) ||
    b.compositeScore - a.compositeScore ||
    a.id.localeCompare(b.id)
  );
}

export function rankAllSportsPicks(picks: OverviewPick[], limit = BEST_PICK_LIMIT) {
  const unique = [...new Map(picks.map((pick) => [pick.id, pick])).values()];
  const chosen = new Map<string, OverviewPick>();
  for (const pick of unique) {
    if (modelHitRate(pick) == null || blockedPick(pick)) continue;
    const key = canonicalPickKey(pick);
    const prev = chosen.get(key);
    if (!prev || compareBestPicks(pick, prev) < 0) chosen.set(key, pick);
  }
  return [...chosen.values()].sort(compareBestPicks).slice(0, limit);
}

export function filterTopPicks(picks: OverviewPick[], sport: LeagueId | "all", limit = 12) {
  const rows = sport === "all" ? picks : picks.filter((pick) => pick.league === sport);
  return rankAllSportsPicks(rows, limit);
}
