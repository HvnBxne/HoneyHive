import assert from "node:assert/strict";
import test from "node:test";
import { totalSentence, passingSample } from "../src/lib/nfl-display.ts";
import { computeHitRates } from "../src/lib/hit-rates.ts";
import { evaluateResearchLine } from "../src/lib/prop-evaluation.ts";
import { modelHitProbability, blendedHitProbability } from "../src/lib/model/distribution.ts";
import { compareProjections } from "../src/lib/breakdown-adjust.ts";
import { reconcileScoreboard } from "../src/lib/scoreboard.ts";

function logsFrom(values, stat, extras = {}) {
  return values.map((value, index) => ({
    eventId: extras.eventPrefix ? `${extras.eventPrefix}${index + 1}` : `g${index + 1}`,
    date: `2026-12-${String(18 - (index % 18)).padStart(2, "0")}`,
    opponent: extras.opponent ?? "Lions",
    opponentAbbr: extras.h2hIndex === index ? extras.opponentAbbr ?? "DET" : extras.otherAbbr ?? "GB",
    atVs: "vs",
    home: true,
    stats: { [stat]: value, receivingTargets: 8, rushingAttempts: 14, passingAttempts: 32 },
    role: "start",
  }));
}

function stubGame() {
  return {
    id: "401873200",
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

function researchContext(games, stat, marketKey, opponentAbbr = "DET") {
  return {
    league: "nfl",
    games,
    stat,
    marketKey,
    playerName: "Research Player",
    game: stubGame(),
    injuries: [],
    opponentAllowed: null,
    leagueAvgAllowed: 220,
    opponentAbbr,
    memoKey: `prop:nfl:research:${stat}`,
    snapshotId: "snap-week15",
    modelVersion: "prop-eval-v1",
  };
}

test("coaching totals and totalSentence edge cases", () => {
  assert.equal(totalSentence(47.5, 40.2), "The market total is 47.5, and the coaching-adjusted total is 40.2.");
  assert.equal(totalSentence(41, 37.5), "The market total is 41, and the coaching-adjusted total is 37.5.");
  assert.equal(totalSentence(48.5, 52.8), "The market total is 48.5, and the coaching-adjusted total is 52.8.");
  assert.equal(totalSentence(42.5, 39.4), "The market total is 42.5, and the coaching-adjusted total is 39.4.");
  assert.equal(totalSentence(null, 40.2), "The coaching-adjusted total is 40.2.");
  assert.equal(totalSentence(44, null), "");
  assert.equal(totalSentence(44, Number.NaN), "");
  assert.equal(totalSentence(44, 0), "The market total is 44, and the coaching-adjusted total is 0.0.");
  assert.equal(totalSentence(Number.NaN, 37.5), "The coaching-adjusted total is 37.5.");
});

test("passingSample starter gates", () => {
  const thin = [
    { role: "start", stats: { passingYards: 240, passingAttempts: 32 } },
    { role: "start", stats: { passingYards: 210, passingAttempts: 28 } },
    { role: "relief", stats: { passingYards: 40, passingAttempts: 6 } },
  ];
  assert.equal(passingSample(thin, "passingYards", true).reason, "insufficient_starts");
  assert.equal(passingSample(thin, "passingYards", true).starts.length, 2);

  const five = [
    { role: "start", stats: { passingYards: 0, passingAttempts: 22 } },
    { role: "start", stats: { passingYards: 250, passingAttempts: 34 } },
    { role: "start", stats: { passingYards: 230, passingAttempts: 31 } },
    { role: "start", stats: { passingYards: 275, passingAttempts: 36 } },
    { role: "start", stats: { passingYards: 198, passingAttempts: 29 } },
    { role: "relief", stats: { passingYards: 12, passingAttempts: 3 } },
  ];
  const valid = passingSample(five, "passingYards", true);
  assert.equal(valid.reason, null);
  assert.equal(valid.starts.length, 5);
  assert.equal(valid.starts[0].stats.passingYards, 0);

  assert.equal(passingSample(five, "passingYards", false).reason, "role_unconfirmed");
});

test("alternate-line computeHitRates cases", () => {
  const jefferson = logsFrom([80, 70, 60, 50, 100, 40, 45, 55, 65, 75, 85, 120], "receivingYards", { h2hIndex: 0, opponentAbbr: "DET" });
  const jeffersonAlt = computeHitRates(jefferson, "receivingYards", 69.5, "over", "DET");
  const jeffersonPosted = computeHitRates(jefferson, "receivingYards", 88.5, "over", "DET");
  assert.ok(jeffersonAlt.season.hits > jeffersonPosted.season.hits);
  assert.equal(jeffersonPosted.h2h.hits, 0);
  assert.equal(computeHitRates(jefferson, "receivingYards", 88.5, "under", "DET").h2h.hits, 1);

  const hubbard = logsFrom([62, 48, 71, 55, 90, 40, 33, 58, 66], "rushingYards", { opponentAbbr: "ATL", h2hIndex: 1 });
  assert.equal(computeHitRates(hubbard, "rushingYards", 54.5, "over").season.hits, 6);
  assert.equal(computeHitRates(hubbard, "rushingYards", 64.5, "over").season.hits, 3);

  const allgeier = logsFrom([44, 51, 38, 70, 29, 61, 47], "rushingYards");
  assert.equal(computeHitRates(allgeier, "rushingYards", 45.5, "under").season.hits, 3);
  assert.equal(computeHitRates(allgeier, "rushingYards", 39.5, "under").season.hits, 2);

  const mcbride = logsFrom([6, 4, 8, 5, 7, 3, 9, 2], "receptions");
  assert.equal(computeHitRates(mcbride, "receptions", 4.5, "over").season.hits, 5);
  assert.equal(computeHitRates(mcbride, "receptions", 6.5, "over").season.hits, 3);

  const tremble = logsFrom([3, 5, 2, 4, 6, 1, 4], "receptions");
  assert.equal(computeHitRates(tremble, "receptions", 3.5, "over").season.hits, 4);
  assert.equal(computeHitRates(tremble, "receptions", 2.5, "under").season.hits, 2);

  const diggs = logsFrom([88, 54, 102, 41, 76, 63, 95, 70], "receivingYards");
  assert.equal(computeHitRates(diggs, "receivingYards", 64.5, "over").season.hits, 5);
  assert.equal(computeHitRates(diggs, "receivingYards", 74.5, "over").season.hits, 4);
});

test("evaluateResearchLine selection changes stay unpriced", () => {
  const games = logsFrom([80, 70, 60, 50, 100, 40, 45, 55, 65, 75], "receivingYards", { h2hIndex: 0, opponentAbbr: "DET" });
  const context = researchContext(games, "receivingYards", "receiving-yards");
  const overHigh = evaluateResearchLine(context, "over", 88.5);
  const overLow = evaluateResearchLine(context, "over", 69.5);
  const underHigh = evaluateResearchLine(context, "under", 88.5);
  assert.equal(overHigh.model?.mean, overLow.model?.mean);
  assert.equal(overHigh.model?.median, overLow.model?.median);
  assert.ok((overLow.model?.hitProbability ?? 0) > (overHigh.model?.hitProbability ?? 0));
  assert.equal(underHigh.hitRates.h2h.hits, 1);
  assert.equal(underHigh.hitRates.h2h.total, 1);
  assert.equal(overHigh.hitRates.h2h.hits, 0);
  assert.equal(overHigh.hitRates.h2h.total, 1);
  assert.equal(overHigh.marketReference, "none");
  assert.equal(overHigh.model?.fairProbability, null);
  assert.equal(overHigh.model?.eligible, false);
  assert.equal(overLow.fallbackReason, "hypothetical");
  assert.equal(underHigh.pairedOdds, null);

  const thin = evaluateResearchLine(researchContext(games.slice(0, 4), "receivingYards", "receiving-yards"), "over", 69.5);
  assert.equal(thin.model, null);
  assert.equal(thin.fallbackReason, "min_sample");
  assert.throws(() => evaluateResearchLine(context, "over", Number.NaN), (err) => err instanceof RangeError && err.message === "Invalid threshold");
});

test("model and blended hit probabilities stay in percent units", () => {
  const dist = { mean: 80, median: 80, stdev: 12, p10: 64, p90: 96, sample: 10 };
  const over = modelHitProbability(dist, 69.5, "over");
  const under = modelHitProbability(dist, 69.5, "under");
  assert.ok(over > 1 && over <= 95);
  assert.ok(under > 1 && under <= 95);
  assert.equal(Math.round((over + under) * 10) / 10, 100);
  const blended = blendedHitProbability(60, 40);
  assert.equal(blended, 52);
  assert.ok(blended > 1);
});

test("compareProjections distinct snapshots and coaching scoreboards", () => {
  const first = compareProjections({ away: 25.5, home: 16.1 }, { away: 16.3, home: 23.9 });
  assert.equal(first.disagreement, 17);
  assert.equal(first.totalDiff, 1.4);
  assert.equal(first.oppositeWinner, true);

  const second = compareProjections({ away: 25.4, home: 16.2 }, { away: 16.3, home: 23.9 });
  assert.equal(second.disagreement, 16.8);
  assert.equal(second.totalDiff, 1.4);
  assert.equal(second.oppositeWinner, true);

  for (const total of [40.2, 37.5, 52.8, 39.4]) {
    const board = reconcileScoreboard(total, 3.2);
    assert.equal(Math.round((board.away + board.home) * 10) / 10, total);
  }
});
