import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  activeTeamPlayers,
  assignActiveStarters,
  buildNextUpcomingGame,
  depthSlotsFromCharts,
  compareSeasons,
  filterTeams,
  gameLogColumns,
  gamesAgainstOpponent,
  groupTeamPlayers,
  h2hTabLabel,
  isActiveTeamPlayer,
  playerOnSide,
  researchWindowGames,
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
    status: extra.status,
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

test("teams roster keeps only active players", () => {
  const players = [
    player("active", "QB", "offense"),
    player("questionable", "WR", "offense", { injury: "Questionable" }),
    player("out", "RB", "offense", { injury: "Out" }),
    player("ir", "TE", "offense", { injury: "Injured Reserve" }),
    player("pup", "OT", "offense", { injury: "PUP" }),
    player("nfi", "DE", "defense", { injury: "NFI" }),
    player("suspended", "CB", "defense", { injury: "Suspended" }),
    player("inactive", "LB", "defense", { status: "Inactive" }),
    player("doubtful", "S", "defense", { injury: "Doubtful" }),
    player("practice", "WR", "practiceSquad"),
    player("ir-group", "RB", "injuredReserveOrOut", { injury: "Day-To-Day" }),
  ];
  assert.deepEqual(
    activeTeamPlayers(players).map((item) => item.id),
    ["active", "questionable"],
  );
  assert.equal(isActiveTeamPlayer(players[1]), true);
  assert.equal(isActiveTeamPlayer(players[2]), false);
});

test("starter labels follow the first active depth-chart player and stay off when no chart exists", () => {
  const players = [
    player("qb1", "QB", "offense", { injury: "Out", jersey: "17" }),
    player("qb2", "QB", "offense", { jersey: "12" }),
    player("qb3", "QB", "offense", { jersey: "6" }),
  ];
  const assigned = assignActiveStarters(activeTeamPlayers(players), [{ slot: "qb", athleteIds: ["qb1", "qb2", "qb3"] }]);
  assert.deepEqual(
    assigned.map((item) => [item.id, Boolean(item.starter), item.slot ?? null]),
    [
      ["qb2", true, "QB"],
      ["qb3", false, null],
    ],
  );
  const unlabeled = assignActiveStarters(activeTeamPlayers(players), []);
  assert.equal(unlabeled.every((item) => !item.starter), true);
  const grouped = groupTeamPlayers("nfl", assigned, "offense");
  assert.deepEqual(
    grouped.find((group) => group.id === "QB")?.players.map((item) => item.id),
    ["qb2", "qb3"],
  );
  const slots = depthSlotsFromCharts([
    { name: "3WR 1TE", positions: { wr3: { athletes: [{ id: "wr3" }, { id: "pr" }] } } },
    { name: "Special Teams", positions: { pr: { athletes: [{ id: "pr" }] } } },
  ]);
  assert.deepEqual(slots, [{ slot: "wr3", athleteIds: ["wr3", "pr"] }]);
  const receivers = assignActiveStarters(
    [
      player("wr3", "WR", "offense", { jersey: "0" }),
      player("pr", "WR", "offense", { jersey: "19" }),
    ],
    slots,
  );
  assert.deepEqual(
    receivers.map((item) => [item.id, Boolean(item.starter), item.slot ?? null]),
    [
      ["wr3", true, "WR3"],
      ["pr", false, null],
    ],
  );
});

test("head-to-head window keeps this season and last season games against the upcoming opponent", () => {
  const current = [
    { eventId: "1", date: "2026-12-01", opponent: "Bears", opponentAbbr: "CHI", atVs: "vs", stats: { passingYards: 240 } },
    { eventId: "2", date: "2026-11-20", opponent: "Broncos", opponentAbbr: "DEN", atVs: "@", stats: { passingYards: 280 } },
  ];
  const last = [
    { eventId: "3", date: "2026-01-17", opponent: "Broncos", opponentAbbr: "DEN", atVs: "@", stats: { passingYards: 210 } },
    { eventId: "4", date: "2025-12-01", opponent: "Jets", opponentAbbr: "NYJ", atVs: "vs", stats: { passingYards: 190 } },
  ];
  assert.deepEqual(
    gamesAgainstOpponent([...current, ...last], "DEN").map((game) => game.eventId),
    ["2", "3"],
  );
  assert.deepEqual(
    researchWindowGames("h2h", current, last, "DEN").map((game) => game.eventId),
    ["2", "3"],
  );
  assert.deepEqual(researchWindowGames("h2h", current, last, "MIA"), []);
  assert.equal(h2hTabLabel("DEN"), "H2H vs DEN");
  assert.deepEqual(
    researchWindowGames(5, current, last, "DEN").map((game) => game.eventId),
    ["1", "2"],
  );
});

test("next upcoming game stacks the breakdown button below the matchup on mobile", () => {
  const page = readFileSync(new URL("../src/app/teams/[league]/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4/);
  assert.match(page, /w-full shrink-0 items-center justify-center[\s\S]*sm:w-auto/);
  assert.doesNotMatch(page, /whitespace-nowrap text-sm text-muted/);
});

test("game log columns follow the player role", () => {
  assert.equal(gameLogColumns("nfl", "QB")[0].key, "passingYards");
  assert.equal(gameLogColumns("nba", "G")[1].key, "points");
  assert.equal(gameLogColumns("mlb", "SP")[0].key, "innings");
  assert.equal(gameLogColumns("mlb", "CF")[1].key, "hits");
});
