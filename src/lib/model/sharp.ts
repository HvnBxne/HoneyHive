import { americanToImplied } from "../http";
import { noVigPair } from "../odds";
import type { Game, LeagueId, SplitGame, SplitSignal } from "../types";
import type { InjuryFlag } from "./injuries";
import type { TeamProfile } from "./profile";
import { clamp, round1, shrinkMean, sportSD } from "./sharp-math";
import { currentTuning } from "../tuning";

export type SharpNote = { weight: number; text: string };

export type MarketReference = "paired" | "single_price_estimate" | "none";

export type MarketAnchor = {
  probability: number;
  fairP: number | null;
  usedMarket: boolean;
  reference: MarketReference;
  vigAssumption: number | null;
};

export type GameSharpContext = {
  away: TeamProfile;
  home: TeamProfile;
  leagueAvg: number;
  expectedAwayMargin: number;
  expectedHomeMargin: number;
  expectedAwayScore: number;
  expectedHomeScore: number;
  expectedTotal: number;
  marginCap: number;
  totalCap: number;
  scoreCap: number;
  awayNotes: SharpNote[];
  homeNotes: SharpNote[];
  totalNotes: SharpNote[];
};

const PARK_FACTORS: Record<string, number> = {
  ARI: 1.0,
  ATH: 0.96,
  ATL: 1.01,
  BAL: 1.02,
  BOS: 1.06,
  CHC: 1.03,
  CHW: 1.01,
  CWS: 1.01,
  CIN: 1.08,
  CLE: 0.98,
  COL: 1.28,
  DET: 0.97,
  HOU: 1.02,
  KC: 1.0,
  LAA: 0.97,
  LAD: 0.96,
  MIA: 0.95,
  MIL: 1.01,
  MIN: 0.99,
  NYM: 0.96,
  NYY: 1.04,
  OAK: 0.96,
  PHI: 1.03,
  PIT: 0.96,
  SD: 0.95,
  SEA: 0.93,
  SF: 0.94,
  STL: 0.98,
  TB: 0.96,
  TEX: 1.04,
  TOR: 1.01,
  WSH: 1.0,
  WAS: 1.0,
};

const NFL_KEYS: Record<number, number> = { 3: 1.6, 7: 1.35, 6: 1.15, 10: 1.15, 4: 1.1, 14: 1.1 };
const NCAAF_KEYS: Record<number, number> = { 3: 1.35, 7: 1.25, 10: 1.1, 14: 1.1 };

function unavailable(status: string) {
  return /\b(out|ir|injured reserve|pup|nfi|suspended|suspension|inactive|doubtful)\b/i.test(status) || /^(ir|pup|nfi)$/i.test(status.trim());
}

function isAltitude(abbr: string) {
  return abbr === "DEN" || abbr === "UTA" || abbr === "UTAH";
}

function parkFactor(game: Game) {
  if (game.neutral) return 1;
  return PARK_FACTORS[game.home.abbr] ?? 1;
}

function gameYear(game: Game) {
  const year = new Date(game.startUtc).getUTCFullYear();
  return Number.isFinite(year) ? year : 2026;
}

function nflHomeEdge(game: Game) {
  if (game.neutral) return 0;
  return gameYear(game) >= 2027 ? 1.5 : 1.0;
}

function isNightGame(iso: string) {
  const hour = new Date(iso).getUTCHours();
  return hour >= 23 || hour <= 4;
}

function pushNote(notes: SharpNote[], weight: number, text: string) {
  if (Math.abs(weight) < 0.05) return;
  notes.push({ weight: Math.abs(weight), text });
}

export function topWhyLines(notes: SharpNote[], limit = 3) {
  const seen = new Set<string>();
  return [...notes]
    .sort((a, b) => b.weight - a.weight)
    .filter((note) => {
      if (seen.has(note.text)) return false;
      seen.add(note.text);
      return true;
    })
    .slice(0, limit)
    .map((note) => note.text);
}

