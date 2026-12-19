import { NextRequest } from "next/server";
import { parseLeague } from "@/lib/leagues";
import { searchAll } from "@/lib/search";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q") ?? "";
  const leagueParam = request.nextUrl.searchParams.get("league");
  const league = leagueParam ? parseLeague(leagueParam) : undefined;
  try {
    const hits = await searchAll(q, league);
    return Response.json({ q, hits });
  } catch (err) {
    return Response.json(
      { error: "Search unavailable", detail: err instanceof Error ? err.message : String(err), hits: [] },
      { status: 502 },
    );
  }
}
