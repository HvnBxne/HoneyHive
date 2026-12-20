import { isPreferredBookId, type PreferredBookId } from "./sportsbooks";
import type { FavoritePlayer, FavoriteTeam, Favorites, LeagueId, UserPick, WatchItem } from "./types";

export type AccountProfile = {
  favoriteSports: LeagueId[];
  favoriteTeams: FavoriteTeam[];
  favoritePlayers: FavoritePlayer[];
  preferredSportsbook: PreferredBookId;
  picks: UserPick[];
  watchlist: WatchItem[];
  updatedAt: string;
};

const LEAGUES = new Set<LeagueId>(["nfl", "nba", "mlb", "ncaaf"]);
const MAX_PICKS = 400;
const MAX_WATCH = 200;

export function emptyProfile(): AccountProfile {
  return {
    favoriteSports: [],
    favoriteTeams: [],
    favoritePlayers: [],
    preferredSportsbook: "all",
    picks: [],
    watchlist: [],
    updatedAt: new Date().toISOString(),
  };
}

function asLeague(value: unknown): LeagueId | null {
  return typeof value === "string" && LEAGUES.has(value as LeagueId) ? (value as LeagueId) : null;
}

export function sanitizeProfile(input: unknown): AccountProfile {
  const raw = input && typeof input === "object" ? (input as Partial<AccountProfile> & { favorites?: Favorites }) : {};
  const sportsSource = Array.isArray(raw.favoriteSports) ? raw.favoriteSports : raw.favorites?.sports;
  const teamsSource = Array.isArray(raw.favoriteTeams) ? raw.favoriteTeams : raw.favorites?.teams;
  const playersSource = Array.isArray(raw.favoritePlayers) ? raw.favoritePlayers : raw.favorites?.players;
  const favoriteSports = [...new Set((sportsSource ?? []).map(asLeague).filter((item): item is LeagueId => Boolean(item)))];
  const favoriteTeams = (teamsSource ?? [])
    .filter((team): team is FavoriteTeam => Boolean(team && asLeague(team.league) && team.id && team.name))
    .slice(0, 80)
    .map((team) => ({ league: team.league, id: String(team.id), name: String(team.name), abbr: String(team.abbr ?? "") }));
  const favoritePlayers = (playersSource ?? [])
    .filter((player): player is FavoritePlayer => Boolean(player && asLeague(player.league) && player.name))
    .slice(0, 80)
    .map((player) => ({ league: player.league, id: String(player.id ?? player.name), name: String(player.name) }));
  const picks = (Array.isArray(raw.picks) ? raw.picks : [])
    .filter((pick): pick is UserPick => Boolean(pick && pick.id && pick.selection && pick.matchup && asLeague(pick.league)))
    .slice(0, MAX_PICKS);
  const watchlist = (Array.isArray(raw.watchlist) ? raw.watchlist : [])
    .filter((item): item is WatchItem => Boolean(item && item.id && item.title && item.href && asLeague(item.league)))
    .slice(0, MAX_WATCH);
  return {
    favoriteSports,
    favoriteTeams,
    favoritePlayers,
    preferredSportsbook: isPreferredBookId(raw.preferredSportsbook) ? raw.preferredSportsbook : "all",
    picks,
    watchlist,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
  };
}

function newerPick(left: UserPick, right: UserPick) {
  const leftGraded = left.result && left.result !== "pending" ? 1 : 0;
  const rightGraded = right.result && right.result !== "pending" ? 1 : 0;
  if (leftGraded !== rightGraded) return leftGraded > rightGraded ? left : right;
  return (left.gradedAt ?? left.createdAt) >= (right.gradedAt ?? right.createdAt) ? left : right;
}

export function mergeProfiles(primary: AccountProfile, incoming: AccountProfile): AccountProfile {
  const sports = [...new Set([...primary.favoriteSports, ...incoming.favoriteSports])];
  const teams = [...primary.favoriteTeams];
  for (const team of incoming.favoriteTeams) {
    if (!teams.some((item) => item.league === team.league && item.id === team.id)) teams.push(team);
  }
  const players = [...primary.favoritePlayers];
  for (const player of incoming.favoritePlayers) {
    if (!players.some((item) => item.league === player.league && (item.id === player.id || item.name === player.name))) {
      players.push(player);
    }
  }
  const picks = new Map<string, UserPick>();
  for (const pick of [...incoming.picks, ...primary.picks]) {
    const prev = picks.get(pick.id);
    picks.set(pick.id, prev ? newerPick(prev, pick) : pick);
  }
  const watch = new Map<string, WatchItem>();
  for (const item of [...incoming.watchlist, ...primary.watchlist]) {
    watch.set(item.id || item.href, item);
  }
  return sanitizeProfile({
    favoriteSports: sports,
    favoriteTeams: teams,
    favoritePlayers: players,
    preferredSportsbook: primary.preferredSportsbook !== "all" ? primary.preferredSportsbook : incoming.preferredSportsbook,
    picks: [...picks.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    watchlist: [...watch.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    updatedAt: new Date().toISOString(),
  });
}

export function profileFromLocal(input: {
  favorites: Favorites;
  preferredSportsbook: PreferredBookId;
  picks: UserPick[];
  watchlist: WatchItem[];
}): AccountProfile {
  return sanitizeProfile({
    favoriteSports: input.favorites.sports,
    favoriteTeams: input.favorites.teams,
    favoritePlayers: input.favorites.players,
    preferredSportsbook: input.preferredSportsbook,
    picks: input.picks,
    watchlist: input.watchlist,
    updatedAt: new Date().toISOString(),
  });
}
