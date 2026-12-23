import { getLiveScoreboard } from "./espn";
import { espnHeadshotUrl } from "./headshots";
import { cached, fetchJson, normalizeName, nowIso } from "./http";
import { LEAGUE_MAP, MARKET_STAT } from "./leagues";
import { enrichGameLines } from "./lines";
import { findGameFromMatchup } from "./pick-legs";
import { fullPropMarket, shortPropMarket } from "./pick-label";
import { dedupeLivePropPicks } from "./live-prop-board";
import { getProps, uniquePropRows } from "./props";
import { canonicalSportsbookId } from "./sportsbooks";
import { getSplits, matchSplitToGame } from "./splits";
import type { Game, LeagueId, LiveGameCard, LivePick, LivePicksPayload, PropRow, SplitGame } from "./types";

const LIVE_LEAGUES: LeagueId[] = ["nfl", "nba", "ncaaf", "mlb"];

type LivePlayer = {
  name: string;
  id?: string;
  headshot?: string;
  stats: Record<string, number>;
};

type LiveSummary = {
  winProbHome: number | null;
  players: LivePlayer[];
};

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function clockMinutes(clock?: string) {
  if (!clock) return 0;
  const parts = clock.split(":").map(Number);
  if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) return parts[0] + parts[1] / 60;
  const n = Number(clock);
  return Number.isFinite(n) ? n : 0;
}

export function regulationMinutes(league: LeagueId) {
  if (league === "nba") return 48;
  if (league === "mlb") return 9;
  return 60;
}

export function elapsedGameMinutes(game: Game) {
  const period = game.period ?? 1;
  if (game.league === "mlb") return Math.max(0.5, period - (game.statusDetail.toLowerCase().includes("top") ? 0.5 : 0));
  const periodLen = game.league === "nba" ? 12 : 15;
  const regulationPeriods = game.league === "nba" ? 4 : 4;
  if (/half/i.test(game.statusDetail)) return periodLen * 2;
  if (period > regulationPeriods) {
    const otLen = game.league === "nba" ? 5 : 10;
    return regulationMinutes(game.league) + (period - regulationPeriods - 1) * otLen + (otLen - clockMinutes(game.displayClock));
  }
  const left = clockMinutes(game.displayClock);
  return Math.max(0.5, (period - 1) * periodLen + (periodLen - left));
}

function scoreOf(game: Game) {
  return (num(game.away.score) ?? 0) + (num(game.home.score) ?? 0);
}

function liveScoreText(game: Game) {
  return `${game.away.abbr} ${game.away.score ?? "—"} – ${game.home.score ?? "—"} ${game.home.abbr}`;
}

function liveClockText(game: Game) {
  return game.statusDetail || [game.displayClock, game.period ? `P${game.period}` : ""].filter(Boolean).join(" · ");
}

async function loadLiveSummary(league: LeagueId, eventId: string): Promise<LiveSummary> {
  const meta = LEAGUE_MAP[league];
  return cached(`espn:livesummary:${league}:${eventId}`, 15_000, async () => {
    const data = await fetchJson<Record<string, unknown>>(
      `https://site.api.espn.com/apis/site/v2/sports/${meta.espnSport}/${meta.espnLeague}/summary?event=${eventId}`,
    );
    const wp = ((data.winprobability as { homeWinPercentage?: number }[]) ?? []).at(-1);
    const players: LiveSummary["players"] = [];
    for (const team of ((data.boxscore as { players?: Record<string, unknown>[] } | undefined)?.players ?? []) as Record<string, unknown>[]) {
      for (const group of (team.statistics as Record<string, unknown>[]) ?? []) {
        const keys = ((group.keys as string[]) ?? []).map(String);
        for (const athlete of (group.athletes as Record<string, unknown>[]) ?? []) {
          const person = athlete.athlete as
            | { id?: string; displayName?: string; headshot?: { href?: string } | string }
            | undefined;
          const name = String(person?.displayName ?? "");
          if (!name) continue;
          const id = person?.id ? String(person.id) : undefined;
          const href = typeof person?.headshot === "string" ? person.headshot : person?.headshot?.href;
          let row = players.find((player) => player.name === name || (id && player.id === id));
          if (!row) {
            row = {
              name,
              id,
              headshot: href || espnHeadshotUrl(league, id),
              stats: {},
            };
            players.push(row);
          } else {
            if (!row.id && id) row.id = id;
            if (!row.headshot) row.headshot = href || espnHeadshotUrl(league, id || row.id);
          }
          const values = (athlete.stats as unknown[]) ?? [];
          keys.forEach((key, index) => {
            const value = num(values[index]);
            if (value != null) row!.stats[key] = value;
          });
        }
      }
    }
    return {
      winProbHome: asWinProb(typeof wp?.homeWinPercentage === "number" ? wp.homeWinPercentage : null),
      players,
    };
  });
}

