import { storageScope } from "./auth";
import type { LeagueId, UserPick, WatchItem } from "./types";

function picksKey(scope = storageScope()) {
  return `honeyhive-picks:${scope}`;
}

function watchKey(scope = storageScope()) {
  return `honeyhive-watchlist:${scope}`;
}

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

function migrateLegacy(scope: string) {
  if (typeof window === "undefined") return;
  if (!window.localStorage.getItem(picksKey(scope)) && window.localStorage.getItem("honeyhive-picks")) {
    window.localStorage.setItem(picksKey(scope), window.localStorage.getItem("honeyhive-picks") ?? "[]");
  }
  if (!window.localStorage.getItem(watchKey(scope)) && window.localStorage.getItem("honeyhive-watchlist")) {
    window.localStorage.setItem(watchKey(scope), window.localStorage.getItem("honeyhive-watchlist") ?? "[]");
  }
}

export function loadLocalPicks(): UserPick[] {
  migrateLegacy(storageScope());
  const picks = readJson<UserPick[]>(picksKey(), []);
  return Array.isArray(picks) ? picks : [];
}

export function saveLocalPicks(picks: UserPick[]) {
  writeJson(picksKey(), picks);
  void import("./cloud-sync").then((mod) => mod.queueAccountSync());
}

export function loadLocalWatchlist(): WatchItem[] {
  migrateLegacy(storageScope());
  const items = readJson<WatchItem[]>(watchKey(), []);
  return Array.isArray(items) ? items : [];
}

export function saveLocalWatchlist(items: WatchItem[]) {
  writeJson(watchKey(), items);
  void import("./cloud-sync").then((mod) => mod.queueAccountSync());
}

export function migrateGuestTracker(userId: string) {
  if (typeof window === "undefined") return;
  migrateLegacy("guest");
  const guestPicks = readJson<UserPick[]>(picksKey("guest"), []);
  const guestWatch = readJson<WatchItem[]>(watchKey("guest"), []);
  const userPicks = readJson<UserPick[]>(picksKey(userId), []);
  const userWatch = readJson<WatchItem[]>(watchKey(userId), []);
  if (!userPicks.length && guestPicks.length) writeJson(picksKey(userId), guestPicks);
  if (!userWatch.length && guestWatch.length) writeJson(watchKey(userId), guestWatch);
}

export function createLocalPick(input: Partial<UserPick> & Pick<UserPick, "league" | "matchup" | "selection">): UserPick {
  const pick: UserPick = {
    id: input.id ?? crypto.randomUUID(),
    createdAt: input.createdAt ?? new Date().toISOString(),
    league: input.league,
    market: input.market ?? "spread",
    matchup: input.matchup,
    playerName: input.playerName,
    playerId: input.playerId,
    headshot: input.headshot,
    selection: input.selection,
    line: input.line ?? null,
    odds: input.odds ?? null,
    units: input.units ?? 1,
    confidence: input.confidence ?? 3,
    notes: input.notes ?? "",
    result: input.result ?? "pending",
    status: input.status ?? input.result ?? "pending",
    closingLine: input.closingLine ?? null,
    closingOdds: input.closingOdds ?? null,
    source: input.source ?? "USER",
    gameId: input.gameId,
    propStat: input.propStat,
    sportsbook: input.sportsbook,
    stake: input.stake,
    legs: input.legs,
    slipKey: input.slipKey,
    autoSaved: input.autoSaved,
    gradedAt: input.gradedAt,
  };
  saveLocalPicks([pick, ...loadLocalPicks().filter((item) => item.id !== pick.id)]);
  return pick;
}

export function patchLocalPick(id: string, patch: Partial<UserPick>) {
  const picks = loadLocalPicks().map((item) =>
    item.id === id ? { ...item, ...patch, id, status: patch.status ?? patch.result ?? item.status ?? item.result } : item,
  );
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
