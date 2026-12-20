import { jsonPrivate } from "@/lib/api-response";
import { statyxConfigured } from "@/lib/statyx";
import { getScoreboard } from "@/lib/espn";
import { getProps } from "@/lib/props";
import { getSplits } from "@/lib/splits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET() {
  const checks = await Promise.allSettled([
    getScoreboard("nfl"),
    getScoreboard("nba"),
    getScoreboard("ncaaf"),
    getScoreboard("mlb"),
    getSplits("nfl"),
    getProps("nfl", "passing-yards"),
    getProps("nba", "points"),
  ]);
  const names = ["espn-nfl", "espn-nba", "espn-ncaaf", "espn-mlb", "splits-nfl", "props-nfl", "props-nba"];
  return jsonPrivate({
    ok: checks.every((c) => c.status === "fulfilled"),
    statyxConfigured: statyxConfigured(),
    checks: checks.map((c, i) => ({
      name: names[i],
      status: c.status,
      detail:
        c.status === "fulfilled"
          ? summarize(c.value)
          : c.reason instanceof Error
            ? c.reason.message
            : String(c.reason),
    })),
    fetchedAt: new Date().toISOString(),
  });
}

function summarize(value: unknown) {
  if (!value || typeof value !== "object") return "ok";
  const obj = value as Record<string, unknown>;
  if (Array.isArray(obj.games)) return `${obj.games.length} games`;
  if (Array.isArray(obj.rows)) return `${obj.rows.length} props`;
  return "ok";
}
