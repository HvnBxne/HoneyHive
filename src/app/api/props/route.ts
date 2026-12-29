import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { findPlayerId, getLeaguePlayerIndex, getLeagueRosterInjuries, getPlayerGameLog } from "@/lib/espn";
import { normalizeTeamAbbr } from "@/lib/hit-rates";
import { LEAGUE_MAP, parseLeague } from "@/lib/leagues";
import { getBoardWithLines } from "@/lib/lines";
import { fallbackAllowed, getLeagueInjuries } from "@/lib/model";
import { filterAvailablePropRows } from "@/lib/model/injuries";
import { getModelRatingsSlate } from "@/lib/data-engine";
import { mergeStatyxInjuries, statyxLeagueAllowed, statyxOpponentAllowed, statyxUsageFactor } from "@/lib/statyx";
import { findGameFromMatchup } from "@/lib/pick-legs";
import { attachIndexQuotes, buildQuoteIndex, canonicalEventId, PROP_MODEL_VERSION } from "@/lib/prop-quotes";
import { evaluateRowSides, legacySideFields, resolvePropStat } from "@/lib/prop-evaluation";
import { getProps } from "@/lib/props";
import { resolveHeadshot } from "@/lib/headshots";
import { displayPosition, inferPositionFromMarket, marketFitsPosition } from "@/lib/player-stats";
import { normalizeName } from "@/lib/http";
import { filterPropForBook, parseBookParam } from "@/lib/sportsbooks";
import { loadSnapshot, snapshotLeague } from "@/lib/snapshot";
import type { Game, GameLogEntry, HitRates, PropModelView, PropRow, Sides } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

async function mapPool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size);
    out.push(...(await Promise.all(chunk.map(fn))));
  }
  return out;
}

function resolveEvents(rows: PropRow[], games: Game[]) {
  return rows.map((row) => {
    const eventId = canonicalEventId(row, games);
    return eventId ? { ...row, eventId } : row;
  });
}

