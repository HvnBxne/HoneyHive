import { jsonPrivate } from "@/lib/api-response";
import { resolveAdminSession } from "@/lib/admin-auth";
import { emptyTrafficSummary, readTrafficSummary } from "@/lib/traffic";
import { cloudStoreEnabled } from "@/lib/account-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const admin = await resolveAdminSession(request);
  if (!admin.session) return jsonPrivate({ error: "Sign in as the owner to view site traffic." }, 401);
  if (!admin.isAdmin) return jsonPrivate({ error: "This account cannot open the owner panel." }, 403);
  if (!cloudStoreEnabled()) {
    return jsonPrivate({
      ...emptyTrafficSummary(false),
      error: "Cloud storage is not connected, so site traffic is not being counted yet.",
    });
  }
  try {
    return jsonPrivate(await readTrafficSummary());
  } catch (err) {
    return jsonPrivate({ error: err instanceof Error ? err.message : "Could not load site traffic." }, 502);
  }
}
