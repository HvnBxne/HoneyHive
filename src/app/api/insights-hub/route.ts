import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { buildInsightsHub } from "@/lib/insights-hub";
import { parseBookParam } from "@/lib/sportsbooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

export async function GET(request: NextRequest) {
  const book = parseBookParam(request.nextUrl.searchParams.get("book"));
  const league = request.nextUrl.searchParams.get("league") ?? "all";
  try {
    return jsonOk(await buildInsightsHub(book, league), 45);
  } catch (err) {
    return jsonError({
      error: "Top picks unavailable",
      detail: err instanceof Error ? err.message : String(err),
      updatedAt: new Date().toISOString(),
      bestPicks: [],
      topGames: [],
      players: [],
      sportPlayers: { nfl: [], nba: [], ncaaf: [], mlb: [] },
      seasons: [],
      games: [],
    });
  }
}
