import { average } from "../http";
import type { GameLogEntry, LeagueId } from "../types";

export type RoleGuess = "QB" | "RB" | "WR" | "NBA" | "MLB" | "OTHER";

export type Eligibility = {
  ok: boolean;
  role: RoleGuess;
  workload: number | null;
  reason: string;
};

function avgStat(games: GameLogEntry[], key: string) {
  const values = games
    .slice(0, 5)
    .map((game) => game.stats[key])
    .filter((value): value is number => typeof value === "number");
  return average(values);
}

export function inferRole(league: LeagueId, games: GameLogEntry[], marketKey: string): RoleGuess {
  if (league === "nba") return "NBA";
  if (league === "mlb") return "MLB";
  const attempts = avgStat(games, "passingAttempts") ?? 0;
  const carries = avgStat(games, "rushingAttempts") ?? 0;
  const targets = avgStat(games, "receivingTargets") ?? 0;
  if (marketKey === "passing-yards" || marketKey === "passing-tds" || marketKey === "passingYards" || marketKey === "passingTouchdowns") return "QB";
  if (marketKey === "rushing-yards" || marketKey === "rushingYards") return attempts >= 15 ? "QB" : "RB";
  if (marketKey === "receiving-yards" || marketKey === "receptions" || marketKey === "receivingYards") return "WR";
  if (attempts >= 15) return "QB";
  if (carries >= 6 && targets < 4) return "RB";
  if (targets >= 3) return "WR";
  return "OTHER";
}

function isPassingMarket(marketKey: string) {
  return marketKey === "passing-yards" || marketKey === "passing-tds" || marketKey === "passingYards" || marketKey === "passingTouchdowns";
}

function isRushingMarket(marketKey: string) {
  return marketKey === "rushing-yards" || marketKey === "rushingYards";
}

function isReceivingMarket(marketKey: string) {
  return marketKey === "receiving-yards" || marketKey === "receptions" || marketKey === "receivingYards" || marketKey === "receptions";
}

export function checkEligibility(league: LeagueId, games: GameLogEntry[], marketKey: string): Eligibility {
  const role = inferRole(league, games, marketKey);
  if (games.length < 5) {
    return { ok: false, role, workload: null, reason: "Fewer than 5 recent games, so this player stays off the top board." };
  }

  if (league === "nfl" || league === "ncaaf") {
    const attempts = avgStat(games, "passingAttempts");
    const passingFloor = league === "ncaaf" ? 20 : 24;
    if (isPassingMarket(marketKey) || (!isRushingMarket(marketKey) && !isReceivingMarket(marketKey) && role === "QB")) {
      const ok = attempts != null && attempts >= passingFloor;
      return {
        ok,
        role: "QB",
        workload: attempts,
        reason: ok
          ? `Starting-quarterback workload: about ${attempts?.toFixed(1)} pass attempts per game.`
          : `Needs about ${passingFloor} pass attempts per game. Recent average is ${attempts?.toFixed(1) ?? "unknown"}.`,
      };
    }
    if (isRushingMarket(marketKey) || role === "RB") {
      const carries = avgStat(games, "rushingAttempts") ?? 0;
      const targets = avgStat(games, "receivingTargets") ?? 0;
      const quarterback = (attempts ?? 0) >= 15;
      if (quarterback) {
        const ok = (attempts ?? 0) >= passingFloor && carries >= 4;
        return {
          ok,
          role: "QB",
          workload: carries,
          reason: ok
            ? `Starting quarterback with about ${carries.toFixed(1)} carries and ${attempts?.toFixed(1)} pass attempts per game.`
            : `A quarterback rushing prop needs a starting role and about 4 carries per game. Recent carries: ${carries.toFixed(1)}.`,
        };
      }
      const anytime = marketKey === "touchdowns" || marketKey === "anytimeTouchdowns";
      const floor = anytime ? 9 : 8;
      const volume = anytime ? carries + targets : carries;
      const ok = volume >= floor;
      return {
        ok,
        role: "RB",
        workload: volume,
        reason: ok
          ? `Backfield workload: about ${volume.toFixed(1)} ${anytime ? "carries plus targets" : "carries"} per game.`
          : `Needs at least ${floor} ${anytime ? "carries plus targets" : "carries"} per game. Recent average is ${volume.toFixed(1)}.`,
      };
    }
    const targets = avgStat(games, "receivingTargets");
    const ok = targets != null && targets >= 4;
    return {
      ok,
      role: "WR",
      workload: targets,
      reason: ok
        ? `Top receiving role: about ${targets?.toFixed(1)} targets per game.`
        : `Needs at least 4 targets per game. Recent average is ${targets?.toFixed(1) ?? "unknown"}.`,
    };
  }

  if (league === "nba") {
    const minutes = avgStat(games, "minutes");
    const ok = minutes != null && minutes >= 24;
    return {
      ok,
      role: "NBA",
      workload: minutes,
      reason: ok
        ? `Rotation role: about ${minutes?.toFixed(1)} minutes per game.`
        : `Needs at least 24 minutes per game. Recent average is ${minutes?.toFixed(1) ?? "unknown"}.`,
    };
  }

  const appearances = games.slice(0, 10).filter((game) => Object.keys(game.stats).length > 0).length;
  const innings = avgStat(games, "innings");
  const battersFaced = avgStat(games, "battersFaced");
  if (marketKey.includes("strikeout") || innings != null || battersFaced != null) {
    const volume = battersFaced ?? (innings != null ? innings * 4.3 : null);
    const ok = appearances >= 5 && ((innings != null && innings >= 4) || (battersFaced != null && battersFaced >= 18));
    return {
      ok,
      role: "MLB",
      workload: volume,
      reason: ok
        ? `Starting-pitcher volume: about ${innings?.toFixed(1) ?? "—"} innings and ${battersFaced?.toFixed(1) ?? "—"} batters faced.`
        : "Needs a regular starting-pitcher workload before this prop can rank.",
    };
  }
  const atBats = avgStat(games, "atBats");
  const ok = appearances >= 5 && (atBats == null || atBats >= 3);
  return {
    ok,
    role: "MLB",
    workload: atBats ?? appearances,
    reason: ok
      ? `Regular lineup volume: about ${atBats?.toFixed(1) ?? appearances} at-bats across recent games.`
      : "Needs a regular lineup role before this prop can rank.",
  };
}
