import { cloudStoreEnabled, redisCommand } from "./account-store";
import { etDateStamp } from "./upcoming-slate";
import type { Game, LeagueId, SplitGame } from "./types";

export type CaptureWindow = "early_24h" | "closing" | "pageview";
export type SnapshotModel = "breakdowns" | "insights";

export type SnapshotProp = {
  playerName: string;
  playerId?: string;
  marketKey: string;
  line: number | null;
  overOdds?: number | null;
  underOdds?: number | null;
  book?: string | null;
  projection: number | null;
  hitChance: number | null;
  lean: "over" | "under" | null;
};

export type SnapshotProjection = {
  awayScore: number | null;
  homeScore: number | null;
  total: number | null;
  spreadHome: number | null;
};

export type SnapshotMarket = {
  sportsbook: string | null;
  spreadHome: number | null;
  spreadHomeOdds: number | null;
  total: number | null;
  overOdds: number | null;
  underOdds: number | null;
  mlHome: number | null;
  mlAway: number | null;
};

export type SnapshotSplits = {
  source: string;
  homeBetsPct: number | null;
  homeMoneyPct: number | null;
  overBetsPct: number | null;
  overMoneyPct: number | null;
};

export type ModelSlice = {
  modelVersion: string;
  projection: SnapshotProjection;
  props: SnapshotProp[];
};

export type CaptureSlice = {
  window: CaptureWindow;
  savedAt: string;
  modelVersion: string;
  sources: string[];
  market: SnapshotMarket;
  splits: SnapshotSplits | null;
  breakdowns: ModelSlice | null;
  insights: ModelSlice | null;
};

export type ProjectionSnapshot = {
  league: LeagueId;
  date: string;
  gameId: string;
  startUtc: string;
  savedAt: string;
  projection: SnapshotProjection;
  props: SnapshotProp[];
  schemaVersion?: number;
  captures?: Partial<Record<CaptureWindow, CaptureSlice>>;
};

export type SnapshotCaptureInput = {
  league: LeagueId;
  date: string;
  gameId: string;
  startUtc: string;
  window?: CaptureWindow;
  model: SnapshotModel;
  modelVersion: string;
  sources?: string[];
  market?: SnapshotMarket | null;
  splits?: SnapshotSplits | null;
  projection: SnapshotProjection;
  props: SnapshotProp[];
  now?: number;
};

const memory = new Map<string, ProjectionSnapshot>();

const EMPTY_PROJECTION: SnapshotProjection = { awayScore: null, homeScore: null, total: null, spreadHome: null };
const EMPTY_MARKET: SnapshotMarket = {
  sportsbook: null,
  spreadHome: null,
  spreadHomeOdds: null,
  total: null,
  overOdds: null,
  underOdds: null,
  mlHome: null,
  mlAway: null,
};

export function projectionSnapshotKey(league: string, date: string, gameId: string) {
  return `hh:proj:${league}:${date}:${gameId}`;
}

export function snapshotDateForGame(startUtc: string) {
  const stamp = etDateStamp(0, new Date(startUtc));
  return `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}`;
}

export function hoursUntilStart(startUtc: string, now = Date.now()) {
  const start = Date.parse(startUtc);
  if (!Number.isFinite(start)) return null;
  return (start - now) / 3_600_000;
}

export function classifyCaptureWindow(startUtc: string, now = Date.now()): CaptureWindow {
  const hours = hoursUntilStart(startUtc, now);
  if (hours == null) return "pageview";
  if (hours >= 18 && hours <= 30) return "early_24h";
  if (hours >= 0 && hours <= 3) return "closing";
  return "pageview";
}

export function shouldSavePregameSnapshot(statusState: string, completed: boolean, startUtc: string, now = Date.now()) {
  if (completed || statusState === "post" || statusState === "in") return false;
  const start = Date.parse(startUtc);
  return Number.isFinite(start) && start >= now - 5 * 60_000;
}

export function marketFromGame(game: Pick<Game, "odds"> | null | undefined): SnapshotMarket {
  const odds = game?.odds;
  if (!odds) return { ...EMPTY_MARKET };
  return {
    sportsbook: odds.provider || odds.lineLabel || null,
    spreadHome: odds.spreadHome?.line ?? null,
    spreadHomeOdds: odds.spreadHome?.odds ?? null,
    total: odds.total ?? null,
    overOdds: odds.over?.odds ?? null,
    underOdds: odds.under?.odds ?? null,
    mlHome: odds.mlHome?.odds ?? null,
    mlAway: odds.mlAway?.odds ?? null,
  };
}

export function splitsFromGame(split: SplitGame | null | undefined): SnapshotSplits | null {
  if (!split) return null;
  const spread = split.markets.find((market) => market.market === "spread");
  const total = split.markets.find((market) => market.market === "total");
  const home = spread?.sides.find((side) => side.side === "home");
  const over = total?.sides.find((side) => side.side === "over");
  return {
    source: split.source,
    homeBetsPct: home?.betsPct ?? null,
    homeMoneyPct: home?.moneyPct ?? null,
    overBetsPct: over?.betsPct ?? null,
    overMoneyPct: over?.moneyPct ?? null,
  };
}

