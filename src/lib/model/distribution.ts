import { average, median } from "../http";

export type OutcomeDistribution = {
  mean: number;
  median: number;
  p10: number;
  p90: number;
  stdev: number;
  sample: number;
};

const memo = new Map<string, OutcomeDistribution | null>();
const MODEL_VERSION = "dist-v2";

function historyFingerprint(values: number[]) {
  return values.map((value, index) => `${index}:${Number.isFinite(value) ? String(value) : "x"}`).join(",");
}

function percentile(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const weight = idx - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

function stdev(values: number[], mean: number) {
  if (values.length < 2) return 0;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

export function projectDistribution(values: number[], memoKey?: string): OutcomeDistribution | null {
  const cacheKey = memoKey ? `${MODEL_VERSION}:${memoKey}:${historyFingerprint(values)}` : undefined;
  if (cacheKey && memo.has(cacheKey)) return memo.get(cacheKey) ?? null;
  const clean = values.filter((value) => Number.isFinite(value));
  if (clean.length < 5) {
    if (cacheKey) memo.set(cacheKey, null);
    return null;
  }
  const window = clean.slice(0, 10);
  const sorted = [...window].sort((a, b) => a - b);
  const mean = average(window) ?? 0;
  const result: OutcomeDistribution = {
    mean: Math.round(mean * 10) / 10,
    median: Math.round((median(window) ?? mean) * 10) / 10,
    p10: Math.round(percentile(sorted, 0.1) * 10) / 10,
    p90: Math.round(percentile(sorted, 0.9) * 10) / 10,
    stdev: Math.round(stdev(window, mean) * 10) / 10,
    sample: window.length,
  };
  if (cacheKey) {
    if (memo.size > 500) memo.clear();
    memo.set(cacheKey, result);
  }
  return result;
}

function normalCdf(z: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z >= 0 ? 1 - p : p;
}

export function modelHitProbability(dist: OutcomeDistribution, line: number, side: "over" | "under") {
  const sd = Math.max(dist.stdev, 0.75);
  const over = 1 - normalCdf((line - dist.mean) / sd);
  const prob = side === "over" ? over : 1 - over;
  return Math.round(Math.min(0.95, Math.max(0.05, prob)) * 1000) / 10;
}

export function blendedHitProbability(empiricalPct: number | null, modelPct: number) {
  if (empiricalPct == null) return modelPct;
  return Math.round((empiricalPct * 0.35 + modelPct * 0.65) * 10) / 10;
}

export function shiftDistribution(dist: OutcomeDistribution, delta: number): OutcomeDistribution {
  if (!delta) return dist;
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    ...dist,
    mean: round(dist.mean + delta),
    median: round(dist.median + delta),
    p10: round(dist.p10 + delta),
    p90: round(dist.p90 + delta),
  };
}

export function scaleDistribution(dist: OutcomeDistribution, factor: number): OutcomeDistribution {
  if (factor === 1) return dist;
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    ...dist,
    mean: round(dist.mean * factor),
    median: round(dist.median * factor),
    p10: round(dist.p10 * factor),
    p90: round(dist.p90 * factor),
    stdev: round(dist.stdev * Math.abs(factor)),
  };
}

export function recenterDistribution(dist: OutcomeDistribution, nextMean: number): OutcomeDistribution {
  return shiftDistribution(dist, nextMean - dist.mean);
}

export function clearDistributionMemo() {
  memo.clear();
}
