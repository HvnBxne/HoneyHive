import { randomUUID } from "crypto";
import { jsonPrivate } from "@/lib/api-response";
import { emptyProfile, mergeProfiles, sanitizeProfile } from "@/lib/account-profile";
import {
  cloudAuthReady,
  createSessionToken,
  hashAccountPassword,
  publicUser,
  sessionCookieHeader,
  validateSignup,
} from "@/lib/account-auth";
import { usernameIsAllowlisted } from "@/lib/admin-auth";
import { getStoredUser, saveStoredProfile, saveStoredUser } from "@/lib/account-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!cloudAuthReady()) {
    return jsonPrivate({ cloudEnabled: false, error: "Cloud sync is not connected yet." }, 503);
  }
  try {
    const body = (await request.json()) as {
      displayName?: string;
      username?: string;
      password?: string;
      profile?: unknown;
    };
    const input = validateSignup(body);
    if (await getStoredUser(input.username)) {
      return jsonPrivate({ cloudEnabled: true, error: "That email or username already has an account." }, 409);
    }
    const hashed = await hashAccountPassword(input.password);
    const user = {
      id: randomUUID(),
      displayName: input.displayName,
      username: input.username,
      salt: hashed.salt,
      hash: hashed.hash,
      createdAt: new Date().toISOString(),
    };
    await saveStoredUser({ ...user, lastLoginAt: user.createdAt });
    const profile = await saveStoredProfile(user.id, mergeProfiles(emptyProfile(), sanitizeProfile(body.profile)));
    const response = jsonPrivate({ cloudEnabled: true, user: publicUser({ ...user, isAdmin: usernameIsAllowlisted(user.username) }), profile });
    response.headers.set("Set-Cookie", sessionCookieHeader(request, createSessionToken(user.id)));
    return response;
  } catch (err) {
    return jsonPrivate({ cloudEnabled: true, error: err instanceof Error ? err.message : "Could not create the account." }, 400);
  }
}
