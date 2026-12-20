import assert from "node:assert/strict";
import test from "node:test";
import { buildTotalHistory } from "../src/lib/model/total-history.ts";
import { clearDistributionMemo, projectDistribution } from "../src/lib/model/distribution.ts";
import { reconcileScoreboard } from "../src/lib/scoreboard.ts";
import { evaluateQuotedSide, oppositeQuote, pairedOtherOdds, quotesFromRow } from "../src/lib/prop-quotes.ts";
import { computeHitRates, normalizeTeamAbbr, valuesFor, windowHits } from "../src/lib/hit-rates.ts";
import { noVigPair } from "../src/lib/odds.ts";

function row(eventId, date, teamScore, oppScore, oppId, oppAbbr) {
  return { eventId, date, teamScore, oppScore, home: false, neutral: false, oppId, oppAbbr };
}

const DET = [
  row("401873117", "2026-12-18T18:00:00Z", 31, 24, "10", "TEN"),
  row("401873098", "2026-12-15T18:00:00Z", 20, 12, "1", "ATL"),
  row("401873081", "2026-12-13T18:00:00Z", 35, 39, "3", "CHI"),
  row("401873072", "2026-12-11T18:00:00Z", 31, 21, "27", "TB"),
  row("401873053", "2026-12-09T18:00:00Z", 35, 10, "17", "NE"),
  row("401873042", "2026-11-20T18:00:00Z", 19, 9, "15", "MIA"),
  row("401873030", "2026-11-02T18:00:00Z", 19, 15, "16", "MIN"),
  row("401873020", "2026-10-26T18:00:00Z", 20, 17, "9", "GB"),
  row("401872991", "2026-10-19T18:00:00Z", 45, 21, "22", "ARI"),
  row("401872978", "2026-10-12T18:00:00Z", 26, 32, "29", "CAR"),
  row("401872954", "2026-10-05T18:00:00Z", 31, 24, "20", "NYJ"),
  row("401872932", "2026-09-28T18:00:00Z", 31, 41, "2", "BUF"),
  row("401872923", "2026-09-21T18:00:00Z", 31, 30, "18", "NO"),
];

const MIN = [
  row("401873109", "2026-12-17T18:00:00Z", 10, 9, "17", "NE"),
  row("401873106", "2026-12-16T18:00:00Z", 30, 17, "29", "CAR"),
  row("401873084", "2026-12-14T18:00:00Z", 28, 14, "1", "ATL"),
  row("401873077", "2026-12-12T18:00:00Z", 10, 35, "25", "SF"),
  row("401873060", "2026-12-10T18:00:00Z", 30, 10, "9", "GB"),
  row("401873051", "2026-11-21T18:00:00Z", 6, 23, "2", "BUF"),
  row("401873030", "2026-11-02T18:00:00Z", 15, 19, "8", "DET"),
  row("401873014", "2026-10-25T18:00:00Z", 16, 10, "11", "IND"),
  row("401872987", "2026-10-18T18:00:00Z", 23, 13, "18", "NO"),
  row("401872974", "2026-10-11T18:00:00Z", 15, 10, "15", "MIA"),
  row("401872959", "2026-10-04T18:00:00Z", 23, 16, "27", "TB"),
  row("401872937", "2026-09-27T18:00:00Z", 9, 3, "3", "CHI"),
  row("401872927", "2026-09-20T18:00:00Z", 39, 22, "9", "GB"),
];

const CLE = [
  row("401873110", "2026-12-17T18:00:00Z", 27, 13, "1", "ATL"),
  row("401873097", "2026-12-15T18:00:00Z", 27, 10, "4", "CIN"),
  row("401873086", "2026-12-14T18:00:00Z", 13, 16, "13", "LV"),
  row("401873056", "2026-12-11T18:00:00Z", 27, 24, "34", "HOU"),
  row("401873039", "2026-12-09T18:00:00Z", 22, 23, "18", "NO"),
  row("401873027", "2026-11-01T18:00:00Z", 6, 27, "23", "PIT"),
  row("401873013", "2026-10-25T18:00:00Z", 27, 24, "10", "TEN"),
  row("401872997", "2026-10-18T18:00:00Z", 13, 10, "33", "BAL"),
  row("401872983", "2026-10-11T18:00:00Z", 12, 17, "20", "NYJ"),
  row("401872964", "2026-10-04T18:00:00Z", 27, 24, "23", "PIT"),
  row("401872949", "2026-09-27T18:00:00Z", 21, 18, "29", "CAR"),
  row("401872935", "2026-09-20T18:00:00Z", 23, 19, "27", "TB"),
  row("401872922", "2026-09-13T18:00:00Z", 10, 34, "30", "JAX"),
];