export function marketAnchor(
  modelPct: number,
  sideOdds: number | null | undefined,
  otherOdds: number | null | undefined,
  cap: number,
): MarketAnchor {
  const pModel = clamp(modelPct / 100, 0.01, 0.99);
  const sideOk = sideOdds != null && Number.isFinite(sideOdds) && sideOdds !== 0;
  const otherOk = otherOdds != null && Number.isFinite(otherOdds) && otherOdds !== 0;
  if (!sideOk) {
    return { probability: round1(pModel * 100), fairP: null, usedMarket: false, reference: "none", vigAssumption: null };
  }
  const paired = otherOk;
  const fairP = paired ? noVigPair(sideOdds, otherOdds).fairA : clamp(americanToImplied(sideOdds) / 1.04, 0.05, 0.95);
  const tuning = currentTuning();
  const shrinkCap = Math.min(Math.abs(cap) || tuning.model.marketCap, tuning.model.marketCap, 0.05);
  const blended = fairP + clamp((pModel - fairP) * tuning.model.marketShrink, -shrinkCap, shrinkCap);
  return {
    probability: round1(clamp(blended, 0.05, 0.95) * 100),
    fairP,
    usedMarket: true,
    reference: paired ? "paired" : "single_price_estimate",
    vigAssumption: paired ? null : 0.04,
  };
}

export function footballHitProbability(mean: number, line: number, side: "over" | "under", league: LeagueId) {
  const sd = sportSD(league);
  const keys = league === "ncaaf" ? NCAAF_KEYS : NFL_KEYS;
  const masses: { margin: number; weight: number }[] = [];
  let total = 0;
  for (let margin = -60; margin <= 60; margin += 1) {
    const z = (margin - mean) / sd;
    let weight = Math.exp(-0.5 * z * z);
    weight *= keys[Math.abs(margin)] ?? 1;
    masses.push({ margin, weight });
    total += weight;
  }
  let hit = 0;
  let decided = 0;
  for (const row of masses) {
    const p = row.weight / total;
    if (Math.abs(row.margin - line) < 1e-9) continue;
    decided += p;
    const over = row.margin > line;
    if ((side === "over" && over) || (side === "under" && !over)) hit += p;
  }
  const prob = decided > 0 ? hit / decided : 0.5;
  return round1(clamp(prob, 0.05, 0.95) * 100);
}

export function keyNumberBonus(league: LeagueId, spreadLine: number | null | undefined) {
  if ((league !== "nfl" && league !== "ncaaf") || spreadLine == null || !Number.isFinite(spreadLine)) {
    return { bonus: 0, note: null as string | null };
  }
  const abs = Math.abs(spreadLine);
  const getting = spreadLine > 0;
  const scale = league === "ncaaf" ? 0.5 : 1;
  const checks: { key: number; bonus: number; label: string }[] = [
    { key: 3, bonus: 3 * scale, label: "3" },
    { key: 7, bonus: 2 * scale, label: "7" },
    { key: 6, bonus: 1 * scale, label: "6" },
    { key: 10, bonus: 1 * scale, label: "10" },
  ];
  for (const check of checks) {
    const crossed =
      (getting && Math.abs(abs - (check.key + 0.5)) < 0.05) || (!getting && Math.abs(abs - (check.key - 0.5)) < 0.05);
    if (!crossed) continue;
    const shown = getting ? `${check.key + 0.5}` : `${check.key - 0.5}`;
    const note = getting
      ? check.key === 3
        ? `Getting ${shown} points instead of 3 protects against the most common one-score finish.`
        : `Getting ${shown} points instead of ${check.label} covers a common football finish.`
      : `Laying ${shown} instead of ${check.label} avoids a common football push number.`;
    return { bonus: Math.min(3, check.bonus), note };
  }
  return { bonus: 0, note: null };
}

