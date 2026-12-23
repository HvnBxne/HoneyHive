import assert from "node:assert/strict";
import test from "node:test";
import { assembleTopPlayers, filterTopPicks, rankAllSportsPicks, rankTopGames } from "../src/lib/insights-hub.ts";

function pick(id, league, hit, odds, extra = {}) {
  return {
    id,
    league,
    eventId: extra.eventId ?? "g1",
    matchup: extra.matchup ?? "A @ B",
    kind: extra.kind ?? "prop",
    basis: extra.kind && extra.kind !== "prop" ? "team-trend" : "player-log",
    selection: extra.selection ?? id,
    label: extra.selection ?? id,
    line: extra.line ?? 10,
    odds,
    side: extra.side ?? "over",
    homeAbbr: "B",
    awayAbbr: "A",
    hitRate: { hits: 5, total: 10, pct: 50, window: "Last 10" },
    compositeScore: extra.score ?? 50,
    projection: hit == null ? null : { mean: 12, median: 12, p10: 8, p90: 16, hitProbability: hit, sample: 10 },
    availability: extra.availability ?? "",
    why: "",
    provenance: [],
    playerName: extra.playerName,
    statType: extra.statType,
  };
}

function card(id, league, extra = {}) {
  return {
    game: {
      id,
      league,
      name: extra.matchup ?? "A @ B",
      shortName: extra.matchup ?? "A @ B",
      startUtc: extra.startUtc ?? "2026-12-28T18:00:00Z",
      status: "Scheduled",
      statusState: extra.statusState ?? "pre",
      statusDetail: "Sun 1:00 PM",
      completed: extra.completed ?? false,
      home: { id: "h", abbr: "B", name: "B", shortName: "B", logo: "" },
      away: { id: "a", abbr: "A", name: "A", shortName: "A", logo: "" },
      provenance: { kind: "LIVE", source: "test" },
    },
    picks: [],
    projection: extra.projection ?? {
      awayMean: 24,
      homeMean: 21,
      totalMean: 45,
      totalMedian: 45,
      totalP10: 38,
      totalP90: 52,
      hitProbability: 58,
      side: "over",
      line: 44.5,
      displayAway: 24,
      displayHome: 21,
    },
  };
}

test("all-sports best picks rank by model hit rate, then edge, across leagues", () => {
  const ranked = rankAllSportsPicks([
    pick("nfl-low", "nfl", 54, -110),
    pick("nba-high", "nba", 72, -120),
    pick("ncaaf-mid", "ncaaf", 66, 110),
    pick("blocked", "nfl", 80, -110, { availability: "Out" }),
    pick("no-model", "mlb", null, -110),
  ]);
  assert.deepEqual(
    ranked.map((row) => row.id),
    ["nba-high", "ncaaf-mid", "nfl-low"],
  );
  assert.equal(ranked.some((row) => row.league === "nba"), true);
  assert.equal(ranked.some((row) => row.league === "ncaaf"), true);
});

test("best picks drop duplicate markets and keep the stronger priced side", () => {
  const ranked = rankAllSportsPicks([
    pick("same-a", "nfl", 61, -110, { playerName: "Joe Burrow", statType: "passingYards", selection: "Over 249.5", eventId: "g9" }),
    pick("same-b", "nfl", 61, 120, { playerName: "Joe Burrow", statType: "passingYards", selection: "Over 249.5", eventId: "g9" }),
  ]);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].id, "same-b");
});

test("top games rank upcoming matchups by strongest model edge", () => {
  const games = rankTopGames(
    [
      card("nfl-1", "nfl", { startUtc: "2026-12-28T18:00:00Z" }),
      card("nba-1", "nba", { startUtc: "2026-12-24T00:00:00Z" }),
      card("done", "nfl", { statusState: "post", completed: true }),
    ],
    [
      pick("nfl-spread", "nfl", 58, -110, { kind: "spread", eventId: "nfl-1", selection: "A +3.5", line: 3.5 }),
      pick("nba-ml", "nba", 64, 140, { kind: "moneyline", eventId: "nba-1", selection: "A ML", line: null }),
      pick("prop", "nfl", 80, -110, { kind: "prop", eventId: "nfl-1" }),
    ],
  );
  assert.equal(games[0].eventId, "nba-1");
  assert.equal(games[0].href, "/games/nba/nba-1");
  assert.match(games[0].summary, /model hit/);
  assert.equal(games.some((game) => game.eventId === "done"), false);
});

