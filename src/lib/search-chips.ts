import type { LeagueId } from "./types";

export const SEARCH_CHIPS: Record<LeagueId, { label: string; q: string }[]> = {
  nfl: [
    { label: "Player splits", q: "Joe Burrow last 5 games" },
    { label: "Leaders", q: "NFL passing leaders" },
    { label: "Matchups", q: "Bills vs Chiefs" },
    { label: "Highest hit chance props", q: "highest hit chance props" },
  ],
  nba: [
    { label: "Player splits", q: "Luka Doncic points" },
    { label: "Leaders", q: "NBA scoring leaders" },
    { label: "Matchups", q: "Bulls vs Mavericks" },
    { label: "Highest hit chance props", q: "highest hit chance props" },
  ],
  mlb: [
    { label: "Player splits", q: "Shohei Ohtani HRs" },
    { label: "Leaders", q: "MLB home run leaders" },
    { label: "Matchups", q: "Dodgers vs Yankees" },
    { label: "Highest hit chance props", q: "highest hit chance props" },
  ],
  ncaaf: [
    { label: "Player splits", q: "passing yards last 5 games" },
    { label: "Leaders", q: "NCAAF passing leaders" },
    { label: "Matchups", q: "Texas vs Ohio State" },
    { label: "Highest hit chance props", q: "highest hit chance props" },
  ],
};

export function searchChips(league: string) {
  return SEARCH_CHIPS[(league === "nba" || league === "mlb" || league === "ncaaf" || league === "nfl" ? league : "nfl") as LeagueId];
}