function sideMatches(signalSide: string | undefined, game: Game, pickSide: string) {
  if (!signalSide) return false;
  const label = signalSide.toLowerCase();
  if (pickSide === "over") return label.includes("over");
  if (pickSide === "under") return label.includes("under");
  if (pickSide === game.away.abbr || pickSide === "away") {
    return label.includes(game.away.abbr.toLowerCase()) || label.includes(game.away.shortName.toLowerCase());
  }
  if (pickSide === game.home.abbr || pickSide === "home") {
    return label.includes(game.home.abbr.toLowerCase()) || label.includes(game.home.shortName.toLowerCase());
  }
  return label.includes(pickSide.toLowerCase());
}

function reverseFavors(game: Game, split: SplitGame | null | undefined, market: SplitSignal["market"]) {
  if (market === "spread" && game.odds?.spreadAway?.line != null && game.odds.spreadAway.openLine != null) {
    const move = game.odds.spreadAway.line - game.odds.spreadAway.openLine;
    if (move < 0) return "away";
    if (move > 0) return "home";
  }
  if (market === "total" && game.odds?.total != null && game.odds.over?.openLine != null) {
    const move = game.odds.total - game.odds.over.openLine;
    if (move < 0) return "under";
    if (move > 0) return "over";
  }
  void split;
  return null;
}

export function signalTiebreak(input: {
  game: Game;
  signals: SplitSignal[];
  split?: SplitGame | null;
  kind: "spread" | "total" | "moneyline" | "prop";
  pickSide: string;
}) {
  if (input.kind === "prop") return { delta: 0, note: null as string | null };
  if (input.signals.some((signal) => signal.type === "LOW_SAMPLE")) return { delta: 0, note: null };
  const market = input.kind === "moneyline" ? "moneyline" : input.kind;
  let delta = 0;
  for (const signal of input.signals) {
    if (signal.market !== market && !(input.kind === "moneyline" && signal.market === "spread")) continue;
    if (signal.type === "SHARP_DIVERGENCE") {
      const positive = /More of the dollar volume/i.test(signal.detail);
      const mine = sideMatches(signal.side, input.game, input.pickSide);
      if (mine) delta += positive ? 2 : -2;
      else if (positive) delta -= 2;
    }
    if (signal.type === "REVERSE_LINE_MOVE") {
      const favored = reverseFavors(input.game, input.split, signal.market);
      if (!favored) continue;
      const mine =
        favored === input.pickSide ||
        (favored === "away" && input.pickSide === input.game.away.abbr) ||
        (favored === "home" && input.pickSide === input.game.home.abbr);
      delta += mine ? 2 : -2;
    }
    if (signal.type === "STEAM") delta -= 1;
  }
  const capped = clamp(delta, -3, 3);
  return {
    delta: capped,
    note: capped > 0 ? "The betting market is leaning toward this side." : capped < 0 ? "The betting market is leaning the other way." : null,
  };
}

function teamFlags(injuries: InjuryFlag[], abbr: string, name: string) {
  const teamName = name.toLowerCase();
  return injuries.filter((item) => item.teamAbbr === abbr || (item.team && item.team.toLowerCase() === teamName));
}

function qbOut(flags: InjuryFlag[]) {
  return flags.find((item) => item.position === "QB" && unavailable(item.status)) ?? null;
}

function otherKeyOuts(flags: InjuryFlag[]) {
  return flags.filter((item) => item.position !== "QB" && unavailable(item.status));
}

function starOuts(flags: InjuryFlag[]) {
  return flags.filter((item) => unavailable(item.status));
}

function pythagoreanMargin(profile: TeamProfile, league: LeagueId) {
  const pf = profile.seasonAvg;
  const pa = profile.seasonDefAvg;
  if (pf == null || pa == null || pf <= 0 || pa <= 0) return null;
  const exp = league === "mlb" ? 1.83 : league === "nba" ? 13.91 : 2.37;
  const win = pf ** exp / (pf ** exp + pa ** exp);
  return (win - 0.5) * sportSD(league) * 2.2;
}

function expectedScore(team: TeamProfile, opp: TeamProfile, leagueAvg: number, oppWeight: number) {
  if (team.offAvg == null || opp.defAvg == null) return team.offAvg;
  return leagueAvg + (team.offAvg - leagueAvg) + oppWeight * (opp.defAvg - leagueAvg);
}

