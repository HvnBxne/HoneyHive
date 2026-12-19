import type { LeagueId, UserPick, WatchItem } from "./types";

const PICKS_KEY = "honeyhive-picks";
const WATCH_KEY = "honeyhive-watchlist";

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing or quota limits should not crash the tracker.
  }
}

export function loadLocalPicks(): UserPick[] {
  const picks = readJson<UserPick[]>(PICKS_KEY, []);
  return Array.isArray(picks) ? picks : [];
}

export function saveLocalPicks(picks: UserPick[]) {
  writeJson(PICKS_KEY, picks);
}

export function loadLocalWatchlist(): WatchItem[] {
  const items = readJson<WatchItem[]>(WATCH_KEY, []);
  return Array.isArray(items) ? items : [];
}

export function saveLocalWatchlist(items: WatchItem[]) {
  writeJson(WATCH_KEY, items);
}

export function createLocalPick(input: Partial<UserPick> & Pick<UserPick, "league" | "matchup" | "selection">): UserPick {
  const pick: UserPick = {
    id: input.id ?? crypto.randomUUID(),
    createdAt: input.createdAt ?? new Date().toISOString(),
    league: input.league,
    market: input.market ?? "spread",
    matchup: input.matchup,
    playerName: input.playerName,
    selection: input.selection,
    line: input.line ?? null,
    odds: input.odds ?? null,
    units: input.units ?? 1,
    confidence: input.confidence ?? 3,
    notes: input.notes ?? "",
    result: input.result ?? "pending",
    closingLine: input.closingLine ?? null,
    closingOdds: input.closingOdds ?? null,
    source: input.source ?? "USER",
    gameId: input.gameId,
    propStat: input.propStat,
  };
  saveLocalPicks([pick, ...loadLocalPicks().filter((item) => item.id !== pick.id)]);
  return pick;
}

export function patchLocalPick(id: string, patch: Partial<UserPick>) {
  const picks = loadLocalPicks().map((item) => (item.id === id ? { ...item, ...patch, id } : item));
  saveLocalPicks(picks);
  return picks.find((item) => item.id === id) ?? null;
}

export function deleteLocalPick(id: string) {
  saveLocalPicks(loadLocalPicks().filter((item) => item.id !== id));
}

export function createLocalWatch(input: {
  league: LeagueId;
  kind?: WatchItem["kind"];
  title: string;
  href: string;
  notes?: string;
  id?: string;
}): WatchItem {
  const item: WatchItem = {
    id: input.id ?? crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    league: input.league,
    kind: input.kind ?? "game",
    title: input.title,
    href: input.href,
    notes: input.notes ?? "",
  };
  saveLocalWatchlist([item, ...loadLocalWatchlist().filter((entry) => entry.id !== item.id && entry.href !== item.href)]);
  return item;
}

export function deleteLocalWatch(id: string) {
  saveLocalWatchlist(loadLocalWatchlist().filter((item) => item.id !== id));
}

export async function syncServerStore(path: string, init?: RequestInit) {
  try {
    await fetch(path, { ...init, cache: "no-store" });
  } catch {
    // Server persistence is optional on Vercel; localStorage is the durable copy.
  }
}
