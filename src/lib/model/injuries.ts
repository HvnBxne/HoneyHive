import { LEAGUE_MAP } from "../leagues";
import { cached, fetchJson, normalizeName } from "../http";
import type { LeagueId } from "../types";

export type InjuryFlag = {
  name: string;
  status: string;
  team?: string;
  teamAbbr?: string;
  position?: string;
  playerId?: string;
};

export function unavailableStatus(status: string) {
  const text = status.trim();
  if (!text) return false;
  if (/^(ir|pup|nfi)$/i.test(text)) return true;
  return /\b(out|ir|injured reserve|pup|nfi|physically unable to perform|non[- ]football injury|non[- ]football illness|suspended|suspension|inactive|doubtful)\b/i.test(text);
}

function unavailable(status: string) {
  return unavailableStatus(status);
}

function initialLast(name: string) {
  const parts = normalizeName(name).split(" ").filter(Boolean);
  if (parts.length < 2) return "";
  return `${parts[0][0]} ${parts[parts.length - 1]}`;
}

const TEAM_ALIAS: Record<string, string> = {
  JAC: "JAX",
  WAS: "WSH",
  NY: "NYK",
  GS: "GSW",
  NO: "NOP",
  SA: "SAS",
  UTAH: "UTA",
  PHO: "PHX",
  BK: "BKN",
  BRK: "BKN",
};

export function canonicalTeamAbbr(value?: string | null) {
  const abbr = (value ?? "").trim().toUpperCase();
  return TEAM_ALIAS[abbr] ?? abbr;
}

function sameTeam(flag: InjuryFlag, teamAbbr?: string | null) {
  if (!teamAbbr || !flag.teamAbbr) return true;
  return canonicalTeamAbbr(flag.teamAbbr) === canonicalTeamAbbr(teamAbbr);
}

export async function getLeagueInjuries(league: LeagueId): Promise<InjuryFlag[]> {
  return cached(`espn:injuries:${league}`, 10 * 60_000, async () => {
    const meta = LEAGUE_MAP[league];
    const data = await fetchJson<{
      injuries?: {
        displayName?: string;
        abbreviation?: string;
        injuries?: {
          status?: string;
          athlete?: {
            id?: string;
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
          teamAbbr: item.athlete?.team?.abbreviation ?? team.abbreviation,
          position: item.athlete?.position?.abbreviation,
          playerId: item.athlete?.id ? String(item.athlete.id) : undefined,
        });
      }
    }
    return rows;
  });
}

export function injuryForPlayer(
  player: { name: string; playerId?: string | null; teamAbbr?: string | null },
  injuries: InjuryFlag[],
) {
  if (player.playerId) {
    const byId = injuries.find((item) => item.playerId && item.playerId === player.playerId);
    if (byId) return byId;
  }
  const target = normalizeName(player.name);
  const exact = injuries.find((item) => normalizeName(item.name) === target && sameTeam(item, player.teamAbbr));
  if (exact) return exact;
  const initial = initialLast(player.name);
  if (initial && player.teamAbbr) {
    const fuzzy = injuries.find((item) => sameTeam(item, player.teamAbbr) && initialLast(item.name) === initial);
    if (fuzzy) return fuzzy;
  }
  const named = injuries.filter((item) => normalizeName(item.name) === target);
  if (named.length === 1) return named[0];
  if (!player.teamAbbr) return named[0] ?? null;
  return null;
}

export function injuryFor(name: string, injuries: InjuryFlag[]) {
  return injuryForPlayer({ name }, injuries);
}

export function filterAvailablePropRows<T extends { playerName: string; espnPlayerId?: string; teamHint?: string | null }>(
  rows: T[],
  injuries: InjuryFlag[],
) {
  return rows.filter((row) => !injuryBlocksPick(injuryForPlayer({ name: row.playerName, playerId: row.espnPlayerId, teamAbbr: row.teamHint }, injuries)));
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
  const team = canonicalTeamAbbr(abbr);
  return injuries.filter((item) => canonicalTeamAbbr(item.teamAbbr) === team || (item.team && normalizeName(item.team) === teamName));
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
