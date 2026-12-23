import { normalizeTeamAbbr } from "./hit-rates";
import type { LeagueId } from "./types";

export type ResearchSide = "offense" | "defense";

export type TeamDirectoryEntry = {
  id: string;
  league: LeagueId;
  abbr: string;
  name: string;
  shortName: string;
  logo?: string;
  record?: string;
  color?: string;
  alternateColor?: string;
  nickname?: string;
};

export type RosterPlayer = {
  id: string;
  name: string;
  shortName: string;
  position: string;
  jersey?: string;
  headshot?: string;
  injury?: string;
  status?: string;
  group: string;
  starter?: boolean;
  slot?: string;
};

export type ResearchGame = {
  eventId: string;
  date: string;
  opponent: string;
  opponentAbbr: string;
  atVs: string;
  result?: string;
  score?: string;
  stats: Record<string, number>;
};

export type PostedStatLine = {
  stat: string;
  line: number;
  market: string;
};

export type ResearchWindow = 5 | 10 | 20 | "season" | "last" | "h2h";

export type PlayerGroup = {
  id: string;
  label: string;
  players: RosterPlayer[];
};

export type SeasonStat = { label: string; value: string };

export type NextGameOpponent = {
  id: string;
  abbr: string;
  name: string;
  shortName: string;
  logo?: string;
};

export type ScheduledTeamGame = {
  id: string;
  startUtc: string;
  statusState: string;
  completed: boolean;
  homeId: string;
  awayId: string;
  home: NextGameOpponent;
  away: NextGameOpponent;
};

export type NextUpcomingGame = {
  eventId: string;
  startUtc: string;
  statusState: string;
  home: boolean;
  matchup: string;
  opponent: NextGameOpponent;
  opponentHref: string | null;
  breakdownHref: string | null;
};

export type SeasonLine = {
  year: number;
  label: string;
  stats: SeasonStat[];
};

const FOOTBALL_OFFENSE: { id: string; label: string; positions: string[] }[] = [
  { id: "QB", label: "QB", positions: ["QB"] },
  { id: "RB", label: "RB", positions: ["RB", "FB", "HB"] },
  { id: "WR", label: "WR", positions: ["WR"] },
  { id: "TE", label: "TE", positions: ["TE"] },
  { id: "OL", label: "OL", positions: ["C", "G", "OG", "OT", "T", "OL"] },
];

const FOOTBALL_DEFENSE: { id: string; label: string; positions: string[] }[] = [
  { id: "DL", label: "DL", positions: ["DE", "DT", "NT", "DL", "EDGE"] },
  { id: "LB", label: "LB", positions: ["LB", "ILB", "OLB", "MLB"] },
  { id: "CB", label: "CB", positions: ["CB"] },
  { id: "S", label: "S", positions: ["S", "FS", "SS", "DB", "NB"] },
];

const NBA_SLOTS = ["PG", "SG", "SF", "PF", "C"] as const;

const MLB_LINEUP: { id: string; label: string; positions: string[] }[] = [
  { id: "C", label: "C", positions: ["C"] },
  { id: "1B", label: "1B", positions: ["1B"] },
  { id: "2B", label: "2B", positions: ["2B"] },
  { id: "3B", label: "3B", positions: ["3B"] },
  { id: "SS", label: "SS", positions: ["SS"] },
  { id: "LF", label: "LF", positions: ["LF"] },
  { id: "CF", label: "CF", positions: ["CF"] },
  { id: "RF", label: "RF", positions: ["RF"] },
  { id: "DH", label: "DH", positions: ["DH"] },
  { id: "OF", label: "OF", positions: ["OF"] },
  { id: "IF", label: "IF", positions: ["IF", "UT"] },
];

const MLB_PITCHING: { id: string; label: string; positions: string[] }[] = [
  { id: "SP", label: "SP", positions: ["SP"] },
  { id: "RP", label: "RP", positions: ["RP", "CP", "P"] },
];

export function normalizeRosterPosition(position?: string | null) {
  return (position ?? "").trim().toUpperCase();
}

export function isPitcher(position?: string | null) {
  const pos = normalizeRosterPosition(position);
  return pos === "P" || pos === "SP" || pos === "RP" || pos === "CP" || pos.includes("PITCH");
}

