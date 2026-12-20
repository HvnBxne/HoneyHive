import { findPlayerId, getLeaguePlayerIndex } from "./espn";
import { normalizeName } from "./http";
import { getBoardWithLines } from "./lines";
import { attachIndexQuotes, buildQuoteIndex, canonicalEventId } from "./prop-quotes";
import { getProps } from "./props";
import { displayPosition, inferPositionFromMarket } from "./player-stats";
import { filterPropForBook, type PreferredBookId } from "./sportsbooks";
import type { LeagueId, PropRow } from "./types";

async function mapPool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size);
    out.push(...(await Promise.all(chunk.map(fn))));
  }
  return out;
}

export async function loadPropSnapshot(league: LeagueId, market: string, book: PreferredBookId) {
  const payload = await getProps(league, market);
  const positions = await getLeaguePlayerIndex(league).catch(() => ({} as Record<string, { id: string; position: string; team: string }>));
  const board = await getBoardWithLines(league).catch(() => null);
  const games = board?.games ?? [];
  let rows: PropRow[] = payload.rows.map((row) => {
    const found = positions[normalizeName(row.playerName)];
    const position = displayPosition(league, found?.position) || inferPositionFromMarket(league, row.marketKey);
    return {
      ...row,
      position: position || undefined,
      teamHint: found?.team || row.teamHint,
      espnPlayerId: row.espnPlayerId || found?.id || undefined,
    };
  });
  const missing = [...new Set(rows.filter((row) => !row.espnPlayerId).map((row) => row.playerName))];
  const resolved = await mapPool(missing, 6, async (name) => [name, await findPlayerId(league, name).catch(() => null)] as const);
  const idByName = new Map(resolved);
  rows = rows.map((row) => {
    const eventId = canonicalEventId(row, games);
    return {
      ...row,
      espnPlayerId: row.espnPlayerId || idByName.get(row.playerName) || undefined,
      eventId: eventId || row.eventId,
    };
  });
  const index = buildQuoteIndex(rows, { snapshotAt: payload.fetchedAt, games });
  rows = attachIndexQuotes(rows, index);
  if (book !== "all") rows = rows.map((row) => filterPropForBook(row, book)).filter((row): row is PropRow => Boolean(row));
  return { rows, index, games, fetchedAt: payload.fetchedAt, positions };
}
