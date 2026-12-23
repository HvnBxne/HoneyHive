import { cloudStoreEnabled, redisCommand } from "./account-store";
import { getLeaguePlayerIndex, getLeagueRosterInjuries, getScoreboard, getTeams } from "./espn";
import { fetchJson, normalizeName } from "./http";
import { LEAGUE_MAP } from "./leagues";
import { loadGradeBox } from "./grade";
import { etDateStamp } from "./upcoming-slate";
import {
  buildInhouseSlate,
  reviveSlate,
  serializeSlate,
  type InhouseBoxGame,
  type InhouseDepthInput,
} from "./inhouse-engine";
import type { StatyxDepth, StatyxSlate } from "./statyx";
import type { LeagueId } from "./types";

const RATINGS_TTL_SEC = 6 * 60 * 60;
const FETCH_TIMEOUT_MS = 3000;
const memory = new Map<string, { expires: number; slate: StatyxSlate }>();

export function inhouseRatingsKey(league: string) {
  return `hh:ratings:${league}`;
}

async function mapPool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}

async function loadOfficialDepth(league: LeagueId, teamId: string, teamAbbr: string): Promise<StatyxDepth[]> {
  const meta = LEAGUE_MAP[league];
  try {
    const data = await fetchJson<{
      depthchart?: Array<{ positions?: Record<string, { athletes?: Array<{ displayName?: string; position?: { abbreviation?: string } }> }> }>;
      positions?: Record<string, { athletes?: Array<{ displayName?: string; position?: { abbreviation?: string } }> }>;
    }>(`https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/teams/${teamId}/depthcharts`, { timeoutMs: FETCH_TIMEOUT_MS });
    const charts = data.depthchart ?? (data.positions ? [{ positions: data.positions }] : []);
    const rows: StatyxDepth[] = [];
    for (const chart of charts) {
      for (const [position, group] of Object.entries(chart.positions ?? {})) {
        (group.athletes ?? []).forEach((athlete, index) => {
          if (!athlete.displayName) return;
          rows.push({
            playerName: athlete.displayName,
            teamAbbr,
            position: athlete.position?.abbreviation || position.toUpperCase(),
            depth: index + 1,
          });
        });
      }
    }
    return rows;
  } catch {
    return [];
  }
}

async function recentEventIds(league: LeagueId) {
  const stamps = Array.from({ length: league === "ncaaf" ? 8 : 14 }, (_, index) => etDateStamp(-index));
  const boards = await Promise.all(stamps.map((stamp) => getScoreboard(league, stamp).catch(() => null)));
  const ids = boards.flatMap((board) => (board?.games ?? []).filter((game) => game.completed || game.statusState === "post").map((game) => game.id));
  const unique = [...new Set(ids)];
  const cap = league === "nba" ? 60 : league === "ncaaf" ? 36 : 48;
  return unique.slice(0, cap);
}

function boxFromGrade(league: LeagueId, box: Awaited<ReturnType<typeof loadGradeBox>>, positions: Record<string, { id: string; position: string; team: string }>): InhouseBoxGame {
  return {
    eventId: box.eventId,
    homeAbbr: box.homeAbbr,
    awayAbbr: box.awayAbbr,
    homeScore: box.homeScore,
    awayScore: box.awayScore,
    players: box.players.map((player) => {
      const found = positions[normalizeName(player.name)];
      return {
        playerName: player.name,
        teamAbbr: found?.team || "",
        opponentAbbr: found?.team === box.homeAbbr ? box.awayAbbr : box.homeAbbr,
        position: found?.position || "",
        stats: player.stats,
      };
    }),
  };
}

export async function refreshInhouseRatings(league: LeagueId): Promise<StatyxSlate> {
  const [index, injuries, teams] = await Promise.all([
    getLeaguePlayerIndex(league).catch(() => ({}) as Record<string, { id: string; position: string; team: string }>),
    getLeagueRosterInjuries(league).catch(() => []),
    league === "ncaaf"
      ? getScoreboard(league).then((board) => [...new Map(board.games.flatMap((game) => [game.home, game.away]).map((team) => [team.id, team])).values()])
      : getTeams(league).catch(() => []),
  ]);
  const roster: InhouseDepthInput[] = Object.entries(index).map(([name, row]) => ({
    playerName: name,
    teamAbbr: row.team,
    position: row.position,
  }));
  const officialDepth = (
    await mapPool(teams.filter((team) => team.id), 6, (team) => loadOfficialDepth(league, team.id, team.abbr))
  ).flat();
  const eventIds = await recentEventIds(league);
  const boxes = (
    await mapPool(eventIds, 4, async (eventId) => {
      try {
        const box = await loadGradeBox(league, eventId);
        return boxFromGrade(league, box, index);
      } catch {
        return null;
      }
    })
  ).filter((box): box is InhouseBoxGame => Boolean(box));
  const slate = buildInhouseSlate({ league, roster, boxes, injuries, officialDepth });
  await writeInhouseRatings(league, slate);
  return slate;
}

export async function writeInhouseRatings(league: LeagueId, slate: StatyxSlate) {
  memory.set(league, { expires: Date.now() + RATINGS_TTL_SEC * 1000, slate });
  if (!cloudStoreEnabled()) return slate;
  try {
    await redisCommand(["SET", inhouseRatingsKey(league), JSON.stringify(serializeSlate(slate)), "EX", RATINGS_TTL_SEC]);
  } catch {
    // Keep the in-memory copy when cloud storage is unavailable.
  }
  return slate;
}

export async function readInhouseRatings(league: LeagueId) {
  if (cloudStoreEnabled()) {
    try {
      const raw = await redisCommand<string | ReturnType<typeof serializeSlate>>(["GET", inhouseRatingsKey(league)]);
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      const revived = reviveSlate(parsed as StatyxSlate);
      if (revived) {
        memory.set(league, { expires: Date.now() + RATINGS_TTL_SEC * 1000, slate: revived });
        return revived;
      }
    } catch {
      // Fall through to memory.
    }
  }
  const local = memory.get(league);
  if (local && local.expires > Date.now()) return local.slate;
  return local?.slate ?? null;
}

export async function refreshAllInhouseRatings(leagues: LeagueId[]) {
  const out: Partial<Record<LeagueId, boolean>> = {};
  for (const league of leagues) {
    try {
      await refreshInhouseRatings(league);
      out[league] = true;
    } catch {
      out[league] = false;
    }
  }
  return out;
}
