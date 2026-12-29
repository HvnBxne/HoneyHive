import assert from "node:assert/strict";
import test from "node:test";
import { marketAnchor } from "../src/lib/model/sharp.ts";
import { blendedHitProbability } from "../src/lib/model/distribution.ts";
import { scorePropModel } from "../src/lib/model/evaluate.ts";
import { applySymmetricHomeBump, capDefenseShifts, coachingHomeBump, totalDriftCap } from "../src/lib/breakdown-model.ts";
import { propUsageBump } from "../src/lib/model/sharp.ts";
import { statyxUsageFactor } from "../src/lib/statyx.ts";
import { standingRecordFromStats, nbaAbsencePoints } from "../src/lib/breakdowns.ts";
import { filterAvailablePropRows, injuryForPlayer } from "../src/lib/model/injuries.ts";
import { snapshotNeedsRealProjection } from "../src/lib/audit-capture.ts";
import { getModelRatingsSlate } from "../src/lib/data-engine.ts";
import { writeInhouseRatings } from "../src/lib/inhouse-ratings.ts";
import { readFileSync } from "node:fs";
import { uniquePropRows } from "../src/lib/props.ts";
import { pairedOtherOdds } from "../src/lib/prop-quotes.ts";
import { pickInsightSignal } from "../src/lib/insights.ts";
import { noVigPair } from "../src/lib/odds.ts";

test("market anchor shrinks toward the no-vig fair price instead of slamming the old hard cap", () => {
  const fair = noVigPair(-113, -111).fairA;
  const anchored = marketAnchor(88.8, -113, -111, 0.08);
  const expected = Math.round((fair + Math.min(0.05, Math.max(-0.05, (0.888 - fair) * 0.35))) * 1000) / 10;
  assert.equal(anchored.probability, expected);
  assert.ok(Math.abs(anchored.probability - fair * 100) <= 5.05);
  assert.ok(anchored.probability < 58.2);
  const single = marketAnchor(88.8, -113, null, 0.08);
  assert.equal(single.reference, "single_price_estimate");
  assert.ok(Math.abs(single.probability - (single.fairP ?? 0) * 100) <= 5.05);
});

test("blended hit probability leans on the distribution more than the L10 streak", () => {
  assert.equal(blendedHitProbability(60, 40), 47);
  assert.equal(blendedHitProbability(null, 55.5), 55.5);
});

test("prop model skips the generic teammate bump when a usage factor is already applied", () => {
  const games = Array.from({ length: 8 }, (_, index) => ({
    eventId: `g${index}`,
    date: `2026-12-${String(index + 1).padStart(2, "0")}`,
    opponent: "Bears",
    opponentAbbr: "CHI",
    atVs: "vs",
    home: true,
    stats: { points: 22, rebounds: 6, assists: 4 },
  }));
  const game = {
    id: "nba-1",
    league: "nba",
    name: "BOS @ NY",
    shortName: "BOS @ NY",
    startUtc: "2026-12-23T00:00:00Z",
    status: "Scheduled",
    statusState: "pre",
    statusDetail: "Scheduled",
    completed: false,
    home: { id: "18", abbr: "NY", name: "Knicks", shortName: "Knicks" },
    away: { id: "2", abbr: "BOS", name: "Celtics", shortName: "Celtics" },
    provenance: { kind: "LIVE", source: "test" },
  };
  const injuries = [
    { name: "Star Guard", status: "Out", teamAbbr: "NY" },
    { name: "Wing", status: "Active", teamAbbr: "NY" },
  ];
  const withUsage = scorePropModel({
    league: "nba",
    games,
    values: games.map((entry) => entry.stats.points),
    marketKey: "points",
    line: 21.5,
    side: "over",
    empiricalPct: 50,
    playerName: "Wing",
    game,
    injuries,
    opponentAllowed: 24,
    leagueAvgAllowed: 22,
    memoKey: "usage-skip",
    teamHint: "NY",
    usageFactor: 1.06,
    sideOdds: -110,
    otherOdds: -110,
  });
  const withoutUsage = scorePropModel({
    league: "nba",
    games,
    values: games.map((entry) => entry.stats.points),
    marketKey: "points",
    line: 21.5,
    side: "over",
    empiricalPct: 50,
    playerName: "Wing",
    game,
    injuries,
    opponentAllowed: 24,
    leagueAvgAllowed: 22,
    memoKey: "usage-bump",
    teamHint: "NY",
    sideOdds: -110,
    otherOdds: -110,
  });
  assert.ok(withUsage.projection && withoutUsage.projection);
  assert.ok(withUsage.projection.mean !== withoutUsage.projection.mean);
});

test("symmetric home-field bump moves the spread without changing the total", () => {
  const bump = coachingHomeBump({ league: "nfl", neutral: false }, true);
  const moved = applySymmetricHomeBump(23, 21, bump);
  assert.equal(Math.round((moved.away + moved.home) * 10) / 10, 44);
  assert.ok(moved.home > 21);
  assert.ok(moved.away < 23);
  assert.equal(coachingHomeBump({ league: "nfl", neutral: true }, true), 0);
  assert.equal(totalDriftCap("nfl"), 2.5);
  assert.equal(totalDriftCap("nba"), 4.5);
});

