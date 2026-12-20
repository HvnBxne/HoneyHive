import { LEAGUE_MAP } from "./leagues";
import { cached, fetchJson } from "./http";
import type { LeagueId } from "./types";

export type TeamResult = {
  eventId: string;
  date: string;
  teamScore: number;
  oppScore: number;
  home: boolean;
  neutral: boolean;
  oppId: string;
  oppAbbr: string;
};

export type TeamSchedule = {
  results: TeamResult[];
  byeWeek: number | null;
  seasonYear: number | null;
};

type SchedulePayload = {
  byeWeek?: number;
  season?: { year?: number };
  events?: {
    id?: string;
    date?: string;
    competitions?: {
      neutralSite?: boolean;
      status?: { type?: { completed?: boolean } };
      competitors?: {
        id?: string;
        homeAway?: string;
        score?: unknown;
        team?: { id?: string; abbreviation?: string };
      }[];
    }[];
  }[];
};

function scoreValue(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim()) {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  if (raw && typeof raw === "object" && "value" in raw) {
    const n = Number((raw as { value?: unknown }).value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function scheduleUrl(league: LeagueId, teamId: string, query = "") {
  const meta = LEAGUE_MAP[league];
  return `https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/teams/${teamId}/schedule${query}`;
}

function parseResults(teamId: string, data: SchedulePayload): TeamResult[] {
  const rows: TeamResult[] = [];
  for (const event of data.events ?? []) {
    const comp = event.competitions?.[0];
    if (!comp?.status?.type?.completed) continue;
    const competitors = comp.competitors ?? [];
    const team = competitors.find((item) => String(item.team?.id ?? item.id ?? "") === String(teamId));
    const opp = competitors.find((item) => item !== team);
    const teamScore = scoreValue(team?.score);
    const oppScore = scoreValue(opp?.score);
    if (teamScore == null || oppScore == null) continue;
    rows.push({
      eventId: String(event.id ?? ""),
      date: String(event.date ?? ""),
      teamScore,
      oppScore,
      home: team?.homeAway === "home",
      neutral: Boolean(comp.neutralSite),
      oppId: String(opp?.team?.id ?? opp?.id ?? ""),
      oppAbbr: String(opp?.team?.abbreviation ?? ""),
    });
  }
  return rows;
}

export async function getTeamSchedule(league: LeagueId, teamId: string): Promise<TeamSchedule> {
  if (!teamId) return { results: [], byeWeek: null, seasonYear: null };
  return cached(`espn:team-schedule:${league}:${teamId}`, 10 * 60_000, async () => {
    const data = await fetchJson<SchedulePayload>(scheduleUrl(league, teamId));
    const byId = new Map<string, TeamResult>();
    for (const row of parseResults(teamId, data)) byId.set(row.eventId || `${row.date}:${row.oppId}`, row);

    // College postseason schedule pages often omit the regular season. Same ESPN schedule feed, one extra cached query.
    if (league === "ncaaf" && byId.size < 5) {
      const year = data.season?.year;
      const regular = await fetchJson<SchedulePayload>(
        scheduleUrl(league, teamId, `?seasontype=2${year ? `&season=${year}` : ""}`),
      ).catch(() => null);
      if (regular) {
        for (const row of parseResults(teamId, regular)) byId.set(row.eventId || `${row.date}:${row.oppId}`, row);
        if (typeof regular.byeWeek === "number" && data.byeWeek == null) data.byeWeek = regular.byeWeek;
      }
    }

    return {
      results: [...byId.values()].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
      byeWeek: typeof data.byeWeek === "number" ? data.byeWeek : null,
      seasonYear: typeof data.season?.year === "number" ? data.season.year : null,
    };
  });
}

export async function getTeamSeasonResults(league: LeagueId, teamId: string): Promise<TeamResult[]> {
  const schedule = await getTeamSchedule(league, teamId);
  return schedule.results;
}

export async function getRecentTeamResults(league: LeagueId, teamId: string, limit = 10): Promise<TeamResult[]> {
  const results = await getTeamSeasonResults(league, teamId);
  return results.slice(0, limit);
}

export async function mapPool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}
