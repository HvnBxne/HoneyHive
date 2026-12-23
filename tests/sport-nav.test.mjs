import assert from "node:assert/strict";
import test from "node:test";
import { parseLeague, sportPageHref, SPORT_MENU_ORDER, SPORT_PAGES } from "../src/lib/leagues.ts";

test("sport menu links lock each page to the chosen league", () => {
  assert.deepEqual(SPORT_MENU_ORDER, ["nfl", "nba", "mlb", "ncaaf"]);
  assert.deepEqual(
    SPORT_PAGES.map((page) => page.label),
    ["Game Breakdowns", "Lines", "Where's The Money?", "Live", "Real Value"],
  );
  assert.equal(sportPageHref("/breakdowns", "nfl"), "/breakdowns?league=nfl");
  assert.equal(sportPageHref("/props", "nba"), "/props?league=nba");
  assert.equal(sportPageHref("/splits", "mlb"), "/splits?league=mlb");
  assert.equal(sportPageHref("/live", "ncaaf"), "/live?league=ncaaf");
  assert.equal(sportPageHref("/edge", "nfl"), "/edge?league=nfl");
});

test("sport pages fall back to NFL when the league query is missing or unknown", () => {
  assert.equal(parseLeague(null), "nfl");
  assert.equal(parseLeague("all"), "nfl");
  assert.equal(parseLeague("nba"), "nba");
});
