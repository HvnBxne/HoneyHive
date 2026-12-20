import type { LeagueId } from "./types";

const HEADSHOT_PATH: Record<LeagueId, string> = {
  nfl: "nfl",
  nba: "nba",
  mlb: "mlb",
  ncaaf: "college-football",
};

export function espnHeadshotUrl(league: LeagueId, playerId?: string | null) {
  if (!playerId || !/^\d+$/.test(playerId)) return undefined;
  return `https://a.espncdn.com/i/headshots/${HEADSHOT_PATH[league]}/players/full/${playerId}.png`;
}

export function resolveHeadshot(
  league: LeagueId,
  opts: { headshot?: string | null; playerId?: string | null },
) {
  if (opts.headshot) return opts.headshot;
  return espnHeadshotUrl(league, opts.playerId);
}

export function playerInitials(name?: string | null) {
  const parts = (name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}
