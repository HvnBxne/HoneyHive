import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { parseLeague } from "@/lib/leagues";
import { getPlayerResearch } from "@/lib/team-research-espn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const team = request.nextUrl.searchParams.get("team") ?? undefined;
  if (!id) return jsonError({ error: "Missing player id" }, 400);
  try {
    return jsonOk(await getPlayerResearch(league, id, team), 300);
  } catch (err) {
    return jsonError({
      error: "Player research unavailable",
      detail: err instanceof Error ? err.message : String(err),
      games: [],
      columns: [],
      thisSeason: null,
      lastSeason: null,
    });
  }
}
