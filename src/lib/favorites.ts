import { AUTH_EVENT, storageScope } from "./auth";
import type { FavoritePlayer, FavoriteTeam, Favorites, LeagueId } from "./types";

export const FAVORITES_EVENT = "honeyhive-favorites";

const EMPTY: Favorites = { sports: [], teams: [], players: [] };

function keyFor(scope = storageScope()) {
  return `honeyhive-favorites:${scope}`;
}

function emitFavorites() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(FAVORITES_EVENT));
  window.dispatchEvent(new Event(AUTH_EVENT));
}

export function loadFavorites(scope = storageScope()): Favorites {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(keyFor(scope));
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Favorites;
    return {
      sports: Array.isArray(parsed.sports) ? parsed.sports : [],
      teams: Array.isArray(parsed.teams) ? parsed.teams : [],
      players: Array.isArray(parsed.players) ? parsed.players : [],
    };
  } catch {
    return EMPTY;
  }
}

export function saveFavorites(favorites: Favorites, scope = storageScope()) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(keyFor(scope), JSON.stringify(favorites));
  emitFavorites();
  void import("./cloud-sync").then((mod) => mod.queueAccountSync());
}

export function hasFavorites(favorites: Favorites) {
  return favorites.sports.length + favorites.teams.length + favorites.players.length > 0;
}

export function toggleSport(league: LeagueId) {
  const current = loadFavorites();
  const sports = current.sports.includes(league)
    ? current.sports.filter((item) => item !== league)
    : [...current.sports, league];
  saveFavorites({ ...current, sports });
}

export function toggleTeam(team: FavoriteTeam) {
  const current = loadFavorites();
  const exists = current.teams.some((item) => item.league === team.league && item.id === team.id);
  const teams = exists
    ? current.teams.filter((item) => !(item.league === team.league && item.id === team.id))
    : [team, ...current.teams];
  saveFavorites({ ...current, teams });
}

export function togglePlayer(player: FavoritePlayer) {
  const current = loadFavorites();
  const exists = current.players.some((item) => item.league === player.league && (item.id === player.id || item.name === player.name));
  const players = exists
    ? current.players.filter((item) => !(item.league === player.league && (item.id === player.id || item.name === player.name)))
    : [player, ...current.players];
  saveFavorites({ ...current, players });
}

export function isFavoriteTeam(league: LeagueId, id: string, favorites = loadFavorites()) {
  return favorites.teams.some((item) => item.league === league && item.id === id);
}

export function isFavoritePlayer(league: LeagueId, id: string, name?: string, favorites = loadFavorites()) {
  return favorites.players.some(
    (item) => item.league === league && (item.id === id || (name != null && item.name.toLowerCase() === name.toLowerCase())),
  );
}

export function migrateGuestFavorites(userId: string) {
  if (typeof window === "undefined") return;
  const guest = loadFavorites("guest");
  const user = loadFavorites(userId);
  if (!hasFavorites(user) && hasFavorites(guest)) {
    saveFavorites(guest, userId);
  }
}
