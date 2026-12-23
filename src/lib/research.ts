import { getMlbResearchSlate, getPlayerGameLog, getScoreboard } from "./espn";
import { resolveHeadshot } from "./headshots";
import { cached, fetchJson } from "./http";
import { LEAGUE_MAP } from "./leagues";
import { getProps } from "./props";
import type { Game, LeagueId } from "./types";

export type LeaderRow = {
  id: string;
  name: string;
  team: string;
  logo?: string;
  headshot?: string;
  color?: string;
  value: string;
  href: string;
};

export type LeaderCard = { key: string; label: string; rows: LeaderRow[] };

export type SpotlightCard = {
  id: string;
  name: string;
  team: string;
  logo?: string;
  color?: string;
  headshot?: string;
  href: string;
  stats: { label: string; value: string }[];
  callout: string;
};

export type TrendCard = {
  id: string;
  name: string;
  href: string;
  headshot?: string;
  games: { opponent: string; date: string; result: string; chips: string[] }[];
};

export type AtsRow = { team: string; logo?: string; record: string; note: string };

export type ResearchPayload = {
  league: LeagueId;
  updatedAt: string;
  leaders: LeaderCard[];
  spotlights: SpotlightCard[];
  trends: TrendCard[];
  ats: AtsRow[];
  totals: { label: string; record: string; note: string }[];
};

const PREFERRED: Record<LeagueId, string[]> = {
  nfl: ["passingYards", "rushingYards", "receivingYards", "passingTouchdowns"],
  ncaaf: ["passingYards", "rushingYards", "receivingYards", "passingTouchdowns"],
  nba: ["pointsPerGame", "reboundsPerGame", "assistsPerGame", "fieldGoalPercentage"],
  mlb: ["avg", "homeRuns", "RBIs", "ERA"],
};

function teamLogo(team: { logos?: { href?: string; rel?: string[] }[]; logo?: string } | undefined) {
  return team?.logos?.find((logo) => logo.rel?.includes("scoreboard"))?.href ?? team?.logos?.[0]?.href ?? team?.logo;
}

async function boardFor(league: LeagueId) {
  if (league === "mlb") {
    const current = await getScoreboard("mlb");
    if (current.offseason) return getMlbResearchSlate();
    return current;
  }
  return getScoreboard(league);
}

async function loadLeaders(league: LeagueId): Promise<LeaderCard[]> {
  const meta = LEAGUE_MAP[league];
  const data = await fetchJson<{
    leaders?: {
      categories?: {
        name?: string;
        displayName?: string;
        leaders?: {
          displayValue?: string;
          athlete?: { id?: string; displayName?: string; headshot?: { href?: string } };
          team?: { abbreviation?: string; color?: string; logos?: { href?: string; rel?: string[] }[]; logo?: string };
        }[];
      }[];
    };
  }>(`https://site.api.espn.com/apis/site/v3/sports/${meta.espnSport}/${meta.espnLeague}/leaders`);
  const categories = data.leaders?.categories ?? [];
  const preferred = PREFERRED[league];
  const picked = preferred
    .map((key) => categories.find((category) => category.name === key))
    .filter((category): category is NonNullable<typeof category> => Boolean(category));
  const chosen = (picked.length ? picked : categories).slice(0, 4);
  return chosen.map((category) => ({
    key: category.name ?? category.displayName ?? "leaders",
    label: category.displayName ?? category.name ?? "Leaders",
    rows: (category.leaders ?? []).slice(0, 5).map((leader) => {
      const id = String(leader.athlete?.id ?? "");
      const name = leader.athlete?.displayName ?? "Player";
      return {
        id,
        name,
        team: leader.team?.abbreviation ?? "",
        logo: teamLogo(leader.team),
        headshot: leader.athlete?.headshot?.href ?? resolveHeadshot(league, { playerId: id }),
        color: leader.team?.color,
        value: leader.displayValue ?? "—",
        href: id ? `/props/${league}/${id}?name=${encodeURIComponent(name)}` : `/props?league=${league}`,
      };
    }),
  }));
}

function calloutFromLog(games: { stats: Record<string, number> }[], stat: string, label: string) {
  const recent = games.slice(0, 10);
  const values = recent.map((game) => game.stats[stat]).filter((value): value is number => typeof value === "number");
  if (!values.length) return `No recent ${label} games on the ESPN log.`;
  const avg = values.reduce((acc, value) => acc + value, 0) / values.length;
  const line = Math.round(avg * 2) / 2;
  let streak = 0;
  for (const game of games) {
    if ((game.stats[stat] ?? 0) > line) streak += 1;
    else break;
  }
  const hits = values.filter((value) => value > line).length;
  if (streak >= 3) return `Cleared ${line} ${label} in ${streak} straight games`;
  return `Cleared ${line} ${label} in ${hits} of last ${values.length}`;
}

