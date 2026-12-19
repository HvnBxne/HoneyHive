import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { getTeams } from "@/lib/espn";
import { isLeagueId } from "@/lib/leagues";
import type { LeagueId } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const ALL: LeagueId[] = ["nfl", "nba", "ncaaf", "mlb"];

export async function GET(request: NextRequest) {
  const leagueParam = request.nextUrl.searchParams.get("league");
  const leagues = isLeagueId(leagueParam) ? [leagueParam] : ALL;
  try {
    const groups = await Promise.all(
      leagues.map(async (league) => {
        const teams = await getTeams(league);
        return teams.map((team) => ({ ...team, league }));
      }),
    );
    return jsonOk({ teams: groups.flat() }, 3600);
  } catch (err) {
    return jsonError({
      error: "Teams unavailable",
      detail: err instanceof Error ? err.message : String(err),
      teams: [],
    });
  }
}
