import { jsonPrivate } from "@/lib/api-response";
import { cloudAuthReady, publicUser, readSessionCookie, readSessionToken } from "@/lib/account-auth";
import { getStoredProfile, getStoredUserById } from "@/lib/account-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!cloudAuthReady()) {
    return jsonPrivate({ cloudEnabled: false, user: null, profile: null });
  }
  try {
    const session = readSessionToken(readSessionCookie(request));
    if (!session) return jsonPrivate({ cloudEnabled: true, user: null, profile: null });
    const user = await getStoredUserById(session.uid);
    if (!user) return jsonPrivate({ cloudEnabled: true, user: null, profile: null });
    const profile = await getStoredProfile(user.id);
    return jsonPrivate({ cloudEnabled: true, user: publicUser(user), profile });
  } catch {
    return jsonPrivate({ cloudEnabled: true, user: null, profile: null, error: "Could not load the signed-in account." }, 502);
  }
}