export function activeDataSources(input: {
  espn?: boolean;
  statyx?: boolean;
  splitsSource?: string | null;
  propsSource?: string | null;
}) {
  const sources: string[] = [];
  if (input.espn !== false) sources.push("ESPN");
  if (input.statyx) sources.push("Statyx");
  if (input.splitsSource === "ActionNetwork") sources.push("Action Network");
  else if (input.splitsSource === "DraftKingsNetwork") sources.push("DraftKings Network");
  else if (input.splitsSource === "ScoresAndOdds") sources.push("ScoresAndOdds");
  else if (input.splitsSource) sources.push(input.splitsSource);
  if (input.propsSource && !sources.includes(input.propsSource)) sources.push(input.propsSource);
  return sources;
}

function emptySlice(window: CaptureWindow, savedAt: string): CaptureSlice {
  return {
    window,
    savedAt,
    modelVersion: "",
    sources: [],
    market: { ...EMPTY_MARKET },
    splits: null,
    breakdowns: null,
    insights: null,
  };
}

function topLevelFromCaptures(captures: ProjectionSnapshot["captures"], fallback: ProjectionSnapshot) {
  const latest =
    captures?.closing ?? captures?.early_24h ?? captures?.pageview ?? null;
  const slice = latest?.insights ?? latest?.breakdowns;
  return {
    savedAt: latest?.savedAt ?? fallback.savedAt,
    projection: slice?.projection ?? fallback.projection ?? EMPTY_PROJECTION,
    props: slice?.props ?? fallback.props ?? [],
  };
}

export function normalizeProjectionSnapshot(raw: ProjectionSnapshot): ProjectionSnapshot {
  const captures = { ...(raw.captures ?? {}) };
  if (!raw.captures || !Object.keys(raw.captures).length) {
    const savedAt = raw.savedAt || new Date().toISOString();
    captures.pageview = {
      ...emptySlice("pageview", savedAt),
      modelVersion: "legacy",
      breakdowns: {
        modelVersion: "legacy",
        projection: raw.projection ?? EMPTY_PROJECTION,
        props: raw.props ?? [],
      },
    };
  }
  const top = topLevelFromCaptures(captures, raw);
  return {
    league: raw.league,
    date: raw.date,
    gameId: raw.gameId,
    startUtc: raw.startUtc,
    savedAt: top.savedAt,
    projection: top.projection,
    props: top.props,
    schemaVersion: 2,
    captures,
  };
}

export function mergeSnapshotCapture(existing: ProjectionSnapshot | null, input: SnapshotCaptureInput): ProjectionSnapshot {
  const now = input.now ?? Date.now();
  const savedAt = new Date(now).toISOString();
  const window = input.window ?? classifyCaptureWindow(input.startUtc, now);
  const base = existing
    ? normalizeProjectionSnapshot(existing)
    : {
        league: input.league,
        date: input.date,
        gameId: input.gameId,
        startUtc: input.startUtc,
        savedAt,
        projection: input.projection,
        props: input.props,
        schemaVersion: 2,
        captures: {},
      };
  const captures = { ...(base.captures ?? {}) };
  const previous = captures[window] ?? emptySlice(window, savedAt);
  const keepEarly = window === "early_24h" && Boolean(captures.early_24h);
  const replaceEarlyModel = (slice: ModelSlice | null | undefined) =>
    !slice ||
    slice.modelVersion === "audit-capture-v1" ||
    slice.modelVersion === "legacy" ||
    slice.modelVersion !== input.modelVersion ||
    !slice.props.length ||
    slice.props.every((prop) => prop.projection == null);
  const nextSlice: CaptureSlice = keepEarly
    ? {
        ...previous,
        sources: [...new Set([...(previous.sources ?? []), ...(input.sources ?? [])])],
        market: previous.market?.total != null || previous.market?.spreadHome != null ? previous.market : input.market ?? previous.market,
        splits: previous.splits ?? input.splits ?? null,
        breakdowns:
          input.model === "breakdowns" && replaceEarlyModel(previous.breakdowns)
            ? { modelVersion: input.modelVersion, projection: input.projection, props: input.props }
            : previous.breakdowns ?? (input.model === "breakdowns" ? { modelVersion: input.modelVersion, projection: input.projection, props: input.props } : null),
        insights:
          input.model === "insights" && replaceEarlyModel(previous.insights)
            ? { modelVersion: input.modelVersion, projection: input.projection, props: input.props }
            : previous.insights ?? (input.model === "insights" ? { modelVersion: input.modelVersion, projection: input.projection, props: input.props } : null),
        modelVersion: previous.modelVersion || input.modelVersion,
      }
    : {
        window,
        savedAt,
        modelVersion: input.modelVersion,
        sources: [...new Set([...(previous.sources ?? []), ...(input.sources ?? [])])],
        market: input.market ?? previous.market ?? { ...EMPTY_MARKET },
        splits: input.splits ?? previous.splits ?? null,
        breakdowns:
          input.model === "breakdowns"
            ? { modelVersion: input.modelVersion, projection: input.projection, props: input.props }
            : previous.breakdowns,
        insights:
          input.model === "insights"
            ? { modelVersion: input.modelVersion, projection: input.projection, props: input.props }
            : previous.insights,
      };
  captures[window] = nextSlice;
  if (window !== "pageview") {
    const pageview = captures.pageview ?? emptySlice("pageview", savedAt);
    captures.pageview = {
      ...pageview,
      savedAt,
      sources: [...new Set([...(pageview.sources ?? []), ...(input.sources ?? [])])],
      market: input.market ?? pageview.market,
      splits: input.splits ?? pageview.splits,
      breakdowns: input.model === "breakdowns" ? { modelVersion: input.modelVersion, projection: input.projection, props: input.props } : pageview.breakdowns,
      insights: input.model === "insights" ? { modelVersion: input.modelVersion, projection: input.projection, props: input.props } : pageview.insights,
      modelVersion: input.modelVersion,
    };
  }
  const top = topLevelFromCaptures(captures, {
    ...base,
    projection: input.projection,
    props: input.props,
    savedAt,
  });
  return {
    league: input.league,
    date: input.date,
    gameId: input.gameId,
    startUtc: input.startUtc,
    savedAt: top.savedAt,
    projection: top.projection,
    props: top.props,
    schemaVersion: 2,
    captures,
  };
}

