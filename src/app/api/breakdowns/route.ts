import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { getBreakdowns } from "@/lib/breakdowns";
import { isLeagueId } from "@/lib/leagues";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const leagueParam = request.nextUrl.searchParams.get("league");
  const league = !leagueParam || leagueParam === "all" ? "all" : isLeagueId(leagueParam) ? leagueParam : null;
  const eventId = request.nextUrl.searchParams.get("eventId") ?? undefined;
  if (!league) {
    return jsonError({ error: "Unknown league", games: [] }, 400);
  }
  try {
    const payload = await getBreakdowns({ league, eventId });
    return jsonOk(payload, 45);
  } catch (err) {
    return jsonError({
      error: "Game breakdowns unavailable",
      detail: err instanceof Error ? err.message : String(err),
      games: [],
    });
  }
}
