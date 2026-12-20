import { cached } from "./http";
import type { LeagueId } from "./types";
import type { AskAnswer, AskColumn, AskRow } from "./ask-types";
import { shortStatLabel } from "./player-stats";

const STATMUSE_TTL = 12 * 60_000;

type StatCell = { value?: number | null; display?: string };
type ContextItem = {
  type?: string;
  longName?: string;
  shortName?: string;
  abbreviation?: string;
  display?: string;
  seasonYearDisplay?: string;
};
type StatMuseResponse = {
  type?: string;
  answer?: { text?: string; markdown?: string };
  query?: { stats?: string[]; calculations?: { alias?: string }[] };
  data?: {
    results?: { context?: ContextItem[]; stats?: Record<string, StatCell>; calculations?: Record<string, StatCell> }[];
    player?: { longName?: string };
    team?: { shortName?: string; abbreviation?: string };
  };
};

export function statmuseDomain(league: LeagueId) {
  return league === "ncaaf" ? "cfb" : league;
}

function contextLabel(context: ContextItem[] | undefined) {
  const player = context?.find((item) => item.type === "player");
  const team = context?.find((item) => item.type === "team");
  const opponent = context?.find((item) => item.type === "opponent" || item.type === "opponentTeam");
  const game = context?.find((item) => item.type === "game" || item.type === "event");
  const season = context?.find((item) => item.type === "seasonYear" || item.type === "season");
  const label = player?.longName || team?.shortName || team?.abbreviation || game?.display || "Result";
  const sub = [team?.abbreviation, opponent?.abbreviation || opponent?.shortName, season?.seasonYearDisplay || season?.display]
    .filter(Boolean)
    .join(" · ");
  return { label, sublabel: sub || undefined };
}

function numeric(rows: AskRow[], key: string) {
  return rows
    .map((row) => Number(String(row.cells[key] ?? "").replace(/[^0-9.+-]/g, "")))
    .filter((value) => Number.isFinite(value));
}

function summary(rows: AskRow[], columns: AskColumn[], mode: "average" | "total") {
  const out: Record<string, string> = {};
  for (const column of columns) {
    const values = numeric(rows, column.key);
    if (!values.length) {
      out[column.key] = "—";
      continue;
    }
    const sum = values.reduce((acc, value) => acc + value, 0);
    const value = mode === "average" ? sum / values.length : sum;
    out[column.key] = Number.isInteger(value) ? String(value) : value.toFixed(1);
  }
  return out;
}

export function parseStatMuseAnswer(league: LeagueId, question: string, payload: StatMuseResponse): AskAnswer {
  const answer = payload.answer?.text?.trim() || "StatMuse returned an answer without a written summary.";
  const columns: AskColumn[] = [];
  const rows: AskRow[] = [];
  if (payload.type === "stats") {
    const statKeys = payload.query?.stats ?? [];
    const calcKeys = (payload.query?.calculations ?? []).map((item) => item.alias).filter((item): item is string => Boolean(item));
    for (const key of [...statKeys, ...calcKeys]) columns.push({ key, label: shortStatLabel(key) });
    for (const [index, result] of (payload.data?.results ?? []).entries()) {
      const named = contextLabel(result.context);
      const cells: Record<string, string> = {};
      for (const column of columns) {
        const cell = result.stats?.[column.key] ?? result.calculations?.[column.key];
        cells[column.key] = cell?.display ?? (cell?.value == null ? "—" : String(cell.value));
      }
      rows.push({ id: `${index}-${named.label}`, label: named.label, sublabel: named.sublabel, cells });
    }
  }
  return {
    league,
    question,
    source: "statmuse",
    provenance: { kind: "LIVE", source: "StatMuse", fetchedAt: new Date().toISOString() },
    answer,
    emblem: {
      name: payload.data?.player?.longName || payload.data?.team?.shortName || rows[0]?.label || league.toUpperCase(),
    },
    columns,
    rows,
    average: rows.length ? summary(rows, columns, "average") : undefined,
    total: rows.length ? summary(rows, columns, "total") : undefined,
    hits: [],
  };
}

export async function askStatMuse(league: LeagueId, question: string): Promise<AskAnswer | null> {
  const key = process.env.STATMUSE_API_KEY?.trim();
  if (!key) return null;
  const input = question.trim().slice(0, 200);
  if (!input) return null;
  return cached(`statmuse:${league}:${input.toLowerCase()}`, STATMUSE_TTL, async () => {
    const domain = statmuseDomain(league);
    const url = `https://api.statmuse.com/sports/${domain}/v1/ask?input=${encodeURIComponent(input)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch(url, {
        headers: { "x-statmuse-api-key": key, Accept: "application/json" },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) return null;
      const payload = (await res.json()) as StatMuseResponse;
      if (!payload?.answer?.text) return null;
      return parseStatMuseAnswer(league, input, payload);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  });
}
