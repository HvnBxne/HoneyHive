import { cloudStoreEnabled, redisCommand } from "./account-store";

export type ModelTuning = {
  marketShrink: number;
  marketCap: number;
  matchupShift: number;
  usageScale: number;
  teamDefenseCap: number;
  totalDriftNfl: number;
  totalDriftNba: number;
};

export type AskTuning = {
  aliases: Record<string, string>;
  statIntent: Record<string, string>;
  answerNote: string;
};

export type TuningConfig = {
  version: number;
  updatedAt: string;
  reason: string;
  model: ModelTuning;
  ask: AskTuning;
};

export const TUNING_BOUNDS = {
  marketShrink: { min: 0.2, max: 0.5, fallback: 0.35 },
  marketCap: { min: 0.03, max: 0.05, fallback: 0.05 },
  matchupShift: { min: 0.01, max: 0.03, fallback: 0.03 },
  usageScale: { min: 0.95, max: 1.05, fallback: 1 },
  teamDefenseCap: { min: 0.8, max: 1.6, fallback: 1.6 },
  totalDriftNfl: { min: 1.5, max: 2.5, fallback: 2.5 },
  totalDriftNba: { min: 3, max: 4.5, fallback: 4.5 },
} as const;

const CURRENT_KEY = "hh:tuning:current";
const HISTORY_KEY = "hh:tuning:history";

let memoryCurrent: TuningConfig = defaultTuning();
let memoryHistory: TuningConfig[] = [memoryCurrent];
let loadedAt = 0;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function num(value: unknown, fallback: number, min: number, max: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.round(clamp(parsed, min, max) * 1000) / 1000;
}

export function defaultTuning(): TuningConfig {
  return {
    version: 1,
    updatedAt: "2026-12-23T00:00:00.000Z",
    reason: "Safe starting values from the verified audit corrections.",
    model: {
      marketShrink: TUNING_BOUNDS.marketShrink.fallback,
      marketCap: TUNING_BOUNDS.marketCap.fallback,
      matchupShift: TUNING_BOUNDS.matchupShift.fallback,
      usageScale: TUNING_BOUNDS.usageScale.fallback,
      teamDefenseCap: TUNING_BOUNDS.teamDefenseCap.fallback,
      totalDriftNfl: TUNING_BOUNDS.totalDriftNfl.fallback,
      totalDriftNba: TUNING_BOUNDS.totalDriftNba.fallback,
    },
    ask: {
      aliases: {},
      statIntent: {},
      answerNote: "",
    },
  };
}

export function sanitizeTuning(input: Partial<TuningConfig> | null | undefined, previous = defaultTuning()): TuningConfig {
  const model = input?.model ?? previous.model;
  const ask = input?.ask ?? previous.ask;
  return {
    version: previous.version,
    updatedAt: previous.updatedAt,
    reason: typeof input?.reason === "string" && input.reason.trim() ? input.reason.trim().slice(0, 240) : previous.reason,
    model: {
      marketShrink: num(model.marketShrink, previous.model.marketShrink, TUNING_BOUNDS.marketShrink.min, TUNING_BOUNDS.marketShrink.max),
      marketCap: num(model.marketCap, previous.model.marketCap, TUNING_BOUNDS.marketCap.min, TUNING_BOUNDS.marketCap.max),
      matchupShift: num(model.matchupShift, previous.model.matchupShift, TUNING_BOUNDS.matchupShift.min, TUNING_BOUNDS.matchupShift.max),
      usageScale: num(model.usageScale, previous.model.usageScale, TUNING_BOUNDS.usageScale.min, TUNING_BOUNDS.usageScale.max),
      teamDefenseCap: num(model.teamDefenseCap, previous.model.teamDefenseCap, TUNING_BOUNDS.teamDefenseCap.min, TUNING_BOUNDS.teamDefenseCap.max),
      totalDriftNfl: num(model.totalDriftNfl, previous.model.totalDriftNfl, TUNING_BOUNDS.totalDriftNfl.min, TUNING_BOUNDS.totalDriftNfl.max),
      totalDriftNba: num(model.totalDriftNba, previous.model.totalDriftNba, TUNING_BOUNDS.totalDriftNba.min, TUNING_BOUNDS.totalDriftNba.max),
    },
    ask: {
      aliases: sanitizeMap(ask.aliases),
      statIntent: sanitizeMap(ask.statIntent),
      answerNote: typeof ask.answerNote === "string" ? ask.answerNote.trim().slice(0, 180) : "",
    },
  };
}

function sanitizeMap(value: unknown) {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const from = key.trim().toLowerCase().slice(0, 40);
    const to = typeof item === "string" ? item.trim().slice(0, 40) : "";
    if (from && to) out[from] = to;
  }
  return out;
}

export function currentTuning() {
  return memoryCurrent;
}

export async function loadTuning() {
  if (Date.now() - loadedAt < 60_000) return memoryCurrent;
  if (cloudStoreEnabled()) {
    try {
      const raw = await redisCommand<string | TuningConfig>(["GET", CURRENT_KEY]);
      const parsed = typeof raw === "string" ? (JSON.parse(raw) as TuningConfig) : raw;
      if (parsed && typeof parsed === "object") memoryCurrent = sanitizeTuning(parsed, parsed);
      const historyRaw = await redisCommand<string | TuningConfig[]>(["GET", HISTORY_KEY]);
      const history = typeof historyRaw === "string" ? (JSON.parse(historyRaw) as TuningConfig[]) : historyRaw;
      if (Array.isArray(history) && history.length) memoryHistory = history.slice(0, 20);
    } catch {
      // Keep the in-memory copy.
    }
  }
  loadedAt = Date.now();
  return memoryCurrent;
}

export async function saveTuning(input: Partial<TuningConfig>, reason: string) {
  const previous = await loadTuning();
  const next = sanitizeTuning({ ...input, reason }, previous);
  next.version = previous.version + 1;
  next.updatedAt = new Date().toISOString();
  next.reason = reason.trim().slice(0, 240) || "Owner updated the private tuning values.";
  memoryCurrent = next;
  memoryHistory = [next, ...memoryHistory].slice(0, 20);
  loadedAt = Date.now();
  if (cloudStoreEnabled()) {
    try {
      await redisCommand(["SET", CURRENT_KEY, JSON.stringify(next)]);
      await redisCommand(["SET", HISTORY_KEY, JSON.stringify(memoryHistory)]);
    } catch {
      // Keep memory copy.
    }
  }
  return next;
}

export async function listTuningHistory() {
  await loadTuning();
  return memoryHistory;
}

export function applyAskTuning(question: string, tuning = memoryCurrent) {
  let next = question;
  for (const [from, to] of Object.entries(tuning.ask.aliases)) {
    next = next.replace(new RegExp(`\\b${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "ig"), to);
  }
  for (const [from, to] of Object.entries(tuning.ask.statIntent)) {
    next = next.replace(new RegExp(`\\b${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "ig"), to);
  }
  return next;
}
