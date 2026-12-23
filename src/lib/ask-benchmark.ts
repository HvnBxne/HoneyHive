import { cloudStoreEnabled, redisCommand } from "./account-store";
import { askStatMuse } from "./statmuse";
import { runHoneyHiveSearch } from "./search-engine";
import type { LeagueId } from "./types";

export type AskBenchmarkRow = {
  league: LeagueId;
  question: string;
  inhouseAnswer: string;
  statmuseAnswer: string | null;
  matched: boolean;
};

export type AskBenchmark = {
  comparedAt: string;
  statmuseAvailable: boolean;
  rows: AskBenchmarkRow[];
};

const KEY = "hh:ask-benchmark";
let memory: AskBenchmark | null = null;

export const ASK_BENCHMARK_QUERIES: Array<{ league: LeagueId; question: string }> = [
  { league: "nfl", question: "Jared Goff last 5 games" },
  { league: "nfl", question: "Lions record" },
  { league: "nba", question: "Celtics record" },
  { league: "mlb", question: "Yankees record" },
];

function similar(left: string, right: string | null) {
  if (!right) return false;
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  return a.includes(b.slice(0, 24)) || b.includes(a.slice(0, 24));
}

async function saveAskBenchmark(result: AskBenchmark) {
  memory = result;
  if (cloudStoreEnabled()) {
    try {
      await redisCommand(["SET", KEY, JSON.stringify(result)]);
    } catch {
      // Keep memory copy.
    }
  }
  return result;
}

export async function runAskBenchmarkStep(index: number) {
  const item = ASK_BENCHMARK_QUERIES[index];
  if (!item) return readAskBenchmark();
  const current = (await readAskBenchmark()) ?? { comparedAt: new Date().toISOString(), statmuseAvailable: false, rows: [] };
  const inhouse = await runHoneyHiveSearch(item.league, item.question).catch(() => null);
  const statmuse = await askStatMuse(item.league, item.question).catch(() => null);
  const row: AskBenchmarkRow = {
    league: item.league,
    question: item.question,
    inhouseAnswer: inhouse?.answer ?? "In-house Ask did not return an answer.",
    statmuseAnswer: statmuse?.answer ?? null,
    matched: similar(inhouse?.answer ?? "", statmuse?.answer ?? null),
  };
  const rows = [...current.rows.filter((entry) => entry.question !== item.question), row];
  return saveAskBenchmark({
    comparedAt: new Date().toISOString(),
    statmuseAvailable: current.statmuseAvailable || Boolean(statmuse),
    rows,
  });
}

export async function runAskBenchmark() {
  let result: AskBenchmark | null = null;
  for (let index = 0; index < ASK_BENCHMARK_QUERIES.length; index += 1) {
    result = await runAskBenchmarkStep(index);
  }
  return result ?? { comparedAt: new Date().toISOString(), statmuseAvailable: false, rows: [] };
}

export async function readAskBenchmark() {
  if (cloudStoreEnabled()) {
    try {
      const raw = await redisCommand<string | AskBenchmark>(["GET", KEY]);
      if (typeof raw === "string") return JSON.parse(raw) as AskBenchmark;
      if (raw && typeof raw === "object") return raw;
    } catch {
      // Fall through.
    }
  }
  return memory;
}
