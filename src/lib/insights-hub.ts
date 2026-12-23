import { resolveHeadshot } from "./headshots";
import { cached, fetchJson, nowIso } from "./http";
import { expectedValue, modelEdge, modelHitRate } from "./insight-ranks";
import { LEAGUE_MAP } from "./leagues";
import { buildGameOverview } from "./game-overview";
import { rankAllSportsPicks } from "./top-picks-rank";
import type { PreferredBookId } from "./sportsbooks";
import type { GameOverviewCard, LeagueId, OverviewPick } from "./types";

export { filterTopPicks, rankAllSportsPicks } from "./top-picks-rank";

const ACTIVE: LeagueId[] = ["nfl", "nba", "ncaaf", "mlb"];
const TOP_GAME_LIMIT = 8;
const TOP_PLAYER_LIMIT = 10;

const HEADLINE_CATEGORIES: Record<LeagueId, string[]> = {
  nfl: ["passingYards", "rushingYards", "receivingYards"],
  ncaaf: ["passingYards", "rushingYards", "receivingYards"],
  nba: ["pointsPerGame", "reboundsPerGame", "assistsPerGame"],
  mlb: ["homeRuns", "avg", "RBIs"],
};

export type InsightsHubGame = {
  league: LeagueId;
  eventId: string;
  matchup: string;
  startUtc: string;
  statusDetail: string;
  awayAbbr: string;
  homeAbbr: string;
  awayLogo?: string;
  homeLogo?: string;
  summary: string;
  modelHitPct: number | null;
  edgePct: number | null;
  href: string;
};

export type SeasonLeaderCandidate = {
  league: LeagueId;
  playerId: string;
  name: string;
  team: string;
  headshot?: string;
  category: string;
  categoryLabel: string;
  rank: number;
  statLine: string;
  seasonLabel: string;
  href: string;
};

export type InsightsHubPlayer = SeasonLeaderCandidate & { rank: number };

export type InsightsHubPayload = {
  updatedAt: string;
  bestPicks: OverviewPick[];
  topGames: InsightsHubGame[];
  players: InsightsHubPlayer[];
  sportPlayers: Record<LeagueId, InsightsHubPlayer[]>;
  seasons: { league: LeagueId; label: string }[];
  games: { id: string; league: LeagueId; startUtc: string; statusState: string; statusDetail: string; completed: boolean }[];
};

function blockedPick(pick: OverviewPick) {
  return /(?:^|\b)(out|ir|injured reserve|pup|nfi|inactive|blocked|suspended|doubtful)\b/i.test(pick.availability ?? "");
}

function gameLevelPicks(eventId: string, picks: OverviewPick[]) {
  return picks.filter((pick) => pick.eventId === eventId && pick.kind !== "prop" && modelHitRate(pick) != null && !blockedPick(pick));
}

function compareGamePicks(a: OverviewPick, b: OverviewPick) {
  return (
    (modelEdge(b) ?? Number.NEGATIVE_INFINITY) - (modelEdge(a) ?? Number.NEGATIVE_INFINITY) ||
    (modelHitRate(b) ?? -1) - (modelHitRate(a) ?? -1) ||
    (expectedValue(b) ?? Number.NEGATIVE_INFINITY) - (expectedValue(a) ?? Number.NEGATIVE_INFINITY) ||
    b.compositeScore - a.compositeScore ||
    a.id.localeCompare(b.id)
  );
}

function projectionSummary(card: GameOverviewCard) {
  const projection = card.projection;
  if (!projection) return null;
  const away = projection.displayAway ?? projection.awayMean;
  const home = projection.displayHome ?? projection.homeMean;
  if (away == null || home == null) return null;
  const total = projection.totalMean != null ? ` · Total ${projection.totalMean.toFixed(1)}` : "";
  return `Model ${card.game.away.abbr} ${away.toFixed(1)} · ${card.game.home.abbr} ${home.toFixed(1)}${total}`;
}

