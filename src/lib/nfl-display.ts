export function totalSentence(market: number | null, final: number | null) {
  if (final == null || !Number.isFinite(final) || final < 0) return "";
  const prefix = market != null && Number.isFinite(market) ? `The market total is ${market}, and the ` : "The ";
  return `${prefix}coaching-adjusted total is ${final.toFixed(1)}.`;
}

export function passingSample<T extends { role: "start" | "relief" | "unknown" | "dnp"; stats: Record<string, number> }>(
  games: T[],
  stat: string,
  currentStarter: boolean,
  minimum = 5,
) {
  const starts = games.filter(
    (game) => game.role === "start" && Number.isFinite(game.stats[stat]) && Number.isFinite(game.stats.passingAttempts),
  );
  const reason = !currentStarter ? "role_unconfirmed" : starts.length < minimum ? "insufficient_starts" : null;
  return { starts, reason };
}
