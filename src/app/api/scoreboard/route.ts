import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { getMlbResearchSlate, getScoreboard } from "@/lib/espn";
import { parseLeague } from "@/lib/leagues";
import { deriveSignals, getSplits, matchSplitToGame } from "@/lib/splits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const dates = request.nextUrl.searchParams.get("dates") ?? undefined;
  const includeSplits = request.nextUrl.searchParams.get("splits") !== "0";
  try {
    const board =
      league === "mlb" && !dates
        ? await (async () => {
            const current = await getScoreboard("mlb");
            if (current.offseason) {
              const research = await getMlbResearchSlate();
              return { ...current, researchGames: research.games, researchDate: research.researchDate };
            }
            return { ...current, researchGames: [], researchDate: undefined };
          })()
        : { ...(await getScoreboard(league, dates)), researchGames: [], researchDate: undefined };

    let splitsPayload: Awaited<ReturnType<typeof getSplits>> | null = null;
    if (includeSplits && !(league === "mlb" && board.offseason)) {
      splitsPayload = await getSplits(league);
    }

    const games = board.games.map((game) => {
      const split = splitsPayload ? matchSplitToGame(game, splitsPayload.games) : undefined;
      return {
        ...game,
        split: split ?? null,
        signals: deriveSignals(game, split),
      };
    });

    return jsonOk({
      league,
      offseason: board.offseason,
      seasonLabel: board.seasonLabel,
      week: board.week,
      fetchedAt: board.fetchedAt,
      games,
      researchGames: board.researchGames,
      researchDate: board.researchDate,
      splitsSource: splitsPayload?.source ?? null,
      splitsError: splitsPayload?.error ?? null,
      provenance: { kind: "LIVE", source: "ESPN", fetchedAt: board.fetchedAt },
    });
  } catch (err) {
    return jsonError({
      error: "Live data unavailable",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}