export function rankTopGames(cards: GameOverviewCard[], picks: OverviewPick[], limit = TOP_GAME_LIMIT): InsightsHubGame[] {
  const ranked = cards
    .filter((card) => card.game.statusState === "pre" && !card.game.completed)
    .map((card) => {
      const best = [...gameLevelPicks(card.game.id, picks)].sort(compareGamePicks)[0] ?? null;
      const hit = best ? modelHitRate(best) : card.projection?.hitProbability ?? null;
      const edge = best ? modelEdge(best) : null;
      const pickText = best
        ? `${best.selection} · ${Math.round(hit ?? 0)}% model hit${edge != null ? ` · ${edge > 0 ? "+" : ""}${edge.toFixed(1)}% edge` : ""}`
        : null;
      const modelText = projectionSummary(card);
      return {
        league: card.game.league,
        eventId: card.game.id,
        matchup: `${card.game.away.abbr} @ ${card.game.home.abbr}`,
        startUtc: card.game.startUtc,
        statusDetail: card.game.statusDetail,
        awayAbbr: card.game.away.abbr,
        homeAbbr: card.game.home.abbr,
        awayLogo: card.game.away.logo,
        homeLogo: card.game.home.logo,
        summary: [pickText, modelText].filter(Boolean).join(" · ") || "Model projection is still loading for this game.",
        modelHitPct: hit,
        edgePct: edge,
        href: `/games/${card.game.league}/${card.game.id}`,
        score: (edge ?? Number.NEGATIVE_INFINITY) * 1000 + (hit ?? -1),
      };
    })
    .filter((game) => game.modelHitPct != null || game.edgePct != null)
    .sort((a, b) => b.score - a.score || a.startUtc.localeCompare(b.startUtc) || a.eventId.localeCompare(b.eventId));
  return ranked.slice(0, limit).map((game) => ({
    league: game.league,
    eventId: game.eventId,
    matchup: game.matchup,
    startUtc: game.startUtc,
    statusDetail: game.statusDetail,
    awayAbbr: game.awayAbbr,
    homeAbbr: game.homeAbbr,
    awayLogo: game.awayLogo,
    homeLogo: game.homeLogo,
    summary: game.summary,
    modelHitPct: game.modelHitPct,
    edgePct: game.edgePct,
    href: game.href,
  }));
}

function formatLeaderStat(category: string, label: string, displayValue: string | undefined, value: number | undefined) {
  const short = (displayValue ?? "").trim();
  if (category === "avg" && value != null && Number.isFinite(value)) {
    return `${value.toFixed(3).replace(/^0/, "")} batting average`;
  }
  if (short && short.length <= 28) {
    if (/[a-z]/i.test(short) && !/^\d/.test(short)) return short;
    return `${short} ${label.toLowerCase()}`;
  }
  if (value != null && Number.isFinite(value)) {
    const pretty = Number.isInteger(value) ? String(value) : value.toFixed(1);
    return `${pretty} ${label.toLowerCase()}`;
  }
  return short || label;
}

export function assembleTopPlayers(candidates: SeasonLeaderCandidate[], limit = TOP_PLAYER_LIMIT): InsightsHubPlayer[] {
  const best = new Map<string, SeasonLeaderCandidate>();
  for (const row of candidates) {
    if (!row.name.trim() || !row.statLine.trim() || row.rank < 1) continue;
    const key = `${row.league}:${row.playerId || row.name.toLowerCase()}`;
    const prev = best.get(key);
    if (!prev || row.rank < prev.rank || (row.rank === prev.rank && row.categoryLabel.localeCompare(prev.categoryLabel) < 0)) {
      best.set(key, row);
    }
  }
  const byLeague = new Map<LeagueId, SeasonLeaderCandidate[]>();
  for (const league of ACTIVE) byLeague.set(league, []);
  for (const row of best.values()) {
    byLeague.get(row.league)?.push(row);
  }
  for (const rows of byLeague.values()) {
    rows.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  }
  const picked: SeasonLeaderCandidate[] = [];
  let progressed = true;
  while (picked.length < limit && progressed) {
    progressed = false;
    for (const league of ACTIVE) {
      const next = byLeague.get(league)?.shift();
      if (!next) continue;
      picked.push(next);
      progressed = true;
      if (picked.length >= limit) break;
    }
  }
  return picked.map((row, index) => ({ ...row, rank: index + 1 }));
}

type EspnLeadersPayload = {
  currentSeason?: { displayName?: string; year?: number; type?: { name?: string } };
  requestedSeason?: { displayName?: string; year?: number };
  leaders?: {
    categories?: {
      name?: string;
      displayName?: string;
      leaders?: {
        displayValue?: string;
        value?: number;
        athlete?: { id?: string; displayName?: string; headshot?: { href?: string } };
        team?: { abbreviation?: string };
      }[];
    }[];
  };
};

function seasonLabel(league: LeagueId, data: EspnLeadersPayload) {
  const season = data.currentSeason?.displayName || data.requestedSeason?.displayName || String(data.currentSeason?.year ?? "");
  const offseason = /off/i.test(data.currentSeason?.type?.name ?? "");
  if (!season) return league === "mlb" ? "Most recent season" : "Current season";
  return offseason ? `${season} season (completed)` : `${season} season`;
}