const NYG = [
  row("401873121", "2026-12-18T18:00:00Z", 10, 38, "26", "SEA"),
  row("401873095", "2026-12-16T18:00:00Z", 23, 33, "25", "SF"),
  row("401873088", "2026-12-13T18:00:00Z", 34, 30, "11", "IND"),
  row("401873069", "2026-12-12T18:00:00Z", 23, 18, "30", "JAX"),
  row("401873052", "2026-12-10T18:00:00Z", 21, 24, "28", "WSH"),
  row("401873044", "2026-11-01T18:00:00Z", 19, 11, "21", "PHI"),
  row("401873016", "2026-10-25T18:00:00Z", 27, 21, "34", "HOU"),
  row("401873000", "2026-10-18T18:00:00Z", 27, 34, "18", "NO"),
  row("401872988", "2026-10-11T18:00:00Z", 27, 27, "28", "WSH"),
  row("401872966", "2026-10-04T18:00:00Z", 36, 24, "22", "ARI"),
  row("401872956", "2026-09-27T18:00:00Z", 12, 7, "10", "TEN"),
  row("401872947", "2026-09-20T18:00:00Z", 6, 28, "14", "LAR"),
  row("401872930", "2026-09-13T18:00:00Z", 28, 20, "6", "DAL"),
];

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const pct = (p) => {
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    const weight = idx - lo;
    return sorted[lo] * (1 - weight) + sorted[hi] * weight;
  };
  const round = (value) => Math.round(value * 10) / 10;
  return { mean: round(mean), median: round(median), p10: round(pct(0.1)), p90: round(pct(0.9)) };
}

test("buildTotalHistory is order independent and matches Week 15 windows", () => {
  const asOf = "2026-12-21T01:20:00Z";
  const awayFirst = buildTotalHistory("8", DET, "16", MIN, asOf);
  const homeFirst = buildTotalHistory("16", MIN, "8", DET, asOf);
  const shuffled = buildTotalHistory("8", [...DET].reverse(), "16", [...MIN].slice(3).concat(MIN.slice(0, 3)), asOf);
  const ids = (history) => history.recent.map((game) => game.eventId);
  assert.deepEqual(ids(awayFirst), ids(homeFirst));
  assert.deepEqual(ids(awayFirst), ids(shuffled));
  assert.deepEqual(ids(awayFirst), [
    "401873117",
    "401873109",
    "401873106",
    "401873098",
    "401873084",
    "401873081",
    "401873077",
    "401873072",
    "401873060",
    "401873053",
  ]);
  assert.deepEqual(stats(awayFirst.recent.map((game) => game.total)), { mean: 45.1, median: 45, p10: 30.7, p90: 56.9 });
  assert.equal(awayFirst.season.filter((game) => game.eventId === "401873030").length, 1);

  const cle = buildTotalHistory("5", CLE, "19", NYG, "2026-12-20T18:00:00Z");
  assert.deepEqual(stats(cle.recent.map((game) => game.total)), { mean: 45.6, median: 45, p10: 36.2, p90: 56.8 });
});

test("buildTotalHistory dedupes reversed scores, keeps zero, drops bad rows, and needs five games", () => {
  const asOf = "2026-12-20T18:00:00Z";
  const away = [
    row("h2h", "2026-12-01T18:00:00Z", 17, 14, "19", "NYG"),
    row("", "2026-11-20T18:00:00Z", 0, 0, "19", "NYG"),
    row("future", "2026-12-21T18:00:00Z", 40, 40, "1", "ATL"),
    { ...row("bad", "not-a-date", 10, 10, "1", "ATL") },
    { ...row("nan", "2026-12-02T18:00:00Z", Number.NaN, 10, "1", "ATL") },
    { ...row("open", "2026-12-03T18:00:00Z", 21, 17, "1", "ATL"), completed: false },
  ];
  const home = [row("h2h", "2026-12-01T18:00:00Z", 14, 17, "5", "CLE")];
  const history = buildTotalHistory("5", away, "19", home, asOf);
  assert.equal(history.season.length, 2);
  assert.equal(history.season.find((game) => game.eventId === "h2h")?.total, 31);
  assert.equal(history.season.some((game) => game.total === 0), true);
  assert.equal(projectDistribution(history.recent.map((game) => game.total)), null);

  const tied = buildTotalHistory(
    "5",
    [row("b", "2026-12-01T18:00:00Z", 10, 7, "1", "ATL"), row("a", "2026-12-01T18:00:00Z", 20, 17, "2", "BUF")],
    "19",
    [],
    asOf,
  );
  assert.deepEqual(tied.season.map((game) => game.eventId), ["a", "b"]);
});

test("distribution memo stays isolated across histories", () => {
  clearDistributionMemo();
  const first = projectDistribution([40, 41, 42, 43, 44, 45, 46, 47, 48, 49], "same");
  const second = projectDistribution([10, 11, 12, 13, 14, 15, 16, 17, 18, 19], "same");
  assert.equal(first?.mean, 44.5);
  assert.equal(second?.mean, 14.5);
  const again = projectDistribution([40, 41, 42, 43, 44, 45, 46, 47, 48, 49], "same");
  assert.equal(again?.mean, 44.5);
});

