import assert from "node:assert/strict";
import test from "node:test";
import {
  buildInhouseSlate,
  defenseVsPositionFromBoxes,
  inferDepthChart,
  inhouseScoreShift,
  teamDefenseFromBoxes,
  usageFromPlayerGames,
} from "../src/lib/inhouse-engine.ts";
import { readInhouseRatings, writeInhouseRatings } from "../src/lib/inhouse-ratings.ts";
import { dataEngineMode, publicEngineUsesStatyx } from "../src/lib/data-engine.ts";
import { allocateOffensiveSnaps, statyxUsageFactor } from "../src/lib/statyx.ts";
import { buildShadowGameCompare, gradeShadowCompare, readShadowCompare, writeShadowCompare } from "../src/lib/shadow-compare.ts";
import { GET as getAdminAudit } from "../src/app/api/admin/audit/route.ts";

const boxes = [
  {
    eventId: "g1",
    homeAbbr: "ARI",
    awayAbbr: "NYJ",
    homeScore: 24,
    awayScore: 17,
    players: [
      { playerName: "Jeremiyah Love", teamAbbr: "ARI", opponentAbbr: "NYJ", position: "RB", stats: { rushingAttempts: 18, rushingYards: 92, receivingTargets: 3, receptions: 2, receivingYards: 14 } },
      { playerName: "Tyler Allgeier", teamAbbr: "ARI", opponentAbbr: "NYJ", position: "RB", stats: { rushingAttempts: 8, rushingYards: 31, receivingTargets: 1, receptions: 1, receivingYards: 6 } },
      { playerName: "Breece Hall", teamAbbr: "NYJ", opponentAbbr: "ARI", position: "RB", stats: { rushingAttempts: 16, rushingYards: 70, receivingTargets: 4, receptions: 3, receivingYards: 22 } },
      { playerName: "Garrett Wilson", teamAbbr: "NYJ", opponentAbbr: "ARI", position: "WR", stats: { receivingTargets: 9, receptions: 6, receivingYards: 88 } },
    ],
  },
  {
    eventId: "g2",
    homeAbbr: "NYJ",
    awayAbbr: "ARI",
    homeScore: 20,
    awayScore: 27,
    players: [
      { playerName: "Jeremiyah Love", teamAbbr: "ARI", opponentAbbr: "NYJ", position: "RB", stats: { rushingAttempts: 20, rushingYards: 101, receivingTargets: 2, receptions: 2, receivingYards: 11 } },
      { playerName: "Tyler Allgeier", teamAbbr: "ARI", opponentAbbr: "NYJ", position: "RB", stats: { rushingAttempts: 7, rushingYards: 24 } },
      { playerName: "Breece Hall", teamAbbr: "NYJ", opponentAbbr: "ARI", position: "RB", stats: { rushingAttempts: 14, rushingYards: 55 } },
      { playerName: "Garrett Wilson", teamAbbr: "NYJ", opponentAbbr: "ARI", position: "WR", stats: { receivingTargets: 11, receptions: 7, receivingYards: 96 } },
    ],
  },
];

test("in-house depth, usage, matchup, and team defense stay inside model caps", () => {
  const usage = usageFromPlayerGames("nfl", boxes.flatMap((box) => box.players));
  const love = usage.find((row) => row.playerName === "Jeremiyah Love");
  const allgeier = usage.find((row) => row.playerName === "Tyler Allgeier");
  assert.ok(love && allgeier);
  assert.ok((love.snapPct ?? 0) > (allgeier.snapPct ?? 0));

  const depth = inferDepthChart(
    [
      { playerName: "Jeremiyah Love", teamAbbr: "ARI", position: "RB" },
      { playerName: "Tyler Allgeier", teamAbbr: "ARI", position: "RB" },
    ],
    usage,
  );
  assert.equal(depth.find((row) => row.playerName === "Jeremiyah Love")?.depth, 1);
  assert.equal(depth.find((row) => row.playerName === "Tyler Allgeier")?.depth, 2);

  const dvp = defenseVsPositionFromBoxes("nfl", boxes);
  const ariRb = dvp.find((row) => row.teamAbbr === "ARI" && row.position === "RB");
  assert.ok(ariRb && ariRb.games === 2);
  assert.ok((ariRb.rushYds ?? 0) > 100);

  const defense = teamDefenseFromBoxes(boxes);
  assert.ok(defense.find((row) => row.teamAbbr === "ARI"));
  const shift = inhouseScoreShift(
    [
      { teamAbbr: "ARI", passEpa: 0.4, rushEpa: 0.2, pressureRate: null, yardsPerCarry: 4.6 },
      { teamAbbr: "NYJ", passEpa: -0.3, rushEpa: -0.2, pressureRate: null, yardsPerCarry: 3.8 },
      { teamAbbr: "SEA", passEpa: 0.1, rushEpa: 0, pressureRate: null, yardsPerCarry: 4.2 },
    ],
    "ARI",
  );
  assert.ok(shift <= 1.6 && shift >= -1.6);

  const slate = buildInhouseSlate({
    league: "nfl",
    roster: [
      { playerName: "Jeremiyah Love", teamAbbr: "ARI", position: "RB" },
      { playerName: "Tyler Allgeier", teamAbbr: "ARI", position: "RB" },
      { playerName: "Bam Knight", teamAbbr: "ARI", position: "RB" },
    ],
    boxes,
  });
  const injuries = [{ name: "Jeremiyah Love", status: "Injured Reserve", teamAbbr: "ARI" }];
  const withKnight = {
    ...slate,
    usage: [
      ...slate.usage,
      { playerName: "Bam Knight", teamAbbr: "ARI", position: "RB", snapPct: 0.16, targets: 4, routePct: 0.15, passingEpa: null, yardsPerRoute: null },
    ],
    depth: [
      ...slate.depth,
      { playerName: "Bam Knight", teamAbbr: "ARI", position: "RB", depth: 3 },
    ],
  };
  const snaps = allocateOffensiveSnaps(withKnight, "ARI", injuries, "rushing-yards");
  assert.equal(snaps.find((row) => row.playerName === "Jeremiyah Love")?.allocatedSnapPct, 0);
  const factor = statyxUsageFactor(withKnight, "Tyler Allgeier", "rushing-yards", injuries, "ARI");
  assert.ok(factor != null && factor >= 0.92 && factor <= 1.32);
});

