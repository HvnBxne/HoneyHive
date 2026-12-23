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

const refreshing = new Set<string>();

export function dataEngineMode(): DataEngineMode {
  const raw = process.env.DATA_ENGINE?.trim().toLowerCase();
  if (raw === "statyx" || raw === "shadow") return raw;
  return "inhouse";
}

export function publicEngineUsesStatyx() {
  return dataEngineMode() === "statyx";
}

export async function getModelRatingsSlate(league: LeagueId): Promise<StatyxSlate> {
  await loadTuning().catch(() => null);
  if (publicEngineUsesStatyx()) return getStatyxSlate(league);
  const cached = await readInhouseRatings(league);
  if (cached) return cached;
  if (!refreshing.has(league)) {
    refreshing.add(league);
    void refreshInhouseRatings(league)
      .catch(() => null)
      .finally(() => refreshing.delete(league));
  }
  return EMPTY;
}
