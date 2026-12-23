import assert from "node:assert/strict";
import test from "node:test";
import { buildTotalHistory } from "../src/lib/model/total-history.ts";
import { clearDistributionMemo, projectDistribution } from "../src/lib/model/distribution.ts";
import { reconcileScoreboard } from "../src/lib/scoreboard.ts";
import { buildQuoteIndex, evaluateQuotedSide, oppositeQuote, pairedOtherOdds, quotesFromRow } from "../src/lib/prop-quotes.ts";
import { computeHitRates, normalizeTeamAbbr, valuesFor, windowHits } from "../src/lib/hit-rates.ts";
import { noVigPair } from "../src/lib/odds.ts";
import { evaluateRowSides, legacySideFields } from "../src/lib/prop-evaluation.ts";
import { filterPropForBook } from "../src/lib/sportsbooks.ts";
import { askCacheKey, parsePlayerPropQuery, resolveTeamToken, routeAskIntent, summarizeLastFive, uniquePlayerMatch, usableStatMuse, HYPOTHETICAL_THRESHOLD } from "../src/lib/ask-prop.ts";
import { mergeAskAnswers } from "../src/lib/search-engine.ts";
import { compareProjections } from "../src/lib/breakdown-adjust.ts";
import { marketMatchesFilter, propHitBadge, sortPropRows } from "../src/lib/prop-board.ts";
import { positionMatchesFilter } from "../src/lib/player-stats.ts";
import { filterAvailablePropRows, injuryBlocksPick, injuryForPlayer } from "../src/lib/model/injuries.ts";
import { scorePropModel } from "../src/lib/model/evaluate.ts";
import { rankInsightPicks } from "../src/lib/insight-ranks.ts";
import { allocateOffensiveSnaps, statyxUsageFactor } from "../src/lib/statyx.ts";
import { boardNeedsAdvance, openSlate } from "../src/lib/upcoming-slate.ts";
import { coachingHomeBump, propShift, splitPropLean } from "../src/lib/breakdown-model.ts";
import { gradeProp } from "../src/lib/grade.ts";
import { projectionSnapshotKey, readProjectionSnapshot, saveProjectionSnapshot, shouldSavePregameSnapshot } from "../src/lib/projection-snapshots.ts";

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
  assert.equal(paired.probability, 55.2);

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
  assert.equal(estimate.probability, 56);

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
  assert.equal(oppositeQuote(quotesFromRow(unequal), quotesFromRow(unequal).find((quote) => quote.side === "over")), null);
  const splitBooks = propRow(
    { line: 29.5, odds: -113, book: "DraftKings" },
    { line: 31.5, odds: -108, book: "FanDuel" },
  );
  assert.equal(pairedOtherOdds(splitBooks, "over"), null);
  assert.equal(pairedOtherOdds(splitBooks, "under"), null);

  const bothPush = windowHits([10, 20, 30], 20, "under", 10);
  assert.equal(bothPush.hits, 1);
  assert.equal(bothPush.total, 2);
  assert.equal(bothPush.pushes, 1);
  const allPush = windowHits([20, 20], 20, "over", 10);
  assert.equal(allPush.total, 0);
  assert.equal(allPush.pct, null);
  assert.equal(normalizeTeamAbbr("WSH"), "WSH");
});

function logsFrom(values, stat, extras = {}) {
  return values.map((value, index) => ({
    eventId: `g${index + 1}`,
    date: `2026-12-${String(18 - index).padStart(2, "0")}`,
    opponent: extras.opponent ?? "Lions",
    opponentAbbr: extras.opponentAbbr ?? "DET",
    atVs: "vs",
    home: true,
    stats: { [stat]: value, receivingTargets: 8, rushingAttempts: 16, passingAttempts: 32 },
  }));
}

function assertWindow(rates, expected) {
  assert.equal(rates.l5.hits, expected[0]);
  assert.equal(rates.l10.hits, expected[1]);
  assert.equal(rates.season.hits, expected[2]);
  assert.equal(rates.season.total, expected[3]);
  assert.equal(rates.season.pct, expected[4]);
  assert.equal(rates.season.pushes, expected[5]);
}

test("Week 15 exact selection history", () => {
  const jefferson = logsFrom([80, 70, 60, 50, 100, 40, 45, 55, 65, 75, 85, 120, 90.5], "receivingYards");
  assertWindow(computeHitRates(jefferson, "receivingYards", 90.5, "under", "DET"), [4, 9, 10, 12, 83.3, 1]);

  const goffUnder = logsFrom([286, 258, 313, 279, 303, 220, 210, 250, 260, 270, 200, 280, 290, 239.5], "passingYards");
  assertWindow(computeHitRates(goffUnder, "passingYards", 239.5, "under", "MIN"), [0, 2, 3, 13, 23.1, 1]);

  const goffOver = logsFrom([286, 258, 313, 279, 303, 240, 250, 245, 200, 180, 260, 235, 170], "passingYards");
  assertWindow(computeHitRates(goffOver, "passingYards", 231.5, "over", "MIN"), [5, 8, 10, 13, 76.9, 0]);

  const brownUnder = logsFrom([40, 50, 45, 70, 30, 48, 52, 41, 80, 44, 90, 42, 100], "rushingYards");
  assertWindow(computeHitRates(brownUnder, "rushingYards", 56.5, "under"), [4, 8, 9, 13, 69.2, 0]);
  assertWindow(computeHitRates(brownUnder, "rushingYards", 56.5, "over"), [1, 2, 4, 13, 30.8, 0]);

  const brownAlt = logsFrom([40, 50, 45, 70, 30, 48, 52, 41, 80, 44, 90, 56, 100], "rushingYards");
  assertWindow(computeHitRates(brownAlt, "rushingYards", 55.5, "over"), [1, 2, 5, 13, 38.5, 0]);
});

