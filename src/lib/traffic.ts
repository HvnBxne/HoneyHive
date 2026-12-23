import { cloudStoreEnabled, redisPipeline } from "./account-store";

export const TRAFFIC_TABS = [
  "Insights",
  "Top Picks",
  "Games",
  "Game Breakdowns",
  "Props",
  "Lines",
  "Splits",
  "Where's The Money?",
  "Live",
  "Ask",
  "Edge",
  "Real Value",
  "Teams",
  "Calc",
  "Picks",
  "My Picks",
] as const;
export const TRAFFIC_SPORTS = ["NFL", "NBA", "MLB", "NCAAF"] as const;

const ACTIVE_KEY = "hh:traffic:active";
const TOTAL_VIEWS_KEY = "hh:traffic:total_views";
const ALL_VISITORS_KEY = "hh:traffic:all_visitors";
const TABS_KEY = "hh:traffic:tabs";
const SPORTS_KEY = "hh:traffic:sports";
const DAY_TTL_SECONDS = 35 * 86_400;
const ONLINE_WINDOW_MS = 5 * 60_000;

export type TrafficDay = {
  date: string;
  label: string;
  views: number;
  uniqueVisitors: number;
};

export type TrafficSummary = {
  cloudEnabled: boolean;
  onlineNow: number;
  todayViews: number;
  todayUniqueVisitors: number;
  last7DaysViews: number;
  last7DaysUniqueVisitors: number;
  allTimeViews: number;
  allTimeUniqueVisitors: number;
  dailySeries: TrafficDay[];
  topTabs: Array<{ name: string; views: number }>;
  topSports: Array<{ name: string; views: number }>;
};

function etDate(ms = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

function etDayLabel(date: string) {
  const noon = new Date(`${date}T17:00:00.000Z`);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "numeric",
    day: "numeric",
  }).format(noon);
}

export function lastEtDays(count: number) {
  const days: string[] = [];
  const seen = new Set<string>();
  let cursor = Date.now();
  while (days.length < count) {
    const date = etDate(cursor);
    if (!seen.has(date)) {
      seen.add(date);
      days.push(date);
    }
    cursor -= 60 * 60 * 1000;
  }
  return days.reverse();
}

function viewsKey(date: string) {
  return `hh:traffic:views:${date}`;
}

function visitorsKey(date: string) {
  return `hh:traffic:visitors:${date}`;
}

function asNumber(value: unknown) {
  const next = Number(value ?? 0);
  return Number.isFinite(next) ? next : 0;
}

function hashRows(raw: unknown) {
  const rows: Array<{ name: string; views: number }> = [];
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i += 2) {
      rows.push({ name: String(raw[i] ?? ""), views: asNumber(raw[i + 1]) });
    }
  } else if (raw && typeof raw === "object") {
    for (const [name, views] of Object.entries(raw as Record<string, unknown>)) {
      rows.push({ name, views: asNumber(views) });
    }
  }
  return rows.filter((row) => row.name).sort((a, b) => b.views - a.views || a.name.localeCompare(b.name));
}

export function cleanVisitorId(value: unknown) {
  const id = String(value ?? "").trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) return null;
  return id;
}

export function cleanTab(value: unknown) {
  const tab = String(value ?? "").trim();
  return (TRAFFIC_TABS as readonly string[]).includes(tab) ? tab : null;
}

export function cleanSport(value: unknown) {
  const sport = String(value ?? "").trim().toUpperCase();
  return (TRAFFIC_SPORTS as readonly string[]).includes(sport) ? sport : null;
}

export function isBotUserAgent(userAgent: string) {
  return /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|headlesschrome|phantomjs|selenium|puppeteer/i.test(userAgent);
}

export function emptyTrafficSummary(cloudEnabled: boolean): TrafficSummary {
  const dailySeries = lastEtDays(7).map((date) => ({
    date,
    label: etDayLabel(date),
    views: 0,
    uniqueVisitors: 0,
  }));
  return {
    cloudEnabled,
    onlineNow: 0,
    todayViews: 0,
    todayUniqueVisitors: 0,
    last7DaysViews: 0,
    last7DaysUniqueVisitors: 0,
    allTimeViews: 0,
    allTimeUniqueVisitors: 0,
    dailySeries,
    topTabs: [],
    topSports: [],
  };
}

export async function recordVisit(input: { visitorId: string; tab: string | null; sport: string | null }) {
  if (!cloudStoreEnabled()) return false;
  const date = etDate();
  const now = Date.now();
  const commands: unknown[][] = [
    ["INCR", TOTAL_VIEWS_KEY],
    ["SADD", ALL_VISITORS_KEY, input.visitorId],
    ["INCR", viewsKey(date)],
    ["EXPIRE", viewsKey(date), DAY_TTL_SECONDS],
    ["SADD", visitorsKey(date), input.visitorId],
    ["EXPIRE", visitorsKey(date), DAY_TTL_SECONDS],
    ["ZADD", ACTIVE_KEY, now, input.visitorId],
    ["ZREMRANGEBYSCORE", ACTIVE_KEY, "-inf", now - ONLINE_WINDOW_MS],
  ];
  if (input.tab) commands.push(["HINCRBY", TABS_KEY, input.tab, 1]);
  if (input.sport) commands.push(["HINCRBY", SPORTS_KEY, input.sport, 1]);
  await redisPipeline(commands);
  return true;
}

export async function readTrafficSummary(): Promise<TrafficSummary> {
  if (!cloudStoreEnabled()) return emptyTrafficSummary(false);
  const days = lastEtDays(7);
  const now = Date.now();
  const commands: unknown[][] = [
    ["ZREMRANGEBYSCORE", ACTIVE_KEY, "-inf", now - ONLINE_WINDOW_MS],
    ["ZCARD", ACTIVE_KEY],
    ["GET", TOTAL_VIEWS_KEY],
    ["SCARD", ALL_VISITORS_KEY],
    ["MGET", ...days.map(viewsKey)],
    ["SUNION", ...days.map(visitorsKey)],
    ["HGETALL", TABS_KEY],
    ["HGETALL", SPORTS_KEY],
    ...days.map((date) => ["SCARD", visitorsKey(date)]),
  ];
  const results = await redisPipeline(commands);
  const viewCounts = Array.isArray(results[4]) ? results[4] : [];
  const weekVisitors = Array.isArray(results[5]) ? results[5].length : 0;
  const dailySeries = days.map((date, index) => ({
    date,
    label: etDayLabel(date),
    views: asNumber(viewCounts[index]),
    uniqueVisitors: asNumber(results[8 + index]),
  }));
  const today = dailySeries[dailySeries.length - 1];
  return {
    cloudEnabled: true,
    onlineNow: asNumber(results[1]),
    todayViews: today?.views ?? 0,
    todayUniqueVisitors: today?.uniqueVisitors ?? 0,
    last7DaysViews: dailySeries.reduce((sum, day) => sum + day.views, 0),
    last7DaysUniqueVisitors: weekVisitors,
    allTimeViews: asNumber(results[2]),
    allTimeUniqueVisitors: asNumber(results[3]),
    dailySeries,
    topTabs: hashRows(results[6]),
    topSports: hashRows(results[7]),
  };
}
