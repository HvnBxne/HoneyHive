import { LEAGUE_MAP } from "./leagues";
import {
  cached,
  fetchJson,
  normalizeName,
  nowIso,
  parseAmerican,
  parseLine,
} from "./http";
import { normalizeTeamAbbr } from "./hit-rates";
import { unavailableStatus, type InjuryFlag } from "./model/injuries";
import { boardNeedsAdvance, etDateStamp, gameIsOpen } from "./upcoming-slate";
import type {
  Game,
  GameLogEntry,
  GameOdds,
  LeagueId,
  MarketLine,
  PlayerProfile,
  TeamRef,
} from "./types";

const ESPN_TTL = 90_000;
const TEAM_TTL = 6 * 60 * 60_000;
const LOG_TTL = 10 * 60_000;

type EspnTeam = {
  id?: string;
  abbreviation?: string;
  displayName?: string;
  shortDisplayName?: string;
  name?: string;
  location?: string;
  nickname?: string;
  logo?: string;
  logos?: { href?: string }[];
  color?: string;
};

function mapTeam(raw: EspnTeam | undefined, extras?: Partial<TeamRef>): TeamRef {
  return {
    id: String(raw?.id ?? ""),
    abbr: raw?.abbreviation ?? "",
    name: raw?.displayName ?? raw?.name ?? "",
    shortName: raw?.shortDisplayName ?? raw?.name ?? "",
    location: raw?.location,
    nickname: raw?.nickname ?? raw?.name,
    logo: raw?.logo ?? raw?.logos?.[0]?.href,
    color: raw?.color,
    ...extras,
  };
}

function sideLine(node: unknown): MarketLine | undefined {
  if (!node || typeof node !== "object") return undefined;
  const obj = node as { close?: { line?: string; odds?: string }; open?: { line?: string; odds?: string }; line?: string; odds?: string };
  const close = obj.close ?? obj;
  const open = obj.open;
  return {
    line: parseLine(close.line),
    odds: parseAmerican(close.odds),
    openLine: parseLine(open?.line),
    openOdds: parseAmerican(open?.odds),
  };
}

function mapOdds(raw: Record<string, unknown> | undefined): GameOdds | null {
  if (!raw) return null;
  const moneyline = raw.moneyline as Record<string, unknown> | undefined;
  const pointSpread = raw.pointSpread as Record<string, unknown> | undefined;
  const total = raw.total as Record<string, unknown> | undefined;
  const provider = (raw.provider as { name?: string } | undefined)?.name ?? "DraftKings";
  return {
    provider,
    details: typeof raw.details === "string" ? raw.details : undefined,
    spreadHome: sideLine(pointSpread?.home),
    spreadAway: sideLine(pointSpread?.away),
    total: typeof raw.overUnder === "number" ? raw.overUnder : parseLine(raw.overUnder as string),
    over: sideLine(total?.over),
    under: sideLine(total?.under),
    mlHome: sideLine(moneyline?.home),
    mlAway: sideLine(moneyline?.away),
  };
}

