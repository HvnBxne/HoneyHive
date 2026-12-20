import { average } from "../http";
import type { TeamResult } from "../team-results";
import type { LeagueId } from "../types";
import { clipMargin } from "./sharp-math";

export type TeamProfile = {
  league: LeagueId;
  teamId: string;
  teamAbbr: string;
  offAvg: number | null;
  defAvg: number | null;
  avgMargin: number | null;
  restDays: number | null;
  lastGameHome: boolean | null;
  lastGameNight: boolean | null;
  lastOppAbbr: string | null;
  gamesLast7: number;
  gamesLast3: number;
  seasonAvg: number | null;
  seasonDefAvg: number | null;
  seasonMargin: number | null;
  recentMargin5: number | null;
  sample: number;
  seasonSample: number;
};

const profileMemo = new Map<string, TeamProfile>();

function daysBetween(later: string, earlier: string) {
  const ms = new Date(later).getTime() - new Date(earlier).getTime();
  if (!Number.isFinite(ms)) return null;
  return ms / 86_400_000;
}

function isNightGame(iso: string) {
  const hour = new Date(iso).getUTCHours();
  return hour >= 23 || hour <= 4;
}

export function clearProfileMemo() {
  profileMemo.clear();
}

export function buildTeamProfile(input: {
  league: LeagueId;
  teamId: string;
  teamAbbr: string;
  results: TeamResult[];
  asOf: string;
}): TeamProfile {
  const key = `${input.league}:${input.teamId}:${input.asOf}`;
  const cached = profileMemo.get(key);
  if (cached) return cached;

  const results = [...input.results].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const recent = results.slice(0, 10);
  const clippedRecentMargins = recent.map((row) => clipMargin(row.teamScore - row.oppScore, input.league));
  const clippedSeasonMargins = results.map((row) => clipMargin(row.teamScore - row.oppScore, input.league));
  const last = results[0];
  const restDays = last ? daysBetween(input.asOf, last.date) : null;
  const asOfMs = new Date(input.asOf).getTime();
  const gamesLast7 = results.filter((row) => {
    const age = (asOfMs - new Date(row.date).getTime()) / 86_400_000;
    return age > 0 && age <= 7;
  }).length;
  const gamesLast3 = results.filter((row) => {
    const age = (asOfMs - new Date(row.date).getTime()) / 86_400_000;
    return age > 0 && age <= 3;
  }).length;

  const profile: TeamProfile = {
    league: input.league,
    teamId: input.teamId,
    teamAbbr: input.teamAbbr,
    offAvg: average(recent.map((row) => row.teamScore)),
    defAvg: average(recent.map((row) => row.oppScore)),
    avgMargin: average(clippedRecentMargins),
    restDays: restDays == null ? null : Math.round(restDays * 10) / 10,
    lastGameHome: last ? last.home && !last.neutral : null,
    lastGameNight: last ? isNightGame(last.date) : null,
    lastOppAbbr: last ? (last.home ? input.teamAbbr : last.oppAbbr) : null,
    gamesLast7,
    gamesLast3,
    seasonAvg: average(results.map((row) => row.teamScore)),
    seasonDefAvg: average(results.map((row) => row.oppScore)),
    seasonMargin: average(clippedSeasonMargins),
    recentMargin5: average(results.slice(0, 5).map((row) => clipMargin(row.teamScore - row.oppScore, input.league))),
    sample: recent.length,
    seasonSample: results.length,
  };
  if (profileMemo.size > 400) profileMemo.clear();
  profileMemo.set(key, profile);
  return profile;
}
