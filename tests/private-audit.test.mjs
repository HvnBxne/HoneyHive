import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyCaptureWindow,
  mergeSnapshotCapture,
  projectionSnapshotKey,
  readProjectionSnapshot,
  saveProjectionSnapshot,
} from "../src/lib/projection-snapshots.ts";
import {
  calibrationBucket,
  edgeBucket,
  gradeSnapshotAgainstBox,
  marketEdge,
  propLineClv,
  summarizeGradedProps,
} from "../src/lib/audit-grade.ts";
import { GET as getAdminAudit, POST as postAdminAudit } from "../src/app/api/admin/audit/route.ts";
import { GET as getCronAudit } from "../src/app/api/cron/audit/route.ts";
import { filterAvailablePropRows, injuryBlocksPick, injuryForPlayer } from "../src/lib/model/injuries.ts";
import { mergeStatyxInjuries } from "../src/lib/statyx.ts";

test("side-by-side snapshots keep Breakdowns and Insights and preserve early vs closing lines", async () => {
  const startUtc = "2026-12-25T18:00:00Z";
  assert.equal(classifyCaptureWindow(startUtc, Date.parse("2026-12-24T18:00:00Z")), "early_24h");
  assert.equal(classifyCaptureWindow(startUtc, Date.parse("2026-12-25T16:30:00Z")), "closing");
  assert.equal(classifyCaptureWindow(startUtc, Date.parse("2026-12-24T08:00:00Z")), "pageview");

  await saveProjectionSnapshot({
    league: "nfl",
    date: "2026-12-25",
    gameId: "side-by-side",
    startUtc,
    window: "early_24h",
    model: "insights",
    modelVersion: "insights-v1",
    sources: ["ESPN", "ScoresAndOdds"],
    market: { sportsbook: "DraftKings", spreadHome: -3, spreadHomeOdds: -110, total: 44.5, overOdds: -110, underOdds: -110, mlHome: -150, mlAway: 130 },
    projection: { awayScore: 21, homeScore: 24, total: 45, spreadHome: -3 },
    props: [{ playerName: "Active Back", marketKey: "rushing-yards", line: 54.5, overOdds: -110, underOdds: -110, book: "DraftKings", projection: 58, hitChance: 57, lean: "over" }],
    now: Date.parse("2026-12-24T18:00:00Z"),
  });
  await saveProjectionSnapshot({
    league: "nfl",
    date: "2026-12-25",
    gameId: "side-by-side",
    startUtc,
    window: "early_24h",
    model: "breakdowns",
    modelVersion: "breakdowns-v1",
    sources: ["ESPN", "Action Network"],
    market: { sportsbook: "DraftKings", spreadHome: -3, spreadHomeOdds: -110, total: 44.5, overOdds: -110, underOdds: -110, mlHome: -150, mlAway: 130 },
    projection: { awayScore: 20, homeScore: 23, total: 43, spreadHome: -3 },
    props: [{ playerName: "Active Back", marketKey: "rushing-yards", line: 54.5, overOdds: -115, underOdds: -105, book: "DraftKings", projection: 56, hitChance: 54, lean: "over" }],
    now: Date.parse("2026-12-24T18:05:00Z"),
  });
  await saveProjectionSnapshot({
    league: "nfl",
    date: "2026-12-25",
    gameId: "side-by-side",
    startUtc,
    window: "closing",
    model: "insights",
    modelVersion: "insights-v1",
    sources: ["ESPN"],
    market: { sportsbook: "DraftKings", spreadHome: -3.5, spreadHomeOdds: -110, total: 45.5, overOdds: -110, underOdds: -110, mlHome: -160, mlAway: 140 },
    projection: { awayScore: 20.5, homeScore: 24.5, total: 45, spreadHome: -3.5 },
    props: [{ playerName: "Active Back", marketKey: "rushing-yards", line: 56.5, overOdds: -110, underOdds: -110, book: "DraftKings", projection: 58, hitChance: 55, lean: "over" }],
    now: Date.parse("2026-12-25T16:30:00Z"),
  });

  const saved = await readProjectionSnapshot("nfl", "2026-12-25", "side-by-side");
  assert.equal(projectionSnapshotKey("nfl", "2026-12-25", "side-by-side"), "hh:proj:nfl:2026-12-25:side-by-side");
  assert.equal(saved?.captures?.early_24h?.insights?.projection.awayScore, 21);
  assert.equal(saved?.captures?.early_24h?.breakdowns?.projection.awayScore, 20);
  await saveProjectionSnapshot({
    league: "nfl",
    date: "2026-12-25",
    gameId: "placeholder-replace",
    startUtc,
    window: "early_24h",
    model: "breakdowns",
    modelVersion: "audit-capture-v1",
    sources: ["ESPN"],
    market: { sportsbook: "DraftKings", spreadHome: -3, spreadHomeOdds: -110, total: 44.5, overOdds: -110, underOdds: -110, mlHome: -150, mlAway: 130 },
    projection: { awayScore: 20.8, homeScore: 23.7, total: 44.5, spreadHome: -3 },
    props: [{ playerName: "Active Back", marketKey: "rushing-yards", line: 54.5, projection: null, hitChance: null, lean: null }],
    now: Date.parse("2026-12-24T18:00:00Z"),
  });
  await saveProjectionSnapshot({
    league: "nfl",
    date: "2026-12-25",
    gameId: "placeholder-replace",
    startUtc,
    window: "early_24h",
    model: "breakdowns",
    modelVersion: "breakdowns-v2",
    sources: ["ESPN", "HoneyHive"],
    market: { sportsbook: "DraftKings", spreadHome: -3, spreadHomeOdds: -110, total: 44.5, overOdds: -110, underOdds: -110, mlHome: -150, mlAway: 130 },
    projection: { awayScore: 19.5, homeScore: 24.5, total: 44, spreadHome: -5 },
    props: [{ playerName: "Active Back", marketKey: "rushing-yards", line: 54.5, projection: 61, hitChance: 58, lean: "over" }],
    now: Date.parse("2026-12-24T18:10:00Z"),
  });
  const replaced = await readProjectionSnapshot("nfl", "2026-12-25", "placeholder-replace");
  assert.equal(replaced?.captures?.early_24h?.breakdowns?.modelVersion, "breakdowns-v2");
  assert.equal(replaced?.captures?.early_24h?.breakdowns?.props[0]?.projection, 61);
  assert.equal(replaced?.captures?.early_24h?.market.spreadHome, -3);
  assert.equal(saved?.captures?.early_24h?.insights?.props[0]?.line, 54.5);
  assert.equal(saved?.captures?.closing?.insights?.props[0]?.line, 56.5);
  assert.equal(saved?.captures?.early_24h?.market.total, 44.5);
  assert.ok(saved?.captures?.early_24h?.sources.includes("ScoresAndOdds"));
  assert.ok(saved?.captures?.early_24h?.sources.includes("Action Network"));

  const merged = mergeSnapshotCapture(saved, {
    league: "nfl",
    date: "2026-12-25",
    gameId: "side-by-side",
    startUtc,
    window: "pageview",
    model: "breakdowns",
    modelVersion: "breakdowns-v1",
    projection: { awayScore: 19, homeScore: 22, total: 41, spreadHome: -3 },
    props: [],
  });
  assert.equal(merged.captures?.pageview?.insights?.projection.awayScore, 20.5);
  assert.equal(merged.captures?.pageview?.breakdowns?.projection.awayScore, 19);
});

