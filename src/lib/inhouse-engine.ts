import { normalizeName } from "./http";
import type { StatyxDefense, StatyxDepth, StatyxDvp, StatyxSlate, StatyxUsage } from "./statyx";
import type { InjuryFlag } from "./model/injuries";
import type { LeagueId } from "./types";

export type InhousePlayerGame = {
  playerName: string;
  playerId?: string;
  teamAbbr: string;
  opponentAbbr: string;
  position: string;
  stats: Record<string, number>;
};

export type InhouseBoxGame = {
  eventId: string;
  homeAbbr: string;
  awayAbbr: string;
  homeScore: number | null;
  awayScore: number | null;
  players: InhousePlayerGame[];
};

export type InhouseDepthInput = {
  playerName: string;
  teamAbbr: string;
  position: string;
  depth?: number | null;
};

function skillGroup(position: string) {
  const pos = position.toUpperCase();
  if (pos === "RB" || pos === "FB" || pos === "HB") return "RB";
  if (pos === "WR" || pos === "TE" || pos === "QB") return pos;
  if (pos === "PG" || pos === "SG" || pos === "G") return "G";
  if (pos === "SF" || pos === "PF" || pos === "F") return "F";
  if (pos === "C") return "C";
  if (pos === "P" || pos === "SP" || pos === "RP") return "P";
  return pos;
}

function usageVolume(league: LeagueId, stats: Record<string, number>) {
  if (league === "nfl" || league === "ncaaf") {
    return (stats.rushingAttempts ?? 0) + (stats.receivingTargets ?? stats.receptions ?? 0) + (stats.passingAttempts ?? 0);
  }
  if (league === "nba") return stats.minutes ?? (stats.points ?? 0) + (stats.rebounds ?? stats.totalRebounds ?? 0) + (stats.assists ?? 0);
  return (stats.atBats ?? 0) + (stats.hits ?? 0) + (stats.strikeouts ?? 0);
}

function efficiency(league: LeagueId, stats: Record<string, number>, marketHint: string) {
  if (marketHint === "passing-yards" && stats.passingAttempts) return (stats.passingYards ?? 0) / stats.passingAttempts;
  if (marketHint === "rushing-yards" && stats.rushingAttempts) return (stats.rushingYards ?? 0) / stats.rushingAttempts;
  if ((marketHint === "receiving-yards" || marketHint === "receptions") && (stats.receivingTargets || stats.receptions)) {
    return (stats.receivingYards ?? 0) / (stats.receivingTargets || stats.receptions || 1);
  }
  if (league === "nba") return stats.points ?? null;
  return null;
}

export function inferDepthChart(players: InhouseDepthInput[], usage: StatyxUsage[]): StatyxDepth[] {
  const grouped = new Map<string, InhouseDepthInput[]>();
  for (const player of players) {
    const key = `${player.teamAbbr.toUpperCase()}:${skillGroup(player.position)}`;
    const list = grouped.get(key) ?? [];
    list.push(player);
    grouped.set(key, list);
  }
  const depth: StatyxDepth[] = [];
  for (const members of grouped.values()) {
    const ranked = [...members].sort((a, b) => {
      if (a.depth != null && b.depth != null && a.depth !== b.depth) return a.depth - b.depth;
      const usageA = usage.find((row) => normalizeName(row.playerName) === normalizeName(a.playerName))?.snapPct ?? 0;
      const usageB = usage.find((row) => normalizeName(row.playerName) === normalizeName(b.playerName))?.snapPct ?? 0;
      return usageB - usageA || a.playerName.localeCompare(b.playerName);
    });
    ranked.forEach((player, index) => {
      depth.push({
        playerName: player.playerName,
        teamAbbr: player.teamAbbr,
        position: player.position,
        depth: player.depth && player.depth >= 1 ? player.depth : index + 1,
      });
    });
  }
  return depth;
}

