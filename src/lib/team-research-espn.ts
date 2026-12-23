import { getPlayerGameLog, getTeams, getUpcomingScoreboard } from "./espn";
import { espnHeadshotUrl } from "./headshots";
import { cached, fetchJson, normalizeName, nowIso } from "./http";
import { LEAGUE_MAP } from "./leagues";
import { getLeagueInjuries, injuryForPlayer } from "./model/injuries";
import { getProps } from "./props";
import {
  activeTeamPlayers,
  buildNextUpcomingGame,
  compareSeasons,
  gameLogColumns,
  isPitcher,
  primarySeasonCategory,
  seasonStatKeys,
  type NextGameOpponent,
  type NextUpcomingGame,
  type PostedStatLine,
  type ResearchGame,
  type RosterPlayer,
  type ScheduledTeamGame,
  type SeasonStat,
  type TeamDirectoryEntry,
} from "./team-research";
import type { LeagueId } from "./types";

const DIRECTORY_TTL = 60 * 60_000;
const TEAM_TTL = 10 * 60_000;
const PLAYER_TTL = 10 * 60_000;
const SCHEDULE_TTL = 2 * 60_000;

type StatRow = { name?: string; displayValue?: string; abbreviation?: string };
type StatCategory = { name?: string; stats?: StatRow[] };

type EspnAthlete = {
  id?: string;
  displayName?: string;
  shortName?: string;
  jersey?: string;
  headshot?: { href?: string };
  position?: { abbreviation?: string };
  injuries?: { status?: string; type?: { description?: string; abbreviation?: string } }[];
  status?: { name?: string; abbreviation?: string };
};

type RosterGroup = EspnAthlete & {
  position?: string | { abbreviation?: string };
  items?: EspnAthlete[];
};

function injuryLabel(athlete: EspnAthlete, group?: string) {
  const injury = athlete.injuries?.find((item) => item.status || item.type?.description);
  const status = injury?.status || injury?.type?.description || injury?.type?.abbreviation || "";
  if (status) return status;
  if (group === "injuredReserveOrOut") return "Injured Reserve";
  if (group === "suspended") return "Suspended";
  const rosterStatus = athlete.status?.abbreviation || athlete.status?.name || "";
  if (/out|injured|reserve|doubtful|suspend/i.test(rosterStatus)) return rosterStatus;
  return undefined;
}

function headshotFor(league: LeagueId, athlete: EspnAthlete) {
  return athlete.headshot?.href || espnHeadshotUrl(league, athlete.id ? String(athlete.id) : undefined);
}

function shortName(name: string, short?: string) {
  if (short) return short;
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0][0]}. ${parts[parts.length - 1]}` : name;
}

async function loadStandings(league: LeagueId) {
  const meta = LEAGUE_MAP[league];
  const group = league === "ncaaf" ? "?group=80" : "";
  return cached(`espn:standings:${league}`, DIRECTORY_TTL, async () => {
    const data = await fetchJson<{
      children?: StandingsNode[];
      standings?: { entries?: StandingsEntry[] };
    }>(`https://site.api.espn.com/apis/v2/sports/${meta.espnSport}/${meta.espnLeague}/standings${group}`);
    const entries: StandingsEntry[] = [];
    const walk = (node: StandingsNode) => {
      entries.push(...(node.standings?.entries ?? []));
      for (const child of node.children ?? []) walk(child);
    };
    for (const child of data.children ?? []) walk(child);
    if (data.standings?.entries) entries.push(...data.standings.entries);
    return entries;
  });
}

type StandingsNode = {
  children?: StandingsNode[];
  standings?: { entries?: StandingsEntry[] };
};

type StandingsEntry = {
  team?: {
    id?: string;
    abbreviation?: string;
    displayName?: string;
    shortDisplayName?: string;
    logos?: { href?: string }[];
  };
  stats?: { name?: string; displayValue?: string; summary?: string }[];
};

function standingStat(entry: StandingsEntry | undefined, name: string) {
  const stat = entry?.stats?.find((item) => item.name === name);
  return stat?.displayValue || stat?.summary || "";
}

