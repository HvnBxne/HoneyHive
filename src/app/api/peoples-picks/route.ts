import { jsonPrivate } from "@/lib/api-response";
import { cloudAuthReady, readSessionCookie, readSessionToken } from "@/lib/account-auth";
import { cloudStoreEnabled, getStoredUserById } from "@/lib/account-store";
import { listPeoplesPicks, sanitizePeoplesPickInput, savePeoplesPick } from "@/lib/peoples-picks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function signedInPoster(request: Request, body: { displayName?: unknown; username?: unknown }) {
  if (cloudAuthReady()) {
    const session = readSessionToken(readSessionCookie(request));
    if (!session) return null;
    if (session.isAdmin) {
      return { displayName: "Owner", username: session.adminUser ?? "owner" };
    }
    const user = await getStoredUserById(session.uid);
    if (!user) return null;
    const displayName = user.displayName.trim() || user.username;
    return { displayName, username: user.username };
  }
  if (cloudStoreEnabled()) return null;
  const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
  const username = typeof body.username === "string" ? body.username.trim() : "";
  if (!displayName && !username) return null;
  return { displayName: displayName || username, username: username || displayName };
}

export async function GET() {
  try {
    const posts = await listPeoplesPicks();
    return jsonPrivate({ posts });
  } catch {
    return jsonPrivate({ posts: [], error: "People's Picks are unavailable right now." }, 502);
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { legs?: unknown; note?: unknown; combinedOdds?: unknown; displayName?: unknown; username?: unknown };
    const poster = await signedInPoster(request, body);
    if (!poster) return jsonPrivate({ error: "Sign in to share a parlay." }, 401);
    const input = sanitizePeoplesPickInput(body);
    const post = await savePeoplesPick({
      id: crypto.randomUUID(),
      displayName: poster.displayName,
      username: poster.username,
      note: input.note,
      combinedOdds: input.combinedOdds,
      createdAt: new Date().toISOString(),
      legs: input.legs,
    });
    return jsonPrivate({ post });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not share that parlay.";
    const status = message.startsWith("Add ") || message.startsWith("Each ") || message.startsWith("A shared") ? 400 : 502;
    return jsonPrivate({ error: message }, status);
  }
}
