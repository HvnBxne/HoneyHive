import { NextRequest } from "next/server";
import { buildInsights } from "@/lib/insights";
import { isLeagueId } from "@/lib/leagues";

export async function GET(request: NextRequest) {
  const leagueParam = request.nextUrl.searchParams.get("league");
  const league = isLeagueId(leagueParam) ? leagueParam : undefined;
  try {
    const cards = await buildInsights(league);
    return Response.json({ cards, fetchedAt: new Date().toISOString() });
  } catch (err) {
    return Response.json(
      { error: "Insights unavailable", detail: err instanceof Error ? err.message : String(err), cards: [] },
      { status: 502 },
    );
  }
}