function stubGame() {
  return {
    id: "401873138",
    league: "nfl",
    name: "DET @ MIN",
    shortName: "DET @ MIN",
    startUtc: "2026-12-21T01:20:00Z",
    status: "",
    statusState: "pre",
    statusDetail: "",
    completed: false,
    home: { id: "16", abbr: "MIN", name: "Vikings", shortName: "Vikings" },
    away: { id: "8", abbr: "DET", name: "Lions", shortName: "Lions" },
    provenance: { kind: "MODEL", source: "HoneyHive" },
  };
}

test("Under-only rows bind to Under model and hit rates", () => {
  const games = logsFrom([80, 70, 60, 50, 100, 40, 45, 55, 65, 75, 85, 120, 90.5], "receivingYards");
  const row = {
    id: "jeff-under",
    eventId: "401873138",
    league: "nfl",
    playerName: "Justin Jefferson",
    espnPlayerId: "jj",
    matchup: "DET @ MIN",
    market: "Receiving Yards",
    marketKey: "receiving-yards",
    over: { line: null, odds: null, book: null },
    under: { line: 90.5, odds: -110, book: "DraftKings" },
    provenance: { kind: "LIVE", source: "ScoresAndOdds", fetchedAt: "2026-12-20T12:00:00Z" },
  };
  const sides = evaluateRowSides(row, {
    league: "nfl",
    games,
    stat: "receivingYards",
    marketKey: "receiving-yards",
    playerName: "Justin Jefferson",
    game: stubGame(),
    injuries: [],
    opponentAllowed: 220,
    leagueAvgAllowed: 220,
    opponentAbbr: "DET",
  });
  assert.equal(sides.over, null);
  assert.equal(sides.under.hitRates.l5.hits, 4);
  assert.equal(sides.under.hitRates.season.pct, 83.3);
  const legacy = legacySideFields(row, sides);
  assert.equal(legacy.side, "under");
  assert.equal(legacy.hitRates.l5.hits, 4);
  assert.equal(legacy.model?.hitProbability, sides.under.model?.hitProbability);

  const goffGames = logsFrom([286, 258, 313, 279, 303, 220, 210, 250, 260, 270, 200, 280, 290, 239.5], "passingYards");
  const goff = {
    ...row,
    id: "goff-under",
    playerName: "Jared Goff",
    espnPlayerId: "jg",
    market: "Passing Yards",
    marketKey: "passing-yards",
    under: { line: 239.5, odds: -115, book: "DraftKings" },
  };
  const goffSides = evaluateRowSides(goff, {
    league: "nfl",
    games: goffGames,
    stat: "passingYards",
    marketKey: "passing-yards",
    playerName: "Jared Goff",
    game: stubGame(),
    injuries: [],
    opponentAllowed: 220,
    leagueAvgAllowed: 220,
  });
  assert.equal(goffSides.over, null);
  assert.equal(goffSides.under.hitRates.l5.hits, 0);
  assert.equal(legacySideFields(goff, goffSides).hitRates.l10.hits, 2);
});

function rawOffer(id, over, under, extra = {}) {
  return {
    id,
    eventId: extra.eventId ?? "evt-meyers",
    league: "nfl",
    playerName: extra.playerName ?? "Jakobi Meyers",
    espnPlayerId: extra.espnPlayerId ?? "jm",
    matchup: extra.matchup ?? "LV @ NE",
    market: "Receiving Yards",
    marketKey: extra.marketKey ?? "receiving-yards",
    over,
    under,
    provenance: { kind: "LIVE", source: extra.source ?? "ScoresAndOdds", fetchedAt: extra.fetchedAt ?? "2026-12-20T12:00:00Z" },
    ...extra.row,
  };
}

function snapshotModel(rows, book, modelPct, snapshotAt = "2026-12-20T12:00:00Z") {
  const index = buildQuoteIndex(rows, { snapshotAt });
  const visible = (book === "all" ? rows : rows.map((row) => filterPropForBook(row, book)).filter(Boolean));
  const offer = visible.find((row) => row.over.line === 29.5 && row.over.odds === -113);
  const other = offer ? pairedOtherOdds(offer, "over", index) : null;
  return { index, other, anchored: evaluateQuotedSide(modelPct, offer?.over.odds ?? null, other, 0.08) };
}

