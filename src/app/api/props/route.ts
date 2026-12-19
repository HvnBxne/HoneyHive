import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-response";
import { findPlayerId, getPlayerGameLog } from "@/lib/espn";
import { computeHitRates } from "@/lib/hit-rates";
import { LEAGUE_MAP, MARKET_STAT, parseLeague } from "@/lib/leagues";
import { getProps } from "@/lib/props";
import { loadSnapshot, snapshotLeague } from "@/lib/snapshot";
import type { HitRates, PropRow } from "@/lib/types";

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
  try {
    let payload = await getProps(league, market);
    if (!payload.rows.length) {
      const saved = snapshotLeague(await loadSnapshot(), league);
      const snapRows = (saved?.props ?? []).filter((row) => row.marketKey === market || !market);
      if (snapRows.length) payload = { rows: snapRows, fetchedAt: snapRows[0]?.provenance.fetchedAt ?? payload.fetchedAt };
    }
    let rows = payload.rows;
    if (q) {
      rows = rows.filter(
        (r) => r.playerName.toLowerCase().includes(q) || (r.matchup ?? "").toLowerCase().includes(q),
      );
    }
    const enriched: (PropRow & { hitRates?: HitRates | null; espnPlayerId?: string; stat?: string })[] = [];
    if (enrich) {
      const limit = Math.min(rows.length, 36);
      const head = rows.slice(0, limit);
      const tail = rows.slice(limit);
      const mapped = await mapPool(head, 6, async (row) => {
        try {
          const playerId = await findPlayerId(league, row.playerName);
          const line = row.over.line ?? row.under.line;
          const stat = MARKET_STAT[row.market] ?? MARKET_STAT[row.marketKey] ?? LEAGUE_MAP[league].propMarkets[0].stat;
          if (!playerId || line == null) {
            return { ...row, espnPlayerId: playerId ?? undefined, hitRates: null, stat };
          }
          const log = await getPlayerGameLog(league, playerId);
          const opponent = row.matchup?.split(/@|vs\.?/i).map((s) => s.trim()) ?? [];
          const oppAbbr = opponent.find((part) => part.length <= 4 && part === part.toUpperCase());
          return {
            ...row,
            espnPlayerId: playerId,
            stat,
            hitRates: computeHitRates(log.games, stat, line, "over", oppAbbr),
          };
        } catch {
          return { ...row, hitRates: null };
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