async function loadLeagueLeaders(league: LeagueId): Promise<{ season: string; rows: SeasonLeaderCandidate[] }> {
  const meta = LEAGUE_MAP[league];
  const data = await fetchJson<EspnLeadersPayload>(
    `https://site.api.espn.com/apis/site/v3/sports/${meta.espnSport}/${meta.espnLeague}/leaders`,
    { timeoutMs: 6000 },
  );
  const season = seasonLabel(league, data);
  const categories = data.leaders?.categories ?? [];
  const rows: SeasonLeaderCandidate[] = [];
  for (const key of HEADLINE_CATEGORIES[league]) {
    const category = categories.find((item) => item.name === key);
    if (!category) continue;
    const label = category.displayName ?? category.name ?? "Season stat";
    (category.leaders ?? []).slice(0, 5).forEach((leader, index) => {
      const playerId = String(leader.athlete?.id ?? "");
      const name = leader.athlete?.displayName?.trim() ?? "";
      if (!name) return;
      rows.push({
        league,
        playerId,
        name,
        team: leader.team?.abbreviation ?? "",
        headshot: leader.athlete?.headshot?.href ?? resolveHeadshot(league, { playerId }),
        category: key,
        categoryLabel: label,
        rank: index + 1,
        statLine: formatLeaderStat(key, label, leader.displayValue, leader.value),
        seasonLabel: season,
        href: playerId ? `/props/${league}/${playerId}?name=${encodeURIComponent(name)}` : `/props?league=${league}`,
      });
    });
  }
  return { season, rows };
}

export async function buildSeasonLeaders() {
  return cached("insights-hub:leaders", 10 * 60_000, async () => {
    const groups = await Promise.all(
      ACTIVE.map((league) => loadLeagueLeaders(league).catch(() => ({ season: "", rows: [] as SeasonLeaderCandidate[] }))),
    );
    const seasons = ACTIVE.map((league, index) => ({ league, label: groups[index]?.season || "" })).filter((item) => item.label);
    const rows = groups.flatMap((group) => group.rows);
    const sportPlayers = Object.fromEntries(
      ACTIVE.map((league) => [league, assembleTopPlayers(rows.filter((row) => row.league === league), TOP_PLAYER_LIMIT)]),
    ) as Record<LeagueId, InsightsHubPlayer[]>;
    return {
      players: assembleTopPlayers(rows),
      sportPlayers,
      seasons,
    };
  });
}

function hubGames(overview: Awaited<ReturnType<typeof buildGameOverview>>) {
  return overview.games.map((card) => ({
    id: card.game.id,
    league: card.game.league,
    startUtc: card.game.startUtc,
    statusState: card.game.statusState,
    statusDetail: card.game.statusDetail,
    completed: card.game.completed,
  }));
}

function leanPick(pick: OverviewPick): OverviewPick {
  return {
    ...pick,
    why: pick.why.length > 280 ? `${pick.why.slice(0, 277).trim()}…` : pick.why,
    provenance: pick.provenance.slice(0, 2),
  };
}

async function leagueHub(league: LeagueId, bookId: PreferredBookId) {
  const overview = await buildGameOverview(league, bookId);
  const pool = overview.rankPool ?? [...overview.games.flatMap((card) => card.picks), ...(overview.reserve ?? [])];
  return {
    updatedAt: overview.updatedAt || nowIso(),
    picks: rankAllSportsPicks(pool, 40).map(leanPick),
    games: hubGames(overview),
  };
}

function withBudget<T>(promise: Promise<T>, ms: number) {
  return new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

export async function buildInsightsHub(bookId: PreferredBookId = "all", leagueParam = "all"): Promise<InsightsHubPayload> {
  const leagues = ACTIVE.filter((league) => leagueParam === "all" || !leagueParam || league === leagueParam);
  const scope = leagues.length ? leagues : ACTIVE;
  return cached(`insights-hub:${bookId}:${scope.join(",")}`, 45_000, async () => {
    const budgetMs = scope.length === 1 ? 9_000 : 8_000;
    const settled = await Promise.all(scope.map((league) => withBudget(leagueHub(league, bookId), budgetMs)));
    const parts = settled.filter((part): part is NonNullable<typeof part> => Boolean(part));
    if (!parts.length) throw new Error("Top picks are unavailable right now.");
    return {
      updatedAt: parts.map((part) => part.updatedAt).sort().at(-1) || nowIso(),
      bestPicks: rankAllSportsPicks(parts.flatMap((part) => part.picks), 80),
      topGames: [],
      players: [],
      sportPlayers: { nfl: [], nba: [], ncaaf: [], mlb: [] },
      seasons: [],
      games: parts.flatMap((part) => part.games),
    };
  });
}