function convictionFor(score: number): LivePick["conviction"] | null {
  if (score >= 72) return "High";
  if (score >= 48) return "Medium";
  return null;
}

function provenance(): LivePick["provenance"] {
  const fetchedAt = nowIso();
  return [
    { kind: "LIVE", source: "ESPN live scoreboard", fetchedAt },
    { kind: "MODEL", source: "HoneyHive live pick signal", fetchedAt },
  ];
}

function basePick(game: Game, partial: Omit<LivePick, "league" | "eventId" | "matchup" | "homeAbbr" | "awayAbbr" | "liveScore" | "liveClock" | "provenance">): LivePick {
  return {
    ...partial,
    league: game.league,
    eventId: game.id,
    matchup: `${game.away.abbr} @ ${game.home.abbr}`,
    homeAbbr: game.home.abbr,
    awayAbbr: game.away.abbr,
    homeLogo: game.home.logo,
    awayLogo: game.away.logo,
    homeScore: game.home.score,
    awayScore: game.away.score,
    liveScore: liveScoreText(game),
    liveClock: liveClockText(game),
    provenance: provenance(),
  };
}

function totalPick(game: Game, projected: number, elapsed: number): LivePick | null {
  const total = game.odds?.total;
  if (total == null) return null;
  if (elapsed < regulationMinutes(game.league) * 0.2) return null;
  const current = scoreOf(game);
  const gap = projected - total;
  if (Math.abs(gap) < 3) return null;
  const side = gap > 0 ? "over" : "under";
  if (side === "over" && current >= total) return null;
  if (side === "under" && current > total) return null;
  const score = Math.min(92, 50 + Math.abs(gap) * 4 + (elapsed >= regulationMinutes(game.league) * 0.4 ? 8 : 0));
  const conviction = convictionFor(score);
  if (!conviction) return null;
  const periodLabel = game.statusDetail || "live";
  return basePick(game, {
    id: `live:${game.id}:total:${side}`,
    kind: "total",
    conviction,
    score,
    title: `Live Total Pace Pick · ${side === "over" ? "Over" : "Under"}`,
    why: `On pace for ${Math.round(projected)} pts vs ${total} total in ${periodLabel} — Live ${side === "over" ? "Over" : "Under"} lean.`,
    selection: `Live ${side === "over" ? "Over" : "Under"} ${total}`,
    side,
    line: total,
    odds: side === "over" ? game.odds?.over?.odds ?? null : game.odds?.under?.odds ?? null,
  });
}

function sidePick(game: Game, winProbHome: number | null, split?: SplitGame | null): LivePick | null {
  if (winProbHome == null) return null;
  const homeScore = num(game.home.score) ?? 0;
  const awayScore = num(game.away.score) ?? 0;
  const homeWp = Math.round(winProbHome * 100);
  const awayWp = 100 - homeWp;
  const leader = homeScore === awayScore ? null : homeScore > awayScore ? "home" : "away";
  const lean = homeWp >= awayWp ? "home" : "away";
  const leanWp = lean === "home" ? homeWp : awayWp;
  const leanAbbr = lean === "home" ? game.home.abbr : game.away.abbr;
  const margin = Math.abs(homeScore - awayScore);
  const trailing = leader != null && leader !== lean;
  const spread = lean === "home" ? game.odds?.spreadHome?.line : game.odds?.spreadAway?.line;
  const ml = lean === "home" ? game.odds?.mlHome?.odds : game.odds?.mlAway?.odds;
  const mlMarket = split?.markets.find((market) => market.market === "moneyline");
  const leanSplit = mlMarket?.sides.find((side) => side.side === lean);
  const bigMoney = leanSplit?.moneyPct != null && leanSplit.betsPct != null && leanSplit.moneyPct - leanSplit.betsPct >= 8;
  let score = leanWp >= 70 ? 60 + (leanWp - 70) : leanWp >= 58 ? 46 + (leanWp - 58) : 0;
  if (trailing && leanWp >= 45) score = Math.max(score, 58 + Math.min(20, margin));
  if (bigMoney) score += 8;
  if (spread != null && trailing && spread > 0) score += 6;
  const conviction = convictionFor(score);
  if (!conviction || leanWp < 55 && !trailing) return null;
  const kind = spread != null ? "spread" : "moneyline";
  const selection =
    kind === "spread" && spread != null
      ? `Live ${leanAbbr} ${spread > 0 ? "+" : ""}${spread}`
      : `Live ${leanAbbr} ML`;
  const trailText = trailing ? ` while trailing by ${margin}` : leader === lean ? ` while leading by ${margin}` : " in a tied game";
  return basePick(game, {
    id: `live:${game.id}:${kind}:${lean}`,
    kind,
    conviction,
    score,
    title: trailing ? "Live Comeback Value Pick" : "Live Win Probability Pick",
    why: `Live Win Chance ${leanWp}%${trailText} — Live ${kind === "spread" ? "Spread" : "Moneyline"} value${bigMoney ? ". Bigger bets are backing this side more than the crowd." : "."}`,
    selection,
    side: leanAbbr,
    line: kind === "spread" ? spread ?? null : null,
    odds: kind === "spread" ? (lean === "home" ? game.odds?.spreadHome?.odds : game.odds?.spreadAway?.odds) ?? null : ml ?? null,
  });
}

