import type { LeagueId } from "./types";

export const LEAGUES: {
  id: LeagueId;
  label: string;
  espnSport: string;
  espnLeague: string;
  anLeague: string;
  saoLeague: string;
  dkEventGroup: string;
  scoreboardQuery?: string;
  propMarkets: { key: string; label: string; path: string; stat: string }[];
}[] = [
  {
    id: "ncaaf",
    label: "NCAAF",
    espnSport: "football",
    espnLeague: "college-football",
    anLeague: "ncaaf",
    saoLeague: "ncaaf",
    dkEventGroup: "87637",
    scoreboardQuery: "groups=80&limit=300",
    propMarkets: [
      { key: "passing-yards", label: "Pass Yds", path: "", stat: "passingYards" },
      { key: "rushing-yards", label: "Rush Yds", path: "rushing-yards", stat: "rushingYards" },
      { key: "receiving-yards", label: "Rec Yds", path: "receiving-yards", stat: "receivingYards" },
    ],
  },
  {
    id: "nba",
    label: "NBA",
    espnSport: "basketball",
    espnLeague: "nba",
    anLeague: "nba",
    saoLeague: "nba",
    dkEventGroup: "42648",
    propMarkets: [
      { key: "points", label: "Points", path: "", stat: "points" },
      { key: "rebounds", label: "Rebounds", path: "rebounds", stat: "totalRebounds" },
      { key: "assists", label: "Assists", path: "assists", stat: "assists" },
    ],
  },
  {
    id: "mlb",
    label: "MLB",
    espnSport: "baseball",
    espnLeague: "mlb",
    anLeague: "mlb",
    saoLeague: "mlb",
    dkEventGroup: "84240",
    propMarkets: [
      { key: "hits", label: "Hits", path: "hits", stat: "hits" },
      { key: "home-runs", label: "Home Runs", path: "home-runs", stat: "homeRuns" },
      { key: "strikeouts", label: "Strikeouts", path: "strikeouts", stat: "strikeouts" },
      { key: "rbis", label: "RBIs", path: "rbis", stat: "RBIs" },
    ],
  },
  {
    id: "nfl",
    label: "NFL",
    espnSport: "football",
    espnLeague: "nfl",
    anLeague: "nfl",
    saoLeague: "nfl",
    dkEventGroup: "88808",
    propMarkets: [
      { key: "passing-yards", label: "Pass Yds", path: "", stat: "passingYards" },
      { key: "rushing-yards", label: "Rush Yds", path: "rushing-yards", stat: "rushingYards" },
      { key: "receiving-yards", label: "Rec Yds", path: "receiving-yards", stat: "receivingYards" },
      { key: "receptions", label: "Receptions", path: "receptions", stat: "receptions" },
      { key: "passing-tds", label: "Passing Touchdowns", path: "passing-tds", stat: "passingTouchdowns" },
      { key: "touchdowns", label: "Anytime Touchdown", path: "touchdowns", stat: "anytimeTouchdowns" },
    ],
  },
];

export const LEAGUE_MAP = Object.fromEntries(LEAGUES.map((l) => [l.id, l])) as Record<
  LeagueId,
  (typeof LEAGUES)[number]
>;

export function isLeagueId(value: string | null | undefined): value is LeagueId {
  return value === "ncaaf" || value === "nba" || value === "mlb" || value === "nfl";
}

export function parseLeague(value: string | null | undefined, fallback: LeagueId = "nfl"): LeagueId {
  return isLeagueId(value) ? value : fallback;
}

export const SPORT_MENU_ORDER: LeagueId[] = ["nfl", "nba", "mlb", "ncaaf"];

export const SPORT_PAGES = [
  { path: "/breakdowns", label: "Game Breakdowns" },
  { path: "/props", label: "Lines" },
  { path: "/splits", label: "Where's The Money?" },
  { path: "/live", label: "Live" },
  { path: "/edge", label: "Real Value" },
  { path: "/teams", label: "Teams" },
] as const;

export function sportPageHref(path: (typeof SPORT_PAGES)[number]["path"], league: LeagueId) {
  return `${path}?league=${league}`;
}

export const MARKET_STAT: Record<string, string> = {
  "passing yards": "passingYards",
  "passing-yards": "passingYards",
  "rushing yards": "rushingYards",
  "rushing-yards": "rushingYards",
  "receiving yards": "receivingYards",
  "receiving-yards": "receivingYards",
  receptions: "receptions",
  "passing tds": "passingTouchdowns",
  "passing-tds": "passingTouchdowns",
  "passing touchdowns": "passingTouchdowns",
  touchdowns: "anytimeTouchdowns",
  "anytime touchdown": "anytimeTouchdowns",
  anytimeTouchdowns: "anytimeTouchdowns",
  passingTouchdowns: "passingTouchdowns",
  passingYards: "passingYards",
  rushingYards: "rushingYards",
  receivingYards: "receivingYards",
  points: "points",
  rebounds: "totalRebounds",
  assists: "assists",
  hits: "hits",
  "home runs": "homeRuns",
  strikeouts: "strikeouts",
  rbis: "RBIs",
};
