import { AUTH_EVENT, getCurrentUser, setCloudUser, storageScope, type PublicUser } from "./auth";
import { mergeProfiles, profileFromLocal, sanitizeProfile, type AccountProfile } from "./account-profile";
import { FAVORITES_EVENT, loadFavorites, saveFavorites } from "./favorites";
import { loadPreferredBook, savePreferredBook, SPORTSBOOK_EVENT } from "./sportsbooks";
import type { Favorites } from "./types";
import { loadLocalPicks, loadLocalWatchlist, saveLocalPicks, saveLocalWatchlist } from "./user-store";

const CLOUD_FLAG = "honeyhive-cloud-session";
const SYNC_CODE_PREFIX = "HH1.";

let applyingRemote = false;
let syncTimer: number | null = null;
let cloudEnabledCache: boolean | null = null;

export function isApplyingRemote() {
  return applyingRemote;
}

export function cloudSessionActive() {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(CLOUD_FLAG) === "1" && Boolean(getCurrentUser());
}

function setCloudSession(active: boolean) {
  if (typeof window === "undefined") return;
  if (active) window.localStorage.setItem(CLOUD_FLAG, "1");
  else window.localStorage.removeItem(CLOUD_FLAG);
}

export function collectLocalProfile(scope = storageScope()): AccountProfile {
  return profileFromLocal({
    favorites: loadFavorites(scope),
    preferredSportsbook: loadPreferredBook(),
    picks: scope === storageScope() ? loadLocalPicks() : [],
    watchlist: scope === storageScope() ? loadLocalWatchlist() : [],
  });
}

export function collectMigrationProfile(userId?: string) {
  const guest = profileFromLocal({
    favorites: loadFavorites("guest"),
    preferredSportsbook: loadPreferredBook(),
    picks: (() => {
      try {
        const raw = window.localStorage.getItem("honeyhive-picks:guest") ?? window.localStorage.getItem("honeyhive-picks");
        return raw ? (JSON.parse(raw) as AccountProfile["picks"]) : [];
      } catch {
        return [];
      }
    })(),
    watchlist: (() => {
      try {
        const raw = window.localStorage.getItem("honeyhive-watchlist:guest") ?? window.localStorage.getItem("honeyhive-watchlist");
        return raw ? (JSON.parse(raw) as AccountProfile["watchlist"]) : [];
      } catch {
        return [];
      }
    })(),
  });
  const current = userId
    ? profileFromLocal({
        favorites: loadFavorites(userId),
        preferredSportsbook: loadPreferredBook(),
        picks: (() => {
          try {
            const raw = window.localStorage.getItem(`honeyhive-picks:${userId}`);
            return raw ? (JSON.parse(raw) as AccountProfile["picks"]) : [];
          } catch {
            return [];
          }
        })(),
        watchlist: (() => {
          try {
            const raw = window.localStorage.getItem(`honeyhive-watchlist:${userId}`);
            return raw ? (JSON.parse(raw) as AccountProfile["watchlist"]) : [];
          } catch {
            return [];
          }
        })(),
      })
    : collectLocalProfile();
  return mergeProfiles(current, guest);
}

export function applyAccountProfile(user: PublicUser, profile: AccountProfile) {
  if (typeof window === "undefined") return;
  applyingRemote = true;
  try {
    setCloudUser(user);
    setCloudSession(true);
    const clean = sanitizeProfile(profile);
    const favorites: Favorites = {
      sports: clean.favoriteSports,
      teams: clean.favoriteTeams,
      players: clean.favoritePlayers,
    };
    saveFavorites(favorites, user.id);
    savePreferredBook(clean.preferredSportsbook);
    saveLocalPicks(clean.picks);
    saveLocalWatchlist(clean.watchlist);
    window.dispatchEvent(new Event(AUTH_EVENT));
    window.dispatchEvent(new Event(FAVORITES_EVENT));
    window.dispatchEvent(new Event(SPORTSBOOK_EVENT));
  } finally {
    applyingRemote = false;
  }
}

async function readJson(res: Response) {
  return (await res.json()) as {
    cloudEnabled?: boolean;
    adminConfigured?: boolean;
    isAdmin?: boolean;
    ok?: boolean;
    user?: PublicUser | null;
    profile?: AccountProfile | null;
    error?: string;
  };
}

function adoptAdminSession(user: PublicUser) {
  setCloudUser({ ...user, isAdmin: true });
  setCloudSession(true);
  window.dispatchEvent(new Event(AUTH_EVENT));
}

export async function fetchCloudSession() {
  const res = await fetch("/api/auth/me", { cache: "no-store", credentials: "include" });
  const data = await readJson(res);
  cloudEnabledCache = Boolean(data.cloudEnabled);
  return data;
}