test("raw-row quote pairing stays independent of sportsbook filters", () => {
  const empty = { line: null, odds: null, book: null };
  const over = rawOffer("sao-over", { line: 29.5, odds: -113, book: "DraftKings" }, empty, { source: "ScoresAndOdds" });
  const under = rawOffer("an-under", empty, { line: 29.5, odds: -111, book: "DraftKings" }, { source: "ActionNetwork" });
  const mgm = rawOffer("mgm-alt", empty, { line: 31.5, odds: -115, book: "BetMGM" }, { source: "ActionNetwork" });
  const rows = [over, under, mgm];
  for (const book of ["all", "draftkings"]) {
    const paired = snapshotModel(rows, book, 88.8);
    assert.equal(paired.other, -111);
    assert.equal(Math.round(paired.anchored.fairP * 1e6) / 1e4, 50.2106);
    assert.equal(paired.anchored.probability, 55.2);
    assert.equal(paired.anchored.reference, "paired");
  }
  const reversed = snapshotModel([mgm, under, over], "all", 88.8);
  assert.equal(reversed.anchored.probability, 55.2);
  const warm = snapshotModel(rows, "draftkings", 88.8);
  assert.equal(warm.anchored.probability, snapshotModel(rows, "draftkings", 88.8).anchored.probability);

  const noUnder = snapshotModel([over, mgm], "all", 88.8);
  const noUnderDk = snapshotModel([over, mgm], "draftkings", 88.8);
  assert.equal(noUnder.other, null);
  assert.equal(noUnder.anchored.reference, "single_price_estimate");
  assert.equal(noUnderDk.other, null);
  assert.equal(noUnderDk.anchored.reference, "single_price_estimate");

  const likely = evaluateQuotedSide(67.6, -113, -113, 0.08);
  assert.equal(likely.probability, 55);
  assert.equal(likely.reference, "paired");

  const otherEvent = rawOffer("other-event", empty, { line: 29.5, odds: -111, book: "DraftKings" }, { eventId: "other" });
  const otherPlayer = rawOffer("other-player", empty, { line: 29.5, odds: -111, book: "DraftKings" }, { espnPlayerId: "zz", playerName: "Other" });
  const otherBook = rawOffer("other-book", empty, { line: 29.5, odds: -111, book: "FanDuel" });
  const otherLine = rawOffer("other-line", empty, { line: 30.5, odds: -111, book: "DraftKings" });
  const stale = rawOffer("stale", empty, { line: 29.5, odds: -111, book: "DraftKings" }, { fetchedAt: "2026-12-18T12:00:00Z" });
  for (const bad of [otherEvent, otherPlayer, stale]) {
    assert.equal(snapshotModel([over, bad], "all", 88.8).other, null);
  }
  assert.equal(snapshotModel([over, otherBook], "all", 88.8).other, -111);
  assert.equal(snapshotModel([over, otherLine], "all", 88.8).other, null);
  assert.equal(snapshotModel([over, otherBook], "all", 88.8).anchored.reference, "paired");
  assert.equal(snapshotModel([over, otherLine], "all", 88.8).anchored.reference, "single_price_estimate");
});

test("Ask HoneyHive parsing, routing, and merge guards", () => {
  const jefferson = parsePlayerPropQuery("Justin Jefferson under 90.5 receiving yards vs Lions");
  assert.equal(jefferson.player, "Justin Jefferson");
  assert.equal(jefferson.side, "under");
  assert.equal(jefferson.threshold, 90.5);
  assert.equal(jefferson.stat, "receivingYards");
  assert.equal(resolveTeamToken(jefferson.opponent), "DET");
  assert.equal(routeAskIntent("Justin Jefferson under 90.5 receiving yards vs Lions").route, "player-prop");

  const brown = parsePlayerPropQuery("Chase Brown under 56.5 rushing yards");
  assert.equal(brown.player, "Chase Brown");
  assert.equal(brown.threshold, 56.5);
  assert.equal(brown.stat, "rushingYards");
  assert.equal(routeAskIntent("Chase Brown under 56.5 rushing yards").route, "player-prop");

  const goff = routeAskIntent("Jared Goff last 5 games");
  assert.equal(goff.route, "player");
  assert.equal(goff.lastFive, true);
  const lastFive = summarizeLastFive([286, 258, 313, 279, 303]);
  assert.equal(lastFive.total, 1439);
  assert.equal(Math.round(lastFive.average * 10) / 10, 287.8);

  assert.equal(routeAskIntent("Lions vs Vikings").route, "matchup");
  assert.equal(routeAskIntent("Lions record").route, "team");
  assert.equal(resolveTeamToken("Lions"), "DET");

  const missingPrice = parsePlayerPropQuery("Justin Jefferson under 90.5 receiving yards");
  assert.equal(missingPrice.threshold, 90.5);
  assert.equal(HYPOTHETICAL_THRESHOLD, "Hypothetical threshold");

  assert.equal(uniquePlayerMatch([], "Nobody").status, "missing");
  assert.equal(uniquePlayerMatch([{ id: "1", name: "Josh Allen" }, { id: "2", name: "Keenan Allen" }], "Allen").status, "ambiguous");

  const honey = {
    league: "nfl",
    question: "Justin Jefferson under 90.5 receiving yards vs Lions",
    source: "honeyhive",
    provenance: { kind: "LIVE", source: "HoneyHive" },
    answer: "Justin Jefferson under 90.5",
    columns: [{ key: "yds", label: "YDS" }],
    rows: [{ id: "1", label: "Justin Jefferson", kind: "player", cells: { yds: "80" } }],
    hits: [],
  };
  const blank = {
    ...honey,
    source: "statmuse",
    answer: "",
    rows: [{ id: "t", label: "Lions", kind: "team", cells: { w: "—", l: "" } }],
  };
  assert.equal(usableStatMuse(blank, honey.question), false);
  assert.equal(mergeAskAnswers(blank, honey).answer, honey.answer);
  assert.equal(mergeAskAnswers(null, honey).answer, honey.answer);

  const keyA = askCacheKey({ league: "nfl", question: honey.question, quoteFingerprint: "dk-90.5-under", snapshotId: "snap-1" });
  const keyB = askCacheKey({ league: "nfl", question: honey.question, quoteFingerprint: "dk-90.5-under", snapshotId: "snap-1" });
  assert.equal(keyA, keyB);
  assert.match(keyA, /90.5/);
});

