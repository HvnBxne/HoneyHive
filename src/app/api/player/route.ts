import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { getPlayerGameLog, getScoreboard, getTeams } from "@/lib/espn";
import { computeHitRates, seriesStats, valuesFor } from "@/lib/hit-rates";
import { LEAGUE_MAP, MARKET_STAT, parseLeague } from "@/lib/leagues";
import { fallbackAllowed, getLeagueInjuries, scorePropModel } from "@/lib/model";
import { findGameFromMatchup } from "@/lib/pick-legs";
import { getProps } from "@/lib/props";
import { filterPropForBook, parseBookParam } from "@/lib/sportsbooks";
import { median } from "@/lib/http";
import type { Game } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const id = request.nextUrl.searchParams.get("id");
  const name = request.nextUrl.searchParams.get("name") ?? "";
  const statParam = request.nextUrl.searchParams.get("stat");
  const lineParam = request.nextUrl.searchParams.get("line");
  const season = request.nextUrl.searchParams.get("season") ?? undefined;
  if (!id) return jsonError({ error: "Missing player id" }, 400);
  const book = parseBookParam(request.nextUrl.searchParams.get("book"));
  try {
    const log = await getPlayerGameLog(league, id, season);
    const defaultStat = statParam || LEAGUE_MAP[league].propMarkets[0].stat;
    let liveLine: number | null = lineParam ? Number(lineParam) : null;
    let liveProp = null;
    if (name) {
      for (const market of LEAGUE_MAP[league].propMarkets) {
        const props = await getProps(league, market.key);
        const match = props.rows.find((r) => r.playerName.toLowerCase() === name.toLowerCase());
        const filtered = match ? filterPropForBook(match, book) : null;
        if (filtered) {
          liveProp = filtered;
          if (liveLine == null) liveLine = filtered.over.line ?? filtered.under.line;
          break;
        }
      }
    }
    const statKey =
      defaultStat === "touchdowns" || defaultStat === "anytimeTouchdowns"
        ? "anytimeTouchdowns"
        : defaultStat === "passing-tds" || defaultStat === "passingTouchdowns"
          ? "passingTouchdowns"
          : defaultStat;
    const values = valuesFor(log.games, statKey);
    const modelLine = median(values);
    const line = liveLine ?? modelLine;
    const opponentAbbr = request.nextUrl.searchParams.get("opp") ?? undefined;
    const hitRates = line != null ? computeHitRates(log.games, statKey, line, "over", opponentAbbr) : null;
    const [board, injuries, teams] = await Promise.all([
      getScoreboard(league).catch(() => null),
      getLeagueInjuries(league).catch(() => []),
      getTeams(league).catch(() => []),
    ]);
    const teamRef = teams.find((team) => team.abbr === log.player.team);
    const gamesToday = board?.games ?? [];
    const matchedGame =
      findGameFromMatchup(gamesToday, liveProp?.matchup) ??
      gamesToday.find((game) => game.home.abbr === log.player.team || game.away.abbr === log.player.team);
    const stubGame: Game =
      matchedGame ??
      ({
        id,
        league,
        name: name || log.player.name,
        shortName: name || log.player.name,
        startUtc: new Date().toISOString(),
        status: "",
        statusState: "pre",
        statusDetail: "",
        completed: false,
        home: { id: "", abbr: "", name: "", shortName: "" },
        away: { id: "", abbr: "", name: "", shortName: "" },
        provenance: { kind: "MODEL", source: "HoneyHive" },
      } satisfies Game);
    const model =
      line != null
        ? scorePropModel({
            league,
            games: log.games,
            values,
            marketKey: liveProp?.marketKey ?? defaultStat,
            line,
            side: "over",
            empiricalPct: hitRates?.l10.pct ?? hitRates?.season.pct ?? null,
            playerName: name || log.player.name,
            game: stubGame,
            injuries,
            opponentAllowed: null,
            leagueAvgAllowed: fallbackAllowed(league),
            memoKey: `prop:${league}:${id}:${defaultStat}`,
            sideOdds: liveProp?.over.odds,
            otherOdds:
              liveProp?.over.line != null && liveProp?.under.line != null && liveProp.over.line === liveProp.under.line
                ? liveProp.under.odds
                : null,
            teamHint: log.player.team,
          }).view
        : null;
    return jsonOk(
      {
        player: { ...log.player, name: name || log.player.name, logo: teamRef?.logo, color: teamRef?.color, headshot: log.player.headshot },
        games: log.games,
        labels: log.labels,
        names: log.names,
        season: log.season,
        stat: defaultStat,
        line,
        lineProvenance:
          liveLine != null
            ? { kind: "LIVE", source: "ScoresAndOdds" }
            : { kind: "MODEL", source: "HoneyHive recent median", note: "No live prop line found; showing recent median as a reference line." },
        liveProp,
        hitRates,
        stats: seriesStats(values),
        model,
        marketStatMap: MARKET_STAT,
        gamesToday,
        provenance: { kind: "LIVE", source: "ESPN", fetchedAt: new Date().toISOString() },
      },
      120,
    );
  } catch (err) {
    return jsonError({
      error: "Live data unavailable",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}
