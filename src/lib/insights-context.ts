import { applyPreferredBookToGames } from "./book-lines";
import { nowIso } from "./http";
import { getBoardWithLines } from "./lines";
import { fallbackAllowed, getLeagueInjuries, leagueAverageAllowed } from "./model";
import { getProps, uniquePropRows } from "./props";
import { LEAGUE_MAP } from "./leagues";
import { getLeagueRosterInjuries } from "./espn";
import { getModelRatingsSlate } from "./data-engine";
import { mergeStatyxInjuries, type StatyxSlate } from "./statyx";
import { loadSnapshot, snapshotLeague } from "./snapshot";
import { getTeamSeasonResults, mapPool, type TeamResult } from "./team-results";
import type { PreferredBookId } from "./sportsbooks";
import type { Game, LeagueId, PropRow } from "./types";
import type { InjuryFlag } from "./model/injuries";
import { openSlate } from "./upcoming-slate";

export type InsightsLeagueContext = {
  league: LeagueId;
  bookId: PreferredBookId;
  games: Game[];
  slate: Game[];
  props: PropRow[];
  mergedInjuries: InjuryFlag[];
  statyx: StatyxSlate;
  seasonResults: Map<string, TeamResult[]>;
  allowanceResults: Map<string, TeamResult[]>;
  leagueAvg: number;
  dataCutoff: string;
};

async function propsForLeague(league: LeagueId, snapshotProps: PropRow[]) {
  const markets = LEAGUE_MAP[league].propMarkets;
  const groups = await Promise.all(markets.map((market) => getProps(league, market.key).catch(() => ({ rows: [] as PropRow[] }))));
  const live = uniquePropRows(groups.flatMap((group) => group.rows));
  return live.length ? live : snapshotProps;
}

export async function buildInsightsLeagueContext(league: LeagueId, bookId: PreferredBookId = "all"): Promise<InsightsLeagueContext> {
  const snapshot = await loadSnapshot();
  const saved = snapshotLeague(snapshot, league);
  let games: Game[] = [];
  try {
    const board = await getBoardWithLines(league);
    if (league === "mlb" && board.offseason) {
      return {
        league,
        bookId,
        games: [],
        slate: [],
        props: [],
        mergedInjuries: [],
        statyx: await getModelRatingsSlate(league),
        seasonResults: new Map(),
        allowanceResults: new Map(),
        leagueAvg: fallbackAllowed(league),
        dataCutoff: nowIso(),
      };
    }
    games = board.games;
  } catch {
    games = saved?.games ?? [];
  }
  if (!games.length) games = saved?.games ?? [];
  games = await applyPreferredBookToGames(league, games, bookId);
  const open = openSlate(games);
  const slate = (open.length ? open : games)
    .sort((a, b) => {
      const rank = (game: Game) => (game.statusState === "in" ? 0 : game.statusState === "pre" ? 1 : 2);
      return rank(a) - rank(b) || new Date(a.startUtc).getTime() - new Date(b.startUtc).getTime();
    })
    .slice(0, 16);

  const [props, injuries, rosterInjuries, statyx] = await Promise.all([
    propsForLeague(league, saved?.props ?? []).catch(() => saved?.props ?? []),
    getLeagueInjuries(league).catch(() => []),
    getLeagueRosterInjuries(league).catch(() => []),
    getModelRatingsSlate(league),
  ]);
  const mergedInjuries = mergeStatyxInjuries(mergeStatyxInjuries(injuries, rosterInjuries), statyx.injuries);
  const teamIds = [...new Set(slate.flatMap((game) => [game.away.id, game.home.id]).filter(Boolean))];
  const resultRows = await mapPool(teamIds, 8, async (teamId) => [teamId, await getTeamSeasonResults(league, teamId).catch(() => [])] as const);
  const seasonResults = new Map(resultRows);
  const allowanceResults = new Map([...seasonResults.entries()].map(([teamId, rows]) => [teamId, rows.slice(0, 10)] as const));
  const leagueAvg = leagueAverageAllowed(allowanceResults, fallbackAllowed(league));
  const dataCutoff = props[0]?.provenance.fetchedAt ?? nowIso();
  return { league, bookId, games, slate, props, mergedInjuries, statyx, seasonResults, allowanceResults, leagueAvg, dataCutoff };
}
