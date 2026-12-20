import { jsonPrivate } from "@/lib/api-response";
import { mergeProfiles, sanitizeProfile } from "@/lib/account-profile";
import {
  cloudAuthReady,
  createSessionToken,
  passwordMatches,
  publicUser,
  sessionCookieHeader,
  validateLogin,
} from "@/lib/account-auth";
import { getStoredProfile, getStoredUser, saveStoredProfile } from "@/lib/account-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!cloudAuthReady()) {
    return jsonPrivate({ cloudEnabled: false, error: "Cloud sync is not connected yet." }, 503);
  }
  try {
    const body = (await request.json()) as { username?: string; password?: string; profile?: unknown };
    const input = validateLogin(body);
    const user = await getStoredUser(input.username);
    if (!user || !(await passwordMatches(input.password, user.salt, user.hash))) {
      return jsonPrivate({ cloudEnabled: true, error: "That email, username, or password does not match." }, 401);
    }
    const current = await getStoredProfile(user.id);
    const profile = body.profile ? await saveStoredProfile(user.id, mergeProfiles(current, sanitizeProfile(body.profile))) : current;
    const response = jsonPrivate({ cloudEnabled: true, user: publicUser(user), profile });
    response.headers.set("Set-Cookie", sessionCookieHeader(request, createSessionToken(user.id)));
    return response;
  } catch (err) {
    return jsonPrivate({ cloudEnabled: true, error: err instanceof Error ? err.message : "Could not sign in." }, 400);
  }
}
