import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseLeague, sportPageHref, SPORT_MENU_ORDER, SPORT_PAGES } from "../src/lib/leagues.ts";

const shell = readFileSync(new URL("../src/components/AppShell.tsx", import.meta.url), "utf8");
const breakdown = readFileSync(new URL("../src/components/GameBreakdown.tsx", import.meta.url), "utf8");
const topPicks = readFileSync(new URL("../src/app/top-picks/page.tsx", import.meta.url), "utf8");

test("sport menu links lock each page to the chosen league", () => {
  assert.deepEqual(SPORT_MENU_ORDER, ["nfl", "nba", "mlb", "ncaaf"]);
  assert.deepEqual(
    SPORT_PAGES.map((page) => page.label),
    ["Game Breakdowns", "Lines", "Where's The Money?", "Live", "Real Value", "Teams"],
  );
  assert.equal(sportPageHref("/breakdowns", "nfl"), "/breakdowns?league=nfl");
  assert.equal(sportPageHref("/props", "nba"), "/props?league=nba");
  assert.equal(sportPageHref("/splits", "mlb"), "/splits?league=mlb");
  assert.equal(sportPageHref("/live", "ncaaf"), "/live?league=ncaaf");
  assert.equal(sportPageHref("/edge", "nfl"), "/edge?league=nfl");
  assert.equal(sportPageHref("/teams", "nba"), "/teams?league=nba");
});

test("sport pages fall back to NFL when the league query is missing or unknown", () => {
  assert.equal(parseLeague(null), "nfl");
  assert.equal(parseLeague("all"), "nfl");
  assert.equal(parseLeague("nba"), "nba");
});

test("sports dropdown keeps space between the sport pill and its pages", () => {
  assert.match(shell, /mt-2 grid gap-2 px-2 pb-2/);
  assert.match(shell, /mb-1 ml-2 mt-2 space-y-2/);
  assert.match(shell, /href: "\/top-picks", label: "Top Picks"/);
  assert.doesNotMatch(shell, /label: "Insights"/);
});

test("game breakdown cards use Lines and model copy", () => {
  assert.match(breakdown, /propsOpen \? "Hide lines" : "Lines"/);
  assert.doesNotMatch(breakdown, /Insights projects/);
  assert.match(breakdown, /Model projects/);
});

test("top picks page keeps sport pills and ranked cards only", () => {
  assert.match(topPicks, /All Sports/);
  assert.match(topPicks, /NFL/);
  assert.match(topPicks, /NBA/);
  assert.match(topPicks, /MLB/);
  assert.match(topPicks, /NCAAF/);
  assert.doesNotMatch(topPicks, /Top Games|Top 10 Players/);
  assert.match(topPicks, /league=\$\{league\}/);
  assert.match(topPicks, /cursor=/);
  assert.match(topPicks, /Promise\.allSettled/);
});
