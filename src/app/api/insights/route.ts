import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { buildInsights } from "@/lib/insights";
import { isLeagueId } from "@/lib/leagues";
import { loadSnapshot, snapshotLeague } from "@/lib/snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const leagueParam = request.nextUrl.searchParams.get("league");
  const league = isLeagueId(leagueParam) ? leagueParam : undefined;
  try {
    const cards = await buildInsights(league);
    if (cards.length) return jsonOk({ cards, fetchedAt: new Date().toISOString() }, 90);
    const snapshot = await loadSnapshot();
    const fallback = league
      ? snapshotLeague(snapshot, league)?.insights ?? []
      : Object.values(snapshot?.leagues ?? {}).flatMap((entry) => entry?.insights ?? []);
    return jsonOk({ cards: fallback.length ? fallback : cards, fetchedAt: snapshot?.updatedAt ?? new Date().toISOString() }, 90);
  } catch (err) {
    const snapshot = await loadSnapshot();
    const fallback = league
      ? snapshotLeague(snapshot, league)?.insights ?? []
      : Object.values(snapshot?.leagues ?? {}).flatMap((entry) => entry?.insights ?? []);
    if (fallback.length) {
      return jsonOk({ cards: fallback, fetchedAt: snapshot?.updatedAt ?? new Date().toISOString() }, 90);
    }
    return jsonError({
      error: "Insights unavailable",
      detail: err instanceof Error ? err.message : String(err),
      cards: [],
    });
  }
}
