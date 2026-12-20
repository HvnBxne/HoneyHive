import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { buildEdges } from "@/lib/insights";
import { isLeagueId } from "@/lib/leagues";
import { parseBookParam } from "@/lib/sportsbooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const leagueParam = request.nextUrl.searchParams.get("league");
  const league = isLeagueId(leagueParam) ? leagueParam : undefined;
  const book = parseBookParam(request.nextUrl.searchParams.get("book"));
  try {
    const rows = await buildEdges(league, book);
    return jsonOk({ rows, fetchedAt: new Date().toISOString() }, 90);
  } catch (err) {
    return jsonError({
      error: "Edge board unavailable",
      detail: err instanceof Error ? err.message : String(err),
      rows: [],
    });
  }
}
