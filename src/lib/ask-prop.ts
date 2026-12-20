import { normalizeName } from "./http";
import { normalizeTeamAbbr } from "./hit-rates";
import type { AskAnswer } from "./ask-types";
import type { LeagueId, TeamRef } from "./types";

const STATS: { keys: string[]; stat: string; label: string; market: string }[] = [
  { keys: ["receiving yards", "rec yards", "rec yds"], stat: "receivingYards", label: "receiving yards", market: "receiving-yards" },
  { keys: ["rushing yards", "rush yards", "rush yds"], stat: "rushingYards", label: "rushing yards", market: "rushing-yards" },
  { keys: ["passing yards", "pass yards", "pass yds"], stat: "passingYards", label: "passing yards", market: "passing-yards" },
  { keys: ["receptions", "catches"], stat: "receptions", label: "receptions", market: "receptions" },
  { keys: ["passing touchdowns", "passing tds", "pass tds"], stat: "passingTouchdowns", label: "passing touchdowns", market: "passing-tds" },
  { keys: ["anytime touchdown", "anytime td"], stat: "anytimeTouchdowns", label: "anytime touchdown", market: "touchdowns" },
  { keys: ["points"], stat: "points", label: "points", market: "points" },
  { keys: ["rebounds"], stat: "totalRebounds", label: "rebounds", market: "rebounds" },
  { keys: ["assists"], stat: "assists", label: "assists", market: "assists" },
];

const NICKNAMES: Record<string, string> = {
  lions: "DET",
  vikings: "MIN",
  browns: "CLE",
  giants: "NYG",
  packers: "GB",
  bears: "CHI",
  bills: "BUF",
  chiefs: "KC",
  cowboys: "DAL",
  eagles: "PHI",
  "49ers": "SF",
  niners: "SF",
  ravens: "BAL",
  steelers: "PIT",
  jaguars: "JAX",
  jags: "JAX",
  commanders: "WSH",
};

export type PlayerPropQuery = {
  isProp: boolean;
  player: string;
  side: "over" | "under";
  threshold: number | null;
  stat: string | null;
  statLabel: string | null;
  market: string | null;
  opponent: string | null;
  venue: "home" | "away" | null;
  window: number | null;
  book: string | null;
};

export type AskIntent = PlayerPropQuery & {
  route: "player-prop" | "player" | "matchup" | "team" | "leaders" | "streaks" | "props-board" | "other";
  lastFive: boolean;
};