test("all-sports ranking can keep a deeper pool so a sport filter still has picks", () => {
  const pool = [
    pick("nfl-1", "nfl", 70, -110),
    pick("nfl-2", "nfl", 69, -110),
    pick("nba-1", "nba", 68, -110),
    pick("ncaaf-1", "ncaaf", 67, -110),
    pick("mlb-1", "mlb", 66, -110),
  ];
  const ranked = rankAllSportsPicks(pool, 80);
  assert.equal(ranked.length, 5);
  assert.deepEqual(
    ranked.filter((row) => row.league === "nba").map((row) => row.id),
    ["nba-1"],
  );
});

test("top picks keep game lines and player props, then filter by sport", () => {
  const ranked = rankAllSportsPicks([
    pick("nfl-spread", "nfl", 61, -110, { kind: "spread", selection: "A +3.5", line: 3.5, eventId: "g2" }),
    pick("nba-prop", "nba", 74, -115, { kind: "prop", playerName: "Luka Doncic", statType: "points", selection: "Over 32.5", eventId: "g3" }),
    pick("doubtful", "nfl", 88, -110, { availability: "Doubtful" }),
    pick("no-price", "mlb", 70, null),
  ]);
  assert.deepEqual(
    ranked.map((row) => row.id),
    ["nba-prop", "no-price", "nfl-spread"],
  );
  assert.deepEqual(
    filterTopPicks(ranked, "nfl").map((row) => row.id),
    ["nfl-spread"],
  );
  assert.equal(filterTopPicks(ranked, "all", 2).length, 2);
});

test("top 10 players keep real season leaders from every sport without duplicates", () => {
  const players = assembleTopPlayers([
    { league: "nfl", playerId: "1", name: "Joe Burrow", team: "CIN", category: "passingYards", categoryLabel: "Passing Yards", rank: 1, statLine: "4016 passing yards", seasonLabel: "2026 season", href: "/props/nfl/1" },
    { league: "nfl", playerId: "1", name: "Joe Burrow", team: "CIN", category: "passingTouchdowns", categoryLabel: "Passing Touchdowns", rank: 2, statLine: "30 passing touchdowns", seasonLabel: "2026 season", href: "/props/nfl/1" },
    { league: "nba", playerId: "2", name: "Luka Doncic", team: "LAL", category: "pointsPerGame", categoryLabel: "Points Per Game", rank: 1, statLine: "36.5 points per game", seasonLabel: "2026-27 season", href: "/props/nba/2" },
    { league: "ncaaf", playerId: "3", name: "Darian Mensah", team: "MIA", category: "passingYards", categoryLabel: "Passing Yards", rank: 1, statLine: "4330 passing yards", seasonLabel: "2026 season", href: "/props/ncaaf/3" },
    { league: "mlb", playerId: "4", name: "Yordan Alvarez", team: "HOU", category: "avg", categoryLabel: "Batting Average", rank: 1, statLine: ".316 batting average", seasonLabel: "2026 season", href: "/props/mlb/4" },
    { league: "nfl", playerId: "5", name: "Second QB", team: "BUF", category: "passingYards", categoryLabel: "Passing Yards", rank: 2, statLine: "3900 passing yards", seasonLabel: "2026 season", href: "/props/nfl/5" },
  ]);
  assert.equal(players.length, 5);
  assert.equal(players.filter((row) => row.playerId === "1").length, 1);
  assert.deepEqual(
    players.slice(0, 4).map((row) => row.league),
    ["nfl", "nba", "ncaaf", "mlb"],
  );
  assert.equal(players[3].seasonLabel, "2026 season");
  assert.equal(players[0].rank, 1);
});
