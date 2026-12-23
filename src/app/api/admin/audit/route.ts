import { jsonPrivate } from "@/lib/api-response";
import { resolveAdminSession } from "@/lib/admin-auth";
import { loadPrivateAuditHome, loadPrivateAuditView, runPrivateAuditStage } from "@/lib/audit-job";
import { auditStepPlan, todayEtDate, type AuditStageName } from "@/lib/audit-steps";
import { saveAutoTuneSettings } from "@/lib/auto-tune";
import { saveTuning } from "@/lib/tuning";
import { isLeagueId } from "@/lib/leagues";
import { readProjectionSnapshot } from "@/lib/projection-snapshots";
import { readGradedGame } from "@/lib/audit-grade";
import type { LeagueId } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const STAGES: AuditStageName[] = ["ratings", "capture", "grade", "summary", "ask", "tune"];

export async function GET(request: Request) {
  const admin = await resolveAdminSession(request);
  if (!admin.session) return jsonPrivate({ error: "Sign in as the owner to view projection snapshots." }, 401);
  if (!admin.isAdmin) return jsonPrivate({ error: "This account cannot open the owner panel." }, 403);
  const url = new URL(request.url);
  const league = url.searchParams.get("league") ?? "nfl";
  const date = url.searchParams.get("date") || todayEtDate();
  const gameId = url.searchParams.get("gameId") ?? "";
  try {
    if (!url.searchParams.get("date") && !url.searchParams.get("league") && !gameId) {
      return jsonPrivate(await loadPrivateAuditHome());
    }
    if (!isLeagueId(league) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return jsonPrivate({ error: "Use league and date=YYYY-MM-DD to read private snapshots." }, 400);
    }
    if (gameId) {
      const snapshot = await readProjectionSnapshot(league, date, gameId);
      const grade = await readGradedGame(league, date, gameId);
      return jsonPrivate({ league, date, snapshots: snapshot ? [snapshot] : [], grades: grade ? [grade] : [] });
    }
    return jsonPrivate({ league, date, ...(await loadPrivateAuditView(league, date)) });
  } catch (err) {
    return jsonPrivate({ error: err instanceof Error ? err.message : "Could not load projection snapshots." }, 502);
  }
}

export async function POST(request: Request) {
  const admin = await resolveAdminSession(request);
  if (!admin.session) return jsonPrivate({ error: "Sign in as the owner to refresh private snapshots." }, 401);
  if (!admin.isAdmin) return jsonPrivate({ error: "This account cannot open the owner panel." }, 403);
  try {
    const body = (await request.json().catch(() => null)) as {
      tuning?: unknown;
      reason?: string;
      autoTuneEnabled?: boolean;
      full?: boolean;
      stage?: string;
      league?: string;
      index?: number;
      cursor?: number;
    } | null;
    if (typeof body?.autoTuneEnabled === "boolean") {
      const settings = await saveAutoTuneSettings(body.autoTuneEnabled);
      return jsonPrivate({ ok: true, autoTune: settings });
    }
    if (body?.tuning) {
      const tuning = await saveTuning(body.tuning as Parameters<typeof saveTuning>[0], body.reason ?? "Owner updated the private tuning values.");
      return jsonPrivate({ ok: true, tuning });
    }
    const full = body?.full !== false;
    const league = body?.league && isLeagueId(body.league) ? (body.league as LeagueId) : undefined;
    if (!body?.stage) {
      return jsonPrivate({ ok: true, plan: auditStepPlan(full, league), captured: 0, graded: 0 });
    }
    if (!STAGES.includes(body.stage as AuditStageName)) {
      return jsonPrivate({ error: "Use a known audit step." }, 400);
    }
    const result = await runPrivateAuditStage({
      stage: body.stage as AuditStageName,
      league,
      index: body.cursor ?? body.index,
      full,
      trigger: "owner",
    });
    return jsonPrivate({ ok: true, ...result });
  } catch (err) {
    return jsonPrivate({ error: err instanceof Error ? err.message : "Could not refresh private snapshots." }, 502);
  }
}