export function parsePlayerPropQuery(question: string): PlayerPropQuery {
  const text = question.trim();
  const side = /\bunder\b/i.test(text) ? "under" : "over";
  const thresholdMatch =
    text.match(/\b(?:over|under)\s+(\d+(?:\.\d+)?)/i) ??
    text.match(/\b(\d+(?:\.\d+)?)\s+(?:receiving|rushing|passing)?\s*(?:yards|yds|points|receptions|rebounds|assists)\b/i);
  const threshold = thresholdMatch ? Number(thresholdMatch[1]) : null;
  const lower = text.toLowerCase();
  const statHit = STATS.find((item) => item.keys.some((key) => lower.includes(key)));
  const opponent = text.match(/\b(?:vs\.?|versus|against)\s+([A-Za-z][A-Za-z0-9 .'-]+)$/i)?.[1]?.trim() ?? null;
  const venue = /\bhome\b/i.test(text) ? "home" : /\b(?:away|road)\b/i.test(text) ? "away" : null;
  const windowMatch = text.match(/\blast\s+(\d+)\s+games?\b/i);
  const bookMatch = text.match(/\b(draftkings|fanduel|betmgm|caesars|espn bet|fanatics|bet365)\b/i);
  let player = text
    .replace(/\b(?:vs\.?|versus|against)\s+[A-Za-z][A-Za-z0-9 .'-]+$/i, " ")
    .replace(/\b(?:over|under)\b/gi, " ")
    .replace(/\b\d+(?:\.\d+)?\b/g, " ")
    .replace(/\blast\s+\d+\s+games?\b/gi, " ")
    .replace(/\b(home|away|road|season|nfl|nba|mlb|ncaaf|draftkings|fanduel|betmgm|caesars|fanatics|bet365)\b/gi, " ");
  for (const item of STATS) {
    for (const key of item.keys) player = player.replace(new RegExp(key, "ig"), " ");
  }
  player = player.replace(/\b(yards|yds|games?|stats?)\b/gi, " ").replace(/\s+/g, " ").trim();
  const isProp = Boolean(statHit && (/\b(?:over|under)\b/i.test(text) || threshold != null) && player.length >= 2);
  return {
    isProp,
    player,
    side,
    threshold: Number.isFinite(threshold) ? threshold : null,
    stat: statHit?.stat ?? null,
    statLabel: statHit?.label ?? null,
    market: statHit?.market ?? null,
    opponent,
    venue,
    window: windowMatch ? Number(windowMatch[1]) : /\bseason\b/i.test(text) ? 99 : null,
    book: bookMatch?.[1] ?? null,
  };
}

export function resolveTeamToken(token: string | null | undefined, teams: Pick<TeamRef, "abbr" | "name" | "shortName" | "nickname" | "location">[] = []) {
  if (!token) return null;
  const raw = token.trim();
  const nick = NICKNAMES[normalizeName(raw)];
  if (nick) return nick;
  if (/^[A-Za-z]{2,3}$/.test(raw)) return normalizeTeamAbbr(raw);
  const needle = normalizeName(raw);
  const hit = teams.find((team) =>
    [team.abbr, team.name, team.shortName, team.nickname, team.location].filter(Boolean).some((value) => normalizeName(String(value)) === needle || needle.includes(normalizeName(String(value)))),
  );
  return hit ? normalizeTeamAbbr(hit.abbr) : nick ?? null;
}

export function routeAskIntent(question: string): AskIntent {
  const parsed = parsePlayerPropQuery(question);
  const text = normalizeName(question);
  let route: AskIntent["route"] = "other";
  if (/lead|leader|most|rank/.test(text)) route = "leaders";
  else if (/streak|hot/.test(text)) route = "streaks";
  else if (parsed.isProp) route = "player-prop";
  else if (/\bvs\.?\b|\bversus\b|@/.test(question)) {
    const [left, right] = question.split(/\bvs\.?\b|\bversus\b|@/i).map((part) => part.trim());
    route = resolveTeamToken(left) && resolveTeamToken(right) ? "matchup" : parsed.player ? "player" : "matchup";
  } else if (parsed.player.length >= 2 && (parsed.stat || /\blast \d+ games?\b/.test(text) || /\bseason\b/.test(text))) route = "player";
  else if (/record|\bats\b|against the spread/.test(text)) route = "team";
  else if (/hit chance|best over|best under|highest hit|props?/.test(text)) route = "props-board";
  return { ...parsed, route, lastFive: /\blast 5 games?\b/.test(text) };
}

export function uniquePlayerMatch(candidates: { id: string; name: string }[], query: string) {
  const needle = normalizeName(query);
  if (!needle) return { status: "missing" as const, id: null as string | null, names: [] as string[] };
  const exact = candidates.filter((item) => normalizeName(item.name) === needle);
  const pool = exact.length ? exact : candidates.filter((item) => normalizeName(item.name).includes(needle) || needle.includes(normalizeName(item.name)));
  const ids = [...new Set(pool.map((item) => item.id))];
  if (ids.length === 1) return { status: "unique" as const, id: ids[0], names: pool.map((item) => item.name) };
  if (ids.length > 1) return { status: "ambiguous" as const, id: null, names: [...new Set(pool.map((item) => item.name))] };
  return { status: "missing" as const, id: null, names: [] as string[] };
}

export function summarizeLastFive(values: number[]) {
  const slice = values.filter((value) => Number.isFinite(value)).slice(0, 5);
  const total = slice.reduce((sum, value) => sum + value, 0);
  return { n: slice.length, total, average: slice.length ? total / slice.length : null };
}

export function askCacheKey(input: {
  league: LeagueId;
  question: string;
  book?: string | null;
  quoteFingerprint?: string | null;
  oppositeFingerprint?: string | null;
  eventId?: string | null;
  snapshotId?: string | null;
  modelVersion?: string | null;
}) {
  const intent = routeAskIntent(input.question);
  return [
    "search-engine-v3",
    input.league,
    intent.route,
    normalizeName(intent.player),
    intent.stat ?? "",
    intent.side,
    intent.threshold ?? "",
    intent.opponent ?? "",
    input.book ?? intent.book ?? "all",
    input.quoteFingerprint ?? "",
    input.oppositeFingerprint ?? "",
    input.eventId ?? "",
    input.snapshotId ?? "",
    input.modelVersion ?? "prop-eval-v1",
  ].join(":");
}

export function usableStatMuse(statmuse: AskAnswer | null, question: string) {
  if (!statmuse) return false;
  const cells = statmuse.rows.flatMap((row) => Object.values(row.cells ?? {}));
  const filled = cells.filter((cell) => cell && cell !== "—");
  if (!statmuse.answer.trim() && !filled.length) return false;
  if (statmuse.rows.length && !filled.length) return false;
  const intent = routeAskIntent(question);
  if ((intent.route === "player" || intent.route === "player-prop") && statmuse.rows.length && statmuse.rows.every((row) => row.kind === "team")) {
    return false;
  }
  if (intent.isProp && intent.player && !normalizeName(statmuse.answer).includes(normalizeName(intent.player).split(" ")[0] ?? "") && /record|wins|losses/.test(normalizeName(statmuse.answer))) {
    return false;
  }
  return true;
}

export const HYPOTHETICAL_THRESHOLD = "Hypothetical threshold";
