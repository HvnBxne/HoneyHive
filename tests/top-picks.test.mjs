import assert from "node:assert/strict";
import test from "node:test";
import { readApiJson } from "../src/lib/api-json.ts";
import { filterTopPicks, rankAllSportsPicks } from "../src/lib/top-picks-rank.ts";

function pick(id, league, hit, odds, extra = {}) {
  return {
    id,
    league,
    eventId: extra.eventId ?? "g1",
    matchup: "A @ B",
    kind: extra.kind ?? "prop",
    basis: extra.kind && extra.kind !== "prop" ? "team-trend" : "player-log",
    selection: extra.selection ?? id,
    label: extra.selection ?? id,
    line: extra.line ?? 10,
    odds,
    side: extra.side ?? "over",
    homeAbbr: "B",
    awayAbbr: "A",
    hitRate: { hits: 5, total: 10, pct: 50, window: "Last 10" },
    compositeScore: 50,
    projection: hit == null ? null : { mean: 12, median: 12, p10: 8, p90: 16, hitProbability: hit, sample: 10 },
    availability: extra.availability ?? "",
    why: "",
    provenance: [],
    playerName: extra.playerName,
    statType: extra.statType,
  };
}

test("top picks ranking stays strict by model hit chance and drops doubtful players", () => {
  const ranked = rankAllSportsPicks([
    pick("nfl-spread", "nfl", 61, -110, { kind: "spread", selection: "A +3.5", line: 3.5 }),
    pick("nba-prop", "nba", 74, -115, { kind: "prop", playerName: "Luka Doncic", statType: "points", selection: "Over 32.5" }),
    pick("doubtful", "nfl", 88, -110, { availability: "Doubtful" }),
  ]);
  assert.deepEqual(
    ranked.map((row) => row.id),
    ["nba-prop", "nfl-spread"],
  );
  assert.deepEqual(
    filterTopPicks(ranked, "nfl").map((row) => row.id),
    ["nfl-spread"],
  );
});

test("non-JSON API bodies never surface the raw WebKit parse error", async () => {
  const timeoutPage = new Response("An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT", {
    status: 504,
    headers: { "content-type": "text/plain" },
  });
  await assert.rejects(() => readApiJson(timeoutPage), (err) => {
    assert.equal(err instanceof Error, true);
    assert.equal(err.message, "The request took too long. Try again.");
    assert.doesNotMatch(err.message, /did not match the expected pattern/i);
    return true;
  });

  const empty = new Response("", { status: 200 });
  await assert.rejects(() => readApiJson(empty), /Live data could not be read/);

  const ok = new Response(JSON.stringify({ bestPicks: [{ id: "1" }] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
  const payload = await readApiJson(ok);
  assert.equal(payload.bestPicks[0].id, "1");
});