export function footballSide(player: Pick<RosterPlayer, "position" | "group">): ResearchSide | null {
  const group = player.group.toLowerCase();
  if (group === "offense") return "offense";
  if (group === "defense") return "defense";
  const pos = normalizeRosterPosition(player.position);
  if (FOOTBALL_OFFENSE.some((bucket) => bucket.positions.includes(pos))) return "offense";
  if (FOOTBALL_DEFENSE.some((bucket) => bucket.positions.includes(pos))) return "defense";
  return null;
}

export function playerOnSide(league: LeagueId, player: RosterPlayer, side: ResearchSide) {
  if (league === "nfl" || league === "ncaaf") return footballSide(player) === side;
  if (league === "nba") return true;
  if (side === "offense") return !isPitcher(player.position);
  return true;
}

function bucketPlayers(players: RosterPlayer[], buckets: { id: string; label: string; positions: string[] }[]) {
  const used = new Set<string>();
  const groups: PlayerGroup[] = [];
  for (const bucket of buckets) {
    const matched = players.filter((player) => bucket.positions.includes(normalizeRosterPosition(player.position)));
    matched.forEach((player) => used.add(player.id));
    if (matched.length) groups.push({ id: bucket.id, label: bucket.label, players: sortPlayers(matched) });
  }
  const leftover = players.filter((player) => !used.has(player.id));
  if (leftover.length) groups.push({ id: "other", label: "Other", players: sortPlayers(leftover) });
  return groups;
}

function sortPlayers(players: RosterPlayer[]) {
  return [...players].sort((a, b) => {
    if (Boolean(a.starter) !== Boolean(b.starter)) return a.starter ? -1 : 1;
    const jersey = Number(a.jersey) - Number(b.jersey);
    if (Number.isFinite(jersey) && jersey !== 0) return jersey;
    return a.name.localeCompare(b.name);
  });
}

export function groupTeamPlayers(league: LeagueId, players: RosterPlayer[], side: ResearchSide): PlayerGroup[] {
  const visible = players.filter((player) => playerOnSide(league, player, side));
  if (league === "nfl" || league === "ncaaf") {
    return bucketPlayers(visible, side === "offense" ? FOOTBALL_OFFENSE : FOOTBALL_DEFENSE);
  }
  if (league === "nba") {
    const starters: PlayerGroup[] = [];
    for (const slot of NBA_SLOTS) {
      const starter = visible.find((player) => player.starter && normalizeRosterPosition(player.slot) === slot);
      if (starter) starters.push({ id: slot, label: slot, players: [starter] });
    }
    const starterIds = new Set(starters.flatMap((group) => group.players.map((player) => player.id)));
    const bench = sortPlayers(visible.filter((player) => !starterIds.has(player.id)));
    return bench.length ? [...starters, { id: "bench", label: "Bench", players: bench }] : starters;
  }
  if (side === "offense") return bucketPlayers(visible, MLB_LINEUP);
  const pitchers = visible.filter((player) => isPitcher(player.position));
  const fielders = visible.filter((player) => !isPitcher(player.position));
  return [...bucketPlayers(pitchers, MLB_PITCHING), ...bucketPlayers(fielders, MLB_LINEUP)];
}