export function cachedCloudEnabled() {
  return cloudEnabledCache;
}

export async function cloudSignup(input: { displayName: string; username: string; password: string }) {
  const profile = collectMigrationProfile();
  const res = await fetch("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ ...input, profile }),
  });
  const data = await readJson(res);
  if (res.status === 503 || data.cloudEnabled === false) return { fallback: true as const };
  if (!res.ok || !data.user || !data.profile) throw new Error(data.error || "Could not create the account.");
  const merged = mergeProfiles(sanitizeProfile(data.profile), profile);
  applyAccountProfile(data.user, merged);
  await pushCloudProfile(merged, true);
  return { fallback: false as const, user: data.user };
}

export async function cloudLogin(username: string, password: string) {
  const profile = collectMigrationProfile();
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ username, password, profile }),
  });
  const data = await readJson(res);
  if (res.ok && data.user?.isAdmin && !data.profile) {
    adoptAdminSession(data.user);
    return { fallback: false as const, user: data.user };
  }
  if (res.status === 503 || data.cloudEnabled === false) return { fallback: true as const };
  if (res.status === 401) return { fallback: false as const, missing: true as const, error: data.error };
  if (!res.ok || !data.user || !data.profile) throw new Error(data.error || "Could not sign in.");
  const merged = mergeProfiles(sanitizeProfile(data.profile), collectMigrationProfile(data.user.id));
  applyAccountProfile(data.user, merged);
  await pushCloudProfile(merged, true);
  return { fallback: false as const, user: data.user };
}

export async function cloudLogout() {
  try {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
  } catch {
    // Local logout still continues if the network request fails.
  }
  setCloudUser(null);
  setCloudSession(false);
}

export async function adminLogin(username: string, password: string) {
  const res = await fetch("/api/auth/admin-login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ username, password }),
  });
  const data = await readJson(res);
  if (!res.ok || !data.user) throw new Error(data.error || "Could not sign in as owner.");
  adoptAdminSession({ ...data.user, displayName: data.user.displayName || "Owner", id: data.user.id || `admin:${data.user.username}`, isAdmin: true });
  return data.user;
}

export async function hydrateCloudSession() {
  const data = await fetchCloudSession();
  if (data.user?.isAdmin && !data.profile) {
    adoptAdminSession(data.user);
    return data;
  }
  if (!data.cloudEnabled || !data.user || !data.profile) {
    if (data.cloudEnabled) {
      setCloudUser(null);
      setCloudSession(false);
    }
    return data;
  }
  const merged = mergeProfiles(sanitizeProfile(data.profile), collectMigrationProfile(data.user.id));
  applyAccountProfile(data.user, merged);
  if (JSON.stringify(merged) !== JSON.stringify(sanitizeProfile(data.profile))) {
    await pushCloudProfile(merged, true);
  }
  return { ...data, profile: merged };
}

export async function pushCloudProfile(profile = collectLocalProfile(), merge = false) {
  if (!cloudSessionActive()) return;
  if (getCurrentUser()?.id.startsWith("admin:")) return;
  const res = await fetch("/api/account/sync", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ profile, merge }),
  });
  if (!res.ok) return;
}

export function queueAccountSync() {
  if (typeof window === "undefined" || applyingRemote || !cloudSessionActive()) return;
  if (syncTimer) window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => {
    syncTimer = null;
    void pushCloudProfile();
  }, 700);
}

export function exportSyncCode() {
  const user = getCurrentUser();
  const payload = {
    user,
    profile: collectLocalProfile(),
  };
  return `${SYNC_CODE_PREFIX}${btoa(unescape(encodeURIComponent(JSON.stringify(payload))))}`;
}

export function importSyncCode(code: string) {
  const trimmed = code.trim();
  const raw = trimmed.startsWith(SYNC_CODE_PREFIX) ? trimmed.slice(SYNC_CODE_PREFIX.length) : trimmed;
  const parsed = JSON.parse(decodeURIComponent(escape(atob(raw)))) as { profile?: unknown };
  const incoming = sanitizeProfile(parsed.profile);
  const merged = mergeProfiles(collectLocalProfile(), incoming);
  const user = getCurrentUser();
  applyingRemote = true;
  try {
    saveFavorites(
      { sports: merged.favoriteSports, teams: merged.favoriteTeams, players: merged.favoritePlayers },
      user?.id ?? storageScope(),
    );
    savePreferredBook(merged.preferredSportsbook);
    saveLocalPicks(merged.picks);
    saveLocalWatchlist(merged.watchlist);
  } finally {
    applyingRemote = false;
  }
  queueAccountSync();
  return merged;
}
