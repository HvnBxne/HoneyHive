import assert from "node:assert/strict";
import test from "node:test";
import { dataEngineMode, publicEngineUsesStatyx } from "../src/lib/data-engine.ts";
import { answerAsk } from "../src/lib/search-engine.ts";
import { applyAskTuning, defaultTuning, sanitizeTuning, saveTuning, TUNING_BOUNDS } from "../src/lib/tuning.ts";
import { GET as getAdminAudit, POST as postAdminAudit } from "../src/app/api/admin/audit/route.ts";

test("public picks default to the in-house engine", () => {
  const previous = process.env.DATA_ENGINE;
  delete process.env.DATA_ENGINE;
  assert.equal(dataEngineMode(), "inhouse");
  assert.equal(publicEngineUsesStatyx(), false);
  process.env.DATA_ENGINE = "statyx";
  assert.equal(publicEngineUsesStatyx(), true);
  process.env.DATA_ENGINE = "shadow";
  assert.equal(dataEngineMode(), "shadow");
  assert.equal(publicEngineUsesStatyx(), false);
  if (previous == null) delete process.env.DATA_ENGINE;
  else process.env.DATA_ENGINE = previous;
});

test("tuning values stay inside hard caps and Ask aliases rewrite privately", async () => {
  const cleaned = sanitizeTuning({
    reason: "Too aggressive",
    model: {
      marketShrink: 0.9,
      marketCap: 0.2,
      matchupShift: 0.2,
      usageScale: 1.4,
      teamDefenseCap: 4,
      totalDriftNfl: 9,
      totalDriftNba: 12,
    },
    ask: { aliases: { jags: "JAX" }, statIntent: { "pass yds": "passing yards" }, answerNote: "HoneyHive numbers." },
  });
  assert.equal(cleaned.model.marketShrink, TUNING_BOUNDS.marketShrink.max);
  assert.equal(cleaned.model.marketCap, TUNING_BOUNDS.marketCap.max);
  assert.equal(cleaned.model.matchupShift, TUNING_BOUNDS.matchupShift.max);
  assert.equal(cleaned.model.usageScale, TUNING_BOUNDS.usageScale.max);
  assert.equal(cleaned.model.teamDefenseCap, TUNING_BOUNDS.teamDefenseCap.max);
  assert.equal(cleaned.model.totalDriftNfl, TUNING_BOUNDS.totalDriftNfl.max);
  assert.equal(cleaned.model.totalDriftNba, TUNING_BOUNDS.totalDriftNba.max);
  const saved = await saveTuning(cleaned, "Keep the audit corrections inside safe limits.");
  assert.ok(saved.version >= 2);
  assert.equal(applyAskTuning("jags pass yds", saved), "JAX passing yards");
  assert.equal(defaultTuning().model.marketShrink, 0.35);
});

test("public Ask stays on HoneyHive and signed-out audit remains closed", async () => {
  const previous = process.env.STATMUSE_API_KEY;
  process.env.STATMUSE_API_KEY = "should-not-be-used-on-public-ask";
  const ask = await answerAsk("nfl", "Lions record");
  assert.equal(ask.source, "honeyhive");
  assert.doesNotMatch(ask.provenance.source, /StatMuse/i);
  if (previous == null) delete process.env.STATMUSE_API_KEY;
  else process.env.STATMUSE_API_KEY = previous;

  const signedOut = await getAdminAudit(new Request("http://localhost/api/admin/audit?league=nfl&date=2026-12-25"));
  assert.equal(signedOut.status, 401);
  const signedOutPost = await postAdminAudit(new Request("http://localhost/api/admin/audit", { method: "POST", body: JSON.stringify({ tuning: defaultTuning() }) }));
  assert.equal(signedOutPost.status, 401);
});