function atsFromBoard(games: Game[]): { ats: AtsRow[]; totals: ResearchPayload["totals"] } {
  const atsMap = new Map<string, { team: string; logo?: string; wins: number; losses: number; pushes: number }>();
  let over = 0;
  let under = 0;
  let totalPush = 0;
  for (const game of games) {
    if (!(game.completed || game.statusState === "post")) continue;
    const awayScore = Number(game.away.score);
    const homeScore = Number(game.home.score);
    if (!Number.isFinite(awayScore) || !Number.isFinite(homeScore)) continue;
    const spreadHome = game.odds?.spreadHome?.line;
    if (spreadHome != null) {
      const homeMargin = homeScore + spreadHome - awayScore;
      const bump = (team: Game["home"], result: "win" | "loss" | "push") => {
        const row = atsMap.get(team.abbr) ?? { team: team.abbr, logo: team.logo, wins: 0, losses: 0, pushes: 0 };
        row[result === "win" ? "wins" : result === "loss" ? "losses" : "pushes"] += 1;
        atsMap.set(team.abbr, row);
      };
      if (homeMargin > 0) {
        bump(game.home, "win");
        bump(game.away, "loss");
      } else if (homeMargin < 0) {
        bump(game.home, "loss");
        bump(game.away, "win");
      } else {
        bump(game.home, "push");
        bump(game.away, "push");
      }
    }
    if (game.odds?.total != null) {
      const combined = awayScore + homeScore;
      if (combined > game.odds.total) over += 1;
      else if (combined < game.odds.total) under += 1;
      else totalPush += 1;
    }
  }
  const ats = [...atsMap.values()]
    .map((row) => ({
      team: row.team,
      logo: row.logo,
      record: `${row.wins}-${row.losses}${row.pushes ? `-${row.pushes}` : ""}`,
      note: "Against the spread on completed games from this week",
      wins: row.wins,
      losses: row.losses,
    }))
    .sort((a, b) => b.wins - a.wins || a.losses - b.losses)
    .slice(0, 5)
    .map((row) => ({ team: row.team, logo: row.logo, record: row.record, note: row.note }));
  const totals =
    over + under + totalPush
      ? [{ label: "Over / Under", record: `${over}-${under}${totalPush ? `-${totalPush}` : ""}`, note: "Completed games from this week versus the posted total" }]
      : [];
  return { ats, totals };
}

export async function buildResearch(league: LeagueId): Promise<ResearchPayload> {
  return cached(`research:${league}`, 12 * 60_000, async () => {
    const [leaders, board] = await Promise.all([loadLeaders(league).catch(() => [] as LeaderCard[]), boardFor(league)]);
    const market = LEAGUE_MAP[league].propMarkets[0];
    const seeds = leaders[0]?.rows.slice(0, 3) ?? [];
    const spotlights: SpotlightCard[] = [];
    const trends: TrendCard[] = [];
    await Promise.all(
      seeds.map(async (seed) => {
        if (!seed.id) return;
        try {
          const log = await getPlayerGameLog(league, seed.id);
          const props = await getProps(league, market.key).catch(() => null);
          const live = props?.rows.find((row) => row.playerName.toLowerCase() === seed.name.toLowerCase());
          const stat = market.stat;
          spotlights.push({
            id: seed.id,
            name: seed.name,
            team: seed.team,
            logo: seed.logo,
            color: seed.color,
            headshot: seed.headshot ?? log.player.headshot ?? resolveHeadshot(league, { playerId: seed.id }),
            href: seed.href,
            stats: [
              { label: leaders[0]?.label ?? market.label, value: seed.value },
              { label: "Last 5 avg", value: average(log.games.slice(0, 5), stat) },
              { label: "Posted line", value: live?.over.line != null ? String(live.over.line) : "—" },
            ],
            callout: calloutFromLog(log.games, stat, market.label),
          });
          trends.push({
            id: seed.id,
            name: seed.name,
            href: seed.href,
            headshot: seed.headshot ?? log.player.headshot ?? resolveHeadshot(league, { playerId: seed.id }),
            games: log.games.slice(0, 3).map((game) => ({
              opponent: `${game.atVs} ${game.opponentAbbr}`,
              date: game.date.slice(0, 10),
              result: `${game.result ?? ""} ${game.score ?? ""}`.trim(),
              chips: LEAGUE_MAP[league].propMarkets.slice(0, 3).map((item) => `${item.label} ${game.stats[item.stat] ?? "—"}`),
            })),
          });
        } catch {
          // keep the leader card even if one game log fails
        }
      }),
    );
    const betting = atsFromBoard(board.games);
    return {
      league,
      updatedAt: new Date().toISOString(),
      leaders,
      spotlights,
      trends,
      ats: betting.ats,
      totals: betting.totals,
    };
  });
}

function average(games: { stats: Record<string, number> }[], stat: string) {
  const values = games.map((game) => game.stats[stat]).filter((value): value is number => typeof value === "number");
  if (!values.length) return "—";
  const avg = values.reduce((acc, value) => acc + value, 0) / values.length;
  return avg.toFixed(1);
}
