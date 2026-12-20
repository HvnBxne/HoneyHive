import type { TeamResult } from "../team-results";
import type { TrackRecord } from "../types";

export function buildTrackRecord(resultsByTeam: Map<string, TeamResult[]>): TrackRecord {
  let scoreError = 0;
  let totalError = 0;
  let graded = 0;
  let leanHits = 0;
  let leanTotal = 0;
  let predictedSum = 0;

  for (const results of resultsByTeam.values()) {
    const chronological = [...results].reverse();
    for (let i = 5; i < chronological.length; i += 1) {
      const prior = chronological.slice(Math.max(0, i - 10), i);
      if (prior.length < 5) continue;
      const projected = prior.reduce((sum, row) => sum + row.teamScore, 0) / prior.length;
      const projectedTotal = prior.reduce((sum, row) => sum + row.teamScore + row.oppScore, 0) / prior.length;
      const actual = chronological[i];
      scoreError += Math.abs(projected - actual.teamScore);
      totalError += Math.abs(projectedTotal - (actual.teamScore + actual.oppScore));
      graded += 1;
      const wins = prior.filter((row) => row.teamScore > row.oppScore).length;
      const prob = wins / prior.length;
      if (prob >= 0.6 || prob <= 0.4) {
        leanTotal += 1;
        predictedSum += prob >= 0.6 ? prob : 1 - prob;
        const won = actual.teamScore > actual.oppScore;
        if ((prob >= 0.6 && won) || (prob <= 0.4 && !won)) leanHits += 1;
      }
    }
  }

  if (graded < 8) {
    return {
      provenance: "MODEL",
      sample: graded,
      winRate: null,
      avgScoreError: null,
      avgTotalError: null,
      calibration: null,
      note: "Not enough finished games yet to grade the model. This stays pending instead of showing a made-up record.",
    };
  }

  const winRate = leanTotal ? Math.round((leanHits / leanTotal) * 1000) / 10 : null;
  const expected = leanTotal ? Math.round((predictedSum / leanTotal) * 1000) / 10 : null;
  return {
    provenance: "MODEL",
    sample: graded,
    winRate,
    avgScoreError: Math.round((scoreError / graded) * 10) / 10,
    avgTotalError: Math.round((totalError / graded) * 10) / 10,
    calibration: winRate != null && expected != null ? Math.round((winRate - expected) * 10) / 10 : null,
    note: `Simulated from ${graded} past final scores, not a live graded pick log. A coin flip would be 50%. When the model leaned, those leans hit ${winRate ?? "—"}% of the time.`,
  };
}
