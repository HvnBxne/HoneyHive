import assert from "node:assert/strict";
import test from "node:test";
import {
  dedupeLivePropPicks,
  filterLivePropRowForBook,
  groupLivePropRows,
  mergeLivePropEnrichment,
} from "../src/lib/live-prop-board.ts";

function pick(partial) {
  return {
    id: partial.id,
    league: "nfl",
    eventId: "401873133",
    matchup: "MIA @ GB",
    kind: "prop",
    conviction: "Medium",
    score: partial.score ?? 60,
    title: `Live Player Prop · ${partial.playerName}`,
    why: "Live line still open.",
    selection: partial.selection ?? `Live ${partial.playerName}`,
    side: partial.side,
    line: partial.line,
    odds: partial.odds,
    playerName: partial.playerName,
    playerId: partial.playerId ?? "1",
    espnPlayerId: partial.playerId ?? "1",
    headshot: partial.headshot,
    statType: partial.statType,
    book: partial.book,
    market: partial.market,
    marketKey: partial.marketKey,
    position: partial.position,
    teamHint: partial.teamHint,
    propRowId: partial.propRowId,
    homeAbbr: "GB",
    awayAbbr: "MIA",
    liveScore: "MIA 10 – 7 GB",
    liveClock: "15:00 - 2nd",
    provenance: [{ kind: "LIVE", source: "test" }],
  };
}

test("live player props drop exact player/stat/side/line/book duplicates", () => {
  const rows = dedupeLivePropPicks([
    pick({
      id: "a",
      playerName: "Malik Willis",
      statType: "passingYards",
      marketKey: "passing-yards",
      side: "under",
      line: 186.5,
      odds: -111,
      book: "draftkings",
    }),
    pick({
      id: "b",
      playerName: "Malik Willis",
      statType: "passingYards",
      marketKey: "passing-yards",
      side: "under",
      line: 186.5,
      odds: -111,
      book: "DraftKings",
    }),
    pick({
      id: "c",
      playerName: "Malik Willis",
      statType: "passingYards",
      marketKey: "passing-yards",
      side: "over",
      line: 173.5,
      odds: -115,
      book: "fanduel",
    }),
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((row) => `${row.side}:${row.line}`),
    ["under:186.5", "over:173.5"],
  );
});

test("live player props group over and under from the same posted row", () => {
  const grouped = groupLivePropRows([
    pick({
      id: "over",
      playerName: "Malik Willis",
      statType: "passingYards",
      market: "Passing Yards",
      marketKey: "passing-yards",
      side: "over",
      line: 173.5,
      odds: -115,
      book: "fanduel",
      propRowId: "willis-pass",
      position: "QB",
      teamHint: "MIA",
      score: 70,
    }),
    pick({
      id: "under",
      playerName: "Malik Willis",
      statType: "passingYards",
      market: "Passing Yards",
      marketKey: "passing-yards",
      side: "under",
      line: 186.5,
      odds: -111,
      book: "draftkings",
      propRowId: "willis-pass",
      position: "QB",
      teamHint: "MIA",
      score: 64,
    }),
    pick({
      id: "alt-over",
      playerName: "Malik Willis",
      statType: "passingYards",
      market: "Passing Yards",
      marketKey: "passing-yards",
      side: "over",
      line: 152.5,
      odds: -115,
      book: "fanduel",
      propRowId: "willis-pass-alt",
      score: 55,
    }),
  ]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].playerName, "Malik Willis");
  assert.equal(grouped[0].market, "Passing Yards");
  assert.equal(grouped[0].position, "QB");
  assert.equal(grouped[0].over.line, 173.5);
  assert.equal(grouped[0].under.line, 186.5);
  assert.equal(grouped[0].over.book, "fanduel");
  assert.equal(grouped[0].under.book, "draftkings");
  assert.equal(grouped[1].over.line, 152.5);
  assert.equal(grouped[1].under.odds, null);
});

test("live enrichment keeps cleared sides closed and copies hit-rate fields", () => {
  const liveRows = groupLivePropRows([
    pick({
      id: "under",
      playerName: "Malik Willis",
      statType: "passingYards",
      market: "Passing Yards",
      marketKey: "passing-yards",
      side: "under",
      line: 186.5,
      odds: -111,
      book: "draftkings",
      propRowId: "willis-pass",
    }),
  ]);
  const merged = mergeLivePropEnrichment(liveRows, [
    {
      ...liveRows[0],
      id: "enriched",
      position: "QB",
      teamHint: "MIA",
      over: { line: 173.5, odds: -115, book: "fanduel" },
      under: { line: 186.5, odds: -111, book: "draftkings" },
      hitRates: { l5: { hits: 3, total: 5, pct: 60 }, l10: { hits: 6, total: 10, pct: 60 }, l20: { hits: 12, total: 20, pct: 60 }, season: { hits: 8, total: 12, pct: 67 }, h2h: { hits: 1, total: 2, pct: 50 } },
      model: { mean: 170, median: 168, p10: 140, p90: 210, hitProbability: 61.2, sample: 10, compositeScore: 58 },
    },
  ]);
  assert.equal(merged[0].over.odds, null);
  assert.equal(merged[0].under.line, 186.5);
  assert.equal(merged[0].position, "QB");
  assert.equal(merged[0].model.hitProbability, 61.2);
  const draftkings = filterLivePropRowForBook(merged[0], "draftkings");
  const fanduel = filterLivePropRowForBook(merged[0], "fanduel");
  assert.equal(draftkings?.under.book, "draftkings");
  assert.equal(fanduel, null);
});
