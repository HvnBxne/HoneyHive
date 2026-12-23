import assert from "node:assert/strict";
import test from "node:test";
import {
  buildNextUpcomingGame,
  compareSeasons,
  filterTeams,
  gameLogColumns,
  groupTeamPlayers,
  playerOnSide,
  selectNextUpcomingGame,
} from "../src/lib/team-research.ts";

function player(id, position, group, extra = {}) {
  return {
    id,
    name: extra.name ?? id,
    shortName: extra.shortName ?? id,
    position,
    group,
    jersey: extra.jersey,
    starter: extra.starter,
    slot: extra.slot,
    injury: extra.injury,
  };
}

test("football grouping keeps offense and defense positions on their own side", () => {
  const players = [
    player("qb", "QB", "offense", { starter: true }),
    player("wr", "WR", "offense"),
    player("ol", "OT", "offense"),
    player("de", "DE", "defense"),
    player("cb", "CB", "injuredReserveOrOut", { injury: "Out" }),
    player("p", "P", "specialTeam"),
  ];
  const offense = groupTeamPlayers("nfl", players, "offense");
  const defense = groupTeamPlayers("ncaaf", players, "defense");
  assert.deepEqual(
    offense.map((group) => group.id),
    ["QB", "WR", "OL"],
  );
  assert.deepEqual(
    defense.map((group) => group.id),
    ["DL", "CB"],
  );
  assert.equal(defense[1].players[0].injury, "Out");
  assert.equal(playerOnSide("nfl", players[5], "offense"), false);
});

test("NBA court groups starters by slot and keeps the bench separate", () => {
  const groups = groupTeamPlayers(
    "nba",
    [
      player("pg", "G", "roster", { starter: true, slot: "PG" }),
      player("c", "C", "roster", { starter: true, slot: "C" }),
      player("bench", "F", "roster"),
    ],
    "defense",
  );
  assert.deepEqual(
    groups.map((group) => group.id),
    ["PG", "C", "bench"],
  );
  assert.equal(groups[2].players[0].id, "bench");
});

test("MLB splits batting lineup from pitching and fielding", () => {
  const players = [
    player("ss", "SS", "Infielders"),
    player("cf", "CF", "Outfielders"),
    player("sp", "SP", "Pitchers"),
    player("rp", "RP", "Pitchers"),
  ];
  assert.deepEqual(
    groupTeamPlayers("mlb", players, "offense").map((group) => group.id),
    ["SS", "CF"],
  );
  assert.deepEqual(
    groupTeamPlayers("mlb", players, "defense").map((group) => group.id),
    ["SP", "RP", "SS", "CF"],
  );
});

test("team search matches name, abbreviation, and record", () => {
  const teams = [
    { id: "2", league: "nfl", abbr: "BUF", name: "Buffalo Bills", shortName: "Bills", record: "12-2" },
    { id: "1", league: "nfl", abbr: "ATL", name: "Atlanta Falcons", shortName: "Falcons", record: "4-10" },
  ];
  assert.deepEqual(
    filterTeams(teams, "bills").map((team) => team.abbr),
    ["BUF"],
  );
  assert.deepEqual(
    filterTeams(teams, "4-10").map((team) => team.abbr),
    ["ATL"],
  );
});

test("season comparison labels this year and last year and does not invent a rookie season", () => {
  const veteran = compareSeasons("nfl", [
    { year: 2026, stats: [{ label: "YDS", value: "4000" }] },
    { year: 2025, stats: [{ label: "YDS", value: "3800" }] },
  ]);
  assert.equal(veteran.thisSeason?.label, "2026");
  assert.equal(veteran.lastSeason?.label, "2025");
  const nba = compareSeasons("nba", [{ year: 2027, stats: [{ label: "PTS", value: "27.1" }] }]);
  assert.equal(nba.thisSeason?.label, "2026-27");
  assert.equal(nba.lastSeason, null);
  assert.equal(nba.lastSeasonNote, "No prior season on record.");
});

function scheduled(id, startUtc, statusState, home, away, completed = false) {
  return {
    id,
    startUtc,
    statusState,
    completed,
    homeId: home.id,
    awayId: away.id,
    home,
    away,
  };
}

test("next upcoming game skips finals and labels home and away matchups", () => {
  const bills = { id: "2", abbr: "BUF", name: "Buffalo Bills", shortName: "Bills" };
  const broncos = { id: "7", abbr: "DEN", name: "Denver Broncos", shortName: "Broncos" };
  const bears = { id: "3", abbr: "CHI", name: "Chicago Bears", shortName: "Bears" };
  const games = [
    scheduled("final", "2026-12-20T18:00:00Z", "post", bills, bears, true),
    scheduled("later", "2026-12-28T18:00:00Z", "pre", bears, bills),
    scheduled("next", "2026-12-25T21:30:00Z", "pre", broncos, bills),
  ];
  const next = selectNextUpcomingGame(games, Date.parse("2026-12-23T19:00:00Z"));
  assert.equal(next?.id, "next");
  const away = buildNextUpcomingGame("nfl", "2", games, ["2", "7", "3"], ["next"], Date.parse("2026-12-23T19:00:00Z"));
  assert.equal(away?.matchup, "@ Broncos");
  assert.equal(away?.home, false);
  assert.equal(away?.opponentHref, "/teams/nfl/7");
  assert.equal(away?.breakdownHref, "/games/nfl/next");
  const home = buildNextUpcomingGame("nfl", "7", games, ["2", "7"], [], Date.parse("2026-12-23T19:00:00Z"));
  assert.equal(home?.matchup, "vs. Bills");
  assert.equal(home?.opponentHref, "/teams/nfl/2");
  assert.equal(home?.breakdownHref, null);
  const unknown = buildNextUpcomingGame("ncaaf", "2", games, ["2"], ["next"], Date.parse("2026-12-23T19:00:00Z"));
  assert.equal(unknown?.opponentHref, null);
  assert.equal(buildNextUpcomingGame("nfl", "2", [games[0]], ["2"], ["final"]), null);
});

test("game log columns follow the player role", () => {
  assert.equal(gameLogColumns("nfl", "QB")[0].key, "passingYards");
  assert.equal(gameLogColumns("nba", "G")[1].key, "points");
  assert.equal(gameLogColumns("mlb", "SP")[0].key, "innings");
  assert.equal(gameLogColumns("mlb", "CF")[1].key, "hits");
});
