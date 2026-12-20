import type { TeamResult } from "../team-results";

export type TotalHistoryInput = TeamResult & {
  teamId?: string;
  league?: string;
  season?: number | string;
  completed?: boolean;
};

export type TotalHistoryGame = {
  eventId: string;
  date: string;
  total: number;
  teamIds: [string, string];
  key: string;
};

export type TotalHistory = {
  season: TotalHistoryGame[];
  recent: TotalHistoryGame[];
};

function validDate(value: string) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function finiteScore(value: number) {
  return typeof value === "number" && Number.isFinite(value);
}

function gameKey(row: TotalHistoryInput, teamId: string, kickoff: number) {
  const league = row.league ?? "";
  const season = row.season == null ? "" : String(row.season);
  if (row.eventId) return `${league}:${season}:${row.eventId}`;
  const ids = [teamId, row.oppId || ""].filter(Boolean).sort();
  return `${league}:${season}:${kickoff}:${ids.join("-")}`;
}

function attach(teamId: string, rows: TotalHistoryInput[]) {
  return rows.map((row) => ({ ...row, teamId: row.teamId || teamId }));
}

export function buildTotalHistory(
  awayTeamId: string,
  awayResults: TotalHistoryInput[],
  homeTeamId: string,
  homeResults: TotalHistoryInput[],
  asOf: string,
  scope?: { league?: string; season?: number | string },
): TotalHistory {
  const asOfTime = validDate(asOf);
  const merged = [...attach(awayTeamId, awayResults), ...attach(homeTeamId, homeResults)];
  const unique = new Map<string, TotalHistoryGame>();

  for (const row of merged) {
    const kickoff = validDate(row.date);
    if (kickoff == null || asOfTime == null) continue;
    if (kickoff >= asOfTime) continue;
    if (row.completed === false) continue;
    if (!finiteScore(row.teamScore) || !finiteScore(row.oppScore)) continue;
    if (scope?.league && row.league && row.league !== scope.league) continue;
    if (scope?.season != null && row.season != null && String(row.season) !== String(scope.season)) continue;
    const teamId = row.teamId || "";
    const key = gameKey(row, teamId, kickoff);
    const ids = [teamId, row.oppId || ""].filter(Boolean).sort() as [string, string];
    const next: TotalHistoryGame = {
      eventId: row.eventId || key,
      date: row.date,
      total: row.teamScore + row.oppScore,
      teamIds: ids.length === 2 ? ids : [teamId, row.oppId || ""],
      key,
    };
    const prev = unique.get(key);
    if (!prev || next.eventId < prev.eventId || (next.eventId === prev.eventId && next.teamIds.join() < prev.teamIds.join())) {
      unique.set(key, next);
    }
  }

  const season = [...unique.values()].sort((a, b) => {
    const delta = Date.parse(b.date) - Date.parse(a.date);
    if (delta) return delta;
    return a.eventId.localeCompare(b.eventId);
  });
  return { season, recent: season.slice(0, 10) };
}
