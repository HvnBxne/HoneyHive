import { jsonPrivate } from "@/lib/api-response";
import { runPrivateAuditJob, runPrivateAuditStage } from "@/lib/audit-job";
import { type AuditStageName } from "@/lib/audit-steps";
import { requestHasCronSecret } from "@/lib/cron-auth";
import { isLeagueId } from "@/lib/leagues";
import type { LeagueId } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const STAGES: AuditStageName[] = ["ratings", "capture", "grade", "summary", "ask", "tune"];

function wantsFull(request: Request) {
  const url = new URL(request.url);
  const flag = (url.searchParams.get("full") ?? url.searchParams.get("mode") ?? "").trim().toLowerCase();
  return flag === "1" || flag === "true" || flag === "full";
}

async function run(request: Request) {
  if (!requestHasCronSecret(request)) {
    return jsonPrivate({ error: "This refresh is private." }, 401);
  }
  const url = new URL(request.url);
  const leagueParam = url.searchParams.get("league");
  const stageParam = url.searchParams.get("stage");
  const indexParam = url.searchParams.get("cursor") ?? url.searchParams.get("index");
  const league = leagueParam && isLeagueId(leagueParam) ? (leagueParam as LeagueId) : undefined;
  try {
    if (stageParam && STAGES.includes(stageParam as AuditStageName)) {
      const result = await runPrivateAuditStage({
        stage: stageParam as AuditStageName,
        league,
        index: indexParam == null ? undefined : Number(indexParam),
        full: wantsFull(request) || stageParam === "ask" || stageParam === "tune",
        trigger: "cron",
      });
      return jsonPrivate({
        ok: true,
        captured: result.captured,
        graded: result.graded,
        skipped: result.skipped,
        full: result.full,
        stage: result.stage,
        note: result.note,
        done: result.done,
        nextCursor: result.nextCursor,
      });
    }
    const result = await runPrivateAuditJob({
      leagues: league ? [league] : undefined,
      full: wantsFull(request),
      trigger: "cron",
    });
    return jsonPrivate({
      ok: true,
      captured: result.captured,
      graded: result.graded,
      skipped: result.skipped,
      full: result.full,
      stage: result.stage,
      note: result.note,
    });
  } catch (err) {
    return jsonPrivate({ error: err instanceof Error ? err.message : "Could not refresh private snapshots." }, 502);
  }
}

export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}