function mapEvent(league: LeagueId, event: Record<string, unknown>): Game | null {
  const competitions = event.competitions as Record<string, unknown>[] | undefined;
  const comp = competitions?.[0];
  if (!comp) return null;
  const competitors = (comp.competitors as Record<string, unknown>[]) ?? [];
  const homeC = competitors.find((c) => c.homeAway === "home") ?? competitors[0];
  const awayC = competitors.find((c) => c.homeAway === "away") ?? competitors[1];
  const status = (event.status as { type?: Record<string, unknown> } | undefined)?.type ?? {};
  const notes = (comp.notes as { headline?: string }[] | undefined) ?? [];
  const venue = (comp.venue as { fullName?: string } | undefined)?.fullName;
  const oddsArr = (comp.odds as Record<string, unknown>[] | undefined) ?? [];
  const recordsHome = ((homeC?.records as { summary?: string }[]) ?? [])[0]?.summary;
  const recordsAway = ((awayC?.records as { summary?: string }[]) ?? [])[0]?.summary;
  const eventStatus = (event.status as { period?: number; displayClock?: string } | undefined) ?? {};
  const situation = comp.situation as
    | {
        possession?: string;
        possessionText?: string;
        shortDownDistanceText?: string;
        downDistanceText?: string;
        lastPlay?: { text?: string };
      }
    | undefined;
  const homeTeam = homeC?.team as EspnTeam | undefined;
  const awayTeam = awayC?.team as EspnTeam | undefined;
  const possessionId = situation?.possession ? String(situation.possession) : "";
  const possession =
    possessionId && possessionId === String(homeTeam?.id ?? "")
      ? homeTeam?.abbreviation
      : possessionId && possessionId === String(awayTeam?.id ?? "")
        ? awayTeam?.abbreviation
        : undefined;
  const situationText = [
    possession ? `${possession} ball` : situation?.possessionText,
    situation?.shortDownDistanceText ?? situation?.downDistanceText,
    situation?.lastPlay?.text,
  ]
    .filter(Boolean)
    .slice(0, 2)
    .join(" · ");
  return {
    id: String(event.id),
    league,
    name: String(event.name ?? ""),
    shortName: String(event.shortName ?? ""),
    startUtc: String(event.date ?? ""),
    status: String(status.name ?? ""),
    statusState: String(status.state ?? "pre"),
    statusDetail: String(status.shortDetail ?? status.detail ?? ""),
    completed: Boolean(status.completed),
    venue,
    neutral: Boolean(comp.neutralSite),
    headline: notes[0]?.headline,
    period: typeof eventStatus.period === "number" ? eventStatus.period : undefined,
    displayClock: eventStatus.displayClock,
    situation: situationText || undefined,
    possession,
    home: mapTeam(homeC?.team as EspnTeam, {
      score: homeC?.score !== undefined ? String(homeC.score) : undefined,
      record: recordsHome,
    }),
    away: mapTeam(awayC?.team as EspnTeam, {
      score: awayC?.score !== undefined ? String(awayC.score) : undefined,
      record: recordsAway,
    }),
    odds: mapOdds(oddsArr[0]),
    provenance: { kind: "LIVE", source: "ESPN", fetchedAt: nowIso() },
  };
}

function scoreboardUrl(league: LeagueId, dates?: string, week?: number) {
  const meta = LEAGUE_MAP[league];
  const params = new URLSearchParams();
  if (meta.scoreboardQuery) {
    for (const part of meta.scoreboardQuery.split("&")) {
      const [k, v] = part.split("=");
      params.set(k, v);
    }
  }
  if (dates) params.set("dates", dates);
  if (week != null) params.set("week", String(week));
  const qs = params.toString();
  return `https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/scoreboard${qs ? `?${qs}` : ""}`;
}

async function loadScoreboard(league: LeagueId, dates?: string, week?: number) {
  const data = await fetchJson<{
    events?: Record<string, unknown>[];
    season?: { year?: number; type?: number };
    week?: { number?: number };
    leagues?: { season?: { displayName?: string; type?: { name?: string } } }[];
  }>(scoreboardUrl(league, dates, week));
  const games = (data.events ?? []).map((e) => mapEvent(league, e)).filter(Boolean) as Game[];
  const seasonType = data.leagues?.[0]?.season?.type?.name ?? "";
  const farFuture =
    league === "mlb" &&
    games.length > 0 &&
    games.every((g) => new Date(g.startUtc).getTime() - Date.now() > 20 * 24 * 3600_000);
  const offseason = league === "mlb" && (farFuture || /off/i.test(seasonType) || games.every((g) => !g.odds));
  return {
    games,
    seasonLabel: data.leagues?.[0]?.season?.displayName,
    week: data.week?.number,
    offseason,
    fetchedAt: nowIso(),
  };
}

export async function getLiveScoreboard(league: LeagueId) {
  return cached(`espn:livescoreboard:${league}`, 15_000, () => loadScoreboard(league));
}

export async function getScoreboard(league: LeagueId, dates?: string, week?: number): Promise<{
  games: Game[];
  seasonLabel?: string;
  week?: number;
  offseason: boolean;
  fetchedAt: string;
}> {
  const key = `espn:scoreboard:${league}:${dates ?? "current"}:${week ?? "now"}`;
  return cached(key, ESPN_TTL, () => loadScoreboard(league, dates, week));
}

