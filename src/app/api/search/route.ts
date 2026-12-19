import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { parseLeague } from "@/lib/leagues";
import { searchAll } from "@/lib/search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q") ?? "";
  const leagueParam = request.nextUrl.searchParams.get("league");
  const league = leagueParam ? parseLeague(leagueParam) : undefined;
  try {
    const hits = await searchAll(q, league);
    return jsonOk({ q, hits }, 30);
  } catch (err) {
    return jsonError({
      error: "Search unavailable",
      detail: err instanceof Error ? err.message : String(err),
      hits: [],
    });
  }
}
