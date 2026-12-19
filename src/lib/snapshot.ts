import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Game, InsightCard, LeagueId, PropRow, SplitGame } from "./types";

export type LeagueSnapshot = {
  games: Game[];
  splits: SplitGame[];
  props: PropRow[];
  insights: InsightCard[];
};

export type LiveSnapshot = {
  updatedAt: string;
  leagues: Partial<Record<LeagueId, LeagueSnapshot>>;
};

let cached: { loadedAt: number; value: LiveSnapshot | null } | null = null;

export async function loadSnapshot(): Promise<LiveSnapshot | null> {
  if (cached && Date.now() - cached.loadedAt < 30_000) return cached.value;
  try {
    const file = path.join(process.cwd(), "public/data/live-snapshot.json");
    const raw = await readFile(file, "utf8");
    const value = JSON.parse(raw) as LiveSnapshot;
    cached = { loadedAt: Date.now(), value };
    return value;
  } catch {
    cached = { loadedAt: Date.now(), value: null };
    return null;
  }
}

export function snapshotLeague(snapshot: LiveSnapshot | null, league: LeagueId): LeagueSnapshot | null {
  return snapshot?.leagues?.[league] ?? null;
}

export function findSnapshotGame(snapshot: LiveSnapshot | null, league: LeagueId, id: string): Game | null {
  return snapshotLeague(snapshot, league)?.games.find((game) => game.id === id) ?? null;
}
