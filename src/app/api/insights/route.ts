import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { buildInsights } from "@/lib/insights";
import { isLeagueId } from "@/lib/leagues";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const leagueParam = request.nextUrl.searchParams.get("league");
  const league = isLeagueId(leagueParam) ? leagueParam : undefined;
  try {
    const cards = await buildInsights(league);
    return jsonOk({ cards, fetchedAt: new Date().toISOString() }, 90);
  } catch (err) {
    return jsonError({
      error: "Insights unavailable",
      detail: err instanceof Error ? err.message : String(err),
      cards: [],
    });
  }
}