export async function GET(request: NextRequest) {
  const league = parseLeague(request.nextUrl.searchParams.get("league"));
  const market = request.nextUrl.searchParams.get("market") ?? LEAGUE_MAP[league].propMarkets[0].key;
  const enrich = request.nextUrl.searchParams.get("enrich") !== "0";
  const q = (request.nextUrl.searchParams.get("q") ?? "").toLowerCase();
  const eventId = request.nextUrl.searchParams.get("eventId");
  const book = parseBookParam(request.nextUrl.searchParams.get("book"));
  try {
    let payload = await getProps(league, market);
    if (!payload.rows.length) {
      const saved = snapshotLeague(await loadSnapshot(), league);
      const snapRows = (saved?.props ?? []).filter((row) => market === "all" || row.marketKey === market || (market === "touchdowns" && (row.marketKey === "touchdowns" || row.marketKey === "passing-tds")) || !market);
      if (snapRows.length) payload = { rows: snapRows, fetchedAt: snapRows[0]?.provenance.fetchedAt ?? payload.fetchedAt };
    }
    const positions = await getLeaguePlayerIndex(league).catch(() => ({} as Record<string, { id: string; position: string; team: string }>));
    const board = await getBoardWithLines(league).catch(() => null);
    const games = board?.games ?? [];
    let snapshotRows: PropRow[] = payload.rows
      .map((row) => {
        const found = positions[normalizeName(row.playerName)];
        const position = displayPosition(league, found?.position) || inferPositionFromMarket(league, row.marketKey);
        return {
          ...row,
          position: position || undefined,
          teamHint: found?.team || row.teamHint,
          espnPlayerId: row.espnPlayerId || found?.id || undefined,
        };
      })
      .filter((row) => marketFitsPosition(league, row.marketKey, row.position));
    snapshotRows = resolveEvents(snapshotRows, games);
    const missingIds = [...new Set(snapshotRows.filter((row) => !row.espnPlayerId).map((row) => row.playerName))];
    const resolvedIds = await mapPool(missingIds, 6, async (name) => [name, await findPlayerId(league, name).catch(() => null)] as const);
    const idByName = new Map(resolvedIds);
    snapshotRows = snapshotRows.map((row) => ({ ...row, espnPlayerId: row.espnPlayerId || idByName.get(row.playerName) || undefined }));
    const index = buildQuoteIndex(snapshotRows, { snapshotAt: payload.fetchedAt, games });
    snapshotRows = attachIndexQuotes(snapshotRows, index);
    let rows = snapshotRows;
    if (book !== "all") {
      rows = rows.map((row) => filterPropForBook(row, book)).filter((row): row is PropRow => Boolean(row));
    }
    if (q) {
      rows = rows.filter(
        (r) => r.playerName.toLowerCase().includes(q) || (r.matchup ?? "").toLowerCase().includes(q),
      );
    }
    if (eventId) {
      const game = games.find((item) => item.id === eventId);
      if (game) rows = rows.filter((row) => Boolean(findGameFromMatchup([game], row.matchup)));
    }
    const [injuries, rosterInjuries, statyx] = await Promise.all([
      getLeagueInjuries(league).catch(() => []),
      getLeagueRosterInjuries(league).catch(() => []),
      getModelRatingsSlate(league),
    ]);
    const mergedInjuries = mergeStatyxInjuries(mergeStatyxInjuries(injuries, rosterInjuries), statyx.injuries);
    rows = filterAvailablePropRows(rows, mergedInjuries);
    const enriched: (PropRow & {
      hitRates?: HitRates | null;
      espnPlayerId?: string;
      stat?: string;
      model?: PropModelView | null;
      sides?: Sides;
    })[] = [];
    if (enrich) {
      const logs = new Map<string, GameLogEntry[]>();
      const mapped = await mapPool(rows, 8, async (row) => {
        try {
          const indexed = positions[normalizeName(row.playerName)];
          const playerId = row.espnPlayerId || indexed?.id || (await findPlayerId(league, row.playerName));
          const stat = resolvePropStat(row.marketKey, row.market);
          if (!playerId || !stat) {
            return { ...row, espnPlayerId: playerId ?? undefined, hitRates: null, stat: stat ?? undefined, model: null, sides: { over: null, under: null } };
          }
          if (!logs.has(playerId)) {
            const log = await getPlayerGameLog(league, playerId);
            logs.set(playerId, log.games);
          }
          const logGames = logs.get(playerId) ?? [];
          const matchedGame = findGameFromMatchup(games, row.matchup);
          const oppAbbr = row.teamHint && matchedGame
            ? normalizeTeamAbbr(matchedGame.home.abbr) === normalizeTeamAbbr(row.teamHint)
              ? matchedGame.away.abbr
              : normalizeTeamAbbr(matchedGame.away.abbr) === normalizeTeamAbbr(row.teamHint)
                ? matchedGame.home.abbr
                : undefined
            : undefined;
          const game =
            matchedGame ??
            ({
              id: row.eventId || row.id,
              league,
              name: row.matchup ?? row.playerName,
              shortName: row.matchup ?? row.playerName,
              startUtc: payload.fetchedAt,
              status: "",
              statusState: "pre",
              statusDetail: "",
              completed: false,
              home: { id: "", abbr: "", name: "", shortName: "" },
              away: { id: "", abbr: "", name: "", shortName: "" },
              provenance: { kind: "MODEL", source: "HoneyHive" },
            } satisfies Game);
          const dvpAllowed = oppAbbr ? statyxOpponentAllowed(statyx, normalizeTeamAbbr(oppAbbr), row.position, row.marketKey) : null;
          const dvpLeague = statyxLeagueAllowed(statyx, row.marketKey, row.position);
          const sides = evaluateRowSides(
            { ...row, espnPlayerId: playerId },
            {
              league,
              games: logGames,
              stat,
              marketKey: row.marketKey,
              playerName: row.playerName,
              game,
              injuries: mergedInjuries,
              opponentAllowed: dvpAllowed,
              leagueAvgAllowed: dvpLeague ?? fallbackAllowed(league),
              opponentAbbr: oppAbbr ? normalizeTeamAbbr(oppAbbr) : undefined,
              teamHint: row.teamHint ?? undefined,
              playerId,
              usageFactor: statyxUsageFactor(statyx, row.playerName, row.marketKey, mergedInjuries, row.teamHint, league),
              snapshotId: index.snapshotId,
              modelVersion: PROP_MODEL_VERSION,
              memoKey: `prop:${league}:${playerId}:${stat}`,
            },
            index,
            games,
          );
          const legacy = legacySideFields(row, sides);
          return {
            ...row,
            espnPlayerId: playerId ?? undefined,
            headshot: resolveHeadshot(league, { playerId }),
            stat,
            hitRates: legacy.hitRates,
            model: legacy.model,
            sides: {
              over: sides.over
                ? { line: row.over.line, odds: row.over.odds, book: row.over.book, ...sides.over }
                : null,
              under: sides.under
                ? { line: row.under.line, odds: row.under.odds, book: row.under.book, ...sides.under }
                : null,
            },
          };
        } catch {
          return { ...row, hitRates: null, model: null, sides: { over: null, under: null } };
        }
      });
      enriched.push(...mapped);
    }
    return jsonOk(
      {
        league,
        market,
        fetchedAt: payload.fetchedAt,
        snapshotId: index.snapshotId,
        modelVersion: PROP_MODEL_VERSION,
        unavailable: payload.unavailable ?? null,
        rows: (enrich ? enriched : rows).map((row) => {
          const publicRow = { ...row };
          delete publicRow.quotes;
          return publicRow;
        }),
        provenance: { kind: "LIVE", source: "ScoresAndOdds", fetchedAt: payload.fetchedAt },
      },
      120,
    );
  } catch (err) {
    return jsonError({
      error: "Live data unavailable",
      detail: err instanceof Error ? err.message : String(err),
      rows: [],
    });
  }
}
