import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGameLineCards,
  cardHasPostedLines,
  filterGameLineCards,
  gameLineLeg,
  postedGameLine,
  sortGameLineCards,
} from "../src/lib/game-lines.ts";
import { canAddToParlay } from "../src/lib/parlay.ts";

function game(extra = {}) {
  return {
    id: extra.id ?? "g1",
    league: extra.league ?? "nfl",
    name: extra.matchup ?? "KC @ BUF",
    shortName: extra.matchup ?? "KC @ BUF",
    startUtc: extra.startUtc ?? "2026-12-28T18:00:00Z",
    status: "Scheduled",
    statusState: extra.statusState ?? "pre",
    statusDetail: extra.statusDetail ?? "Sun 1:00 PM",
    completed: Boolean(extra.completed),
    home: { id: "2", abbr: extra.home ?? "BUF", name: extra.homeName ?? "Buffalo Bills", shortName: extra.homeName ?? "Bills" },
    away: { id: "1", abbr: extra.away ?? "KC", name: extra.awayName ?? "Kansas City Chiefs", shortName: extra.awayName ?? "Chiefs" },
    odds: extra.odds === undefined
      ? {
          provider: "DraftKings",
          spreadAway: { line: 2.5, odds: -110 },
          spreadHome: { line: -2.5, odds: -110 },
          total: 48.5,
          over: { line: 48.5, odds: -105 },
          under: { line: 48.5, odds: -115 },
          mlAway: { odds: 120 },
          mlHome: { odds: -140 },
        }
      : extra.odds,
    provenance: { kind: "LIVE", source: "ESPN" },
  };
}

function breakdown(extra = {}) {
  return {
    id: extra.id ?? "g1",
    league: extra.league ?? "nfl",
    startUtc: "2026-12-28T18:00:00Z",
    statusState: "pre",
    statusDetail: "",
    matchup: "KC @ BUF",
    away: { abbr: "KC", name: "Chiefs" },
    home: { abbr: "BUF", name: "Bills" },
    divisional: false,
    divisionLabel: null,
    stakes: false,
    stakesLabel: null,
    narrative: "",
    howItCouldGo: "",
    market: { spreadHome: -2.5, total: 48.5, label: "DraftKings" },
    projection: {
      awayScore: extra.awayScore ?? 24.1,
      homeScore: extra.homeScore ?? 27.4,
      spreadHome: extra.spreadHome ?? -3.3,
      total: extra.total ?? 51.5,
      winProbHome: extra.winProbHome ?? 62.4,
      winProbAway: extra.winProbAway ?? 37.6,
      explanation: "",
    },
    coaching: { away: { teamAbbr: "KC", teamName: "Chiefs", staff: "", offense: "", defense: "", notes: [] }, home: { teamAbbr: "BUF", teamName: "Bills", staff: "", offense: "", defense: "", notes: [] } },
    injuries: [],
    injurySummary: "",
    schemeQueries: [],
    props: [],
  };
}

test("game line cards keep posted spreads, totals, and moneylines with model hit rates", () => {
  const [card] = buildGameLineCards([game()], [breakdown()]);
  assert.equal(card.matchup, "KC @ BUF");
  assert.equal(card.spreads.length, 2);
  assert.equal(card.totals.length, 2);
  assert.equal(card.moneylines.length, 2);
  assert.equal(card.spreads[0].label, "KC +2.5");
  assert.equal(card.totals[0].label, "Over 48.5");
  assert.equal(card.moneylines[1].label, "BUF ML");
  assert.equal(card.moneylines[1].modelHit, 62.4);
  assert.ok(card.spreads[1].modelHit > 50);
  assert.ok(card.totals[0].modelHit > 50);
  assert.equal(cardHasPostedLines(card), true);
});

test("add-to-parlay stays off when a market has no real line or price", () => {
  const [card] = buildGameLineCards([
    game({
      odds: {
        provider: "DraftKings",
        spreadAway: { line: 3, odds: null },
        spreadHome: { line: -3, odds: -108 },
        total: 44.5,
        over: { line: 44.5, odds: null },
        under: { line: 44.5, odds: -110 },
        mlAway: { odds: null },
        mlHome: { odds: -150 },
      },
    }),
  ]);
  assert.equal(postedGameLine(card.spreads[0]), false);
  assert.equal(postedGameLine(card.spreads[1]), true);
  assert.equal(postedGameLine(card.totals[0]), false);
  assert.equal(postedGameLine(card.moneylines.find((side) => side.side === "KC") ?? { kind: "moneyline", line: null, odds: null }), false);
  assert.equal(canAddToParlay(gameLineLeg(card, card.spreads[0])), false);
  assert.equal(canAddToParlay(gameLineLeg(card, card.spreads[1])), true);
  assert.equal(canAddToParlay(gameLineLeg(card, card.moneylines[0])), true);
});

test("search, sort, and finished games stay scoped to the chosen slate", () => {
  const cards = buildGameLineCards(
    [
      game({ id: "later", startUtc: "2026-12-29T18:00:00Z", away: "DAL", home: "PHI", awayName: "Cowboys", homeName: "Eagles" }),
      game({ id: "early", startUtc: "2026-12-27T18:00:00Z" }),
      game({ id: "done", statusState: "post", completed: true }),
    ],
    [
      breakdown({ id: "early", winProbHome: 70, winProbAway: 30, awayScore: 21, homeScore: 28, spreadHome: -7, total: 49 }),
      breakdown({ id: "later", winProbHome: 52, winProbAway: 48, awayScore: 23, homeScore: 24, spreadHome: -1, total: 47 }),
    ],
  );
  assert.deepEqual(cards.map((card) => card.id), ["early", "later"]);
  assert.deepEqual(filterGameLineCards(cards, "eagles").map((card) => card.id), ["later"]);
  assert.deepEqual(sortGameLineCards(cards, "hit").map((card) => card.id), ["early", "later"]);
  assert.deepEqual(sortGameLineCards(cards, "name").map((card) => card.matchup), ["DAL @ PHI", "KC @ BUF"]);
});
