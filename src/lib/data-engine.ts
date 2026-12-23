import { getStatyxSlate, type StatyxSlate } from "./statyx";
import { readInhouseRatings } from "./inhouse-ratings";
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

export function dataEngineMode(): DataEngineMode {
  const raw = process.env.DATA_ENGINE?.trim().toLowerCase();
  if (raw === "inhouse" || raw === "shadow") return raw;
  return "statyx";
}

export function publicEngineUsesStatyx() {
  return dataEngineMode() !== "inhouse";
}

export async function getModelRatingsSlate(league: LeagueId): Promise<StatyxSlate> {
  if (dataEngineMode() === "inhouse") {
    return (await readInhouseRatings(league)) ?? EMPTY;
  }
  return getStatyxSlate(league);
}
