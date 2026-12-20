import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { parseLeague } from "@/lib/leagues";
import { buildResearch } from "@/lib/research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  try {
    return jsonOk(await buildResearch(league), 300);
  } catch (err) {
    return jsonError({
      error: "Research modules unavailable",
      detail: err instanceof Error ? err.message : String(err),
      league,
      leaders: [],
      spotlights: [],
      trends: [],
      ats: [],
      totals: [],
    });
  }
}
