import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { buildGameOverview } from "@/lib/game-overview";
import { parseBookParam } from "@/lib/sportsbooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const league = request.nextUrl.searchParams.get("league") ?? "all";
  const book = parseBookParam(request.nextUrl.searchParams.get("book"));
  try {
    return jsonOk(await buildGameOverview(league, book), 45);
  } catch (err) {
    return jsonError({
      error: "Game overview unavailable",
      detail: err instanceof Error ? err.message : String(err),
      league,
      updatedAt: new Date().toISOString(),
      games: [],
      reserve: [],
      spotlight: [],
      valuePlays: [],
      rankPool: [],
      trackRecord: null,
    });
  }
}