test("quote snapshot ids stay short on a multi-market slate", () => {
  const snapshotAt = "2026-12-20T12:00:00Z";
  const markets = ["passing-yards", "rushing-yards", "receiving-yards", "receptions", "touchdowns"];
  const rows = [];
  for (let i = 0; i < 1200; i++) {
    const marketKey = markets[i % markets.length];
    rows.push(
      rawOffer(
        `slate-${i}`,
        { line: 20.5 + (i % 40), odds: -110 - (i % 9), book: "DraftKings" },
        { line: 20.5 + (i % 40), odds: -108 - (i % 7), book: "DraftKings" },
        {
          eventId: `evt-${i % 16}`,
          playerName: `Player ${i}`,
          espnPlayerId: `p${i}`,
          matchup: `A${i % 16} @ H${i % 16}`,
          marketKey,
          fetchedAt: snapshotAt,
        },
      ),
    );
  }
  const index = buildQuoteIndex(rows, { snapshotAt });
  const again = buildQuoteIndex(rows, { snapshotAt });
  assert.equal(index.snapshotId, again.snapshotId);
  assert.ok(index.snapshotId.length <= 64, `snapshotId length ${index.snapshotId.length}`);
  assert.match(index.snapshotId, /^[0-9a-f]{16}$/);
  assert.ok(index.quotes.length > 1000);

  const changed = rows.map((row, i) => (i === 0 ? { ...row, over: { ...row.over, odds: -101 } } : row));
  assert.notEqual(buildQuoteIndex(changed, { snapshotAt }).snapshotId, index.snapshotId);

  const sides = rows.slice(0, 40).map((row) => {
    const evaluated = evaluateRowSides(
      row,
      {
        league: "nfl",
        games: [],
        stat: "passingYards",
        marketKey: row.marketKey,
        playerName: row.playerName,
        game: {
          id: row.eventId,
          league: "nfl",
          name: row.matchup,
          shortName: row.matchup,
          startUtc: snapshotAt,
          status: "",
          statusState: "pre",
          statusDetail: "",
          completed: false,
          home: { id: "", abbr: "H", name: "Home", shortName: "Home" },
          away: { id: "", abbr: "A", name: "Away", shortName: "Away" },
          provenance: { kind: "LIVE", source: "test" },
        },
        injuries: [],
        opponentAllowed: 220,
        leagueAvgAllowed: 220,
        snapshotId: index.snapshotId,
        memoKey: `prop:nfl:${row.espnPlayerId}:${row.marketKey}`,
      },
      index,
    );
    assert.ok(!evaluated.over || (evaluated.over.snapshotId ?? "").length <= 64);
    assert.ok(!evaluated.under || (evaluated.under.snapshotId ?? "").length <= 64);
    return evaluated;
  });

  const payload = JSON.stringify({ snapshotId: index.snapshotId, rows: rows.map((row, i) => ({ ...row, sides: sides[i] ?? null })) });
  assert.ok(payload.length < 2_000_000, `payload length ${payload.length}`);
  assert.equal(payload.includes(index.quotes.map((quote) => quote.eventId).join(";")), false);
});

test("Breakdowns vs Insights comparison uses away-home margin", () => {
  const opposite = compareProjections({ away: 25.5, home: 16.1 }, { away: 16.0, home: 23.6 });
  assert.equal(opposite.marginA, 9.4);
  assert.equal(opposite.marginB, -7.6);
  assert.equal(opposite.disagreement, 17);
  assert.equal(opposite.totalDiff, 2);
  assert.equal(opposite.oppositeWinner, true);

  const same = compareProjections({ away: 24, home: 20 }, { away: 22, home: 19 });
  assert.equal(same.oppositeWinner, false);
  assert.equal(same.tie, false);

  const tie = compareProjections({ away: 21, home: 21 }, { away: 20, home: 18 });
  assert.equal(tie.tie, true);

  assert.equal(compareProjections(null, { away: 16, home: 23.6 }), null);
  assert.equal(compareProjections({ away: 25.5, home: null }, { away: 16, home: 23.6 }), null);

  const reversed = compareProjections({ away: 16.1, home: 25.5 }, { away: 23.6, home: 16.0 });
  assert.equal(reversed.marginA, -9.4);
  assert.equal(reversed.marginB, 7.6);
  assert.equal(reversed.oppositeWinner, true);
});

