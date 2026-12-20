import { findGameFromMatchup } from "./pick-legs";
import type { Game } from "./types";

export function isPregameLocked(statusState?: string, completed?: boolean) {
  return statusState === "in" || statusState === "post" || Boolean(completed);
}

function matchupMentionsGame(game: Game, matchup?: string | null) {
  if (!matchup) return false;
  const text = matchup.toUpperCase();
  const away = [game.away.abbr, game.away.shortName, game.away.name].filter(Boolean).map((value) => value.toUpperCase());
  const home = [game.home.abbr, game.home.shortName, game.home.name].filter(Boolean).map((value) => value.toUpperCase());
  return away.some((token) => text.includes(token)) && home.some((token) => text.includes(token));
}

export function gameForMatchup(games: Game[], matchup?: string | null, eventId?: string) {
  return (
    (eventId ? games.find((item) => item.id === eventId) : undefined) ??
    findGameFromMatchup(games, matchup) ??
    games.find((item) => matchupMentionsGame(item, matchup)) ??
    null
  );
}

export function lockedGameForMatchup(games: Game[], matchup?: string | null, eventId?: string) {
  const game = gameForMatchup(games, matchup, eventId);
  if (!game || !isPregameLocked(game.statusState, game.completed)) return null;
  return game;
}
