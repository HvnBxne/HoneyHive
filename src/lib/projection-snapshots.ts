import { cloudStoreEnabled, redisCommand } from "./account-store";
import { etDateStamp } from "./upcoming-slate";
import type { LeagueId } from "./types";

export type ProjectionSnapshot = {
  league: LeagueId;
  date: string;
  gameId: string;
  startUtc: string;
  savedAt: string;
  projection: {
    awayScore: number | null;
    homeScore: number | null;
    total: number | null;
    spreadHome: number | null;
  };
  props: {
    playerName: string;
    marketKey: string;
    line: number | null;
    projection: number | null;
    hitChance: number | null;
    lean: "over" | "under" | null;
  }[];
};

const memory = new Map<string, ProjectionSnapshot>();

export function projectionSnapshotKey(league: string, date: string, gameId: string) {
  return `hh:proj:${league}:${date}:${gameId}`;
}

export function snapshotDateForGame(startUtc: string) {
  const stamp = etDateStamp(0, new Date(startUtc));
  return `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}`;
}

export async function saveProjectionSnapshot(snapshot: ProjectionSnapshot) {
  const key = projectionSnapshotKey(snapshot.league, snapshot.date, snapshot.gameId);
  memory.set(key, snapshot);
  if (!cloudStoreEnabled()) return snapshot;
  try {
    await redisCommand(["SET", key, JSON.stringify(snapshot)]);
  } catch {
    // Keep the in-memory copy when Redis is unavailable.
  }
  return snapshot;
}

export async function readProjectionSnapshot(league: string, date: string, gameId: string) {
  const key = projectionSnapshotKey(league, date, gameId);
  if (cloudStoreEnabled()) {
    try {
      const raw = await redisCommand<string | ProjectionSnapshot>(["GET", key]);
      if (typeof raw === "string") return JSON.parse(raw) as ProjectionSnapshot;
      if (raw && typeof raw === "object") return raw;
    } catch {
      // Fall through to the in-memory copy.
    }
  }
  return memory.get(key) ?? null;
}

export async function listProjectionSnapshots(league: string, date: string) {
  const prefix = `hh:proj:${league}:${date}:`;
  const found = new Map<string, ProjectionSnapshot>();
  for (const [key, value] of memory) {
    if (key.startsWith(prefix)) found.set(key, value);
  }
  if (cloudStoreEnabled()) {
    try {
      const keys = (await redisCommand<string[]>(["KEYS", `${prefix}*`])) ?? [];
      for (const key of keys) {
        const raw = await redisCommand<string | ProjectionSnapshot>(["GET", key]);
        const parsed = typeof raw === "string" ? (JSON.parse(raw) as ProjectionSnapshot) : raw;
        if (parsed && typeof parsed === "object") found.set(key, parsed);
      }
    } catch {
      // Memory remains the fallback.
    }
  }
  return [...found.values()].sort((a, b) => a.startUtc.localeCompare(b.startUtc) || a.gameId.localeCompare(b.gameId));
}

export function shouldSavePregameSnapshot(statusState: string, completed: boolean, startUtc: string, now = Date.now()) {
  if (completed || statusState === "post" || statusState === "in") return false;
  const start = Date.parse(startUtc);
  return Number.isFinite(start) && start >= now - 5 * 60_000;
}