function hitWindow(pct, total, hits = pct == null ? 0 : Math.round((pct / 100) * total)) {
  return { hits, total, pct, pushes: 0, available: total, label: "Last 10" };
}

function hitRates(pct, total) {
  const window = hitWindow(pct, total);
  return { l5: window, l10: window, l20: window, season: window, h2h: window, home: window, away: window };
}

function sortFixture(id, playerName, options = {}) {
  const model =
    options.hit == null
      ? null
      : {
          mean: 0.6,
          median: 1,
          p10: 0,
          p90: 1.2,
          hitProbability: options.hit,
          compositeScore: options.score ?? 50,
          eligible: true,
          eligibility: "test",
          availability: "Active",
          sample: options.sample ?? 10,
        };
  const rates = options.rates === undefined ? hitRates(options.hist ?? options.hit ?? 0, options.total ?? 10) : options.rates;
  const side = {
    line: 0.5,
    odds: options.odds ?? -110,
    book: "DraftKings",
    model,
    hitRates: rates,
  };
  return {
    id,
    league: "nfl",
    playerName,
    market: options.market ?? "Anytime Touchdown",
    marketKey: options.marketKey ?? "touchdowns",
    position: options.position ?? "RB",
    matchup: options.matchup ?? "BUF vs CHI",
    over: { line: 0.5, odds: options.odds ?? -110, book: "DraftKings" },
    under: { line: null, odds: null, book: null },
    model,
    hitRates: rates,
    sides: { over: side, under: null },
    provenance: { kind: "LIVE", source: "test", fetchedAt: "2026-12-20T12:00:00Z" },
  };
}

function metricFor(row, sort) {
  const side = row.sides.over;
  if (sort === "edge" || sort === "composite") return side.model?.compositeScore;
  if (sort === "odds") {
    const odds = row.over.odds;
    return odds > 0 ? 1 + odds / 100 : 1 + 100 / Math.abs(odds);
  }
  if (sort === "l5" || sort === "l10" || sort === "season") return side.hitRates?.[sort]?.pct;
  return side.model?.hitProbability;
}

function assertMonotonic(rows, sort) {
  const values = rows.map((row) => metricFor(row, sort));
  let seenMissing = false;
  let previous = Infinity;
  for (const value of values) {
    const finite = typeof value === "number" && Number.isFinite(value);
    if (!finite) {
      seenMissing = true;
      continue;
    }
    assert.equal(seenMissing, false, `${sort} placed a missing metric ahead of ${value}`);
    assert.ok(value <= previous + 1e-9, `${sort} is not descending: ${previous} then ${value}`);
    previous = value;
  }
}

test("prop sorts keep missing model and null hit rates behind every real percentage", () => {
  const rows = [
    sortFixture("cook", "James Cook", { hit: 74.1, score: 72, sample: 10, hist: 90, odds: -220 }),
    sortFixture("beaux", "Beaux Collins", { hit: null, hist: 0, total: 4, score: 90, odds: -230, position: "WR" }),
    sortFixture("hubbard", "Chuba Hubbard", { hit: 72.9, score: 67, sample: 10, hist: 70, odds: -250 }),
    sortFixture("zero", "Zero Model", { hit: 0, score: 40, sample: 8, hist: 0, odds: 150 }),
    sortFixture("nan", "Nan Model", { hit: Number.NaN, hist: 0, total: 4, odds: 200, position: "WR" }),
    sortFixture("null-rates", "Null Rates", { hit: null, rates: null, odds: 400, position: "WR" }),
    sortFixture("tie-b", "Tie Beta", { hit: 72.9, score: 60, sample: 6, hist: 50, odds: -105 }),
    sortFixture("tie-a", "Tie Alpha", { hit: 72.9, score: 60, sample: 6, hist: 50, odds: -105 }),
    sortFixture("pass", "Passing Only", { hit: 80, market: "Passing Yards", marketKey: "passing-yards", position: "QB", matchup: "KC vs LV" }),
  ];

  const hitModes = ["hit", "highest-hit", "hitRate", "modelHit"];
  for (const sort of hitModes) {
    const ranked = sortPropRows(rows, sort, {});
    assert.deepEqual(
      ranked.map((row) => row.playerName),
      ["Passing Only", "James Cook", "Chuba Hubbard", "Tie Alpha", "Tie Beta", "Zero Model", "Nan Model", "Beaux Collins", "Null Rates"],
    );
    assert.equal(ranked.findIndex((row) => row.playerName === "Beaux Collins") > ranked.findIndex((row) => row.playerName === "Chuba Hubbard"), true);
    assertMonotonic(ranked, "hit");
  }

  for (const sort of ["edge", "composite", "odds", "l5", "l10", "season"]) {
    const ranked = sortPropRows(rows, sort, {});
    assertMonotonic(ranked, sort);
  }

  const defaults = sortPropRows(rows, "default", {});
  assert.deepEqual(
    defaults.map((row) => row.id),
    rows.map((row) => row.id),
  );

  const filtered = rows.filter((row) => {
    if (!marketMatchesFilter(row, "touchdowns")) return false;
    if (!positionMatchesFilter("nfl", row.position, "WR")) return false;
    const needle = "co";
    return row.playerName.toLowerCase().includes(needle) || (row.matchup ?? "").toLowerCase().includes(needle);
  });
  const filteredRanked = sortPropRows(filtered, "hit", {});
  assert.deepEqual(
    filteredRanked.map((row) => row.playerName),
    ["Beaux Collins"],
  );
  assert.equal(propHitBadge(rows[0], "over"), "Model 74.1%");
  assert.equal(propHitBadge(rows[1], "over"), "0% hist");
  assert.equal(propHitBadge(rows[3], "over"), "Model 0%");
  assert.equal(propHitBadge(rows[5], "over"), "Model N/A");

  const games = Array.from({ length: 14 }, (_, index) => ({
    eventId: `g${index}`,
    date: `2026-12-${String(index + 1).padStart(2, "0")}`,
    opponent: "Bears",
    opponentAbbr: index === 0 ? "CHI" : "DET",
    atVs: "vs",
    home: true,
    stats: { anytimeTouchdowns: index < 12 ? 1 : 0 },
  }));
  const rates = computeHitRates(games, "anytimeTouchdowns", 0.5, "over", "CHI");
  assert.equal(rates.l5.label, "Last 5");
  assert.equal(rates.l10.label, "Last 10");
  assert.equal(rates.l20.label, "Last 20 (14)");
  assert.equal(rates.season.label, "Season (14)");
  assert.equal(rates.h2h.label, "H2H (1)");
});