test("prop rows collapse to one main line per player and market", () => {
  const rows = uniquePropRows([
    {
      id: "a",
      league: "nfl",
      playerName: "Jared Goff",
      matchup: "DET @ MIN",
      market: "Passing Yards",
      marketKey: "passing-yards",
      over: { line: 177.5, odds: -110, book: "DraftKings" },
      under: { line: 177.5, odds: -110, book: "DraftKings" },
      provenance: { kind: "LIVE", source: "ScoresAndOdds" },
    },
    {
      id: "b",
      league: "nfl",
      playerName: "Jared Goff",
      matchup: "DET @ MIN",
      market: "Passing Yards",
      marketKey: "passing-yards",
      over: { line: 182.5, odds: -105, book: "FanDuel" },
      under: { line: 182.5, odds: -125, book: "FanDuel" },
      bookLines: { fanduel: { over: { line: 182.5, odds: -105, book: "FanDuel" }, under: { line: 182.5, odds: -125, book: "FanDuel" } } },
      provenance: { kind: "LIVE", source: "ActionNetwork" },
    },
    {
      id: "c",
      league: "nfl",
      playerName: "Jared Goff",
      matchup: "DET @ MIN",
      market: "Passing Yards",
      marketKey: "passing-yards",
      over: { line: 177.5, odds: -115, book: "BetMGM" },
      under: { line: 177.5, odds: -105, book: "BetMGM" },
      bookLines: {
        draftkings: { over: { line: 177.5, odds: -110, book: "DraftKings" }, under: { line: 177.5, odds: -110, book: "DraftKings" } },
        betmgm: { over: { line: 177.5, odds: -115, book: "BetMGM" }, under: { line: 177.5, odds: -105, book: "BetMGM" } },
      },
      provenance: { kind: "LIVE", source: "ScoresAndOdds" },
    },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].over.line, 177.5);
});

test("paired quotes require the same posted line", () => {
  const row = {
    id: "split",
    league: "nfl",
    playerName: "Split Back",
    market: "Rushing Yards",
    marketKey: "rushing-yards",
    over: { line: 54.5, odds: -110, book: "DraftKings" },
    under: { line: 52.5, odds: -115, book: "DraftKings" },
    provenance: { kind: "LIVE", source: "ScoresAndOdds", fetchedAt: "2026-12-20T12:00:00Z" },
  };
  assert.equal(pairedOtherOdds(row, "over"), null);
  assert.equal(pairedOtherOdds(row, "under"), null);
});

test("Big Money moneyline cards skip extreme underdogs", () => {
  const game = {
    home: { abbr: "KC", name: "Chiefs", shortName: "Chiefs" },
    away: { abbr: "LV", name: "Raiders", shortName: "Raiders" },
    odds: { mlHome: { odds: -250 }, mlAway: { odds: 210 } },
  };
  const signals = [
    { type: "SHARP_DIVERGENCE", market: "moneyline", side: "Raiders" },
    { type: "REVERSE_LINE_MOVE", market: "spread", side: "Chiefs" },
  ];
  assert.equal(pickInsightSignal(game, signals)?.type, "REVERSE_LINE_MOVE");
  const favorite = pickInsightSignal(
    { ...game, odds: { mlHome: { odds: -140 }, mlAway: { odds: 120 } } },
    [{ type: "SHARP_DIVERGENCE", market: "moneyline", side: "Raiders" }],
  );
  assert.equal(favorite?.type, "SHARP_DIVERGENCE");
});

test("NBA props are not cut by the football snap baseline, and the fallback bump stays small", () => {
  const slate = {
    usage: [{ playerName: "Star Guard", teamAbbr: "NYK", position: "G", snapPct: 0.14, targets: null, routePct: null, passingEpa: null, yardsPerRoute: null }],
    depth: [],
    starters: new Set(),
  };
  const factor = statyxUsageFactor(slate, "Star Guard", "points", [], "NYK", "nba");
  assert.ok(factor != null);
  assert.ok(factor > 0.98 && factor < 1.03);
  assert.equal(propUsageBump("nba", 1), 0.01);
  assert.equal(propUsageBump("nba", 3), 0.02);
  assert.equal(propUsageBump("nfl", 2), 0);
});

test("NFL defense shifts cannot swing a spread by more than one point", () => {
  const capped = capDefenseShifts("nfl", 1.6, -1.6, 1.6);
  assert.ok(Math.abs(capped.away - capped.home) <= 1.001);
  assert.ok(Math.abs(capped.away) <= 1);
  assert.ok(Math.abs(capped.home) <= 1);
  const nba = capDefenseShifts("nba", 1.4, -0.2, 1.6);
  assert.equal(nba.away, 1.4);
});