function standingPerGame(entry: StandingsEntry | undefined, totalName: string, averageName: string) {
  const average = standingStat(entry, averageName);
  if (average) return average;
  const total = Number(standingStat(entry, totalName));
  const played = Number(standingStat(entry, "gamesPlayed"));
  const wins = Number(standingStat(entry, "wins"));
  const losses = Number(standingStat(entry, "losses"));
  const ties = Number(standingStat(entry, "ties"));
  const games = Number.isFinite(played) && played > 0 ? played : wins + losses + (Number.isFinite(ties) ? ties : 0);
  if (!Number.isFinite(total) || !Number.isFinite(games) || games <= 0) return "";
  return (total / games).toFixed(1);
}

export async function getTeamDirectory(league: LeagueId): Promise<TeamDirectoryEntry[]> {
  return cached(`team-directory:${league}`, DIRECTORY_TTL, async () => {
    const standings = await loadStandings(league).catch(() => [] as StandingsEntry[]);
    const byId = new Map(standings.map((entry) => [String(entry.team?.id ?? ""), entry]));
    if (league === "ncaaf" && standings.length) {
      const teams: TeamDirectoryEntry[] = [];
      for (const entry of standings) {
        const team = entry.team;
        const id = String(team?.id ?? "");
        if (!id) continue;
        teams.push({
          id,
          league,
          abbr: team?.abbreviation ?? "",
          name: team?.displayName ?? team?.shortDisplayName ?? "",
          shortName: team?.shortDisplayName ?? team?.abbreviation ?? "",
          logo: team?.logos?.[0]?.href,
          record: standingStat(entry, "overall") || undefined,
        });
      }
      return teams.sort((a, b) => a.name.localeCompare(b.name));
    }
    const teams = await getTeams(league);
    return teams
      .map((team) => {
        const entry = byId.get(team.id);
        return {
          id: team.id,
          league,
          abbr: team.abbr,
          name: team.name,
          shortName: team.shortName,
          logo: team.logo,
          color: team.color,
          record: standingStat(entry, "overall") || team.record,
        } satisfies TeamDirectoryEntry;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  });
}

function categoryStats(categories: StatCategory[], categoryName?: string) {
  const map = new Map<string, string>();
  for (const category of categories) {
    if (categoryName && category.name !== categoryName) continue;
    for (const stat of category.stats ?? []) {
      if (stat.name && stat.displayValue && !map.has(stat.name)) map.set(stat.name, stat.displayValue);
    }
  }
  return map;
}

function pickStats(source: Map<string, string>, wanted: { name: string; label: string }[]) {
  return wanted
    .map((item) => {
      const value = source.get(item.name);
      return value ? { label: item.label, value } : null;
    })
    .filter((item): item is { label: string; value: string } => Boolean(item));
}

async function loadTeamStatistics(league: LeagueId, teamId: string) {
  const meta = LEAGUE_MAP[league];
  return cached(`espn:team-stats:${league}:${teamId}`, TEAM_TTL, async () => {
    const data = await fetchJson<{
      requestedSeason?: { year?: number; displayName?: string };
      results?: {
        stats?: { categories?: StatCategory[] };
        opponent?: StatCategory[] | { categories?: StatCategory[] };
      };
    }>(`https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/teams/${teamId}/statistics?seasontype=2`);
    const opponent = Array.isArray(data.results?.opponent)
      ? data.results.opponent
      : data.results?.opponent?.categories ?? [];
    return {
      seasonLabel: data.requestedSeason?.displayName || String(data.requestedSeason?.year ?? ""),
      own: data.results?.stats?.categories ?? [],
      opponent,
    };
  });
}

async function loadRosterPlayers(league: LeagueId, teamId: string) {
  const meta = LEAGUE_MAP[league];
  const data = await fetchJson<{ athletes?: RosterGroup[] }>(
    `https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/teams/${teamId}/roster`,
  );
  const players: RosterPlayer[] = [];
  for (const group of data.athletes ?? []) {
    const groupName = typeof group.position === "string" ? group.position : "";
    const items = group.items ?? (group.displayName ? [group] : []);
    for (const athlete of items) {
      const id = String(athlete.id ?? "");
      const name = athlete.displayName ?? "";
      if (!id || !name) continue;
      if (groupName === "practiceSquad" || groupName === "specialTeam" || groupName === "injuredReserveOrOut" || groupName === "suspended") {
        continue;
      }
      players.push({
        id,
        name,
        shortName: shortName(name, athlete.shortName),
        position: athlete.position?.abbreviation ?? "",
        jersey: athlete.jersey,
        headshot: headshotFor(league, athlete),
        injury: injuryLabel(athlete, groupName),
        status: athlete.status?.name || athlete.status?.abbreviation,
        group: groupName || (isPitcher(athlete.position?.abbreviation) ? "pitching" : "roster"),
      });
    }
  }
  return players;
}

async function loadDepthStarters(league: LeagueId, teamId: string) {
  const meta = LEAGUE_MAP[league];
  try {
    const data = await fetchJson<{
      depthchart?: { positions?: Record<string, { athletes?: { id?: string }[] }> }[];
    }>(`https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/teams/${teamId}/depthcharts`);
    const starters = new Map<string, string>();
    for (const chart of data.depthchart ?? []) {
      for (const [slot, node] of Object.entries(chart.positions ?? {})) {
        const athlete = node.athletes?.[0];
        if (athlete?.id && !starters.has(String(athlete.id))) starters.set(String(athlete.id), slot.toUpperCase());
      }
    }
    return starters;
  } catch {
    return new Map<string, string>();
  }
}

function teamStatCards(
  league: LeagueId,
  ownCategories: StatCategory[],
  opponentCategories: StatCategory[],
  standing: StandingsEntry | undefined,
) {
  if (league === "nba") {
    return {
      offense: pickStats(categoryStats(ownCategories, "offensive"), [
        { name: "avgPoints", label: "PPG" },
        { name: "fieldGoalPct", label: "FG%" },
        { name: "threePointFieldGoalPct", label: "3P%" },
        { name: "avgAssists", label: "Assists" },
      ]).concat(pickStats(categoryStats(ownCategories, "general"), [{ name: "avgRebounds", label: "Rebounds" }])),
      defense: [
        standingStat(standing, "avgPointsAgainst")
          ? { label: "Opp PPG", value: standingStat(standing, "avgPointsAgainst") }
          : null,
        ...pickStats(categoryStats(ownCategories, "defensive"), [
          { name: "avgSteals", label: "Steals" },
          { name: "avgBlocks", label: "Blocks" },
          { name: "avgDefensiveRebounds", label: "Def Reb" },
        ]),
      ].filter((item): item is { label: string; value: string } => Boolean(item)),
    };
  }
  if (league === "mlb") {
    return {
      offense: pickStats(categoryStats(ownCategories, "batting"), [
        { name: "avg", label: "AVG" },
        { name: "onBasePct", label: "OBP" },
        { name: "slugAvg", label: "SLG" },
        { name: "homeRuns", label: "HR" },
        { name: "runs", label: "R" },
        { name: "RBIs", label: "RBI" },
      ]),
      defense: [
        ...pickStats(categoryStats(ownCategories, "pitching"), [
          { name: "ERA", label: "ERA" },
          { name: "WHIP", label: "WHIP" },
          { name: "strikeouts", label: "K" },
          { name: "walks", label: "BB" },
          { name: "saves", label: "SV" },
        ]),
        ...pickStats(categoryStats(ownCategories, "fielding"), [{ name: "fieldingPct", label: "FLD%" }]),
      ],
    };
  }
  const pointsFor = standingPerGame(standing, "pointsFor", "avgPointsFor");
  const pointsAgainst = standingPerGame(standing, "pointsAgainst", "avgPointsAgainst");
  const opponent = opponentCategories.length ? opponentCategories : ownCategories;
  return {
    offense: [
      pointsFor ? { label: "PPG", value: pointsFor } : null,
      ...pickStats(categoryStats(ownCategories, "passing"), [
        { name: "netPassingYardsPerGame", label: "Pass Yds/G" },
        { name: "completionPct", label: "CMP%" },
        { name: "passingTouchdowns", label: "Pass TD" },
      ]),
      ...pickStats(categoryStats(ownCategories, "rushing"), [
        { name: "rushingYardsPerGame", label: "Rush Yds/G" },
        { name: "rushingTouchdowns", label: "Rush TD" },
      ]),
    ].filter((item): item is { label: string; value: string } => Boolean(item)),
    defense: [
      pointsAgainst ? { label: "Opp PPG", value: pointsAgainst } : null,
      ...pickStats(categoryStats(opponent, "passing"), [{ name: "netPassingYards", label: "Opp Pass Yds" }]),
      ...pickStats(categoryStats(opponent, "rushing"), [{ name: "rushingYards", label: "Opp Rush Yds" }]),
      ...pickStats(categoryStats(ownCategories, "defensive"), [{ name: "sacks", label: "Sacks" }]),
      ...pickStats(categoryStats(ownCategories, "defensiveInterceptions"), [{ name: "interceptions", label: "INT" }]),
    ].filter((item): item is { label: string; value: string } => Boolean(item)),
  };
}

type EspnScheduleTeam = {
  id?: string;
  abbreviation?: string;
  displayName?: string;
  shortDisplayName?: string;
  logo?: string;
  logos?: { href?: string }[];
};

type EspnScheduleEvent = {
  id?: string;
  date?: string;
  status?: { type?: { state?: string; completed?: boolean } };
  competitions?: {
    status?: { type?: { state?: string; completed?: boolean } };
    competitors?: {
      homeAway?: string;
      team?: EspnScheduleTeam;
    }[];
  }[];
};

function scheduleOpponent(team: EspnScheduleTeam | undefined): NextGameOpponent | null {
  const id = String(team?.id ?? "");
  if (!id) return null;
  return {
    id,
    abbr: team?.abbreviation ?? "",
    name: team?.displayName ?? team?.shortDisplayName ?? team?.abbreviation ?? "",
    shortName: team?.shortDisplayName ?? team?.abbreviation ?? team?.displayName ?? "",
    logo: team?.logo || team?.logos?.[0]?.href,
  };
}

function normalizeScheduleEvent(event: EspnScheduleEvent): ScheduledTeamGame | null {
  const competition = event.competitions?.[0];
  const competitors = competition?.competitors ?? [];
  const homeSide = competitors.find((item) => item.homeAway === "home") ?? competitors[0];
  const awaySide = competitors.find((item) => item.homeAway === "away") ?? competitors[1];
  const home = scheduleOpponent(homeSide?.team);
  const away = scheduleOpponent(awaySide?.team);
  const id = String(event.id ?? "");
  if (!id || !home || !away) return null;
  const status = competition?.status?.type ?? event.status?.type ?? {};
  return {
    id,
    startUtc: String(event.date ?? ""),
    statusState: String(status.state ?? "pre"),
    completed: Boolean(status.completed) || status.state === "post",
    homeId: home.id,
    awayId: away.id,
    home,
    away,
  };
}

async function fetchScheduleEvents(url: string) {
  const data = await fetchJson<{ events?: EspnScheduleEvent[] }>(url);
  return (data.events ?? []).map(normalizeScheduleEvent).filter((game): game is ScheduledTeamGame => Boolean(game));
}

async function loadTeamSchedule(league: LeagueId, teamId: string) {
  const meta = LEAGUE_MAP[league];
  return cached(`espn:team-schedule:${league}:${teamId}`, SCHEDULE_TTL, async () => {
    const base = `https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/teams/${teamId}/schedule`;
    const urls = [base];
    if (league === "ncaaf") {
      const year = new Date().getUTCFullYear();
      urls.push(`${base}?season=${year}&seasontype=2`, `${base}?season=${year}&seasontype=3`);
      if (new Date().getUTCMonth() <= 1) urls.push(`${base}?season=${year - 1}&seasontype=3`);
    }
    const boards = await Promise.all(urls.map((url) => fetchScheduleEvents(url).catch(() => [] as ScheduledTeamGame[])));
    const byId = new Map<string, ScheduledTeamGame>();
    for (const game of boards.flat()) byId.set(game.id, game);
    return [...byId.values()];
  });
}

async function loadTeamBranding(league: LeagueId, teamId: string) {
  const meta = LEAGUE_MAP[league];
  return cached(`espn:team-brand:${league}:${teamId}`, DIRECTORY_TTL, async () => {
    const data = await fetchJson<{
      team?: {
        color?: string;
        alternateColor?: string;
        nickname?: string;
        shortDisplayName?: string;
        logos?: { href?: string }[];
      };
    }>(`https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/teams/${teamId}`);
    return {
      color: data.team?.color,
      alternateColor: data.team?.alternateColor,
      nickname: data.team?.nickname || data.team?.shortDisplayName,
      logo: data.team?.logos?.[0]?.href,
    };
  });
}

function mapResearchGames(
  games: { eventId: string; date: string; opponent: string; opponentAbbr: string; atVs: string; result?: string; score?: string; stats: Record<string, number> }[],
): ResearchGame[] {
  return games.map((game) => ({
    eventId: game.eventId,
    date: game.date,
    opponent: game.opponent,
    opponentAbbr: game.opponentAbbr,
    atVs: game.atVs,
    result: game.result,
    score: game.score,
    stats: game.stats,
  }));
}

function previousSeasonParam(league: LeagueId) {
  const now = new Date();
  const year = now.getUTCFullYear();
  if (league === "nba") return String(now.getUTCMonth() >= 7 ? year : year - 1);
  return String(year - 1);
}

function postedStatLines(league: LeagueId, playerId: string, name: string, rows: { espnPlayerId?: string; playerName: string; market: string; marketKey: string; over: { line: number | null }; under: { line: number | null } }[]) {
  const markets = new Map(LEAGUE_MAP[league].propMarkets.map((market) => [market.key, market.stat]));
  const lines: PostedStatLine[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.espnPlayerId !== playerId && normalizeName(row.playerName) !== normalizeName(name)) continue;
    const stat = markets.get(row.marketKey);
    const line = row.over.line ?? row.under.line;
    if (!stat || line == null || !Number.isFinite(line) || seen.has(stat)) continue;
    seen.add(stat);
    lines.push({ stat, line, market: row.market });
  }
  return lines;
}

async function loadBreakdownIds(league: LeagueId) {
  const board = await getUpcomingScoreboard(league).catch(() => null);
  return (board?.games ?? []).map((game) => game.id);
}

async function loadNextUpcomingGame(league: LeagueId, teamId: string): Promise<NextUpcomingGame | null> {
  try {
    const [games, directory, breakdownIds] = await Promise.all([
      loadTeamSchedule(league, teamId),
      getTeamDirectory(league),
      loadBreakdownIds(league),
    ]);
    return buildNextUpcomingGame(
      league,
      teamId,
      games,
      directory.map((team) => team.id),
      breakdownIds,
    );
  } catch {
    return null;
  }
}

export async function getTeamResearch(league: LeagueId, teamId: string) {
  if (!/^\d+$/.test(teamId)) throw new Error("Unknown team");
  const research = await cached(`team-research:${league}:${teamId}`, TEAM_TTL, async () => {
    const [directory, roster, stats, starters, standings, branding, injuries] = await Promise.all([
      getTeamDirectory(league),
      loadRosterPlayers(league, teamId),
      loadTeamStatistics(league, teamId),
      loadDepthStarters(league, teamId),
      loadStandings(league).catch(() => [] as StandingsEntry[]),
      loadTeamBranding(league, teamId).catch(() => ({
        color: undefined,
        alternateColor: undefined,
        nickname: undefined,
        logo: undefined,
      })),
      getLeagueInjuries(league).catch(() => []),
    ]);
    const team = directory.find((item) => item.id === teamId);
    if (!team) throw new Error("Unknown team");
    const standing = standings.find((entry) => String(entry.team?.id ?? "") === teamId);
    const players = activeTeamPlayers(
      roster
        .map((player) => {
          const slot = starters.get(player.id);
          const flagged = slot ? { ...player, starter: true, slot } : player;
          const report = injuryForPlayer({ name: flagged.name, playerId: flagged.id, teamAbbr: team.abbr }, injuries);
          const injury = report?.status && !/^active$/i.test(report.status) ? report.status : flagged.injury;
          return injury && !/^active$/i.test(injury) ? { ...flagged, injury } : { ...flagged, injury: undefined };
        })
        .filter((player) => activeTeamPlayers([player]).length > 0),
    );
    const cards = teamStatCards(league, stats.own, stats.opponent, standing);
    return {
      league,
      team: {
        ...team,
        record: team.record || standingStat(standing, "overall") || undefined,
        color: branding.color || team.color,
        alternateColor: branding.alternateColor || team.alternateColor,
        nickname: branding.nickname || team.nickname || team.shortName,
        logo: branding.logo || team.logo,
      },
      seasonLabel: stats.seasonLabel,
      offenseStats: cards.offense,
      defenseStats: cards.defense,
      players,
      fetchedAt: nowIso(),
    };
  });
  const nextGame = await loadNextUpcomingGame(league, teamId);
  return { ...research, nextGame };
}

function categoryRows(category: {
  labels?: string[];
  names?: string[];
  statistics?: { season?: { year?: number; displayName?: string }; stats?: string[] }[];
}) {
  const labels = category.labels ?? [];
  return (category.statistics ?? []).map((row) => {
    const stats: SeasonStat[] = [];
    labels.forEach((label, index) => {
      const value = row.stats?.[index];
      if (value && value !== "-") stats.push({ label, value });
    });
    return {
      year: Number(row.season?.year),
      displayName: row.season?.displayName,
      stats,
      labels,
    };
  });
}

function selectSeasonStats(stats: SeasonStat[], wanted: { key: string; label: string }[]) {
  const byLabel = new Map(stats.map((stat) => [stat.label, stat.value]));
  const picked = wanted
    .map((item) => {
      const value = byLabel.get(item.key);
      return value ? { label: item.label, value } : null;
    })
    .filter((item): item is SeasonStat => Boolean(item));
  if (picked.length) return picked;
  return stats.slice(0, 6);
}

export async function getPlayerResearch(league: LeagueId, playerId: string, teamHint?: string) {
  if (!/^\d+$/.test(playerId)) throw new Error("Unknown player");
  return cached(`player-research:${league}:${playerId}`, PLAYER_TTL, async () => {
    const meta = LEAGUE_MAP[league];
    const seasonYear = String(new Date().getUTCFullYear());
    const previousYear = previousSeasonParam(league);
    const [profile, currentLog, previousLog, statsPayload, props] = await Promise.all([
      fetchJson<{
        athlete?: {
          id?: string;
          displayName?: string;
          jersey?: string;
          position?: { abbreviation?: string };
          headshot?: { href?: string };
          injuries?: { status?: string }[];
          team?: { abbreviation?: string; displayName?: string };
        };
      }>(`https://site.web.api.espn.com/apis/common/v3/sports/${meta.espnSport}/${meta.espnLeague}/athletes/${playerId}`),
      getPlayerGameLog(league, playerId, league === "ncaaf" ? seasonYear : undefined, undefined, true).catch(() => null),
      getPlayerGameLog(league, playerId, previousYear, undefined, true).catch(() => null),
      fetchJson<{
        categories?: {
          name?: string;
          labels?: string[];
          statistics?: { season?: { year?: number; displayName?: string }; stats?: string[] }[];
        }[];
      }>(
        `https://site.web.api.espn.com/apis/common/v3/sports/${meta.espnSport}/${meta.espnLeague}/athletes/${playerId}/stats${league === "ncaaf" ? `?season=${previousYear}` : ""}`,
      ).catch(() => ({ categories: [] })),
      getProps(league, "all").catch(() => ({ rows: [] })),
    ]);
    const log = currentLog?.games.length
      ? currentLog
      : {
          player: { id: playerId, league, name: profile.athlete?.displayName ?? playerId },
          games: [],
          labels: [],
          names: [],
        };
    const lastSeasonGames = mapResearchGames(previousLog?.games ?? []);
    const athlete = profile.athlete;
    const position = athlete?.position?.abbreviation || log.player.position;
    const categoryName = primarySeasonCategory(league, position);
    const category =
      statsPayload.categories?.find((item) => item.name === categoryName) ??
      statsPayload.categories?.find((item) => (item.statistics ?? []).length) ??
      null;
    const rows = category ? categoryRows(category) : [];
    const wanted = seasonStatKeys(league, position);
    const seasons = compareSeasons(
      league,
      rows.map((row) => ({
        year: row.year,
        displayName: row.displayName,
        stats: selectSeasonStats(row.stats, wanted),
      })),
    );
    const columns = gameLogColumns(league, position).filter((column) => log.games.some((game) => game.stats[column.key] != null));
    const name = athlete?.displayName || log.player.name;
    const postedLines = postedStatLines(league, playerId, name, props.rows);
    const prop = props.rows.find(
      (row) => row.espnPlayerId === playerId || normalizeName(row.playerName) === normalizeName(name),
    );
    return {
      player: {
        id: playerId,
        name,
        position,
        jersey: athlete?.jersey,
        team: athlete?.team?.abbreviation || log.player.team || teamHint,
        headshot: athlete?.headshot?.href || log.player.headshot || espnHeadshotUrl(league, playerId),
        injury: athlete?.injuries?.find((item) => item.status)?.status,
      },
      games: mapResearchGames(log.games),
      lastSeasonGames,
      postedLines,
      columns: columns.length ? columns : gameLogColumns(league, position),
      thisSeason: seasons.thisSeason,
      lastSeason: seasons.lastSeason,
      lastSeasonNote: seasons.lastSeasonNote,
      linesHref: prop ? `/props/${league}/${playerId}?name=${encodeURIComponent(name)}` : null,
      linesLabel: prop ? `${prop.market || "Lines"} posted` : null,
      fetchedAt: nowIso(),
    };
  });
}