test("Out and Injured Reserve players stay off projected props and model picks", () => {
  const injuries = [
    { name: "Jeremiyah Love", status: "Injured Reserve", teamAbbr: "ARI", playerId: "4870808", position: "RB" },
    { name: "J. Love", status: "Out", teamAbbr: "ARI", position: "RB" },
    { name: "Active Back", status: "Questionable", teamAbbr: "ARI", playerId: "2", position: "RB" },
  ];
  assert.equal(injuryBlocksPick(injuryForPlayer({ name: "Jeremiyah Love", playerId: "4870808", teamAbbr: "ARI" }, injuries)), true);
  assert.equal(injuryBlocksPick(injuryForPlayer({ name: "Jeremiyah Love", teamAbbr: "ARI" }, [{ name: "J. Love", status: "IR", teamAbbr: "ARI" }])), true);
  assert.equal(injuryBlocksPick(injuryForPlayer({ name: "Active Back", playerId: "2", teamAbbr: "ARI" }, injuries)), false);

  const rows = filterAvailablePropRows(
    [
      { playerName: "Jeremiyah Love", espnPlayerId: "4870808", teamHint: "ARI", marketKey: "touchdowns" },
      { playerName: "Active Back", espnPlayerId: "2", teamHint: "ARI", marketKey: "rushing-yards" },
    ],
    injuries,
  );
  assert.deepEqual(rows.map((row) => row.playerName), ["Active Back"]);

  const games = Array.from({ length: 6 }, (_, index) => ({
    eventId: `g${index}`,
    date: `2026-10-${String(index + 1).padStart(2, "0")}`,
    opponent: "Bears",
    opponentAbbr: "CHI",
    atVs: "vs",
    home: true,
    stats: { rushingAttempts: 16, rushingYards: 70 },
  }));
  const game = {
    id: "nyj-ari",
    league: "nfl",
    name: "NYJ @ ARI",
    shortName: "NYJ @ ARI",
    startUtc: "2026-12-20T21:00:00Z",
    status: "Scheduled",
    statusState: "pre",
    statusDetail: "Scheduled",
    completed: false,
    home: { id: "22", abbr: "ARI", name: "Cardinals", shortName: "Cardinals" },
    away: { id: "20", abbr: "NYJ", name: "Jets", shortName: "Jets" },
    provenance: { kind: "LIVE", source: "test" },
  };
  const blocked = scorePropModel({
    league: "nfl",
    games,
    values: games.map((entry) => entry.stats.rushingYards),
    marketKey: "rushing-yards",
    line: 54.5,
    side: "over",
    empiricalPct: 50,
    playerName: "Jeremiyah Love",
    playerId: "4870808",
    teamHint: "ARI",
    game,
    injuries,
    opponentAllowed: 110,
    leagueAvgAllowed: 110,
    memoKey: "love-ir",
    sideOdds: -115,
  });
  const open = scorePropModel({
    league: "nfl",
    games,
    values: games.map((entry) => entry.stats.rushingYards),
    marketKey: "rushing-yards",
    line: 54.5,
    side: "over",
    empiricalPct: 50,
    playerName: "Active Back",
    playerId: "2",
    teamHint: "ARI",
    game,
    injuries,
    opponentAllowed: 110,
    leagueAvgAllowed: 110,
    memoKey: "active-back",
    sideOdds: -115,
  });
  assert.equal(blocked.blocked, true);
  assert.equal(open.blocked, false);

  const ranked = rankInsightPicks([
    {
      id: "love-ir",
      league: "nfl",
      eventId: "nyj-ari",
      matchup: "NYJ @ ARI",
      kind: "prop",
      basis: "player-log",
      selection: "Jeremiyah Love Anytime TD",
      label: "Jeremiyah Love Anytime TD",
      line: 0.5,
      odds: 135,
      side: "over",
      homeAbbr: "ARI",
      awayAbbr: "NYJ",
      hitRate: { hits: 3, total: 6, pct: 50, window: "Season" },
      compositeScore: 70,
      projection: { mean: 0.5, median: 0.5, p10: 0, p90: 1, hitProbability: 40.5, sample: 6 },
      availability: "Jeremiyah Love is listed Injured Reserve, so this pick is withheld.",
      why: "",
      provenance: [],
    },
    {
      id: "active-rb",
      league: "nfl",
      eventId: "nyj-ari",
      matchup: "NYJ @ ARI",
      kind: "prop",
      basis: "player-log",
      selection: "Active Back Over 54.5 rushing yards",
      label: "Active Back Over 54.5 rushing yards",
      line: 54.5,
      odds: -115,
      side: "over",
      homeAbbr: "ARI",
      awayAbbr: "NYJ",
      hitRate: { hits: 4, total: 6, pct: 67, window: "Last 10" },
      compositeScore: 60,
      projection: { mean: 62, median: 60, p10: 40, p90: 90, hitProbability: 58, sample: 6 },
      availability: "Availability looks clear on the ESPN injury report.",
      why: "",
      provenance: [],
    },
  ]);
  assert.deepEqual(ranked.spotlight.map((pick) => pick.id), ["active-rb"]);
  assert.equal(ranked.valuePlays.some((pick) => pick.id === "love-ir"), false);
});