function nbaExpectedMargin(team: TeamProfile, opp: TeamProfile, leagueAvg: number) {
  if (team.offAvg == null || team.defAvg == null || opp.offAvg == null || opp.defAvg == null) return team.avgMargin;
  const teamNet = team.offAvg - team.defAvg;
  const oppNet = opp.offAvg - opp.defAvg;
  const pace = (team.offAvg + team.defAvg + opp.offAvg + opp.defAvg) / 2;
  const leaguePace = Math.max(leagueAvg * 2, 1);
  return ((teamNet - oppNet) / 2) * (pace / leaguePace);
}

export function buildGameSharpContext(input: {
  game: Game;
  away: TeamProfile;
  home: TeamProfile;
  leagueAvg: number;
  injuries: InjuryFlag[];
}): GameSharpContext {
  const { game, away, home, leagueAvg } = input;
  const awayFlags = teamFlags(input.injuries, game.away.abbr, game.away.name);
  const homeFlags = teamFlags(input.injuries, game.home.abbr, game.home.name);
  const awayNotes: SharpNote[] = [];
  const homeNotes: SharpNote[] = [];
  const totalNotes: SharpNote[] = [];

  let awayScore = expectedScore(away, home, leagueAvg, game.league === "ncaaf" ? 1 : 0.75) ?? away.offAvg ?? leagueAvg;
  let homeScore = expectedScore(home, away, leagueAvg, game.league === "ncaaf" ? 1 : 0.75) ?? home.offAvg ?? leagueAvg;
  let awayMarginAdj = 0;
  let homeMarginAdj = 0;
  let totalAdj = 0;

  if (game.league === "nfl" || game.league === "ncaaf") {
    const hfa = game.league === "nfl" ? nflHomeEdge(game) : game.neutral ? 0 : 3;
    homeScore += hfa / 2;
    awayScore -= hfa / 2;
    if (hfa) {
      pushNote(homeNotes, hfa, "Playing at home gives this team a small scoring edge.");
      pushNote(awayNotes, hfa, "Playing on the road makes this a tougher spot.");
    }

    const restGap = (away.restDays ?? 7) - (home.restDays ?? 7);
    if (game.league === "nfl" && Math.abs(restGap) >= 4) {
      const swing = restGap > 0 ? 1.5 : -1.5;
      awayMarginAdj += swing;
      homeMarginAdj -= swing;
      pushNote(awayNotes, 1.5, restGap > 0 ? "This team has extra rest compared with its opponent." : "This team is on shorter rest than its opponent.");
      pushNote(homeNotes, 1.5, restGap < 0 ? "This team has extra rest compared with its opponent." : "This team is on shorter rest than its opponent.");
    }
    if (game.league === "ncaaf") {
      if ((away.restDays ?? 0) >= 12) {
        awayMarginAdj += 1;
        pushNote(awayNotes, 1, "This team has had extra time off since its last game.");
      }
      if ((home.restDays ?? 0) >= 12) {
        homeMarginAdj += 1;
        pushNote(homeNotes, 1, "This team has had extra time off since its last game.");
      }
      if ((away.restDays ?? 8) <= 5) {
        awayMarginAdj -= 0.5;
        pushNote(awayNotes, 0.5, "This team is playing on a short week.");
      }
      if ((home.restDays ?? 8) <= 5) {
        homeMarginAdj -= 0.5;
        pushNote(homeNotes, 0.5, "This team is playing on a short week.");
      }
    }

    const awayQb = qbOut(awayFlags);
    const homeQb = qbOut(homeFlags);
    const qbPenalty = game.league === "ncaaf" ? 5 : 4;
    if (awayQb) {
      awayMarginAdj -= qbPenalty;
      totalAdj -= qbPenalty;
      pushNote(awayNotes, qbPenalty, "The starting quarterback is out, so this offense is marked down.");
      pushNote(totalNotes, qbPenalty, "A starting quarterback is out, so the game is projected to stay lower scoring.");
    }
    if (homeQb) {
      homeMarginAdj -= qbPenalty;
      totalAdj -= qbPenalty;
      pushNote(homeNotes, qbPenalty, "The starting quarterback is out, so this offense is marked down.");
      pushNote(totalNotes, qbPenalty, "A starting quarterback is out, so the game is projected to stay lower scoring.");
    }

    if (game.league === "nfl") {
      const awayOthers = Math.min(1.5, otherKeyOuts(awayFlags).length * 0.5);
      const homeOthers = Math.min(1.5, otherKeyOuts(homeFlags).length * 0.5);
      if (awayOthers) {
        awayMarginAdj -= awayOthers;
        pushNote(awayNotes, awayOthers, "A key starter is out, so this team is marked down a bit.");
      }
      if (homeOthers) {
        homeMarginAdj -= homeOthers;
        pushNote(homeNotes, homeOthers, "A key starter is out, so this team is marked down a bit.");
      }
      const awayPyth = pythagoreanMargin(away, "nfl");
      const homePyth = pythagoreanMargin(home, "nfl");
      if (away.recentMargin5 != null && awayPyth != null && away.recentMargin5 - awayPyth >= 4) {
        awayMarginAdj -= 1;
        pushNote(awayNotes, 1, "Recent wins look a bit luckier than the scoring margin, so the projection is pulled back.");
      }
      if (home.recentMargin5 != null && homePyth != null && home.recentMargin5 - homePyth >= 4) {
        homeMarginAdj -= 1;
        pushNote(homeNotes, 1, "Recent wins look a bit luckier than the scoring margin, so the projection is pulled back.");
      }
      if ((away.restDays ?? 8) <= 4 || (home.restDays ?? 8) <= 4) {
        totalAdj -= 1;
        pushNote(totalNotes, 1, "A short week usually means a lower-scoring game.");
      }
    }
  }

  if (game.league === "nba") {
    if (!game.neutral) {
      homeMarginAdj += 1.9;
      awayMarginAdj -= 1.9;
      pushNote(homeNotes, 1.9, "Home court gives this team a real edge.");
      pushNote(awayNotes, 1.9, "Playing on the road makes this a tougher spot.");
    }
    const awayB2B = (away.restDays ?? 3) <= 1.25;
    const homeB2B = (home.restDays ?? 3) <= 1.25;
    if (awayB2B && !homeB2B) {
      awayMarginAdj -= 1.5;
      pushNote(awayNotes, 1.5, "This team is playing its second game in two nights while its opponent is rested.");
    } else if (homeB2B && !awayB2B) {
      homeMarginAdj -= 1.5;
      homeMarginAdj -= 0.5;
      pushNote(homeNotes, 2, "This team is playing its second game in two nights while its opponent is rested.");
    }
    if (away.gamesLast3 >= 2) {
      awayMarginAdj -= 1;
      pushNote(awayNotes, 1, "This team is playing its third game in four nights.");
    }
    if (home.gamesLast3 >= 2) {
      homeMarginAdj -= 1;
      pushNote(homeNotes, 1, "This team is playing its third game in four nights.");
    }
    if (!game.neutral && isAltitude(game.home.abbr)) {
      const visitorAlready = isAltitude(away.lastOppAbbr ?? "") || (away.lastGameHome === true && isAltitude(away.teamAbbr));
      if (!visitorAlready) {
        homeMarginAdj += 1;
        awayMarginAdj -= 1;
        pushNote(homeNotes, 1, "The visiting team is coming in from lower altitude.");
        pushNote(awayNotes, 1, "This road team is walking into a high-altitude building.");
      }
    }
    if (starOuts(awayFlags).length) {
      awayMarginAdj -= 3;
      pushNote(awayNotes, 3, "A key player is out, so this team is marked down.");
    }
    if (starOuts(homeFlags).length) {
      homeMarginAdj -= 3;
      pushNote(homeNotes, 3, "A key player is out, so this team is marked down.");
    }
    if (awayB2B || homeB2B) {
      totalAdj -= 1.5;
      pushNote(totalNotes, 1.5, "A back-to-back usually means a slower, lower-scoring game.");
    }
  }

  if (game.league === "mlb") {
    const park = parkFactor(game);
    awayScore *= park;
    homeScore *= park;
    if (park >= 1.05) pushNote(totalNotes, park - 1, "This park tends to produce more runs than a typical ballpark.");
    if (park <= 0.95) pushNote(totalNotes, 1 - park, "This park tends to hold scoring down.");
    if (!game.neutral) {
      homeScore += 0.15;
      pushNote(homeNotes, 0.15, "Playing at home gives this team a small edge.");
    }
    if (away.gamesLast3 >= 4) {
      homeScore += 0.2;
      pushNote(homeNotes, 0.2, "The other team's bullpen has been used a lot over the last few days.");
    }
    if (home.gamesLast3 >= 4) {
      awayScore += 0.2;
      pushNote(awayNotes, 0.2, "The other team's bullpen has been used a lot over the last few days.");
    }
    const upcomingNight = isNightGame(game.startUtc);
    if (away.lastGameNight && !upcomingNight) {
      awayScore -= 0.1;
      pushNote(awayNotes, 0.1, "This team played last night and is back for a day game.");
    }
    if (home.lastGameNight && !upcomingNight) {
      homeScore -= 0.1;
      pushNote(homeNotes, 0.1, "This team played last night and is back for a day game.");
    }
  }

  const ratingAwayMargin =
    game.league === "nba" ? (nbaExpectedMargin(away, home, leagueAvg) ?? away.avgMargin ?? 0) : awayScore - homeScore;
  const expectedAwayMargin = ratingAwayMargin + awayMarginAdj - homeMarginAdj;
  const expectedHomeMargin = -expectedAwayMargin;
  const expectedTotal = awayScore + homeScore + totalAdj;
  const marginCap = game.league === "nba" ? 5 : game.league === "ncaaf" ? 6 : game.league === "mlb" ? 1 : 4;
  const totalCap = game.league === "nba" ? 4 : game.league === "ncaaf" ? 4 : game.league === "mlb" ? 1 : 3;
  const scoreCap = game.league === "mlb" ? 1 : totalCap;

  return {
    away,
    home,
    leagueAvg,
    expectedAwayMargin: round1(expectedAwayMargin),
    expectedHomeMargin: round1(expectedHomeMargin),
    expectedAwayScore: round1(awayScore),
    expectedHomeScore: round1(homeScore),
    expectedTotal: round1(expectedTotal),
    marginCap,
    totalCap,
    scoreCap,
    awayNotes,
    homeNotes,
    totalNotes,
  };
}

export function cappedShift(expected: number, current: number, cap: number) {
  return round1(clamp(expected - current, -cap, cap));
}

export function situationalScore(profile: TeamProfile | null, homeSide: boolean, notes: SharpNote[]) {
  let score = 50;
  if (homeSide) score += 8;
  if (profile?.restDays != null && profile.restDays >= 8) score += 6;
  if (profile?.restDays != null && profile.restDays <= 1.25) score -= 8;
  if (profile && profile.gamesLast3 >= 2) score -= 4;
  score += Math.min(8, notes.reduce((sum, note) => sum + note.weight, 0));
  return clamp(score, 0, 100);
}

export function propUsageBump(league: LeagueId, teammateOuts: number) {
  if (league !== "nba" || teammateOuts <= 0) return 0;
  // Fallback only. Keep this small so a missing usage feed cannot lean every prop Over.
  return Math.min(0.02, teammateOuts * 0.01);
}

export function propShrinkK(marketKey: string) {
  return /pct|percent|avg|average|era|whip|obp|slg|rate/i.test(marketKey) ? 10 : 6;
}

export function shrunkRecentMean(recentMean: number, sample: number, baseline: number | null, k: number) {
  return shrinkMean(recentMean, sample, baseline, k);
}
