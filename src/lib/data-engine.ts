import { getStatyxSlate, type StatyxSlate } from "./statyx";
import { readInhouseRatings, refreshInhouseRatings } from "./inhouse-ratings";
import { loadTuning } from "./tuning";
import type { LeagueId } from "./types";

export type DataEngineMode = "statyx" | "inhouse" | "shadow";

const EMPTY: StatyxSlate = {
  injuries: [],
  depth: [],
  dvp: [],
  defense: [],
  usage: [],
  starters: new Set(),
  board: [],
  gameOdds: [],
};

const refreshing = new Map<string, Promise<StatyxSlate | null>>();

export function dataEngineMode(): DataEngineMode {
  const raw = process.env.DATA_ENGINE?.trim().toLowerCase();
  if (raw === "statyx" || raw === "shadow") return raw;
  return "inhouse";
}

export function publicEngineUsesStatyx() {
  return dataEngineMode() === "statyx";
}

async function refreshOnce(league: LeagueId) {
  const pending = refreshing.get(league);
  if (pending) return pending;
  const work = refreshInhouseRatings(league)
    .then((slate) => slate)
    .catch(() => null)
    .finally(() => refreshing.delete(league));
  refreshing.set(league, work);
  return work;
}

export async function getModelRatingsSlate(league: LeagueId): Promise<StatyxSlate> {
  await loadTuning().catch(() => null);
  if (publicEngineUsesStatyx()) return getStatyxSlate(league);
  const cached = await readInhouseRatings(league);
  if (cached) return cached;
  // Do not block a page load on a full ratings rebuild. The scheduled ratings
  // step saves the slate, and the next request uses that same saved version.
  void refreshOnce(league);
  return EMPTY;
}