test("Out and IR snaps redistribute by season and depth-chart share", () => {
  const slate = {
    usage: [
      { playerName: "Jeremiyah Love", teamAbbr: "ARI", position: "RB", snapPct: 0.62, targets: 18, routePct: 0.4, passingEpa: null, yardsPerRoute: null },
      { playerName: "Tyler Allgeier", teamAbbr: "ARI", position: "RB", snapPct: 0.34, targets: 12, routePct: 0.3, passingEpa: null, yardsPerRoute: null },
      { playerName: "Bam Knight", teamAbbr: "ARI", position: "RB", snapPct: 0.16, targets: 4, routePct: 0.15, passingEpa: null, yardsPerRoute: null },
    ],
    depth: [
      { playerName: "Jeremiyah Love", teamAbbr: "ARI", position: "RB", depth: 1 },
      { playerName: "Tyler Allgeier", teamAbbr: "ARI", position: "RB", depth: 2 },
      { playerName: "Bam Knight", teamAbbr: "ARI", position: "RB", depth: 3 },
    ],
    starters: new Set(["jeremiyah love"]),
  };
  const injuries = [{ name: "Jeremiyah Love", status: "Injured Reserve", teamAbbr: "ARI", playerId: "4870808" }];
  const snaps = allocateOffensiveSnaps(slate, "ARI", injuries, "rushing-yards");
  const love = snaps.find((row) => row.playerName === "Jeremiyah Love");
  const allgeier = snaps.find((row) => row.playerName === "Tyler Allgeier");
  const knight = snaps.find((row) => row.playerName === "Bam Knight");
  assert.equal(love?.allocatedSnapPct, 0);
  assert.ok(allgeier && knight);
  const allgeierGain = allgeier.allocatedSnapPct - allgeier.snapPct;
  const knightGain = knight.allocatedSnapPct - knight.snapPct;
  assert.ok(allgeierGain > knightGain);
  assert.ok(Math.abs(allgeierGain - knightGain) > 0.05);
  assert.ok(knight.allocatedSnapPct < allgeier.allocatedSnapPct);
  assert.ok(allgeier.allocatedSnapPct <= 0.78);
  assert.ok(knight.allocatedSnapPct <= 0.78);
  const healthyTotal = allgeier.allocatedSnapPct + knight.allocatedSnapPct;
  assert.ok(healthyTotal <= 0.62 + 0.34 + 0.16 + 1e-9);
  const allgeierFactor = statyxUsageFactor(slate, "Tyler Allgeier", "rushing-yards", injuries, "ARI");
  const knightFactor = statyxUsageFactor(slate, "Bam Knight", "rushing-yards", injuries, "ARI");
  assert.ok(allgeierFactor != null && knightFactor != null && allgeierFactor > knightFactor);
});

test("upcoming slate advances when the current board is finished", () => {
  const finished = [
    { id: "1", statusState: "post", completed: true, startUtc: "2026-12-21T18:00:00Z" },
    { id: "2", statusState: "post", completed: true, startUtc: "2026-12-22T01:15:00Z" },
  ];
  const upcoming = [
    { id: "3", statusState: "pre", completed: false, startUtc: "2026-12-25T18:00:00Z" },
    { id: "4", statusState: "in", completed: false, startUtc: "2026-12-24T01:15:00Z" },
  ];
  assert.equal(boardNeedsAdvance(finished), true);
  assert.equal(boardNeedsAdvance(upcoming), false);
  assert.deepEqual(openSlate([...finished, ...upcoming]).map((game) => game.id), ["4", "3"]);
});

test("prop shifts drop the over bump and stay close to the posted line", () => {
  const shift = propShift(
    { marketKey: "points" },
    { games: 10, passRate: 0.62, pace: 110, fourthDowns: null, takeaways: null, giveaways: null, pointsFor: 118, pointsAgainst: 112, threeRate: null, era: null, sacksTaken: null },
    { games: 10, passRate: 0.5, pace: 98, fourthDowns: null, takeaways: null, giveaways: null, pointsFor: 110, pointsAgainst: 120, threeRate: null, era: null, sacksTaken: null },
    { pace: 100, passRate: 0.56, pointsAgainst: 112 },
  );
  assert.ok(Math.abs(shift) <= 0.06);
  assert.ok(shift < 0.05);
});