export async function getUpcomingScoreboard(league: LeagueId) {
  return cached(`espn:upcoming:${league}`, ESPN_TTL, async () => {
    const current = await loadScoreboard(league);
    if (league === "mlb" || !boardNeedsAdvance(current.games)) return current;
    if (league === "nfl" && current.week != null && current.week < 18) {
      try {
        const next = await loadScoreboard(league, undefined, current.week + 1);
        if (next.games.some(gameIsOpen)) return next;
      } catch {
        // Fall through to the date-based upcoming slate.
      }
    }
    const games: Game[] = [];
    const seen = new Set<string>();
    const days = 7;
    const boards = await Promise.all(
      Array.from({ length: days }, (_, offset) => loadScoreboard(league, etDateStamp(offset)).catch(() => null)),
    );
    for (const board of boards) {
      for (const game of board?.games ?? []) {
        if (seen.has(game.id) || !gameIsOpen(game)) continue;
        seen.add(game.id);
        games.push(game);
      }
    }
    games.sort((a, b) => new Date(a.startUtc).getTime() - new Date(b.startUtc).getTime());
    return games.length ? { ...current, games, week: current.week } : current;
  });
}

export async function getMlbResearchSlate() {
  const dates = ["20261101", "20261031", "20261028", "20261015", "20260928", "20260927"];
  const games: Game[] = [];
  const seen = new Set<string>();
  let researchDate: string | undefined;
  for (const date of dates) {
    try {
      const board = await getScoreboard("mlb", date);
      if (board.games.length && !researchDate) researchDate = date;
      for (const game of board.games) {
        if (seen.has(game.id)) continue;
        seen.add(game.id);
        games.push(game);
      }
    } catch {
      // try next date
    }
  }
  games.sort((a, b) => new Date(b.startUtc).getTime() - new Date(a.startUtc).getTime());
  return { games, offseason: true, fetchedAt: nowIso(), researchDate };
}

export async function getGameSummary(league: LeagueId, eventId: string) {
  const meta = LEAGUE_MAP[league];
  const key = `espn:summary:${league}:${eventId}`;
  return cached(key, ESPN_TTL, async () => {
    const data = await fetchJson<Record<string, unknown>>(
      `https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/summary?event=${eventId}`,
    );
    const header = data.header as { competitions?: Record<string, unknown>[] } | undefined;
    const injuries = ((data.injuries as Record<string, unknown>[]) ?? []).map((teamBlock) => {
      const team = teamBlock.team as EspnTeam | undefined;
      const items = ((teamBlock.injuries as Record<string, unknown>[]) ?? []).map((inj) => ({
        name: String((inj.athlete as { displayName?: string } | undefined)?.displayName ?? inj.athlete ?? ""),
        status: String(inj.status ?? ""),
        detail: String((inj.details as { type?: string } | undefined)?.type ?? inj.type ?? ""),
      }));
      return { team: team?.displayName ?? "", items };
    });
    const lastFive = ((data.lastFiveGames as Record<string, unknown>[]) ?? []).map((block) => ({
      team: String((block.team as EspnTeam | undefined)?.displayName ?? ""),
      games: ((block.events as Record<string, unknown>[]) ?? []).slice(0, 5).map((g) => ({
        opponent: String((g.opponent as { displayName?: string } | undefined)?.displayName ?? ""),
        result: String(g.gameResult ?? ""),
        score: String(g.score ?? ""),
        atVs: String(g.atVs ?? ""),
      })),
    }));
    const predictor = data.predictor as
      | { homeTeam?: { gameProjection?: string }; awayTeam?: { gameProjection?: string } }
      | undefined;
    const pickcenter = ((data.pickcenter as Record<string, unknown>[]) ?? [])[0] ?? null;
    const headerComp = header?.competitions?.[0];
    const headerOdds = headerComp?.odds;
    const dkLink = JSON.stringify(pickcenter ?? headerOdds ?? "");
    const dkEventId = dkLink.match(/draftkings\.com\/event\/(\d+)/)?.[1] ?? null;
    const { oddsFromHeader, oddsFromPickcenter } = await import("./lines");
    const stubGame = {
      statusState: String(((headerComp?.status as { type?: { state?: string } } | undefined)?.type?.state ?? "pre")),
      completed: Boolean((headerComp?.status as { type?: { completed?: boolean } } | undefined)?.type?.completed),
      away: { abbr: "" },
      home: { abbr: "" },
    } as Game;
    const odds = oddsFromPickcenter(stubGame, pickcenter) ?? oddsFromHeader(stubGame, headerOdds);
    return {
      injuries,
      lastFive,
      predictor: predictor
        ? {
            home: predictor.homeTeam?.gameProjection,
            away: predictor.awayTeam?.gameProjection,
          }
        : null,
      headerName: String((header?.competitions?.[0] as { competitors?: unknown } | undefined) ? "" : ""),
      odds,
      headerOdds,
      dkEventId,
      fetchedAt: nowIso(),
    };
  });
}

