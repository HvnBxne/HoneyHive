import type { Game } from "./types";

export function gameIsOpen(game: Pick<Game, "statusState" | "completed">) {
  return game.statusState === "pre" || game.statusState === "in" || (!game.completed && game.statusState !== "post");
}

export function boardNeedsAdvance(games: Pick<Game, "statusState" | "completed">[]) {
  return !games.some(gameIsOpen);
}

export function openSlate<T extends Pick<Game, "statusState" | "completed" | "startUtc">>(games: T[]) {
  return games
    .filter(gameIsOpen)
    .sort((a, b) => new Date(a.startUtc).getTime() - new Date(b.startUtc).getTime());
}

export function etDateStamp(offsetDays = 0, now = new Date()) {
  const shifted = new Date(now.getTime() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(shifted)
    .replaceAll("-", "");
}
