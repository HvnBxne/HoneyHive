import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { getPlayerGameLog, getPlayerPosition, getScoreboard, getTeams } from "@/lib/espn";
import { computeHitRates, seriesStats, valuesFor } from "@/lib/hit-rates";
import { LEAGUE_MAP, MARKET_STAT, parseLeague } from "@/lib/leagues";
import { fallbackAllowed, getLeagueInjuries, scorePropModel } from "@/lib/model";
import { getStatyxSlate, mergeStatyxInjuries, statyxLeagueAllowed, statyxOpponentAllowed, statyxUsageFactor } from "@/lib/statyx";
import { findGameFromMatchup } from "@/lib/pick-legs";
import { getProps } from "@/lib/props";
import { filterPropForBook, parseBookParam } from "@/lib/sportsbooks";
import { median } from "@/lib/http";
import { choosePlayerStat, resolveRole, statAllowed, withDerivedStats } from "@/lib/player-stats";
import { resolveStatKey } from "@/lib/pick-label";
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
    const games = withDerivedStats(log.games);
    const position = await getPlayerPosition(league, id).catch(() => null);
    const role = resolveRole(league, position, games);
    const chosen = choosePlayerStat(league, role, statParam ?? "", games);
    const requestedStat = resolveStatKey(statParam) ?? statParam;
    const defaultStat = requestedStat && statAllowed(role, requestedStat) ? requestedStat : chosen.stat;
    let liveLine: number | null = lineParam ? Number(lineParam) : null;
    let liveProp = null;
    if (name) {
      const market = LEAGUE_MAP[league].propMarkets.find((item) => item.stat === defaultStat);
      if (market && statAllowed(role, market.stat)) {
        const props = await getProps(league, market.key);
        const match = props.rows.find((r) => r.playerName.toLowerCase() === name.toLowerCase());
        const filtered = match ? filterPropForBook(match, book) : null;
        if (filtered) {
          liveProp = filtered;
          if (liveLine == null) liveLine = filtered.over.line ?? filtered.under.line;
        }
      }
    }
    const statKey = defaultStat;
    const values = valuesFor(games, statKey);
    const modelLine = median(values);
    const line = liveLine ?? modelLine;
    const opponentAbbr = request.nextUrl.searchParams.get("opp") ?? undefined;
    const hitRates = line != null ? computeHitRates(games, statKey, line, "over", opponentAbbr) : null;
    const [board, injuries, teams, statyx] = await Promise.all([
      getScoreboard(league).catch(() => null),
      getLeagueInjuries(league).catch(() => []),
      getTeams(league).catch(() => []),
      getStatyxSlate(league),
    ]);
    const mergedInjuries = mergeStatyxInjuries(injuries, statyx.injuries);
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
            games,
            values,
            marketKey: liveProp?.marketKey ?? defaultStat,
            line,
            side: "over",
            empiricalPct: hitRates?.l10.pct ?? hitRates?.season.pct ?? null,
            playerName: name || log.player.name,
            game: stubGame,
            injuries: mergedInjuries,
            opponentAllowed: opponentAbbr
              ? statyxOpponentAllowed(statyx, opponentAbbr, position ?? log.player.position, liveProp?.marketKey ?? defaultStat)
              : null,
            leagueAvgAllowed: statyxLeagueAllowed(statyx, liveProp?.marketKey ?? defaultStat) ?? fallbackAllowed(league),
            memoKey: `prop:${league}:${id}:${defaultStat}`,
            sideOdds: liveProp?.over.odds,
            otherOdds:
              liveProp?.over.line != null && liveProp?.under.line != null && liveProp.over.line === liveProp.under.line
                ? liveProp.under.odds
                : null,
            teamHint: log.player.team,
            usageFactor: statyxUsageFactor(statyx, name || log.player.name, liveProp?.marketKey ?? defaultStat),
          }).view
        : null;
    return jsonOk(
      {
        player: { ...log.player, name: name || log.player.name, position: position ?? log.player.position, logo: teamRef?.logo, color: teamRef?.color, headshot: log.player.headshot },
        games,
        labels: log.labels,
        names: log.names,
        season: log.season,
        stat: statKey,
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