test("split-line unders use the under line and stay market-anchored", () => {
  const lean = splitPropLean(52.8, 54.5, 52.5);
  assert.equal(lean.side, null);
  const under = splitPropLean(51.9, 54.5, 52.5);
  assert.deepEqual(under, { side: "under", line: 52.5 });
  assert.equal(gradeProp(52, 52.5, "under"), "win");
  assert.equal(gradeProp(52, 54.5, "under"), "win");
  assert.equal(gradeProp(53, 52.5, "under"), "loss");

  const games = Array.from({ length: 6 }, (_, index) => ({
    eventId: `g${index}`,
    date: `2026-12-${String(index + 1).padStart(2, "0")}`,
    opponent: "Bears",
    opponentAbbr: "CHI",
    atVs: "vs",
    home: true,
    stats: { rushingYards: index < 3 ? 53.5 : 48 },
  }));
  const row = propRow(
    { line: 54.5, odds: -110, book: "DraftKings" },
    { line: 52.5, odds: -115, book: "DraftKings" },
    { marketKey: "rushing-yards", market: "rushing yards" },
  );
  const sides = evaluateRowSides(row, {
    league: "nfl",
    games,
    stat: "rushingYards",
    marketKey: "rushing-yards",
    playerName: "Split Back",
    game: {
      id: "split",
      league: "nfl",
      name: "NYJ @ ARI",
      shortName: "NYJ @ ARI",
      startUtc: "2026-12-27T18:00:00Z",
      status: "Scheduled",
      statusState: "pre",
      statusDetail: "Scheduled",
      completed: false,
      home: { id: "22", abbr: "ARI", name: "Cardinals", shortName: "Cardinals" },
      away: { id: "20", abbr: "NYJ", name: "Jets", shortName: "Jets" },
      provenance: { kind: "LIVE", source: "test" },
    },
    injuries: [],
    opponentAllowed: 110,
    leagueAvgAllowed: 110,
    memoKey: "split-line",
  });
  assert.equal(sides.under?.hitRates.season.hits, 3);
  assert.equal(sides.over?.hitRates.season.hits, 0);
  assert.equal(sides.under?.pairedOdds, null);
  assert.equal(sides.under?.marketReference, "single_price_estimate");
});

test("neutral sites drop the home-field bump", () => {
  assert.equal(coachingHomeBump({ league: "ncaaf", neutral: true }, false), 0);
  assert.ok(coachingHomeBump({ league: "ncaaf", neutral: false }, false) > 0);
  assert.equal(coachingHomeBump({ league: "nfl", neutral: true }, true), 0);
});

test("pregame snapshots stay private and keyed by league date and game", async () => {
  assert.equal(projectionSnapshotKey("nfl", "2026-12-25", "401"), "hh:proj:nfl:2026-12-25:401");
  assert.equal(shouldSavePregameSnapshot("pre", false, "2026-12-25T18:00:00Z", Date.parse("2026-12-22T14:00:00Z")), true);
  assert.equal(shouldSavePregameSnapshot("in", false, "2026-12-25T18:00:00Z", Date.parse("2026-12-25T18:10:00Z")), false);
  await saveProjectionSnapshot({
    league: "nfl",
    date: "2026-12-25",
    gameId: "401",
    startUtc: "2026-12-25T18:00:00Z",
    savedAt: "2026-12-22T14:00:00Z",
    projection: { awayScore: 23.5, homeScore: 20.5, total: 44, spreadHome: -3 },
    props: [{ playerName: "Active Back", marketKey: "rushing-yards", line: 54.5, projection: 56.1, hitChance: 52.4, lean: "over" }],
  });
  const saved = await readProjectionSnapshot("nfl", "2026-12-25", "401");
  assert.equal(saved?.projection.total, 44);
  assert.equal(saved?.props[0]?.playerName, "Active Back");
  assert.equal(saved?.schemaVersion, 2);
});

test("NBA Out and Doubtful players stay off props across leagues", () => {
  const injuries = [
    { name: "Jalen Johnson", status: "Out", teamAbbr: "ATL", position: "F" },
    { name: "Questionable Guard", status: "Day-To-Day", teamAbbr: "ATL", position: "G" },
    { name: "Doubtful Wing", status: "Doubtful", teamAbbr: "BOS", position: "G" },
    { name: "Inactive Center", status: "Inactive", teamAbbr: "NY", position: "C" },
  ];
  const rows = filterAvailablePropRows(
    [
      { playerName: "Jalen Johnson", teamHint: "ATL", marketKey: "points" },
      { playerName: "Questionable Guard", teamHint: "ATL", marketKey: "points" },
      { playerName: "Doubtful Wing", teamHint: "BOS", marketKey: "points" },
      { playerName: "Inactive Center", teamHint: "NY", marketKey: "rebounds" },
    ],
    injuries,
  );
  assert.deepEqual(rows.map((row) => row.playerName), ["Questionable Guard"]);
});