export function usageFromPlayerGames(league: LeagueId, games: InhousePlayerGame[]): StatyxUsage[] {
  const byPlayer = new Map<string, InhousePlayerGame[]>();
  for (const game of games) {
    const key = `${normalizeName(game.playerName)}:${game.teamAbbr.toUpperCase()}`;
    const list = byPlayer.get(key) ?? [];
    list.push(game);
    byPlayer.set(key, list);
  }
  const teamVolume = new Map<string, number>();
  for (const game of games) {
    const team = game.teamAbbr.toUpperCase();
    teamVolume.set(team, (teamVolume.get(team) ?? 0) + usageVolume(league, game.stats));
  }
  const rows: StatyxUsage[] = [];
  for (const list of byPlayer.values()) {
    const latest = list[0];
    const team = latest.teamAbbr.toUpperCase();
    const playerVolume = list.reduce((sum, game) => sum + usageVolume(league, game.stats), 0);
    const gamesPlayed = Math.max(1, list.length);
    const share = Math.max(0.02, Math.min(1, playerVolume / Math.max(1, teamVolume.get(team) ?? playerVolume)));
    const targets = list.reduce((sum, game) => sum + (game.stats.receivingTargets ?? game.stats.receptions ?? 0), 0);
    const recent = list.slice(0, 3);
    const recentVol = recent.reduce((sum, game) => sum + usageVolume(league, game.stats), 0) / Math.max(1, recent.length);
    const seasonVol = playerVolume / gamesPlayed;
    const trend = seasonVol > 0 ? recentVol / seasonVol : 1;
    const passAttempts = list.reduce((sum, game) => sum + (game.stats.passingAttempts ?? 0), 0);
    const passYards = list.reduce((sum, game) => sum + (game.stats.passingYards ?? 0), 0);
    const recYards = list.reduce((sum, game) => sum + (game.stats.receivingYards ?? 0), 0);
    rows.push({
      playerName: latest.playerName,
      teamAbbr: latest.teamAbbr,
      position: latest.position,
      snapPct: Math.round(Math.max(0.02, Math.min(1, share * Math.max(0.85, Math.min(1.15, trend)))) * 1000) / 1000,
      targets: targets || null,
      routePct: latest.position === "WR" || latest.position === "TE" ? Math.min(1, share + 0.1) : null,
      passingEpa: passAttempts ? Math.round(((passYards / passAttempts - 7) / 10) * 100) / 100 : null,
      yardsPerRoute: targets ? Math.round((recYards / targets) * 100) / 100 : efficiency(league, latest.stats, "receiving-yards"),
    });
  }
  return rows;
}

function positionForMarket(position: string, league: LeagueId) {
  const group = skillGroup(position);
  if (league === "nba") return group === "G" || group === "F" || group === "C" ? group : position.toUpperCase();
  return group || position.toUpperCase();
}

export function defenseVsPositionFromBoxes(league: LeagueId, boxes: InhouseBoxGame[]): StatyxDvp[] {
  const buckets = new Map<string, { teamAbbr: string; position: string; games: Set<string>; rushYds: number; recYds: number; receptions: number; pts: number; reb: number; ast: number }>();
  for (const box of boxes) {
    for (const player of box.players) {
      const defense = player.teamAbbr === box.homeAbbr ? box.awayAbbr : player.teamAbbr === box.awayAbbr ? box.homeAbbr : "";
      if (!defense) continue;
      const position = positionForMarket(player.position, league);
      const key = `${defense}:${position}`;
      const row = buckets.get(key) ?? { teamAbbr: defense, position, games: new Set<string>(), rushYds: 0, recYds: 0, receptions: 0, pts: 0, reb: 0, ast: 0 };
      row.games.add(box.eventId);
      row.rushYds += player.stats.rushingYards ?? 0;
      row.recYds += player.stats.receivingYards ?? 0;
      row.receptions += player.stats.receptions ?? 0;
      row.pts += player.stats.points ?? 0;
      row.reb += player.stats.rebounds ?? player.stats.totalRebounds ?? 0;
      row.ast += player.stats.assists ?? 0;
      buckets.set(key, row);
    }
  }
  return [...buckets.values()].map((row) => ({
    teamAbbr: row.teamAbbr,
    position: row.position,
    games: row.games.size,
    rushYds: league === "nfl" || league === "ncaaf" ? row.rushYds : null,
    recYds: league === "nfl" || league === "ncaaf" ? row.recYds : null,
    receptions: league === "nfl" || league === "ncaaf" ? row.receptions : null,
    pts: league === "nba" ? row.pts / Math.max(1, row.games.size) : null,
    reb: league === "nba" ? row.reb / Math.max(1, row.games.size) : null,
    ast: league === "nba" ? row.ast / Math.max(1, row.games.size) : null,
  }));
}

