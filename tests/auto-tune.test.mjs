import assert from "node:assert/strict";
import test from "node:test";
import {
  AUTO_TUNE_CUTOFF_LABEL,
  autoTuneWindowOpen,
  computeAutoTune,
  MIN_GRADED_PROPS,
  saveAutoTuneSettings,
} from "../src/lib/auto-tune.ts";
import { defaultTuning, TUNING_BOUNDS } from "../src/lib/tuning.ts";
import { GET as getAdminAudit, POST as postAdminAudit } from "../src/app/api/admin/audit/route.ts";
import { GET as getCronAudit, POST as postCronAudit } from "../src/app/api/cron/audit/route.ts";

function summary(overrides = {}) {
  return {
    graded: 48,
    hits: 24,
    hitRate: 50,
    mae: 8,
    clv: 0,
    clvCount: 10,
    byLeague: [],
    byStatType: [],
    byEdge: [],
    bySide: [],
    calibration: [{ key: "60-65%", predicted: 64, actual: 52, total: 16 }],
    ...overrides,
  };
}

test("auto-tune window stays open through Friday Dec 25 11:59 PM ET and closes after", () => {
  assert.equal(autoTuneWindowOpen(new Date("2026-12-26T04:59:00.000Z")), true);
  assert.equal(autoTuneWindowOpen(new Date("2026-12-26T05:00:00.000Z")), false);
  assert.match(AUTO_TUNE_CUTOFF_LABEL, /December 25, 2026/);
});

test("tiny graded samples do not change tuning values", () => {
  const current = defaultTuning();
  const decision = computeAutoTune({
    current,
    summary: summary({ graded: MIN_GRADED_PROPS - 1 }),
    shadow: { games: 12, inhouseScoreMae: 6, statyxScoreMae: 4, inhousePropMae: 12, statyxPropMae: 8 },
    ask: null,
    now: new Date("2026-12-24T18:00:00.000Z"),
    enabled: true,
  });
  assert.equal(decision.changed, false);
  assert.equal(decision.next.model.marketShrink, current.model.marketShrink);
  assert.match(decision.reason, /No change needed/);
});

test("auto-tune stays inside hard caps and can add Ask aliases", () => {
  const current = defaultTuning();
  current.model.marketShrink = TUNING_BOUNDS.marketShrink.min;
  current.model.teamDefenseCap = TUNING_BOUNDS.teamDefenseCap.min;
  current.model.totalDriftNfl = TUNING_BOUNDS.totalDriftNfl.min;
  current.model.totalDriftNba = TUNING_BOUNDS.totalDriftNba.min;
  current.model.matchupShift = TUNING_BOUNDS.matchupShift.min;
  const decision = computeAutoTune({
    current,
    summary: summary(),
    shadow: { games: 10, inhouseScoreMae: 7, statyxScoreMae: 4, inhousePropMae: 14, statyxPropMae: 9 },
    ask: {
      comparedAt: "2026-12-24T18:00:00.000Z",
      statmuseAvailable: true,
      rows: [
        { league: "nfl", question: "Lions record", inhouseAnswer: "No live HoneyHive match for Lions record.", statmuseAnswer: "The Lions are 11-3.", matched: false },
        { league: "nba", question: "Celtics record", inhouseAnswer: "No live HoneyHive match for Celtics record.", statmuseAnswer: "The Celtics are 20-8.", matched: false },
      ],
    },
    now: new Date("2026-12-24T18:00:00.000Z"),
    enabled: true,
  });
  assert.equal(decision.changed, true);
  assert.ok(decision.next.model.marketShrink >= TUNING_BOUNDS.marketShrink.min);
  assert.ok(decision.next.model.marketShrink <= TUNING_BOUNDS.marketShrink.max);
  assert.ok(decision.next.model.teamDefenseCap >= TUNING_BOUNDS.teamDefenseCap.min);
  assert.ok(decision.next.model.matchupShift >= TUNING_BOUNDS.matchupShift.min);
  assert.equal(decision.next.ask.aliases.lions, "Detroit Lions");
  assert.equal(decision.next.ask.aliases.celtics, "Boston Celtics");
});

test("auto-tune off switch and Friday cutoff leave values unchanged", async () => {
  const current = defaultTuning();
  const off = computeAutoTune({
    current,
    summary: summary(),
    shadow: { games: 10, inhouseScoreMae: 7, statyxScoreMae: 4, inhousePropMae: 14, statyxPropMae: 9 },
    ask: null,
    now: new Date("2026-12-24T18:00:00.000Z"),
    enabled: false,
  });
  assert.equal(off.changed, false);
  assert.match(off.reason, /turned off/);
  await saveAutoTuneSettings(false);
  const cutoff = computeAutoTune({
    current,
    summary: summary(),
    shadow: { games: 10, inhouseScoreMae: 7, statyxScoreMae: 4, inhousePropMae: 14, statyxPropMae: 9 },
    ask: null,
    now: new Date("2026-12-26T05:00:00.000Z"),
    enabled: true,
  });
  assert.equal(cutoff.changed, false);
  assert.match(cutoff.reason, /stopped after/);
  await saveAutoTuneSettings(true);
});

test("signed-out admin and cron audit routes stay closed", async () => {
  const admin = await getAdminAudit(new Request("http://localhost/api/admin/audit"));
  assert.equal(admin.status, 401);
  const adminPost = await postAdminAudit(new Request("http://localhost/api/admin/audit", { method: "POST", body: JSON.stringify({ full: true }) }));
  assert.equal(adminPost.status, 401);
  const cron = await getCronAudit(new Request("http://localhost/api/cron/audit?full=1"));
  assert.equal(cron.status, 401);
  const cronPost = await postCronAudit(new Request("http://localhost/api/cron/audit?full=1", { method: "POST" }));
  assert.equal(cronPost.status, 401);
});