function propStat(row: PropRow) {
  if (row.marketKey === "touchdowns") return "anytimeTouchdowns";
  if (row.marketKey === "passing-tds") return "passingTouchdowns";
  return MARKET_STAT[row.marketKey] ?? MARKET_STAT[row.market.toLowerCase()] ?? row.marketKey;
}

function livePropActual(player: LiveSummary["players"][number], stat: string) {
  if (stat === "anytimeTouchdowns") {
    const parts = ["rushingTouchdowns", "receivingTouchdowns", "kickReturnTouchdowns", "puntReturnTouchdowns"];
    if (parts.some((key) => typeof player.stats[key] === "number")) {
      return parts.reduce((sum, key) => sum + (player.stats[key] ?? 0), 0);
    }
    return undefined;
  }
  return player.stats[stat] ?? (stat === "totalRebounds" ? player.stats.rebounds : undefined);
}

function asWinProb(value: number | null) {
  if (value == null) return null;
  return value > 1 ? value / 100 : value;
}

function propSelection(row: PropRow, side: "over" | "under", line: number) {
  if (row.marketKey === "touchdowns") return `Live ${row.playerName} Anytime TD`;
  const unit = shortPropMarket(row.market, row.marketKey);
  return `Live ${row.playerName} ${side === "over" ? "Over" : "Under"} ${line} ${unit}`.trim();
}

function propPicks(game: Game, rows: PropRow[], players: LiveSummary["players"], elapsed: number): LivePick[] {
  const regulation = regulationMinutes(game.league);
  const paceShare = Math.min(1, Math.max(elapsed / regulation, 0.01));
  const picks: LivePick[] = [];
  for (const row of rows) {
    if (!findGameFromMatchup([game], row.matchup)) continue;
    const player = players.find((item) => normalizeName(item.name) === normalizeName(row.playerName));
    const stat = propStat(row);
    const actual = player ? livePropActual(player, stat) : undefined;
    const overLine = row.over.line;
    const underLine = row.under.line;
    const touchdownMarket = stat === "anytimeTouchdowns" || stat === "passingTouchdowns";
    if (actual != null && overLine != null && actual >= overLine) continue;
    if (actual != null && touchdownMarket && actual >= 0.5) continue;
    const sides: Array<"over" | "under"> = [];
    if (row.over.line != null && row.over.odds != null) sides.push("over");
    if (row.under.line != null && row.under.odds != null && !(actual != null && underLine != null && actual > underLine)) sides.push("under");
    for (const side of sides) {
      const sideLine = side === "over" ? (overLine ?? underLine) : (underLine ?? overLine);
      if (sideLine == null) continue;
      const expected = sideLine * paceShare;
      const gap = actual == null ? 0 : actual - expected;
      const score = actual == null ? 50 : Math.min(90, 50 + Math.abs(gap) * (sideLine >= 20 ? 1.2 : 4));
      const conviction = convictionFor(score) ?? "Medium";
      const playerId = player?.id || row.espnPlayerId;
      const headshot = player?.headshot || row.headshot || espnHeadshotUrl(game.league, playerId);
      const book = side === "over" ? row.over.book : row.under.book;
      const progress =
        actual == null
          ? `${row.playerName} has a posted live ${fullPropMarket(row.market, row.marketKey)} line of ${sideLine}.`
          : `${row.playerName} has ${actual} ${fullPropMarket(row.market, row.marketKey)} so far, ${gap > 0 ? "ahead of" : "behind"} the pace needed for ${sideLine}.`;
      picks.push(
        basePick(game, {
          id: `live:${game.id}:prop:${normalizeName(row.playerName)}:${stat}:${side}:${sideLine}:${canonicalSportsbookId(book) || "book"}`,
          kind: "prop",
          conviction,
          score,
          title: `Live Player Prop · ${row.playerName}`,
          why: `${progress} Live ${side === "over" ? "Over" : "Under"} ${sideLine} is still open.`,
          selection: propSelection(row, side, sideLine),
          side,
          line: sideLine,
          odds: side === "over" ? row.over.odds : row.under.odds,
          playerName: row.playerName,
          playerId,
          espnPlayerId: playerId,
          headshot,
          statType: stat,
          book,
          market: row.market,
          marketKey: row.marketKey,
          position: row.position,
          teamHint: row.teamHint,
          propRowId: row.id,
        }),
      );
    }
  }
  return dedupeLivePropPicks(picks).sort((a, b) => b.score - a.score);
}

