import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { parseLeague } from "@/lib/leagues";
import { getTeamDirectory, getTeamResearch } from "@/lib/team-research-espn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const teamId = request.nextUrl.searchParams.get("team") ?? "";
  try {
    if (!teamId) {
      const teams = await getTeamDirectory(league);
      return jsonOk({ league, teams }, 3600);
    }
    return jsonOk(await getTeamResearch(league, teamId), 300);
  } catch (err) {
    return jsonError({
      error: teamId ? "Team research unavailable" : "Teams unavailable",
      detail: err instanceof Error ? err.message : String(err),
      league,
      teams: [],
      players: [],
      offenseStats: [],
      defenseStats: [],
    });
  }
}