export function teamDefenseFromBoxes(boxes: InhouseBoxGame[]): StatyxDefense[] {
  const teams = new Map<string, { passYds: number; rushYds: number; passAtt: number; rushAtt: number; points: number; games: number }>();
  const add = (abbr: string) => {
    const row = teams.get(abbr) ?? { passYds: 0, rushYds: 0, passAtt: 0, rushAtt: 0, points: 0, games: 0 };
    teams.set(abbr, row);
    return row;
  };
  for (const box of boxes) {
    const home = add(box.homeAbbr);
    const away = add(box.awayAbbr);
    home.games += 1;
    away.games += 1;
    home.points += box.awayScore ?? 0;
    away.points += box.homeScore ?? 0;
    for (const player of box.players) {
      const defense = player.teamAbbr === box.homeAbbr ? away : player.teamAbbr === box.awayAbbr ? home : null;
      if (!defense) continue;
      defense.passYds += player.stats.passingYards ?? 0;
      defense.rushYds += player.stats.rushingYards ?? 0;
      defense.passAtt += player.stats.passingAttempts ?? 0;
      defense.rushAtt += player.stats.rushingAttempts ?? 0;
    }
  }
  return [...teams.entries()].map(([teamAbbr, row]) => {
    const games = Math.max(1, row.games);
    const passPer = row.passYds / games;
    const rushPer = row.rushYds / games;
    const ypc = row.rushAtt ? row.rushYds / row.rushAtt : null;
    return {
      teamAbbr,
      passEpa: Math.round(((passPer - 220) / 80) * 100) / 100,
      rushEpa: Math.round(((rushPer - 110) / 50) * 100) / 100,
      pressureRate: null,
      yardsPerCarry: ypc == null ? null : Math.round(ypc * 10) / 10,
    };
  });
}

export function inhouseScoreShift(defense: StatyxDefense[], defenseAbbr: string) {
  const row = defense.find((item) => item.teamAbbr === defenseAbbr);
  if (!row || (row.passEpa == null && row.rushEpa == null)) return 0;
  const leaguePass = average(defense.map((item) => item.passEpa));
  const leagueRush = average(defense.map((item) => item.rushEpa));
  let shift = 0;
  if (row.passEpa != null && leaguePass != null) shift += (row.passEpa - leaguePass) * 8;
  if (row.rushEpa != null && leagueRush != null) shift += (row.rushEpa - leagueRush) * 6;
  return Math.max(-1.6, Math.min(1.6, shift));
}

function average(values: Array<number | null>) {
  const nums = values.filter((value): value is number => value != null && Number.isFinite(value));
  if (!nums.length) return null;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

export function buildInhouseSlate(input: {
  league: LeagueId;
  roster: InhouseDepthInput[];
  boxes: InhouseBoxGame[];
  injuries?: InjuryFlag[];
  officialDepth?: StatyxDepth[];
}): StatyxSlate {
  const playerGames = input.boxes.flatMap((box) => box.players);
  const usage = usageFromPlayerGames(input.league, playerGames);
  const depth = inferDepthChart(input.officialDepth?.length ? input.officialDepth : input.roster, usage);
  return {
    injuries: input.injuries ?? [],
    depth,
    dvp: defenseVsPositionFromBoxes(input.league, input.boxes),
    defense: teamDefenseFromBoxes(input.boxes),
    usage,
    starters: new Set(depth.filter((row) => row.depth === 1).map((row) => normalizeName(row.playerName))),
    board: [],
    gameOdds: [],
  };
}

export function serializeSlate(slate: StatyxSlate) {
  return {
    ...slate,
    starters: [...slate.starters],
  };
}

export function reviveSlate(raw: StatyxSlate | (Omit<StatyxSlate, "starters"> & { starters?: string[] | Set<string> }) | null): StatyxSlate | null {
  if (!raw) return null;
  const starters = raw.starters instanceof Set ? raw.starters : new Set(Array.isArray(raw.starters) ? raw.starters : []);
  return { ...raw, starters, board: raw.board ?? [], gameOdds: raw.gameOdds ?? [] };
}