export async function getTeams(league: LeagueId): Promise<TeamRef[]> {
  const meta = LEAGUE_MAP[league];
  return cached(`espn:teams:${league}`, TEAM_TTL, async () => {
    const data = await fetchJson<{
      sports?: { leagues?: { teams?: { team?: EspnTeam }[] }[] }[];
    }>(`https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/teams?limit=400`);
    const teams = data.sports?.[0]?.leagues?.[0]?.teams ?? [];
    return teams.map((t) => mapTeam(t.team)).filter((t) => t.id);
  });
}

export async function searchPlayers(query: string, league?: LeagueId): Promise<PlayerProfile[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const key = `espn:search:${league ?? "all"}:${normalizeName(q)}`;
  return cached(key, 10 * 60_000, async () => {
    const data = await fetchJson<{
      items?: {
        id?: string;
        displayName?: string;
        league?: string;
        sport?: string;
        position?: { abbreviation?: string };
      }[];
    }>(`https://site.web.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(q)}&type=player&limit=20`);
    const leagueAlias: Record<string, LeagueId> = {
      nfl: "nfl",
      nba: "nba",
      mlb: "mlb",
      "college-football": "ncaaf",
    };
    return (data.items ?? [])
      .map((item) => {
        const mapped = leagueAlias[item.league ?? ""];
        if (!mapped) return null;
        if (league && mapped !== league) return null;
        const id = String(item.id);
        return {
          id,
          league: mapped,
          name: item.displayName ?? "",
          position: item.position?.abbreviation,
          headshot: `https://a.espncdn.com/i/headshots/${mapped === "ncaaf" ? "college-football" : mapped}/players/full/${id}.png`,
        } satisfies PlayerProfile;
      })
      .filter(Boolean) as PlayerProfile[];
  });
}

function roleFromLog(stats: Record<string, number>): GameLogEntry["role"] {
  const finite = Object.values(stats).some((value) => Number.isFinite(value));
  if (!finite) return "dnp";
  const attempts = stats.passingAttempts;
  if (Number.isFinite(attempts)) {
    if (attempts >= 15) return "start";
    if (attempts > 0) return "relief";
    return "unknown";
  }
  return "unknown";
}

