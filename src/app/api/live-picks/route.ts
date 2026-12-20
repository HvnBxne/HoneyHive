import { NextRequest } from "next/server";
import { jsonPrivate } from "@/lib/api-response";
import { buildLivePicks, countLiveGames } from "@/lib/live-picks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const league = request.nextUrl.searchParams.get("league") ?? "all";
  const eventId = request.nextUrl.searchParams.get("eventId");
  try {
    if (request.nextUrl.searchParams.get("count") === "1") {
      return jsonPrivate(await countLiveGames(league));
    }
    const payload = await buildLivePicks(league, eventId);
    return jsonPrivate(payload);
  } catch (err) {
    return jsonPrivate(
      {
        error: "Live picks unavailable",
        detail: err instanceof Error ? err.message : String(err),
        league,
        updatedAt: new Date().toISOString(),
        liveCount: 0,
        nextKickoff: null,
        games: [],
        picks: [],
      },
      502,
    );
  }
}
