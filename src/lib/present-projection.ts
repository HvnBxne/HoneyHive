import { reconcileScoreboard } from "./scoreboard";
import type { GameProjection } from "./types";

export function presentProjection(projection: GameProjection | null): GameProjection | null {
  if (!projection) return null;
  const margin = projection.awayMean != null && projection.homeMean != null ? projection.awayMean - projection.homeMean : null;
  const displayed = reconcileScoreboard(projection.totalMean, margin);
  return { ...projection, displayAway: displayed.away, displayHome: displayed.home, marginClamped: displayed.clamped };
}
