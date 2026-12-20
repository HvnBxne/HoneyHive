import { jsonPrivate } from "@/lib/api-response";
import { mergeProfiles, sanitizeProfile } from "@/lib/account-profile";
import { cloudAuthReady, readSessionCookie, readSessionToken } from "@/lib/account-auth";
import { getStoredProfile, getStoredUserById, saveStoredProfile, touchStoredUser } from "@/lib/account-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  if (!cloudAuthReady()) {
    return jsonPrivate({ cloudEnabled: false, error: "Cloud sync is not connected yet." }, 503);
  }
  try {
    const session = readSessionToken(readSessionCookie(request));
    if (!session) return jsonPrivate({ error: "Sign in to sync this account." }, 401);
    const user = await getStoredUserById(session.uid);
    if (!user) return jsonPrivate({ error: "Sign in to sync this account." }, 401);
    const body = (await request.json()) as { profile?: unknown; merge?: boolean };
    const incoming = sanitizeProfile(body.profile);
    const current = await getStoredProfile(user.id);
    const profile = await saveStoredProfile(user.id, body.merge ? mergeProfiles(current, incoming) : incoming);
    await touchStoredUser(user.username, { lastSyncedAt: new Date().toISOString() });
    return jsonPrivate({ cloudEnabled: true, profile });
  } catch (err) {
    return jsonPrivate({ error: err instanceof Error ? err.message : "Could not sync this account." }, 400);
  }
}
