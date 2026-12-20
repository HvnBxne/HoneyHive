import { jsonPrivate } from "@/lib/api-response";
import { cleanSport, cleanTab, cleanVisitorId, isBotUserAgent, recordVisit } from "@/lib/traffic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const userAgent = request.headers.get("user-agent") ?? "";
  if (isBotUserAgent(userAgent)) return jsonPrivate({ ok: true, tracked: false });
  try {
    const body = (await request.json()) as { visitorId?: unknown; tab?: unknown; sport?: unknown; path?: unknown };
    const path = String(body.path ?? "");
    if (path.startsWith("/admin")) return jsonPrivate({ ok: true, tracked: false });
    const visitorId = cleanVisitorId(body.visitorId);
    if (!visitorId) return jsonPrivate({ ok: false, error: "A visitor id is required." }, 400);
    const tracked = await recordVisit({
      visitorId,
      tab: cleanTab(body.tab),
      sport: cleanSport(body.sport),
    });
    return jsonPrivate({ ok: true, tracked });
  } catch {
    return jsonPrivate({ ok: true, tracked: false });
  }
}
