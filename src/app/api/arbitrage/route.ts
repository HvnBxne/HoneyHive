import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { scanArbitrage, type ArbMarketFilter } from "@/lib/arbitrage";
import { cacheClear } from "@/lib/http";
import { isLeagueId } from "@/lib/leagues";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

function parseMarket(value: string | null): ArbMarketFilter {
  return value === "game" || value === "props" ? value : "all";
}

export async function GET(request: NextRequest) {
  const leagueParam = request.nextUrl.searchParams.get("league");
  const league = leagueParam === "all" || !leagueParam ? "all" : isLeagueId(leagueParam) ? leagueParam : "all";
  const market = parseMarket(request.nextUrl.searchParams.get("market"));
  const book = request.nextUrl.searchParams.get("book") || "all";
  const fresh = request.nextUrl.searchParams.get("fresh") === "1" || request.nextUrl.searchParams.get("refresh") === "1";
  if (fresh) cacheClear();
  try {
    const payload = await scanArbitrage({ league, market, book, fresh });
    if (fresh) {
      return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
    }
    return jsonOk(payload, 45);
  } catch (err) {
    return jsonError({
      error: "Arbitrage scan unavailable",
      detail: err instanceof Error ? err.message : String(err),
      arbs: [],
      nearArbs: [],
    });
  }
}
