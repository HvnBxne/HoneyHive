import assert from "node:assert/strict";
import test from "node:test";
import { americanDecimal, parseStakeTotal, splitArbStake } from "../src/lib/arb-stake.ts";

function assertAddsToTotal(split) {
  assert.equal(Math.round((split.stakeA + split.stakeB) * 100), Math.round(split.total * 100));
}

test("converts American odds to decimal odds", () => {
  assert.equal(americanDecimal(150), 2.5);
  assert.equal(americanDecimal(-200), 1.5);
  assert.equal(americanDecimal(100), 2);
  assert.equal(americanDecimal(0), null);
  assert.equal(americanDecimal(Number.NaN), null);
});

test("splits even-money odds in half", () => {
  const split = splitArbStake(100, 100, 100);
  assert.ok(split);
  assert.equal(split.stakeA, 50);
  assert.equal(split.stakeB, 50);
  assert.equal(split.payout, 100);
  assert.equal(split.profit, 0);
  assertAddsToTotal(split);
});

test("splits a favorite and underdog pair to equal payout", () => {
  const split = splitArbStake(100, -110, 120);
  assert.ok(split);
  assertAddsToTotal(split);
  assert.ok(split.stakeA > split.stakeB);
  const decimalA = 1 + 100 / 110;
  const decimalB = 2.2;
  assert.ok(Math.abs(split.stakeA * decimalA - split.stakeB * decimalB) < 0.03);
  assert.ok(split.profit > 0);
  assert.ok(split.profitPct > 0);
});

test("puts more of the total on the heavier favorite", () => {
  const split = splitArbStake(100, -200, 220);
  assert.ok(split);
  assertAddsToTotal(split);
  assert.ok(split.stakeA > 60);
  assert.ok(split.stakeB < 40);
  assert.ok(split.payout > split.total);
});

test("still splits a favorite and underdog pair that is not an arb", () => {
  const split = splitArbStake(100, -200, 180);
  assert.ok(split);
  assertAddsToTotal(split);
  assert.ok(split.stakeA > split.stakeB);
  assert.ok(split.profit < 0);
});

test("splits two underdogs without dropping a side", () => {
  const split = splitArbStake(75.5, 110, 105);
  assert.ok(split);
  assert.equal(split.total, 75.5);
  assertAddsToTotal(split);
  assert.ok(split.stakeA > 0);
  assert.ok(split.stakeB > 0);
});

test("rounds stakes to cents and keeps the entered total", () => {
  const split = splitArbStake(33.33, -115, 105);
  assert.ok(split);
  assert.equal(split.total, 33.33);
  assert.equal(Math.round(split.stakeA * 100) / 100, split.stakeA);
  assert.equal(Math.round(split.stakeB * 100) / 100, split.stakeB);
  assertAddsToTotal(split);
});

test("parses dollar amounts and rejects empty or non-positive totals", () => {
  assert.equal(parseStakeTotal("$100"), 100);
  assert.equal(parseStakeTotal("1,250.5"), 1250.5);
  assert.equal(parseStakeTotal("0"), null);
  assert.equal(parseStakeTotal("-20"), null);
  assert.equal(parseStakeTotal(""), null);
  assert.equal(splitArbStake(0, -110, 110), null);
  assert.equal(splitArbStake(-50, -110, 110), null);
  assert.equal(splitArbStake(100, 0, -110), null);
});

test("keeps a one-cent side when the total can cover both books", () => {
  const split = splitArbStake(0.02, -10000, 100);
  assert.ok(split);
  assertAddsToTotal(split);
  assert.ok(split.stakeA >= 0.01);
  assert.ok(split.stakeB >= 0.01);
});
