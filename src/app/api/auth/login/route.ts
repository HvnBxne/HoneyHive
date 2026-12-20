import { jsonPrivate } from "@/lib/api-response";
import { mergeProfiles, sanitizeProfile } from "@/lib/account-profile";
import {
  cloudAuthReady,
  createSessionToken,
  passwordMatches,
  publicUser,
  sessionCookieHeader,
  sessionSigningReady,
  validateLogin,
} from "@/lib/account-auth";
import { adminUsername, ownerCredentialsMatch, usernameIsAllowlisted } from "@/lib/admin-auth";
import { getStoredProfile, getStoredUser, saveStoredProfile, touchStoredUser } from "@/lib/account-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { username?: string; password?: string; profile?: unknown };
    const input = validateLogin(body);
    if (ownerCredentialsMatch(input.username, input.password)) {
      if (!sessionSigningReady()) {
        return jsonPrivate({ cloudEnabled: cloudAuthReady(), error: "Owner sign-in needs AUTH_SECRET or the cloud store token so the session cookie can be signed." }, 503);
      }
      const username = adminUsername();
      const response = jsonPrivate({
        cloudEnabled: cloudAuthReady(),
        ok: true,
        user: publicUser({ id: `admin:${username}`, displayName: "Owner", username, isAdmin: true }),
        profile: null,
      });
      response.headers.set("Set-Cookie", sessionCookieHeader(request, createSessionToken(`admin:${username}`, { isAdmin: true, adminUser: username })));
      return response;
    }
    if (!cloudAuthReady()) {
      return jsonPrivate({ cloudEnabled: false, error: "Cloud sync is not connected yet." }, 503);
    }
    const user = await getStoredUser(input.username);
    if (!user || !(await passwordMatches(input.password, user.salt, user.hash))) {
      return jsonPrivate({ cloudEnabled: true, error: "That email, username, or password does not match." }, 401);
    }
    const stamped = (await touchStoredUser(user.username, { lastLoginAt: new Date().toISOString() })) ?? user;
    const current = await getStoredProfile(stamped.id);
    const profile = body.profile ? await saveStoredProfile(stamped.id, mergeProfiles(current, sanitizeProfile(body.profile))) : current;
    const isAdmin = usernameIsAllowlisted(stamped.username);
    const response = jsonPrivate({ cloudEnabled: true, user: publicUser({ ...stamped, isAdmin }), profile, isAdmin });
    response.headers.set("Set-Cookie", sessionCookieHeader(request, createSessionToken(stamped.id)));
    return response;
  } catch (err) {
    return jsonPrivate({ cloudEnabled: true, error: err instanceof Error ? err.message : "Could not sign in." }, 400);
  }
}