test("in-house ratings cache in memory when cloud storage is off", async () => {
  const slate = buildInhouseSlate({
    league: "nfl",
    roster: [{ playerName: "Jeremiyah Love", teamAbbr: "ARI", position: "RB" }],
    boxes,
  });
  await writeInhouseRatings("nfl", slate);
  const cached = await readInhouseRatings("nfl");
  assert.equal(cached?.usage.some((row) => row.playerName === "Jeremiyah Love"), true);
  assert.equal(cached?.starters.has("jeremiyah love"), true);
});

test("shadow comparison stores privately and grades in-house against Statyx", async () => {
  const inhouse = buildInhouseSlate({
    league: "nfl",
    roster: [
      { playerName: "Jeremiyah Love", teamAbbr: "ARI", position: "RB" },
      { playerName: "Breece Hall", teamAbbr: "NYJ", position: "RB" },
    ],
    boxes,
  });
  const statyx = {
    ...inhouse,
    usage: inhouse.usage.map((row) => ({ ...row, snapPct: Math.max(0.1, (row.snapPct ?? 0.4) - 0.05) })),
  };
  const snapshot = {
    league: "nfl",
    date: "2026-12-25",
    gameId: "shadow-1",
    startUtc: "2026-12-25T18:00:00Z",
    savedAt: "2026-12-24T18:00:00Z",
    projection: { awayScore: 20, homeScore: 24, total: 44, spreadHome: -3 },
    props: [{ playerName: "Jeremiyah Love", marketKey: "rushing-yards", line: 74.5, projection: 82, hitChance: 58, lean: "over" }],
    captures: {
      closing: {
        window: "closing",
        savedAt: "2026-12-25T16:30:00Z",
        modelVersion: "breakdowns-v1",
        sources: ["ESPN"],
        market: { sportsbook: "DraftKings", spreadHome: -3, spreadHomeOdds: -110, total: 44.5, overOdds: -110, underOdds: -110, mlHome: -150, mlAway: 130 },
        splits: null,
        breakdowns: {
          modelVersion: "breakdowns-v1",
          projection: { awayScore: 20, homeScore: 24, total: 44, spreadHome: -3 },
          props: [{ playerName: "Jeremiyah Love", marketKey: "rushing-yards", line: 74.5, projection: 82, hitChance: 58, lean: "over" }],
        },
        insights: null,
      },
    },
  };
  const compare = buildShadowGameCompare({ snapshot, inhouse, statyx, homeAbbr: "ARI", awayAbbr: "NYJ" });
  assert.equal(compare.statyxAvailable, true);
  assert.ok(compare.factors.some((row) => row.kind === "usage"));
  assert.ok(compare.inhouse.total != null);
  await writeShadowCompare(compare);
  const saved = await readShadowCompare("nfl", "2026-12-25", "shadow-1");
  assert.equal(saved?.gameId, "shadow-1");
  const graded = gradeShadowCompare(compare, {
    homeScore: 24,
    awayScore: 17,
    players: [{ name: "Jeremiyah Love", stats: { rushingYards: 92 } }],
  });
  assert.equal(graded.liveScoreMae, 3);
  assert.ok(graded.inhousePropMae != null);
});

test("public engine stays on Statyx unless the cutover switch is set", () => {
  const previous = process.env.DATA_ENGINE;
  delete process.env.DATA_ENGINE;
  assert.equal(dataEngineMode(), "inhouse");
  assert.equal(publicEngineUsesStatyx(), false);
  process.env.DATA_ENGINE = "shadow";
  assert.equal(dataEngineMode(), "shadow");
  assert.equal(publicEngineUsesStatyx(), false);
  process.env.DATA_ENGINE = "statyx";
  assert.equal(publicEngineUsesStatyx(), true);
  if (previous == null) delete process.env.DATA_ENGINE;
  else process.env.DATA_ENGINE = previous;
});

test("signed-out private audit route still returns 401", async () => {
  const signedOut = await getAdminAudit(new Request("http://localhost/api/admin/audit?league=nfl&date=2026-12-25"));
  assert.equal(signedOut.status, 401);
});