test("post-game grading computes hit rate, calibration, MAE, and CLV", () => {
  assert.equal(propLineClv("over", 54.5, 56.5), 2);
  assert.equal(propLineClv("under", 54.5, 52.5), 2);
  assert.equal(calibrationBucket(57.2), "55-60%");
  assert.equal(edgeBucket(4.2), "3-6 pts");
  assert.equal(marketEdge(57, -110) != null, true);

  const snapshot = mergeSnapshotCapture(null, {
    league: "nfl",
    date: "2026-12-25",
    gameId: "grade-1",
    startUtc: "2026-12-25T18:00:00Z",
    window: "early_24h",
    model: "insights",
    modelVersion: "insights-v1",
    projection: { awayScore: 21, homeScore: 24, total: 45, spreadHome: -3 },
    props: [
      { playerName: "Active Back", marketKey: "rushing-yards", line: 54.5, overOdds: -110, projection: 60, hitChance: 58, lean: "over" },
      { playerName: "Other Back", marketKey: "rushing-yards", line: 40.5, underOdds: -110, projection: 36, hitChance: 56, lean: "under" },
    ],
    now: Date.parse("2026-12-24T18:00:00Z"),
  });
  const withClose = mergeSnapshotCapture(snapshot, {
    league: "nfl",
    date: "2026-12-25",
    gameId: "grade-1",
    startUtc: "2026-12-25T18:00:00Z",
    window: "closing",
    model: "insights",
    modelVersion: "insights-v1",
    projection: { awayScore: 21, homeScore: 24, total: 45, spreadHome: -3 },
    props: [
      { playerName: "Active Back", marketKey: "rushing-yards", line: 56.5, overOdds: -110, projection: 60, hitChance: 55, lean: "over" },
      { playerName: "Other Back", marketKey: "rushing-yards", line: 39.5, underOdds: -110, projection: 36, hitChance: 57, lean: "under" },
    ],
    now: Date.parse("2026-12-25T16:30:00Z"),
  });
  const graded = gradeSnapshotAgainstBox(withClose, {
    eventId: "grade-1",
    league: "nfl",
    completed: true,
    statusState: "post",
    statusDetail: "Final",
    homeAbbr: "MIN",
    awayAbbr: "DET",
    homeName: "Vikings",
    awayName: "Lions",
    homeScore: 24,
    awayScore: 20,
    players: [
      { name: "Active Back", stats: { rushingYards: 71 } },
      { name: "Other Back", stats: { rushingYards: 44 } },
    ],
  });
  assert.equal(graded.props.find((prop) => prop.playerName === "Active Back")?.result, "win");
  assert.equal(graded.props.find((prop) => prop.playerName === "Other Back")?.result, "loss");
  assert.equal(graded.props.find((prop) => prop.playerName === "Active Back")?.clv, 2);
  assert.equal(graded.summary.hitRate, 50);
  assert.equal(graded.summary.mae, 9.5);
  assert.equal(graded.summary.clv, 1.5);
  assert.equal(graded.summary.bySide.find((row) => row.key === "over")?.hitRate, 100);
  assert.equal(graded.summary.calibration[0]?.key, "55-60%");
  const summary = summarizeGradedProps(graded.props, "nfl");
  assert.equal(summary.byStatType[0]?.key, "rushingYards");
});

