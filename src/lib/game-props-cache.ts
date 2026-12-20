import { api } from "./client";
import { bookQuery, type PreferredBookId } from "./sportsbooks";
import type { PropBoardRow } from "./prop-board";
import type { LeagueId } from "./types";

export type GamePropsPayload = {
  rows: PropBoardRow[];
  unavailable: string | null;
};

const cache = new Map<string, Promise<GamePropsPayload>>();

export function loadGameProps(league: LeagueId, eventId: string, book: PreferredBookId) {
  const key = `${league}:${eventId}:${book}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const pending = api<GamePropsPayload>(
    `/api/props?league=${league}&market=all&eventId=${encodeURIComponent(eventId)}${bookQuery(book)}`,
  ).catch((err) => {
    cache.delete(key);
    throw err;
  });
  cache.set(key, pending);
  return pending;
}
