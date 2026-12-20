import assert from "node:assert/strict";
import test from "node:test";
import { rankInsightPicks } from "../src/lib/insight-ranks.ts";

function pick(id, hit, odds, pct = 50, total = 10, score = 50) {
  return {
    id,
    league: "nfl",
    eventId: "g1",
    matchup: "A @ B",
    kind: "prop",
    basis: "player-log",
    selection: id,
    label: id,
    line: 10,
    odds,
    side: "over",
    homeAbbr: "B",
    awayAbbr: "A",
    hitRate: { hits: 5, total, pct, window: "Last 10" },
    compositeScore: score,
    projection: { mean: 12, median: 12, p10: 8, p90: 16, hitProbability: hit, sample: 10 },
    availability: "",
    why: "",
    provenance: [],
  };
}

test("spotlight leads with the highest model hit rate", () => {
  const ranked = rankInsightPicks([
    pick("low", 54, -110, 80, 10, 90),
    pick("high", 71, -150, 40, 10, 40),
    pick("tie-b", 66, -110, 60, 8, 70),
    pick("tie-a", 66, -110, 60, 10, 70),
  ]);
  assert.deepEqual(
    ranked.spotlight.map((row) => row.id),
    ["high", "tie-a", "tie-b", "low"],
  );
});

test("highest value ranks by expected value and skips spotlight unless the pool is small", () => {
  const pool = [
    pick("chalk", 78, -250, 70, 10, 60),
    pick("mid-a", 62, -105, 50, 10, 52),
    pick("mid-b", 61, -110, 50, 10, 51),
    pick("mid-c", 60, -115, 50, 10, 50),
    pick("mid-d", 57, -120, 50, 10, 49),
    pick("mid-e", 56, -125, 50, 10, 48),
    pick("mid-f", 55, -130, 50, 10, 47),
    pick("mid-g", 54, -135, 50, 10, 46),
    pick("value", 52, 180, 55, 10, 45),
  ];
  const ranked = rankInsightPicks(pool);
  assert.equal(ranked.spotlight[0].id, "chalk");
  assert.equal(ranked.spotlight.some((row) => row.id === "value"), false);
  assert.equal(ranked.valuePlays[0].id, "value");
  assert.equal(ranked.valuePlays.some((row) => row.id === "chalk"), false);

  const small = rankInsightPicks(pool.slice(0, 3));
  assert.equal(small.valuePlays.some((row) => small.spotlight.some((spot) => spot.id === row.id)), true);
});
