import { NextRequest } from "next/server";
import { getScoreboard } from "@/lib/espn";
import { parseLeague } from "@/lib/leagues";
import { deriveSignals, getSplits, matchSplitToGame } from "@/lib/splits";
import type { SplitGame } from "@/lib/types";

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const sourceParam = request.nextUrl.searchParams.get("source") ?? "auto";
  const source =
    sourceParam === "ActionNetwork" || sourceParam === "DraftKingsNetwork" || sourceParam === "ScoresAndOdds"
      ? sourceParam
      : "auto";
  try {
    const [board, splits] = await Promise.all([getScoreboard(league), getSplits(league, source)]);
    const rows = splits.games.map((split: SplitGame) => {
      const game = board.games.find((g) => matchSplitToGame(g, [split]));
      return {
        split,
        game: game ?? null,
        signals: game ? deriveSignals(game, split) : [],
      };
    });
    return Response.json({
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
    return Response.json(
      { error: "Live data unavailable", detail: err instanceof Error ? err.message : String(err), rows: [] },
      { status: 502 },
    );
  }
}
