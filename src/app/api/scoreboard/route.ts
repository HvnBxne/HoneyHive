import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { cacheClear } from "@/lib/http";
import { getBoardWithLines, getMlbResearchWithLines } from "@/lib/lines";
import { parseLeague } from "@/lib/leagues";
import { loadSnapshot, snapshotLeague } from "@/lib/snapshot";
import { deriveSignals, getSplits, matchSplitToGame } from "@/lib/splits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const dates = request.nextUrl.searchParams.get("dates") ?? undefined;
  const includeSplits = request.nextUrl.searchParams.get("splits") !== "0";
  if (request.nextUrl.searchParams.get("refresh") === "1") cacheClear();
  try {
    const board =
      league === "mlb" && !dates
        ? await (async () => {
            const current = await getBoardWithLines("mlb");
            if (current.offseason) {
              const research = await getMlbResearchWithLines();
              return { ...current, researchGames: research.games, researchDate: research.researchDate };
            }
            return { ...current, researchGames: [], researchDate: undefined };
          })()
        : { ...(await getBoardWithLines(league, dates)), researchGames: [], researchDate: undefined };

    let splitsPayload: Awaited<ReturnType<typeof getSplits>> | null = null;
    if (includeSplits && !(league === "mlb" && board.offseason)) {
      splitsPayload = await getSplits(league);
      if (!splitsPayload.games.length) {
        const saved = snapshotLeague(await loadSnapshot(), league);
        if (saved?.splits.length) {
          splitsPayload = { games: saved.splits, source: saved.splits[0]?.source ?? null, fetchedAt: saved.splits[0]?.fetchedAt ?? board.fetchedAt };
        }
      }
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
      snapshotUpdatedAt: board.snapshotUpdatedAt ?? null,
      games,
      researchGames: board.researchGames,
      researchDate: board.researchDate,
      splitsSource: splitsPayload?.source ?? null,
      splitsError: splitsPayload?.error ?? null,
      provenance: { kind: "LIVE", source: "ESPN", fetchedAt: board.fetchedAt },
    });
  } catch (err) {
    const snapshot = await loadSnapshot();
    const saved = snapshotLeague(snapshot, league);
    if (saved?.games.length) {
      return jsonOk({
        league,
        offseason: league === "mlb",
        fetchedAt: snapshot?.updatedAt,
        snapshotUpdatedAt: snapshot?.updatedAt ?? null,
        games: saved.games.map((game) => {
          const split = matchSplitToGame(game, saved.splits);
          return { ...game, split: split ?? null, signals: deriveSignals(game, split) };
        }),
        researchGames: [],
        splitsSource: saved.splits[0]?.source ?? null,
        provenance: { kind: "LIVE", source: "Saved snapshot", fetchedAt: snapshot?.updatedAt },
      });
    }
    return jsonError({
      error: "Live data unavailable",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}
