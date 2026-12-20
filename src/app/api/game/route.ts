import { NextRequest } from "next/server";
import { jsonError, jsonOk, jsonPrivate } from "@/lib/api-response";
import { getGameSummary } from "@/lib/espn";
import { cacheClear } from "@/lib/http";
import { applyPreferredBookToGame } from "@/lib/book-lines";
import { findGameWithLines } from "@/lib/lines";
import { parseBookParam } from "@/lib/sportsbooks";
import { parseLeague } from "@/lib/leagues";
import { loadSnapshot, snapshotLeague } from "@/lib/snapshot";
import { deriveSignals, getDkMovement, getSplits, matchSplitToGame } from "@/lib/splits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return jsonError({ error: "Missing game id" }, 400);
  if (request.nextUrl.searchParams.get("refresh") === "1") cacheClear();
  const book = parseBookParam(request.nextUrl.searchParams.get("book"));
  try {
    const found = await findGameWithLines(league, id);
    if (!found) return jsonError({ error: "Game not found" }, 404);
    const game = await applyPreferredBookToGame(found, book);
    const snapshot = await loadSnapshot();
    const [summary, splits] = await Promise.all([
      getGameSummary(league, id).catch(() => null),
      league === "mlb" ? getSplits(league).catch(() => null) : getSplits(league),
    ]);
    const saved = snapshotLeague(snapshot, league);
    const splitGames = splits?.games.length ? splits.games : saved?.splits ?? [];
    const split = matchSplitToGame(game, splitGames);
    let movement = null;
    const dk = matchSplitToGame(game, (await getSplits(league, "DraftKingsNetwork").catch(() => ({ games: [] }))).games);
    const dkEventId = dk?.dkEventId ?? summary?.dkEventId ?? undefined;
    if (dkEventId) {
      movement = await getDkMovement(dkEventId).catch(() => null);
    }
    const body = {
      game,
      summary,
      split: split ?? null,
      dkSplit: dk ?? null,
      signals: deriveSignals(game, split),
      movement,
      splitsSource: splits?.source ?? saved?.splits[0]?.source ?? null,
      splitsError: splits?.error ?? null,
      snapshotUpdatedAt: snapshot?.updatedAt ?? null,
      provenance: { kind: "LIVE", source: game.odds?.lineLabel ?? "ESPN", fetchedAt: game.provenance.fetchedAt },
    };
    return game.statusState === "in" ? jsonPrivate(body) : jsonOk(body);
  } catch (err) {
    return jsonError({
      error: "Live data unavailable",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}
