import { jsonPrivate } from "@/lib/api-response";
import { runPrivateAuditJob } from "@/lib/audit-job";
import { requestHasCronSecret } from "@/lib/cron-auth";
import { isLeagueId } from "@/lib/leagues";
import type { LeagueId } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function run(request: Request) {
  if (!requestHasCronSecret(request)) {
    return jsonPrivate({ error: "This refresh is private." }, 401);
  }
  const url = new URL(request.url);
  const leagueParam = url.searchParams.get("league");
  const leagues = leagueParam && isLeagueId(leagueParam) ? ([leagueParam] as LeagueId[]) : undefined;
  try {
    const result = await runPrivateAuditJob({ leagues });
    return jsonPrivate({ ok: true, captured: result.captured, graded: result.graded, skipped: result.skipped });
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
