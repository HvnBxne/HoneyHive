import { LEAGUE_MAP } from "../leagues";
import { cached, fetchJson, normalizeName } from "../http";
import type { LeagueId } from "../types";

export type InjuryFlag = {
  name: string;
  status: string;
  team?: string;
  teamAbbr?: string;
  position?: string;
};

function unavailable(status: string) {
  return /out|doubtful|injured reserve|suspension/i.test(status);
}

export async function getLeagueInjuries(league: LeagueId): Promise<InjuryFlag[]> {
  return cached(`espn:injuries:${league}`, 10 * 60_000, async () => {
    const meta = LEAGUE_MAP[league];
    const data = await fetchJson<{
      injuries?: {
        displayName?: string;
        injuries?: {
          status?: string;
          athlete?: {
            displayName?: string;
            position?: { abbreviation?: string };
            team?: { abbreviation?: string; displayName?: string };
          };
        }[];
      }[];
    }>(`https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/injuries`);
    const rows: InjuryFlag[] = [];
    for (const team of data.injuries ?? []) {
      for (const item of team.injuries ?? []) {
        const name = item.athlete?.displayName;
        if (!name) continue;
        rows.push({
          name,
          status: String(item.status ?? ""),
          team: item.athlete?.team?.displayName ?? team.displayName,
          teamAbbr: item.athlete?.team?.abbreviation,
          position: item.athlete?.position?.abbreviation,
        });
      }
    }
    return rows;
  });
}

export function injuryFor(name: string, injuries: InjuryFlag[]) {
  const target = normalizeName(name);
  return injuries.find((item) => normalizeName(item.name) === target) ?? null;
}

export function injuryBlocksPick(flag: InjuryFlag | null) {
  return Boolean(flag && unavailable(flag.status));
}

export function availabilityNote(flag: InjuryFlag | null) {
  if (!flag) return "Availability looks clear on the ESPN injury report.";
  if (unavailable(flag.status)) return `${flag.name} is listed ${flag.status}, so this pick is withheld.`;
  if (/questionable/i.test(flag.status)) return `${flag.name} is questionable, so availability confidence is lower.`;
  return `${flag.name} is listed ${flag.status}.`;
}

export function teamInjuryFlags(injuries: InjuryFlag[], abbr: string, name: string) {
  const teamName = normalizeName(name);
  return injuries.filter((item) => item.teamAbbr === abbr || (item.team && normalizeName(item.team) === teamName));
}

export function keyPlayerUnavailable(league: string, flags: InjuryFlag[]) {
  if (league === "nfl" || league === "ncaaf") {
    return flags.find((item) => item.position === "QB" && unavailable(item.status)) ?? null;
  }
  return null;
}

export function availabilityConfidence(flags: InjuryFlag[]) {
  const blocked = flags.filter((item) => unavailable(item.status)).length;
  const questionable = flags.filter((item) => /questionable/i.test(item.status)).length;
  if (!flags.length) return "Availability confidence is normal. No ESPN injury flags were listed for this team.";
  if (blocked) return `Availability confidence is lower: ESPN lists ${blocked} player${blocked === 1 ? "" : "s"} Out or Doubtful.`;
  if (questionable) return `Availability confidence is mixed: ESPN lists ${questionable} questionable player${questionable === 1 ? "" : "s"}.`;
  return "Availability confidence is normal after checking the ESPN injury report.";
}
