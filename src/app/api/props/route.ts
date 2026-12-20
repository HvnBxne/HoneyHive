import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { findPlayerId, getLeaguePlayerIndex, getPlayerGameLog } from "@/lib/espn";
import { computeHitRates, valuesFor } from "@/lib/hit-rates";
import { LEAGUE_MAP, MARKET_STAT, parseLeague } from "@/lib/leagues";
import { getBoardWithLines } from "@/lib/lines";
import { fallbackAllowed, getLeagueInjuries, scorePropModel } from "@/lib/model";
import { findGameFromMatchup } from "@/lib/pick-legs";
import { looksLikeAltPropLine } from "@/lib/pick-label";
import { getProps } from "@/lib/props";
import { resolveHeadshot } from "@/lib/headshots";
import { displayPosition, inferPositionFromMarket, marketFitsPosition } from "@/lib/player-stats";
import { normalizeName } from "@/lib/http";
import { filterPropForBook, parseBookParam } from "@/lib/sportsbooks";
import { loadSnapshot, snapshotLeague } from "@/lib/snapshot";
import type { Game, HitRates, PropModelView, PropRow } from "@/lib/types";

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
    let rows: PropRow[] = payload.rows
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
    if (book !== "all") {
      rows = rows.map((row) => filterPropForBook(row, book)).filter((row): row is PropRow => Boolean(row));
    }
    if (q) {
      rows = rows.filter(
        (r) => r.playerName.toLowerCase().includes(q) || (r.matchup ?? "").toLowerCase().includes(q),
      );
    }
    if (eventId) {
      const board = await getBoardWithLines(league).catch(() => null);
      const game = board?.games.find((item) => item.id === eventId);
      if (game) rows = rows.filter((row) => Boolean(findGameFromMatchup([game], row.matchup)));
    }
    const enriched: (PropRow & {
      hitRates?: HitRates | null;
      espnPlayerId?: string;
      stat?: string;
      model?: PropModelView | null;
    })[] = [];
    if (enrich) {
      const [injuries, board] = await Promise.all([
        getLeagueInjuries(league).catch(() => []),
        getBoardWithLines(league).catch(() => null),
      ]);
      const games = board?.games ?? [];
      const limit = Math.min(rows.length, eventId ? 80 : 36);
      const head = rows.slice(0, limit);
      const tail = rows.slice(limit);
      const mapped = await mapPool(head, 6, async (row) => {
        try {
          const playerId = await findPlayerId(league, row.playerName);
          const overLine = row.over.line;
          const underLine = row.under.line;
          const altPair = looksLikeAltPropLine(overLine, underLine);
          const line = altPair
            ? Math.max(overLine ?? 0, underLine ?? 0)
            : (overLine ?? underLine);
          const stat =
            row.marketKey === "touchdowns"
              ? "anytimeTouchdowns"
              : row.marketKey === "passing-tds"
                ? "passingTouchdowns"
                : (MARKET_STAT[row.market] ?? MARKET_STAT[row.marketKey] ?? LEAGUE_MAP[league].propMarkets[0].stat);
          if (!playerId || line == null) {
            return { ...row, espnPlayerId: playerId ?? undefined, hitRates: null, stat, model: null };
          }
          const log = await getPlayerGameLog(league, playerId);
          const opponent = row.matchup?.split(/@|vs\.?/i).map((s) => s.trim()) ?? [];
          const oppAbbr = opponent.find((part) => part.length <= 4 && part === part.toUpperCase());
          const hitRates = computeHitRates(log.games, stat, line, "over", oppAbbr);
          const game =
            findGameFromMatchup(games, row.matchup) ??
            ({
              id: row.id,
              league,
              name: row.matchup ?? row.playerName,
              shortName: row.matchup ?? row.playerName,
              startUtc: new Date().toISOString(),
              status: "",
              statusState: "pre",
              statusDetail: "",
              completed: false,
              home: { id: "", abbr: "", name: "", shortName: "" },
              away: { id: "", abbr: "", name: "", shortName: "" },
              provenance: { kind: "MODEL", source: "HoneyHive" },
            } satisfies Game);
          const model = scorePropModel({
            league,
            games: log.games,
            values: valuesFor(log.games, stat),
            marketKey: row.marketKey,
            line,
            side: "over",
            empiricalPct: hitRates.l10.pct ?? hitRates.season.pct,
            playerName: row.playerName,
            game,
            injuries,
            opponentAllowed: null,
            leagueAvgAllowed: fallbackAllowed(league),
            memoKey: `prop:${league}:${playerId}:${stat}`,
            sideOdds: row.over.odds,
            otherOdds: row.over.line != null && row.under.line != null && row.over.line === row.under.line ? row.under.odds : null,
            teamHint: row.teamHint ?? undefined,
          }).view;
          return {
            ...row,
            espnPlayerId: playerId ?? undefined,
            headshot: resolveHeadshot(league, { playerId }),
            stat,
            hitRates,
            model,
          };
        } catch {
          return { ...row, hitRates: null, model: null };
        }
      });
      enriched.push(...mapped, ...tail);
    }
    return jsonOk(
      {
        league,
        market,
        fetchedAt: payload.fetchedAt,
        unavailable: payload.unavailable ?? null,
        rows: enrich ? enriched : rows,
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
