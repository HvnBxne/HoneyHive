import { jsonPrivate } from "@/lib/api-response";
import { resolveAdminSession } from "@/lib/admin-auth";
import { loadPrivateAuditHome, loadPrivateAuditView, runPrivateAuditJob } from "@/lib/audit-job";
import { saveAutoTuneSettings } from "@/lib/auto-tune";
import { saveTuning } from "@/lib/tuning";
import { isLeagueId } from "@/lib/leagues";
import { readProjectionSnapshot } from "@/lib/projection-snapshots";
import { readGradedGame } from "@/lib/audit-grade";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const admin = await resolveAdminSession(request);
  if (!admin.session) return jsonPrivate({ error: "Sign in as the owner to view projection snapshots." }, 401);
  if (!admin.isAdmin) return jsonPrivate({ error: "This account cannot open the owner panel." }, 403);
  const url = new URL(request.url);
  const league = url.searchParams.get("league") ?? "nfl";
  const date = url.searchParams.get("date") ?? "";
  const gameId = url.searchParams.get("gameId") ?? "";
  try {
    if (!date) return jsonPrivate(await loadPrivateAuditHome());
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
    } | null;
    if (typeof body?.autoTuneEnabled === "boolean") {
      const settings = await saveAutoTuneSettings(body.autoTuneEnabled);
      return jsonPrivate({ ok: true, autoTune: settings });
    }
    if (body?.tuning) {
      const tuning = await saveTuning(body.tuning as Parameters<typeof saveTuning>[0], body.reason ?? "Owner updated the private tuning values.");
      return jsonPrivate({ ok: true, tuning });
    }
    const result = await runPrivateAuditJob({ full: body?.full !== false, trigger: "owner" });
    return jsonPrivate({ ok: true, ...result });
  } catch (err) {
    return jsonPrivate({ error: err instanceof Error ? err.message : "Could not refresh private snapshots." }, 502);
  }
}