async function writeSnapshot(snapshot: ProjectionSnapshot) {
  const key = projectionSnapshotKey(snapshot.league, snapshot.date, snapshot.gameId);
  memory.set(key, snapshot);
  if (!cloudStoreEnabled()) return snapshot;
  try {
    await redisCommand(["SET", key, JSON.stringify(snapshot)]);
  } catch {
    // Keep the in-memory copy when Redis is unavailable.
  }
  return snapshot;
}

export async function saveProjectionSnapshot(snapshot: ProjectionSnapshot | SnapshotCaptureInput) {
  if ("model" in snapshot && snapshot.model) {
    const existing = await readProjectionSnapshot(snapshot.league, snapshot.date, snapshot.gameId);
    return writeSnapshot(mergeSnapshotCapture(existing, snapshot));
  }
  const legacy = snapshot as ProjectionSnapshot;
  const existing = await readProjectionSnapshot(legacy.league, legacy.date, legacy.gameId);
  if (existing) {
    return writeSnapshot(
      mergeSnapshotCapture(existing, {
        league: legacy.league,
        date: legacy.date,
        gameId: legacy.gameId,
        startUtc: legacy.startUtc,
        model: "breakdowns",
        modelVersion: "legacy",
        projection: legacy.projection,
        props: legacy.props,
      }),
    );
  }
  return writeSnapshot(normalizeProjectionSnapshot(legacy));
}

export function queueProjectionSnapshot(input: SnapshotCaptureInput) {
  void saveProjectionSnapshot(input).catch(() => null);
}

export async function readProjectionSnapshot(league: string, date: string, gameId: string) {
  const key = projectionSnapshotKey(league, date, gameId);
  if (cloudStoreEnabled()) {
    try {
      const raw = await redisCommand<string | ProjectionSnapshot>(["GET", key]);
      if (typeof raw === "string") return normalizeProjectionSnapshot(JSON.parse(raw) as ProjectionSnapshot);
      if (raw && typeof raw === "object") return normalizeProjectionSnapshot(raw);
    } catch {
      // Fall through to the in-memory copy.
    }
  }
  const local = memory.get(key);
  return local ? normalizeProjectionSnapshot(local) : null;
}

export async function listProjectionSnapshots(league: string, date: string) {
  const prefix = `hh:proj:${league}:${date}:`;
  const found = new Map<string, ProjectionSnapshot>();
  for (const [key, value] of memory) {
    if (key.startsWith(prefix)) found.set(key, normalizeProjectionSnapshot(value));
  }
  if (cloudStoreEnabled()) {
    try {
      const keys = (await redisCommand<string[]>(["KEYS", `${prefix}*`])) ?? [];
      for (const key of keys) {
        const raw = await redisCommand<string | ProjectionSnapshot>(["GET", key]);
        const parsed = typeof raw === "string" ? (JSON.parse(raw) as ProjectionSnapshot) : raw;
        if (parsed && typeof parsed === "object") found.set(key, normalizeProjectionSnapshot(parsed));
      }
    } catch {
      // Memory remains the fallback.
    }
  }
  return [...found.values()].sort((a, b) => a.startUtc.localeCompare(b.startUtc) || a.gameId.localeCompare(b.gameId));
}

export function preferredGradeCapture(snapshot: ProjectionSnapshot) {
  const normalized = normalizeProjectionSnapshot(snapshot);
  return normalized.captures?.closing ?? normalized.captures?.early_24h ?? normalized.captures?.pageview ?? null;
}