async function propsForLeague(league: LeagueId) {
  const markets = LEAGUE_MAP[league].propMarkets;
  const groups = await Promise.all(markets.map((market) => getProps(league, market.key).catch(() => ({ rows: [] as PropRow[] }))));
  return uniquePropRows(groups.flatMap((group) => group.rows));
}

function nextKickoff(games: Game[]) {
  const upcoming = games
    .filter((game) => game.statusState === "pre" && new Date(game.startUtc).getTime() > Date.now() - 5 * 60_000)
    .sort((a, b) => new Date(a.startUtc).getTime() - new Date(b.startUtc).getTime())[0];
  if (!upcoming) return null;
  return {
    league: upcoming.league,
    matchup: `${upcoming.away.abbr} @ ${upcoming.home.abbr}`,
    startUtc: upcoming.startUtc,
    label: `${upcoming.away.abbr} @ ${upcoming.home.abbr}`,
  };
}

export async function buildLivePicks(leagueParam: string, eventId?: string | null): Promise<LivePicksPayload> {
  return cached(`live-picks:${leagueParam || "all"}:${eventId ?? ""}`, 15_000, () => computeLivePicks(leagueParam, eventId));
}

async function computeLivePicks(leagueParam: string, eventId?: string | null): Promise<LivePicksPayload> {
  const leagues = leagueParam === "all" || !leagueParam ? LIVE_LEAGUES : LIVE_LEAGUES.filter((league) => league === leagueParam);
  const boards = await Promise.all(
    leagues.map(async (league) => {
      const board = await getLiveScoreboard(league).catch(() => ({ games: [] as Game[] }));
      return { league, games: board.games };
    }),
  );
  const allGames = boards.flatMap((board) => board.games);
  const liveGames = allGames.filter((game) => game.statusState === "in" && (!eventId || game.id === eventId));
  const cards = (
    await Promise.all(
      leagues.map(async (league) => {
        const leagueLive = liveGames.filter((game) => game.league === league);
        if (!leagueLive.length) return [] as LiveGameCard[];
        const [splits, props, enriched] = await Promise.all([
          getSplits(league).catch(() => ({ games: [] as SplitGame[] })),
          propsForLeague(league).catch(() => [] as PropRow[]),
          Promise.all(leagueLive.map((raw) => enrichGameLines(raw).catch(() => raw))),
        ]);
        const summaries = await Promise.all(
          enriched.map((game) => loadLiveSummary(league, game.id).catch(() => ({ winProbHome: null, players: [] }))),
        );
        return enriched.map((game, index) => {
          const summary = summaries[index] ?? { winProbHome: null, players: [] };
          const elapsed = elapsedGameMinutes(game);
          const projected = game.league === "mlb" ? (scoreOf(game) / elapsed) * 9 : (scoreOf(game) / elapsed) * regulationMinutes(game.league);
          const split = matchSplitToGame(game, splits.games);
          const picks = [
            totalPick(game, projected, elapsed),
            sidePick(game, summary.winProbHome, split),
            ...propPicks(game, props, summary.players, elapsed),
          ].filter((pick): pick is LivePick => Boolean(pick));
          return {
            game,
            winProbHome: summary.winProbHome,
            winProbAway: summary.winProbHome == null ? null : 1 - summary.winProbHome,
            projectedTotal: Number.isFinite(projected) ? Math.round(projected * 10) / 10 : null,
            elapsedLabel: liveClockText(game),
            picks,
          } satisfies LiveGameCard;
        });
      }),
    )
  ).flat();

  const picks = cards
    .flatMap((card) => card.picks)
    .filter((pick) => pick.kind !== "prop" || pick.score >= 58)
    .sort((a, b) => b.score - a.score);
  return {
    league: leagueParam || "all",
    updatedAt: nowIso(),
    liveCount: allGames.filter((game) => game.statusState === "in").length,
    nextKickoff: nextKickoff(allGames),
    games: cards,
    picks,
  };
}

export async function countLiveGames(leagueParam: string) {
  const leagues = leagueParam === "all" || !leagueParam ? LIVE_LEAGUES : LIVE_LEAGUES.filter((league) => league === leagueParam);
  const boards = await Promise.all(
    leagues.map(async (league) => {
      const board = await getLiveScoreboard(league).catch(() => ({ games: [] as Game[] }));
      return board.games;
    }),
  );
  const games = boards.flat();
  return {
    league: leagueParam || "all",
    updatedAt: nowIso(),
    liveCount: games.filter((game) => game.statusState === "in").length,
    nextKickoff: nextKickoff(games),
  };
}
