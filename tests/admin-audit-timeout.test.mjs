import assert from "node:assert/strict";
import test from "node:test";
import { readApiJson } from "../src/lib/api-json.ts";
import { AUDIT_STAGE_BUDGET_MS, auditStepPlan, todayEtDate, withBudget } from "../src/lib/audit-steps.ts";
import { CAPTURE_BATCH_SIZE, CAPTURE_STAGE_BUDGET_MS, GRADE_BATCH_SIZE } from "../src/lib/audit-capture.ts";
import { GET as getAdminAudit, POST as postAdminAudit } from "../src/app/api/admin/audit/route.ts";
import { GET as getCronAudit } from "../src/app/api/cron/audit/route.ts";

test("audit refresh is split into short named steps", () => {
  const light = auditStepPlan(false);
  const full = auditStepPlan(true);
  assert.equal(light.length, 13);
  assert.equal(full.length, 19);
  assert.equal(light[0]?.label, "Refreshing NFL ratings");
  assert.equal(full.at(-1)?.stage, "tune");
  const nfl = auditStepPlan(true, "nfl");
  assert.equal(nfl.some((step) => step.league === "nba" || step.league === "ncaaf" || step.league === "mlb"), false);
  assert.equal(nfl.filter((step) => step.stage === "ask").length, 2);
  assert.equal(nfl.at(-1)?.stage, "tune");
  assert.equal(AUDIT_STAGE_BUDGET_MS, 5500);
  assert.equal(CAPTURE_BATCH_SIZE, 4);
  assert.equal(CAPTURE_STAGE_BUDGET_MS, 25_000);
  assert.equal(GRADE_BATCH_SIZE, 3);
  assert.match(todayEtDate(new Date("2026-12-24T04:30:00.000Z")), /^\d{4}-\d{2}-\d{2}$/);
});

test("a slow audit step returns the fallback before the Hobby timeout", async () => {
  const started = Date.now();
  const result = await withBudget(new Promise((resolve) => setTimeout(() => resolve("late"), 50)), "fallback", 10);
  assert.equal(result, "fallback");
  assert.ok(Date.now() - started < 40);
});

test("a partial capture batch can continue from the next cursor", () => {
  const games = Array.from({ length: 9 }, (_, index) => index);
  const first = games.slice(0, CAPTURE_BATCH_SIZE);
  const second = games.slice(CAPTURE_BATCH_SIZE, CAPTURE_BATCH_SIZE * 2);
  assert.deepEqual(first, [0, 1, 2, 3]);
  assert.deepEqual(second, [4, 5, 6, 7]);
  assert.equal(CAPTURE_BATCH_SIZE * 2 < games.length, true);
});

test("Safari timeout pages become a plain-English admin error", async () => {
  const timeoutPage = new Response("An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT", {
    status: 504,
    headers: { "content-type": "text/plain" },
  });
  await assert.rejects(() => readApiJson(timeoutPage, "The owner refresh took too long. Try again."), (err) => {
    assert.equal(err instanceof Error, true);
    assert.equal(err.message, "The owner refresh took too long. Try again.");
    assert.doesNotMatch(err.message, /did not match the expected pattern/i);
    return true;
  });
});

test("signed-out admin and cron audit routes stay closed", async () => {
  const admin = await getAdminAudit(new Request("http://localhost/api/admin/audit"));
  assert.equal(admin.status, 401);
  const adminPost = await postAdminAudit(new Request("http://localhost/api/admin/audit", { method: "POST", body: JSON.stringify({ full: true, stage: "summary" }) }));
  assert.equal(adminPost.status, 401);
  const cron = await getCronAudit(new Request("http://localhost/api/cron/audit?stage=summary"));
  assert.equal(cron.status, 401);
});
