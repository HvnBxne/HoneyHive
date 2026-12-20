import { LEAGUE_MAP } from "./leagues";
import { cached, fetchJson } from "./http";
import type { LeagueId } from "./types";

export type TeamResult = {
  eventId: string;
  date: string;
  teamScore: number;
  oppScore: number;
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

export async function getRecentTeamResults(league: LeagueId, teamId: string, limit = 10): Promise<TeamResult[]> {
  if (!teamId) return [];
  return cached(`espn:team-results:${league}:${teamId}:${limit}`, 10 * 60_000, async () => {
    const meta = LEAGUE_MAP[league];
    const data = await fetchJson<{
      events?: {
        id?: string;
        date?: string;
        competitions?: {
          status?: { type?: { completed?: boolean } };
          competitors?: { id?: string; homeAway?: string; score?: unknown; team?: { id?: string } }[];
        }[];
      }[];
    }>(`https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/teams/${teamId}/schedule`);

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
      });
    }
    return rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, limit);
  });
}

export async function mapPool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}
