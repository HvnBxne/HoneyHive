import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { getGameSummary, getMlbResearchSlate, getScoreboard } from "@/lib/espn";
import { parseLeague } from "@/lib/leagues";
import { deriveSignals, getDkMovement, getSplits, matchSplitToGame } from "@/lib/splits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return jsonError({ error: "Missing game id" }, 400);
  try {
    let board = await getScoreboard(league);
    let game = board.games.find((g) => g.id === id);
    if (!game && league === "mlb") {
      const research = await getMlbResearchSlate();
      game = research.games.find((g) => g.id === id);
      board = { ...board, games: research.games };
    }
    if (!game) return jsonError({ error: "Game not found" }, 404);
    const [summary, splits] = await Promise.all([
      getGameSummary(league, id).catch(() => null),
      league === "mlb" && board.offseason ? Promise.resolve(null) : getSplits(league),
    ]);
    const split = splits ? matchSplitToGame(game, splits.games) : undefined;
    let movement = null;
    const dk = splits ? matchSplitToGame(game, (await getSplits(league, "DraftKingsNetwork").catch(() => ({ games: [] }))).games) : undefined;
    if (dk?.dkEventId) {
      movement = await getDkMovement(dk.dkEventId).catch(() => null);
    }
    return jsonOk({
      game,
      summary,
      split: split ?? null,
      dkSplit: dk ?? null,
      signals: deriveSignals(game, split),
      movement,
      splitsSource: splits?.source ?? null,
      splitsError: splits?.error ?? null,
      provenance: { kind: "LIVE", source: "ESPN", fetchedAt: board.fetchedAt },
    });
  } catch (err) {
    return jsonError({
      error: "Live data unavailable",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}
