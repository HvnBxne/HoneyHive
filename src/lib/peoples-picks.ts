import { cloudStoreEnabled, redisCommand } from "./account-store";
import type { ParlayLeg } from "./parlay";
import type { LeagueId } from "./types";

export const PEOPLES_PICKS_KEY = "hh:peoples-picks";
export const PEOPLES_PICKS_LIMIT = 50;

const LEAGUES = new Set<LeagueId>(["nfl", "nba", "mlb", "ncaaf"]);
const KINDS = new Set<ParlayLeg["kind"]>(["spread", "total", "moneyline", "prop"]);

export type PeoplesPickPost = {
  id: string;
  displayName: string;
  username: string;
  note: string;
  combinedOdds: number | null;
  createdAt: string;
  legs: ParlayLeg[];
};

const memoryPosts: PeoplesPickPost[] = [];

function text(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function finiteNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function sanitizeParlayLeg(value: unknown): ParlayLeg | null {
  if (!value || typeof value !== "object") return null;
  const leg = value as Partial<ParlayLeg>;
  const id = text(leg.id, 180);
  const league = leg.league;
  const kind = leg.kind;
  const title = text(leg.title, 120);
  const matchup = text(leg.matchup, 120);
  const selection = text(leg.selection, 160);
  if (!id || !league || !LEAGUES.has(league) || !kind || !KINDS.has(kind) || !title || !matchup || !selection) return null;
  const odds = finiteNumber(leg.odds);
  if (odds == null || odds === 0) return null;
  const line = leg.line == null ? null : finiteNumber(leg.line);
  if ((kind === "spread" || kind === "total" || kind === "prop") && line == null) return null;
  return {
    id,
    league,
    kind,
    title,
    matchup,
    selection,
    line,
    odds,
    href: text(leg.href, 240) || undefined,
    playerName: text(leg.playerName, 80) || undefined,
    playerId: text(leg.playerId, 40) || undefined,
    headshot: text(leg.headshot, 300) || undefined,
    eventId: text(leg.eventId, 40) || undefined,
    side: text(leg.side, 24) || undefined,
    statType: text(leg.statType, 40) || undefined,
    homeAbbr: text(leg.homeAbbr, 12) || undefined,
    awayAbbr: text(leg.awayAbbr, 12) || undefined,
    live: Boolean(leg.live),
    book: text(leg.book, 40) || null,
  };
}

export function sanitizePeoplesPickInput(body: { legs?: unknown; note?: unknown; combinedOdds?: unknown }) {
  if (!Array.isArray(body.legs) || !body.legs.length) throw new Error("Add at least one parlay leg.");
  if (body.legs.length > 16) throw new Error("A shared parlay can include up to 16 legs.");
  const legs = body.legs.map(sanitizeParlayLeg);
  if (legs.some((leg) => !leg)) throw new Error("Each leg needs a selection, matchup, and price.");
  const clean = legs as ParlayLeg[];
  const ids = new Set(clean.map((leg) => leg.id));
  if (ids.size !== clean.length) throw new Error("Each leg can appear only once.");
  return {
    legs: clean,
    note: text(body.note, 180),
    combinedOdds: finiteNumber(body.combinedOdds),
  };
}

function parsePost(value: unknown): PeoplesPickPost | null {
  if (!value || typeof value !== "object") return null;
  const post = value as Partial<PeoplesPickPost>;
  if (!post.id || !post.displayName || !post.createdAt || !Array.isArray(post.legs) || !post.legs.length) return null;
  return {
    id: String(post.id),
    displayName: String(post.displayName),
    username: String(post.username ?? ""),
    note: String(post.note ?? ""),
    combinedOdds: finiteNumber(post.combinedOdds),
    createdAt: String(post.createdAt),
    legs: post.legs.map(sanitizeParlayLeg).filter((leg): leg is ParlayLeg => Boolean(leg)),
  };
}

export async function listPeoplesPicks() {
  if (!cloudStoreEnabled()) return memoryPosts.slice(0, PEOPLES_PICKS_LIMIT);
  const raw = (await redisCommand<string[]>(["LRANGE", PEOPLES_PICKS_KEY, "0", String(PEOPLES_PICKS_LIMIT - 1)])) ?? [];
  return raw
    .map((item) => {
      try {
        return parsePost(typeof item === "string" ? JSON.parse(item) : item);
      } catch {
        return null;
      }
    })
    .filter((post): post is PeoplesPickPost => Boolean(post && post.legs.length));
}

export async function savePeoplesPick(post: PeoplesPickPost) {
  if (!cloudStoreEnabled()) {
    memoryPosts.unshift(post);
    memoryPosts.splice(PEOPLES_PICKS_LIMIT);
    return post;
  }
  await redisCommand(["LPUSH", PEOPLES_PICKS_KEY, JSON.stringify(post)]);
  await redisCommand(["LTRIM", PEOPLES_PICKS_KEY, "0", String(PEOPLES_PICKS_LIMIT - 1)]);
  return post;
}
