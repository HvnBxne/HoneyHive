import { storageScope, AUTH_EVENT } from "./auth";
import { americanToImplied, formatOdds, impliedToAmerican } from "./http";
import { slipKey, toPickLegs } from "./pick-legs";
import type { LeagueId } from "./types";
import { createLocalPick, loadLocalPicks } from "./user-store";

export const PARLAY_EVENT = "honeyhive-parlay";

export function canAddToParlay(leg: Pick<ParlayLeg, "kind" | "selection" | "line" | "odds">) {
  if (!leg.selection?.trim()) return false;
  if (leg.kind === "insight") return false;
  if (leg.odds == null || !Number.isFinite(leg.odds) || leg.odds === 0) return false;
  if ((leg.kind === "spread" || leg.kind === "total" || leg.kind === "prop") && (leg.line == null || !Number.isFinite(leg.line))) {
    return false;
  }
  return true;
}

export type ParlayLeg = {
  id: string;
  league: LeagueId;
  kind: "spread" | "total" | "moneyline" | "prop" | "insight";
  title: string;
  matchup: string;
  selection: string;
  line?: number | null;
  odds?: number | null;
  href?: string;
  playerName?: string;
  playerId?: string;
  headshot?: string;
  eventId?: string;
  side?: string;
  statType?: string;
  homeAbbr?: string;
  awayAbbr?: string;
  live?: boolean;
  book?: string | null;
};

export type SportsbookLink = {
  id: string;
  name: string;
  href: string;
};

function parlayKey(scope = storageScope()) {
  return `honeyhive-parlay:${scope}`;
}