function parseStatValue(raw: string | undefined): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (raw.includes("-") && /^\d+-/.test(raw)) {
    const made = Number(raw.split("-")[0]);
    return Number.isFinite(made) ? made : null;
  }
  const n = Number(String(raw).replace(/[^0-9.+-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

export async function getPlayerGameLog(
  league: LeagueId,
  athleteId: string,
  season?: string,
  timeoutMs?: number,
  includePostseason = false,
): Promise<{ player: PlayerProfile; games: GameLogEntry[]; labels: string[]; names: string[]; season?: string }> {
  const meta = LEAGUE_MAP[league];
  const seasonQs = season ? `?season=${season}` : league === "mlb" ? "?season=2026" : "";
  const key = `espn:gamelog:${league}:${athleteId}:${season ?? "current"}:${includePostseason ? "all" : "reg"}`;
  return cached(key, LOG_TTL, async () => {
    const data = await fetchJson<{
      labels?: string[];
      names?: string[];
      events?: Record<
        string,
        {
          gameDate?: string;
          atVs?: string;
          opponent?: { displayName?: string; abbreviation?: string };
          gameResult?: string;
          score?: string;
          team?: { abbreviation?: string; displayName?: string };
        }
      >;
      categories?: { displayName?: string; names?: string[]; events?: { eventId?: string; stats?: string[] }[] }[];
      seasonTypes?: {
        displayName?: string;
        categories?: { displayName?: string; names?: string[]; events?: { eventId?: string; stats?: string[] }[] }[];
      }[];
      athlete?: { displayName?: string; headshot?: { href?: string } };
    }>(
      `https://site.web.api.espn.com/apis/common/v3/sports/${meta.espnSport}/${meta.espnLeague}/athletes/${athleteId}/gamelog${seasonQs}`,
      timeoutMs ? { timeoutMs } : undefined,
    );
    const names = data.names ?? [];
    const regular =
      data.seasonTypes?.find((s) => /regular/i.test(s.displayName ?? "")) ?? data.seasonTypes?.[0];
    const seasonTypes = includePostseason ? (data.seasonTypes ?? (regular ? [regular] : [])) : regular ? [regular] : [];
    const categories = [...seasonTypes.flatMap((seasonType) => seasonType.categories ?? []), ...(data.categories ?? [])];
    const merged = new Map<string, GameLogEntry>();
    for (const cat of categories) {
      const catNames = cat.names?.length ? cat.names : names;
      for (const ev of cat.events ?? []) {
        const eventId = String(ev.eventId ?? "");
        const metaEv = data.events?.[eventId];
        if (!metaEv) continue;
        const key = eventId || `${metaEv.gameDate ?? ""}:${metaEv.opponent?.abbreviation ?? ""}`;
        const current = merged.get(key) ?? {
          eventId,
          date: metaEv.gameDate ?? "",
          opponent: metaEv.opponent?.displayName ?? "",
          opponentAbbr: normalizeTeamAbbr(metaEv.opponent?.abbreviation ?? ""),
          atVs: metaEv.atVs ?? "",
          home: metaEv.atVs === "vs",
          result: metaEv.gameResult,
          score: metaEv.score,
          stats: {},
        };
        catNames.forEach((name, idx) => {
          const raw = ev.stats?.[idx];
          if (raw == null || raw === "" || raw === "-" || raw === "--") return;
          const value = parseStatValue(raw);
          if (value === null) return;
          if (current.stats[name] == null) current.stats[name] = value;
        });
        merged.set(key, current);
      }
    }
    const games = [...merged.values()].map((game) => {
      const stats = { ...game.stats };
      if (league === "nfl" || league === "ncaaf") {
        const skill =
          stats.rushingTouchdowns != null ||
          stats.receivingTouchdowns != null ||
          stats.rushingYards != null ||
          stats.receivingYards != null ||
          stats.receptions != null ||
          stats.rushingAttempts != null;
        if (skill) {
          const tdParts = [stats.rushingTouchdowns, stats.receivingTouchdowns, stats.kickReturnTouchdowns, stats.puntReturnTouchdowns].filter(
            (value): value is number => typeof value === "number" && Number.isFinite(value),
          );
          if (tdParts.length) stats.anytimeTouchdowns = tdParts.reduce((sum, value) => sum + value, 0);
        }
      }
      return { ...game, stats, role: roleFromLog(stats) };
    });
    games.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const team = Object.values(data.events ?? {})[0]?.team;
    return {
      player: {
        id: athleteId,
        league,
        name: data.athlete?.displayName ?? team?.displayName ?? athleteId,
        team: team?.abbreviation,
        headshot:
          data.athlete?.headshot?.href ??
          `https://a.espncdn.com/i/headshots/${league === "ncaaf" ? "college-football" : league}/players/full/${athleteId}.png`,
      },
      games,
      labels: data.labels ?? [],
      names,
      season: regular?.displayName,
    };
  });
}

type RosterAthlete = {
  id?: string;
  displayName?: string;
  position?: { abbreviation?: string };
  status?: { name?: string; type?: string; abbreviation?: string };
  injuries?: { status?: string }[];
  group?: string;
};

function rosterUnavailableStatus(athlete: RosterAthlete) {
  const injury = athlete.injuries?.find((item) => item.status)?.status;
  if (athlete.group === "injuredReserveOrOut") return injury && unavailableStatus(injury) ? injury : "Injured Reserve";
  if (athlete.group === "suspended") return "Suspended";
  if (injury && unavailableStatus(injury)) return injury;
  const status = athlete.status?.abbreviation || athlete.status?.name || athlete.status?.type || "";
  if (unavailableStatus(status)) return status;
  return null;
}

async function loadLeagueRoster(league: LeagueId) {
  const meta = LEAGUE_MAP[league];
  return cached(`espn:roster-index:${league}`, TEAM_TTL, async () => {
    const teams = league === "ncaaf" ? (await getScoreboard("ncaaf")).games.flatMap((game) => [game.home, game.away]) : await getTeams(league);
    const unique = [...new Map(teams.map((team) => [team.id, team])).values()].filter((team) => team.id);
    const index: Record<string, { id: string; position: string; team: string }> = {};
    const injuries: InjuryFlag[] = [];
    for (let i = 0; i < unique.length; i += 8) {
      const chunk = unique.slice(i, i + 8);
      const rosters = await Promise.all(
        chunk.map(async (team) => {
          try {
            const data = await fetchJson<{ athletes?: (RosterAthlete & { items?: RosterAthlete[]; position?: string | { abbreviation?: string } })[] }>(
              `https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/teams/${team.id}/roster`,
            );
            const athletes = (data.athletes ?? []).flatMap((group) => {
              const groupName = typeof group.position === "string" ? group.position : undefined;
              const items = group.items ?? (group.displayName ? [group] : []);
              return items.map((athlete) => ({ ...athlete, group: groupName }));
            });
            return { team, athletes };
          } catch {
            return { team, athletes: [] as RosterAthlete[] };
          }
        }),
      );
      for (const roster of rosters) {
        for (const athlete of roster.athletes) {
          const name = normalizeName(athlete.displayName ?? "");
          const position = athlete.position?.abbreviation;
          if (name && position) index[name] = { id: String(athlete.id ?? ""), position, team: roster.team.abbr };
          const status = rosterUnavailableStatus(athlete);
          if (!status || !athlete.displayName) continue;
          injuries.push({
            name: athlete.displayName,
            status,
            team: roster.team.name,
            teamAbbr: roster.team.abbr,
            position,
            playerId: athlete.id ? String(athlete.id) : undefined,
          });
        }
      }
    }
    return { index, injuries };
  });
}

export async function getLeaguePlayerIndex(league: LeagueId) {
  return (await loadLeagueRoster(league)).index;
}

export async function getLeagueRosterInjuries(league: LeagueId) {
  return (await loadLeagueRoster(league)).injuries;
}

export async function getPlayerPosition(league: LeagueId, athleteId: string): Promise<string | null> {
  const meta = LEAGUE_MAP[league];
  return cached(`espn:position:${league}:${athleteId}`, TEAM_TTL, async () => {
    const data = await fetchJson<{ position?: { abbreviation?: string } }>(
      `https://site.web.api.espn.com/apis/common/v3/sports/${meta.espnSport}/${meta.espnLeague}/athletes/${athleteId}`,
    );
    return data.position?.abbreviation ?? null;
  });
}

export async function findPlayerId(league: LeagueId, name: string): Promise<string | null> {
  const hits = await searchPlayers(name, league);
  const target = normalizeName(name);
  const exact = hits.find((h) => normalizeName(h.name) === target);
  return exact?.id ?? hits[0]?.id ?? null;
}

export function gameSearchBlob(game: Game) {
  return normalizeName(
    [
      game.name,
      game.shortName,
      game.headline,
      game.home.name,
      game.home.abbr,
      game.home.shortName,
      game.home.location,
      game.home.nickname,
      game.away.name,
      game.away.abbr,
      game.away.shortName,
      game.away.location,
      game.away.nickname,
      game.league,
      "vs",
      "at",
    ]
      .filter(Boolean)
      .join(" "),
  );
}
