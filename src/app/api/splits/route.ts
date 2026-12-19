import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { getBoardWithLines } from "@/lib/lines";
import { parseLeague } from "@/lib/leagues";
import { collapseSplitGame, deriveSignals, getSplits, matchSplitToGame } from "@/lib/splits";
import type { SplitGame } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const sourceParam = request.nextUrl.searchParams.get("source") ?? "auto";
  const source =
    sourceParam === "ActionNetwork" || sourceParam === "DraftKingsNetwork" || sourceParam === "ScoresAndOdds"
      ? sourceParam
      : "auto";
  try {
    const [board, splits] = await Promise.all([getBoardWithLines(league), getSplits(league, source)]);
    const rows = splits.games.map((raw: SplitGame) => {
      const split = collapseSplitGame(raw);
      const game = board.games.find((g) => matchSplitToGame(g, [split]));
      return {
        split,
        game: game ?? null,
        signals: game ? deriveSignals(game, split) : [],
      };
    });
    return jsonOk({
      league,
      offseason: board.offseason,
      source: splits.source,
      fetchedAt: splits.fetchedAt,
      error: splits.error ?? null,
      rows,
      provenance: splits.source
        ? { kind: "LIVE", source: splits.source, fetchedAt: splits.fetchedAt }
        : { kind: "LIVE", source: "unavailable", fetchedAt: splits.fetchedAt },
    });
  } catch (err) {
    return jsonError({
      error: "Live data unavailable",
      detail: err instanceof Error ? err.message : String(err),
      rows: [],
    });
  }
}
