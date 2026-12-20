import { jsonPrivate } from "@/lib/api-response";
import { createSessionToken, sessionCookieHeader, sessionSigningReady, validateLogin } from "@/lib/account-auth";
import { adminUsername, ownerCredentialsMatch, ownerLoginConfigured } from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!ownerLoginConfigured()) {
    return jsonPrivate(
      {
        ok: false,
        error: "Owner sign-in is not set up yet. Add ADMIN_USERNAME and ADMIN_PASSWORD in the Vercel Environment Variables, then try again.",
      },
      503,
    );
  }
  if (!sessionSigningReady()) {
    return jsonPrivate({ ok: false, error: "Owner sign-in needs AUTH_SECRET or the cloud store token so the session cookie can be signed." }, 503);
  }
  try {
    const body = (await request.json()) as { username?: string; password?: string };
    const input = validateLogin({
      username: body.username?.trim() ? body.username : adminUsername(),
      password: body.password,
    });
    if (!ownerCredentialsMatch(input.username, input.password)) {
      return jsonPrivate({ ok: false, error: "That owner username or password does not match." }, 401);
    }
    const username = adminUsername();
    const response = jsonPrivate({ ok: true, user: { username, isAdmin: true } });
    response.headers.set("Set-Cookie", sessionCookieHeader(request, createSessionToken(`admin:${username}`, { isAdmin: true, adminUser: username })));
    return response;
  } catch (err) {
    return jsonPrivate({ ok: false, error: err instanceof Error ? err.message : "Could not sign in as owner." }, 400);
  }
}