export function filterTeams(teams: TeamDirectoryEntry[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return teams;
  return teams.filter((team) => `${team.name} ${team.shortName} ${team.abbr} ${team.record ?? ""}`.toLowerCase().includes(needle));
}

export function seasonLabel(league: LeagueId, year: number, displayName?: string) {
  if (displayName && displayName !== String(year)) return displayName;
  if (league === "nba") return `${year - 1}-${String(year).slice(-2)}`;
  return String(year);
}

export function compareSeasons(
  league: LeagueId,
  rows: { year: number; displayName?: string; stats: SeasonStat[] }[],
): { thisSeason: SeasonLine | null; lastSeason: SeasonLine | null; lastSeasonNote: string | null } {
  const ordered = [...rows].filter((row) => Number.isFinite(row.year)).sort((a, b) => b.year - a.year);
  const current = ordered[0] ?? null;
  const previous = current ? ordered.find((row) => row.year === current.year - 1) ?? null : null;
  return {
    thisSeason: current
      ? { year: current.year, label: seasonLabel(league, current.year, current.displayName), stats: current.stats }
      : null,
    lastSeason: previous
      ? { year: previous.year, label: seasonLabel(league, previous.year, previous.displayName), stats: previous.stats }
      : null,
    lastSeasonNote: current && !previous ? "No prior season on record." : null,
  };
}

export function gameLogColumns(league: LeagueId, position?: string | null): { key: string; label: string }[] {
  const pos = normalizeRosterPosition(position);
  if (league === "nba") {
    return [
      { key: "minutes", label: "MIN" },
      { key: "points", label: "PTS" },
      { key: "totalRebounds", label: "REB" },
      { key: "assists", label: "AST" },
      { key: "steals", label: "STL" },
      { key: "blocks", label: "BLK" },
    ];
  }
  if (league === "mlb") {
    if (isPitcher(pos)) {
      return [
        { key: "innings", label: "IP" },
        { key: "strikeouts", label: "K" },
        { key: "walks", label: "BB" },
        { key: "earnedRuns", label: "ER" },
        { key: "hits", label: "H" },
      ];
    }
    return [
      { key: "atBats", label: "AB" },
      { key: "hits", label: "H" },
      { key: "homeRuns", label: "HR" },
      { key: "RBIs", label: "RBI" },
      { key: "runs", label: "R" },
    ];
  }
  if (pos === "QB") {
    return [
      { key: "passingYards", label: "Pass Yds" },
      { key: "passingTouchdowns", label: "Pass TD" },
      { key: "interceptions", label: "INT" },
      { key: "rushingYards", label: "Rush Yds" },
    ];
  }
  if (pos === "RB" || pos === "FB" || pos === "HB") {
    return [
      { key: "rushingYards", label: "Rush Yds" },
      { key: "rushingAttempts", label: "Carries" },
      { key: "receptions", label: "Rec" },
      { key: "receivingYards", label: "Rec Yds" },
    ];
  }
  if (pos === "WR" || pos === "TE") {
    return [
      { key: "receptions", label: "Rec" },
      { key: "receivingYards", label: "Rec Yds" },
      { key: "receivingTouchdowns", label: "Rec TD" },
    ];
  }
  return [
    { key: "totalTackles", label: "Tackles" },
    { key: "sacks", label: "Sacks" },
    { key: "interceptions", label: "INT" },
  ];
}

export function seasonStatKeys(league: LeagueId, position?: string | null): { key: string; label: string }[] {
  const pos = normalizeRosterPosition(position);
  if (league === "nba") {
    return [
      { key: "GP", label: "GP" },
      { key: "MIN", label: "MIN" },
      { key: "PTS", label: "PTS" },
      { key: "REB", label: "REB" },
      { key: "AST", label: "AST" },
      { key: "FG%", label: "FG%" },
      { key: "3P%", label: "3P%" },
    ];
  }
  if (league === "mlb" && isPitcher(pos)) {
    return [
      { key: "GP", label: "GP" },
      { key: "ERA", label: "ERA" },
      { key: "WHIP", label: "WHIP" },
      { key: "IP", label: "IP" },
      { key: "K", label: "K" },
      { key: "BB", label: "BB" },
    ];
  }
  if (league === "mlb") {
    return [
      { key: "GP", label: "GP" },
      { key: "AVG", label: "AVG" },
      { key: "OBP", label: "OBP" },
      { key: "SLG", label: "SLG" },
      { key: "HR", label: "HR" },
      { key: "RBI", label: "RBI" },
    ];
  }
  if (pos === "QB") {
    return [
      { key: "GP", label: "GP" },
      { key: "CMP%", label: "CMP%" },
      { key: "YDS", label: "YDS" },
      { key: "TD", label: "TD" },
      { key: "INT", label: "INT" },
    ];
  }
  if (pos === "RB" || pos === "FB" || pos === "HB") {
    return [
      { key: "GP", label: "GP" },
      { key: "CAR", label: "CAR" },
      { key: "YDS", label: "YDS" },
      { key: "AVG", label: "AVG" },
      { key: "TD", label: "TD" },
    ];
  }
  if (pos === "WR" || pos === "TE") {
    return [
      { key: "GP", label: "GP" },
      { key: "REC", label: "REC" },
      { key: "YDS", label: "YDS" },
      { key: "TD", label: "TD" },
    ];
  }
  return [
    { key: "GP", label: "GP" },
    { key: "TOT", label: "TOT" },
    { key: "SACK", label: "SACK" },
    { key: "INT", label: "INT" },
  ];
}

export function primarySeasonCategory(league: LeagueId, position?: string | null) {
  const pos = normalizeRosterPosition(position);
  if (league === "nba") return "averages";
  if (league === "mlb") return isPitcher(pos) ? "pitching" : "career-batting";
  if (pos === "QB") return "passing";
  if (pos === "RB" || pos === "FB" || pos === "HB") return "rushing";
  if (pos === "WR" || pos === "TE") return "receiving";
  return "defensive";
}

export function selectNextUpcomingGame(games: ScheduledTeamGame[], now = Date.now()) {
  const open = games
    .filter((game) => game.id && !game.completed && game.statusState !== "post")
    .filter((game) => {
      if (game.statusState === "in" || game.statusState === "pre") return true;
      const start = Date.parse(game.startUtc);
      return Number.isFinite(start) && start >= now;
    })
    .sort((a, b) => {
      if (a.statusState === "in" && b.statusState !== "in") return -1;
      if (b.statusState === "in" && a.statusState !== "in") return 1;
      return Date.parse(a.startUtc) - Date.parse(b.startUtc);
    });
  return open[0] ?? null;
}

export function buildNextUpcomingGame(
  league: LeagueId,
  teamId: string,
  games: ScheduledTeamGame[],
  directoryIds: Iterable<string>,
  breakdownIds: Iterable<string>,
  now = Date.now(),
): NextUpcomingGame | null {
  const game = selectNextUpcomingGame(games, now);
  if (!game) return null;
  const home = game.homeId === teamId;
  const away = game.awayId === teamId;
  if (!home && !away) return null;
  const opponent = home ? game.away : game.home;
  if (!opponent.id || opponent.id === teamId) return null;
  const knownTeams = new Set([...directoryIds].map(String));
  const knownBreakdowns = new Set([...breakdownIds].map(String));
  const label = opponent.shortName || opponent.name || opponent.abbr;
  return {
    eventId: game.id,
    startUtc: game.startUtc,
    statusState: game.statusState,
    home,
    matchup: home ? `vs. ${label}` : `@ ${label}`,
    opponent,
    opponentHref: knownTeams.has(opponent.id) ? `/teams/${league}/${opponent.id}` : null,
    breakdownHref: knownBreakdowns.has(game.id) ? `/games/${league}/${game.id}` : null,
  };
}

export function playerUnavailable(status?: string | null) {
  const text = (status ?? "").trim();
  if (!text) return false;
  if (/^(ir|pup|nfi)$/i.test(text)) return true;
  return /\b(out|ir|injured reserve|pup|nfi|physically unable to perform|non[- ]football injury|non[- ]football illness|suspended|suspension|inactive|doubtful)\b/i.test(
    text,
  );
}

export function isActiveTeamPlayer(player: Pick<RosterPlayer, "injury" | "group" | "status">) {
  const group = player.group.trim().toLowerCase();
  if (group === "practicesquad" || group === "injuredreserveorout" || group === "suspended") return false;
  if (playerUnavailable(player.injury) || playerUnavailable(player.status)) return false;
  if (/practice squad|inactive|injured reserve/i.test(player.status ?? "")) return false;
  return true;
}

export function activeTeamPlayers<T extends Pick<RosterPlayer, "injury" | "group" | "status">>(players: T[]) {
  return players.filter((player) => isActiveTeamPlayer(player));
}

export type DepthSlot = {
  slot: string;
  athleteIds: string[];
};

export type DepthChart = {
  name?: string;
  positions?: Record<string, { athletes?: { id?: string }[] }>;
};

export function depthSlotsFromCharts(charts: DepthChart[] | undefined): DepthSlot[] {
  const slots: DepthSlot[] = [];
  for (const chart of charts ?? []) {
    if (/special/i.test(chart.name ?? "")) continue;
    for (const [slot, node] of Object.entries(chart.positions ?? {})) {
      const athleteIds = (node.athletes ?? []).map((athlete) => String(athlete.id ?? "")).filter(Boolean);
      if (athleteIds.length) slots.push({ slot, athleteIds });
    }
  }
  return slots;
}

export function assignActiveStarters(players: RosterPlayer[], slots: DepthSlot[]) {
  const activeIds = new Set(players.filter((player) => isActiveTeamPlayer(player)).map((player) => player.id));
  const starterSlots = new Map<string, string>();
  for (const slot of slots) {
    const starterId = slot.athleteIds.find((id) => activeIds.has(id));
    if (starterId && !starterSlots.has(starterId)) starterSlots.set(starterId, slot.slot.toUpperCase());
  }
  return players.map((player) => {
    const slot = starterSlots.get(player.id);
    if (!slot) return { ...player, starter: false, slot: undefined };
    return { ...player, starter: true, slot };
  });
}

export function gamesAgainstOpponent<T extends { opponentAbbr?: string }>(games: T[], opponentAbbr?: string | null) {
  const needle = normalizeTeamAbbr(opponentAbbr);
  if (!needle) return [];
  return games.filter((game) => normalizeTeamAbbr(game.opponentAbbr) === needle);
}

export function researchWindowGames(
  window: ResearchWindow,
  currentGames: ResearchGame[],
  lastSeasonGames: ResearchGame[],
  opponentAbbr?: string | null,
) {
  if (window === "h2h") return gamesAgainstOpponent([...currentGames, ...lastSeasonGames], opponentAbbr);
  if (window === "last") return lastSeasonGames;
  if (window === "season") return currentGames;
  return currentGames.slice(0, window);
}

export function researchStatChoices(league: LeagueId, position?: string | null): { key: string; label: string }[] {
  const pos = normalizeRosterPosition(position);
  if (league === "nba") {
    return [
      { key: "points", label: "Points" },
      { key: "totalRebounds", label: "Rebounds" },
      { key: "assists", label: "Assists" },
      { key: "threePointersMade", label: "3PM" },
    ];
  }
  if (league === "mlb" && isPitcher(pos)) {
    return [
      { key: "strikeouts", label: "Ks" },
      { key: "innings", label: "IP" },
      { key: "earnedRuns", label: "ER" },
      { key: "walks", label: "BB" },
    ];
  }
  if (league === "mlb") {
    return [
      { key: "hits", label: "Hits" },
      { key: "homeRuns", label: "HR" },
      { key: "RBIs", label: "RBI" },
      { key: "runs", label: "Runs" },
    ];
  }
  if (pos === "QB") {
    return [
      { key: "passingYards", label: "Pass Yds" },
      { key: "passingTouchdowns", label: "Pass TD" },
      { key: "rushingYards", label: "Rush Yds" },
    ];
  }
  if (pos === "RB" || pos === "FB" || pos === "HB") {
    return [
      { key: "rushingYards", label: "Rush Yds" },
      { key: "receivingYards", label: "Rec Yds" },
      { key: "receptions", label: "Receptions" },
      { key: "anytimeTouchdowns", label: "TDs" },
    ];
  }
  if (pos === "WR" || pos === "TE") {
    return [
      { key: "receivingYards", label: "Rec Yds" },
      { key: "receptions", label: "Receptions" },
      { key: "receivingTouchdowns", label: "TDs" },
    ];
  }
  return [
    { key: "totalTackles", label: "Tackles" },
    { key: "sacks", label: "Sacks" },
    { key: "interceptions", label: "INT" },
  ];
}

export function h2hTabLabel(opponentAbbr?: string | null) {
  const abbr = normalizeTeamAbbr(opponentAbbr);
  return abbr ? `H2H vs ${abbr}` : "H2H";
}

export function sideCopy(league: LeagueId, side: ResearchSide) {
  if (league === "nba") return side === "offense" ? "Offense" : "Defense";
  if (league === "mlb") return side === "offense" ? "Offense · Lineup" : "Defense · Pitching & Fielding";
  return side === "offense" ? "Offense" : "Defense";
}