test("signed-out private audit routes stay closed", async () => {
  const signedOut = await getAdminAudit(new Request("http://localhost/api/admin/audit?league=nfl&date=2026-12-25"));
  assert.equal(signedOut.status, 401);
  const signedOutPost = await postAdminAudit(new Request("http://localhost/api/admin/audit", { method: "POST" }));
  assert.equal(signedOutPost.status, 401);
  const cron = await getCronAudit(new Request("http://localhost/api/cron/audit"));
  assert.equal(cron.status, 401);
});

test("roster injured-reserve flags merge into the same unavailable filter used by player pages and Ask", () => {
  const report = [{ name: "Questionable Guard", status: "Questionable", teamAbbr: "ARI", playerId: "2" }];
  const roster = [{ name: "Jeremiyah Love", status: "Injured Reserve", teamAbbr: "ARI", playerId: "4870808", position: "RB" }];
  const merged = mergeStatyxInjuries(report, roster);
  assert.equal(injuryBlocksPick(injuryForPlayer({ name: "Jeremiyah Love", playerId: "4870808", teamAbbr: "ARI" }, merged)), true);
  assert.equal(injuryBlocksPick(injuryForPlayer({ name: "Questionable Guard", playerId: "2", teamAbbr: "ARI" }, merged)), false);
  const rows = filterAvailablePropRows(
    [
      { playerName: "Jeremiyah Love", espnPlayerId: "4870808", teamHint: "ARI", marketKey: "rushing-yards" },
      { playerName: "Questionable Guard", espnPlayerId: "2", teamHint: "ARI", marketKey: "points" },
    ],
    merged,
  );
  assert.deepEqual(rows.map((row) => row.playerName), ["Questionable Guard"]);
});