test("college standings count every game, not just wins", () => {
  const record = standingRecordFromStats([
    { name: "wins", value: 11, displayValue: "11" },
    { name: "overall", displayValue: "11-3" },
    { name: "pointsFor", value: 425, displayValue: "425" },
  ]);
  assert.equal(record.losses, 3);
  assert.equal(record.games, 14);
  assert.equal(Math.round((425 / record.games) * 10) / 10, 30.4);
});

test("NBA injuries use minutes and position, and Out players drop off props across team aliases", () => {
  const guard = nbaAbsencePoints(
    { name: "Star Guard", status: "Out", teamAbbr: "NYK", position: "G" },
    { usage: [{ playerName: "Star Guard", teamAbbr: "NYK", position: "G", snapPct: 0.15 }], depth: [], starters: new Set(["star guard"]) },
  );
  const bench = nbaAbsencePoints(
    { name: "Bench Wing", status: "Out", teamAbbr: "NYK", position: "F" },
    { usage: [{ playerName: "Bench Wing", teamAbbr: "NYK", position: "F", snapPct: 0.04 }], depth: [{ playerName: "Bench Wing", teamAbbr: "NYK", position: "F", depth: 3 }], starters: new Set() },
  );
  assert.ok(guard > bench);
  assert.ok(guard < 4.3);
  const injuries = [{ name: "Star Guard", status: "Out", teamAbbr: "NYK", position: "G", playerId: "9" }];
  assert.equal(injuryForPlayer({ name: "Star Guard", teamAbbr: "NY" }, injuries)?.status, "Out");
  const kept = filterAvailablePropRows(
    [
      { playerName: "Star Guard", teamHint: "NY", marketKey: "points" },
      { playerName: "Healthy Guard", teamHint: "NY", marketKey: "points" },
    ],
    injuries,
  );
  assert.deepEqual(kept.map((row) => row.playerName), ["Healthy Guard"]);
});

test("batched capture rejects a market-line placeholder and keeps a real model snapshot", () => {
  const market = {
    league: "nba",
    date: "2026-12-29",
    gameId: "1",
    startUtc: "2026-12-30T00:00:00Z",
    savedAt: "2026-12-29T00:00:00Z",
    projection: { awayScore: 110, homeScore: 114, total: 224, spreadHome: -4 },
    props: [],
    captures: {
      early_24h: {
        window: "early_24h",
        savedAt: "2026-12-29T00:00:00Z",
        modelVersion: "audit-capture-v1",
        sources: ["ESPN"],
        market: { sportsbook: "DraftKings", spreadHome: -4, spreadHomeOdds: -110, total: 224, overOdds: -110, underOdds: -110, mlHome: -150, mlAway: 130 },
        splits: null,
        breakdowns: {
          modelVersion: "audit-capture-v1",
          projection: { awayScore: 110, homeScore: 114, total: 224, spreadHome: -4 },
          props: [{ playerName: "Star Guard", marketKey: "points", line: 24.5, projection: null, hitChance: null, lean: null }],
        },
        insights: null,
      },
    },
  };
  assert.equal(snapshotNeedsRealProjection(market, "early_24h"), true);
  const real = structuredClone(market);
  real.captures.early_24h.breakdowns.modelVersion = "breakdowns-v2";
  real.captures.early_24h.breakdowns.projection = { awayScore: 108.5, homeScore: 116.2, total: 224.7, spreadHome: -7.7 };
  real.captures.early_24h.breakdowns.props = [{ playerName: "Star Guard", marketKey: "points", line: 24.5, projection: 26.1, hitChance: 57, lean: "over" }];
  assert.equal(snapshotNeedsRealProjection(real, "early_24h"), false);
});

test("a missing ratings cache does not block the page on a full rebuild", async () => {
  const source = readFileSync(new URL("../src/lib/data-engine.ts", import.meta.url), "utf8");
  assert.match(source, /readInhouseRatings/);
  assert.match(source, /void refreshOnce/);
  assert.doesNotMatch(source, /const refreshed = await refreshOnce/);
});

test("saved ratings load instead of an empty fallback slate", async () => {
  await writeInhouseRatings("nba", {
    injuries: [],
    depth: [],
    dvp: [],
    defense: [{ teamAbbr: "NYK", passEpa: 0.1, rushEpa: null, pressureRate: null, yardsPerCarry: null }],
    usage: [{ playerName: "Star Guard", teamAbbr: "NYK", position: "G", snapPct: 0.14, targets: null, routePct: null, passingEpa: null, yardsPerRoute: null }],
    starters: new Set(),
    board: [],
    gameOdds: [],
  });
  const slate = await getModelRatingsSlate("nba");
  assert.equal(slate.usage[0]?.playerName, "Star Guard");
  assert.equal(slate.defense[0]?.teamAbbr, "NYK");
});

test("the daily Vercel cron drains every private audit step", () => {
  const cron = readFileSync(new URL("../src/app/api/cron/audit/route.ts", import.meta.url), "utf8");
  const config = readFileSync(new URL("../vercel.json", import.meta.url), "utf8");
  assert.match(cron, /runPrivateAuditDrain/);
  assert.match(config, /\/api\/cron\/audit/);
  assert.match(config, /0 15 \* \* \*/);
});