test("scoreboard tenths stay additive", () => {
  assert.deepEqual(reconcileScoreboard(38.7, -0.2), { away: 19.3, home: 19.4, clamped: false });
  const odd = reconcileScoreboard(41.3, 1.1);
  assert.equal(Math.round((odd.away + odd.home) * 10), Math.round(41.3 * 10));
  assert.deepEqual(reconcileScoreboard(0, 0), { away: 0, home: 0, clamped: false });
  assert.deepEqual(reconcileScoreboard(null, 1), { away: null, home: null, clamped: false });
  assert.deepEqual(reconcileScoreboard(38.7, null), { away: null, home: null, clamped: false });
  const clamped = reconcileScoreboard(20, 30);
  assert.equal(clamped.clamped, true);
  assert.equal(clamped.away + clamped.home, 20);
});

function propRow(over, under, extra = {}) {
  return {
    id: "evt-1",
    league: "nfl",
    playerName: "Test Player",
    market: "Receiving Yards",
    marketKey: "receiving-yards",
    over,
    under,
    provenance: { kind: "LIVE", source: "ScoresAndOdds", fetchedAt: "2026-12-20T12:00:00Z" },
    ...extra,
  };
}

test("quote pairing uses the same book and threshold", () => {
  const fair = noVigPair(-113, -111).fairA;
  assert.equal(Math.round(fair * 1e6) / 1e4, 50.2106);
  const paired = evaluateQuotedSide(88.8, -113, -111, 0.08);
  assert.equal(paired.reference, "paired");
  assert.equal(Math.round(paired.fairP * 1e6) / 1e4, 50.2106);
  assert.equal(paired.probability, 58.2);

  const row = propRow(
    { line: 29.5, odds: -113, book: "DraftKings" },
    { line: 29.5, odds: -111, book: "DraftKings" },
    {
      bookLines: {
        draftkings: { over: { line: 29.5, odds: -113, book: "DraftKings" }, under: { line: 29.5, odds: -111, book: "DraftKings" } },
        betmgm: { over: { line: 31.5, odds: -105, book: "BetMGM" }, under: { line: 31.5, odds: -115, book: "BetMGM" } },
      },
    },
  );
  assert.equal(pairedOtherOdds(row, "over"), -111);
  const withAlt = propRow(
    { line: 29.5, odds: -113, book: "DraftKings" },
    { line: 31.5, odds: -115, book: "BetMGM" },
    { bookLines: row.bookLines },
  );
  assert.equal(pairedOtherOdds(withAlt, "over"), -111);

  const single = propRow({ line: 29.5, odds: -113, book: "DraftKings" }, { line: null, odds: null, book: null });
  assert.equal(pairedOtherOdds(single, "over"), null);
  const estimate = evaluateQuotedSide(88.8, -113, null, 0.08);
  assert.equal(estimate.reference, "single_price_estimate");
  assert.equal(estimate.vigAssumption, 0.04);
  assert.equal(estimate.probability, 59);

  assert.equal(evaluateQuotedSide(88.8, null, -111, 0.08).reference, "none");
  assert.equal(evaluateQuotedSide(88.8, 0, -111, 0.08).reference, "none");

  const quotes = quotesFromRow(row);
  const offer = quotes.find((quote) => quote.side === "over" && quote.sportsbook === "DraftKings" && quote.threshold === 29.5);
  assert.equal(oppositeQuote(quotes, offer)?.odds, -111);
});

test("pushes, zeroes, negatives, aliases, and unequal lines", () => {
  const pushes = windowHits([10, 20, 30], 20, "over", 10);
  assert.equal(pushes.hits, 1);
  assert.equal(pushes.total, 2);
  assert.equal(pushes.pushes, 1);
  assert.equal(pushes.pct, 50);

  const games = [
    { eventId: "1", date: "2026-12-01", opponent: "Jaguars", opponentAbbr: "JAC", atVs: "vs", home: true, stats: { rushingYards: 0 } },
    { eventId: "1", date: "2026-12-01", opponent: "Jaguars", opponentAbbr: "JAX", atVs: "vs", home: true, stats: { rushingYards: 0 } },
    { eventId: "2", date: "2026-11-24", opponent: "Commanders", opponentAbbr: "WAS", atVs: "@", home: false, stats: { rushingYards: -3 } },
    { eventId: "3", date: "2026-11-17", opponent: "Bills", opponentAbbr: "BUF", atVs: "vs", home: true, stats: {} },
  ];
  assert.deepEqual(valuesFor(games, "rushingYards"), [0, -3]);
  const rates = computeHitRates(games, "rushingYards", 0.5, "over", "JAX");
  assert.equal(rates.h2h.available, 1);
  assert.equal(normalizeTeamAbbr("JAC"), "JAX");
  assert.equal(normalizeTeamAbbr("WAS"), "WSH");

  const unequal = propRow(
    { line: 29.5, odds: -113, book: "DraftKings" },
    { line: 31.5, odds: -115, book: "DraftKings" },
  );
  assert.equal(pairedOtherOdds(unequal, "over"), null);
});
