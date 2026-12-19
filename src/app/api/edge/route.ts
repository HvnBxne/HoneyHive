import { NextRequest } from "next/server";
import { buildEdges } from "@/lib/insights";
import { isLeagueId } from "@/lib/leagues";

export async function GET(request: NextRequest) {
  const leagueParam = request.nextUrl.searchParams.get("league");
  const league = isLeagueId(leagueParam) ? leagueParam : undefined;
  try {
    const rows = await buildEdges(league);
    return Response.json({ rows, fetchedAt: new Date().toISOString() });
  } catch (err) {
    return Response.json(
      { error: "Edge board unavailable", detail: err instanceof Error ? err.message : String(err), rows: [] },
      { status: 502 },
    );
  }
}