function readLegs(scope = storageScope()): ParlayLeg[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(parlayKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ParlayLeg[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLegs(legs: ParlayLeg[], scope = storageScope()) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(parlayKey(scope), JSON.stringify(legs));
  window.dispatchEvent(new Event(PARLAY_EVENT));
}

export function loadParlayLegs(): ParlayLeg[] {
  return readLegs();
}

export function saveParlayLegs(legs: ParlayLeg[]) {
  writeLegs(legs);
}

export function addParlayLegs(incoming: ParlayLeg[]) {
  const current = readLegs();
  const seen = new Set(current.map((leg) => leg.id));
  const next = [...current];
  for (const leg of incoming) {
    if (!leg?.id || seen.has(leg.id) || !canAddToParlay(leg)) continue;
    seen.add(leg.id);
    next.push(leg);
  }
  writeLegs(next);
  return next;
}

export function migrateGuestParlay(userId: string) {
  if (typeof window === "undefined") return;
  const guest = readLegs("guest");
  const user = readLegs(userId);
  if (!user.length && guest.length) writeLegs(guest, userId);
}

export function subscribeParlay(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(PARLAY_EVENT, onStoreChange);
  window.addEventListener(AUTH_EVENT, onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    window.removeEventListener(PARLAY_EVENT, onStoreChange);
    window.removeEventListener(AUTH_EVENT, onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

export function americanToDecimal(odds: number) {
  if (!Number.isFinite(odds) || odds === 0) return 1;
  return odds > 0 ? 1 + odds / 100 : 1 + 100 / Math.abs(odds);
}

export function combinedParlay(legs: ParlayLeg[]) {
  const priced = legs.filter((leg) => leg.odds != null && Number.isFinite(leg.odds) && leg.odds !== 0);
  if (!priced.length) {
    return { american: null as number | null, decimal: null as number | null, implied: null as number | null, priced: 0 };
  }
  const decimal = priced.reduce((acc, leg) => acc * americanToDecimal(leg.odds as number), 1);
  const implied = priced.reduce((acc, leg) => acc * americanToImplied(leg.odds as number), 1);
  return {
    american: impliedToAmerican(1 / decimal),
    decimal,
    implied,
    priced: priced.length,
  };
}

export function formatParlaySlip(legs: ParlayLeg[], stake = 10) {
  const combined = combinedParlay(legs);
  const lines = [
    "HoneyHive Parlay Slip",
    "Research only · not a placed wager",
    "",
    ...legs.map((leg, index) => {
      const odds = formatOdds(leg.odds);
      const line = leg.line != null ? ` ${leg.line}` : "";
      return `${index + 1}. [${leg.league.toUpperCase()}] ${leg.title} · ${leg.selection}${line} (${odds})`;
    }),
    "",
    combined.american != null
      ? `Combined odds: ${formatOdds(combined.american)} · Decimal ${combined.decimal?.toFixed(2)} · Implied ${((combined.implied ?? 0) * 100).toFixed(1)}%`
      : "Combined odds: incomplete",
    `Sample amount: $${stake.toFixed(2)}`,
  ];
  if (combined.decimal != null) {
    const ret = stake * combined.decimal;
    lines.push(`Estimated return: $${ret.toFixed(2)} · Estimated profit: $${(ret - stake).toFixed(2)}`);
  }
  return lines.join("\n");
}

const DK: Record<LeagueId, string> = {
  nfl: "https://sportsbook.draftkings.com/leagues/football/nfl",
  nba: "https://sportsbook.draftkings.com/leagues/basketball/nba",
  ncaaf: "https://sportsbook.draftkings.com/leagues/football/ncaaf",
  mlb: "https://sportsbook.draftkings.com/leagues/baseball/mlb",
};

const FD: Record<LeagueId, string> = {
  nfl: "https://sportsbook.fanduel.com/navigation/nfl",
  nba: "https://sportsbook.fanduel.com/navigation/nba",
  ncaaf: "https://sportsbook.fanduel.com/navigation/ncaaf",
  mlb: "https://sportsbook.fanduel.com/navigation/mlb",
};

const MGM: Record<LeagueId, string> = {
  nfl: "https://sports.betmgm.com/en/sports/football-11/betting/usa-9/nfl-35",
  nba: "https://sports.betmgm.com/en/sports/basketball-7/betting/usa-9/nba-6004",
  ncaaf: "https://sports.betmgm.com/en/sports/football-11/betting/usa-9/college-football-211",
  mlb: "https://sports.betmgm.com/en/sports/baseball-23/betting/usa-9/mlb-75",
};

const CZR: Record<LeagueId, string> = {
  nfl: "https://sportsbook.caesars.com/us/oh/bet/football/nfl",
  nba: "https://sportsbook.caesars.com/us/oh/bet/basketball/nba",
  ncaaf: "https://sportsbook.caesars.com/us/oh/bet/football/college",
  mlb: "https://sportsbook.caesars.com/us/oh/bet/baseball/mlb",
};

export function sportsbookLinks(legs: ParlayLeg[]): SportsbookLink[] {
  const leagues = [...new Set(legs.map((leg) => leg.league))];
  const single = leagues.length === 1 ? leagues[0] : null;
  const hasProps = legs.some((leg) => leg.kind === "prop");
  return [
    { id: "dk", name: "DraftKings", href: single ? DK[single] : "https://sportsbook.draftkings.com/" },
    { id: "fd", name: "FanDuel", href: single ? FD[single] : "https://sportsbook.fanduel.com/" },
    { id: "mgm", name: "BetMGM", href: single ? MGM[single] : "https://sports.betmgm.com/" },
    { id: "czr", name: "Caesars", href: single ? CZR[single] : "https://www.caesars.com/sportsbook-and-casino" },
    { id: "espn", name: "ESPN BET", href: "https://espnbet.com/" },
    { id: "fanatics", name: "Fanatics Sportsbook", href: "https://sportsbook.fanatics.com/" },
    { id: "bet365", name: "bet365", href: "https://www.bet365.com/" },
    { id: "prizepicks", name: hasProps ? "PrizePicks · props" : "PrizePicks", href: "https://app.prizepicks.com/" },
    { id: "underdog", name: hasProps ? "Underdog · props" : "Underdog", href: "https://underdogfantasy.com/" },
  ];
}

export function toggleParlayLeg(leg: ParlayLeg) {
  const legs = loadParlayLegs();
  if (legs.some((item) => item.id === leg.id)) {
    saveParlayLegs(legs.filter((item) => item.id !== leg.id));
    return;
  }
  const withoutConflict = legs.filter((item) => {
    if (item.kind !== leg.kind) return true;
    if (item.kind === "prop") return !(item.playerName === leg.playerName && item.title === leg.title);
    return item.matchup !== leg.matchup || item.kind !== leg.kind;
  });
  saveParlayLegs([...withoutConflict, leg]);
}

export function removeParlayLeg(id: string) {
  saveParlayLegs(loadParlayLegs().filter((leg) => leg.id !== id));
}

export function clearParlay() {
  saveParlayLegs([]);
}

function autosaveSessionKey(scope = storageScope()) {
  return `honeyhive-autosave:${scope}`;
}

function readAutosaveSession(scope = storageScope()) {
  if (typeof window === "undefined") return new Set<string>();
  try {
    const raw = window.sessionStorage.getItem(autosaveSessionKey(scope));
    const parsed = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set<string>();
  }
}

function writeAutosaveSession(keys: Set<string>, scope = storageScope()) {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(autosaveSessionKey(scope), JSON.stringify([...keys]));
}

export function parlayPickPayload(legs: ParlayLeg[], stake: number, sportsbook?: string) {
  const combined = combinedParlay(legs);
  const key = slipKey(legs);
  return {
    league: legs[0].league,
    market: (legs.length === 1 && legs[0].kind !== "insight" ? legs[0].kind : "parlay") as
      | "spread"
      | "total"
      | "moneyline"
      | "prop"
      | "parlay",
    matchup: legs.map((leg) => leg.matchup).join(" · "),
    playerName: legs.length === 1 ? legs[0].playerName : undefined,
    playerId: legs.length === 1 ? legs[0].playerId : undefined,
    headshot: legs.length === 1 ? legs[0].headshot : undefined,
    selection: legs.length === 1 ? legs[0].selection : `${legs.length}-leg parlay`,
    line: legs.length === 1 ? legs[0].line ?? null : null,
    odds: combined.american,
    units: Math.max(0.1, stake / 10),
    notes: formatParlaySlip(legs, stake),
    source: "USER",
    gameId: legs.length === 1 ? legs[0].eventId : undefined,
    propStat: legs.length === 1 ? legs[0].statType : undefined,
    sportsbook,
    stake,
    legs: toPickLegs(legs),
    slipKey: key,
    result: "pending" as const,
    status: "pending" as const,
  };
}

export function saveSlipToPicks(legs: ParlayLeg[], sportsbook: string, stake: number) {
  if (!legs.length) return { saved: false, duplicate: false as const, pick: null };
  const key = `${sportsbook}|${slipKey(legs)}`;
  const seen = readAutosaveSession();
  const existing = loadLocalPicks().find(
    (pick) => pick.autoSaved && pick.sportsbook === sportsbook && pick.slipKey === slipKey(legs) && pick.result === "pending",
  );
  if (seen.has(key) || existing) {
    seen.add(key);
    writeAutosaveSession(seen);
    return { saved: false, duplicate: true as const, pick: existing ?? null };
  }
  const pick = createLocalPick({
    ...parlayPickPayload(legs, stake, sportsbook),
    autoSaved: true,
  });
  seen.add(key);
  writeAutosaveSession(seen);
  return { saved: true, duplicate: false as const, pick };
}
